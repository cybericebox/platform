package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/challengeAttemptRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
)

// participantVisibility is what one reader may learn about solves, points and answers: the organizer's four settings
// (ResultsSettings), which bind participants and guests only. Staff, and the live screen opened by a staff link,
// always see everything.
type participantVisibility struct {
	solves    eventConfigModel.SolvesVisibility
	ownPoints bool
	detail    eventConfigModel.ResultsDetail
	team      eventConfigModel.TeamDetail
}

// everything is the view of staff.
var everything = participantVisibility{solves: eventConfigModel.SolvesNames, ownPoints: true, detail: eventConfigModel.DetailFull, team: eventConfigModel.TeamDetailFull}

func visibilityOf(s eventConfigModel.ResultsSettings) participantVisibility {
	return participantVisibility{solves: s.SolvesVisibility.OrDefault(), ownPoints: s.ShowOwnPoints, detail: s.ResultsDetail.OrDefault(), team: s.TeamDetail.OrDefault()}
}

// visibility is the reader's: the settings for a participant or a guest, everything for staff and the live screen.
func (p resultsPolicy) visibility() participantVisibility {
	if p.manager {
		return everything
	}
	return visibilityOf(p.cfg.Results)
}

// restrictsSolveChange: a team-challenge change tells who solved which task, so a reader who may not see that gets a
// plain reload instead, and a reader who may not see the own total gets a reload for the own team's changes too.
func (v participantVisibility) restrictsSolveChange(own, changed *uuid.UUID) bool {
	return v.detail.Totals() || !v.solves.ShowsNames() || (!v.ownPoints && own != nil && changed != nil && *own == *changed)
}

// maskOwnEntry withholds the own team's total and place.
func (v participantVisibility) maskOwnEntry(entry ScoreboardEntryView) ScoreboardEntryView {
	if v.ownPoints {
		return entry
	}
	entry.Rank, entry.Points = 0, 0
	return entry
}

// presentSnapshot cuts a results snapshot to what the reader may see. rows and timeline are the already presented
// ones (the page settings applied).
func (v participantVisibility) presentSnapshot(rows []ScoreboardEntryView, timeline []EventScoreTimelineEntryView, own *uuid.UUID) ([]ScoreboardEntryView, []EventScoreTimelineEntryView) {
	if v == everything {
		return rows, timeline
	}
	outRows := make([]ScoreboardEntryView, len(rows))
	copy(outRows, rows)
	for i := range outRows {
		if v.detail.Totals() {
			outRows[i].Solved, outRows[i].LastSolveAt = 0, nil
		}
		if own != nil && outRows[i].TeamID == *own {
			outRows[i] = v.maskOwnEntry(outRows[i])
		}
	}
	if v.detail.Totals() {
		return outRows, []EventScoreTimelineEntryView{}
	}
	outTimeline := make([]EventScoreTimelineEntryView, 0, len(timeline))
	for _, item := range timeline {
		if !v.ownPoints && own != nil && item.EventTeamID == *own {
			continue
		}
		if !v.solves.ShowsNames() {
			// The chart keeps the points over time; which task they came from is not told.
			item.EventChallengeID, item.ChallengeName = uuid.Nil, ""
		}
		outTimeline = append(outTimeline, item)
	}
	return outRows, outTimeline
}

// showsTaskProgress: how many questions a team solved in a big task tells which questions it solved, so a reader who
// may not see that, or the totals, gets no progress.
func (v participantVisibility) showsTaskProgress() bool {
	return !v.detail.Totals() && v.solves.ShowsNames()
}

// fillSolveCounts sets the number of teams that solved each task, when the reader may see it (cutoff: the applied freeze).
func (u *EventUseCase) fillSolveCounts(ctx context.Context, eventID, teamID uuid.UUID, cutoff *time.Time, views []OwnChallengeView) error {
	counts, err := u.teamChallenges.SolveCounts(ctx, eventID, teamID, cutoff)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to count challenge solves").Err()
	}
	for i := range views {
		count := counts[views[i].EventChallengeID]
		views[i].SolveCount = &count
	}
	return nil
}

// applyTeamDetail cuts the own team's board to its detail level: the minimal level knows solved or not and the attempts
// left, nothing of who solved it, how many attempts were used or what was answered.
func (v participantVisibility) applyTeamDetail(views []OwnChallengeView) {
	if v.team.ShowsLastAnswer() {
		return
	}
	for i := range views {
		views[i].SolvedBy, views[i].AttemptsUsed, views[i].LastAnswer = nil, nil, nil
	}
}

