package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The revision of a part of the frame stands while the page would show the same and changes when it would not.
func TestPanelPartRevisionFollowsTheRead(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	revision := func(part event.PanelPart) string {
		// The last one to leave ends the poller, so the next join reads anew.
		signal, _, leave, err := f.uc.WatchPanelPart(ctx, f.eventID, part)
		require.NoError(t, err)
		leave()
		require.NotEmpty(t, signal.Revision)
		return signal.Revision
	}

	showing := revision(event.PanelShowing)
	require.Equal(t, showing, revision(event.PanelShowing))
	_, err := f.uc.SetModulesShowing(ctx, f.eventID, f.modules(t), eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenNotChosen})
	require.NoError(t, err)
	require.NotEqual(t, showing, revision(event.PanelShowing))

	reports, jury := revision(event.PanelReports), revision(event.PanelJuryReports)
	_, err = f.uc.SendFairPlayReport(ctx, f.eventID, f.captainID, event.SendFairPlayReportInput{Kind: "problem", Body: "the page does not open"})
	require.NoError(t, err)
	require.NotEqual(t, reports, revision(event.PanelReports))
	require.Equal(t, jury, revision(event.PanelJuryReports), "a juror reads only the reports tied to a case")
}
