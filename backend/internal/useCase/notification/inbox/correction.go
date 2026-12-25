package inboxUseCase

import (
	"context"
	"fmt"
	"time"

	"github.com/gofrs/uuid"

	dispatchModel "github.com/cybericebox/platform/backend/internal/model/notification/dispatch"
	inboxModel "github.com/cybericebox/platform/backend/internal/model/notification/inbox"
)

// QuestionCorrection is a correction of a broken question and the people it is told to: the members of the teams
// whose own result changed or that had opened the withdrawn question.
type QuestionCorrection struct {
	EventID                       uuid.UUID
	EventName, EventTag, EventURL string
	TaskName                      string
	// CorrectionID names the correction: it is told once.
	CorrectionID uuid.UUID
	UserIDs      []uuid.UUID
	At           time.Time
}

// QuestionCorrected sends one neutral message to every person of the correction. A correction already told is not told
// again.
func (r *RequestRouter) QuestionCorrected(ctx context.Context, c QuestionCorrection) error {
	ref := inboxModel.QuestionCorrectionRef(c.CorrectionID)
	sent, err := r.inbox.SubjectExists(ctx, ref)
	if err != nil {
		return fmt.Errorf("inbox requests: check the correction message: %w", err)
	}
	if sent || len(c.UserIDs) == 0 {
		return nil
	}
	vars := map[string]any{"scope_event_id": c.EventID.String(), "event_tag": c.EventTag, "event_name": c.EventName, "event_url": c.EventURL, "task_name": c.TaskName}
	meta := inboxModel.NewMeta(inboxModel.TypeQuestionCorrected, inboxModel.RoleParticipant, ref).Raised(c.At)
	return r.fanOut(ctx, c.UserIDs, inboxModel.TypeQuestionCorrected, vars, meta, dispatchModel.WithEventScope(c.EventID))
}
