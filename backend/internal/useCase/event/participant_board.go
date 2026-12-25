package event

import (
	"context"
	"encoding/json"
	"errors"
	challengeAttempt "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	"io"
	"slices"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventCorrectionRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventStandRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/teamChallengeRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventActivityModel "github.com/cybericebox/platform/backend/internal/model/eventActivity"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventStandModel "github.com/cybericebox/platform/backend/internal/model/eventStand"
	eventTeamModel "github.com/cybericebox/platform/backend/internal/model/eventTeam"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	taskAccessModel "github.com/cybericebox/platform/backend/internal/model/taskAccess"
	teamChallengeModel "github.com/cybericebox/platform/backend/internal/model/teamChallenge"
)

// ListOwnChallenges returns the caller team's board: published assignments
// with prerequisites (a locked challenge shows only its name and difficulty),
// file sizes, the own team's last answers and the solve counts, each when the event's participant visibility settings
// allow (every team's solves only before an applied freeze).
func (u *EventUseCase) ListOwnChallenges(ctx context.Context, eventID, userID uuid.UUID) ([]OwnChallengeView, error) {
	views, _, err := u.listOwnChallenges(ctx, eventID, userID)
	return views, err
}

// listOwnChallenges is ListOwnChallenges with what still blocks the board: the pages and forms to confirm.
func (u *EventUseCase) listOwnChallenges(ctx context.Context, eventID, userID uuid.UUID) ([]OwnChallengeView, ownBoardResult, error) {
	board, err := u.ownBoardAccess(ctx, eventID, userID, true)
	if err != nil {
		return nil, ownBoardResult{}, err
	}
	views, err := u.decorateOwnBoard(ctx, eventID, userID, board)
	return views, board, err
}

func (u *EventUseCase) decorateOwnBoard(ctx context.Context, eventID, userID uuid.UUID, board ownBoardResult) ([]OwnChallengeView, error) {
	teamID, views := board.TeamID, board.Views
	var err error
	if err = u.fillFileSizes(ctx, views); err != nil {
		return nil, err
	}
	if err = u.fillAttemptsLeft(ctx, teamID, views); err != nil {
		return nil, err
	}
	if err = u.fillSolveAwards(ctx, teamID, views); err != nil {
		return nil, err
	}
	if err = u.fillWithdrawn(ctx, eventID, views); err != nil {
		return nil, err
	}
	if err = u.fillTheoryReads(ctx, eventID, userID, views); err != nil {
		return nil, err
	}
	now := time.Now()
	policy, err := u.loadResultsPolicy(ctx, eventID, ResultsAccess{UserID: &userID})
	if err != nil {
		return nil, err
	}
	vis := policy.visibility()
	if vis.team.ShowsLastAnswer() {
		if err = u.fillLastAnswers(ctx, eventID, teamID, views); err != nil {
			return nil, err
		}
	}
	vis.applyTeamDetail(views)
	// The event's solves setting decides (not the results visibility); the freeze cut-off applies in every mode.
	if !vis.solves.ShowsCount() {
		return views, nil
	}
	if err = u.fillSolveCounts(ctx, eventID, teamID, policy.freeze(now, false).cutoff(), views); err != nil {
		return nil, err
	}
	return views, nil
}

