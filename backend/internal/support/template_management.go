package support

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type templateDraft struct {
	Name     string `json:"name"`
	Language string `json:"language"`
	Category string `json:"category"`
	Header   string `json:"header"`
	// A media header has a format and a sample file instead of header text. A
	// LOCATION header has only a format: each send names the place.
	HeaderFormat string            `json:"header_format,omitempty"`
	HeaderMedia  string            `json:"header_media_id,omitempty"`
	Body         string            `json:"body"`
	Footer       string            `json:"footer"`
	Buttons      []templateButton  `json:"buttons"`
	Format       string            `json:"parameter_format"`
	Examples     map[string]string `json:"examples"` // header samples use "header:<name>"
	// Place fills in a location header in the inbox. Meta never receives it.
	Place map[string]string `json:"usual_place,omitempty"`
	// Purpose groups templates in Relay. Meta never receives it.
	Purpose string `json:"purpose,omitempty"`
}

var templatePurposes = []string{"", "orders", "appointments", "payments", "offers", "festivals", "feedback"}

func (d *templateDraft) normalize() bool {
	d.Name = strings.TrimSpace(d.Name)
	d.Language = strings.TrimSpace(d.Language)
	d.Header = strings.TrimSpace(d.Header)
	d.Format = strings.ToUpper(d.Format)
	d.HeaderFormat = strings.ToUpper(strings.TrimSpace(d.HeaderFormat))
	if d.HeaderFormat == "TEXT" {
		d.HeaderFormat = ""
	}
	if _, media := templateMedia[d.HeaderFormat]; !media {
		d.HeaderMedia = ""
		if d.HeaderFormat != "" && d.HeaderFormat != locationHeader {
			return false
		}
	}
	if d.HeaderFormat != locationHeader {
		d.Place = nil
	}
	for field, value := range d.Place {
		if !slices.Contains(placeFields, field) || len(value) > 1024 || strings.ContainsRune(value, 0) {
			return false
		}
	}
	d.Category = strings.ToUpper(strings.TrimSpace(d.Category))
	// Drafts saved before categories existed were Utility.
	if d.Category == "" {
		d.Category = "UTILITY"
	}
	if d.Buttons == nil {
		d.Buttons = []templateButton{}
	}
	if d.Format == "" {
		d.Format = named
	}
	if d.Examples == nil {
		d.Examples = map[string]string{}
	}
	if (d.Format != named && d.Format != positional) || len(d.Name) > 512 || len(d.Language) > 16 ||
		len(d.Body) > 4096 || len(d.Footer) > 240 || len(d.Examples) > maxTemplateValues ||
		len(d.Header) > 240 || len(d.Category) > 32 || len(d.Buttons) > 20 ||
		strings.ContainsRune(d.Name+d.Language+d.Header+d.Body+d.Footer, 0) {
		return false
	}
	for i := range d.Buttons {
		b := &d.Buttons[i]
		b.Type = strings.ToUpper(strings.TrimSpace(b.Type))
		b.Text, b.URL, b.Phone = strings.TrimSpace(b.Text), strings.TrimSpace(b.URL), phoneSeparators.Replace(strings.TrimSpace(b.Phone))
		if len(b.Type) > 32 || len(b.Text) > 240 || len(b.URL) > 4096 || len(b.Phone) > 32 || len(b.Example) > 1024 ||
			strings.ContainsRune(b.Type+b.Text+b.URL+b.Phone+b.Example, 0) {
			return false
		}
	}
	for field, value := range d.Examples {
		if len(field) > 200 || len(value) > 1024 || strings.ContainsRune(field+value, 0) {
			return false
		}
	}
	// Last, so that reading a definition still fills the defaults above.
	d.Purpose = strings.ToLower(strings.TrimSpace(d.Purpose))
	return slices.Contains(templatePurposes, d.Purpose)
}

