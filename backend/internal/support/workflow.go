package support

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"
)

type Option struct {
	Label string `json:"label"`
	Next  string `json:"next"`
}
type Node struct {
	ID      string   `json:"id"`
	Type    string   `json:"type"`
	Text    string   `json:"text,omitempty"`
	Next    string   `json:"next,omitempty"`
	Else    string   `json:"else,omitempty"`
	Rule    string   `json:"rule,omitempty"`
	Match   string   `json:"match,omitempty"`
	Options []Option `json:"options,omitempty"`
	X       float64  `json:"x,omitempty"`
	Y       float64  `json:"y,omitempty"`
}
type Graph struct {
	Nodes []Node `json:"nodes"`
}

func Validate(g Graph) error {
	if len(g.Nodes) < 2 || len(g.Nodes) > 30 {
		return errors.New("Use 2–30 nodes")
	}
	nodes := map[string]Node{}
	start := ""
	for _, n := range g.Nodes {
		if len(n.Text) > 4096 {
			return errors.New("Node text exceeds 4096 bytes")
		}
		if len(n.ID) < 1 || len(n.ID) > 64 || nodes[n.ID].ID != "" {
			return errors.New("Node IDs must be unique and 1–64 bytes")
		}
		nodes[n.ID] = n
		switch n.Type {
		case "start":
			if start != "" {
				return errors.New("Use one start node")
			}
			start = n.ID
			if n.Next == "" {
				return errors.New("Connect the start node")
			}
		case "message":
			if len(n.Text) < 1 || len(n.Text) > 4096 {
				return errors.New("Message text must be 1–4096 bytes")
			}
		case "choice":
			if len(n.Options) < 2 || len(n.Options) > 8 || len(n.Text) > 2000 {
				return errors.New("Choice needs 2–8 options and a short prompt")
			}
			seen := map[string]bool{}
			for _, o := range n.Options {
				l := strings.ToLower(strings.TrimSpace(o.Label))
				if l == "" || len(l) > 100 || seen[l] || o.Next == "" {
					return errors.New("Choice labels must be unique and connected")
				}
				seen[l] = true
			}
		case "condition":
			if n.Next == "" || n.Else == "" || (n.Rule != "contains" && n.Rule != "business_hours") {
				return errors.New("Condition needs a rule and both branches")
			}
			if n.Rule == "contains" && (n.Match == "" || len(n.Match) > 200) {
				return errors.New("Contains condition needs match text")
			}
		case "handover":
			if n.Next != "" {
				return errors.New("Handover must be terminal")
			}
		default:
			return errors.New("Unknown node type")
		}
	}
	if start == "" {
		return errors.New("Start node required")
	}
	visited, active := map[string]bool{}, map[string]bool{}
	var visit func(string) error
	visit = func(id string) error {
		if id == "" {
			return nil
		}
		n, ok := nodes[id]
		if !ok {
			return errors.New("Reference points to missing node")
		}
		if active[id] {
			return errors.New("Cycles are not allowed in MVP flows")
		}
		if visited[id] {
			return nil
		}
		active[id] = true
		for _, next := range refs(n) {
			if e := visit(next); e != nil {
				return e
			}
		}
		active[id] = false
		visited[id] = true
		return nil
	}
	if e := visit(start); e != nil {
		return e
	}
	if len(visited) != len(nodes) {
		return errors.New("All nodes must be reachable from start")
	}
	return nil
}
func refs(n Node) []string {
	out := []string{n.Next, n.Else}
	for _, o := range n.Options {
		out = append(out, o.Next)
	}
	return out
}

type Step struct {
	Node     string   `json:"node"`
	Messages []string `json:"messages"`
	Done     bool     `json:"done"`
	Handover bool     `json:"handover"`
}

