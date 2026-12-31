package exercise

import (
	"context"
	"strings"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	inboxUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/inbox"
)

// A module has one list of whom it is opened to. People and groups are added by its author at once; "all events" comes
// only from an accepted proposal of one published version, which its recipients keep until another one is accepted.

const (
	proposalPending   int16 = 0
	proposalApproved  int16 = 1
	proposalRejected  int16 = 2
	proposalReturned  int16 = 3
	proposalWithdrawn int16 = 4
)

var proposalStatuses = map[int16]string{
	proposalPending: "pending", proposalApproved: "approved", proposalRejected: "rejected",
	proposalReturned: "returned", proposalWithdrawn: "withdrawn",
}

const maxProposalNote = 2000

// ProposeExercise offers the published version of a module of the catalog to all events. Only the author of the module
// offers it; a module of an event is first copied to the catalog of its author.
func (u *ExerciseUseCase) ProposeExercise(ctx context.Context, actor Actor, id uuid.UUID, note string) (ProposalView, error) {
	e, err := u.loadEditable(ctx, id)
	if err != nil {
		return ProposalView{}, err
	}
	author, err := u.isAuthor(ctx, actor, e)
	if err != nil {
		return ProposalView{}, err
	}
	if !author {
		return ProposalView{}, exerciseModel.ErrExerciseForbidden.Err()
	}
	if !e.PublishedVersionID.Valid {
		return ProposalView{}, exerciseModel.ErrExerciseProposalInvalid.Err()
	}
	open, err := u.exercises.AllEvents(ctx, e.ID)
	if err != nil {
		return ProposalView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read who the module is open to").Err()
	}
	if open != nil && !open.Behind {
		return ProposalView{}, exerciseModel.ErrExerciseProposalInvalid.Err()
	}
	created, err := u.exercises.CreateProposal(ctx, exerciseRepo.Proposal{
		ID: uuid.Must(uuid.NewV7()), ExerciseID: e.ID, VersionID: e.PublishedVersionID, Note: truncateRunes(note, maxProposalNote),
		ProposedBy: uuid.NullUUID{UUID: actor.UserID, Valid: actor.UserID != uuid.Nil}, ProposedAt: time.Now(),
	})
	if err != nil {
		if _, ok := repositoryTools.UniqueViolationError(err, exerciseModel.ErrExerciseProposalInvalid); ok {
			return ProposalView{}, exerciseModel.ErrExerciseProposalInvalid.Err()
		}
		return ProposalView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to create exercise proposal").Err()
	}
	created.ExerciseName = e.Name
	u.notifyProposal(ctx, created, func(p inboxUseCase.Proposal) error {
		return u.proposals.ProposalSubmitted(ctx, p)
	})
	return u.proposalByID(ctx, created.ID)
}

// ListProposals lists the proposals for who decides on them; status "" = all.
func (u *ExerciseUseCase) ListProposals(ctx context.Context, actor Actor, status string) ([]ProposalView, error) {
	filter := exerciseRepo.ProposalFilter{}
	for value, name := range proposalStatuses {
		if name == status {
			filter.Status = &value
		}
	}
	offers, err := u.listProposals(ctx, filter)
	if err != nil {
		return nil, err
	}
	return offers, u.markAcceptable(ctx, actor, offers)
}

func (u *ExerciseUseCase) listProposals(ctx context.Context, filter exerciseRepo.ProposalFilter) ([]ProposalView, error) {
	rows, err := u.exercises.ListProposals(ctx, filter)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list exercise proposals").Err()
	}
	out := make([]ProposalView, 0, len(rows))
	for _, row := range rows {
		out = append(out, toProposalView(row))
	}
	return out, nil
}

func (u *ExerciseUseCase) proposalByID(ctx context.Context, id uuid.UUID) (ProposalView, error) {
	items, err := u.listProposals(ctx, exerciseRepo.ProposalFilter{ID: uuid.NullUUID{UUID: id, Valid: true}})
	if err != nil {
		return ProposalView{}, err
	}
	if len(items) == 0 {
		return ProposalView{}, exerciseModel.ErrExerciseProposalNotFound.Err()
	}
	return items[0], nil
}

