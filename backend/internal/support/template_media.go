package support

import (
	"bytes"
	"context"
	"errors"
	"mime/multipart"
	"net/textproto"
	"net/url"
	"slices"
	"strconv"

	"github.com/jackc/pgx/v5"
)

// templateMedia lists the media header formats and the file type each takes.
var templateMedia = map[string][]string{
	"IMAGE":    {"image/png", "image/jpeg"},
	"VIDEO":    {"video/mp4"},
	"DOCUMENT": {"application/pdf"},
}

var fileExtensions = map[string]string{"image/png": ".png", "image/jpeg": ".jpg", "application/pdf": ".pdf", "video/mp4": ".mp4"}

// mediaKind is the message type Meta expects for a file.
func mediaKind(contentType string) string {
	switch contentType {
	case "application/pdf":
		return "document"
	case "video/mp4":
		return "video"
	}
	return "image"
}

// mediaFits reports whether the workspace's file suits the header format.
func mediaFits(ctx context.Context, db templateQueryer, workspace, id, format string) (bool, error) {
	if !uuid(id) {
		return false, nil
	}
	var ct string
	err := db.QueryRow(ctx, `SELECT content_type FROM media WHERE workspace_id=$1 AND id=$2`, workspace, id).Scan(&ct)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return err == nil && slices.Contains(templateMedia[format], ct), err
}

const wrongHeaderFile = "Choose a file that matches the header type."

// uploadTemplateSample gives Meta's reviewers the sample through the Resumable
// Upload API and returns the handle the template refers to.
func (s *Server) uploadTemplateSample(ctx context.Context, workspace, media, token string) (string, error) {
	var ct string
	var data []byte
	if err := s.Pool.QueryRow(ctx, `SELECT content_type,data FROM media WHERE workspace_id=$1 AND id=$2`, workspace, media).Scan(&ct, &data); err != nil {
		return "", err
	}
	query := url.Values{"file_name": {"sample" + fileExtensions[ct]}, "file_length": {strconv.Itoa(len(data))}, "file_type": {ct}}
	var session struct {
		ID string `json:"id"`
	}
	if err := s.graph(ctx, "POST", s.MetaAppID+"/uploads?"+query.Encode(), token, nil, "", &session); err != nil {
		return "", err
	}
	if session.ID == "" {
		return "", errors.New("Meta returned no upload session")
	}
	var out struct {
		Handle string `json:"h"`
	}
	err := s.graphRequest(ctx, "POST", session.ID, map[string]string{"Authorization": "OAuth " + token, "file_offset": "0"}, data, &out)
	if err == nil && out.Handle == "" {
		err = errors.New("Meta returned no sample handle")
	}
	return out.Handle, err
}

// uploadPhoneMedia stores a file with Meta for one message.
func (s *Server) uploadPhoneMedia(ctx context.Context, phone, token, contentType string, data []byte) (string, error) {
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	_ = mw.WriteField("messaging_product", "whatsapp")
	_ = mw.WriteField("type", contentType)
	// CreateFormFile would label the file application/octet-stream, which Meta refuses.
	part, err := mw.CreatePart(textproto.MIMEHeader{
		"Content-Disposition": {`form-data; name="file"; filename="attachment` + fileExtensions[contentType] + `"`},
		"Content-Type":        {contentType},
	})
	if err != nil {
		return "", err
	}
	_, _ = part.Write(data)
	_ = mw.Close()
	var uploaded struct {
		ID string `json:"id"`
	}
	err = s.graph(ctx, "POST", phone+"/media", token, buf.Bytes(), mw.FormDataContentType(), &uploaded)
	return uploaded.ID, err
}

// setTemplateSamples points each media-header template at the sample this
// workspace uploaded for it, so an agent may choose to send that file, and
// gives each location header the place this workspace saved for it.
func (s *Server) setTemplateSamples(ctx context.Context, workspace string, templates []Template) error {
	for i := range templates {
		t := &templates[i]
		if t.HeaderFormat == "" {
			continue
		}
		if t.HeaderFormat == locationHeader {
			err := s.Pool.QueryRow(ctx, `SELECT definition->'usual_place' FROM whatsapp_template_drafts
				WHERE workspace_id=$1 AND definition->>'name'=$2 AND definition->>'language'=$3 AND definition->>'header_format'=$4
				AND definition ? 'usual_place' ORDER BY updated_at DESC LIMIT 1`,
				workspace, t.Name, t.Language, t.HeaderFormat).Scan(&t.Place)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
			continue
		}
		err := s.Pool.QueryRow(ctx, `SELECT definition->>'header_media_id' FROM whatsapp_template_drafts
			WHERE workspace_id=$1 AND definition->>'name'=$2 AND definition->>'language'=$3 AND definition->>'header_format'=$4
			AND coalesce(definition->>'header_media_id','')<>'' ORDER BY updated_at DESC LIMIT 1`,
			workspace, t.Name, t.Language, t.HeaderFormat).Scan(&t.SampleMedia)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
	}
	return nil
}
