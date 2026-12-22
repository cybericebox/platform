package handler

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/authz"
)

// In the keys mode, who passes the routes of fair play: the cases are read with the sensitive level, the decision, the revision
// and the annulment are the jury's alone (the owner does not hold event.verdicts.decide by default), and an answer to a report
// is an organiser's (attempts.update) or the jury's.
func TestKeysModeFairPlayRoutesByRole(t *testing.T) {
	read := []string{
		"GET /api/events/:id/manage/fairplay/cases", "GET /api/events/:id/manage/fairplay/cases/:caseId", "GET /api/events/:id/manage/fairplay/timeline",
		"GET /api/events/:id/manage/fairplay/tasks", "GET /api/events/:id/manage/fairplay/reports", "GET /api/events/:id/manage/fairplay/reports/:reportId",
	}
	decide := []string{
		"POST /api/events/:id/manage/fairplay/cases/:caseId/decision", "POST /api/events/:id/manage/fairplay/cases/:caseId/revision",
		"POST /api/events/:id/manage/solution-attempts/annul",
	}
	answer := []string{"POST /api/events/:id/manage/fairplay/reports/:reportId/answer", "POST /api/events/:id/manage/fairplay/reports/:reportId/case"}
	type want struct{ read, decide, answer bool }
	byRole := map[authz.RoleName]want{
		authz.EventOwner:      {true, false, true},
		authz.EventManager:    {true, false, true},
		authz.EventModerator:  {true, false, true},
		authz.EventObserver:   {false, false, false},
		authz.EventAnalyst:    {false, false, false},
		authz.EventJury:       {true, true, true},
		authz.EventContent:    {false, false, false},
		authz.EventTaskAuthor: {false, false, false},
	}
	eventID := uuid.Must(uuid.NewV7())
	decls := map[string]authz.Decl{}
	for _, s := range buildRoutePolicy(t) {
		if s.decl != nil {
			decls[s.method+" "+s.path] = *s.decl
		}
	}
	check := func(role authz.RoleName, ids []string, allowed bool) {
		for _, id := range ids {
			decl, ok := decls[id]
			if !ok {
				t.Fatalf("%s is not mounted", id)
			}
			adm, err := authz.Admit(context.Background(), authz.NewEvaluator(eventRoleGrants{event: []authz.Grant{{Role: role}}}, nil),
				authz.Subject{UserID: uuid.Must(uuid.NewV7()), SignedIn: true}, decl, eventID)
			if err != nil {
				t.Fatal(err)
			}
			if adm.Allowed != allowed {
				t.Errorf("%s: %s allowed=%v, want %v", id, role, adm.Allowed, allowed)
			}
		}
	}
	for role, w := range byRole {
		check(role, read, w.read)
		check(role, decide, w.decide)
		// The route of an answer admits the jury or an organiser; the answer is then checked by the kind of the report.
		check(role, answer, w.answer)
	}
	// The platform roles: the admin reads and answers, and decides nothing; the super admin holds every key.
	for _, c := range []struct {
		role                  authz.RoleName
		read, decide, answers bool
	}{{authz.Admin, true, false, true}, {authz.AdminViewer, false, false, false}, {authz.SuperAdmin, true, true, true}} {
		g := eventRoleGrants{platform: []authz.Grant{{Role: c.role}}}
		for ids, want := range map[*[]string]bool{&read: c.read, &decide: c.decide, &answer: c.answers} {
			for _, id := range *ids {
				adm, err := authz.Admit(context.Background(), authz.NewEvaluator(g, nil), authz.Subject{UserID: uuid.Must(uuid.NewV7()), SignedIn: true}, decls[id], eventID)
				if err != nil {
					t.Fatal(err)
				}
				if adm.Allowed != want {
					t.Errorf("%s: platform %s allowed=%v, want %v", id, c.role, adm.Allowed, want)
				}
			}
		}
	}
}
