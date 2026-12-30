package postgres_test

import (
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

// Every query that reads the answers of people (the answers of a form, the answers of the team fields, the registration
// answers) is listed here with what keeps a sensitive answer from staff who do not hold the personal-data key, or says why
// it is not a reader of other people's answers. A new query that reads them fails this test until it is listed: look at
// docs of the requirements (sensitive questions) before adding it to the list.
var answerReaders = map[string]string{
	// the own answers of the person, never another person's
	"ExportUserFormAnswers":                   "own data export of the person",
	"GetEventFormAnswer":                      "the person's own answer (SubmitEventFormResponse, ownParticipantAnswers)",
	"UpsertEventFormAnswer":                   "write",
	"ListLatestRegistrationAnswersForUsers":   "staff lists (handler redactSensitive) and the person's own prefill",
	"ListEventFormAnswers":                    "staff form answers (handler: SensitiveFormKeys)",
	"ListEventParticipantRegistrationAnswers": "field-policy recount (counts only, nothing is returned)",
	"CountEventRegistrationAnswers":           "count only",
	"ListEventRegistrationAnswers":            "analytics of the registration: sensitive questions are not summarized (buildQuestions)",
	"UpdateEventRegistrationAnswers":          "field-policy write of staff-only values",
	"ListEventTeamExtraFields":                "field-policy recount (counts only)",
	"GetEventTeamExtraFields":                 "the team's own fields (members: captain only for sensitive, staff: redactSensitive)",
	"UpdateEventTeamExtraFields":              "write",
	"CountEventTeamsAnsweredAny":              "count only",
	"RemoveEventTeamAnswers":                  "delete",
	"ListEventTeams":                          "staff team lists (handler redactSensitive; filters and sort refused on sensitive keys)",
	"ListEventTeamsTable":                     "staff team table (handler redactSensitive; filters and sort refused on sensitive keys)",
	"ListEventParticipants":                   "staff participant lists (handler redactSensitive; filters refused on sensitive keys)",
	"ListEventParticipantsTable":              "staff participant table (handler redactSensitive; filters and sort refused on sensitive keys)",
	"CountEventParticipantsMatching":          "count over filters (filters refused on sensitive keys)",
	"CountEventParticipantsTable":             "count over filters (filters refused on sensitive keys)",
	"CountEventTeamsMatching":                 "count over filters (filters refused on sensitive keys)",
	"CountEventTeamsTable":                    "count over filters (filters refused on sensitive keys)",
	"CountEventParticipants":                  "count over filters (filters refused on sensitive keys)",
	"CountEventTeamsFiltered":                 "count over filters (filters refused on sensitive keys)",
	"GetLatestEventRegistrationAnswerRow":     "staff-only fields of one person (handler redactStaffValues)",
	"LockLatestEventRegistrationAnswerRow":    "the same row while an organizer changes it: handler updateParticipantAnswers refuses and drops the sensitive questions without the key",
	"ListEventParticipantsDetailed":           "staff participant lists (handler redactSensitive; filters refused on sensitive keys)",
	"UpdateEventFormAnswerValues":             "write of staff-only values",
	"ListEventFormCompletion":                 "counts only",
	"ListEventRegistrationErasedKeys":         "only the keys of erased answers, never a value",
	"ListEventForms":                          "only whether a form has any answer",
	"GetEventForm":                            "only whether the form has any answer",
	"DeleteEventForm":                         "delete of a form without answers",
	"ListEventFileFormAnswers":                "archive of an event: the forms right; sensitive questions only with the personal-data right (GetEventAnalyticsArchive)",
}

var queryName = regexp.MustCompile(`(?m)^-- name: (\w+)`)

func TestEveryReaderOfAnswersIsKnown(t *testing.T) {
	files, err := filepath.Glob("queries/*.sql")
	if err != nil || len(files) == 0 {
		t.Fatalf("no queries: %v", err)
	}
	readers := map[string]bool{}
	for _, file := range files {
		if strings.HasSuffix(file, "retention.sql") {
			continue // the purge is what deletes them
		}
		data, readErr := os.ReadFile(file)
		if readErr != nil {
			t.Fatal(readErr)
		}
		blocks := queryName.Split(string(data), -1)
		names := queryName.FindAllStringSubmatch(string(data), -1)
		for i, name := range names {
			body := blocks[i+1]
			if strings.Contains(body, "event_form_answers") || strings.Contains(body, "extra_fields") || strings.Contains(body, "event_registration_answers") {
				readers[name[1]] = true
			}
		}
	}
	var unknown []string
	for name := range readers {
		if _, listed := answerReaders[name]; !listed {
			unknown = append(unknown, name)
		}
	}
	sort.Strings(unknown)
	if len(unknown) > 0 {
		t.Fatalf("queries that read answers of people and are not in answerReaders (say what keeps a sensitive answer from staff without the key): %v", unknown)
	}
}
