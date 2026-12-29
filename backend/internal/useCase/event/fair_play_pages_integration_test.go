package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The organiser's tables reach every row: pages, the number of all that match, search, filters and order.
func TestFairPlayPages(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	send := func(who uuid.UUID, body string) uuid.UUID {
		sent, err := f.uc.SendFairPlayReport(ctx, f.eventID, who, event.SendFairPlayReportInput{Kind: "problem", Body: body})
		require.NoError(t, err)
		return sent.ID
	}
	first := send(f.redCaptain, "red one")
	send(f.redCaptain, "red two")
	send(f.captainID, "blue 100% broken")
	_, err := f.uc.AnswerFairPlayReport(ctx, f.eventID, first, "fixed", f.ownerID, true, false)
	require.NoError(t, err)
	page := func(q event.FairPlayTableQuery) ([]event.FairPlayReportView, int64) {
		items, total, listErr := f.uc.ListFairPlayReportsPage(ctx, f.eventID, q)
		require.NoError(t, listErr)
		return items, total
	}
	bodies := func(items []event.FairPlayReportView) (out []string) {
		for _, item := range items {
			out = append(out, item.Body)
		}
		return out
	}

	items, total := page(event.FairPlayTableQuery{PageSize: 2})
	require.EqualValues(t, 3, total)
	require.Equal(t, []string{"blue 100% broken", "red two"}, bodies(items), "the waiting and the newest first")
	items, total = page(event.FairPlayTableQuery{PageSize: 2, Page: 2})
	require.EqualValues(t, 3, total)
	require.Equal(t, []string{"red one"}, bodies(items))
	items, total = page(event.FairPlayTableQuery{Page: 9})
	require.EqualValues(t, 3, total, "a page past the end still says how many there are")
	require.Empty(t, items)
	items, _ = page(event.FairPlayTableQuery{Statuses: []string{"answered"}})
	require.Equal(t, []string{"red one"}, bodies(items))
	items, _ = page(event.FairPlayTableQuery{Search: "BROKEN"})
	require.Equal(t, []string{"blue 100% broken"}, bodies(items))
	items, _ = page(event.FairPlayTableQuery{TeamID: f.redID, Sort: event.TableSort{Key: "created"}})
	require.Equal(t, []string{"red one", "red two"}, bodies(items))
	items, _ = page(event.FairPlayTableQuery{Sort: event.TableSort{Key: "team", Desc: true}, Kinds: []string{"problem", "appeal"}})
	require.Len(t, items, 3)
	require.Equal(t, f.redID, items[0].TeamID)
	_, _, err = f.uc.ListFairPlayReportsPage(ctx, f.eventID, event.FairPlayTableQuery{Sort: event.TableSort{Key: "body"}})
	require.ErrorIs(t, err, event.ErrListQueryInvalid)

	opened, err := f.uc.OpenFairPlayCaseFromReport(ctx, f.eventID, first, f.ownerID)
	require.NoError(t, err)
	from, err := f.uc.ListFairPlayReports(ctx, f.eventID, event.FairPlayReportFilter{OpenedCaseID: opened.ID}, 0)
	require.NoError(t, err)
	require.Equal(t, []string{"red one"}, bodies(from))

	for _, sort := range []string{"", "teams", "facts", "opened"} {
		cases, count, listErr := f.uc.ListFairPlayCasesPage(ctx, f.eventID, event.FairPlayTableQuery{Sort: event.TableSort{Key: sort}, Rules: []string{"report"}, Statuses: []string{"open"}})
		require.NoError(t, listErr, sort)
		require.EqualValues(t, 1, count, sort)
		require.Len(t, cases, 1, sort)
		require.Equal(t, opened.ID, cases[0].ID, sort)
	}
	_, count, err := f.uc.ListFairPlayCasesPage(ctx, f.eventID, event.FairPlayTableQuery{Search: "no such team"})
	require.NoError(t, err)
	require.Zero(t, count)
}
