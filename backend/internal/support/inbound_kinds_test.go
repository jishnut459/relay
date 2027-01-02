package support

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
)

const wordType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

func TestAttachmentContentMustMatchItsType(t *testing.T) {
	iso := func(brand string) []byte { return []byte("\x00\x00\x00\x18ftyp" + brand + "\x00\x00\x00\x00") }
	for _, test := range []struct {
		name, contentType string
		data              []byte
		want              bool
	}{
		{"voice", "audio/ogg", []byte("OggS\x00\x02"), true},
		{"m4a", "audio/mp4", iso("M4A "), true},
		{"mp3 with tags", "audio/mpeg", []byte("ID3\x03"), true},
		{"mp3 without tags", "audio/mpeg", []byte{0xff, 0xfb, 0x90, 0x00}, true},
		{"aac", "audio/aac", []byte{0xff, 0xf1, 0x50, 0x80}, true},
		{"amr", "audio/amr", []byte("#!AMR\n\x3c"), true},
		{"iPhone video", "video/mp4", iso("isom"), true},
		{"3gp", "video/3gpp", iso("3gp4"), true},
		{"sticker", "image/webp", []byte("RIFF\x24\x00\x00\x00WEBPVP8 "), true},
		{"word", wordType, []byte("PK\x03\x04\x14"), true},
		{"old excel", "application/vnd.ms-excel", []byte("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"), true},
		{"text", "text/plain", []byte("Two boxes, please"), true},
		{"page as picture", "image/png", []byte("<html>"), false},
		{"program as word", wordType, []byte("MZ\x90\x00"), false},
		{"page as voice", "audio/ogg", []byte("<html>"), false},
		{"program as text", "text/plain", []byte("MZ\x90\x00\x03\x00"), false},
		{"empty", "video/mp4", nil, false},
		{"program", "application/x-msdownload", []byte("MZ"), false},
	} {
		if got := attachmentMatches(test.contentType, test.data); got != test.want {
			t.Errorf("%s: got %v", test.name, got)
		}
	}
}

func TestAttachmentFileName(t *testing.T) {
	for _, test := range [][3]string{
		{"Invoice-January.pdf", "application/pdf", "Invoice-January.pdf"},
		{"Invoice.PDF", "application/pdf", "Invoice.PDF"},
		{"photo.jpeg", "image/jpeg", "photo.jpeg"},
		{"../../etc/invoice.pdf", "application/pdf", "invoice.pdf"},
		{`C:\files\order.docx`, wordType, "order.docx"},
		{"invoice.exe", "application/pdf", "invoice.exe.pdf"},
		{"bill\u202efdp.exe", "application/pdf", "billfdp.exe.pdf"},
		{"ബിൽ.pdf", "application/pdf", "ബിൽ.pdf"},
		{"a\r\nb.pdf", "application/pdf", "ab.pdf"},
		{"", "application/pdf", ""},
		{"..", "application/pdf", ""},
		{strings.Repeat("ബ", 300) + ".pdf", "application/pdf", strings.Repeat("ബ", 120) + ".pdf"},
	} {
		if got := attachmentName(test[0], test[1]); got != test[2] {
			t.Errorf("%q: got %q", test[0], got)
		}
	}
}

// metaFile answers as Meta does for one file.
func metaFile(contentType string, data []byte) *http.Client {
	sum := sha256.Sum256(data)
	return &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		ct, body := contentType, data
		if r.URL.Host == "graph.facebook.com" {
			ct = "application/json"
			body, _ = json.Marshal(map[string]any{"id": strings.TrimPrefix(r.URL.Path, "/v24.0/"), "url": "https://lookaside.fbsbx.com/whatsapp_business/attachments/?hash=x", "mime_type": contentType, "file_size": len(data), "sha256": hex.EncodeToString(sum[:])})
		}
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {ct}}, Body: io.NopCloser(bytes.NewReader(body)), ContentLength: -1}, nil
	})}
}

func TestVoiceTypeIgnoresItsCodec(t *testing.T) {
	s := &Server{GraphVersion: "v24.0", HTTPClient: metaFile("audio/ogg", []byte("OggS\x00\x02voice"))}
	_, ct, err := s.downloadInbound(context.Background(), mediaSource{ID: "1", MIME: "audio/ogg; codecs=opus"}, "456", "token")
	if err != nil || ct != "audio/ogg" {
		t.Fatal(ct, err)
	}
}

