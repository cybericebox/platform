package event

import (
	"context"
	"reflect"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnswerFileRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventFormRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/participantRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// ParticipantAnswersEdit is an organizer's change of a participant's ordinary answers.
type ParticipantAnswersEdit struct {
	// Answers are the changed questions with their new values; an empty value clears one.
	Answers map[string]any
	// Previous is what the organizer saw for those questions: a different stored value means somebody changed it since.
	Previous map[string]any
	// Unseen are the questions whose answers the organizer does not see: they cannot be changed.
	Unseen map[string]bool
}

// UpdateParticipantAnswers saves what an organizer who manages participants changed in a participant's ordinary
// answers, under the checks the participant's own edit passes. Staff-only answers have their own call; files stay the
// participant's. The journal names the questions, never the answers.
func (u *EventUseCase) UpdateParticipantAnswers(ctx context.Context, eventID, userID, actorID uuid.UUID, in ParticipantAnswersEdit) (map[string]any, error) {
	if u.uow == nil {
		return nil, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return nil, err
	}
	defer unit.Restore()
	forms := eventFormRepo.New(txRepo)
	latest, err := forms.Latest(txCtx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) || err == pgx.ErrNoRows {
			return nil, eventModel.ErrParticipantFormNotFound.Err()
		}
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get participant form").Err()
	}
	if _, err = participantRepo.New(txRepo).Get(txCtx, eventID, userID); err != nil {
		return nil, participantLookupError(err)
	}
	row, err := forms.LockLatestAnswerRow(txCtx, eventID, userID)
	found := err == nil
	if err != nil && !repositoryTools.IsObjectNotFoundError(err) && err != pgx.ErrNoRows {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get participant answers").Err()
	}
	erased, err := forms.ErasedRegistrationKeys(txCtx, eventID, []uuid.UUID{userID})
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get participant answers").Err()
	}

	blocks := map[string]eventContentModel.Block{}
	for _, block := range latest.Form.Document.Blocks {
		if block.Type == eventContentModel.BlockField {
			blocks[block.Key] = block
		}
	}
	merged := make(map[string]any, len(row.Values)+len(in.Answers))
	for key, value := range row.Values {
		merged[key] = value
	}
	var changed []string
	for key, value := range in.Answers {
		block, known := blocks[key]
		if !known || block.StaffOnly || block.Input == "file" || in.Unseen[key] || slices.Contains(erased[userID], key) {
			return nil, participantModel.ErrParticipantFieldNotEditable.WithDetail(participantModel.DetailField, key).WithPublicContext(participantModel.DetailField, key).Err()
		}
		stored := row.Values[key]
		if !sameAnswer(stored, in.Previous[key]) {
			return nil, participantModel.ErrParticipantAnswersChanged.WithDetail(participantModel.DetailField, key).WithPublicContext(participantModel.DetailField, key).Err()
		}
		if sameAnswer(stored, value) {
			continue
		}
		changed = append(changed, key)
		if emptyAnswer(value) {
			delete(merged, key)
		} else {
			merged[key] = value
		}
	}
	if len(changed) == 0 {
		return row.Values, nil
	}
	bound, err := bindAnswerFiles(txCtx, eventAnswerFileRepo.New(txRepo), eventID, eventFormModel.AnswerScopeParticipant, userID, userID, latest.Form, merged)
	if err != nil {
		return nil, err
	}
	if err = latest.Form.ValidateAnswersKeepingGaps(bound.values, row.Values); err != nil {
		return nil, participantAnswersError(err)
	}
	if err = latest.Form.CheckAnswers(bound.values, row.Values); err != nil {
		return nil, participantAnswersError(err)
	}
	if found {
		_, err = forms.UpdateAnswerValues(txCtx, eventID, userID, row.FormVersionID, bound.values)
	} else {
		_, err = forms.SaveAnswer(txCtx, eventFormRepo.Answer{EventID: eventID, UserID: userID, FormVersionID: latest.ID, Values: bound.values, SubmittedAt: time.Now().UTC()})
	}
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to save participant answers").Err()
	}
	if err = setParticipantFields(txCtx, forms, eventID, userID, latest.Form, bound.values); err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to update participant fields").Err()
	}
	slices.Sort(changed)
	questions := make([]string, 0, len(changed))
	for _, key := range changed {
		questions = append(questions, journalQuestion(blocks[key].Label))
	}
	if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, ActorID: actorID, Action: eventJournalModel.ActionParticipantAnswers,
		ObjectType: eventJournalModel.ObjectParticipant, ObjectID: userID, After: eventJournalModel.Facts{"fields": questions[:min(len(questions), 50)]}}); err != nil {
		return nil, err
	}
	if err = unit.Save(); err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to save participant answers").Err()
	}
	return bound.values, nil
}

// journalQuestion is a question's label as the journal can keep it: short and without anything like an address.
func journalQuestion(label string) string {
	label = strings.ReplaceAll(strings.TrimSpace(label), "@", " ")
	if utf8.RuneCountInString(label) > eventJournalModel.MaxFactLength {
		return string([]rune(label)[:eventJournalModel.MaxFactLength])
	}
	return label
}

// sameAnswer compares two answers as they come from JSON; every empty value is the same «no answer».
func sameAnswer(a, b any) bool {
	return emptyAnswer(a) && emptyAnswer(b) || reflect.DeepEqual(a, b)
}
