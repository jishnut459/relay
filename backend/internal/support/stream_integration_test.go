package support

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestStreamNotifiesOutOfOrderCommits(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	auth.Origin = "http://localhost:3000"
	s := &Server{Pool: pool, Auth: auth}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(mux)
	defer server.Close()
	client := &testClient{t: t, url: server.URL}
	client.login("stream@example.test")
	workspace := client.workspace("Concurrent team")
	delayed, e := pool.Begin(ctx)
	if e != nil {
		t.Fatal(e)
	}
	defer delayed.Rollback(ctx)
	if e = s.audit(ctx, delayed, workspace, "", "", "reserved before other commit"); e != nil {
		t.Fatal(e)
	}
	if _, e = pool.Exec(ctx, `INSERT INTO audit(workspace_id,action) VALUES($1,'committed first')`, workspace); e != nil {
		t.Fatal(e)
	}
	streamCtx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(streamCtx, "GET", server.URL+"/api/v1/workspaces/"+workspace+"/events", nil)
	req.AddCookie(client.cookie)
	res, e := http.DefaultClient.Do(req)
	if e != nil {
		t.Fatal(e)
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		t.Fatal(res.StatusCode)
	}
	reader := bufio.NewReader(res.Body)
	read := func() int64 {
		t.Helper()
		for {
			line, e := reader.ReadString('\n')
			if e != nil {
				t.Fatalf("no refetch notification after committed change: %v", e)
			}
			if strings.HasPrefix(line, "data: ") {
				var data struct {
					Revision int64 `json:"revision"`
				}
				if e = json.Unmarshal([]byte(strings.TrimSpace(strings.TrimPrefix(line, "data: "))), &data); e != nil {
					t.Fatal(e)
				}
				return data.Revision
			}
		}
	}
	before := read()
	if e = delayed.Commit(ctx); e != nil {
		t.Fatal(e)
	}
	after := read()
	if after <= before {
		t.Fatalf("revision did not advance: %d to %d", before, after)
	}
}