func (d templateDraft) validate() string {
	if !templateName.MatchString(d.Name) {
		return "Use a template name containing lowercase letters, digits and underscores."
	}
	if !templateLanguage.MatchString(d.Language) {
		return "Choose a valid template language."
	}
	if strings.TrimSpace(d.Body) == "" || utf8.RuneCountInString(d.Body) > 1024 {
		return "Enter a message body of up to 1024 characters."
	}
	if utf8.RuneCountInString(d.Footer) > 60 || strings.ContainsAny(d.Footer, "{}\r\n\t") {
		return "Use a plain text footer of up to 60 characters on one line."
	}
	if templateEmoji.MatchString(d.Footer) {
		return "Meta does not allow emoji in the footer."
	}
	fields, ok := templateFields(d.Body, d.Format)
	body := strings.TrimSpace(d.Body)
	if !ok || strings.HasPrefix(body, "{{") || strings.HasSuffix(body, "}}") {
		return "Use valid variables with message text before and after them."
	}
	// Meta's named creation format requires distinct parameter names.
	if d.Format == named && len(templateVariable.FindAllString(body, -1)) != len(fields) {
		return "Use each named variable once."
	}
	for _, field := range fields {
		if !templateValueValid(d.Examples[field]) {
			return "Enter a fictional single-line example for every variable."
		}
	}
	if d.Category != "UTILITY" && d.Category != "MARKETING" {
		return "Choose Utility or Marketing."
	}
	if detail := d.validateHeader(); detail != "" {
		return detail
	}
	return d.validateButtons()
}

func (d templateDraft) validateHeader() string {
	if d.HeaderFormat != "" {
		if d.Header != "" {
			return "A header is either text, a file or a location."
		}
		if d.HeaderFormat == locationHeader {
			position := strings.TrimSpace(d.Place[placePosition])
			if _, _, ok := mapPosition(position); position != "" && !ok {
				return "Enter the map position as latitude, longitude, such as 9.9312, 76.2673."
			}
			return ""
		}
		if d.HeaderMedia == "" {
			return "Upload a sample file for the header."
		}
		return ""
	}
	if utf8.RuneCountInString(d.Header) > 60 || strings.ContainsAny(d.Header, "\r\n\t") {
		return "Use a header of up to 60 characters on one line."
	}
	plain := templateVariable.ReplaceAllString(d.Header, "")
	if templateEmoji.MatchString(plain) || strings.ContainsAny(plain, "*_~`") {
		return "Meta does not allow emoji or formatting characters in the header."
	}
	fields, ok := templateFields(d.Header, d.Format)
	if !ok || len(fields) > 1 || len(templateVariable.FindAllString(d.Header, -1)) > 1 {
		return "Use at most one variable in the header."
	}
	for _, field := range fields {
		if !templateValueValid(d.Examples["header:"+field]) {
			return "Enter a fictional example for the header variable."
		}
	}
	return ""
}

var (
	templatePhone = regexp.MustCompile(`^\+?[0-9]{7,20}$`)
	// People write numbers with these; Meta wants digits only.
	phoneSeparators = strings.NewReplacer(" ", "", "-", "", "(", "", ")", "", ".", "")
	templateEmoji   = regexp.MustCompile(`[\x{2600}-\x{27BF}\x{2B00}-\x{2BFF}\x{1F000}-\x{1FAFF}]`)
	buttonLimits    = map[string]int{"QUICK_REPLY": 10, "URL": 2, "PHONE_NUMBER": 1, "COPY_CODE": 1}
)

// dynamicLink reports a link whose last part is filled in at send time.
func (b templateButton) dynamicLink() bool { return b.Type == "URL" && strings.Contains(b.URL, "{{") }

func validLink(link string) bool {
	if strings.Contains(link, "{{") {
		base, found := strings.CutSuffix(link, "{{1}}")
		if !found || strings.Contains(base, "{{") {
			return false
		}
		link = base
	}
	u, err := url.Parse(link)
	return err == nil && u.Scheme == "https" && u.Host != "" && !strings.ContainsAny(link, " \r\n\t{}")
}

func (d templateDraft) validateButtons() string {
	if len(d.Buttons) > 10 {
		return "Use at most 10 buttons."
	}
	counts, replies := map[string]int{}, map[string]bool{}
	repliesEnded := false
	for _, b := range d.Buttons {
		limit, known := buttonLimits[b.Type]
		if counts[b.Type]++; !known || counts[b.Type] > limit {
			return "Use up to 10 quick replies, 2 website buttons, 1 call button and 1 copy code button."
		}
		if b.Type != "QUICK_REPLY" {
			repliesEnded = repliesEnded || len(replies) > 0
		} else if repliesEnded {
			return "Keep quick reply buttons together."
		}
		if b.Type != "COPY_CODE" && (b.Text == "" || utf8.RuneCountInString(b.Text) > 40 || strings.ContainsAny(b.Text, "{}\r\n\t")) {
			return "Give every button a plain label of up to 40 characters."
		}
		switch b.Type {
		case "QUICK_REPLY":
			if replies[b.Text] {
				return "Give each quick reply a different label."
			}
			replies[b.Text] = true
		case "URL":
			if utf8.RuneCountInString(b.URL) > 2000 || !validLink(b.URL) {
				return "Use an https link. A variable {{1}} may only be at the end."
			}
			if b.dynamicLink() && !templateValueValid(b.Example) {
				return "Enter a fictional example for the link variable."
			}
		case "PHONE_NUMBER":
			if !templatePhone.MatchString(b.Phone) {
				return "Enter a phone number with its country code."
			}
		case "COPY_CODE":
			if d.Category != "MARKETING" {
				return "Copy code buttons need the Marketing category."
			}
			if !templateValueValid(b.Example) || utf8.RuneCountInString(b.Example) > 20 {
				return "Enter a sample code of up to 20 characters."
			}
		}
	}
	return ""
}

