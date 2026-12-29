package event_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	eventHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/event"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// journalHTTPUC is the use case behind the journal, the version header and the reason of hiding a team.
// Nothing sensitive among the fields of these tests.
func (*journalHTTPUC) SensitiveTeamKeys(context.Context, uuid.UUID) (map[string]bool, error) {
	return nil, nil
}

type journalHTTPUC struct {
	eventHandler.IUseCase
	page     eventUseCase.JournalPage
	filter   eventUseCase.JournalFilter
	cursor   uuid.UUID
	pageSize int

	updatedAt    time.Time
	lifecycleErr error
	expected     time.Time
	expectedSeen bool
	hiddenReason string
	hiddenFlag   bool
}

func (u *journalHTTPUC) RequireManageEvent(context.Context, uuid.UUID, uuid.UUID) error { return nil }
func (u *journalHTTPUC) RequireReadEvent(context.Context, uuid.UUID, uuid.UUID) error   { return nil }

func (u *journalHTTPUC) ListEventJournal(_ context.Context, _ uuid.UUID, f eventUseCase.JournalFilter, cursor uuid.UUID, pageSize int) (eventUseCase.JournalPage, error) {
	u.filter, u.cursor, u.pageSize = f, cursor, pageSize
	return u.page, nil
}

func (u *journalHTTPUC) GetEventLifecycle(context.Context, uuid.UUID) (eventUseCase.EventLifecycleView, error) {
	return eventUseCase.EventLifecycleView{UpdatedAt: u.updatedAt}, nil
}

func (u *journalHTTPUC) UpdateEventLifecycle(ctx context.Context, _ uuid.UUID, _ eventUseCase.UpdateLifecycleInput, _ uuid.UUID) (eventUseCase.EventLifecycleView, error) {
	u.expected, u.expectedSeen = eventModel.ExpectedVersion(ctx)
	if u.lifecycleErr != nil {
		return eventUseCase.EventLifecycleView{}, u.lifecycleErr
	}
	return eventUseCase.EventLifecycleView{UpdatedAt: u.updatedAt.Add(time.Second)}, nil
}

func (u *journalHTTPUC) SetTeamHidden(_ context.Context, _, teamID uuid.UUID, hidden bool, reason string) (eventUseCase.TeamView, error) {
	u.hiddenReason, u.hiddenFlag = reason, hidden
	return eventUseCase.TeamView{ID: teamID, Hidden: hidden}, nil
}

// journalRouter is the router of the event tests with the production engine's setting: a *gin.Context passed as a context carries
// the request context (the signed-in person, the version a client sent).
func journalRouter(u eventHandler.IUseCase, actor uuid.UUID) *gin.Engine {
	router := testEventCRUDRouterFor(u, actor)
	router.ContextWithFallback = true
	return router
}

func journalCall(router http.Handler, method, path, body string, headers map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	return w
}

func TestJournalRouteFiltersAndShape(t *testing.T) {
	actor, eventID, teamID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	at := time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)
	next := uuid.Must(uuid.NewV7())
	u := &journalHTTPUC{page: eventUseCase.JournalPage{NextCursor: next, Items: []eventUseCase.JournalEntryView{
		{ID: uuid.Must(uuid.NewV7()), At: at, ActorID: actor, ActorName: "Olena K", Action: "team.hidden_changed", ObjectType: "team", ObjectID: teamID,
			Before: []byte(`{"hidden":false}`), After: []byte(`{"hidden":true}`), Reason: "second account"},
		{ID: uuid.Must(uuid.NewV7()), At: at, Action: "lifecycle.updated", ObjectType: "event"},
	}}}
	router := journalRouter(u, actor)
	base := "/api/events/" + eventID.String() + "/manage/journal"

	w := journalCall(router, http.MethodGet, base+"?action=team&objectType=team&objectId="+teamID.String()+"&actorId="+actor.String()+
		"&from=2026-12-22T09:00:00Z&to=2026-12-22T11:00:00Z&cursor="+next.String()+"&pageSize=25", "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("journal: %d %s", w.Code, w.Body.String())
	}
	if !slices.Equal(u.filter.Actions, []string{"team"}) || u.filter.ObjectType != "team" || u.filter.ObjectID != teamID || !slices.Equal(u.filter.ActorIDs, []uuid.UUID{actor}) || u.cursor != next || u.pageSize != 25 ||
		u.filter.From == nil || !u.filter.From.Equal(at.Add(-time.Hour)) || u.filter.To == nil || !u.filter.To.Equal(at.Add(time.Hour)) {
		t.Fatalf("filters were not passed on: %+v cursor=%v size=%d", u.filter, u.cursor, u.pageSize)
	}
	var envelope struct {
		Data struct {
			Items []struct {
				Action, Reason, ActorName string
				ActorID, ObjectID         *uuid.UUID
				Before, After             map[string]any
			}
			NextCursor *uuid.UUID
		}
	}
	if err := json.Unmarshal(w.Body.Bytes(), &envelope); err != nil {
		t.Fatal(err)
	}
	items := envelope.Data.Items
	if len(items) != 2 || items[0].Action != "team.hidden_changed" || items[0].Reason != "second account" || items[0].ActorID == nil || *items[0].ObjectID != teamID ||
		items[0].After["hidden"] != true || items[0].Before["hidden"] != false || envelope.Data.NextCursor == nil || *envelope.Data.NextCursor != next {
		t.Fatalf("response = %s", w.Body.String())
	}
	if items[1].ActorID != nil || items[1].ObjectID != nil || items[1].Before == nil || len(items[1].After) != 0 {
		t.Fatalf("a change of the platform has no actor and the facts are always an object: %s", w.Body.String())
	}

	for name, query := range map[string]string{
		"a wildcard in the action": "?action=team.%25",
		"an unknown time":          "?from=yesterday",
		"a bad page size":          "?pageSize=1000",
		"a bad object id":          "?objectId=1",
		"a bad cursor":             "?cursor=x",
	} {
		if w = journalCall(router, http.MethodGet, base+query, "", nil); w.Code != http.StatusBadRequest {
			t.Errorf("%s: %d %s", name, w.Code, w.Body.String())
		}
	}
}

