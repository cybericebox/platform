package event_test

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

func liveScreensFixture(t *testing.T, tag string) (*event.EventUseCase, *testhelpers.TestDB, uuid.UUID, uuid.UUID) {
	t.Helper()
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	now := time.Now()
	user, err := userRepo.New(db.Queries).Create(ctx, userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), tag+"@screens.test", now))
	if err != nil {
		t.Fatal(err)
	}
	e, err := eventModel.NewEvent(tag, "Screens "+tag, now.Add(-24*time.Hour), time.Time{}, user.ID, now)
	if err != nil {
		t.Fatal(err)
	}
	created, err := eventRepo.New(db.Queries).Create(ctx, e)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = eventConfigRepo.New(db.Queries).Create(ctx, eventConfigModel.NewEventConfig(created.ID, now)); err != nil {
		t.Fatal(err)
	}
	uc := event.NewEventUseCase(event.Dependencies{Repo: db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(db.Pool))})
	return uc, db, created.ID, user.ID
}

func TestLiveScreensLifecycle(t *testing.T) {
	uc, _, eventID, userID := liveScreensFixture(t, "screens")
	ctx := context.Background()

	screens, err := uc.ListLiveScreens(ctx, eventID, true)
	if err != nil || len(screens) != 2 || screens[0].Name != "Екран 1" || screens[0].Version != 1 || screens[0].HasDraft || screens[0].Link != nil || screens[0].Standard || screens[0].Shown ||
		!screens[1].Standard || !screens[1].Shown || !screens[1].Published {
		t.Fatalf("a new event has the default first screen: %+v, %v", screens, err)
	}
	first, standard := screens[0].ID, screens[1].ID

	// Old single-screen calls (uuid.Nil) are the first screen.
	draft := eventContentModel.DefaultLiveLayout()
	draft.Theme = "light"
	if err = uc.SaveLiveLayoutDraft(ctx, eventID, uuid.Nil, draft); err != nil {
		t.Fatal(err)
	}
	if editor, err := uc.GetLiveScreenEditor(ctx, eventID, first); err != nil || editor.Draft == nil || editor.Draft.Theme != "light" || !editor.HasDraft {
		t.Fatalf("the single-screen draft went elsewhere: %+v, %v", editor, err)
	}

	// A second screen without a name gets the default second name; a copy carries layout and draft.
	second, err := uc.CreateLiveScreen(ctx, eventID, event.CreateLiveScreenInput{})
	if err != nil || second.Name != "Екран 2" || second.Position != 2 || second.Published || second.Format != eventContentModel.LiveScreenRating {
		t.Fatalf("second = %+v, %v", second, err)
	}
	copied, err := uc.CreateLiveScreen(ctx, eventID, event.CreateLiveScreenInput{Name: "  Lobby ", CopyFrom: &first})
	if err != nil || copied.Name != "Lobby" || !copied.HasDraft {
		t.Fatalf("copy = %+v, %v", copied, err)
	}
	template := eventContentModel.DefaultLiveLayout()
	template.Version, template.Aspect = 99, "4:3"
	fromTemplate, err := uc.CreateLiveScreen(ctx, eventID, event.CreateLiveScreenInput{Layout: &template})
	if err != nil || fromTemplate.Name != "Екран 4" || fromTemplate.Version != 1 || fromTemplate.HasDraft {
		t.Fatalf("template = %+v, %v", fromTemplate, err)
	}
	if _, err = uc.CreateLiveScreen(ctx, eventID, event.CreateLiveScreenInput{Layout: &template, CopyFrom: &first}); !errors.Is(err, eventContentModel.ErrLiveLayoutInvalid.Err()) {
		t.Fatalf("copy and template together = %v", err)
	}
	bad := eventContentModel.LiveLayout{}
	if _, err = uc.CreateLiveScreen(ctx, eventID, event.CreateLiveScreenInput{Layout: &bad}); !errors.Is(err, eventContentModel.ErrLiveLayoutInvalid.Err()) {
		t.Fatalf("an invalid template = %v", err)
	}

	// Draft and publish per screen: the versions are the screen's own.
	sideDraft := eventContentModel.DefaultLiveLayout()
	sideDraft.Aspect = "16:10"
	if err = uc.SaveLiveLayoutDraft(ctx, eventID, second.ID, sideDraft); err != nil {
		t.Fatal(err)
	}
	if layout, err := uc.PublishLiveLayout(ctx, eventID, second.ID); err != nil || layout.Version != 2 || layout.Aspect != "16:10" {
		t.Fatalf("publish second = %+v, %v", layout, err)
	}
	if editor, _ := uc.GetLiveScreenEditor(ctx, eventID, first); editor.Published.Version != 1 || editor.Draft == nil {
		t.Fatalf("publishing the second screen touched the first: %+v", editor)
	}
	if _, err = uc.PublishLiveLayout(ctx, eventID, second.ID); !errors.Is(err, eventContentModel.ErrLiveDraftNotFound.Err()) {
		t.Fatalf("publish without a draft = %v", err)
	}

	// Rename and reorder.
	if renamed, err := uc.RenameLiveScreen(ctx, eventID, second.ID, " Main hall "); err != nil || renamed.Name != "Main hall" {
		t.Fatalf("rename = %+v, %v", renamed, err)
	}
	if _, err = uc.RenameLiveScreen(ctx, eventID, second.ID, "  "); !errors.Is(err, eventContentModel.ErrLiveScreenNameInvalid.Err()) {
		t.Fatalf("an empty name = %v", err)
	}
	order := []uuid.UUID{second.ID, first, copied.ID, fromTemplate.ID, standard}
	reordered, err := uc.ReorderLiveScreens(ctx, eventID, order)
	if err != nil || reordered[0].ID != second.ID || reordered[1].ID != first {
		t.Fatalf("reorder = %+v, %v", reordered, err)
	}
	for _, wrong := range [][]uuid.UUID{order[:4], {second.ID, second.ID, copied.ID, fromTemplate.ID, standard}, {second.ID, first, copied.ID, uuid.Must(uuid.NewV7()), standard}} {
		if _, err = uc.ReorderLiveScreens(ctx, eventID, wrong); !errors.Is(err, eventContentModel.ErrLiveScreenOrderInvalid.Err()) {
			t.Fatalf("reorder %v = %v", wrong, err)
		}
	}
	// The single-screen routes follow the order: now the renamed screen.
	if editor, _ := uc.GetLiveScreenEditor(ctx, eventID, uuid.Nil); editor.ID != second.ID {
		t.Fatalf("the first screen after reordering = %+v", editor)
	}

	// One link per screen; the list shows them.
	linkA, err := uc.IssueLiveScreenLink(ctx, eventID, first, userID, eventContentModel.LiveScreenExpiryNone)
	if err != nil {
		t.Fatal(err)
	}
	linkB, err := uc.IssueLiveScreenLink(ctx, eventID, second.ID, userID, eventContentModel.LiveScreenExpiryNone)
	if err != nil {
		t.Fatal(err)
	}
	if list, _ := uc.ListLiveScreens(ctx, eventID, true); list[0].Link == nil || list[0].Link.ID != linkB.ID || list[1].Link == nil || list[1].Link.ID != linkA.ID || list[2].Link != nil {
		t.Fatalf("links in the list = %+v", list)
	}
	if list, _ := uc.ListLiveScreens(ctx, eventID, false); list[0].Link != nil {
		t.Fatal("links must be hidden without manage access")
	}

	// A link opens its own screen, and polls its own version.
	view, err := uc.GetLiveScreen(ctx, eventID, linkA.Token)
	if err != nil || view.ScreenID != first || view.ScreenName != "Екран 1" || view.Layout.Version != 1 {
		t.Fatalf("link A opens = %+v, %v", view.ScreenID, err)
	}
	view, err = uc.GetLiveScreen(ctx, eventID, linkB.Token)
	if err != nil || view.ScreenID != second.ID || view.Layout.Aspect != "16:10" {
		t.Fatalf("link B opens = %+v, %v", view.ScreenID, err)
	}
	if version, err := uc.GetLiveScreenVersion(ctx, eventID, linkB.Token); err != nil || version.ScreenID != second.ID || version.Version != 2 {
		t.Fatalf("link B version = %+v, %v", version, err)
	}
	if _, err = uc.GetLiveScreenVersion(ctx, uuid.Must(uuid.NewV7()), linkB.Token); !errors.Is(err, eventContentModel.ErrLiveScreenTokenInvalid.Err()) {
		t.Fatalf("a link on another event = %v", err)
	}

	// Deleting a screen ends its link at once.
	if !uc.IsActiveLiveScreenToken(ctx, linkB.Token, time.Now()) {
		t.Fatal("link B must be known")
	}
	if err = uc.DeleteLiveScreen(ctx, eventID, second.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = uc.GetLiveScreen(ctx, eventID, linkB.Token); !errors.Is(err, eventContentModel.ErrLiveScreenTokenInvalid.Err()) {
		t.Fatalf("the deleted screen's link = %v", err)
	}
	if uc.IsActiveLiveScreenToken(ctx, linkB.Token, time.Now()) {
		t.Fatal("the deleted screen's link must lose its budget")
	}
	if _, err = uc.GetLiveScreen(ctx, eventID, linkA.Token); err != nil {
		t.Fatalf("link A must keep working: %v", err)
	}
	if _, err = uc.GetLiveScreenEditor(ctx, eventID, second.ID); !errors.Is(err, eventContentModel.ErrLiveScreenNotFound.Err()) {
		t.Fatalf("the deleted screen = %v", err)
	}
	if err = uc.SaveLiveLayoutDraft(ctx, eventID, second.ID, draft); !errors.Is(err, eventContentModel.ErrLiveScreenNotFound.Err()) {
		t.Fatalf("a draft of the deleted screen = %v", err)
	}

	// The standard screen stays, and so does the one participants see.
	for _, id := range []uuid.UUID{copied.ID, fromTemplate.ID} {
		if err = uc.DeleteLiveScreen(ctx, eventID, id); err != nil {
			t.Fatal(err)
		}
	}
	if err = uc.DeleteLiveScreen(ctx, eventID, standard); !errors.Is(err, eventContentModel.ErrLiveScreenStandard.Err()) {
		t.Fatalf("deleting the standard screen = %v", err)
	}
	// A draft is not shown to participants; a published screen takes the mark, and only it has it.
	draftOnly, err := uc.CreateLiveScreen(ctx, eventID, event.CreateLiveScreenInput{Name: "Draft", Format: "koth"})
	if err != nil || draftOnly.Format != eventContentModel.LiveScreenKoTH {
		t.Fatalf("a koth screen = %+v, %v", draftOnly, err)
	}
	if _, err = uc.CreateLiveScreen(ctx, eventID, event.CreateLiveScreenInput{Format: "chess"}); !errors.Is(err, eventContentModel.ErrLiveScreenFormatInvalid.Err()) {
		t.Fatalf("an unknown kind = %v", err)
	}
	if _, err = uc.ShowLiveScreenToParticipants(ctx, eventID, draftOnly.ID); !errors.Is(err, eventContentModel.ErrLiveScreenUnpublished.Err()) {
		t.Fatalf("showing a draft = %v", err)
	}
	marked, err := uc.ShowLiveScreenToParticipants(ctx, eventID, first)
	if err != nil {
		t.Fatal(err)
	}
	for _, screen := range marked {
		if screen.Shown != (screen.ID == first) {
			t.Fatalf("exactly the chosen screen is marked: %+v", marked)
		}
	}
	if err = uc.DeleteLiveScreen(ctx, eventID, first); !errors.Is(err, eventContentModel.ErrLiveScreenShown.Err()) {
		t.Fatalf("deleting the marked screen = %v", err)
	}
	if _, err = uc.GetLiveScreen(ctx, eventID, linkA.Token); err != nil {
		t.Fatalf("the marked screen keeps its link: %v", err)
	}
}

// At most 10 screens, also when they are added at the same time.
func TestLiveScreensLimitHoldsUnderConcurrency(t *testing.T) {
	uc, _, eventID, _ := liveScreensFixture(t, "screenslimit")
	ctx := context.Background()
	var wg sync.WaitGroup
	errs := make(chan error, 14)
	for i := 0; i < 14; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_, err := uc.CreateLiveScreen(ctx, eventID, event.CreateLiveScreenInput{Name: fmt.Sprintf("Екран %d", i+2)})
			errs <- err
		}(i)
	}
	wg.Wait()
	close(errs)
	created, limited := 0, 0
	for err := range errs {
		switch {
		case err == nil:
			created++
		case errors.Is(err, eventContentModel.ErrLiveScreenLimit.Err()):
			limited++
		default:
			t.Fatalf("create: %v", err)
		}
	}
	screens, err := uc.ListLiveScreens(ctx, eventID, false)
	if err != nil || created != 9 || limited != 5 || len(screens) != eventContentModel.LiveDisplaysMax+1 {
		t.Fatalf("created=%d limited=%d screens=%d err=%v", created, limited, len(screens), err)
	}
	if _, err = uc.DuplicateLiveScreen(ctx, eventID, screens[0].ID, ""); !errors.Is(err, eventContentModel.ErrLiveScreenLimit.Err()) {
		t.Fatalf("duplicate past the limit = %v", err)
	}
	// Deleting concurrently never leaves the event without its standard screen.
	errs = make(chan error, len(screens))
	for _, screen := range screens {
		wg.Add(1)
		go func(id uuid.UUID) {
			defer wg.Done()
			errs <- uc.DeleteLiveScreen(ctx, eventID, id)
		}(screen.ID)
	}
	wg.Wait()
	close(errs)
	refused := 0
	for err := range errs {
		if errors.Is(err, eventContentModel.ErrLiveScreenStandard.Err()) {
			refused++
		} else if err != nil {
			t.Fatalf("delete: %v", err)
		}
	}
	if left, err := uc.ListLiveScreens(ctx, eventID, false); err != nil || len(left) != 1 || refused != 1 || !left[0].Standard {
		t.Fatalf("left=%d refused=%d err=%v", len(left), refused, err)
	}
}

