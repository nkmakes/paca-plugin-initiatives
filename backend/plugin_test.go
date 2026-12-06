package main

import (
	"errors"
	"strings"
	"testing"

	plugin "github.com/Paca-AI/plugin-sdk-go"
)

type fakeDB struct {
	execs   []string
	queries []string
	execN   int64
	execErr error
	rows    [][]any
}

func (f *fakeDB) Query(sql string, _ []any) (*plugin.DBQueryResult, error) {
	f.queries = append(f.queries, sql)
	return &plugin.DBQueryResult{Rows: f.rows}, nil
}

func (f *fakeDB) Exec(sql string, _ []any) (int64, error) {
	f.execs = append(f.execs, sql)
	return f.execN, f.execErr
}

type silentLog struct{}

func (silentLog) Log(int, string) {}

const (
	initiativeUUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	projectUUID    = "11111111-1111-4111-8111-111111111111"
)

func dispatch(t *testing.T, db *fakeDB, method, path, user string) *plugin.Response {
	t.Helper()
	ctx := plugin.NewContextForTest(db, nil, nil, silentLog{}, nil, nil)
	if err := (&initiativesPlugin{}).Init(ctx); err != nil {
		t.Fatal(err)
	}
	req := &plugin.Request{Method: method, Path: path, Caller: plugin.CallerIdentity{UserID: user}}
	res := plugin.NewResponse()
	plugin.DispatchRoute(ctx, method, path, req, res)
	return res
}

func TestGuardRejectsProjectScopedVariant(t *testing.T) {
	db := &fakeDB{execN: 1}
	res := dispatch(t, db, "DELETE", "/projects/"+projectUUID+"/initiatives/"+initiativeUUID, "")
	if res.StatusCode != 404 || len(db.execs) != 0 {
		t.Fatalf("status %d, execs %d", res.StatusCode, len(db.execs))
	}
	res = dispatch(t, db, "GET", "/projects/"+projectUUID+"/initiatives", "user-1")
	if res.StatusCode != 404 || len(db.queries) != 0 {
		t.Fatalf("authenticated prefix: status %d, queries %d", res.StatusCode, len(db.queries))
	}
}

func TestGuardRejectsAnonymousCallers(t *testing.T) {
	db := &fakeDB{execN: 1}
	res := dispatch(t, db, "DELETE", "/initiatives/"+initiativeUUID, "")
	if res.StatusCode != 401 || len(db.execs) != 0 {
		t.Fatalf("status %d, execs %d", res.StatusCode, len(db.execs))
	}
}

func TestRemoveDeletesOneInitiative(t *testing.T) {
	db := &fakeDB{execN: 1}
	res := dispatch(t, db, "DELETE", "/initiatives/"+initiativeUUID, "user-1")
	if res.StatusCode != 200 || len(db.execs) != 1 || !strings.Contains(db.execs[0], "DELETE FROM initiatives") {
		t.Fatalf("status %d, execs %v", res.StatusCode, db.execs)
	}
}

func TestRemoveRefusesWhenASavedViewFiltersByIt(t *testing.T) {
	db := &fakeDB{execN: 0, rows: [][]any{{"Dashboard JUS"}}}
	res := dispatch(t, db, "DELETE", "/initiatives/"+initiativeUUID, "user-1")
	if res.StatusCode != 409 || !strings.Contains(res.BodyString(), "Dashboard JUS") {
		t.Fatalf("status %d, body %s", res.StatusCode, res.BodyString())
	}
}

func TestRemoveReportsMissingInitiative(t *testing.T) {
	db := &fakeDB{execN: 0}
	res := dispatch(t, db, "DELETE", "/initiatives/"+initiativeUUID, "user-1")
	if res.StatusCode != 404 {
		t.Fatalf("status %d", res.StatusCode)
	}
}

func TestRemoveRejectsInvalidID(t *testing.T) {
	db := &fakeDB{execN: 1}
	res := dispatch(t, db, "DELETE", "/initiatives/not-a-uuid", "user-1")
	if res.StatusCode != 400 || len(db.execs) != 0 {
		t.Fatalf("status %d, execs %d", res.StatusCode, len(db.execs))
	}
}

func TestRemoveRefusesWhenAFilterIsSavedConcurrently(t *testing.T) {
	db := &fakeDB{execErr: errors.New("ERROR: update or delete on table \"initiatives\" violates foreign key constraint (SQLSTATE 23503)"), rows: [][]any{{"Gantt"}}}
	res := dispatch(t, db, "DELETE", "/initiatives/"+initiativeUUID, "user-1")
	if res.StatusCode != 409 || !strings.Contains(res.BodyString(), "Gantt") {
		t.Fatalf("status %d, body %s", res.StatusCode, res.BodyString())
	}
}
