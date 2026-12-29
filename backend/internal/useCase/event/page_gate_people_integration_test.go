package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The organizer's list of who agreed with a page: participants and applicants only, at the current version.
func TestPageGatePeople(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	page := f.taskAccessPage(t, "rules")
	person := func(name string, status int, invited bool) (id uuid.UUID) {
		require.NoError(t, f.db.Pool.QueryRow(ctx, "INSERT INTO users SELECT (jsonb_populate_record(NULL::users, to_jsonb(u) || jsonb_build_object('id', gen_random_uuid(), 'email', $2::text, 'first_name', $3::text, 'last_name', 'Person'))).* FROM users u WHERE u.id = $1 RETURNING id",
			f.captainID, name+"@gate.test", name).Scan(&id))
		f.run(t, "INSERT INTO event_participants (event_id, user_id, status, invited, created_at) VALUES ($1, $2, $3, $4, now())", f.eventID, id, status, invited)
		return id
	}
	released := person("Released", 2, false)
	applicant := person("Applicant", 1, false)
	person("Invitee", 1, true)
	person("Rejected", 3, false)
	list := func(in event.PageGatePeopleFilter) event.PageGatePeopleView {
		in.EventID, in.PageID = f.eventID, page
		got, err := f.uc.ListEventPageGatePeople(ctx, in)
		require.NoError(t, err)
		return got
	}
	states := func(v event.PageGatePeopleView) map[uuid.UUID]string {
		out := map[uuid.UUID]string{}
		for _, p := range v.Items {
			out[p.UserID] = p.State
		}
		return out
	}

	require.Empty(t, list(event.PageGatePeopleFilter{}).Items, "no gate, nobody to ask")

	f.gate(t, page, false, "challenge.view")
	require.NoError(t, f.uc.ConfirmEventPage(ctx, f.eventID, f.captainID, "rules"))
	require.NoError(t, f.uc.WaiveEventPage(ctx, f.eventID, page, released, f.ownerID, "signed on paper"))

	got := list(event.PageGatePeopleFilter{})
	require.Equal(t, map[uuid.UUID]string{f.captainID: "agreed", released: "waived", applicant: "waiting"}, states(got))
	require.Equal(t, event.PageGatePeopleCounts{Total: 3, Agreed: 1, Waiting: 1, Waived: 1}, got.Counts)
	require.EqualValues(t, 3, got.Total)
	for _, p := range got.Items {
		require.Equal(t, p.State != "waiting", p.At != nil, p.State)
		if p.UserID == f.captainID {
			require.NotEmpty(t, p.TeamName)
		}
	}

	waiting := list(event.PageGatePeopleFilter{State: "waiting"})
	require.Equal(t, map[uuid.UUID]string{applicant: "waiting"}, states(waiting))
	require.EqualValues(t, 1, waiting.Total)
	require.Equal(t, got.Counts, waiting.Counts, "the counts ignore the filters")

	require.Len(t, list(event.PageGatePeopleFilter{Search: "applicant per"}).Items, 1)
	require.Len(t, list(event.PageGatePeopleFilter{Search: "applicant@gate"}).Items, 1)
	require.Empty(t, list(event.PageGatePeopleFilter{Search: "applicant@gate", HideEmails: true}).Items, "who sees addresses masked does not search by them")

	seen := map[uuid.UUID]bool{}
	cursor := uuid.Nil
	for range 3 {
		step := list(event.PageGatePeopleFilter{Cursor: cursor, PageSize: 1})
		require.Len(t, step.Items, 1)
		seen[step.Items[0].UserID] = true
		cursor = step.NextCursor
	}
	require.Len(t, seen, 3)
	require.Equal(t, uuid.Nil, cursor)

	view, err := f.uc.GetEventPageGate(ctx, f.eventID, page)
	require.NoError(t, err)
	require.Equal(t, [3]int64{3, 1, 1}, [3]int64{view.Total, view.Confirmed, view.Waived})

	f.gate(t, page, true, "challenge.view")
	require.Equal(t, event.PageGatePeopleCounts{Total: 3, Waiting: 3}, list(event.PageGatePeopleFilter{}).Counts, "asked again")

	_, err = f.uc.ListEventPageGatePeople(ctx, event.PageGatePeopleFilter{EventID: uuid.Must(uuid.NewV7()), PageID: page})
	require.Error(t, err, "a page of another event is not found")
}
