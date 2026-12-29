package event_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// asOwner is the request context of the event owner: the journal takes the actor from it.
func (f *standFixture) asOwner() context.Context {
	return rbac.ContextWithCurrentUserSession(context.Background(), rbac.Claims{UserID: f.ownerID})
}

func (f *standFixture) journal(t *testing.T, filter event.JournalFilter) []event.JournalEntryView {
	t.Helper()
	page, err := f.uc.ListEventJournal(context.Background(), f.eventID, filter, uuid.Nil, 100)
	require.NoError(t, err)
	return page.Items
}

func TestJournalRecordsHidingATeamWithItsReason(t *testing.T) {
	f := newStandFixture(t)
	view, err := f.uc.SetTeamHidden(f.asOwner(), f.eventID, f.blueID, true, "  played from a second account ")
	require.NoError(t, err)
	require.True(t, view.Hidden)

	items := f.journal(t, event.JournalFilter{Actions: []string{"team"}})
	require.Len(t, items, 1)
	require.Equal(t, "team.hidden_changed", items[0].Action)
	require.Equal(t, "team", items[0].ObjectType)
	require.Equal(t, f.blueID, items[0].ObjectID)
	require.Equal(t, f.ownerID, items[0].ActorID)
	require.Equal(t, "played from a second account", items[0].Reason)
	require.JSONEq(t, `{"hidden":false}`, string(items[0].Before))
	require.JSONEq(t, `{"hidden":true}`, string(items[0].After))

	// the same state again changes nothing and logs nothing; a group name is a whole word of the action
	_, err = f.uc.SetTeamHidden(f.asOwner(), f.eventID, f.blueID, true, "again")
	require.NoError(t, err)
	require.Len(t, f.journal(t, event.JournalFilter{}), 1)
	require.Empty(t, f.journal(t, event.JournalFilter{Actions: []string{"tea"}}))
	require.Len(t, f.journal(t, event.JournalFilter{Actions: []string{"team.hidden_changed"}, ObjectID: f.blueID}), 1)
	require.Empty(t, f.journal(t, event.JournalFilter{ObjectID: f.redID}))

	// a reason longer than the journal keeps is refused before anything changes
	_, err = f.uc.SetTeamHidden(f.asOwner(), f.eventID, f.redID, true, string(make([]rune, 1001)))
	require.ErrorIs(t, err, eventModel.ErrEventJournalReasonTooLong.Err())
	require.Len(t, f.journal(t, event.JournalFilter{}), 1)
}

// failingSaveUOW commits nothing: the unit of work fails when it is saved, as a lost connection would.
type failingSaveUOW struct {
	inner postgres.IUnitOfWorker[event.IRepository]
}

type failingSaveUnit struct{ postgres.UoW }

func (u failingSaveUnit) Save() error {
	_ = u.UoW.Restore()
	return errors.New("commit lost")
}

func (w failingSaveUOW) UnitOfWork(ctx context.Context) (context.Context, event.IRepository, postgres.UoW, error) {
	txCtx, repo, unit, err := w.inner.UnitOfWork(ctx)
	if err != nil {
		return txCtx, repo, unit, err
	}
	return txCtx, repo, failingSaveUnit{unit}, nil
}

