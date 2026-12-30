package event

import (
	"context"
	"slices"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventStageRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
)

// Who takes part in a part: everybody, or the teams the organizer chose. The choice is manual; "everybody who took part" in
// another part is a way to fill the list, not a rule that stays: the list is the list.

// StageTeamView is a chosen team of a part.
type StageTeamView struct {
	TeamID  uuid.UUID
	Name    string
	AddedAt time.Time
	AddedBy *uuid.UUID
	// ReasonCode is manual | took_part | all_of_part (the screen translates it); Note is the organizer's own text.
	ReasonCode string
	Note       string
}

// StageTeamsView is who takes part in a part.
type StageTeamsView struct {
	Mode eventModel.ParticipantsMode
	// Teams is the chosen list (empty while Mode is everybody).
	Teams []StageTeamView
	// Count is how many teams the part includes now (every team for Mode everybody).
	Count int
}

// SetStageTeamsInput chooses the teams of a part; Mode everybody ignores TeamIDs and clears the list.
type SetStageTeamsInput struct {
	Mode    eventModel.ParticipantsMode
	TeamIDs []uuid.UUID
	// Note is the organizer's own text kept beside the teams.
	Note string
	// Confirm accepts that teams lose a part that is open now; without it such a change is refused with the list.
	Confirm bool
	// ReasonCode is why the teams are on the list: empty or manual, or top_of_rating when the organizer took the first places of the
	// rating of the event or of a part from the preview.
	ReasonCode string
}

// CopyStageTeamsInput fills the list of a part from another part: the teams that took part in it (sent an answer to one of
// its tasks), or every team it includes.
type CopyStageTeamsInput struct {
	FromPartID   uuid.UUID
	TookPartOnly bool
	Note         string
	Confirm      bool
}

func (u *EventUseCase) stageTeamsView(ctx context.Context, repo *eventStageRepo.Repository, eventID uuid.UUID, stage eventModel.Stage) (StageTeamsView, error) {
	view := StageTeamsView{Mode: stage.ParticipantsMode, Teams: []StageTeamView{}}
	chosen, err := repo.Teams(ctx, eventID, stage.ID)
	if err != nil {
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list the teams of a part").Err()
	}
	for _, c := range chosen {
		view.Teams = append(view.Teams, StageTeamView{TeamID: c.ID, Name: c.Name, AddedAt: c.AddedAt, AddedBy: c.AddedBy, ReasonCode: c.ReasonCode, Note: c.Note})
	}
	in, err := repo.TeamsIn(ctx, eventID, stage.ID)
	if err != nil {
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count the teams of a part").Err()
	}
	view.Count = len(in)
	return view, nil
}

// GetStageTeams is who takes part in a part.
func (u *EventUseCase) GetStageTeams(ctx context.Context, eventID, stageID uuid.UUID) (StageTeamsView, error) {
	repo := u.stages
	stage, err := repo.Get(ctx, eventID, stageID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return StageTeamsView{}, eventModel.ErrEventStageNotFound.Err()
		}
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the part").Err()
	}
	return u.stageTeamsView(ctx, repo, eventID, stage)
}

// stageTeamsChoice is what a request decides: the mode, the teams, why.
type stageTeamsChoice struct {
	mode       eventModel.ParticipantsMode
	teams      []uuid.UUID
	reasonCode string
	note       string
	confirm    bool
}

// SetStageTeams chooses who takes part in a part. A closed part keeps its list (its history); the lab access follows at once.
// Teams that are not teams of the event are refused with their number; teams that would lose an open part need Confirm.
func (u *EventUseCase) SetStageTeams(ctx context.Context, eventID, stageID uuid.UUID, in SetStageTeamsInput, by uuid.UUID) (StageTeamsView, error) {
	return u.writeStageTeams(ctx, eventID, stageID, by, func(_ context.Context, _ *eventStageRepo.Repository) (stageTeamsChoice, error) {
		if in.Mode != eventModel.ParticipantsEverybody && in.Mode != eventModel.ParticipantsChosen {
			return stageTeamsChoice{}, eventModel.ErrEventStageInvalid.Err()
		}
		if in.Mode == eventModel.ParticipantsEverybody {
			return stageTeamsChoice{mode: in.Mode, reasonCode: "manual", confirm: true}, nil
		}
		code := in.ReasonCode
		switch code {
		case "":
			code = "manual"
		case "manual", "top_of_rating":
		default:
			return stageTeamsChoice{}, eventModel.ErrEventStageTeamsReason.Err()
		}
		return stageTeamsChoice{mode: in.Mode, teams: in.TeamIDs, reasonCode: code, note: in.Note, confirm: in.Confirm}, nil
	})
}

