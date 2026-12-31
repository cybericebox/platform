package postgres_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventExerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// The fit of a module (migration 0291) comes from its published version: the catalog, the card and the organiser's
// picker show it and filter by it.
func TestExerciseFit(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := exerciseRepo.New(db.Queries)
	author := mustSeedUser(t, db, "fit@test.test")

	flag := exerciseModel.Task{Name: "flag", Check: exerciseModel.FlagCheck()}
	theory := exerciseModel.Task{Name: "read", Kind: exerciseModel.TaskKindTheory}
	text := exerciseModel.Task{Name: "text", Check: exerciseModel.TextCheck("a")}
	report := exerciseModel.Task{Name: "report", Check: exerciseModel.TextCheck("b")}
	state := exerciseModel.Task{Name: "state", Check: exerciseModel.Check{State: &exerciseModel.StateCheck{}}}

	cases := map[string]struct {
		tasks []exerciseModel.Task
		fit   string
	}{
		"flags and theory": {[]exerciseModel.Task{flag, theory, flag}, "competition"},
		"one is not":       {[]exerciseModel.Task{flag, text, report, theory}, ""},
		"theory alone":     {[]exerciseModel.Task{theory}, ""},
		"checked by lab":   {[]exerciseModel.Task{flag, text, state}, "not_for_events"},
	}
	ids := map[string]uuid.UUID{}
	for name, c := range cases {
		e, err := exerciseModel.NewExercise(name, "", nil, author, itNow)
		if err != nil {
			t.Fatal(err)
		}
		if e, err = repo.Create(ctx, e); err != nil {
			t.Fatal(err)
		}
		save := func(tasks []exerciseModel.Task) {
			version := exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{{Tasks: tasks}}}
			if _, err := repo.ForceUpsertDraft(ctx, e.ID, uuid.Must(uuid.NewV7()), version, itNow, uuid.NullUUID{}); err != nil {
				t.Fatal(err)
			}
		}
		save(c.tasks)
		if _, err := repo.Publish(ctx, e.ID, itNow); err != nil {
			t.Fatal(err)
		}
		// a later working copy does not change the fit
		save([]exerciseModel.Task{state})
		ids[name] = e.ID
	}
	draft, err := exerciseModel.NewExercise("draft only", "", nil, author, itNow)
	if err != nil {
		t.Fatal(err)
	}
	if draft, err = repo.Create(ctx, draft); err != nil {
		t.Fatal(err)
	}

	// A module never published is marked by its draft, once the draft has a task.
	drafts := map[uuid.UUID]string{}
	for name, c := range map[string]struct {
		task exerciseModel.Task
		fit  string
	}{"draft of flags": {flag, "competition"}, "draft checked by lab": {state, "not_for_events"}} {
		e, err := exerciseModel.NewExercise(name, "", nil, author, itNow)
		if err != nil {
			t.Fatal(err)
		}
		if e, err = repo.Create(ctx, e); err != nil {
			t.Fatal(err)
		}
		version := exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{{Tasks: []exerciseModel.Task{c.task}}}}
		if _, err = repo.ForceUpsertDraft(ctx, e.ID, uuid.Must(uuid.NewV7()), version, itNow, uuid.NullUUID{}); err != nil {
			t.Fatal(err)
		}
		drafts[e.ID] = c.fit
	}

	all := []uuid.UUID{draft.ID}
	for id := range drafts {
		all = append(all, id)
	}
	for _, id := range ids {
		all = append(all, id)
	}
	extras, err := repo.CardExtras(ctx, all, uuid.NullUUID{})
	if err != nil {
		t.Fatal(err)
	}
	for name, c := range cases {
		if got := extras[ids[name]]; got.Fit != c.fit {
			t.Errorf("%s: %q, want %q", name, got.Fit, c.fit)
		}
	}
	// The tooltip of "not for events" names the task; nothing else has one.
	if got := extras[ids["checked by lab"]].StateTask; got != "state" {
		t.Errorf("state task %q", got)
	}
	if got := extras[ids["flags and theory"]].StateTask; got != "" {
		t.Errorf("a module without a state check names %q", got)
	}
	if got := extras[draft.ID].Fit; got != "" {
		t.Errorf("a draft without a task has no fit, got %q", got)
	}
	for id, fit := range drafts {
		if got := extras[id]; got.Fit != fit || !got.OfDraft {
			t.Errorf("draft only: %q (of draft %v), want %q", got.Fit, got.OfDraft, fit)
		}
	}
	if extras[ids["flags and theory"]].OfDraft {
		t.Error("a published module is not marked by its draft")
	}

	event := mustSeedEventForParticipants(t, db, "fitpicker")
	for _, id := range ids {
		mustShareWithEvents(t, db, id, event.ID)
	}
	events := eventExerciseRepo.New(db.Queries)
	organiser := mustSeedUser(t, db, "fit-organiser@test.test")
	mustUseEveryModule(t, db, organiser)
	two := exerciseRepo.PageParams{SortBy: "name", SortDir: "asc", Archived: "exclude", Limit: 50, Visibility: exerciseRepo.Visibility{Fits: []string{"competition", "not_for_events"}}}
	if total, err := repo.CountPage(ctx, two); err != nil || total != 4 {
		t.Fatalf("two marks give their union: %d %v", total, err)
	}
	// The catalogue counts the never published drafts too; the picker lists published modules only.
	published := map[string]int{"competition": 1, "not_for_events": 1}
	for fit, want := range map[string]int{"competition": 2, "not_for_events": 2, "": 7} {
		page := exerciseRepo.PageParams{SortBy: "name", SortDir: "asc", Archived: "exclude", Limit: 50}
		if fit != "" {
			page.Visibility.Fits = []string{fit}
		}
		rows, err := repo.ListPage(ctx, page)
		if err != nil {
			t.Fatal(err)
		}
		count, err := repo.CountPage(ctx, page)
		if err != nil || len(rows) != want || count != int64(want) {
			t.Errorf("page %q: %d rows, count %d, want %d: %v", fit, len(rows), count, want, err)
		}
		if fit == "" {
			continue // the picker lists published ones only
		}
		choices, err := events.Catalog(ctx, event.ID, eventExerciseRepo.CatalogFilter{Fit: fit, ViewerID: organiser})
		if err == nil && fit == "not_for_events" && (len(choices) != 1 || choices[0].StateTask != "state") {
			t.Errorf("the picker names the task checked by the lab: %+v", choices)
		}
		if err != nil {
			t.Fatal(err)
		}
		for _, choice := range choices {
			if choice.Fit != fit {
				t.Errorf("picker %q lists %q", fit, choice.Fit)
			}
		}
		if len(choices) != published[fit] {
			t.Errorf("picker %q: %d, want %d", fit, len(choices), published[fit])
		}
	}
}
