package support

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// templateDeletable is false for statuses Meta will not delete again.
func templateDeletable(status string) bool {
	return !slices.Contains([]string{"DISABLED", "PENDING_DELETION", "DELETED"}, strings.ToUpper(status))
}

// templateDeleted reports a template Meta still lists after deleting it.
func templateDeleted(status string) bool {
	return strings.EqualFold(status, "PENDING_DELETION") || strings.EqualFold(status, "DELETED")
}

// finishAfterDisconnect keeps a deletion going when the page is closed, so
// Meta and Relay do not end up disagreeing. Meta calls have their own timeout.
func finishAfterDisconnect(r *http.Request) (*http.Request, context.CancelFunc) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 30*time.Second)
	return r.WithContext(ctx), cancel
}

// builtinTemplate reports the simulator's practice templates, which have no record to remove.
func builtinTemplate(a templateAccount, id string) bool {
	return a.Mode == "fake" && strings.HasPrefix(id, "simulated-")
}

// deleteTemplate removes one library entry: a draft, or a template that only Meta holds.
func (s *Server) deleteTemplate(w http.ResponseWriter, r *http.Request, actor actor) {
	entry := r.PathValue("entry")
	r, cancel := finishAfterDisconnect(r)
	defer cancel()
	if uuid(entry) {
		s.deleteTemplateDraft(w, r, actor, entry)
		return
	}
	ctx := r.Context()
	a, catalog, ok := s.deletionCatalog(w, ctx, actor.Workspace)
	if !ok {
		return
	}
	for _, m := range catalog {
		if m.ID != entry {
			continue
		}
		if builtinTemplate(a, m.ID) {
			problem(w, 409, "Built-in practice templates cannot be deleted.")
			return
		}
		if !s.removeMetaTemplate(w, ctx, a, m) {
			return
		}
		break
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) deletionCatalog(w http.ResponseWriter, ctx context.Context, workspace string) (templateAccount, []metaTemplate, bool) {
	a, err := readTemplateAccount(ctx, s.Pool, workspace, false)
	if err != nil {
		problem(w, 409, templateCatalogError(err))
		return a, nil, false
	}
	catalog, err := s.templateCatalog(ctx, workspace, a)
	if err != nil {
		problem(w, 503, templateCatalogError(err))
		return a, nil, false
	}
	return a, catalog, true
}

// removeMetaTemplate deletes one language of a template. Meta deletes every
// language when the ID is missing, so both values are required.
func (s *Server) removeMetaTemplate(w http.ResponseWriter, ctx context.Context, a templateAccount, m metaTemplate) bool {
	if !templateDeletable(m.Status) {
		problem(w, 409, "Meta does not allow this template to be deleted in its current status.")
		return false
	}
	if s.Local && a.Mode == "fake" {
		return true
	}
	if m.ID == "" || m.Name == "" {
		problem(w, 409, "Delete this template in WhatsApp Manager.")
		return false
	}
	token, err := s.unseal(a.Secret)
	if fail(w, err) {
		return false
	}
	var out struct{ Success bool }
	query := url.Values{"hsm_id": {m.ID}, "name": {m.Name}}
	err = s.graph(ctx, "DELETE", a.WABA+"/message_templates?"+query.Encode(), string(token), nil, "", &out)
	if err == nil && out.Success {
		return true
	}
	var pe providerError
	switch {
	case errors.As(err, &pe) && pe.permissions():
		problem(w, 403, templateCatalogError(err))
	case errors.As(err, &pe) && pe.status >= 400 && pe.status < 500 && pe.status != 408 && pe.status != 429:
		problem(w, 422, "Meta refused to delete this template. Check it in WhatsApp Manager.")
	default:
		problem(w, 503, "Meta did not confirm the deletion. The template is still listed; try again.")
	}
	return false
}

func (s *Server) deleteTemplateDraft(w http.ResponseWriter, r *http.Request, actor actor, id string) {
	ctx := r.Context()
	d, x, err := loadTemplateDraft(ctx, s.Pool, actor.Workspace, id, false)
	if !templateDraftFound(w, err) {
		return
	}
	// Only a submitted or unconfirmed draft can exist at Meta.
	if x.active() {
		a, catalog, ok := s.deletionCatalog(w, ctx, actor.Workspace)
		if !ok {
			return
		}
		if x.Mode != a.Mode || x.WABA != a.WABA {
			problem(w, 409, "Connect the original WhatsApp Business Account to delete this template.")
			return
		}
		match, _ := latestProviderTemplate(catalog, a, x)
		// Meta may not list a new submission yet, with or without an ID.
		if match == nil && time.Now().Before(x.RetryAfter) {
			problem(w, 409, "Meta does not list this submission yet. Delete it in a few minutes.")
			return
		}
		if match != nil && !templateDeleted(match.Status) && !s.removeMetaTemplate(w, ctx, a, *match) {
			return
		}
	}
	tx, ok := s.userTransaction(w, r, actor)
	if !ok {
		return
	}
	defer tx.Rollback(ctx)
	current, last, err := loadTemplateDraft(ctx, tx, actor.Workspace, id, true)
	if errors.Is(err, pgx.ErrNoRows) {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if fail(w, err) {
		return
	}
	// A submission that started meanwhile must not lose its record.
	if current.Revision != d.Revision || last.ID != x.ID || last.State != x.State {
		problem(w, 409, "The draft changed. Refresh the library.")
		return
	}
	_, err = tx.Exec(ctx, `DELETE FROM whatsapp_template_drafts WHERE workspace_id=$1 AND id=$2`, actor.Workspace, id)
	if !fail(w, err) && !fail(w, tx.Commit(ctx)) {
		w.WriteHeader(http.StatusNoContent)
	}
}
