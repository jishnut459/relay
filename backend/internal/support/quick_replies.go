package support

import (
	"errors"
	"net/http"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type quickReplyInput struct {
	Name    string `json:"name"`
	Body    string `json:"body"`
	MediaID string `json:"media_id"`
}

func (in *quickReplyInput) validate() string {
	in.Name = strings.TrimSpace(in.Name)
	if !utf8.ValidString(in.Name) || utf8.RuneCountInString(in.Name) < 1 || utf8.RuneCountInString(in.Name) > 120 || strings.ContainsAny(in.Name, "/\\") || strings.IndexFunc(in.Name, unicode.IsControl) >= 0 {
		return "Name must be 1–120 characters without slashes or control characters"
	}
	if !utf8.ValidString(in.Body) || strings.ContainsRune(in.Body, 0) || len(in.Body) > 4096 || (strings.TrimSpace(in.Body) == "" && in.MediaID == "") {
		return "Provide response text (up to 4096 bytes) or an attachment"
	}
	if in.MediaID != "" && !uuid(in.MediaID) {
		return "Invalid attachment"
	}
	return ""
}

func (s *Server) quickReplies(w http.ResponseWriter, r *http.Request, a actor) {
	s.list(w, r, `SELECT jsonb_build_object('id',q.id,'name',q.name,'body',q.body,'media_id',coalesce(q.media_id::text,''),'content_type',coalesce(m.content_type,''),'use_count',q.use_count,'updated_at',q.updated_at) FROM quick_replies q LEFT JOIN media m ON m.workspace_id=q.workspace_id AND m.id=q.media_id WHERE q.workspace_id=$1 ORDER BY q.use_count DESC,lower(q.name),q.id`, a.Workspace)
}

func (s *Server) saveQuickReply(w http.ResponseWriter, r *http.Request, a actor) {
	var in quickReplyInput
	if !decode(w, r, &in) {
		return
	}
	if detail := in.validate(); detail != "" {
		problem(w, 400, detail)
		return
	}
	id := r.PathValue("reply")
	if id != "" && !uuid(id) {
		problem(w, 404, "Quick response not found")
		return
	}
	if in.MediaID != "" {
		var exists bool
		if fail(w, s.Pool.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM media WHERE workspace_id=$1 AND id=$2 AND content_type<>'video/mp4')`, a.Workspace, in.MediaID).Scan(&exists)) {
			return
		}
		if !exists {
			problem(w, 400, "Attachment not found in this workspace")
			return
		}
	}
	var err error
	status := http.StatusOK
	if id == "" {
		status = http.StatusCreated
		err = s.Pool.QueryRow(r.Context(), `INSERT INTO quick_replies(workspace_id,name,body,media_id,created_by) VALUES($1,$2,$3,nullif($4,'')::uuid,$5) RETURNING id`, a.Workspace, in.Name, in.Body, in.MediaID, a.ID).Scan(&id)
	} else {
		err = s.Pool.QueryRow(r.Context(), `UPDATE quick_replies SET name=$3,body=$4,media_id=nullif($5,'')::uuid,updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING id`, a.Workspace, id, in.Name, in.Body, in.MediaID).Scan(&id)
	}
	var pgerr *pgconn.PgError
	if errors.As(err, &pgerr) && pgerr.Code == "23505" {
		problem(w, 409, "A quick response with this name already exists")
		return
	}
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 404, "Quick response not found")
		return
	}
	if fail(w, err) {
		return
	}
	respond(w, status, map[string]string{"id": id})
}

func (s *Server) deleteQuickReply(w http.ResponseWriter, r *http.Request, a actor) {
	if !uuid(r.PathValue("reply")) {
		problem(w, 404, "Quick response not found")
		return
	}
	result, err := s.Pool.Exec(r.Context(), `DELETE FROM quick_replies WHERE workspace_id=$1 AND id=$2`, a.Workspace, r.PathValue("reply"))
	if fail(w, err) {
		return
	}
	if result.RowsAffected() == 0 {
		problem(w, 404, "Quick response not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) useQuickReply(w http.ResponseWriter, r *http.Request, a actor) {
	if !uuid(r.PathValue("reply")) {
		problem(w, 404, "Quick response not found")
		return
	}
	result, err := s.Pool.Exec(r.Context(), `UPDATE quick_replies SET use_count=use_count+1 WHERE workspace_id=$1 AND id=$2`, a.Workspace, r.PathValue("reply"))
	if fail(w, err) {
		return
	}
	if result.RowsAffected() == 0 {
		problem(w, 404, "Quick response not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