// A screen a page shows (published or in its draft) is not deleted silently.
func TestDeletingAScreenAPageShowsIsRefused(t *testing.T) {
	uc, db, eventID, _ := liveScreensFixture(t, "inuse")
	ctx := context.Background()
	first, err := uc.CreateLiveScreen(ctx, eventID, event.CreateLiveScreenInput{Name: "Hall"})
	if err != nil {
		t.Fatal(err)
	}
	shown, err := uc.CreateLiveScreen(ctx, eventID, event.CreateLiveScreenInput{Name: "Results"})
	if err != nil {
		t.Fatal(err)
	}
	document := fmt.Sprintf(`{"blocks":[{"id":"res","type":"results","screenId":%q}]}`, shown.ID.String())
	if _, err = db.Pool.Exec(ctx, `INSERT INTO event_pages (id, event_id, slug, title, document, visibility, navigation, navigation_order, created_at, updated_at, published_at)
		VALUES ($1, $2, 'results', 'Final results', $3::jsonb, 0, 0, 0, now(), now(), now())`, uuid.Must(uuid.NewV7()), eventID, document); err != nil {
		t.Fatal(err)
	}
	err = uc.DeleteLiveScreen(ctx, eventID, shown.ID)
	if !errors.Is(err, eventContentModel.ErrLiveScreenInUse.Err()) {
		t.Fatalf("a screen on a page = %v", err)
	}
	if err == nil || !strings.Contains(err.Error(), "Final results") {
		t.Fatalf("the refusal must name the page: %v", err)
	}
	if err = uc.DeleteLiveScreen(ctx, eventID, first.ID); err != nil {
		t.Fatalf("a screen no page shows can go: %v", err)
	}
}

