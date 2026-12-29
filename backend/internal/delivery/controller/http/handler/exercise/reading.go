package exercise

import (
	"encoding/json"
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// The tasks of one variant as a participant would read them: the text, the items of a choice and the names of the
// files. Built field by field, so nothing about the solution (answers, flags, checks, hints, notes, devices) can
// appear here whatever a task gains later.
type versionReadingResponse struct {
	VariantCount int
	Tasks        []taskReadingResponse
}

type taskReadingResponse struct {
	ID          uuid.UUID
	Name        string
	Difficulty  exerciseModel.Difficulty
	Description json.RawMessage
	// Texts are the text blocks of a theory task.
	Texts        []json.RawMessage
	Placeholders []exerciseModel.Placeholder
	// Options of a choice; Left and Right of a matching table.
	Options []string
	Left    []string
	Right   []string
	Files   []string
}

func toTaskReading(task exerciseModel.Task) taskReadingResponse {
	out := taskReadingResponse{ID: task.ID, Name: task.Name, Difficulty: task.Difficulty, Description: task.Description,
		Texts: []json.RawMessage{}, Placeholders: task.Placeholders, Options: []string{}, Left: []string{}, Right: []string{}, Files: []string{}}
	answer := eventChallengeModel.SnapshotAnswerFor(task)
	for _, item := range answer.Options {
		out.Options = append(out.Options, item.Text)
	}
	for _, item := range answer.Left {
		out.Left = append(out.Left, item.Text)
	}
	for _, item := range answer.Right {
		out.Right = append(out.Right, item.Text)
	}
	for _, file := range task.Attachments {
		out.Files = append(out.Files, file.Name)
	}
	for _, block := range task.Content {
		if len(block.Doc) > 0 {
			out.Texts = append(out.Texts, block.Doc)
		}
		if block.Name != "" {
			out.Files = append(out.Files, block.Name)
		}
	}
	return out
}

// readVersion godoc
// @Summary  The tasks of one variant of a version as a participant would read them
// @Description The same access as reading the version. No answers, flags, checks, hints or notes.
// @Tags     exercises
// @Produce  json
// @Param    id         path   string  true   "exercise ID"
// @Param    versionID  path   string  true   "version ID"
// @Param    variant    query  int     false  "variant index, 0 by default"
// @Success  200  {object}  response.Response{data=versionReadingResponse}
// @Failure  400  {object}  response.Response
// @Failure  403  {object}  response.Response
// @Router   /exercises/{id}/versions/{versionID}/reading [get]
func (h *Handler) readVersion(ctx *gin.Context) {
	v, ok := h.readableVersion(ctx)
	if !ok {
		return
	}
	variant, err := strconv.Atoi(ctx.DefaultQuery("variant", "0"))
	if err != nil || variant < 0 || variant >= len(v.Variants) {
		response.AbortWithError(ctx, exerciseModel.ErrExerciseVersionNotFound.Err())
		return
	}
	out := versionReadingResponse{VariantCount: len(v.Variants), Tasks: []taskReadingResponse{}}
	for _, task := range v.Variants[variant].Tasks {
		out.Tasks = append(out.Tasks, toTaskReading(task))
	}
	response.AbortWithData(ctx, out)
}
