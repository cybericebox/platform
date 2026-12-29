package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/challengeAttemptRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
)

// participantVisibility is what one reader may learn about solves and answers: the organizer's two settings
// (ResultsSettings), which bind participants and guests only. Staff, and the live screen opened by a staff link,
// always see everything.
type participantVisibility struct {
	solves eventConfigModel.SolvesVisibility
	team   eventConfigModel.TeamDetail
	// noTasks: the tasks are closed for this reader until they confirm or fill something: nothing tells of a single task.
	noTasks bool
}

// everything is the view of staff.
var everything = participantVisibility{solves: eventConfigModel.SolvesNames, team: eventConfigModel.TeamDetailNormal}

func visibilityOf(s eventConfigModel.ResultsSettings) participantVisibility {
	return participantVisibility{solves: s.SolvesVisibility.OrDefault(), team: eventConfigModel.TeamDetailFor(s.TeamDetail.ShowsLastAnswer())}
}

// visibility is the reader's: the settings for a participant or a guest, everything for staff and the live screen.
func (p resultsPolicy) visibility() participantVisibility {
	if p.seesHidden() {
		return everything
	}
	v := visibilityOf(p.cfg.Results)
	v.noTasks = p.tasksClosed
	return v
}

// namesTasks: the reader is told which task a solve was of.
func (v participantVisibility) namesTasks() bool { return v.solves.ShowsNames() && !v.noTasks }

// restrictsSolveChange: a team-challenge change tells who solved which task, so a reader who may not see that gets a
// plain reload instead.
func (v participantVisibility) restrictsSolveChange() bool {
	return !v.namesTasks()
}

// presentTimeline cuts the score timeline to what the reader may see: the chart keeps the points over time; which task
// they came from is not told when solves are not shown with names.
func (v participantVisibility) presentTimeline(timeline []EventScoreTimelineEntryView) []EventScoreTimelineEntryView {
	if v.namesTasks() {
		return timeline
	}
	out := make([]EventScoreTimelineEntryView, len(timeline))
	for i, item := range timeline {
		item.EventChallengeID, item.ChallengeName = uuid.Nil, ""
		out[i] = item
	}
	return out
}

// showsTaskProgress: how many questions a team solved in a big task tells which questions it solved, so a reader who
// may not see that gets no progress.
func (v participantVisibility) showsTaskProgress() bool {
	return v.namesTasks()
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