// ApproveProposal accepts the offered version: "all events" gets it, instead of the one it had.
func (u *ExerciseUseCase) ApproveProposal(ctx context.Context, actor Actor, proposalID uuid.UUID, note string) (ProposalView, error) {
	proposal, err := u.pendingProposal(ctx, proposalID)
	if err != nil {
		return ProposalView{}, err
	}
	e, err := u.loadModule(ctx, proposal.ExerciseID)
	if err != nil {
		return ProposalView{}, err
	}
	if e.ArchivedAt != nil || e.IsEventScoped() || !proposal.VersionID.Valid {
		return ProposalView{}, exerciseModel.ErrExerciseProposalInvalid.Err()
	}
	may, err := u.mayAccept(ctx, actor, e.ID, proposal.ProposedBy.UUID)
	if err != nil {
		return ProposalView{}, err
	}
	if !may {
		return ProposalView{}, exerciseModel.ErrExerciseProposalOwn.Err()
	}
	closeProposal(&proposal, proposalApproved, actor, note)
	txCtx, session, _, unit, err := u.beginCatalog(ctx)
	if err != nil {
		return ProposalView{}, err
	}
	defer func() { _ = unit.Restore() }()
	affected, err := session.exercises.DecideProposal(txCtx, proposal)
	if err != nil {
		return ProposalView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to approve exercise proposal").Err()
	}
	if affected == 0 {
		return ProposalView{}, exerciseModel.ErrExerciseProposalDecided.Err()
	}
	if err = session.exercises.OpenToAll(txCtx, e.ID, proposal.VersionID.UUID, proposal.DecidedBy); err != nil {
		return ProposalView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to open the module to all events").Err()
	}
	if err = unit.Save(); err != nil {
		return ProposalView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to approve exercise proposal").Err()
	}
	proposal.ExerciseName = e.Name
	u.notifyProposal(ctx, proposal, func(p inboxUseCase.Proposal) error {
		return u.proposals.ProposalDecided(ctx, p, true, actor.UserID)
	})
	return u.proposalByID(ctx, proposal.ID)
}

// ReturnProposal sends the offer back with remarks: the author corrects and offers again.
func (u *ExerciseUseCase) ReturnProposal(ctx context.Context, actor Actor, proposalID uuid.UUID, note string) (ProposalView, error) {
	return u.refuseProposal(ctx, actor, proposalID, proposalReturned, note)
}

// RejectProposal refuses the offer, with the reason.
func (u *ExerciseUseCase) RejectProposal(ctx context.Context, actor Actor, proposalID uuid.UUID, note string) (ProposalView, error) {
	return u.refuseProposal(ctx, actor, proposalID, proposalRejected, note)
}

func (u *ExerciseUseCase) refuseProposal(ctx context.Context, actor Actor, proposalID uuid.UUID, status int16, note string) (ProposalView, error) {
	if strings.TrimSpace(note) == "" {
		return ProposalView{}, exerciseModel.ErrExerciseProposalNoteRequired.Err()
	}
	proposal, err := u.pendingProposal(ctx, proposalID)
	if err != nil {
		return ProposalView{}, err
	}
	closeProposal(&proposal, status, actor, note)
	if err = u.decide(ctx, proposal); err != nil {
		return ProposalView{}, err
	}
	if e, readErr := u.exercises.GetByID(ctx, proposal.ExerciseID); readErr == nil {
		proposal.ExerciseName = e.Name
	}
	u.notifyProposal(ctx, proposal, func(p inboxUseCase.Proposal) error {
		if status == proposalReturned {
			return u.proposals.ProposalReturned(ctx, p, actor.UserID)
		}
		return u.proposals.ProposalDecided(ctx, p, false, actor.UserID)
	})
	return u.proposalByID(ctx, proposal.ID)
}