func TestJournalRouteSearchSeveralValuesOrderAndActors(t *testing.T) {
	actor, other, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	total := int64(7)
	u := &journalHTTPUC{page: eventUseCase.JournalPage{Total: &total, Actors: []eventUseCase.JournalActorView{{ID: actor, Name: "Olena K"}}}}
	router := journalRouter(u, actor)
	base := "/api/events/" + eventID.String() + "/manage/journal"

	w := journalCall(router, http.MethodGet, base+"?action=team&action=stage.created&actorId="+actor.String()+"&actorId="+other.String()+"&q=%20blue%20&sortDir=asc", "", nil)
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"Total":7`) {
		t.Fatalf("journal: %d %s", w.Code, w.Body.String())
	}
	if !slices.Equal(u.filter.Actions, []string{"team", "stage.created"}) || !slices.Equal(u.filter.ActorIDs, []uuid.UUID{actor, other}) || u.filter.Search != "blue" || !u.filter.OldestFirst {
		t.Fatalf("filters were not passed on: %+v", u.filter)
	}

	if !strings.Contains(w.Body.String(), `"Actors":[{"ID":"`+actor.String()+`","Name":"Olena K"}]`) {
		t.Fatalf("the people who acted: %s", w.Body.String())
	}

	for name, query := range map[string]string{
		"a search too long":  "?q=" + strings.Repeat("a", 101),
		"an unknown order":   "?sortDir=sideways",
		"a bad second value": "?action=team&action=team.%25",
		"a bad actor":        "?actorId=" + actor.String() + "&actorId=1",
		"too many values":    "?" + strings.Repeat("action=team&", 101),
	} {
		if w = journalCall(router, http.MethodGet, base+query, "", nil); w.Code != http.StatusBadRequest {
			t.Errorf("%s: %d", name, w.Code)
		}
	}
}

func TestJournalRouteNumberedPages(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	total := int64(120)
	u := &journalHTTPUC{page: eventUseCase.JournalPage{Total: &total}}
	router := journalRouter(u, actor)
	base := "/api/events/" + eventID.String() + "/manage/journal"

	w := journalCall(router, http.MethodGet, base+"?page=3&pageSize=25&cursor="+actor.String(), "", nil)
	if w.Code != http.StatusOK || u.filter.Page != 3 || u.pageSize != 25 || u.cursor != uuid.Nil {
		t.Fatalf("numbered page: %d page=%d size=%d cursor=%v", w.Code, u.filter.Page, u.pageSize, u.cursor)
	}
	for _, want := range []string{`"Total":120`, `"Page":3`, `"PageSize":25`} {
		if !strings.Contains(w.Body.String(), want) {
			t.Fatalf("no %s in %s", want, w.Body.String())
		}
	}
	for name, query := range map[string]string{
		"a page that is no number": "?page=x",
		"a negative page":          "?page=-1",
		"a page past every offset": "?page=999999999",
		"a page size too large":    "?page=1&pageSize=201",
	} {
		if w = journalCall(router, http.MethodGet, base+query, "", nil); w.Code != http.StatusBadRequest {
			t.Errorf("%s: %d %s", name, w.Code, w.Body.String())
		}
	}
}

func TestVersionHeaderAndExpectedVersion(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	read := time.Date(2026, 12, 22, 10, 0, 0, 123456000, time.UTC)
	u := &journalHTTPUC{updatedAt: read}
	router := journalRouter(u, actor)
	path := "/api/events/" + eventID.String() + "/manage/lifecycle"
	body := `{"JoinPolicy":0,"PublishAt":"2026-12-22T09:00:00Z","StartAt":"2026-12-22T10:00:00Z"}`

	w := journalCall(router, http.MethodGet, path, "", nil)
	etag := w.Header().Get("ETag")
	if w.Code != http.StatusOK || etag != eventModel.Version(read) {
		t.Fatalf("read: %d etag=%q", w.Code, etag)
	}

	// the version read comes back in If-Match and reaches the use case
	if w = journalCall(router, http.MethodPut, path, body, map[string]string{"If-Match": etag}); w.Code != http.StatusOK {
		t.Fatalf("write: %d %s", w.Code, w.Body.String())
	}
	if !u.expectedSeen || !u.expected.Equal(read) {
		t.Fatalf("the use case saw version %v (%v), want %v", u.expected, u.expectedSeen, read)
	}
	if got := w.Header().Get("ETag"); got != eventModel.Version(read.Add(time.Second)) {
		t.Fatalf("the answer carries the new version: %q", got)
	}

	// no header, "*": nothing is checked; a header that is no version is a 400 before anything changes
	for _, h := range []map[string]string{nil, {"If-Match": "*"}} {
		u.expectedSeen = false
		if w = journalCall(router, http.MethodPut, path, body, h); w.Code != http.StatusOK || u.expectedSeen {
			t.Fatalf("without a version: %d seen=%v", w.Code, u.expectedSeen)
		}
	}
	u.expectedSeen = false
	if w = journalCall(router, http.MethodPut, path, body, map[string]string{"If-Match": "banana"}); w.Code != http.StatusBadRequest || u.expectedSeen {
		t.Fatalf("a malformed version: %d seen=%v", w.Code, u.expectedSeen)
	}

	// the use case's refusal is the existing 409 of the event
	u.lifecycleErr = eventModel.ErrEventModified.Err()
	if w = journalCall(router, http.MethodPut, path, body, map[string]string{"If-Match": etag}); w.Code != http.StatusConflict {
		t.Fatalf("a stale version: %d %s", w.Code, w.Body.String())
	}
}

func TestHidingATeamTakesAReason(t *testing.T) {
	actor, eventID, teamID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	u := &journalHTTPUC{}
	router := testEventCRUDRouterFor(u, actor)
	path := "/api/events/" + eventID.String() + "/manage/teams/" + teamID.String() + "/hidden"

	if w := journalCall(router, http.MethodPut, path, `{"Hidden":true,"Reason":"outside help"}`, nil); w.Code != http.StatusOK {
		t.Fatalf("hide: %d %s", w.Code, w.Body.String())
	}
	if !u.hiddenFlag || u.hiddenReason != "outside help" {
		t.Fatalf("hidden=%v reason=%q", u.hiddenFlag, u.hiddenReason)
	}
	// an older client sends no reason: the same behaviour as before
	if w := journalCall(router, http.MethodPut, path, `{"Hidden":false}`, nil); w.Code != http.StatusOK || u.hiddenFlag || u.hiddenReason != "" {
		t.Fatalf("without a reason: %d hidden=%v reason=%q", w.Code, u.hiddenFlag, u.hiddenReason)
	}
}

func TestJournalRouteGivesTheLabelsOfThePage(t *testing.T) {
	actor, eventID, teamID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	u := &journalHTTPUC{page: eventUseCase.JournalPage{Labels: map[uuid.UUID]string{teamID: "Blue"}, Items: []eventUseCase.JournalEntryView{
		{ID: uuid.Must(uuid.NewV7()), At: time.Now(), Action: "team.hidden_changed", ObjectType: "team", ObjectID: teamID},
	}}}
	w := journalCall(journalRouter(u, actor), http.MethodGet, "/api/events/"+eventID.String()+"/manage/journal", "", nil)
	var envelope struct {
		Data struct{ Labels map[string]string }
	}
	if err := json.Unmarshal(w.Body.Bytes(), &envelope); err != nil || w.Code != http.StatusOK || envelope.Data.Labels[teamID.String()] != "Blue" {
		t.Fatalf("labels: %d %s", w.Code, w.Body.String())
	}
	if !u.filter.WithPeople {
		t.Fatal("the owner may see the people of the event: the log names them")
	}
}
