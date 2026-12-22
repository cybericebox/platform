package event

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/repository/eventChallengeRepo"
	eventModel "github.com/cybericebox/backend/internal/model/event"
)

// A big task of a part for chosen teams is not named on a public screen while the part is not over; after it, the ordinary rule.
func TestBigTaskOfAChosenPartIsNamedOnlyWhenThePartIsOver(t *testing.T) {
	at := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	question := func(chosen bool, phase eventModel.StagePhase) eventChallengeRepo.BigTaskQuestion {
		return eventChallengeRepo.BigTaskQuestion{TaskID: uuid.Must(uuid.NewV7()), TaskName: "Secret", Stage: phase, StageChosen: chosen, At: at}
	}
	for _, c := range []struct {
		name   string
		q      eventChallengeRepo.BigTaskQuestion
		status eventModel.LifecycleStatus
		want   bool
	}{
		{"open part for everybody", question(false, eventModel.StagePhaseOpen), eventModel.LifecycleStarted, true},
		{"open part of chosen teams", question(true, eventModel.StagePhaseOpen), eventModel.LifecycleStarted, false},
		{"part of chosen teams that has not begun", question(true, eventModel.StagePhaseUpcoming), eventModel.LifecycleStarted, false},
		{"part of chosen teams that is over", question(true, eventModel.StagePhaseClosed), eventModel.LifecycleStarted, true},
		{"part of chosen teams that is over, the event finished", question(true, eventModel.StagePhaseClosed), eventModel.LifecycleFinished, true},
	} {
		if got := bigTaskNamed(c.q, c.status); got != c.want {
			t.Errorf("%s: named = %v, want %v", c.name, got, c.want)
		}
	}
}

func TestSecretPartsAreChosenPartsThatAreNotOver(t *testing.T) {
	at := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	stage := func(mode eventModel.ParticipantsMode, opens, closes time.Duration) eventModel.Stage {
		return eventModel.Stage{ID: uuid.Must(uuid.NewV7()), Name: "P", OpensAt: at.Add(opens), ClosesAt: at.Add(closes), ParticipantsMode: mode}
	}
	everybody := stage(eventModel.ParticipantsEverybody, -time.Hour, time.Hour)
	runningChosen := stage(eventModel.ParticipantsChosen, -time.Hour, time.Hour)
	laterChosen := stage(eventModel.ParticipantsChosen, time.Hour, 2*time.Hour)
	overChosen := stage(eventModel.ParticipantsChosen, -3*time.Hour, -time.Hour)
	secret := secretParts([]eventModel.Stage{everybody, runningChosen, laterChosen, overChosen}, at)
	if secret[everybody.ID] || !secret[runningChosen.ID] || !secret[laterChosen.ID] || secret[overChosen.ID] {
		t.Fatalf("secret = %v", secret)
	}
	entries := []RatingEntryView{{TeamID: uuid.Must(uuid.NewV7()), Parts: []RatingPartView{{PartID: everybody.ID}, {PartID: runningChosen.ID}, {PartID: overChosen.ID}}}}
	got := withoutSecretParts(entries, secret)
	if len(got[0].Parts) != 2 || got[0].Parts[0].PartID != everybody.ID || got[0].Parts[1].PartID != overChosen.ID {
		t.Fatalf("parts of a public row = %+v", got[0].Parts)
	}
	if len(entries[0].Parts) != 3 {
		t.Fatal("the shared read must not be cut in place")
	}
}

func TestLiveScreenNamesNoSecretPart(t *testing.T) {
	at := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	pressed := at.Add(-time.Minute)
	stages := []eventModel.Stage{
		{Name: "Qualifying", OpensAt: at.Add(-time.Hour), ClosesAt: at.Add(time.Hour)},
		{Name: "Final", OpensAt: at.Add(-time.Hour), ClosesAt: at.Add(time.Hour), ParticipantsMode: eventModel.ParticipantsChosen},
		{Name: "Old final", OpensAt: at.Add(-5 * time.Hour), ClosesAt: at.Add(-4 * time.Hour), ParticipantsMode: eventModel.ParticipantsChosen},
		{Name: "By the button", OpensAt: at.Add(2 * time.Hour), ClosesAt: at.Add(3 * time.Hour), StartMode: eventModel.StartByButton},
		{Name: "Pressed", OpensAt: at.Add(time.Hour), ClosesAt: at.Add(3 * time.Hour), StartMode: eventModel.StartByButton, StartedAt: &pressed},
	}
	var names []string
	for _, stage := range toLiveScreenStages(publicStages(stages, at)) {
		names = append(names, stage.Name)
	}
	if len(names) != 3 || names[0] != "Old final" || names[1] != "Qualifying" || names[2] != "Pressed" {
		t.Fatalf("the screen names %v", names)
	}
}