// WithdrawProposal takes an own offer back before it is decided.
func (u *ExerciseUseCase) WithdrawProposal(ctx context.Context, actor Actor, proposalID uuid.UUID) (ProposalView, error) {
	proposal, err := u.pendingProposal(ctx, proposalID)
	if err != nil {
		return ProposalView{}, err
	}
	e, err := u.loadModule(ctx, proposal.ExerciseID)
	if err != nil {
		return ProposalView{}, err
	}
	author, err := u.isAuthor(ctx, actor, e)
	if err != nil {
		return ProposalView{}, err
	}
	if !author {
		return ProposalView{}, exerciseModel.ErrExerciseForbidden.Err()
	}
	closeProposal(&proposal, proposalWithdrawn, actor, "")
	if err = u.decide(ctx, proposal); err != nil {
		return ProposalView{}, err
	}
	u.notifyProposal(ctx, proposal, func(p inboxUseCase.Proposal) error {
		return u.proposals.ProposalWithdrawn(ctx, p.ID)
	})
	return u.proposalByID(ctx, proposal.ID)
}

// SharingView is the "all events" line of the module's list of recipients and the history of the offers.
type SharingView struct {
	AllEvents *exerciseRepo.OpenToAllEvents
	Open      *ProposalView
	History   []ProposalView
	// What the caller may do now.
	CanPropose, CanWithdraw, CanTakeBack bool
}

// GetSharing is shown to the author of the module and to who decides on proposals.
func (u *ExerciseUseCase) GetSharing(ctx context.Context, actor Actor, id uuid.UUID) (SharingView, error) {
	e, author, decides, err := u.sharingAccess(ctx, actor, id)
	if err != nil {
		return SharingView{}, err
	}
	out := SharingView{}
	if out.AllEvents, err = u.exercises.AllEvents(ctx, id); err != nil {
		return SharingView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read who the module is open to").Err()
	}
	if out.History, err = u.listProposals(ctx, exerciseRepo.ProposalFilter{ExerciseID: uuid.NullUUID{UUID: id, Valid: true}}); err != nil {
		return SharingView{}, err
	}
	if err = u.markAcceptable(ctx, actor, out.History); err != nil {
		return SharingView{}, err
	}
	for i := range out.History {
		if out.History[i].Status == proposalStatuses[proposalPending] {
			out.Open = &out.History[i]
		}
	}
	out.CanPropose = author && !e.IsEventScoped() && e.ArchivedAt == nil && e.PublishedVersionID.Valid && out.Open == nil &&
		(out.AllEvents == nil || out.AllEvents.Behind)
	out.CanWithdraw = author && out.Open != nil
	out.CanTakeBack = out.AllEvents != nil && (author || decides)
	return out, nil
}

// TakeBackFromAllEvents removes the "all events" line: by the author, or by who decides on proposals, who says why and
// the author is told. Events that use the module keep their version.
func (u *ExerciseUseCase) TakeBackFromAllEvents(ctx context.Context, actor Actor, id uuid.UUID, reason string) error {
	e, author, _, err := u.sharingAccess(ctx, actor, id)
	if err != nil {
		return err
	}
	reason = truncateRunes(strings.TrimSpace(reason), maxProposalNote)
	if !author && reason == "" {
		return exerciseModel.ErrExerciseProposalNoteRequired.Err()
	}
	closed, err := u.exercises.CloseToAll(ctx, id)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to take the module back").Err()
	}
	if !author && closed > 0 {
		u.notifySharingClosed(ctx, e, reason)
	}
	return nil
}

// notifySharingClosed never fails the closing: a notice that could not be sent is only logged.
func (u *ExerciseUseCase) notifySharingClosed(ctx context.Context, e exerciseModel.Exercise, reason string) {
	if u.proposals == nil {
		return
	}
	authors, err := u.exercises.AuthorsOf(ctx, []uuid.UUID{e.ID})
	if owner, ok := authors[e.ID]; err == nil && ok {
		err = u.proposals.SharingClosed(ctx, inboxUseCase.Proposal{ExerciseID: e.ID, ExerciseName: e.Name, DecisionNote: reason}, owner)
	}
	if err != nil {
		log.Error().Err(err).Str("exercise_id", e.ID.String()).Msg("Failed to tell the author that the module was closed")
	}
}

