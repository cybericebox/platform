package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// onlyRights holds the given rights on everything and nothing else.
type onlyRights []rights.Right

func (o onlyRights) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	return rights.Grants{All: []rights.Grant{{Rights: o}}}, nil
}

func holding(rs ...rights.Right) context.Context {
	return rights.WithChecker(context.Background(), rights.NewChecker(onlyRights(rs), rights.FactorsOff, nil))
}

// A right to copy modules, held on everything, does not put a copy into an event: nothing of the event is read.
func TestForkEventExerciseNeedsTheRightToChangeTheTasks(t *testing.T) {
	uc := event.NewEventUseCase(event.Dependencies{})
	ctx := holding(rights.EventSee, rights.EventOpen, rights.ModuleList, rights.ModuleOpenFull, rights.ModuleCreate, rights.ModuleCopy)
	_, err := uc.ForkEventExercise(ctx, uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), false)
	require.Error(t, err)
}

// Walking through the preview does not let anybody save its list: nothing is written.
func TestPutPreviewSettingsNeedsTheRightToChangeTheSettings(t *testing.T) {
	uc := event.NewEventUseCase(event.Dependencies{})
	ctx := holding(rights.EventSee, rights.EventOpen, rights.EventTasksView, rights.EventPreview)
	_, err := uc.PutPreviewSettings(ctx, uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), event.PreviewSettingsInput{Inherit: true})
	require.Error(t, err)
}