func (b templateButton) meta() metaButton {
	out := metaButton{Type: b.Type, Text: b.Text, URL: b.URL, Phone: b.Phone}
	switch {
	case b.dynamicLink():
		out.Example, _ = json.Marshal([]string{b.Example})
	case b.Type == "COPY_CODE":
		out.Text = ""
		out.Example, _ = json.Marshal(b.Example)
	}
	return out
}

func (d templateDraft) components() []templateComponent {
	body := templateComponent{Type: "BODY", Text: d.Body}
	fields, _ := templateFields(d.Body, d.Format)
	if len(fields) > 0 {
		body.Example = &templateComponentExample{}
		if d.Format == named {
			for _, field := range fields {
				body.Example.Named = append(body.Example.Named, templateExample{field, d.Examples[field]})
			}
		} else {
			values := make([]string, 0, len(fields))
			for _, field := range fields {
				values = append(values, d.Examples[field])
			}
			body.Example.Positional, _ = json.Marshal([][]string{values})
		}
	}
	components := []templateComponent{}
	if d.HeaderFormat != "" {
		components = append(components, templateComponent{Type: "HEADER", Format: d.HeaderFormat})
	}
	if d.Header != "" {
		header := templateComponent{Type: "HEADER", Format: "TEXT", Text: d.Header}
		headerFields, _ := templateFields(d.Header, d.Format)
		for _, field := range headerFields {
			value := d.Examples["header:"+field]
			header.Example = &templateComponentExample{}
			if d.Format == named {
				header.Example.HeaderNamed = []templateExample{{field, value}}
			} else {
				header.Example.HeaderPositional = []string{value}
			}
		}
		components = append(components, header)
	}
	components = append(components, body)
	if d.Footer != "" {
		components = append(components, templateComponent{Type: "FOOTER", Text: d.Footer})
	}
	if len(d.Buttons) > 0 {
		buttons := templateComponent{Type: "BUTTONS"}
		for _, b := range d.Buttons {
			buttons.Buttons = append(buttons.Buttons, b.meta())
		}
		components = append(components, buttons)
	}
	return components
}

func draftFromMeta(m metaTemplate, t Template) templateDraft {
	d := templateDraft{Name: t.Name, Language: t.Language, Category: t.Category, Header: t.Header, HeaderFormat: t.HeaderFormat, Body: t.Body,
		Footer: t.Footer, Buttons: t.Buttons, Format: t.Format, Examples: map[string]string{}}
	for _, c := range m.Components {
		if strings.ToUpper(c.Type) == "HEADER" && c.Example != nil {
			for _, example := range c.Example.HeaderNamed {
				d.Examples["header:"+example.Name] = example.Value
			}
			if len(c.Example.HeaderPositional) > 0 {
				d.Examples["header:1"] = c.Example.HeaderPositional[0]
			}
		}
		if strings.ToUpper(c.Type) != "BODY" || c.Example == nil {
			continue
		}
		for _, example := range c.Example.Named {
			d.Examples[example.Name] = example.Value
		}
		var values []string
		var nested [][]string
		if json.Unmarshal(c.Example.Positional, &nested) == nil && len(nested) > 0 {
			values = nested[0]
		} else {
			_ = json.Unmarshal(c.Example.Positional, &values)
		}
		for i, field := range t.Parameters {
			if i < len(values) && t.Format == positional {
				d.Examples[field] = values[i]
			}
		}
	}
	return d
}

func (d templateDraft) matches(m metaTemplate, a templateAccount) bool {
	t, unsupported := m.definition(a)
	expectedFormat := d.Format
	if len(t.Parameters) == 0 && t.HeaderParameter == "" {
		// Meta may represent a static template with its default format.
		expectedFormat = t.Format
	}
	if unsupported != "" || m.Name != d.Name || m.Language != d.Language || t.Format != expectedFormat ||
		t.Body != d.Body || t.Footer != d.Footer || t.Header != d.Header || t.HeaderFormat != d.HeaderFormat || !slices.EqualFunc(t.Buttons, d.Buttons, sameButton) {
		return false
	}
	detected := draftFromMeta(m, t)
	fields := slices.Clone(t.Parameters)
	if t.HeaderParameter != "" {
		fields = append(fields, "header:"+t.HeaderParameter)
	}
	for _, field := range fields {
		if detected.Examples[field] != d.Examples[field] {
			return false
		}
	}
	return true
}

