package event

import (
	"context"
	"sort"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventChallengeRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/teamChallengeRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	taskAccessModel "github.com/cybericebox/platform/backend/internal/model/taskAccess"
)

// bigTaskNamed says a big task may be named on a public screen with its number of questions: the rule of the board
// (taskAccess) for a team that has not finished anything, at the database clock of the read. A task of a part that has
// not begun, a spare one nobody opened, one that waits for the button or for its time is not told at all; a task that
// is open, or was open and closed on its own time, is.
func bigTaskNamed(question eventChallengeRepo.BigTaskQuestion, status eventModel.LifecycleStatus, started bool) bool {
	place := teamChallengeRepo.Place{OpenMode: question.OpenMode, OpenAt: question.OpenAt, CloseAt: question.CloseAt, OpenedAt: question.OpenedAt, AfterDone: true}
	if !taskAccessModel.ReadsBoard(status, started) {
		return false
	}
	// A part for chosen teams is nobody's business until it is over: its tasks and their number are not told to everybody.
	if question.StageChosen && question.Stage != eventModel.StagePhaseClosed {
		return false
	}
	return taskAccessModel.DecideBigTask(taskAccessModel.Facts{Event: status, Started: started, TeamPublished: true, Published: true, Stage: question.Stage,
		Placement: taskPlacement(place, question.At)}).QuestionsListed()
}

// attachBigTaskProgress adds to a snapshot the big tasks and, on every row, how many questions of each the team
// solved. The count is made from the whole timeline (the solves the reader may see), not from the page's chart
// timeline, so a row outside the chart still has its own numbers. A failed read only drops the columns.
func (u *EventUseCase) attachBigTaskProgress(ctx context.Context, eventID uuid.UUID, view *ResultsSnapshotView, timeline []EventScoreTimelineEntryView, vis participantVisibility, own *uuid.UUID, status eventModel.LifecycleStatus, started bool) {
	questions, err := u.eventChallenges.BigTaskQuestions(ctx, eventID)
	if err != nil {
		log.Warn().Err(err).Stringer("event_id", eventID).Msg("results: big task questions failed")
		return
	}
	// A solve without its question (the reader may not see which) cannot be counted: show nothing rather than zeros.
	for _, item := range timeline {
		if item.EventChallengeID == uuid.Nil {
			return
		}
	}
	tasks := make([]BigTaskResultView, 0)
	position := map[uuid.UUID]int{}
	owner := map[uuid.UUID]int{}
	for _, question := range questions {
		if !bigTaskNamed(question, status, started) {
			continue
		}
		index, ok := position[question.TaskID]
		if !ok {
			index = len(tasks)
			position[question.TaskID] = index
			tasks = append(tasks, BigTaskResultView{ID: question.TaskID, Name: question.TaskName})
		}
		tasks[index].Total++
		owner[question.ChallengeID] = index
	}
	if len(tasks) == 0 {
		return
	}
	type progress struct {
		done []int32
		last []time.Time
	}
	teams := map[uuid.UUID]*progress{}
	for _, item := range timeline {
		index, ok := owner[item.EventChallengeID]
		if !ok || !item.IsSolve() {
			continue
		}
		team := teams[item.EventTeamID]
		if team == nil {
			team = &progress{done: make([]int32, len(tasks)), last: make([]time.Time, len(tasks))}
			teams[item.EventTeamID] = team
		}
		team.done[index]++
		if item.SolvedAt.After(team.last[index]) {
			team.last[index] = item.SolvedAt
		}
	}
	// The team that solved the last question of a task first.
	type finish struct {
		team uuid.UUID
		at   time.Time
	}
	firsts := make([]*finish, len(tasks))
	ids := make([]uuid.UUID, 0, len(teams))
	for id := range teams {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(a, b int) bool { return ids[a].String() < ids[b].String() })
	for _, id := range ids {
		team := teams[id]
		for index := range tasks {
			if team.done[index] == tasks[index].Total && (firsts[index] == nil || team.last[index].Before(firsts[index].at)) {
				firsts[index] = &finish{team: id, at: team.last[index]}
			}
		}
	}
	for index := range tasks {
		if firsts[index] != nil {
			id := firsts[index].team
			tasks[index].FirstTeamID = &id
		}
	}
	rows := make([]ScoreboardEntryView, len(view.Scoreboard))
	copy(rows, view.Scoreboard)
	for i := range rows {
		rows[i].TaskDone = make([]int32, len(tasks))
		// The own team's solves are withheld from a reader who may not see its points.
		if own != nil && *own == rows[i].TeamID && !vis.ownPoints {
			continue
		}
		if team := teams[rows[i].TeamID]; team != nil {
			copy(rows[i].TaskDone, team.done)
		}
	}
	view.Scoreboard, view.BigTasks = rows, tasks
}
