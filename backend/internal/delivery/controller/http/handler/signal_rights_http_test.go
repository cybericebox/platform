package handler

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	signalsHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/signals"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/limits"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

type signalledUseCase struct{ IUseCase }

func (signalledUseCase) WatchPanelPart(context.Context, uuid.UUID, eventUseCase.PanelPart) (eventUseCase.RunSignal, <-chan eventUseCase.RunSignal, func(), error) {
	return eventUseCase.RunSignal{Revision: "p"}, nil, func() {}, nil
}
func (signalledUseCase) WatchStaff(context.Context, uuid.UUID) (eventUseCase.RunSignal, <-chan eventUseCase.RunSignal, func(), error) {
	return eventUseCase.RunSignal{Revision: "a h p s d c j u"}, nil, func() {}, nil
}
func (signalledUseCase) SeesJuryReportsOnly(context.Context, uuid.UUID, uuid.UUID) (bool, error) {
	return false, nil
}

// For every ready role of an event, on the real router: the stream names a part of the organisers' pages exactly when
// the read behind it opens to the same caller.
func TestTheSignalsOfTheOrganisersObeyTheRightsOfTheirReads(t *testing.T) {
	gin.SetMode(gin.TestMode)
	limits.Set(config.LimitsConfig{StreamsPerUser: 64})
	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	auth := config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", Hosts: hosts}
	store := &rightsStore{}
	prot := protection.New(protection.Dependencies{UseCase: signedIn{}, Config: auth, Rights: store, Factors: rights.FactorsOff})
	router := gin.New()
	router.Use(response.WithErrorHandler)
	NewAPIHandler(signalledUseCase{}, prot, auth).Init(router)
	server := httptest.NewServer(router)
	defer server.Close()

	// The names of the organisers and the reads they stand for.
	names := map[string]string{
		signalsHandler.NameShowing: "showing", signalsHandler.NameReports: "fairplay/reports", signalsHandler.NameAttempts: "solution-attempts",
		signalsHandler.NameHints: "hint-unlocks", signalsHandler.NamePeople: "participants", signalsHandler.NameStands: "labs",
		signalsHandler.NameDeliveries: "forms", signalsHandler.NameActivity: "analytics/overview",
		signalsHandler.NameCases: "fairplay/cases", signalsHandler.NameJournal: "journal", signalsHandler.NameSetup: "readiness",
	}
	if len(names) != len(signalsHandler.ManageReads()) {
		t.Fatalf("a name is not covered: %d names, %d reads", len(names), len(signalsHandler.ManageReads()))
	}
	want := make([]string, 0, len(names))
	for name := range names {
		want = append(want, name)
	}
	hello := func() map[string]string {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, server.URL+"/api/signals/live?site=event&event="+matrixEvent.String()+"&want="+strings.Join(want, ","), nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Host = hosts.API
		req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
		answer, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = answer.Body.Close() }()
		if answer.StatusCode != http.StatusOK {
			t.Fatalf("the stream answered %d", answer.StatusCode)
		}
		for lines := bufio.NewScanner(answer.Body); lines.Scan(); {
			if data, ok := strings.CutPrefix(lines.Text(), "data: "); ok {
				var body struct{ Revisions map[string]string }
				if err = json.Unmarshal([]byte(data), &body); err != nil {
					t.Fatal(err)
				}
				return body.Revisions
			}
		}
		t.Fatal("no hello")
		return nil
	}
	told, silent := 0, 0
	for _, role := range rights.ReadyRoles() {
		if role.Kind != rights.KindEvent {
			continue
		}
		store.grants = rights.Grants{Events: map[uuid.UUID][]rights.Grant{matrixEvent: {grantOf(role)}}}
		revisions := hello()
		for name, path := range names {
			// The read itself stops at the missing use case when the gate lets it in.
			refused := func() (refused bool) {
				w := httptest.NewRecorder()
				req := httptest.NewRequest(http.MethodGet, "/api/events/"+matrixEvent.String()+"/manage/"+path, nil)
				req.Host = hosts.API
				req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
				defer func() { _ = recover() }()
				router.ServeHTTP(w, req)
				return w.Code == http.StatusForbidden
			}()
			if _, named := revisions[name]; named == refused {
				t.Errorf("%s: %s named=%v, the read refused=%v", role.Key, name, named, refused)
			}
			if refused {
				silent++
			} else {
				told++
			}
		}
	}
	if told == 0 || silent == 0 {
		t.Fatalf("the roles must differ, or the test says nothing: told %d, silent %d", told, silent)
	}
}