// sameButton compares a catalog button with the drafted one. A coupon button's
// label belongs to Meta.
func sameButton(provider, drafted templateButton) bool {
	if drafted.Type == "COPY_CODE" {
		drafted.Text = ""
	}
	return provider == drafted
}

type templateDraftRecord struct {
	ID       string        `json:"id"`
	Revision int           `json:"revision"`
	Draft    templateDraft `json:"definition"`
}

type templateAttempt struct {
	ID, Mode, WABA, State, ProviderID, Status, Category, Rejection, Failure string
	RetryAfter                                                              time.Time
	Definition                                                              templateDraft
}

func (x templateAttempt) active() bool {
	return x.State == "submitted" || x.State == "submitting" || x.State == "uncertain"
}

const draftAttemptColumns = `
	d.id,d.revision,d.definition,
	coalesce(a.id::text,''),coalesce(a.mode,''),coalesce(a.waba_id,''),coalesce(a.state,''),
	coalesce(a.provider_id,''),coalesce(a.provider_status,''),coalesce(a.provider_category,''),coalesce(a.rejection,''),
	coalesce(a.failure,''),coalesce(a.started_at+interval '2 minutes','epoch'),
	coalesce(a.definition,d.definition)`

const draftAttemptJoin = ` FROM whatsapp_template_drafts d
	LEFT JOIN LATERAL (SELECT * FROM whatsapp_template_attempts
	WHERE workspace_id=d.workspace_id AND draft_id=d.id ORDER BY started_at DESC,id DESC LIMIT 1) a ON true
	WHERE d.workspace_id=$1`

func (d *templateDraftRecord) scan(r interface{ Scan(...any) error }, a *templateAttempt) error {
	err := r.Scan(&d.ID, &d.Revision, &d.Draft, &a.ID, &a.Mode, &a.WABA, &a.State, &a.ProviderID,
		&a.Status, &a.Category, &a.Rejection, &a.Failure, &a.RetryAfter, &a.Definition)
	// Fill the defaults of definitions saved before newer fields existed.
	d.Draft.normalize()
	a.Definition.normalize()
	return err
}

func loadTemplateDraft(ctx context.Context, db templateQueryer, workspace, id string, lock bool) (templateDraftRecord, templateAttempt, error) {
	var d templateDraftRecord
	var a templateAttempt
	if !uuid(id) {
		return d, a, pgx.ErrNoRows
	}
	query := "SELECT " + draftAttemptColumns + draftAttemptJoin + " AND d.id=$2"
	if lock {
		query += " FOR UPDATE OF d"
	}
	err := d.scan(db.QueryRow(ctx, query, workspace, id), &a)
	return d, a, err
}

func (s *Server) saveTemplateDraft(w http.ResponseWriter, r *http.Request, actor actor) {
	var in struct {
		templateDraft
		Revision int `json:"revision"`
	}
	if !decode(w, r, &in) {
		return
	}
	if !in.normalize() {
		problem(w, 400, "Draft fields exceed the supported limits.")
		return
	}
	ctx := r.Context()
	tx, ok := s.userTransaction(w, r, actor)
	if !ok {
		return
	}
	defer tx.Rollback(ctx)
	if in.HeaderMedia != "" {
		fits, err := mediaFits(ctx, tx, actor.Workspace, in.HeaderMedia, in.HeaderFormat)
		if fail(w, err) {
			return
		}
		if !fits {
			problem(w, 400, wrongHeaderFile)
			return
		}
	}
	out := templateDraftRecord{Draft: in.templateDraft}
	code := http.StatusCreated
	var err error
	if id := r.PathValue("draft"); id == "" {
		err = tx.QueryRow(ctx, `INSERT INTO whatsapp_template_drafts(workspace_id,definition)
			VALUES($1,$2) RETURNING id,revision`, actor.Workspace, out.Draft).Scan(&out.ID, &out.Revision)
	} else {
		current, attempt, err := loadTemplateDraft(ctx, tx, actor.Workspace, id, true)
		if !templateDraftFound(w, err) {
			return
		}
		if attempt.active() || current.Revision != in.Revision {
			problem(w, 409, "This draft changed or was submitted. Refresh the library.")
			return
		}
		out.ID, code = current.ID, http.StatusOK
		err = tx.QueryRow(ctx, `UPDATE whatsapp_template_drafts SET definition=$3,revision=revision+1,updated_at=now()
			WHERE workspace_id=$1 AND id=$2 RETURNING revision`, actor.Workspace, out.ID, out.Draft).Scan(&out.Revision)
		if fail(w, err) {
			return
		}
	}
	if !fail(w, err) && !fail(w, tx.Commit(ctx)) {
		respond(w, code, out)
	}
}