// Saving a page with a results block and deleting the screen it shows run under one lock of the event:
// whichever goes first, no page is left with a block of a screen that is gone.
func TestPageWithAResultsBlockAndScreenDeletionNeverLeaveADanglingBlock(t *testing.T) {
	uc, _, eventID, _ := liveScreensFixture(t, "race")
	ctx := context.Background()
	if _, err := uc.CreateLiveScreen(ctx, eventID, event.CreateLiveScreenInput{Name: "Hall"}); err != nil {
		t.Fatal(err)
	}
	for round := range 8 {
		screen, err := uc.CreateLiveScreen(ctx, eventID, event.CreateLiveScreenInput{Name: fmt.Sprintf("Results %d", round)})
		if err != nil {
			t.Fatal(err)
		}
		document := eventContentModel.Document{Blocks: []eventContentModel.Block{{ID: "res", Type: eventContentModel.BlockResults, ScreenID: screen.ID.String()}}}
		slug := fmt.Sprintf("results-%d", round)
		var wg sync.WaitGroup
		var saveErr, deleteErr error
		start := make(chan struct{})
		wg.Add(2)
		go func() {
			defer wg.Done()
			<-start
			_, saveErr = uc.CreateEventPage(ctx, eventID, event.EventPageInput{Slug: slug, Title: slug, Document: document, Visibility: eventContentModel.PageVisibilityPublic, Navigation: eventContentModel.PageNavigationNone})
		}()
		go func() {
			defer wg.Done()
			<-start
			deleteErr = uc.DeleteLiveScreen(ctx, eventID, screen.ID)
		}()
		close(start)
		wg.Wait()
		if saveErr == nil && deleteErr == nil {
			t.Fatalf("round %d: the page was saved and its screen deleted", round)
		}
		screens, err := uc.ListLiveScreens(ctx, eventID, false)
		if err != nil {
			t.Fatal(err)
		}
		stands := false
		for _, item := range screens {
			stands = stands || item.ID == screen.ID
		}
		if saveErr == nil && !stands {
			t.Fatalf("round %d: a saved page shows a screen that is gone", round)
		}
	}
}