// sharingAccess lets through the author of the module and who decides on proposals.
func (u *ExerciseUseCase) sharingAccess(ctx context.Context, actor Actor, id uuid.UUID) (e exerciseModel.Exercise, author, decides bool, err error) {
	if e, err = u.loadModule(ctx, id); err != nil {
		return e, false, false, err
	}
	if author, err = u.isAuthor(ctx, actor, e); err != nil {
		return e, false, false, err
	}
	if decides, err = u.can(ctx, actor, rights.ModuleProposalsDecide, rights.All()); err != nil {
		return e, false, false, err
	}
	if !author && !decides {
		return e, false, false, exerciseModel.ErrExerciseForbidden.Err()
	}
	return e, author, decides, nil
}

// isAuthor: the person owns this module of the catalog.
func (u *ExerciseUseCase) isAuthor(ctx context.Context, actor Actor, e exerciseModel.Exercise) (bool, error) {
	if e.IsEventScoped() {
		return false, nil
	}
	author, err := u.exercises.IsAuthor(ctx, e.ID, actor.UserID)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
	}
	return author, nil
}

func closeProposal(p *exerciseRepo.Proposal, status int16, actor Actor, note string) {
	now := time.Now()
	p.Status, p.DecidedAt, p.DecisionNote = status, &now, truncateRunes(strings.TrimSpace(note), maxProposalNote)
	p.DecidedBy = uuid.NullUUID{UUID: actor.UserID, Valid: actor.UserID != uuid.Nil}
}

func (u *ExerciseUseCase) decide(ctx context.Context, p exerciseRepo.Proposal) error {
	affected, err := u.exercises.DecideProposal(ctx, p)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to close exercise proposal").Err()
	}
	if affected == 0 {
		return exerciseModel.ErrExerciseProposalDecided.Err()
	}
	return nil
}

// notifyProposal reports a proposal change to the inbox after it is stored.
// It is best-effort: the proposal itself already succeeded, so a delivery
// failure is logged, not returned.
func (u *ExerciseUseCase) notifyProposal(ctx context.Context, p exerciseRepo.Proposal, send func(inboxUseCase.Proposal) error) {
	if u.proposals == nil {
		return
	}
	notice := inboxUseCase.Proposal{
		ID: p.ID, ExerciseID: p.ExerciseID, ExerciseName: p.ExerciseName, ProposedBy: p.ProposedBy.UUID, ProposedAt: p.ProposedAt,
		Note: p.Note, DecisionNote: p.DecisionNote,
	}
	if err := send(notice); err != nil {
		log.Error().Err(err).Str("proposal_id", p.ID.String()).Msg("Failed to update exercise proposal inbox")
	}
}

func (u *ExerciseUseCase) pendingProposal(ctx context.Context, id uuid.UUID) (exerciseRepo.Proposal, error) {
	proposal, err := u.exercises.GetProposal(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return exerciseRepo.Proposal{}, exerciseModel.ErrExerciseProposalNotFound.Err()
		}
		return exerciseRepo.Proposal{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get exercise proposal").Err()
	}
	if proposal.Status != proposalPending {
		return exerciseRepo.Proposal{}, exerciseModel.ErrExerciseProposalDecided.Err()
	}
	return proposal, nil
}

func toProposalView(p exerciseRepo.Proposal) ProposalView {
	return ProposalView{ID: p.ID, ExerciseID: p.ExerciseID, ExerciseName: p.ExerciseName, Status: proposalStatuses[p.Status],
		Recipient: p.Recipient, VersionID: uuidPtr(p.VersionID), Version: int(p.VersionNumber), VersionAt: p.VersionAt, Note: p.Note,
		ProposedBy: uuidPtr(p.ProposedBy), ProposedByName: p.ProposedByName, ProposedAt: p.ProposedAt,
		DecidedAt: p.DecidedAt, DecidedByName: p.DecidedByName, DecisionNote: p.DecisionNote}
}

func uniqueIDs(ids []uuid.UUID) []uuid.UUID {
	seen := make(map[uuid.UUID]struct{}, len(ids))
	out := make([]uuid.UUID, 0, len(ids))
	for _, id := range ids {
		if id == uuid.Nil {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	return out
}
