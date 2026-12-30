package event

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/teamChallengeRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	coverModel "github.com/cybericebox/platform/backend/internal/model/cover"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	taskAccessModel "github.com/cybericebox/platform/backend/internal/model/taskAccess"
	"io"
	"slices"
)

// BigTaskAfterView is a big task the team has to finish before another one opens.
type BigTaskAfterView struct {
	ID   uuid.UUID
	Name string
}

// BigTaskView is a big task on the participant board. Its state and reason come from the one rule of task access and are
// never computed again. A task that is not open tells only what opens it: no story, no count of questions.
type BigTaskView struct {
	ID    uuid.UUID
	Name  string
	Order int32
	// Story is the rich text of the narrative; nil while the task is closed.
	Story json.RawMessage
	// StoryPlaceholders are the values of the lab the story names; filled like the placeholders of a task.
	StoryPlaceholders []exerciseModel.Placeholder
	// CoverFileID is the cover picture; the board gives its URL.
	CoverFileID *uuid.UUID
	// CoverURL is the address of the cover; nil when the task has none.
	CoverURL *string
	// Cover is the generated cover; nil while the task is closed, as the story is.
	Cover *coverModel.Cover
	// Tags are the tags of the module, given only when the event shows them; empty while the task is closed.
	Tags []string
	// moduleTags are the tags before the event's setting is asked: only the board that reads it may give them out.
	moduleTags []string
	// Files are the files of the whole module; empty while the task is closed.
	Files []ChallengeFileView
	// State is open | closed | over. Reason is "" | time | button | dependency | confirmation.
	State  string
	Reason string
	// OpensAt is set only for the reason "time"; ClosesAt whenever the task has a closing time.
	OpensAt  *time.Time
	ClosesAt *time.Time
	// After lists the big tasks it comes after that the team has not finished yet.
	After []BigTaskAfterView
	// Total and Solved count the questions; nil while the task is closed.
	Total  *int32
	Solved *int32
}

// bigTaskViews decides every big task of the team with the one rule and projects what the board may show.
func bigTaskViews(tasks []teamChallengeRepo.BigTaskOfTeam, access teamAccess, now time.Time) ([]BigTaskView, map[uuid.UUID]teamChallengeRepo.Place) {
	places := make(map[uuid.UUID]teamChallengeRepo.Place, len(tasks))
	out := make([]BigTaskView, 0, len(tasks))
	decide := func(task teamChallengeRepo.BigTaskOfTeam) taskAccessModel.BigTask {
		return taskAccessModel.DecideBigTask(taskAccessModel.Facts{Event: access.Status, Started: access.Started, TeamPublished: true, Published: true, Stage: task.Stage,
			Placement: taskPlacement(task.Place, now), Gates: access.Gates, Standing: access.Standing})
	}
	// The board names only what the team sees: a big task it waits for that is not on its board (it does not know it exists) is not named.
	listed := make(map[uuid.UUID]bool, len(tasks))
	for _, task := range tasks {
		listed[task.ID] = decide(task).Listed
	}
	for _, task := range tasks {
		places[task.ID] = task.Place
		decision := decide(task)
		if !decision.Listed {
			continue
		}
		view := BigTaskView{ID: task.ID, Name: task.Name, Order: task.SortOrder, State: string(decision.State), Reason: string(decision.Reason), ClosesAt: task.Place.CloseAt, After: []BigTaskAfterView{}}
		if decision.Reason == taskAccessModel.ReasonTime && decision.Cause == taskAccessModel.CauseNotOpen {
			view.OpensAt = task.Place.OpenAt
		}
		for _, after := range task.After {
			if !after.Finished && listed[after.ID] {
				view.After = append(view.After, BigTaskAfterView{ID: after.ID, Name: after.Name})
			}
		}
		view.CoverFileID = task.Narrative.CoverFileID
		if decision.State != taskAccessModel.BigTaskClosed {
			view.Cover = coverModel.Make(task.ModuleID, task.Name, task.Tags, task.Description)
			view.moduleTags = task.Tags
			view.Story = task.Narrative.Story
			view.StoryPlaceholders = task.Narrative.Placeholders
			view.Files = narrativeFiles(task.Narrative)
			total, solved := task.Total, task.Solved
			view.Total, view.Solved = &total, &solved
		}
		out = append(out, view)
	}
	return out, places
}