// A block with a "show when" rule is not served before the rule holds: neither its screen nor the results it reads.
func TestResultsBlockWithAShowWhenRuleIsClosedUntilItHolds(t *testing.T) {
	uc, db, eventID, _ := liveScreensFixture(t, "when")
	ctx := context.Background()
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := db.Pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`UPDATE event_configs SET scoreboard_visibility = $2 WHERE event_id = $1`, eventID, int16(eventConfigModel.VisibilityPublic))
	exec(`UPDATE events SET lifecycle_configured = true, publish_at = $2, available_from = $3, start_at = $3, finish_at = $4, withdraw_at = $5 WHERE id = $1`, eventID, time.Now().Add(-48*time.Hour), time.Now().Add(-24*time.Hour), time.Now().Add(time.Hour), time.Now().Add(2*time.Hour))
	screen, err := uc.CreateLiveScreen(ctx, eventID, event.CreateLiveScreenInput{Name: "Results"})
	if err != nil {
		t.Fatal(err)
	}
	document := fmt.Sprintf(`{"blocks":[{"id":"res","type":"results","screenId":%q,"visibility":[{"variable":"event.isFinished","operator":"equals","value":true}]}]}`, screen.ID.String())
	exec(`INSERT INTO event_pages (id, event_id, slug, title, document, visibility, navigation, navigation_order, created_at, updated_at, published_at)
		VALUES ($1, $2, 'results', 'Results', $3::jsonb, 0, 0, 0, now(), now(), now())`, uuid.Must(uuid.NewV7()), eventID, document)
	ref := event.ResultsBlockRef{Slug: "results", BlockID: "res"}
	guest := event.ResultsAccess{Block: &ref}

	if _, err = uc.ResultsBlockScreen(ctx, eventID, ref, guest); !errors.Is(err, eventContentModel.ErrPageNotFound.Err()) {
		t.Fatalf("the screen before the finish = %v", err)
	}
	if _, err = uc.GetResultsSnapshot(ctx, eventID, guest, false); !errors.Is(err, eventContentModel.ErrPageNotFound.Err()) {
		t.Fatalf("the results before the finish = %v", err)
	}
	exec(`UPDATE events SET finish_at = $2, withdraw_at = $3 WHERE id = $1`, eventID, time.Now().Add(-time.Minute), time.Now().Add(time.Hour))
	if _, err = uc.ResultsBlockScreen(ctx, eventID, ref, guest); err != nil {
		t.Fatalf("the screen after the finish = %v", err)
	}
	if _, err = uc.GetResultsSnapshot(ctx, eventID, guest, false); err != nil {
		t.Fatalf("the results after the finish = %v", err)
	}
}
