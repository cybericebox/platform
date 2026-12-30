package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// A page of an event can block things (the tasks with everything in them, joining a team) until a person confirms it. It extends
// the required forms: the same capability names, the same blocking path (task access, requireTeamCapability). Nobody
// confirms for another person: an organizer can only waive the confirmation, and a waiver keeps who, when and why.

// PageGateView is the setting of a page that blocks and how many people have done what it asks.
type PageGateView struct {
	Blocks []string
	// Version counts the confirmations asked for; everybody confirms the current one.
	Version int32
	// AgreeText is the organiser's text of the button of agreement; empty: the default of the site.
	AgreeText string
	// AgreeAlign: left, center or right.
	AgreeAlign string
	// AgreedText: the organiser's text of the button once agreed; empty: the default of the site.
	AgreedText string
	UpdatedBy  *uuid.UUID
	UpdatedAt  time.Time
	// Total counts the people the page asks; Confirmed and Waived those of them at the current version (Waived: waived
	// and not confirmed).
	Total     int64
	Confirmed int64
	Waived    int64
}

func toPageGateView(g eventContentModel.PageGate, total, confirmed, waived int64) PageGateView {
	blocks := make([]string, 0, len(g.Blocks))
	for _, block := range g.Blocks {
		blocks = append(blocks, string(block))
	}
	return PageGateView{Blocks: blocks, Version: g.Version, AgreeText: g.AgreeText, AgreeAlign: g.AgreeAlign, AgreedText: g.AgreedText, UpdatedBy: g.UpdatedBy, UpdatedAt: g.UpdatedAt, Total: total, Confirmed: confirmed, Waived: waived}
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
			view := toPageGateView(gate, 0, 0, 0)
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
			return PageGateView{Blocks: []string{}, Version: 1, AgreeAlign: eventContentModel.AgreeLeft}, nil
		}
		return PageGateView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the page gate").Err()
	}
	total, confirmed, waived, err := u.pageGates.Counts(ctx, eventID, pageID)
	if err != nil {
		return PageGateView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count page confirmations").Err()
	}
	return toPageGateView(gate, total, confirmed, waived), nil
}

// SetEventPageGate sets what a page blocks until it is confirmed. It holds at once: it is not part of the page draft.
// reconfirm asks everybody to confirm again (a new text of the rules); without it the confirmed stay confirmed.
// An empty list switches the gate off. agreeText is the text of the button: nil keeps it, empty brings the default back;
// changing it asks nobody again. agreeAlign, the place of the button, and agreedText, its text once agreed, follow the same
// rule.
func (u *EventUseCase) SetEventPageGate(ctx context.Context, eventID, pageID uuid.UUID, blocks []string, reconfirm bool, agreeText, agreeAlign, agreedText *string, by uuid.UUID) (PageGateView, error) {
	page, err := u.eventPage(ctx, eventID, pageID)
	if err != nil {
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
	if agreeText != nil {
		text, textErr := eventContentModel.CleanAgreeText(*agreeText)
		if textErr != nil {
			return PageGateView{}, textErr
		}
		agreeText = &text
	}
	if agreedText != nil {
		text, textErr := eventContentModel.CleanAgreedText(*agreedText)
		if textErr != nil {
			return PageGateView{}, textErr
		}
		agreedText = &text
	}
	if agreeAlign != nil {
		align, alignErr := eventContentModel.CleanAgreeAlign(*agreeAlign)
		if alignErr != nil {
			return PageGateView{}, alignErr
		}
		agreeAlign = &align
	}
	var view PageGateView
	err = u.inUnit(ctx, func(ctx context.Context, tx *EventUseCase) error {
		before, beforeErr := tx.pageGates.Get(ctx, eventID, pageID)
		if beforeErr != nil && !repositoryTools.IsObjectNotFoundError(beforeErr) {
			return model.ErrPlatform.WithError(beforeErr).WithMessage("Failed to get the page gate").Err()
		}
		gate, saveErr := tx.pageGates.Save(ctx, eventID, pageID, clean, reconfirm, agreeText, agreeAlign, agreedText, &by, time.Now().UTC())
		if saveErr != nil {
			return model.ErrPlatform.WithError(saveErr).WithMessage("Failed to save the page gate").Err()
		}
		total, confirmed, waived, countErr := tx.pageGates.Counts(ctx, eventID, pageID)
		if countErr != nil {
			return model.ErrPlatform.WithError(countErr).WithMessage("Failed to count page confirmations").Err()
		}
		view = toPageGateView(gate, total, confirmed, waived)
		return tx.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionPageGateUpdated, ActorID: by,
			ObjectType: eventJournalModel.ObjectPage, ObjectID: pageID, ObjectLabel: page.Title,
			Before: gateFacts(before, beforeErr == nil), After: gateFacts(gate, true)})
	})
	if err != nil {
		return PageGateView{}, err
	}
	return view, nil
}

// gateFacts is the short form of a page gate for the journal: what it blocks and the version asked for.
func gateFacts(g eventContentModel.PageGate, exists bool) eventJournalModel.Facts {
	if !exists {
		return eventJournalModel.Facts{"blocks": []string{}, "version": 0, "agree_text": "", "agree_align": eventContentModel.AgreeLeft, "agreed_text": ""}
	}
	blocks := make([]string, 0, len(g.Blocks))
	for _, block := range g.Blocks {
		blocks = append(blocks, string(block))
	}
	return eventJournalModel.Facts{"blocks": blocks, "version": int(g.Version), "agree_text": g.AgreeText, "agree_align": g.AgreeAlign, "agreed_text": g.AgreedText}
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
	if p.Status == participantModel.StatusApproved && p.ConfirmedAt == nil {
		_, err = u.markConfirmed(ctx, eventID, userID)
		return err
	}
	return nil
}

// markConfirmed records the answer of an approved participant, not confirmed yet, unless something still waits for their
// agreement: they confirmed the last page, or came in once the event runs. It tells whether the answer was recorded.
func (u *EventUseCase) markConfirmed(ctx context.Context, eventID, userID uuid.UUID) (bool, error) {
	if u.pageGates != nil {
		pages, err := u.pageGates.Pending(ctx, eventID, userID)
		if err != nil {
			return false, model.ErrPlatform.WithError(err).WithMessage("Failed to check pages to confirm").Err()
		}
		if len(pages) > 0 {
			return false, nil
		}
	}
	if err := u.participants.MarkConfirmed(ctx, eventID, userID, time.Now().UTC()); err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to record the agreement").Err()
	}
	return true, nil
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
	page, err := u.eventPage(ctx, eventID, pageID)
	if err != nil {
		return err
	}
	return u.inUnit(ctx, func(ctx context.Context, tx *EventUseCase) error {
		if _, waiveErr := tx.pageGates.Waive(ctx, eventID, pageID, userID, by, gate.Version, reason, time.Now().UTC()); waiveErr != nil {
			return model.ErrPlatform.WithError(waiveErr).WithMessage("Failed to waive the page").Err()
		}
		// Who waived it is the actor of the entry; the person is named by id only.
		return tx.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionPageConfirmWaived, ActorID: by,
			ObjectType: eventJournalModel.ObjectPage, ObjectID: pageID, ObjectLabel: page.Title,
			After: eventJournalModel.Facts{"person": userID, "version": int(gate.Version)}, Reason: reason})
	})
}