func templateDraftFound(w http.ResponseWriter, err error) bool {
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 404, "Template draft not found.")
		return false
	}
	return !fail(w, err)
}

type templateLibraryEntry struct {
	Template
	ID          string            `json:"id"`
	DraftID     string            `json:"draft_id,omitempty"`
	Revision    int               `json:"revision,omitempty"`
	Examples    map[string]string `json:"examples,omitempty"`
	Status      string            `json:"status"`
	Rejection   string            `json:"rejection,omitempty"`
	Unsupported string            `json:"unsupported,omitempty"`
	Notice      string            `json:"notice,omitempty"`
	Editable    bool              `json:"editable"`
	CanRetry    bool              `json:"can_retry"`
	Deletable   bool              `json:"deletable"`
	Purpose     string            `json:"purpose,omitempty"`
}

type templateLibrary struct {
	Entries      []templateLibraryEntry `json:"entries"`
	Connected    bool                   `json:"connected"`
	Simulated    bool                   `json:"simulated"`
	CatalogError string                 `json:"catalog_error,omitempty"`
	// MediaHeaders is false when samples cannot be uploaded to Meta.
	MediaHeaders bool `json:"media_headers"`
}

// rejectionReason drops Meta's "NONE" placeholder, which means not rejected.
func rejectionReason(value string) string {
	if strings.EqualFold(value, "NONE") {
		return ""
	}
	return value
}

func (m metaTemplate) libraryEntry(a templateAccount) templateLibraryEntry {
	t, reason := m.definition(a)
	return templateLibraryEntry{Template: t, ID: m.ID, Status: m.Status, Rejection: rejectionReason(m.Rejection),
		Unsupported: reason, Examples: draftFromMeta(m, t).Examples,
		Deletable: templateDeletable(m.Status) && !builtinTemplate(a, m.ID)}
}

func latestProviderTemplate(catalog []metaTemplate, a templateAccount, x templateAttempt) (match *metaTemplate, occupied bool) {
	for i := range catalog {
		m := &catalog[i]
		if x.ProviderID != "" {
			if m.ID == x.ProviderID {
				return m, true
			}
			continue
		}
		if m.Name == x.Definition.Name && m.Language == x.Definition.Language {
			occupied = true
			if m.ID != "" && x.Definition.matches(*m, a) {
				match = m
			}
		}
	}
	return match, occupied
}

func (s *Server) markTemplateSubmitted(ctx context.Context, workspace, id string, m metaTemplate) error {
	_, err := s.Pool.Exec(ctx, `UPDATE whatsapp_template_attempts SET
		state='submitted',provider_id=$3,provider_status=$4,provider_category=$5,rejection=$6,failure=''
		WHERE workspace_id=$1 AND id=$2 AND state IN ('submitting','uncertain')`,
		workspace, id, m.ID, m.Status, m.Category, m.Rejection)
	return err
}

