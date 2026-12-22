package event

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/delivery/repository/eventChallengeRepo"
	eventModel "github.com/cybericebox/backend/internal/model/event"
)

func TestCountedHiddenLeavesOutWhatIsPlanned(t *testing.T) {
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	at := func(d time.Duration) *time.Time { v := now.Add(d); return &v }
	id := func(n byte) uuid.UUID { return uuid.UUID{15: n} }
	flag := func(n byte, f eventChallengeRepo.TaskFlag) eventChallengeRepo.TaskFlag {
		f.ID, f.EventExerciseID = id(n), id(n+100)
		return f
	}
	flags := []eventChallengeRepo.TaskFlag{
		flag(1, eventChallengeRepo.TaskFlag{}),
		flag(2, eventChallengeRepo.TaskFlag{Published: true}),
		flag(3, eventChallengeRepo.TaskFlag{OpenAt: at(3 * time.Hour)}),    // the organisers set its time
		flag(4, eventChallengeRepo.TaskFlag{OpenAt: at(-time.Minute)}),     // its time has passed and it is still hidden
		flag(5, eventChallengeRepo.TaskFlag{PartOpensAt: at(2 * time.Hour)}), // opens together with the event below
		flag(6, eventChallengeRepo.TaskFlag{PartOpensAt: at(30 * time.Hour)}), // a later part
		flag(7, eventChallengeRepo.TaskFlag{PartOpensAt: at(30 * time.Hour), PartOpensWithEvent: true}),
	}
	lifecycle := eventModel.Lifecycle{Configured: true, StartAt: now.Add(2 * time.Hour), FinishAt: at(48 * time.Hour)}
	ids, sets := countedHidden(flags, lifecycle, now)
	require.Equal(t, []uuid.UUID{id(1), id(4), id(5), id(7)}, ids)
	require.Len(t, sets, 4)

	// After the start a part that has not begun stays out: by its time, or because its button was not pressed.
	lifecycle.StartAt = now.Add(-time.Hour)
	ids, _ = countedHidden([]eventChallengeRepo.TaskFlag{
		flag(5, eventChallengeRepo.TaskFlag{PartOpensAt: at(2 * time.Hour)}),
		flag(8, eventChallengeRepo.TaskFlag{PartOpensAt: at(-time.Minute), PartStartMode: int16(eventModel.StartByButton)}),
		flag(9, eventChallengeRepo.TaskFlag{PartOpensAt: at(-time.Minute), PartStartMode: int16(eventModel.StartByButton), PartStartedAt: at(-time.Minute)}),
	}, lifecycle, now)
	require.Equal(t, []uuid.UUID{id(9)}, ids)

	require.False(t, sameTasks(nil, nil), "nothing hidden is never an intended set")
}