// CopyStageTeams fills the list of a part from another part and makes the part's participants the chosen teams.
func (u *EventUseCase) CopyStageTeams(ctx context.Context, eventID, stageID uuid.UUID, in CopyStageTeamsInput, by uuid.UUID) (StageTeamsView, error) {
	if in.FromPartID == stageID {
		return StageTeamsView{}, eventModel.ErrEventStageInvalid.Err()
	}
	return u.writeStageTeams(ctx, eventID, stageID, by, func(ctx context.Context, repo *eventStageRepo.Repository) (stageTeamsChoice, error) {
		if _, err := repo.Get(ctx, eventID, in.FromPartID); err != nil {
			if repositoryTools.IsObjectNotFoundError(err) {
				return stageTeamsChoice{}, eventModel.ErrEventStageNotFound.Err()
			}
			return stageTeamsChoice{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the source part").Err()
		}
		var teams []eventStageRepo.TeamRef
		var err error
		code := "all_of_part"
		if in.TookPartOnly {
			teams, err = repo.TookPart(ctx, eventID, in.FromPartID)
			code = "took_part"
		} else {
			teams, err = repo.TeamsIn(ctx, eventID, in.FromPartID)
		}
		if err != nil {
			return stageTeamsChoice{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list the teams of the source part").Err()
		}
		ids := make([]uuid.UUID, 0, len(teams))
		for _, t := range teams {
			ids = append(ids, t.ID)
		}
		return stageTeamsChoice{mode: eventModel.ParticipantsChosen, teams: ids, reasonCode: code, note: in.Note, confirm: in.Confirm}, nil
	})
}

func (u *EventUseCase) writeStageTeams(ctx context.Context, eventID, stageID, by uuid.UUID,
	choose func(context.Context, *eventStageRepo.Repository) (stageTeamsChoice, error),
) (StageTeamsView, error) {
	if u.uow == nil {
		return StageTeamsView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	now, err := u.events.DatabaseNow(ctx)
	if err != nil {
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the database clock").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return StageTeamsView{}, err
	}
	defer unit.Restore()
	if u.lifecycleControls {
		if _, err = txRepo.LockEventForLabSourceChange(txCtx, eventID); err != nil {
			return StageTeamsView{}, err
		}
	}
	repo := eventStageRepo.New(txRepo)
	stage, err := repo.Get(txCtx, eventID, stageID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return StageTeamsView{}, eventModel.ErrEventStageNotFound.Err()
		}
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the part").Err()
	}
	state := stage.State(now)
	if state == eventModel.StageClosed {
		return StageTeamsView{}, eventModel.ErrEventStageClosedLocked.Err()
	}
	choice, err := choose(txCtx, repo)
	if err != nil {
		return StageTeamsView{}, err
	}
	// The only part of an event is open to everybody: participants never learn that there is a part at all.
	if choice.mode == eventModel.ParticipantsChosen {
		parts, listErr := repo.List(txCtx, eventID)
		if listErr != nil {
			return StageTeamsView{}, model.ErrPlatform.WithError(listErr).WithMessage("Failed to list event stages").Err()
		}
		if len(parts) < 2 {
			return StageTeamsView{}, eventModel.ErrEventStageChosenTeamsSingle.Err()
		}
	}
	teams := slices.Compact(slices.SortedFunc(slices.Values(choice.teams), func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) }))
	// Teams that lose a part that is open now lose its tasks and machines in the middle of the game: say who, ask first.
	if state == eventModel.StageOpen && !choice.confirm {
		before, listErr := repo.TeamsIn(txCtx, eventID, stageID)
		if listErr != nil {
			return StageTeamsView{}, model.ErrPlatform.WithError(listErr).WithMessage("Failed to list the teams of the part").Err()
		}
		var losing []string
		count := 0
		for _, t := range before {
			if choice.mode == eventModel.ParticipantsChosen && !slices.Contains(teams, t.ID) {
				count++
				if len(losing) < 20 {
					losing = append(losing, t.Name)
				}
			}
		}
		if count > 0 {
			return StageTeamsView{}, eventModel.ErrEventStageTeamsConfirm.WithPublicContext("teams", count).WithPublicContext("names", losing).Err()
		}
	}
	// A part that stops being for everybody can no longer be waited for by a big task of another part: some of its teams could
	// never finish it. A part that already had chosen teams keeps its list editable (its old links are not the reason to refuse).
	if choice.mode == eventModel.ParticipantsChosen && stage.ParticipantsMode != eventModel.ParticipantsChosen {
		world, worldErr := u.loadAfterWorld(txCtx, txRepo, eventID)
		if worldErr != nil {
			return StageTeamsView{}, worldErr
		}
		stage.ParticipantsMode = choice.mode
		world.stages[stageID] = stage
		if err = world.check(func(_, after uuid.UUID) bool { id := world.stageOf[after]; return id != nil && *id == stageID }); err != nil {
			return StageTeamsView{}, err
		}
		stage.ParticipantsMode = eventModel.ParticipantsEverybody
	}
	was, err := repo.Teams(txCtx, eventID, stageID)
	if err != nil {
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list the teams of the part").Err()
	}
	wasMode := stage.ParticipantsMode
	added, err := repo.ReplaceTeams(txCtx, eventID, stageID, choice.mode, teams, by, choice.reasonCode, choice.note, now)
	if err != nil {
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to write the teams of a part").Err()
	}
	if unknown := len(teams) - int(added); unknown > 0 {
		return StageTeamsView{}, eventModel.ErrEventStageTeamsUnknown.WithPublicContext("unknown", unknown).Err()
	}
	stage.ParticipantsMode = choice.mode
	view, err := u.stageTeamsView(txCtx, repo, eventID, stage)
	if err != nil {
		return StageTeamsView{}, err
	}
	if err = u.journalEntry(txCtx, stageTeamsEntry(eventID, stage, wasMode, was, choice, teams, by)); err != nil {
		return StageTeamsView{}, err
	}
	if err = unit.Save(); err != nil {
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to save the teams of a part").Err()
	}
	// who may reach the machines changed: the lab access follows now. The change is committed, so a failure here is not the
	// caller's: it is logged and the background sync repeats it.
	if syncErr := u.requestStageSyncs(context.WithoutCancel(ctx), eventID); syncErr != nil {
		log.Error().Err(syncErr).Str("event_id", eventID.String()).Msg("Teams of a part changed, the lab access sync is not requested yet: the sync repeats it")
	}
	return view, nil
}

