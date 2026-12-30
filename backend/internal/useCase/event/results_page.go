package event

import (
	"cmp"
	"context"
	"slices"
	"time"

	"github.com/gofrs/uuid"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

// The results page of an event: it draws the screen marked «participants see it» (the standard one until the
// organizers move the mark). A published page with a results
// block replaces it: while there is one, the built-in way reads nothing, whoever may open that page.

// resultsPage is a published page that holds a results block.
type resultsPage struct {
	slug       string
	visibility eventContentModel.PageVisibility
	order      int32
}

// resultsPages are the published pages of the event with a results block, in the order of the menu. Shared by all the
// readers for a moment, like the other event-wide parts of a results read.
func (u *EventUseCase) resultsPages(ctx context.Context, eventID uuid.UUID) ([]resultsPage, error) {
	return cachedBoard(ctx, u.resultsCache, "results-pages:"+eventID.String(), func(ctx context.Context) ([]resultsPage, error) {
		pages, err := u.content.List(ctx, eventID)
		if err != nil {
			return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list event pages").Err()
		}
		out := []resultsPage{}
		for _, page := range pages {
			holds := slices.ContainsFunc(page.Document.Blocks, func(b eventContentModel.Block) bool { return b.Type == eventContentModel.BlockResults })
			if page.Published() && holds {
				out = append(out, resultsPage{slug: page.Slug, visibility: page.Visibility, order: page.NavigationOrder})
			}
		}
		slices.SortStableFunc(out, func(a, b resultsPage) int { return cmp.Compare(a.order, b.order) })
		return out, nil
	})
}

// ResultsPageChoice tells the menu where the results of this viewer are: the organizers' own page when there is one
// (Slug only when the viewer may open it), else the built-in page.
type ResultsPageChoice struct {
	Slug string
	// Own: an own page exists, so the built-in one is off.
	Own bool
}

func (u *EventUseCase) resultsPageChoice(ctx context.Context, eventID uuid.UUID, approved bool) (ResultsPageChoice, error) {
	pages, err := u.resultsPages(ctx, eventID)
	if err != nil {
		return ResultsPageChoice{}, err
	}
	choice := ResultsPageChoice{Own: len(pages) > 0}
	for _, page := range pages {
		if canReadContentPage(eventContentModel.Page{Visibility: page.visibility}, ContentAccess{}, approved) {
			choice.Slug = page.slug
			break
		}
	}
	return choice, nil
}

// shownDisplay is the screen of the results page: the one marked for participants. With an own results page it is
// "not found", as any page the event does not have.
func (u *EventUseCase) shownDisplay(ctx context.Context, eventID uuid.UUID) (eventContentModel.LiveDisplay, error) {
	pages, err := u.resultsPages(ctx, eventID)
	if err != nil {
		return eventContentModel.LiveDisplay{}, err
	}
	if len(pages) > 0 {
		return eventContentModel.LiveDisplay{}, eventContentModel.ErrPageNotFound.Err()
	}
	display, err := u.liveScreens.ShownDisplay(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventContentModel.LiveDisplay{}, eventContentModel.ErrPageNotFound.Err()
		}
		return eventContentModel.LiveDisplay{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the screen of the results page").Err()
	}
	return display, nil
}

// ResultsPageScreen is what the results page draws: the event identity and the published layout of the marked screen.
func (u *EventUseCase) ResultsPageScreen(ctx context.Context, eventID uuid.UUID, access ResultsAccess) (LiveScreenView, error) {
	shared, err := u.sharedResults(ctx, eventID)
	if err != nil {
		return LiveScreenView{}, err
	}
	policy := shared.policy(u.loadResultsViewer(ctx, eventID, access))
	if err = policy.readErr(time.Now(), false); err != nil {
		return LiveScreenView{}, err
	}
	display, err := u.shownDisplay(ctx, eventID)
	if err != nil {
		return LiveScreenView{}, err
	}
	return u.screenView(ctx, eventID, display, policy.manager)
}