func (s *Server) templateLibrary(w http.ResponseWriter, r *http.Request, actor actor) {
	ctx := r.Context()
	a, err := readTemplateAccount(ctx, s.Pool, actor.Workspace, false)
	out := templateLibrary{Entries: []templateLibraryEntry{}, Connected: err == nil, Simulated: a.Mode == "fake"}
	out.MediaHeaders = s.MetaAppID != "" || (s.Local && a.Mode == "fake")
	var catalog []metaTemplate
	if err == nil {
		catalog, err = s.templateCatalog(ctx, actor.Workspace, a)
		if err == nil {
			current, currentErr := readTemplateAccount(ctx, s.Pool, actor.Workspace, false)
			if currentErr != nil || !sameTemplateAccount(current, a) {
				catalog, err = nil, templateConnection
			}
		}
	}
	if err != nil {
		out.CatalogError = templateCatalogError(err)
	}
	type record struct {
		draft   templateDraftRecord
		attempt templateAttempt
	}
	rows, err := s.Pool.Query(ctx, "SELECT "+draftAttemptColumns+draftAttemptJoin+" ORDER BY d.updated_at DESC,d.id", actor.Workspace)
	if fail(w, err) {
		return
	}
	defer rows.Close()
	var records []record
	for rows.Next() {
		var row record
		if fail(w, row.draft.scan(rows, &row.attempt)) {
			return
		}
		records = append(records, row)
	}
	if fail(w, rows.Err()) {
		return
	}
	linked := map[string]bool{}
	for _, row := range records {
		d, x := row.draft, row.attempt
		fields, _ := templateFields(d.Draft.Body, d.Draft.Format)
		if fields == nil {
			fields = []string{}
		}
		item := templateLibraryEntry{
			Template: Template{Name: d.Draft.Name, Language: d.Draft.Language, Header: d.Draft.Header, Body: d.Draft.Body,
				Footer: d.Draft.Footer, Buttons: d.Draft.Buttons, Parameters: fields, Category: d.Draft.Category,
				Format: d.Draft.Format, Simulated: a.Mode == "fake",
				HeaderFormat: d.Draft.HeaderFormat, SampleMedia: d.Draft.HeaderMedia, Place: d.Draft.Place},
			ID: d.ID, DraftID: d.ID, Revision: d.Revision, Status: "DRAFT", Editable: !x.active(), Examples: d.Draft.Examples, Deletable: true, Purpose: d.Draft.Purpose,
		}
		if x.State == "failed" && d.Draft.Name == x.Definition.Name && d.Draft.Language == x.Definition.Language {
			item.Notice = x.Failure
		}
		if x.active() {
			item.Simulated = x.Mode == "fake"
			item.Status, item.Rejection = "SUBMISSION_UNCONFIRMED", rejectionReason(x.Rejection)
			if x.State == "submitted" {
				item.Status = x.Status
			}
			item.Deletable = templateDeletable(item.Status)
			if x.Category != "" {
				item.Category = x.Category
			}
			if !out.Connected || a.Mode != x.Mode || a.WABA != x.WABA {
				item.Notice = "Connect the original WhatsApp Business Account to refresh this submission."
			} else if out.CatalogError == "" {
				match, occupied := latestProviderTemplate(catalog, a, x)
				switch {
				case match != nil:
					if x.ProviderID == "" && fail(w, s.markTemplateSubmitted(ctx, actor.Workspace, x.ID, *match)) {
						return
					}
					if x.ProviderID != "" && (x.Status != match.Status || x.Category != match.Category || x.Rejection != match.Rejection) {
						_, err := s.Pool.Exec(ctx, `UPDATE whatsapp_template_attempts
							SET provider_status=$4,provider_category=$5,rejection=$6
							WHERE workspace_id=$1 AND id=$2 AND provider_id=$3
							AND provider_status=$7 AND provider_category=$8 AND rejection=$9`,
							actor.Workspace, x.ID, x.ProviderID, match.Status, match.Category, match.Rejection,
							x.Status, x.Category, x.Rejection)
						if fail(w, err) {
							return
						}
					}
					item = match.libraryEntry(a)
					item.Deletable = templateDeletable(match.Status) || templateDeleted(match.Status)
					item.SampleMedia, item.Place, item.Purpose = x.Definition.HeaderMedia, x.Definition.Place, d.Draft.Purpose
					item.ID, item.DraftID, item.Revision = d.ID, d.ID, d.Revision
					// Retain reviewer examples from the submitted draft when Meta
					// omits them for the same body definition.
					if item.Body == x.Definition.Body && item.Format == x.Definition.Format && len(item.Examples) == 0 {
						item.Examples = x.Definition.Examples
					}
					linked[match.ID] = true
				case x.State == "submitted":
					item.Notice = "This submitted template is currently missing from Meta’s catalog."
					// Nothing is left at Meta, whatever its last status was.
					item.Deletable = true
				case occupied:
					item.Notice = "Meta has a different template with this name and language. Review it in WhatsApp Manager."
				case time.Now().After(x.RetryAfter):
					item.CanRetry = true
					item.Notice = "Meta did not return a matching template. You can check again and retry."
				default:
					item.Notice = "Awaiting confirmation from Meta. Refresh in a few minutes."
				}
			}
		}
		out.Entries = append(out.Entries, item)
	}
	for _, m := range catalog {
		if m.ID == "" || !linked[m.ID] {
			out.Entries = append(out.Entries, m.libraryEntry(a))
		}
	}
	respond(w, 200, out)
}

func sameTemplateAccount(a, b templateAccount) bool {
	return a.Mode == b.Mode && a.WABA == b.WABA && a.Phone == b.Phone && bytes.Equal(a.Secret, b.Secret)
}

