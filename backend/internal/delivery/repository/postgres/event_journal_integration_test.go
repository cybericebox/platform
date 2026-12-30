package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventJournalRepo"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

func TestEventJournalListsNewestFirstWithFiltersAndCursor(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	event := mustSeedEventForParticipants(t, db, "journal-list")
	other := mustSeedEventForParticipants(t, db, "journal-other")
	actor := mustSeedUser(t, db, "journal-actor@test.test")
	repo := eventJournalRepo.New(db.Queries)
	team, task := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	at := func(minutes int) time.Time { return itNow.Add(time.Duration(minutes) * time.Minute) }
	entries := []eventJournalModel.Entry{
		{EventID: event.ID, At: at(1), ActorID: actor, Action: "team.hidden_changed", ObjectType: "team", ObjectID: team, Reason: "second account",
			Before: eventJournalModel.Facts{"hidden": false}, After: eventJournalModel.Facts{"hidden": true}},
		{EventID: event.ID, At: at(2), ActorID: actor, Action: "team.admission_changed", ObjectType: "team", ObjectID: team},
		{EventID: event.ID, At: at(3), Action: "lifecycle.updated", ObjectType: "event", ObjectID: event.ID, After: eventJournalModel.Facts{"start_at": at(60)}},
		{EventID: event.ID, At: at(4), ActorID: actor, Action: "tasks.visibility_updated", ObjectType: "task", ObjectID: task, ObjectLabel: "Warm-up"},
		{EventID: other.ID, At: at(5), ActorID: actor, Action: "team.hidden_changed", ObjectType: "team", ObjectID: team},
	}
	for _, e := range entries {
		require.NoError(t, repo.Append(ctx, e))
	}

	all, err := repo.List(ctx, event.ID, eventJournalRepo.Filter{}, 50)
	require.NoError(t, err)
	require.Len(t, all, 4, "the entries of another event never appear")
	require.Equal(t, []string{"tasks.visibility_updated", "lifecycle.updated", "team.admission_changed", "team.hidden_changed"},
		[]string{all[0].Action, all[1].Action, all[2].Action, all[3].Action})
	require.Equal(t, actor, all[0].ActorID)
	require.NotEmpty(t, all[0].ActorName)
	require.Equal(t, uuid.Nil, all[1].ActorID, "a change of the platform has no actor")
	require.JSONEq(t, `{"hidden":true}`, string(all[3].After))
	require.Equal(t, "second account", all[3].Reason)
	require.Equal(t, "Warm-up", all[0].ObjectLabel)

	group, err := repo.List(ctx, event.ID, eventJournalRepo.Filter{Actions: []string{"team"}}, 50)
	require.NoError(t, err)
	require.Len(t, group, 2, "a group name finds the actions of the group")
	exact, err := repo.List(ctx, event.ID, eventJournalRepo.Filter{Actions: []string{"team.hidden_changed"}}, 50)
	require.NoError(t, err)
	require.Len(t, exact, 1)
	partial, err := repo.List(ctx, event.ID, eventJournalRepo.Filter{Actions: []string{"tea"}}, 50)
	require.NoError(t, err)
	require.Empty(t, partial, "a prefix of a word is not a group")
	underscore, err := repo.List(ctx, event.ID, eventJournalRepo.Filter{Actions: []string{"team.hidden_chang_d"}}, 50)
	require.NoError(t, err)
	require.Empty(t, underscore, "no wildcard characters")

	byObject, err := repo.List(ctx, event.ID, eventJournalRepo.Filter{ObjectType: "team", ObjectID: team}, 50)
	require.NoError(t, err)
	require.Len(t, byObject, 2)
	byActor, err := repo.List(ctx, event.ID, eventJournalRepo.Filter{ActorIDs: []uuid.UUID{actor}}, 50)
	require.NoError(t, err)
	require.Len(t, byActor, 3)
	from, to := at(2), at(4)
	window, err := repo.List(ctx, event.ID, eventJournalRepo.Filter{From: &from, To: &to}, 50)
	require.NoError(t, err)
	require.Len(t, window, 2, "from is inclusive, to is exclusive")

	first, err := repo.List(ctx, event.ID, eventJournalRepo.Filter{}, 2)
	require.NoError(t, err)
	next, err := repo.List(ctx, event.ID, eventJournalRepo.Filter{After: first[1].ID}, 2)
	require.NoError(t, err)
	require.Len(t, next, 2)
	require.Equal(t, all[2].ID, next[0].ID)
	elsewhere, err := repo.List(ctx, other.ID, eventJournalRepo.Filter{After: first[1].ID}, 2)
	require.NoError(t, err)
	require.Empty(t, elsewhere, "a cursor of another event reads nothing")
}

func TestEventJournalOutlivesTheActorAndGoesWithTheEvent(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	event := mustSeedEventForParticipants(t, db, "journal-erase")
	actor := mustSeedUser(t, db, "journal-erased@test.test")
	repo := eventJournalRepo.New(db.Queries)
	require.NoError(t, repo.Append(ctx, eventJournalModel.Entry{EventID: event.ID, At: itNow, ActorID: actor, Action: "team.created", ObjectType: "team"}))

	_, err := db.Pool.Exec(ctx, `DELETE FROM users WHERE id = $1`, actor)
	require.NoError(t, err)
	rows, err := repo.List(ctx, event.ID, eventJournalRepo.Filter{}, 10)
	require.NoError(t, err)
	require.Len(t, rows, 1, "deleting the account keeps the record of what happened")
	require.Equal(t, uuid.Nil, rows[0].ActorID)
	require.Empty(t, rows[0].ActorName)

	_, err = db.Pool.Exec(ctx, `DELETE FROM events WHERE id = $1`, event.ID)
	require.NoError(t, err)
	var left int
	require.NoError(t, db.Pool.QueryRow(ctx, `SELECT count(*) FROM event_journal`).Scan(&left))
	require.Zero(t, left, "the journal goes with the event")
}

func TestEventJournalRefusesWhatCouldHoldPersonalData(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	event := mustSeedEventForParticipants(t, db, "journal-guard")
	repo := eventJournalRepo.New(db.Queries)
	entry := func(before, after eventJournalModel.Facts) eventJournalModel.Entry {
		return eventJournalModel.Entry{EventID: event.ID, At: itNow, Action: "team.updated", ObjectType: "team", Before: before, After: after}
	}
	for name, e := range map[string]eventJournalModel.Entry{
		"an email":          entry(nil, eventJournalModel.Facts{"contact": "someone@example.org"}),
		"a name field":      entry(nil, eventJournalModel.Facts{"name": "Olena"}),
		"a suffixed name":   entry(nil, eventJournalModel.Facts{"captain_name": "Olena"}),
		"an answer":         entry(eventJournalModel.Facts{"answer": "ICE{x}"}, nil),
		"a long text":       entry(nil, eventJournalModel.Facts{"note_text": string(make([]rune, 300))}),
		"a nested value":    entry(nil, eventJournalModel.Facts{"fields": map[string]any{"a": 1}}),
		"a bad action":      {EventID: event.ID, At: itNow, Action: "Hidden", ObjectType: "team"},
		"a bad object type": {EventID: event.ID, At: itNow, Action: "team.hidden_changed", ObjectType: "t"},
		"no event":          {At: itNow, Action: "team.hidden_changed", ObjectType: "team"},
	} {
		require.Error(t, repo.Append(context.Background(), e), name)
	}
	rows, err := repo.List(context.Background(), event.ID, eventJournalRepo.Filter{}, 10)
	require.NoError(t, err)
	require.Empty(t, rows)
}
