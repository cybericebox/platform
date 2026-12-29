package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// A lab of a part with no end is created: it is kept as long as the event, and without limit while it never closes.
func TestStandEngine_CreatesLabsInAPartWithNoEnd(t *testing.T) {
	for name, closes := range map[string]bool{"the event closes": true, "the event never closes": false} {
		t.Run(name, func(t *testing.T) {
			f := newStandFixture(t)
			ctx := context.Background()
			_, err := f.db.Pool.Exec(ctx, `UPDATE events SET available_from = publish_at - interval '1 hour' WHERE id = $1`, f.eventID)
			require.NoError(t, err)
			if !closes {
				_, err = f.db.Pool.Exec(ctx, `UPDATE events SET withdraw_at = NULL, finish_at = NULL WHERE id = $1`, f.eventID)
				require.NoError(t, err)
			}
			f.onePart(t)
			_, err = f.db.Pool.Exec(ctx, `UPDATE event_stages SET closes_at = NULL, opens_at = now() - interval '1 minute' WHERE event_id = $1`, f.eventID)
			require.NoError(t, err)
			parts, err := f.uc.ListEventStages(ctx, f.eventID)
			require.NoError(t, err)
			require.Nil(t, parts[0].ClosesAt)
			_, err = f.uc.SetEventExerciseStage(ctx, f.eventID, f.setOf(t, f.infraOne), &parts[0].ID)
			require.NoError(t, err)

			f.pass(t)

			require.NotEmpty(t, f.agent.deployed, "the labs of the part are deployed")
			var labs, limited int
			var until *time.Time
			require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*), count(retention_until), max(retention_until) FROM event_team_labs WHERE event_id = $1`, f.eventID).Scan(&labs, &limited, &until))
			require.NotZero(t, labs)
			if closes {
				require.Equal(t, labs, limited)
				require.True(t, until.After(time.Now()))
			} else {
				require.Zero(t, limited, "no end, no limit")
			}
		})
	}
}
