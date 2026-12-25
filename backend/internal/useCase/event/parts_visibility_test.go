package event

import (
	"slices"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventChallengeRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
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
		if got := bigTaskNamed(c.q, c.status, true); got != c.want {
			t.Errorf("%s: named = %v, want %v", c.name, got, c.want)
		}
	}
}

// A part for chosen teams is in the public rating as any other: the finalists and the hall read the standings of the final.
func TestRatingKeepsAChosenPart(t *testing.T) {
	at := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	final := eventModel.Stage{ID: uuid.Must(uuid.NewV7()), Name: "Final", OpensAt: at.Add(-time.Hour), ClosesAt: at.Add(time.Hour),
		ParticipantsMode: eventModel.ParticipantsChosen, RatingWeight: 1}
	entries := []RatingEntryView{{TeamID: uuid.Must(uuid.NewV7()), Parts: []RatingPartView{{PartID: final.ID}}}}
	got := buildRating(entries, []eventModel.Stage{final}, nil, eventConfigModel.ResultsSettings{}, participantVisibility{ownPoints: true}, nil, true)
	if got == nil || len(got.Scopes) != 1 || got.Scopes[0].Name != "Final" || len(got.Entries[0].Parts) != 1 {
		t.Fatalf("rating = %+v", got)
	}
}

func TestLiveScreenDoesNotNameAPartThatWaitsForItsButton(t *testing.T) {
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
	for _, stage := range toLiveScreenStages(publicStages(stages)) {
		names = append(names, stage.Name)
	}
	if slices.Sort(names); !slices.Equal(names, []string{"Final", "Old final", "Pressed", "Qualifying"}) {
		t.Fatalf("the screen names %v", names)
	}
}