// stageTeamsEntry is the entry of the log of a change of who takes part in a part: how many before and after, which teams were
// added and which taken out (by id; at most 50 of each), why (the code; the organizer's own words are the reason).
func stageTeamsEntry(eventID uuid.UUID, stage eventModel.Stage, wasMode eventModel.ParticipantsMode, was []eventStageRepo.ChosenTeam, choice stageTeamsChoice, now []uuid.UUID, by uuid.UUID) eventJournalModel.Entry {
	before := make([]uuid.UUID, 0, len(was))
	for _, t := range was {
		before = append(before, t.ID)
	}
	ids := func(from, without []uuid.UUID) []string {
		out := []string{}
		for _, id := range from {
			if !slices.Contains(without, id) && len(out) < 50 {
				out = append(out, id.String())
			}
		}
		return out
	}
	reason := choice.note
	if r := []rune(reason); len(r) > eventJournalModel.MaxReasonLength {
		reason = string(r[:eventJournalModel.MaxReasonLength])
	}
	return eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionStageTeamsChanged,
		ObjectType: eventJournalModel.ObjectStage, ObjectID: stage.ID, ObjectLabel: stage.Name, Reason: reason,
		Before: eventJournalModel.Facts{"mode": int(wasMode), "teams": len(before)},
		After: eventJournalModel.Facts{"mode": int(choice.mode), "teams": len(now), "added_team_ids": ids(now, before), "removed_team_ids": ids(before, now),
			"reason_code": choice.reasonCode}}
}