// maxAttemptHistory caps the history of one task's answers.
const maxAttemptHistory = 100

// TeamAttemptView is one answer of the caller's own team to a task.
type TeamAttemptView struct {
	Answer  string
	Correct bool
	At      time.Time
	ByName  string
}

// TeamAttemptsPage is the history of the own team's answers to one task, newest first. Detail tells the caller what the
// event shows: below full the list is empty.
type TeamAttemptsPage struct {
	Items  []TeamAttemptView
	Detail eventConfigModel.TeamDetail
	// Truncated: older answers than the cap exist.
	Truncated bool
}

// ListOwnChallengeAttempts reads the history of the own team's answers to one task of its board (the full detail level
// only; it is loaded on demand, never with the board).
func (u *EventUseCase) ListOwnChallengeAttempts(ctx context.Context, eventID, userID, challengeID uuid.UUID) (TeamAttemptsPage, error) {
	teamID, views, err := u.ownBoard(ctx, eventID, userID, false)
	if err != nil {
		return TeamAttemptsPage{}, err
	}
	if _, found := boardChallenge(views, challengeID); !found {
		return TeamAttemptsPage{}, eventChallengeModel.ErrEventChallengeNotFound.Err()
	}
	policy, err := u.loadResultsPolicy(ctx, eventID, ResultsAccess{UserID: &userID})
	if err != nil {
		return TeamAttemptsPage{}, err
	}
	return u.teamAttempts(ctx, eventID, teamID, challengeID, policy.visibility().team)
}

func (u *EventUseCase) teamAttempts(ctx context.Context, eventID, teamID, challengeID uuid.UUID, detail eventConfigModel.TeamDetail) (TeamAttemptsPage, error) {
	page := TeamAttemptsPage{Items: []TeamAttemptView{}, Detail: detail.OrDefault()}
	if !detail.ShowsHistory() {
		return page, nil
	}
	rows, err := u.attempts.ListTeamChallengeAttempts(ctx, eventID, teamID, challengeID, maxAttemptHistory+1)
	if err != nil {
		return TeamAttemptsPage{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list team answers").Err()
	}
	if len(rows) > maxAttemptHistory {
		rows, page.Truncated = rows[:maxAttemptHistory], true
	}
	for _, row := range rows {
		page.Items = append(page.Items, TeamAttemptView{Answer: row.Answer, Correct: row.Correct, At: row.ReceivedAt, ByName: row.ParticipantName})
	}
	return page, nil
}

// fillLastAnswers sets the own team's newest answer on each task it answered.
func (u *EventUseCase) fillLastAnswers(ctx context.Context, eventID, teamID uuid.UUID, views []OwnChallengeView) error {
	answers, err := u.attempts.ListTeamLastAnswers(ctx, eventID, teamID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get last answers").Err()
	}
	for i := range views {
		if answer, found := answers[views[i].EventChallengeID]; found {
			views[i].LastAnswer = lastAnswerView(answer)
		}
	}
	return nil
}

func lastAnswerView(a challengeAttemptRepo.LastAnswer) *LastAnswerView {
	return &LastAnswerView{Answer: a.Answer, Correct: a.Correct, At: a.ReceivedAt, ByName: a.ParticipantName}
}

// SubmitExtras is what a participant's submit answer adds to the verdict.
type SubmitExtras struct {
	// LastAnswer is the own team's newest answer to the task (the one just given); nil when the event hides it.
	LastAnswer *LastAnswerView
	// FirstSolveShown: the event tells who solves what, so "you were first" may be said.
	FirstSolveShown bool
}

// GetSubmitExtras reads, after a submit, the settings-bound extras of the answer.
func (u *EventUseCase) GetSubmitExtras(ctx context.Context, eventID, userID, eventChallengeID uuid.UUID) (SubmitExtras, error) {
	policy, err := u.loadResultsPolicy(ctx, eventID, ResultsAccess{UserID: &userID})
	if err != nil {
		return SubmitExtras{}, err
	}
	vis := policy.visibility()
	out := SubmitExtras{FirstSolveShown: vis.solves.ShowsNames()}
	teamID := policy.ownTeam()
	if !vis.team.ShowsLastAnswer() || teamID == nil {
		return out, nil
	}
	answers, err := u.attempts.ListTeamLastAnswers(ctx, eventID, *teamID)
	if err != nil {
		return SubmitExtras{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get last answers").Err()
	}
	if answer, found := answers[eventChallengeID]; found {
		out.LastAnswer = lastAnswerView(answer)
	}
	return out, nil
}