// ListOwnBoard is the participant board with its stage context: the stages that have opened, the one that is open
// now with its countdown, the break countdown and the next boundary to refetch at.
func (u *EventUseCase) ListOwnBoard(ctx context.Context, eventID, userID uuid.UUID) (OwnBoardView, error) {
	now := u.dbNow(ctx)
	challenges, board, err := u.listOwnChallenges(ctx, eventID, userID)
	if err != nil {
		return OwnBoardView{}, err
	}
	stages, err := u.stages.List(ctx, eventID)
	if err != nil {
		return OwnBoardView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	config, err := u.configs.Get(ctx, eventID)
	if err != nil {
		return OwnBoardView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	excluded, err := u.excludedParts(ctx, eventID, userID)
	if err != nil {
		return OwnBoardView{}, err
	}
	view := buildOwnBoard(challenges, stages, config.Countdown, now, excluded)
	view.Blocking, view.BigTasks = board.Blocking, board.BigTasks
	return view, nil
}

// excludedParts is the parts the participant's team is not in (a part with chosen teams that does not list it).
func (u *EventUseCase) excludedParts(ctx context.Context, eventID, userID uuid.UUID) (map[uuid.UUID]bool, error) {
	p, err := u.participants.Get(ctx, eventID, userID)
	if err != nil {
		// Not "excluded from nothing": a failed read must not open the names of the parts to a team that may not see them.
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if p.TeamID == nil {
		return nil, nil // no team, no list of parts it is not in (the board has refused such a caller already)
	}
	ids, err := u.stages.Excluding(ctx, eventID, *p.TeamID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list the parts the team is not in").Err()
	}
	out := make(map[uuid.UUID]bool, len(ids))
	for _, id := range ids {
		out[id] = true
	}
	return out, nil
}

// dbNow is the clock of the database (the one the start by the button counts by); the process clock when it cannot be read.
func (u *EventUseCase) dbNow(ctx context.Context) time.Time {
	if u.events != nil {
		if now, err := u.events.DatabaseNow(ctx); err == nil {
			return now
		}
	}
	return time.Now()
}

// buildOwnBoard derives the stage context of the board at a moment (see OwnBoardView).
func buildOwnBoard(challenges []OwnChallengeView, stages []eventModel.Stage, countdown eventConfigModel.CountdownSettings, now time.Time, excluded map[uuid.UUID]bool) OwnBoardView {
	view := OwnBoardView{Challenges: challenges, ServerNow: now, Stages: make([]BoardStageView, 0, len(stages))}
	opened := 0
	for i, stage := range stages {
		if boundary := stage.NextChangeAt(now); boundary != nil && (view.NextChangeAt == nil || boundary.Before(*view.NextChangeAt)) {
			view.NextChangeAt = boundary
		}
		if stage.Countdown(now) && !excluded[stage.ID] {
			// The button of the part was pressed and T0 is ahead: only the moment, never the name, the tasks or their number.
			view.Countdown = &BoardCountdownView{StartsAt: stage.OpensAt}
		}
		if !stage.Opened(now) {
			continue
		}
		if excluded[stage.ID] {
			// A part the team is not in: nothing of it, only the fact that the team waits for the next one.
			if stage.State(now) == eventModel.StageOpen {
				view.Waiting = true
			}
			continue
		}
		opened++
		view.Stages = append(view.Stages, BoardStageView{ID: stage.ID, Name: stage.Name, OpensAt: stage.OpensAt, ClosesAt: stage.ClosesAt, State: stage.State(now)})
		if stage.State(now) != eventModel.StageOpen {
			continue
		}
		last := i == len(stages)-1
		current := &CurrentStageView{ID: stage.ID, Name: stage.Name, OpensAt: stage.OpensAt, Last: last}
		if countdown.ShowFinish && stageCountdownVisible(countdown, stage, now) {
			ends := stage.ClosesAt
			current.EndsAt = &ends
		}
		view.CurrentStage = current
	}
	if view.CurrentStage == nil && opened > 0 {
		for _, stage := range stages {
			if stage.StartMode == eventModel.StartByButton && stage.StartedAt == nil {
				continue // the plan of a part started by the button is not a promise
			}
			if stage.OpensAt.After(now) {
				next := stage.OpensAt
				view.NextOpensAt = &next
				break
			}
		}
	}
	return view
}

// stageCountdownVisible resolves the finish countdown mode for the end of a stage: before_end shows it during the
// last FinishMinutes, from_start from the stage's beginning.
func stageCountdownVisible(countdown eventConfigModel.CountdownSettings, stage eventModel.Stage, now time.Time) bool {
	if countdown.Mode() == eventConfigModel.FinishFromStart {
		return true
	}
	return !now.Before(stage.ClosesAt.Add(-time.Duration(countdown.FinishMinutes) * time.Minute))
}

// fillAttemptsLeft sets the flag attempts the team has left on each limited, unsolved task of its board.
func (u *EventUseCase) fillAttemptsLeft(ctx context.Context, teamID uuid.UUID, views []OwnChallengeView) error {
	limits, err := u.attempts.AttemptLimits(ctx, teamID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get flag attempt limits").Err()
	}
	for i := range views {
		if state, limited := limits[views[i].ID]; limited && !state.Solved {
			views[i].MaxAttempts, views[i].AttemptsLeft = state.Max, challengeAttempt.AttemptsLeft(state.Max, state.Wrong)
			used := int32(state.Wrong)
			views[i].AttemptsUsed = &used
		}
	}
	return nil
}

// fillWithdrawn marks the questions the organizers withdrew.
func (u *EventUseCase) fillWithdrawn(ctx context.Context, eventID uuid.UUID, views []OwnChallengeView) error {
	withdrawn, err := eventCorrectionRepo.New(u.repo).Withdrawn(ctx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get the withdrawn questions").Err()
	}
	for i := range views {
		views[i].Withdrawn = withdrawn[views[i].EventChallengeID]
	}
	return nil
}

// fillSolveAwards sets what the team holds for each solved task of its board and who of its members solved it.
// Only the caller's own team is read, so no other team's member is ever named.
func (u *EventUseCase) fillSolveAwards(ctx context.Context, teamID uuid.UUID, views []OwnChallengeView) error {
	awards, err := u.teamChallenges.SolveAwards(ctx, teamID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get challenge awards").Err()
	}
	for i := range views {
		if award, solved := awards[views[i].ID]; solved {
			points, penalty := award.AwardedPoints, award.HintPenalty
			views[i].AwardedPoints, views[i].HintPenalty = &points, &penalty
			views[i].FirstSolveBonus = award.FirstSolveBonus
			views[i].SolvedBy = &SolverView{UserID: award.SolverID, Name: award.SolverName}
		}
	}
	return nil
}

// ListChallengeSolves lists one page of who solved one challenge of the
// caller's board, oldest first (first blood on top). It needs the board gates
// plus event results access; team names are the public scoreboard names. The
// list holds only visible teams plus the caller's own team.
func (u *EventUseCase) ListChallengeSolves(ctx context.Context, eventID, userID, challengeID uuid.UUID, cursor uuid.UUID, pageSize int) (ChallengeSolvesPage, error) {
	teamID, views, err := u.ownBoard(ctx, eventID, userID, false)
	if err != nil {
		return ChallengeSolvesPage{}, err
	}
	now := time.Now()
	policy, err := u.loadResultsPolicy(ctx, eventID, ResultsAccess{UserID: &userID})
	if err != nil {
		return ChallengeSolvesPage{}, err
	}
	if _, found := boardChallenge(views, challengeID); !found {
		return ChallengeSolvesPage{}, eventChallengeModel.ErrEventChallengeNotFound.Err()
	}
	return u.challengeSolvesPage(ctx, eventID, teamID, challengeID, policy.freeze(now, false).cutoff(), cursor, pageSize, !policy.mayShowRealNames(), policy.visibility().solves)
}

// ListModeratorsChallengeSolves is the solvers list on the moderators board:
// live (no freeze), the visible teams plus the moderators team's own solves.
func (u *EventUseCase) ListModeratorsChallengeSolves(ctx context.Context, eventID, challengeID uuid.UUID, cursor uuid.UUID, pageSize int) (ChallengeSolvesPage, error) {
	teamID, err := u.moderatorsBoardTeam(ctx, eventID)
	if err != nil {
		return ChallengeSolvesPage{}, err
	}
	views, err := u.moderatorsBoard(ctx, teamID)
	if err != nil {
		return ChallengeSolvesPage{}, err
	}
	if _, found := boardChallenge(views, challengeID); !found {
		return ChallengeSolvesPage{}, eventChallengeModel.ErrEventChallengeNotFound.Err()
	}
	config, err := u.configs.Get(ctx, eventID)
	if err != nil {
		return ChallengeSolvesPage{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	// The moderators board is the organizers' preview of the participants' board: it follows the same settings.
	return u.challengeSolvesPage(ctx, eventID, teamID, challengeID, nil, cursor, pageSize, false, config.Results.SolvesVisibility.OrDefault())
}

func (u *EventUseCase) challengeSolvesPage(ctx context.Context, eventID, ownTeamID, challengeID uuid.UUID, cutoff *time.Time, cursor uuid.UUID, pageSize int, maskRealNames bool, solves eventConfigModel.SolvesVisibility) (ChallengeSolvesPage, error) {
	page := ChallengeSolvesPage{Frozen: cutoff != nil, Visibility: solves.OrDefault(), Items: []ChallengeSolveView{}}
	if !solves.ShowsCount() {
		return page, nil
	}
	if !solves.ShowsNames() {
		counts, err := u.teamChallenges.SolveCounts(ctx, eventID, ownTeamID, cutoff)
		if err != nil {
			return ChallengeSolvesPage{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count challenge solves").Err()
		}
		page.Total = counts[challengeID]
		return page, nil
	}
	rows, err := u.teamChallenges.Solves(ctx, eventID, challengeID, ownTeamID, cutoff, cursor, int32(pageSize+1))
	if err != nil {
		return ChallengeSolvesPage{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list challenge solves").Err()
	}
	if len(rows) > pageSize {
		rows = rows[:pageSize]
		page.HasMore = true
		page.Next = rows[len(rows)-1].TeamChallengeID
	}
	counts, err := u.teamChallenges.SolveCounts(ctx, eventID, ownTeamID, cutoff)
	if err != nil {
		return ChallengeSolvesPage{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count challenge solves").Err()
	}
	page.Total = counts[challengeID]
	page.Items = make([]ChallengeSolveView, 0, len(rows))
	for _, row := range rows {
		// A first blood after the freeze cut-off is never disclosed.
		firstBlood := row.FirstBlood && (cutoff == nil || row.SolvedAt.Before(*cutoff))
		item := ChallengeSolveView{TeamName: row.TeamName, SolvedAt: row.SolvedAt, Own: row.TeamID == ownTeamID, FirstBlood: firstBlood}
		if maskRealNames && row.NameIsReal && !item.Own {
			item.TeamName, item.NameHidden = "", true
		}
		page.Items = append(page.Items, item)
	}
	return page, nil
}

// StreamOwnChallengeAttachment checks the participant's published challenge
// snapshot before opening a file. A catalog file ID alone never grants access,
// and a locked challenge exposes no files.
// A served download is logged for analytics.
func (u *EventUseCase) StreamOwnChallengeAttachment(ctx context.Context, eventID, userID, challengeID, fileID uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	teamID, views, err := u.ownBoard(ctx, eventID, userID, false)
	if err != nil {
		return nil, mediaModel.File{}, err
	}
	stream, file, err := u.streamBoardFile(ctx, views, challengeID, fileID)
	if err == nil {
		u.recordActivity(ctx, eventActivityModel.AttachmentDownloaded(eventID, userID, teamID, challengeID, fileID, time.Now()))
	}
	return stream, file, err
}

// mediaSeeker is the part of the media storage that serves byte ranges.
type mediaSeeker interface {
	OpenFileSeek(ctx context.Context, id uuid.UUID) (io.ReadSeekCloser, mediaModel.File, error)
}

// StreamOwnChallengeMedia opens a picture or film of a theory task on the team's board, to be shown inside the page.
// The access rule is the board's own: what is not listed or not readable answers as a missing file. A player asks for a
// film in many ranges, so only the one task is read, not the whole board (see ownTaskMedia).
func (u *EventUseCase) StreamOwnChallengeMedia(ctx context.Context, eventID, userID, challengeID, fileID uuid.UUID) (io.ReadSeekCloser, mediaModel.File, error) {
	media, err := u.ownTaskMedia(ctx, eventID, userID, challengeID)
	if err != nil {
		return nil, mediaModel.File{}, err
	}
	if !slices.Contains(media, fileID) {
		return nil, mediaModel.File{}, mediaModel.ErrFileNotFound.Err()
	}
	seeker, ok := u.brandMedia.(mediaSeeker)
	if !ok {
		return nil, mediaModel.File{}, mediaModel.ErrMediaStorageNotConfigured.Err()
	}
	return seeker.OpenFileSeek(ctx, fileID)
}

// ownTaskMedia lists what one task of the person's team shows inside the page now: nothing unless the board would list
// the task unlocked (ownBoardAccess and boardViews decide the same from the same rule; the two are held together by a
// test). It asks the rule the answer, hint and lab paths ask (teamAccess.task).
func (u *EventUseCase) ownTaskMedia(ctx context.Context, eventID, userID, challengeID uuid.UUID) ([]uuid.UUID, error) {
	now := u.dbNow(ctx)
	load := func() (teamAccess, error) {
		return u.loadTeamAccess(ctx, u.accessRepos(), eventID, userID, now, participantModel.ErrParticipantAccessForbidden.Err())
	}
	access, err := load()
	if err != nil {
		return nil, err
	}
	if !taskAccessModel.ReadsBoard(access.Status, access.Started) {
		return nil, eventModel.ErrEventRuntimeNotOpen.Err()
	}
	decision, facts, err := access.task(ctx, challengeID)
	// A static task prepared before the start is published by the first read from the start on, as a board read does.
	if err == nil && !facts.TeamPublished && access.Status == eventModel.LifecycleStarted {
		published, publishErr := u.teamChallenges.PublishStartedStatic(ctx, access.TeamID, now)
		if publishErr != nil {
			return nil, model.ErrPlatform.WithError(publishErr).WithMessage("Failed to publish the tasks of the team").Err()
		}
		if published > 0 {
			if access, err = load(); err != nil {
				return nil, err
			}
			decision, facts, err = access.task(ctx, challengeID)
		}
	}
	if errors.Is(err, eventChallengeModel.ErrEventChallengeNotFound.Err()) || errors.Is(err, teamChallengeModel.ErrTeamChallengeTransition.Err()) {
		return nil, mediaModel.ErrFileNotFound.Err()
	}
	if err != nil {
		return nil, err
	}
	// Before a confirmation the board is empty whatever the state of a task.
	if access.Gates.View || !decision.QuestionsListed() || decision.Locked {
		return nil, nil
	}
	media, err := teamChallengeModel.SnapshotMedia(facts.Snapshot)
	if err != nil {
		// A broken snapshot shows nothing, as on the board.
		return nil, nil
	}
	return media, nil
}

// ListOwnTeamMembers is the caller's team roster: captain first, then by
// public name.
func (u *EventUseCase) ListOwnTeamMembers(ctx context.Context, eventID, userID uuid.UUID) ([]TeamRosterMemberView, error) {
	p, err := u.participants.Get(ctx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil, participantModel.ErrParticipantNotFound.Err()
		}
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if p.TeamID == nil {
		return nil, eventTeamModel.ErrEventTeamNotFound.Err()
	}
	members, err := u.participants.TeamRoster(ctx, eventID, *p.TeamID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list team members").Err()
	}
	out := make([]TeamRosterMemberView, 0, len(members))
	for _, member := range members {
		out = append(out, TeamRosterMemberView{UserID: member.UserID, DisplayName: member.DisplayName, Role: member.Role, Own: member.UserID == userID})
	}
	pending, err := u.participants.TeamPendingInvitees(ctx, eventID, *p.TeamID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list pending team invitees").Err()
	}
	for _, invitee := range pending {
		out = append(out, TeamRosterMemberView{UserID: invitee.UserID, DisplayName: invitee.DisplayName, Role: invitee.Role, Own: invitee.UserID == userID, Pending: true})
	}
	// Account ids serve only the captain's actions (transfer, kick); a member gets the others without them.
	if p.TeamRole == nil || *p.TeamRole != participantModel.TeamRoleCaptain {
		for i := range out {
			if !out[i].Own {
				out[i].UserID = uuid.Nil
			}
		}
	}
	return out, nil
}

// ListModeratorsBoard shows every Ready or Published assignment of the
// moderators team, regardless of board publication and event start. Nothing
// is locked: moderators see full snapshots and files.
func (u *EventUseCase) ListModeratorsBoard(ctx context.Context, eventID uuid.UUID) ([]OwnChallengeView, error) {
	teamID, err := u.moderatorsBoardTeam(ctx, eventID)
	if err != nil {
		return nil, err
	}
	views, err := u.moderatorsBoard(ctx, teamID)
	if err != nil {
		return nil, err
	}
	if err = u.fillFileSizes(ctx, views); err != nil {
		return nil, err
	}
	if err = u.fillSolveAwards(ctx, teamID, views); err != nil {
		return nil, err
	}
	config, err := u.configs.Get(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	// The preview follows the participant visibility settings (live: no freeze for the moderators team).
	vis := visibilityOf(config.Results)
	if vis.team.ShowsLastAnswer() {
		if err = u.fillLastAnswers(ctx, eventID, teamID, views); err != nil {
			return nil, err
		}
	}
	vis.applyTeamDetail(views)
	if vis.solves.ShowsCount() {
		if err = u.fillSolveCounts(ctx, eventID, teamID, nil, views); err != nil {
			return nil, err
		}
	}
	return applyBoardPresentation(views, config.ShowDifficulty), nil
}

// applyBoardPresentation makes the moderators board show what the participants' board shows: "show difficulty"
// off hides the difficulty of every task.
func applyBoardPresentation(
	views []OwnChallengeView,
	showDifficulty bool,
) []OwnChallengeView {
	for i := range views {
		if !showDifficulty {
			views[i].Snapshot = withoutDifficulty(views[i].Snapshot)
		}
	}
	return views
}

func withoutDifficulty(snapshot json.RawMessage) json.RawMessage {
	var fields map[string]json.RawMessage
	if json.Unmarshal(snapshot, &fields) != nil {
		return snapshot
	}
	if _, has := fields["difficulty"]; !has {
		return snapshot
	}
	delete(fields, "difficulty")
	out, err := json.Marshal(fields)
	if err != nil {
		return snapshot
	}
	return out
}

// StreamModeratorsChallengeAttachment opens a file of a moderators board
// challenge.
func (u *EventUseCase) StreamModeratorsChallengeAttachment(ctx context.Context, eventID, challengeID, fileID uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	teamID, err := u.moderatorsBoardTeam(ctx, eventID)
	if err != nil {
		return nil, mediaModel.File{}, err
	}
	views, err := u.moderatorsBoard(ctx, teamID)
	if err != nil {
		return nil, mediaModel.File{}, err
	}
	// The pictures and films of a theory task are shown inside the page; the board lists none for a locked task.
	if view, found := boardChallenge(views, challengeID); found && slices.Contains(view.Media, fileID) {
		return u.openShown(ctx, fileID)
	}
	return u.streamBoardFile(ctx, views, challengeID, fileID)
}

// openShown opens a file to be shown inside a page.
func (u *EventUseCase) openShown(ctx context.Context, fileID uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	seeker, ok := u.brandMedia.(mediaSeeker)
	if !ok {
		return nil, mediaModel.File{}, mediaModel.ErrMediaStorageNotConfigured.Err()
	}
	content, file, err := seeker.OpenFileSeek(ctx, fileID)
	if err != nil {
		return nil, mediaModel.File{}, err
	}
	return mediaModel.Shown{ReadSeekCloser: content}, file, nil
}

// ownBoard applies the participant board gates (approved, admitted and formed team, board visible, nothing left to
// confirm) and returns the caller's team with its board views.
// withHints loads the team's hint unlocks (the board list only).
func (u *EventUseCase) ownBoard(ctx context.Context, eventID, userID uuid.UUID, withHints bool) (uuid.UUID, []OwnChallengeView, error) {
	board, err := u.ownBoardAccess(ctx, eventID, userID, withHints)
	return board.TeamID, board.Views, err
}

// ownBoardResult is the board of a team and what stops it from being shown: the pages and forms the person has to
// confirm before the tasks open (then Views is empty).
type ownBoardResult struct {
	TeamID   uuid.UUID
	Views    []OwnChallengeView
	Blocking []BlockingItem
	// BigTasks are the big tasks of the board with the state the one rule gives each.
	BigTasks []BigTaskView
}

func (u *EventUseCase) ownBoardAccess(ctx context.Context, eventID, userID uuid.UUID, withHints bool) (ownBoardResult, error) {
	// by the clock of the database: the start by the button counts by it
	now := u.dbNow(ctx)
	// Not a participant of this event: the same refusal the lab routes give, not a server error.
	access, err := u.loadTeamAccess(ctx, u.accessRepos(), eventID, userID, now, participantModel.ErrParticipantAccessForbidden.Err())
	if err != nil {
		return ownBoardResult{}, err
	}
	// The board remains readable after the competition ends so participants can review tasks and solutions.
	// Mutations still require an open runtime.
	if !taskAccessModel.ReadsBoard(access.Status, access.Started) {
		return ownBoardResult{}, eventModel.ErrEventRuntimeNotOpen.Err()
	}
	result := ownBoardResult{TeamID: access.TeamID, Views: []OwnChallengeView{}, Blocking: access.Blocking, BigTasks: []BigTaskView{}}
	// Static tasks are prepared before the start and published by the first read from it on, so they are there at
	// the start moment itself and not at the next stand pass. The gates count the published tasks: read them again.
	if access.Status == eventModel.LifecycleStarted {
		published, publishErr := u.teamChallenges.PublishStartedStatic(ctx, access.TeamID, now)
		if publishErr != nil {
			return ownBoardResult{}, model.ErrPlatform.WithError(publishErr).WithMessage("Failed to publish the tasks of the team").Err()
		}
		if published > 0 {
			if access, err = u.loadTeamAccess(ctx, u.accessRepos(), eventID, userID, now, participantModel.ErrParticipantAccessForbidden.Err()); err != nil {
				return ownBoardResult{}, err
			}
			result.Blocking = access.Blocking
		}
	}
	var places map[uuid.UUID]teamChallengeRepo.Place
	if access.Gates.View {
		return result, nil
	}
	bigTasks, err := u.teamChallenges.BigTasks(ctx, eventID, access.TeamID, now)
	if err != nil {
		return ownBoardResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list the big tasks of the team").Err()
	}
	result.BigTasks, places = bigTaskViews(bigTasks, access, now)
	moduleFiles := make([][]ChallengeFileView, len(result.BigTasks))
	for i := range result.BigTasks {
		moduleFiles[i] = result.BigTasks[i].Files
	}
	if err = u.fillModuleFileSizes(ctx, moduleFiles...); err != nil {
		return ownBoardResult{}, err
	}
	for i := range result.BigTasks {
		if result.BigTasks[i].CoverFileID != nil {
			cover := BigTaskCoverURL(eventID, result.BigTasks[i].ID)
			result.BigTasks[i].CoverURL = &cover
		}
	}
	rows, err := u.teamChallenges.ListPublished(ctx, access.TeamID, now)
	if err != nil {
		return ownBoardResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list team challenges").Err()
	}
	prerequisites, err := u.teamChallenges.Prerequisites(ctx, access.TeamID)
	if err != nil {
		return ownBoardResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list challenge prerequisites").Err()
	}
	var unlocks map[hintUnlockKey]teamChallengeRepo.HintUnlock
	if withHints {
		if unlocks, err = u.teamUnlocks(ctx, access.TeamID); err != nil {
			return ownBoardResult{}, err
		}
	}
	onBoard := func(r teamChallengeModel.Readiness) bool { return r == teamChallengeModel.ReadinessPublished }
	// The rows already carry the facts of the one rule; it decides here what is listed, locked and readable.
	decide := func(row teamChallengeRepo.PublishedChallenge, prerequisitesSolved bool) taskAccessModel.Decision {
		return taskAccessModel.Decide(taskAccessModel.Facts{Event: access.Status, Started: access.Started, TeamPublished: row.Challenge.Readiness == teamChallengeModel.ReadinessPublished,
			Published: row.Published, Stage: row.StagePhase, PrerequisitesSolved: prerequisitesSolved, Placement: taskPlacement(placeOf(places, row.EventExerciseID), now), Gates: access.Gates, Standing: access.Standing})
	}
	views := boardViews(rows, prerequisites, unlocks, onBoard, true, decide)
	if err = u.fillBoardLabs(ctx, rows, views); err != nil {
		return ownBoardResult{}, err
	}
	result.Views = views
	return result, nil
}

func (u *EventUseCase) moderatorsBoard(ctx context.Context, teamID uuid.UUID) ([]OwnChallengeView, error) {
	rows, err := u.teamChallenges.ListBoard(ctx, teamID, time.Now())
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list moderators team challenges").Err()
	}
	prerequisites, err := u.teamChallenges.Prerequisites(ctx, teamID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list challenge prerequisites").Err()
	}
	views := boardViews(rows, prerequisites, nil, onModeratorsBoard, false, nil)
	if err = u.fillBoardLabs(ctx, rows, views); err != nil {
		return nil, err
	}
	return views, nil
}

// onModeratorsBoard: moderators see prepared assignments (not preparing or
// failed ones) before and regardless of their publication.
func onModeratorsBoard(r teamChallengeModel.Readiness) bool {
	return r == teamChallengeModel.ReadinessReady || r == teamChallengeModel.ReadinessPublished
}

// boardViews projects board rows. With lockByPrerequisites a challenge with
// an unsolved prerequisite is locked: its snapshot shrinks to name and
// difficulty and it lists no files. Corrupt snapshots are forgiven on read.
// Hints: a participant board (lockByPrerequisites) shows texts only once the
// team unlocked them; the moderators board reveals every text.
func boardViews(rows []teamChallengeRepo.PublishedChallenge, prerequisites map[uuid.UUID][]teamChallengeRepo.Prerequisite, unlocks map[hintUnlockKey]teamChallengeRepo.HintUnlock, onBoard func(teamChallengeModel.Readiness) bool, lockByPrerequisites bool, decide func(teamChallengeRepo.PublishedChallenge, bool) taskAccessModel.Decision) []OwnChallengeView {
	out := make([]OwnChallengeView, 0, len(rows))
	for _, row := range rows {
		challenge := row.Challenge
		if !onBoard(challenge.Readiness) {
			continue
		}
		view := OwnChallengeView{
			EventExerciseID: row.EventExerciseID, ID: challenge.ID, EventChallengeID: challenge.EventChallengeID, Snapshot: challenge.Snapshot, Readiness: challenge.Readiness,
			SolvedAt: challenge.SolvedAt, Points: row.Points, Order: row.Order, ModuleName: row.ModuleName,
			ContentUpdatedAt: row.ContentUpdatedAt, Infrastructure: row.Infrastructure, HintsEnabled: row.HintsEnabled, BoardPublished: row.Published,
			StageID: row.StageID, Closed: row.StagePhase == eventModel.StagePhaseClosed,
			Prerequisites: make([]ChallengePrerequisiteView, 0), Files: make([]ChallengeFileView, 0),
		}
		solved := make([]bool, 0, len(prerequisites[challenge.EventChallengeID]))
		for _, prerequisite := range prerequisites[challenge.EventChallengeID] {
			view.Prerequisites = append(view.Prerequisites, ChallengePrerequisiteView{EventChallengeID: prerequisite.EventChallengeID, Name: prerequisite.Name, Solved: prerequisite.Solved})
			solved = append(solved, prerequisite.Solved)
		}
		view.Locked = lockByPrerequisites && teamChallengeModel.PrerequisitesLock(solved)
		if decide != nil {
			decision := decide(row, !teamChallengeModel.PrerequisitesLock(solved))
			// A big task that is not open (or waits for another) lists no question at all, not even its name.
			if !decision.QuestionsListed() {
				continue
			}
			view.Locked = decision.Locked
		}
		view.Hints, view.HintCostTotal = boardHints(row, unlocks, !lockByPrerequisites, view.Locked)
		if view.Locked {
			locked, err := teamChallengeModel.LockedSnapshot(challenge.Snapshot)
			if err != nil {
				locked = json.RawMessage(`{}`)
			}
			view.Snapshot = locked
		} else {
			if attachments, err := teamChallengeModel.SnapshotAttachments(challenge.Snapshot); err == nil {
				for _, attachment := range attachments {
					view.Files = append(view.Files, ChallengeFileView{FileID: attachment.FileID, Name: attachment.Name})
				}
			}
			view.Media, _ = teamChallengeModel.SnapshotMedia(challenge.Snapshot)
			if files, err := teamChallengeModel.SnapshotContentFiles(challenge.Snapshot); err == nil {
				for _, file := range files {
					view.ContentFiles = append(view.ContentFiles, ChallengeFileView{FileID: file.FileID, Name: file.Name})
				}
			}
			view.Snapshot = eventChallengeModel.OrderedFor(challenge.Snapshot, challenge.ID)
			// A theory task is read, not credited: it is worth nothing.
			if eventChallengeModel.IsTheorySnapshot(challenge.Snapshot) {
				view.Points = 0
			}
		}
		out = append(out, view)
	}
	return out
}

// fillFileSizes resolves every listed attachment size in one query; a
// missing media row leaves the size at 0.
func (u *EventUseCase) fillFileSizes(ctx context.Context, views []OwnChallengeView) error {
	ids := make([]uuid.UUID, 0)
	for _, view := range views {
		for _, file := range slices.Concat(view.Files, view.ContentFiles) {
			ids = append(ids, file.FileID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	sizes, err := u.teamChallenges.FileSizes(ctx, ids)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get attachment sizes").Err()
	}
	for i := range views {
		for j := range views[i].Files {
			views[i].Files[j].Size = sizes[views[i].Files[j].FileID]
		}
		for j := range views[i].ContentFiles {
			views[i].ContentFiles[j].Size = sizes[views[i].ContentFiles[j].FileID]
		}
	}
	return nil
}

func boardChallenge(views []OwnChallengeView, challengeID uuid.UUID) (OwnChallengeView, bool) {
	for _, view := range views {
		if view.EventChallengeID == challengeID {
			return view, true
		}
	}
	return OwnChallengeView{}, false
}

func (u *EventUseCase) streamBoardFile(ctx context.Context, views []OwnChallengeView, challengeID, fileID uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	view, found := boardChallenge(views, challengeID)
	if !found {
		return nil, mediaModel.File{}, mediaModel.ErrFileNotFound.Err()
	}
	for _, file := range slices.Concat(view.Files, view.ContentFiles) {
		if file.FileID != fileID {
			continue
		}
		if u.brandMedia == nil {
			return nil, mediaModel.File{}, mediaModel.ErrMediaStorageNotConfigured.Err()
		}
		return u.brandMedia.StreamFile(ctx, fileID)
	}
	return nil, mediaModel.File{}, mediaModel.ErrFileNotFound.Err()
}

// moderatorsBoardTeam resolves the moderators team for the board routes. It
// does not require infrastructure: the team also exists on events without
// it (created on demand here and by the stand engine).
func (u *EventUseCase) moderatorsBoardTeam(ctx context.Context, eventID uuid.UUID) (uuid.UUID, error) {
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return uuid.Nil, eventModel.ErrEventNotFound.Err()
		}
		return uuid.Nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	return u.resolveModeratorsTeam(ctx, e)
}

// resolveModeratorsTeam returns the hidden moderators team, creating it on
// demand (without a laboratory access sync unless infrastructure is allowed).
func (u *EventUseCase) resolveModeratorsTeam(ctx context.Context, e eventModel.Event) (uuid.UUID, error) {
	if err := u.ensureModeratorsTeam(ctx, e.ID, time.Now(), e.InfrastructureAllowed); err != nil {
		return uuid.Nil, err
	}
	team, err := u.stands.GetModeratorsTeam(ctx, e.ID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return uuid.Nil, eventStandModel.ErrStandModeratorsTeamUnavailable.Err()
		}
		return uuid.Nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get moderators team").Err()
	}
	return team.ID, nil
}

// resolveModeratorsTeamInTransaction preserves the caller's repository and
// unit of work through both creation and the subsequent identity read.
func (u *EventUseCase) resolveModeratorsTeamInTransaction(ctx context.Context, repo IRepository, e eventModel.Event) (uuid.UUID, error) {
	if err := u.ensureModeratorsTeamInTransaction(ctx, repo, e.ID, time.Now(), e.InfrastructureAllowed); err != nil {
		return uuid.Nil, err
	}
	team, err := eventStandRepo.New(repo).GetModeratorsTeam(ctx, e.ID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return uuid.Nil, eventStandModel.ErrStandModeratorsTeamUnavailable.Err()
		}
		return uuid.Nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get moderators team").Err()
	}
	return team.ID, nil
}
