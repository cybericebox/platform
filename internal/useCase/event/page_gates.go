package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/model"
	eventContentModel "github.com/cybericebox/backend/internal/model/eventContent"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
)

// A page of an event can block things (tasks, answers, machines, joining a team) until a person confirms it. It extends
// the required forms: the same capability names, the same blocking path (task access, requireTeamCapability). Nobody
// confirms for another person: an organizer can only waive the confirmation, and a waiver keeps who, when and why.

// PageGateView is the setting of a page that blocks and how many people have done what it asks.
type PageGateView struct {
	Blocks []string
	// Version counts the confirmations asked for; everybody confirms the current one.
	Version   int32
	UpdatedBy *uuid.UUID
	UpdatedAt time.Time
	// Confirmed and Waived count the people at the current version (Waived: waived and not confirmed).
	Confirmed int64
	Waived    int64
}

func toPageGateView(g eventContentModel.PageGate, confirmed, waived int64) PageGateView {
	blocks := make([]string, 0, len(g.Blocks))
	for _, block := range g.Blocks {
		blocks = append(blocks, string(block))
	}
	return PageGateView{Blocks: blocks, Version: g.Version, UpdatedBy: g.UpdatedBy, UpdatedAt: g.UpdatedAt, Confirmed: confirmed, Waived: waived}
}

func (u *EventUseCase) eventPage(ctx context.Context, eventID, pageID uuid.UUID) (eventContentModel.Page, error) {
	pages, err := u.content.List(ctx, eventID)
	if err != nil {
		return eventContentModel.Page{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event pages").Err()
	}
	for _, page := range pages {
		if page.ID == pageID {
			return page, nil
		}
	}
	return eventContentModel.Page{}, eventContentModel.ErrPageNotFound.Err()
}

// ListManagedEventPages is the organizer's list of pages: each one with what it blocks until it is confirmed. The
// participant's navigation reads ListEventPages, which carries no gate.
func (u *EventUseCase) ListManagedEventPages(ctx context.Context, eventID uuid.UUID) ([]EventPageView, error) {
	pages, err := u.ListEventPages(ctx, eventID)
	if err != nil {
		return nil, err
	}
	gates, err := u.pageGates.List(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list page gates").Err()
	}
	for i := range pages {
		if gate, found := gates[pages[i].ID]; found && gate.Active() {
			view := toPageGateView(gate, 0, 0)
			pages[i].Gate = &view
		}
	}
	return pages, nil
}

// GetEventPageGate reads what a page blocks (none when the organizer never set it).
func (u *EventUseCase) GetEventPageGate(ctx context.Context, eventID, pageID uuid.UUID) (PageGateView, error) {
	if _, err := u.eventPage(ctx, eventID, pageID); err != nil {
		return PageGateView{}, err
	}
	gate, err := u.pageGates.Get(ctx, eventID, pageID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return PageGateView{Blocks: []string{}, Version: 1}, nil
		}
		return PageGateView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the page gate").Err()
	}
	confirmed, waived, err := u.pageGates.Counts(ctx, eventID, pageID)
	if err != nil {
		return PageGateView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count page confirmations").Err()
	}
	return toPageGateView(gate, confirmed, waived), nil
}

// SetEventPageGate sets what a page blocks until it is confirmed. It holds at once: it is not part of the page draft.
// reconfirm asks everybody to confirm again (a new text of the rules); without it the confirmed stay confirmed.
// An empty list switches the gate off.
func (u *EventUseCase) SetEventPageGate(ctx context.Context, eventID, pageID uuid.UUID, blocks []string, reconfirm bool, by uuid.UUID) (PageGateView, error) {
	if _, err := u.eventPage(ctx, eventID, pageID); err != nil {
		return PageGateView{}, err
	}
	typed := make([]eventContentModel.PageBlock, 0, len(blocks))
	for _, block := range blocks {
		typed = append(typed, eventContentModel.PageBlock(block))
	}
	clean, err := eventContentModel.CleanPageBlocks(typed)
	if err != nil {
		return PageGateView{}, err
	}
	gate, err := u.pageGates.Save(ctx, eventID, pageID, clean, reconfirm, &by, time.Now().UTC())
	if err != nil {
		return PageGateView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to save the page gate").Err()
	}
	confirmed, waived, err := u.pageGates.Counts(ctx, eventID, pageID)
	if err != nil {
		return PageGateView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count page confirmations").Err()
	}
	return toPageGateView(gate, confirmed, waived), nil
}

// ConfirmEventPage records that the caller confirmed the current version of a published page that blocks something.
// The person is always the caller; a repeat is harmless.
func (u *EventUseCase) ConfirmEventPage(ctx context.Context, eventID, userID uuid.UUID, slug string) error {
	p, err := u.participants.Get(ctx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return participantModel.ErrParticipantNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if p.Status == participantModel.StatusRejected {
		return participantModel.ErrParticipantAccessForbidden.Err()
	}
	page, err := u.getPublishedPage(ctx, eventID, slug)
	if err != nil {
		return err
	}
	gate, err := u.pageGates.Get(ctx, eventID, page.ID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventContentModel.ErrPageNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get the page gate").Err()
	}
	if !gate.Active() {
		return eventContentModel.ErrPageNotFound.Err()
	}
	if _, err = u.pageGates.Confirm(ctx, eventID, page.ID, userID, gate.Version, time.Now().UTC()); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to confirm the page").Err()
	}
	return nil
}

// WaiveEventPage lets an organizer release one person from a page they have not confirmed (they do not confirm for the
// person). The waiver keeps who, when and why, and holds for the current version.
func (u *EventUseCase) WaiveEventPage(ctx context.Context, eventID, pageID, userID, by uuid.UUID, reason string) error {
	reason, err := eventContentModel.CleanWaiveReason(reason)
	if err != nil {
		return err
	}
	if _, err = u.eventPage(ctx, eventID, pageID); err != nil {
		return err
	}
	if _, err = u.participants.Get(ctx, eventID, userID); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return participantModel.ErrParticipantNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	gate, err := u.pageGates.Get(ctx, eventID, pageID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventContentModel.ErrPageNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get the page gate").Err()
	}
	if _, err = u.pageGates.Waive(ctx, eventID, pageID, userID, by, gate.Version, reason, time.Now().UTC()); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to waive the page").Err()
	}
	return nil
}