// showTags gives the open modules of a board their tags.
func showTags(tasks []BigTaskView) {
	for i := range tasks {
		tasks[i].Tags = tasks[i].moduleTags
	}
}

// narrativeFiles lists the files of a module for the board; sizes are filled by the caller.
func narrativeFiles(narrative exerciseModel.Narrative) []ChallengeFileView {
	files := make([]ChallengeFileView, 0, len(narrative.Files))
	for _, file := range narrative.Files {
		files = append(files, ChallengeFileView{FileID: file.FileID, Name: file.Name})
	}
	return files
}

// fillModuleFileSizes gives the files of the modules their sizes.
func (u *EventUseCase) fillModuleFileSizes(ctx context.Context, lists ...[]ChallengeFileView) error {
	var ids []uuid.UUID
	for _, files := range lists {
		for _, file := range files {
			ids = append(ids, file.FileID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	sizes, err := u.teamChallenges.FileSizes(ctx, ids)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get the sizes of the module files").Err()
	}
	for _, files := range lists {
		for i := range files {
			files[i].Size = sizes[files[i].FileID]
		}
	}
	return nil
}

// StreamOwnBigTaskFile opens a file of the whole module. The access is that of the files of a task: the board of the
// team is shown and the module is open to it; anything else answers as a missing file.
func (u *EventUseCase) StreamOwnBigTaskFile(ctx context.Context, eventID, userID, exerciseID, fileID uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	board, err := u.ownBoardAccess(ctx, eventID, userID, false)
	if err != nil {
		return nil, mediaModel.File{}, err
	}
	for _, task := range board.BigTasks {
		if task.ID != exerciseID || !slices.ContainsFunc(task.Files, func(file ChallengeFileView) bool { return file.FileID == fileID }) {
			continue
		}
		if u.brandMedia == nil {
			return nil, mediaModel.File{}, mediaModel.ErrMediaStorageNotConfigured.Err()
		}
		return u.brandMedia.StreamFile(ctx, fileID)
	}
	return nil, mediaModel.File{}, mediaModel.ErrFileNotFound.Err()
}

// BigTaskCoverURL is the address of a big task's cover: one relative path on the whole platform, the client knows the address
// of the API.
func BigTaskCoverURL(eventID, exerciseID uuid.UUID) string {
	return fmt.Sprintf("/api/events/%s/teams/exercises/%s/cover", eventID, exerciseID)
}

// StreamOwnBigTaskCover opens the cover of a big task the team has on its board. The cover is part of what the board
// says of a task that is not open yet, so it is served for every listed big task.
func (u *EventUseCase) StreamOwnBigTaskCover(ctx context.Context, eventID, userID, exerciseID uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	board, err := u.ownBoardAccess(ctx, eventID, userID, false)
	if err != nil {
		return nil, mediaModel.File{}, err
	}
	for _, task := range board.BigTasks {
		if task.ID == exerciseID && task.CoverFileID != nil {
			if u.brandMedia == nil {
				return nil, mediaModel.File{}, mediaModel.ErrMediaStorageNotConfigured.Err()
			}
			return u.brandMedia.StreamFile(ctx, *task.CoverFileID)
		}
	}
	return nil, mediaModel.File{}, mediaModel.ErrFileNotFound.Err()
}

// placeOf is the place of the big task of a question; a big task the board does not know has no place, which says nothing.
func placeOf(places map[uuid.UUID]teamChallengeRepo.Place, exerciseID uuid.UUID) teamChallengeRepo.Place {
	if place, found := places[exerciseID]; found {
		return place
	}
	return teamChallengeRepo.Place{AfterDone: true}
}
