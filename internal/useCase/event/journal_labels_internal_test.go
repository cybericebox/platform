package event

import (
	"testing"

	"github.com/gofrs/uuid"
)

func TestJournalLabelIDsReadsOneIDAndAListOfIDs(t *testing.T) {
	person, first, second := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	ids := journalLabelIDs([]JournalEntryView{{
		After: []byte(`{"person":"` + person.String() + `","added_team_ids":["` + first.String() + `","` + second.String() + `","not an id"],"minutes":5}`),
	}})
	if len(ids.People) != 1 || ids.People[0] != person {
		t.Errorf("people = %v, want %s", ids.People, person)
	}
	if len(ids.Teams) != 2 {
		t.Errorf("teams = %v, want two", ids.Teams)
	}
}
