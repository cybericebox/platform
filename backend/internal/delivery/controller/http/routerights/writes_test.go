package routerights

import (
	"slices"
	"strings"
	"testing"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
)

// readingEventRights only look at the event or take data out of it: none of them may be what opens a route that writes.
var readingEventRights = []rights.Right{
	rights.EventSee, rights.EventOpen, rights.EventSettingsView, rights.EventPagesView, rights.EventFormsView,
	rights.EventFormsAnswers, rights.EventParticipantsView, rights.EventParticipantsPersonal, rights.EventTeamsView,
	rights.EventTasksView, rights.EventAttemptsView, rights.EventAnswersView, rights.EventFairplayView,
	rights.EventResultsView, rights.EventLabsView, rights.EventPreview, rights.EventRegistryView, rights.EventCommsView,
	rights.EventStatsView, rights.EventStatsPeople, rights.EventStatsSensitive, rights.EventExport,
	rights.EventJournalView, rights.EventStaffView,
}

// writesThatOnlyRead are the writing methods of an event that need no right to change the event, and why.
var writesThatOnlyRead = map[string]string{
	"DELETE /events/:id/manage/participant-preview/labs/:deployID":                                           "ends a lab of the caller's own preview",
	"DELETE /events/:id/manage/participant-preview/runs":                                                     "clears the caller's own preview runs",
	"POST /events/:id/manage/participant-preview/selections/:selectionID/proxy":                              "opens a device of the caller's own preview",
	"DELETE /events/:id/manage/participant-preview/selections/:selectionID/run":                              "ends the caller's own preview run",
	"POST /events/:id/manage/participant-preview/selections/:selectionID/start":                              "starts the caller's own preview run",
	"POST /events/:id/manage/participant-preview/selections/:selectionID/tasks/:taskID/hints/:hintID/unlock": "a hint in the caller's own preview, no points",
	"POST /events/:id/manage/participant-preview/selections/:selectionID/tasks/:taskID/read":                 "theory marked read in the caller's own preview",
	"POST /events/:id/manage/participant-preview/selections/:selectionID/tasks/:taskID/submit":               "an answer in the caller's own preview, no points",
	"POST /events/:id/manage/notification-templates/email/preview":                                           "renders a letter from the text in the request, stores and sends nothing",
	"POST /events/self/render-grant":                                                                         "a short pass to draw a page, changes nothing",
	"POST /events/:id/manage/analytics/report/files":                                                         "makes a file of the event; a POST only to keep the password out of the address",
}

func changesAnEvent(r rights.Right) bool {
	spec, ok := rights.Lookup(r)
	return ok && spec.Class == rights.ClassEvent && !slices.Contains(readingEventRights, r)
}

// Every writing route of an event asks for a right to change that event: a right on a module, on everything of another
// kind, or a right that only looks does not open it. With alternatives, each of them has to be such a right.
func TestEveryWriteOfAnEventAsksForARightToChangeIt(t *testing.T) {
	writes := 0
	for route, need := range Table() {
		method, path, _ := strings.Cut(route, " ")
		if method == "GET" || !(strings.HasPrefix(path, "/events/:id") || strings.HasPrefix(path, "/events/self") || strings.HasPrefix(path, "/events/bulk")) {
			continue
		}
		writes++
		ok := slices.ContainsFunc(need.All, changesAnEvent) ||
			(len(need.Any) > 0 && !slices.ContainsFunc(need.Any, func(r rights.Right) bool { return !changesAnEvent(r) }))
		if _, listed := writesThatOnlyRead[route]; listed {
			if ok {
				t.Errorf("%s: asks for a right to change the event, remove it from the exceptions", route)
			}
			continue
		}
		if !ok {
			t.Errorf("%s: needs %v, no right to change the event among them", route, need)
		}
	}
	if writes < 150 {
		t.Fatalf("only %d writing routes of events seen: the filter is wrong", writes)
	}
	for route := range writesThatOnlyRead {
		if _, ok := Table()[route]; !ok {
			t.Errorf("%s: an exception without a route", route)
		}
	}
}
