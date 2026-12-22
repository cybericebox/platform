package event_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

// A juror who is no organiser reads the appeals and the reports a case is tied to, and the timeline of the teams a case names; an
// organiser reads everything as before. The handler tells the use case which of the two asks.

// reportsUC answers a problem that no case is tied to, the way the database would hold one.
type reportsUC struct {
	jurorUC
	problem eventUseCase.FairPlayReportView
}

func (u reportsUC) GetFairPlayReport(_ context.Context, _, id uuid.UUID) (eventUseCase.FairPlayReportView, error) {
	v := u.problem
	v.ID = id
	return v, nil
}

func get(router http.Handler, path string) int {
	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
	return w.Code
}

func TestJuryView_AJurorReadsNoProblemReportsThatNoCaseIsTiedTo(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	base := "/api/events/" + eventID.String() + "/manage/fairplay/reports"

	uc := &fairPlayHTTPUC{}
	router := jurorRouter(jurorUC{fairPlayHTTPUC: uc, jury: true, holds: true}, actor)
	require.Equal(t, http.StatusOK, get(router, base+"?kind=problem"))
	require.True(t, uc.reportFilter.JuryView, "the list does not know it is asked by a juror")

	problem := eventUseCase.FairPlayReportView{Kind: "problem"}
	router = jurorRouter(reportsUC{jurorUC: jurorUC{fairPlayHTTPUC: uc, jury: true, holds: true}, problem: problem}, actor)
	require.Equal(t, http.StatusNotFound, get(router, base+"/"+uuid.Must(uuid.NewV7()).String()), "a juror read a problem report with no case")
	tied := uuid.Must(uuid.NewV7())
	router = jurorRouter(reportsUC{jurorUC: jurorUC{fairPlayHTTPUC: uc, jury: true, holds: true}, problem: eventUseCase.FairPlayReportView{Kind: "problem", OpenedCaseID: &tied}}, actor)
	require.Equal(t, http.StatusOK, get(router, base+"/"+uuid.Must(uuid.NewV7()).String()))

	// An organiser is not narrowed.
	organiser := &fairPlayHTTPUC{}
	router = journalRouter(organiser, actor)
	require.Equal(t, http.StatusOK, get(router, base+"?kind=problem"))
	require.False(t, organiser.reportFilter.JuryView)
}

func TestJuryView_TheTimelineKnowsWhoAsks(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	path := "/api/events/" + eventID.String() + "/manage/fairplay/timeline?teamA=" + uuid.Must(uuid.NewV7()).String() + "&teamB=" + uuid.Must(uuid.NewV7()).String()
	uc := &fairPlayHTTPUC{}
	require.Equal(t, http.StatusOK, get(jurorRouter(jurorUC{fairPlayHTTPUC: uc, jury: true, holds: true}, actor), path))
	require.True(t, uc.juryView)
	organiser := &fairPlayHTTPUC{}
	require.Equal(t, http.StatusOK, get(journalRouter(organiser, actor), path))
	require.False(t, organiser.juryView)
}

// A juror who is also an observer (a reader of the event) stays in the jury view: reading does not widen it.
type observerJurorUC struct{ jurorUC }

func (u observerJurorUC) RequireReadEvent(context.Context, uuid.UUID, uuid.UUID) error { return nil }

func TestJuryView_ReadingTheEventDoesNotWidenIt(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	uc := &fairPlayHTTPUC{}
	router := jurorRouter(observerJurorUC{jurorUC{fairPlayHTTPUC: uc, jury: true, holds: true}}, actor)
	require.Equal(t, http.StatusOK, get(router, "/api/events/"+eventID.String()+"/manage/fairplay/reports?kind=problem"))
	require.True(t, uc.reportFilter.JuryView, "a juror who is also an observer reads every problem report")
}

func post(router http.Handler, path string) int {
	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodPost, path, strings.NewReader(`{"Answer":"x"}`)))
	return w.Code
}

// The answer to a report and the case opened from it say "not found" to a juror on a report hidden from them, as for an id that is not there.
func TestJuryView_AHiddenReportIsNotFoundToAnswerOrOpenACaseFrom(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	base := "/api/events/" + eventID.String() + "/manage/fairplay/reports/" + uuid.Must(uuid.NewV7()).String()
	uc := &fairPlayHTTPUC{}
	hidden := jurorRouter(reportsUC{jurorUC: jurorUC{fairPlayHTTPUC: uc, jury: true, holds: true}, problem: eventUseCase.FairPlayReportView{Kind: "problem"}}, actor)
	require.Equal(t, http.StatusNotFound, post(hidden, base+"/answer"))
	require.Equal(t, http.StatusNotFound, post(hidden, base+"/case"))
	require.Empty(t, uc.answer)
	require.Equal(t, uuid.Nil, uc.opened)
	tied := uuid.Must(uuid.NewV7())
	shown := jurorRouter(reportsUC{jurorUC: jurorUC{fairPlayHTTPUC: uc, jury: true, holds: true}, problem: eventUseCase.FairPlayReportView{Kind: "problem", OpenedCaseID: &tied}}, actor)
	require.Equal(t, http.StatusOK, post(shown, base+"/answer"))
}