func (s *Server) submitTemplateDraft(w http.ResponseWriter, r *http.Request, actor actor) {
	var in struct {
		Revision int  `json:"revision"`
		Retry    bool `json:"retry"`
	}
	if !decode(w, r, &in) {
		return
	}
	ctx := r.Context()
	id := r.PathValue("draft")
	d, x, err := loadTemplateDraft(ctx, s.Pool, actor.Workspace, id, false)
	if !templateDraftFound(w, err) {
		return
	}
	if d.Revision != in.Revision {
		problem(w, 409, "This draft changed. Refresh the library.")
		return
	}
	if x.State == "submitted" {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if detail := d.Draft.validate(); detail != "" {
		problem(w, 400, detail)
		return
	}
	a, err := readTemplateAccount(ctx, s.Pool, actor.Workspace, false)
	if err != nil {
		problem(w, 409, templateCatalogError(err))
		return
	}
	if x.active() && (x.Mode != a.Mode || x.WABA != a.WABA) {
		problem(w, 409, "Connect the original WhatsApp Business Account to check this submission.")
		return
	}
	catalog, err := s.templateCatalog(ctx, actor.Workspace, a)
	if err != nil {
		problem(w, 503, templateCatalogError(err))
		return
	}
	search := x
	search.Definition = d.Draft
	match, occupied := latestProviderTemplate(catalog, a, search)
	if x.active() && match != nil {
		if !fail(w, s.markTemplateSubmitted(ctx, actor.Workspace, x.ID, *match)) {
			w.WriteHeader(http.StatusNoContent)
		}
		return
	}
	if occupied {
		problem(w, 409, "Meta already has a template with this name and language. Choose a different name.")
		return
	}
	if x.active() && (!in.Retry || time.Now().Before(x.RetryAfter)) {
		problem(w, 409, "The previous submission is awaiting confirmation. Refresh the library before retrying.")
		return
	}

	// The sample goes first, so a failed upload leaves only the draft.
	var sample string
	if _, media := templateMedia[d.Draft.HeaderFormat]; media {
		fits, err := mediaFits(ctx, s.Pool, actor.Workspace, d.Draft.HeaderMedia, d.Draft.HeaderFormat)
		if fail(w, err) {
			return
		}
		if !fits {
			problem(w, 400, wrongHeaderFile)
			return
		}
		if !(s.Local && a.Mode == "fake") {
			if s.MetaAppID == "" {
				problem(w, 409, "Media headers need the Meta app ID to be configured.")
				return
			}
			token, err := s.unseal(a.Secret)
			if fail(w, err) {
				return
			}
			if sample, err = s.uploadTemplateSample(ctx, actor.Workspace, d.Draft.HeaderMedia, string(token)); err != nil {
				problem(w, 503, "Could not send the sample file to Meta. Try again.")
				return
			}
		}
	}

	// Persist intent before contacting Meta. The POST deadline is shorter than
	// the database retry delay, including when the process stops after commit.
	post, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	tx, ok := s.userTransaction(w, r, actor)
	if !ok {
		return
	}
	defer tx.Rollback(ctx)
	current, last, err := loadTemplateDraft(ctx, tx, actor.Workspace, id, true)
	if !templateDraftFound(w, err) {
		return
	}
	locked, err := readTemplateAccount(ctx, tx, actor.Workspace, true)
	if err != nil || !sameTemplateAccount(a, locked) || current.Revision != d.Revision || last.ID != x.ID || last.State != x.State {
		problem(w, 409, "The draft or connection changed. Refresh the library.")
		return
	}
	if x.active() {
		result, err := tx.Exec(ctx, `UPDATE whatsapp_template_attempts SET state='absent'
			WHERE workspace_id=$1 AND id=$2 AND state=$3 AND clock_timestamp() >= started_at+interval '2 minutes'`, actor.Workspace, x.ID, x.State)
		if fail(w, err) {
			return
		}
		if result.RowsAffected() != 1 {
			problem(w, 409, "Awaiting confirmation from Meta. Refresh the library.")
			return
		}
	}
	var attempt string
	err = tx.QueryRow(ctx, `INSERT INTO whatsapp_template_attempts(workspace_id,draft_id,mode,waba_id,name,language,definition,state)
		VALUES($1,$2,$3,$4,$5,$6,$7,'submitting') RETURNING id`, actor.Workspace, id, a.Mode, a.WABA, d.Draft.Name, d.Draft.Language, d.Draft).Scan(&attempt)
	var conflict *pgconn.PgError
	if errors.As(err, &conflict) && conflict.Code == "23505" {
		problem(w, 409, "A draft is already using this template name and language.")
		return
	}
	if fail(w, err) || fail(w, tx.Commit(ctx)) {
		return
	}

	m, err := s.createMetaTemplate(post, a, attempt, d.Draft, sample)
	save, stop := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer stop()
	if err == nil {
		if !fail(w, s.markTemplateSubmitted(save, actor.Workspace, attempt, m)) {
			w.WriteHeader(http.StatusNoContent)
		}
		return
	}
	state, detail, code := "uncertain", "Meta could not confirm the submission. Refresh the library to reconcile it.", 503
	var pe providerError
	if errors.As(err, &pe) {
		if pe.permissions() {
			state, detail, code = "failed", templateCatalogError(err), 403
		} else if pe.status >= 400 && pe.status < 500 && pe.status != 408 && pe.status != 409 && pe.status != 429 {
			// Even a validation error can be a duplicate returned after another
			// creator raced the preflight. A new submit still checks Meta first.
			state, detail, code = "failed", "Meta rejected the submission request. Check the name, text and examples, then try again.", 422
		}
	}
	_, err = s.Pool.Exec(save, `UPDATE whatsapp_template_attempts SET state=$3,failure=$4
		WHERE workspace_id=$1 AND id=$2 AND state='submitting'`, actor.Workspace, attempt, state, detail)
	if !fail(w, err) {
		problem(w, code, detail)
	}
}

// hasVariables checks header and body apart: each has its own limit.
func (d templateDraft) hasVariables() bool {
	return templateVariable.MatchString(d.Header) || templateVariable.MatchString(d.Body)
}

func (s *Server) createMetaTemplate(ctx context.Context, a templateAccount, attempt string, d templateDraft, sample string) (metaTemplate, error) {
	if s.Local && a.Mode == "fake" {
		m := metaTemplate{ID: "simulated-" + attempt, Category: d.Category, Status: "APPROVED"}
		if strings.HasPrefix(d.Name, "simulate_rejection_") {
			m.Status, m.Rejection = "REJECTED", "Simulated rejection for review practice."
		}
		return m, nil
	}
	var out metaTemplate
	token, err := s.unseal(a.Secret)
	if err != nil {
		return out, err
	}
	components := d.components()
	if sample != "" {
		components[0].Example = &templateComponentExample{HeaderHandle: []string{sample}}
	}
	data := map[string]any{"name": d.Name, "language": d.Language, "category": d.Category, "components": components}
	if d.hasVariables() {
		data["parameter_format"] = d.Format
	}
	payload, _ := json.Marshal(data)
	err = s.graph(ctx, "POST", a.WABA+"/message_templates", string(token), payload, "application/json", &out)
	if err == nil && (out.ID == "" || out.Status == "") {
		err = errors.New("Meta returned an incomplete template submission")
	}
	return out, err
}

func (s *Server) simulatedTemplateCatalog(ctx context.Context, workspace string, a templateAccount) ([]metaTemplate, error) {
	catalog := []metaTemplate{
		{ID: "simulated-hello-world", Name: "hello_world", Language: "en_US", Category: "UTILITY", Status: "APPROVED",
			Components: []templateComponent{{Type: "BODY", Text: "Hello! Thank you for contacting our business. How may we help?"}}},
		{ID: "simulated-order-update", Name: "order_update", Language: "en_US", Category: "UTILITY", Status: "APPROVED",
			Components: []templateComponent{{Type: "BODY", Text: "Hi {{1}}, your order {{2}} is on its way."}}},
		{ID: "simulated-order-update-gb", Name: "order_update", Language: "en_GB", Category: "UTILITY", Status: "APPROVED",
			Components: []templateComponent{{Type: "BODY", Text: "Hello {{1}}, your order {{2}} is on its way."}}},
	}
	rows, err := s.Pool.Query(ctx, `SELECT provider_id,provider_status,provider_category,rejection,definition
		FROM whatsapp_template_attempts WHERE workspace_id=$1 AND mode='fake' AND waba_id=$2 AND state='submitted'`, workspace, a.WABA)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var m metaTemplate
		var d templateDraft
		if err := rows.Scan(&m.ID, &m.Status, &m.Category, &m.Rejection, &d); err != nil {
			return nil, err
		}
		d.normalize()
		m.Name, m.Language, m.Format, m.Components = d.Name, d.Language, d.Format, d.components()
		catalog = append(catalog, m)
	}
	return catalog, rows.Err()
}