func Execute(g Graph, current, input string, now time.Time, zone string) Step {
	out := Step{Messages: []string{}}
	nodes := map[string]Node{}
	for _, n := range g.Nodes {
		nodes[n.ID] = n
		if current == "" && n.Type == "start" {
			out.Node = n.ID
		}
	}
	if current != "" {
		out.Node = current
		if n := nodes[current]; n.Type == "choice" {
			for _, o := range n.Options {
				if strings.EqualFold(strings.TrimSpace(input), o.Label) {
					out.Node = o.Next
					break
				}
			}
		}
	}
	for count := 0; count < 30; count++ {
		n, ok := nodes[out.Node]
		if !ok {
			out.Done = true
			return out
		}
		switch n.Type {
		case "start":
			out.Node = n.Next
		case "message":
			out.Messages = append(out.Messages, n.Text)
			out.Node = n.Next
		case "choice":
			text := n.Text
			for _, o := range n.Options {
				text += "\n• " + o.Label
			}
			out.Messages = append(out.Messages, text)
			return out
		case "condition":
			yes := strings.Contains(strings.ToLower(input), strings.ToLower(n.Match))
			if n.Rule == "business_hours" {
				loc, e := time.LoadLocation(zone)
				if e != nil {
					loc = time.UTC
				}
				t := now.In(loc)
				yes = t.Weekday() != time.Saturday && t.Weekday() != time.Sunday && t.Hour() >= 9 && t.Hour() < 17
			}
			out.Node = n.Else
			if yes {
				out.Node = n.Next
			}
		case "handover":
			if n.Text != "" {
				out.Messages = append(out.Messages, n.Text)
			}
			out.Handover = true
			out.Done = true
			return out
		default:
			out.Done = true
			return out
		}
		if out.Node == "" {
			out.Done = true
			return out
		}
	}
	out.Done = true
	return out
}
func starter(hours bool) Graph {
	if hours {
		return Graph{Nodes: []Node{{ID: "start", Type: "start", Next: "hours"}, {ID: "hours", Type: "condition", Rule: "business_hours", Next: "human", Else: "closed", X: 240}, {ID: "closed", Type: "message", Text: "We are open Monday–Friday, 9am–5pm. Our team will reply when we return.", X: 480, Y: 160}, {ID: "human", Type: "handover", Text: "Connecting you to our team.", X: 480, Y: 0}}}
	}
	return Graph{Nodes: []Node{{ID: "start", Type: "start", Next: "menu"}, {ID: "menu", Type: "choice", Text: "Welcome! How can we help? Reply with an option below.", Options: []Option{{Label: "Opening hours", Next: "hours"}, {Label: "Talk to a person", Next: "human"}}, X: 240}, {ID: "hours", Type: "message", Text: "We are open Monday–Friday, 9am–5pm.", Next: "human", X: 480, Y: 0}, {ID: "human", Type: "handover", Text: "A teammate will be with you shortly.", X: 720, Y: 160}}}
}
func (s *Server) workflow(w http.ResponseWriter, r *http.Request, a actor) {
	var b json.RawMessage
	var version *string
	e := s.Pool.QueryRow(r.Context(), `SELECT d.graph,w.workflow_id FROM workspaces w LEFT JOIN workflow_drafts d ON d.workspace_id=w.id WHERE w.id=$1`, a.Workspace).Scan(&b, &version)
	if fail(w, e) {
		return
	}
	if b == nil {
		g := starter(r.URL.Query().Get("template") == "hours")
		b, _ = json.Marshal(g)
	}
	respond(w, 200, map[string]any{"graph": b, "published": version})
}
func (s *Server) saveWorkflow(w http.ResponseWriter, r *http.Request, a actor) {
	var g Graph
	if !decode(w, r, &g) {
		return
	}
	if len(g.Nodes) > 30 {
		problem(w, 400, "At most 30 nodes")
		return
	}
	b, _ := json.Marshal(g)
	_, e := s.Pool.Exec(r.Context(), `INSERT INTO workflow_drafts VALUES($1,$2) ON CONFLICT(workspace_id) DO UPDATE SET graph=$2`, a.Workspace, b)
	if !fail(w, e) {
		w.WriteHeader(204)
	}
}
func (s *Server) publishWorkflow(w http.ResponseWriter, r *http.Request, a actor) {
	tx, e := s.Pool.Begin(r.Context())
	if fail(w, e) {
		return
	}
	defer tx.Rollback(r.Context())
	var b []byte
	e = tx.QueryRow(r.Context(), `SELECT graph FROM workflow_drafts WHERE workspace_id=$1 FOR UPDATE`, a.Workspace).Scan(&b)
	if e != nil {
		problem(w, 400, "Save a draft before publishing")
		return
	}
	var g Graph
	if json.Unmarshal(b, &g) != nil {
		problem(w, 400, "Invalid graph")
		return
	}
	if e = Validate(g); e != nil {
		problem(w, 400, e.Error())
		return
	}
	var id string
	if fail(w, tx.QueryRow(r.Context(), `INSERT INTO workflow_versions(workspace_id,graph) VALUES($1,$2) RETURNING id`, a.Workspace, b).Scan(&id)) {
		return
	}
	if _, e = tx.Exec(r.Context(), `UPDATE workspaces SET workflow_id=$2 WHERE id=$1`, a.Workspace, id); fail(w, e) {
		return
	}
	if fail(w, tx.Commit(r.Context())) {
		return
	}
	respond(w, 201, map[string]string{"id": id})
}
func (s *Server) simulate(w http.ResponseWriter, r *http.Request, a actor) {
	var in struct {
		Graph    Graph     `json:"graph"`
		Node     string    `json:"node"`
		Input    string    `json:"input"`
		At       time.Time `json:"at"`
		Timezone string    `json:"timezone"`
	}
	if !decode(w, r, &in) {
		return
	}
	if e := Validate(in.Graph); e != nil {
		problem(w, 400, e.Error())
		return
	}
	if in.At.IsZero() {
		in.At = time.Date(2026, 11, 12, 12, 0, 0, 0, time.UTC)
	}
	respond(w, 200, Execute(in.Graph, in.Node, in.Input, in.At, in.Timezone))
}
func (s *Server) runBot(ctx context.Context, tx pgx.Tx, workspace, conversation, input string) error {
	var human bool
	var last *time.Time
	if e := tx.QueryRow(ctx, `SELECT human,last_inbound FROM conversations WHERE workspace_id=$1 AND id=$2 FOR UPDATE`, workspace, conversation).Scan(&human, &last); e != nil {
		return e
	}
	if human || last == nil || time.Since(*last) > 24*time.Hour {
		return nil
	}
	var version *string
	var zone string
	if e := tx.QueryRow(ctx, `SELECT workflow_id,coalesce(profile->>'timezone','UTC') FROM workspaces WHERE id=$1`, workspace).Scan(&version, &zone); e != nil {
		return e
	}
	if version == nil {
		return nil
	}
	var current, runVersion string
	var done bool
	e := tx.QueryRow(ctx, `SELECT version_id,node_id,done FROM workflow_runs WHERE workspace_id=$1 AND conversation_id=$2`, workspace, conversation).Scan(&runVersion, &current, &done)
	if e != nil && e != pgx.ErrNoRows {
		return e
	}
	if done {
		return nil
	}
	if runVersion != "" {
		version = &runVersion
	}
	var b []byte
	if e = tx.QueryRow(ctx, `SELECT graph FROM workflow_versions WHERE workspace_id=$1 AND id=$2`, workspace, *version).Scan(&b); e != nil {
		return e
	}
	var g Graph
	if e = json.Unmarshal(b, &g); e != nil {
		return e
	}
	out := Execute(g, current, input, time.Now(), zone)
	for _, body := range out.Messages {
		var id string
		if e = tx.QueryRow(ctx, `INSERT INTO messages(workspace_id,conversation_id,direction,body,state) VALUES($1,$2,'outbound',$3,'queued') RETURNING id`, workspace, conversation, body).Scan(&id); e != nil {
			return e
		}
		if _, e = s.Jobs.InsertTx(ctx, tx, SendArgs{Workspace: workspace, Message: id}, &river.InsertOpts{MaxAttempts: 4}); e != nil {
			return e
		}
	}
	if _, e = tx.Exec(ctx, `INSERT INTO workflow_runs VALUES($1,$2,$3,$4,$5) ON CONFLICT(workspace_id,conversation_id) DO UPDATE SET node_id=$4,done=$5`, workspace, conversation, *version, out.Node, out.Done); e != nil {
		return e
	}
	if out.Handover {
		_, e = tx.Exec(ctx, `UPDATE conversations SET human=true WHERE workspace_id=$1 AND id=$2`, workspace, conversation)
	}
	return e
}