func TestCustomerMessageKinds(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Key: key, GraphVersion: "v24.0", AppSecret: "test-webhook-secret"}
	if err := s.Queue(ctx, false); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect("http://localhost:3000", mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("kinds-owner@example.test")
	wid, other := owner.workspace("Kinds"), owner.workspace("Other")
	secret, _ := s.seal([]byte("token"))
	for workspace, phone := range map[string]string{wid: "456", other: "457"} {
		if _, err := pool.Exec(ctx, `INSERT INTO connections(workspace_id,mode,phone_id,waba_id,secret,status) VALUES($1,'live',$2,'789',$3,'connected')`, workspace, phone, secret); err != nil {
			t.Fatal(err)
		}
	}
	type shown struct {
		ID        string  `json:"id"`
		Body      string  `json:"body"`
		State     string  `json:"media_state"`
		Failure   string  `json:"media_failure"`
		MediaID   *string `json:"media_id"`
		MediaSize *int    `json:"media_size"`
		Details   *struct {
			FileName string `json:"file_name"`
			Voice    bool   `json:"voice"`
			Location *struct {
				Latitude, Longitude float64
				Name, Address       string
			} `json:"location"`
			Contacts []struct {
				Name   string   `json:"name"`
				Phones []string `json:"phones"`
			} `json:"contacts"`
		} `json:"details"`
		Quoted *struct {
			ID        *string `json:"id"`
			Direction string  `json:"direction"`
			Body      string  `json:"body"`
		} `json:"quoted"`
	}
	// receive handles one message as its webhook does and returns it as the inbox shows it.
	receive := func(phone, from, id, message string) shown {
		t.Helper()
		var value map[string]any
		if err := json.Unmarshal([]byte(`{"metadata":{"phone_number_id":"`+phone+`"},"messages":[{"id":"`+id+`","from":"`+from+`",`+message+`}]}`), &value); err != nil {
			t.Fatal(err)
		}
		body := envelop(value)
		if err := s.ingest(ctx, body); err != nil {
			t.Fatal(err)
		}
		digest := sha256.Sum256(body)
		var event string
		if err := pool.QueryRow(ctx, `SELECT id FROM webhook_events WHERE digest=$1`, hex.EncodeToString(digest[:])).Scan(&event); err != nil {
			t.Fatal(err)
		}
		if err := s.processEvent(ctx, event); err != nil {
			t.Fatal(err)
		}
		var workspace, chat, row, state string
		if err := pool.QueryRow(ctx, `SELECT workspace_id,conversation_id,id,media_state FROM messages WHERE provider_id=$1`, id).Scan(&workspace, &chat, &row, &state); err != nil {
			t.Fatal(err)
		}
		if state == "pending" {
			if err := (&mediaWorker{s: s}).Work(ctx, &river.Job[MediaArgs]{JobRow: &rivertype.JobRow{Attempt: 1}, Args: MediaArgs{Workspace: workspace, Message: row}}); err != nil {
				t.Fatal(err)
			}
		}
		var page []shown
		if err := json.Unmarshal(owner.request("GET", "/api/v1/workspaces/"+workspace+"/conversations/"+chat+"/messages", nil, 200), &page); err != nil {
			t.Fatal(err)
		}
		for _, m := range page {
			if m.ID == row {
				return m
			}
		}
		t.Fatal("message not listed")
		return shown{}
	}
	customer := "919876543210"

	place := receive("456", customer, "wamid.place", `"type":"location","location":{"latitude":9.9312,"longitude":76.2673,"name":"Relay Bakes","address":"MG Road, Kochi","url":"https://evil.invalid"}`)
	if l := place.Details.Location; l == nil || l.Latitude != 9.9312 || l.Longitude != 76.2673 || l.Name != "Relay Bakes" || l.Address != "MG Road, Kochi" || place.Body != "[location message]" {
		t.Fatalf("%+v", place)
	}
	if bad := receive("456", customer, "wamid.bad.place", `"type":"location","location":{"latitude":912,"longitude":1}`); bad.Details != nil {
		t.Fatalf("%+v", bad.Details)
	}

	card := receive("456", customer, "wamid.card", `"type":"contacts","contacts":[{"name":{"formatted_name":"Anu Nair"},"phones":[{"phone":"+91 98765 00002","wa_id":"919876500002"}]},{"name":{"formatted_name":"No Phone"}}]`)
	if c := card.Details.Contacts; len(c) != 2 || c[0].Name != "Anu Nair" || len(c[0].Phones) != 1 || c[0].Phones[0] != "+91 98765 00002" || c[1].Phones == nil {
		t.Fatalf("%+v", card.Details)
	}

	reply := receive("456", customer, "wamid.reply", `"type":"text","text":{"body":"This one"},"context":{"from":"1","id":"wamid.place"}`)
	if q := reply.Quoted; q == nil || q.ID == nil || *q.ID != place.ID || q.Direction != "inbound" || q.Body != "[location message]" {
		t.Fatalf("%+v", reply.Quoted)
	}
	if place.Quoted != nil {
		t.Fatal("plain message quotes something")
	}
	// A message of another customer or workspace is never shown as the original.
	for phone, from := range map[string]string{"456": "919876543299", "457": customer} {
		stranger := receive(phone, from, "wamid.stranger."+phone, `"type":"text","text":{"body":"Hi"},"context":{"id":"wamid.place"}`)
		if q := stranger.Quoted; q == nil || q.ID != nil || q.Body != "" {
			t.Fatalf("%+v", stranger.Quoted)
		}
	}

	s.HTTPClient = metaFile("audio/ogg", []byte("OggS\x00\x02voice"))
	voice := receive("456", customer, "wamid.voice", `"type":"audio","audio":{"id":"11","mime_type":"audio/ogg; codecs=opus","voice":true}`)
	if voice.State != "ready" || voice.Body != "[voice message]" || !voice.Details.Voice || voice.MediaSize == nil || *voice.MediaSize != 11 {
		t.Fatalf("%+v", voice)
	}

	word := []byte("PK\x03\x04 a Word file")
	s.HTTPClient = metaFile(wordType, word)
	document := receive("456", customer, "wamid.word", `"type":"document","document":{"id":"12","mime_type":"`+wordType+`","filename":"Price list.docx","caption":"New prices"}`)
	if document.State != "ready" || document.Body != "New prices" || document.Details.FileName != "Price list.docx" {
		t.Fatalf("%+v", document)
	}
	file, _ := http.NewRequest("GET", server.URL+"/api/v1/workspaces/"+wid+"/media/"+*document.MediaID, nil)
	file.Header.Set("Range", "bytes=0-3")
	file.AddCookie(owner.cookie)
	res, err := http.DefaultClient.Do(file)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	// Players seek by asking for parts of the file.
	part, _ := io.ReadAll(res.Body)
	if res.StatusCode != 206 || string(part) != "PK\x03\x04" || res.Header.Get("Content-Type") != wordType {
		t.Fatal(res.StatusCode, part, res.Header)
	}
	if got := res.Header.Get("Content-Disposition"); got != `attachment; filename="Price list.docx"` {
		t.Fatal(got)
	}

	program := receive("456", customer, "wamid.program", `"type":"document","document":{"id":"13","mime_type":"application/x-msdownload","filename":"setup.exe"}`)
	if program.State != "unsupported" || program.MediaID != nil || program.Details.FileName != "setup.exe" {
		t.Fatalf("%+v", program)
	}

	s.HTTPClient = metaFile("video/mp4", append([]byte("\x00\x00\x00\x18ftypisom"), make([]byte, maxAttachment-12)...))
	if largest := receive("456", customer, "wamid.largest", `"type":"video","video":{"id":"14","mime_type":"video/mp4"}`); largest.State != "ready" || *largest.MediaSize != 16<<20 {
		t.Fatalf("%+v", largest)
	}
	s.HTTPClient = metaFile("application/pdf", append([]byte("%PDF-1.4"), make([]byte, maxAttachment)...))
	// Trying again cannot help, so this does not offer it.
	if huge := receive("456", customer, "wamid.huge", `"type":"document","document":{"id":"15","mime_type":"application/pdf","filename":"Plans.pdf"}`); huge.State != "unsupported" || !strings.Contains(huge.Failure, "16 MB") || huge.Details.FileName != "Plans.pdf" {
		t.Fatalf("%+v", huge)
	}
}