func TestJournalEntryAndChangeCommitTogether(t *testing.T) {
	f := newStandFixture(t)
	failing := event.NewEventUseCase(event.Dependencies{Repo: f.db.Queries,
		UoW: failingSaveUOW{postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool))}})
	_, err := failing.SetTeamHidden(f.asOwner(), f.eventID, f.blueID, true, "x")
	require.Error(t, err)
	var hidden bool
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT hidden FROM event_teams WHERE id = $1`, f.blueID).Scan(&hidden))
	require.False(t, hidden, "the change is rolled back with its entry")
	require.Empty(t, f.journal(t, event.JournalFilter{}), "no entry of a change that did not happen")

	// the name goes through a unit of its own: the same rule
	_, err = failing.UpdateEventPublicName(f.asOwner(), f.eventID, "Renamed", f.ownerID)
	require.Error(t, err)
	require.Empty(t, f.journal(t, event.JournalFilter{}))
}

func TestExpectedVersionRefusesAStaleWrite(t *testing.T) {
	f := newStandFixture(t)
	ctx := f.asOwner()
	cfg, err := f.uc.GetEventConfig(ctx, f.eventID)
	require.NoError(t, err)
	// every request carries its own version
	sent := func(at time.Time) context.Context { return eventModel.WithExpectedVersion(ctx, at) }
	_, err = f.uc.UpdateEventTheme(sent(cfg.UpdatedAt.Add(-time.Hour)), f.eventID, "#112233", "", f.ownerID)
	require.ErrorIs(t, err, eventModel.ErrEventModified.Err())
	require.Empty(t, f.journal(t, event.JournalFilter{}), "a refused write leaves no entry")

	changed, err := f.uc.UpdateEventTheme(sent(cfg.UpdatedAt), f.eventID, "#112233", "", f.ownerID)
	require.NoError(t, err)
	// the version moved: the same version is stale now, and a write without a version is not checked
	_, err = f.uc.UpdateEventTheme(sent(cfg.UpdatedAt), f.eventID, "#445566", "", f.ownerID)
	require.ErrorIs(t, err, eventModel.ErrEventModified.Err())
	_, err = f.uc.UpdateEventTheme(ctx, f.eventID, "#445566", "", f.ownerID)
	require.NoError(t, err)
	_, err = f.uc.UpdateEventTheme(sent(changed.UpdatedAt.Add(time.Second)), f.eventID, "#778899", "", f.ownerID)
	require.ErrorIs(t, err, eventModel.ErrEventModified.Err())

	items := f.journal(t, event.JournalFilter{Actions: []string{"settings.theme_updated"}})
	require.Len(t, items, 2)
	require.JSONEq(t, `{"theme_changed":true}`, string(items[0].After), "the log says that the theme changed, not what it became")

	// the events row has a version of its own (the name, the schedule)
	e, err := f.uc.GetEvent(ctx, f.eventID)
	require.NoError(t, err)
	_, err = f.uc.UpdateEventPublicName(sent(e.UpdatedAt.Add(-time.Minute)), f.eventID, "Stale name", f.ownerID)
	require.ErrorIs(t, err, eventModel.ErrEventModified.Err())
	name, err := f.uc.UpdateEventPublicName(sent(e.UpdatedAt), f.eventID, "Fresh name", f.ownerID)
	require.NoError(t, err)
	require.Equal(t, "Fresh name", name)
	renamed := f.journal(t, event.JournalFilter{Actions: []string{"event.renamed"}})
	require.Len(t, renamed, 1)
	require.JSONEq(t, `{"title":"Fresh name"}`, string(renamed[0].After), "the public name of an event is not personal data: the log keeps the new one")
	require.NotEmpty(t, renamed[0].Before)
}

func TestPublishingAFormTwiceAtOnceGivesACleanAnswer(t *testing.T) {
	f := newStandFixture(t)
	ctx := f.asOwner()
	input := event.CreateEventFormInput{Title: "Survey", Enabled: true, Document: eventContentModel.Document{Blocks: []eventContentModel.Block{}}}
	form, err := f.uc.CreateEventForm(ctx, f.eventID, input)
	require.NoError(t, err)

	const people = 6
	errs := make([]error, people)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := range errs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			_, errs[i] = f.uc.UpdateEventForm(ctx, f.eventID, form.ID, input)
		}()
	}
	close(start)
	wg.Wait()
	published := 0
	for _, e := range errs {
		if e == nil {
			published++
			continue
		}
		require.ErrorIs(t, e, eventModel.ErrEventModified.Err(), "the loser is told the form changed, not that the platform failed")
	}
	require.GreaterOrEqual(t, published, 1)
	require.Len(t, f.journal(t, event.JournalFilter{Actions: []string{"forms.updated"}}), published, "one entry per publication that happened")

	// with the version the person read, a second publication from the same screen is refused
	current, err := f.uc.GetEventForm(ctx, f.eventID, form.ID)
	require.NoError(t, err)
	_, err = f.uc.UpdateEventForm(eventModel.WithExpectedVersion(ctx, current.UpdatedAt), f.eventID, form.ID, input)
	require.NoError(t, err)
	_, err = f.uc.UpdateEventForm(eventModel.WithExpectedVersion(ctx, current.UpdatedAt), f.eventID, form.ID, input)
	require.ErrorIs(t, err, eventModel.ErrEventModified.Err())
}

func TestJournalPagesNewestFirst(t *testing.T) {
	f := newStandFixture(t)
	ctx := f.asOwner()
	for _, hidden := range []bool{true, false, true, false} {
		_, err := f.uc.SetTeamHidden(ctx, f.eventID, f.redID, hidden, "")
		require.NoError(t, err)
	}
	first, err := f.uc.ListEventJournal(ctx, f.eventID, event.JournalFilter{}, uuid.Nil, 3)
	require.NoError(t, err)
	require.Len(t, first.Items, 3)
	require.NotEqual(t, uuid.Nil, first.NextCursor)
	second, err := f.uc.ListEventJournal(ctx, f.eventID, event.JournalFilter{}, first.NextCursor, 3)
	require.NoError(t, err)
	require.Len(t, second.Items, 1)
	require.Equal(t, uuid.Nil, second.NextCursor)
	seen := map[uuid.UUID]bool{}
	for _, item := range append(first.Items, second.Items...) {
		require.False(t, seen[item.ID], "no entry twice across pages")
		seen[item.ID] = true
	}
	require.False(t, first.Items[0].At.Before(second.Items[0].At))
}

// Numbered pages over the stable order (at, id): each carries the total and the people, so any page can be opened first.
func TestJournalNumberedPages(t *testing.T) {
	f := newStandFixture(t)
	ctx := f.asOwner()
	for _, hidden := range []bool{true, false, true, false, true} {
		_, err := f.uc.SetTeamHidden(ctx, f.eventID, f.redID, hidden, "")
		require.NoError(t, err)
	}
	// every entry at one moment: the id alone keeps the order
	_, err := f.db.Pool.Exec(context.Background(), "UPDATE event_journal SET at = now() WHERE event_id = $1", f.eventID)
	require.NoError(t, err)

	all := f.journal(t, event.JournalFilter{})
	require.Len(t, all, 5)
	for _, oldestFirst := range []bool{false, true} {
		var seen []uuid.UUID
		for number := 1; number <= 3; number++ {
			page, err := f.uc.ListEventJournal(context.Background(), f.eventID, event.JournalFilter{Page: number, OldestFirst: oldestFirst}, uuid.Nil, 2)
			require.NoError(t, err)
			require.Equal(t, int64(5), *page.Total)
			require.NotEmpty(t, page.Actors)
			require.Equal(t, uuid.Nil, page.NextCursor)
			for _, item := range page.Items {
				seen = append(seen, item.ID)
			}
		}
		require.Len(t, seen, 5)
		for i, item := range all {
			at := i
			if oldestFirst {
				at = len(all) - 1 - i
			}
			require.Equal(t, item.ID, seen[at])
		}
	}
	past, err := f.uc.ListEventJournal(context.Background(), f.eventID, event.JournalFilter{Page: 9}, uuid.Nil, 2)
	require.NoError(t, err)
	require.Empty(t, past.Items)
	require.Equal(t, int64(5), *past.Total)
}

// The log keeps ids; a page names the teams and the people it shows, one statement for the page.
func TestJournalPageNamesWhatItShows(t *testing.T) {
	f := newStandFixture(t)
	ctx := f.asOwner()
	_, err := f.uc.SetTeamHidden(ctx, f.eventID, f.blueID, true, "second account")
	require.NoError(t, err)
	// a person of the event in a fact: the captain of Red (an id in the facts of an invitation-like entry)
	var redCaptain uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), "SELECT captain_id FROM event_teams WHERE id = $1", f.redID).Scan(&redCaptain))
	_, err = f.db.Pool.Exec(context.Background(), "INSERT INTO event_participants (event_id, user_id, status, created_at, team_id, team_role) VALUES ($1, $2, 1, now(), $3, 0)", f.eventID, redCaptain, f.redID)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(context.Background(), "UPDATE users SET first_name = 'Olena', last_name = 'Koval' WHERE id = $1", redCaptain)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(context.Background(), "INSERT INTO event_journal (id, event_id, at, actor_id, action, object_type, object_id, before, after) VALUES (gen_random_uuid(), $1, now(), $2, 'participant.replaced', 'participant', $3::uuid, jsonb_build_object('team_id', $4::text), jsonb_build_object('user_id', $3::uuid::text))",
		f.eventID, f.ownerID, redCaptain, f.redID)
	require.NoError(t, err)

	page, err := f.uc.ListEventJournal(ctx, f.eventID, event.JournalFilter{}, uuid.Nil, 50)
	require.NoError(t, err)
	require.Equal(t, "Blue", page.Labels[f.blueID], "the team of the object")
	require.Equal(t, "Red", page.Labels[f.redID], "the team in a fact")
	require.NotContains(t, page.Labels, redCaptain, "people only for who may see them")

	page, err = f.uc.ListEventJournal(ctx, f.eventID, event.JournalFilter{WithPeople: true}, uuid.Nil, 50)
	require.NoError(t, err)
	require.Equal(t, "Olena Koval", page.Labels[redCaptain])
	stranger := uuid.Must(uuid.NewV7())
	require.NotContains(t, page.Labels, stranger)

	// a team that is gone has no label, the entry stays
	_, err = f.db.Pool.Exec(context.Background(), "DELETE FROM event_teams WHERE id = $1", f.smallID)
	require.NoError(t, err)
	page, err = f.uc.ListEventJournal(ctx, f.eventID, event.JournalFilter{}, uuid.Nil, 50)
	require.NoError(t, err)
	require.NotContains(t, page.Labels, f.smallID)
}

// Search, several values, the order both ways and the total, against the database.
func TestJournalSearchFiltersOrderAndTotal(t *testing.T) {
	f := newStandFixture(t)
	ctx := f.asOwner()
	_, err := f.db.Pool.Exec(context.Background(), "UPDATE users SET first_name = 'Olena', last_name = 'Koval' WHERE id = $1", f.ownerID)
	require.NoError(t, err)
	_, err = f.uc.SetTeamHidden(ctx, f.eventID, f.blueID, true, "second account 50%")
	require.NoError(t, err)
	_, err = f.uc.SetTeamHidden(ctx, f.eventID, f.redID, true, "")
	require.NoError(t, err)
	// a change the platform made, naming a person of the event only in a fact
	var redCaptain uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), "SELECT captain_id FROM event_teams WHERE id = $1", f.redID).Scan(&redCaptain))
	_, err = f.db.Pool.Exec(context.Background(), "INSERT INTO event_participants (event_id, user_id, status, created_at, team_id, team_role) VALUES ($1, $2, 1, now(), $3, 0)", f.eventID, redCaptain, f.redID)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(context.Background(), "UPDATE users SET first_name = 'Taras', last_name = 'Melnyk' WHERE id = $1", redCaptain)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(context.Background(), "INSERT INTO event_journal (id, event_id, at, action, object_type, after) VALUES (gen_random_uuid(), $1, now(), 'stage.created', 'stage', jsonb_build_object('user_id', $2::text))", f.eventID, redCaptain.String())
	require.NoError(t, err)

	read := func(filter event.JournalFilter) event.JournalPage {
		t.Helper()
		page, readErr := f.uc.ListEventJournal(context.Background(), f.eventID, filter, uuid.Nil, 100)
		require.NoError(t, readErr)
		require.NotNil(t, page.Total)
		require.Equal(t, int64(len(page.Items)), *page.Total, "the total follows the filters")
		return page
	}

	require.Len(t, read(event.JournalFilter{}).Items, 3)
	require.Len(t, read(event.JournalFilter{Search: "blue"}).Items, 1, "the current name of the object")
	require.Len(t, read(event.JournalFilter{Search: "koval"}).Items, 2, "the actor, whatever the case")
	require.Len(t, read(event.JournalFilter{Search: "50%"}).Items, 1, "a percent sign is text, not a wildcard")
	require.Empty(t, read(event.JournalFilter{Search: "%" + "second"}).Items)
	require.Empty(t, read(event.JournalFilter{Search: "melnyk"}).Items, "a person only the reader may see is not found by name")
	require.Len(t, read(event.JournalFilter{Search: "melnyk", WithPeople: true}).Items, 1)

	require.Len(t, read(event.JournalFilter{Actions: []string{"team", "stage.created"}}).Items, 3)
	require.Len(t, read(event.JournalFilter{Actions: []string{"stage"}}).Items, 1)
	require.Len(t, read(event.JournalFilter{ActorIDs: []uuid.UUID{f.ownerID, redCaptain}}).Items, 2)
	require.Empty(t, read(event.JournalFilter{ActorIDs: []uuid.UUID{redCaptain}}).Items)

	newest := read(event.JournalFilter{}).Items
	oldest := read(event.JournalFilter{OldestFirst: true}).Items
	for i := range newest {
		require.Equal(t, newest[i].ID, oldest[len(oldest)-1-i].ID)
	}
	first, err := f.uc.ListEventJournal(context.Background(), f.eventID, event.JournalFilter{OldestFirst: true}, uuid.Nil, 2)
	require.NoError(t, err)
	require.Equal(t, int64(3), *first.Total)
	rest, err := f.uc.ListEventJournal(context.Background(), f.eventID, event.JournalFilter{OldestFirst: true}, first.NextCursor, 2)
	require.NoError(t, err)
	require.Nil(t, rest.Total, "the total comes with the first page only")
	require.Len(t, rest.Items, 1)
	require.Equal(t, newest[0].ID, rest.Items[0].ID)

	// the people who acted come with the first page, whatever the filters; the platform is not one of them
	require.Equal(t, []event.JournalActorView{{ID: f.ownerID, Name: "Olena Koval"}}, read(event.JournalFilter{Search: "nothing like it"}).Actors)
	require.Nil(t, rest.Actors)
}
