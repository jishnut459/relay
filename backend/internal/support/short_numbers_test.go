package support

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func addChat(t *testing.T, pool *pgxpool.Pool, workspace, phone string) (id string, number int) {
	t.Helper()
	ctx := context.Background()
	var contact string
	if err := pool.QueryRow(ctx, `INSERT INTO contacts(workspace_id,phone,name) VALUES($1,$2,$2)
		ON CONFLICT(workspace_id,phone) DO UPDATE SET name=excluded.name RETURNING id`, workspace, phone).Scan(&contact); err != nil {
		t.Fatal(err)
	}
	// Messages arrive this way, whether the chat exists or not.
	if _, err := pool.Exec(ctx, `INSERT INTO conversations(workspace_id,contact_id) VALUES($1,$2)
		ON CONFLICT(workspace_id,contact_id) DO NOTHING`, workspace, contact); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT id,number FROM conversations WHERE workspace_id=$1 AND contact_id=$2`, workspace, contact).Scan(&id, &number); err != nil {
		t.Fatal(err)
	}
	return id, number
}

func TestShortNumbers(t *testing.T) {
	pool := database(t)
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Local: true, Origin: "http://localhost:3000", Key: key}
	if err := s.Queue(context.Background(), false); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect(s.Origin, mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("numbers-owner@example.test")
	wid, other := owner.workspace("Numbers"), owner.workspace("Other numbers")

	var workspaces []struct {
		ID     string
		Number int
	}
	if err := json.Unmarshal(owner.request("GET", "/api/v1/workspaces", nil, 200), &workspaces); err != nil {
		t.Fatal(err)
	}
	if len(workspaces) != 2 || workspaces[0].Number == workspaces[1].Number {
		t.Fatalf("workspace numbers: %+v", workspaces)
	}
	for _, w := range workspaces {
		if w.Number < 100000 || w.Number > 999999 {
			t.Fatalf("not six digits: %+v", w)
		}
	}

	first, one := addChat(t, pool, wid, "919800000001")
	if _, again := addChat(t, pool, wid, "919800000001"); again != one {
		t.Fatalf("the number changed: %d, %d", one, again)
	}
	_, two := addChat(t, pool, wid, "919800000002")
	foreign, foreignOne := addChat(t, pool, other, "919800000003")
	if one != 1 || two != 2 || foreignOne != 1 {
		t.Fatalf("chat numbers: %d, %d, %d", one, two, foreignOne)
	}

	type chat struct {
		ID     string
		Number int
	}
	open := func(workspace string, number any) (out chat) {
		t.Helper()
		body := owner.request("GET", fmt.Sprintf("/api/v1/workspaces/%s/conversations/%v", workspace, number), nil, 200)
		if err := json.Unmarshal(body, &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	// The same number is another chat in another workspace.
	if got := open(wid, 1); got.ID != first || got.Number != 1 {
		t.Fatalf("chat 1: %+v", got)
	}
	if got := open(other, 1); got.ID != foreign {
		t.Fatalf("chat 1 of the other workspace: %+v", got)
	}
	if got := open(wid, first); got.Number != 1 {
		t.Fatalf("chat by id: %+v", got)
	}
	base := "/api/v1/workspaces/" + wid + "/conversations/"
	for _, missing := range []string{"3", "0", "-1", "99999999999", "nothing", foreign} {
		owner.request("GET", base+missing, nil, 404)
	}
	outsider := &testClient{t: t, url: server.URL}
	outsider.login("numbers-outsider@example.test")
	outsider.request("GET", base+"1", nil, 403)

	// An agent sees assigned chats only, also by number.
	var agent string
	if err := json.Unmarshal(outsider.request("GET", "/api/v1/auth/session", nil, 200), &struct{ ID *string }{&agent}); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(context.Background(), `INSERT INTO workspace_members(workspace_id,user_id,email,role) VALUES($1,$2,'numbers-outsider@example.test','agent')`, wid, agent); err != nil {
		t.Fatal(err)
	}
	outsider.request("GET", base+"1", nil, 404)
	outsider.request("GET", base+"1/messages", nil, 404)
	if _, err := pool.Exec(context.Background(), `UPDATE conversations SET assigned_to=$2 WHERE id=$1`, first, agent); err != nil {
		t.Fatal(err)
	}
	outsider.request("GET", base+"1", nil, 200)
	outsider.request("GET", base+"2", nil, 404)
}

func TestShortNumbersForExistingRows(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	migrate := func(direction string) {
		t.Helper()
		sql, err := os.ReadFile("../../db/migrations/000126_short_numbers." + direction + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		if _, err = pool.Exec(ctx, string(sql)); err != nil {
			t.Fatal(err)
		}
	}
	var workspace, empty string
	for name, id := range map[string]*string{"Existing": &workspace, "Empty": &empty} {
		if err := pool.QueryRow(ctx, `INSERT INTO workspaces(name) VALUES($1) RETURNING id`, name).Scan(id); err != nil {
			t.Fatal(err)
		}
	}
	silent, _ := addChat(t, pool, workspace, "919800000001")
	late, _ := addChat(t, pool, workspace, "919800000002")
	early, _ := addChat(t, pool, workspace, "919800000003")
	for _, id := range []string{early, late, early} {
		if _, err := pool.Exec(ctx, `INSERT INTO messages(workspace_id,conversation_id,direction,body) VALUES($1,$2,'inbound','Hi')`, workspace, id); err != nil {
			t.Fatal(err)
		}
	}
	migrate("down")
	migrate("up")
	for want, id := range []string{early, late, silent} {
		var number int
		if err := pool.QueryRow(ctx, `SELECT number FROM conversations WHERE id=$1`, id).Scan(&number); err != nil || number != want+1 {
			t.Fatalf("number %d, want %d: %v", number, want+1, err)
		}
	}
	if _, next := addChat(t, pool, workspace, "919800000004"); next != 4 {
		t.Fatalf("next number: %d", next)
	}
	if _, next := addChat(t, pool, empty, "919800000005"); next != 1 {
		t.Fatalf("first number of an empty workspace: %d", next)
	}
}
