package eventJournalModel

import (
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
)

func entry(before, after Facts) Entry {
	return Entry{EventID: uuid.Must(uuid.NewV7()), Action: "team.hidden_changed", ObjectType: ObjectTeam, Before: before, After: after}
}

func TestEntryAcceptsShortFacts(t *testing.T) {
	e := entry(Facts{"hidden": false, "members": 3, "mode": "open"}, Facts{"hidden": true, "at": time.Now(), "team_id": uuid.Must(uuid.NewV7()), "ids": []string{"a", "b"}})
	e.Reason = strings.Repeat("я", MaxReasonLength)
	if err := e.Validate(); err != nil {
		t.Fatal(err)
	}
}

func TestEntryRefusesWhatCouldHoldPersonalData(t *testing.T) {
	cases := map[string]Entry{
		"an email value":        entry(nil, Facts{"contact": "a@b.c"}),
		"an email in a list":    entry(nil, Facts{"contacts": []string{"a@b.c"}}),
		"a name":                entry(nil, Facts{"name": "x"}),
		"a first name":          entry(nil, Facts{"first_name": "x"}),
		"a suffixed name":       entry(nil, Facts{"captain_name": "x"}),
		"an address":            entry(nil, Facts{"ip": "10.0.0.1"}),
		"an answer":             entry(nil, Facts{"answer": "x"}),
		"a flag":                entry(nil, Facts{"expected_flag": "x"}),
		"a token":               entry(nil, Facts{"setup_token": "x"}),
		"a long text":           entry(nil, Facts{"text": strings.Repeat("x", MaxFactLength+1)}),
		"a map":                 entry(nil, Facts{"fields": map[string]any{"a": 1}}),
		"an upper-case name":    entry(nil, Facts{"Hidden": true}),
		"too many facts":        entry(nil, many(maxFacts+1)),
		"a reason too long":     {EventID: uuid.Must(uuid.NewV7()), Action: "team.updated", ObjectType: ObjectTeam, Reason: strings.Repeat("x", MaxReasonLength+1)},
		"no event":              {Action: "team.updated", ObjectType: ObjectTeam},
		"an action without dot": {EventID: uuid.Must(uuid.NewV7()), Action: "hidden", ObjectType: ObjectTeam},
		"an upper-case action":  {EventID: uuid.Must(uuid.NewV7()), Action: "Team.Hidden", ObjectType: ObjectTeam},
	}
	for name, e := range cases {
		if err := e.Validate(); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func many(n int) Facts {
	f := Facts{}
	for i := 0; i < n; i++ {
		f["k"+strings.Repeat("a", i%5)+string(rune('a'+i%20))+string(rune('a'+i/20))] = i
	}
	return f
}
