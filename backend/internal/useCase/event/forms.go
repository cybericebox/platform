package event

import (
	"context"
	"github.com/jackc/pgx/v5"
	"strings"
	"time"

	"github.com/gofrs/uuid"

	eventFormRepo "github.com/cybericebox/platform/backend/internal/delivery/repository/eventFormRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

func (u *EventUseCase) CreateEventForm(ctx context.Context, eventID uuid.UUID, in CreateEventFormInput) (EventFormView, error) {
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return EventFormView{}, model.ErrPlatform.WithMessage("Event form title is required").Err()
	}
	form := eventFormModel.Form{Version: 1, Enabled: in.Enabled, Required: in.Required, Document: in.Document}
	if err := validateSurveyForm(form); err != nil {
		return EventFormView{}, err
	}
	now := time.Now().UTC()
	var created eventFormRepo.Form
	if err := u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
		var createErr error
		if created, createErr = tx.forms.CreateForm(txCtx, uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), eventID, title, form, now); createErr != nil {
			return model.ErrPlatform.WithError(createErr).WithMessage("Failed to create event form").Err()
		}
		return u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionFormCreated,
			ObjectType: eventJournalModel.ObjectForm, ObjectID: created.ID, ObjectLabel: title,
			After: eventJournalModel.Facts{"enabled": in.Enabled, "required": in.Required, "version": 1}})
	}); err != nil {
		return EventFormView{}, err
	}
	return toEventFormView(created), nil
}

func (u *EventUseCase) ListEventForms(ctx context.Context, eventID uuid.UUID) ([]EventFormView, error) {
	forms, err := u.forms.ListForms(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list event forms").Err()
	}
	waiting, err := u.forms.WaitingChecks(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to count the answers that wait for a check").Err()
	}
	out := make([]EventFormView, 0, len(forms))
	for _, form := range forms {
		view := toEventFormView(form)
		if w, ok := waiting[form.ID]; ok {
			since := w.Since
			view.WaitingChecks, view.WaitingSince = w.Count, &since
		}
		out = append(out, view)
	}
	return out, nil
}

func (u *EventUseCase) GetEventForm(ctx context.Context, eventID, formID uuid.UUID) (EventFormView, error) {
	form, err := u.forms.GetForm(ctx, eventID, formID)
	if err != nil {
		return EventFormView{}, err
	}
	return toEventFormView(form), nil
}

// GetOwnEventForm exposes only a form delivery owned by the participant. The
// delivery pins an immutable version, so a later moderator edit cannot change
// the document a participant was asked to complete.
func (u *EventUseCase) GetOwnEventForm(ctx context.Context, eventID, formID, userID uuid.UUID) (EventFormView, error) {
	delivery, err := u.forms.GetDelivery(ctx, eventID, formID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventFormView{}, participantModel.ErrEventFormNotFound.Err()
		}
		return EventFormView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event form delivery").Err()
	}
	form, err := u.forms.GetForm(ctx, eventID, formID)
	if err != nil {
		return EventFormView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event form").Err()
	}
	version, err := u.forms.GetVersion(ctx, eventID, delivery.FormVersionID)
	if err != nil {
		return EventFormView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get delivered event form version").Err()
	}
	view := toEventFormView(form)
	view.Enabled = version.Form.Enabled
	view.Required = version.Form.Required
	view.CurrentVersionID = version.ID
	view.Version = version.Form.Version
	view.Document = version.Form.Document
	view.SensitiveRetentionDays = sensitiveDays(version.Form.Document)
	if view.SensitiveAfterAcceptance, err = u.sensitiveFromAcceptance(ctx, eventID, view.SensitiveRetentionDays); err != nil {
		return EventFormView{}, err
	}
	return view, nil
}

// UpdateEventForm publishes a new immutable document version. Existing
// deliveries retain their prior version and answers remain interpretable.
func (u *EventUseCase) UpdateEventForm(ctx context.Context, eventID, formID uuid.UUID, in CreateEventFormInput) (EventFormView, error) {
	var view EventFormView
	err := u.inUnit(ctx, func(ctx context.Context, tx *EventUseCase) error {
		var updateErr error
		view, updateErr = tx.updateEventForm(ctx, eventID, formID, in)
		return updateErr
	})
	return view, err
}

func (u *EventUseCase) updateEventForm(ctx context.Context, eventID, formID uuid.UUID, in CreateEventFormInput) (EventFormView, error) {
	// The form is locked first: a version published now and a rule given now are checked against each other.
	if err := u.forms.LockForm(ctx, eventID, formID); err != nil {
		return EventFormView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the event form").Err()
	}
	current, err := u.forms.GetForm(ctx, eventID, formID)
	if err != nil {
		return EventFormView{}, err
	}
	if err = eventModel.CheckExpectedVersion(ctx, current.UpdatedAt); err != nil {
		return EventFormView{}, err
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return EventFormView{}, model.ErrPlatform.WithMessage("Event form title is required").Err()
	}
	next := eventFormModel.Form{Version: current.Current.Form.Version + 1, Enabled: in.Enabled, Required: in.Required, Document: in.Document}
	if err = validateSurveyForm(next); err != nil {
		return EventFormView{}, err
	}
	previous, err := u.forms.FormSensitiveKeys(ctx, formID)
	if err != nil {
		return EventFormView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the sensitive questions of the form").Err()
	}
	if err = eventFormModel.KeepSensitive(previous, next.Document); err != nil {
		return EventFormView{}, participantModel.ErrParticipantFormInvalid.WithMessage(err.Error()).Err()
	}
	if len(next.FileFields()) > 0 {
		assignments, listErr := u.forms.ListAssignments(ctx, eventID, formID)
		if listErr != nil {
			return EventFormView{}, model.ErrPlatform.WithError(listErr).WithMessage("Failed to list the assignments of the form").Err()
		}
		for _, assignment := range assignments {
			if err = eventFormModel.FileNeedsReview(next, assignment.Rule.Review); err != nil {
				return EventFormView{}, participantModel.ErrParticipantFormInvalid.WithMessage(err.Error()).Err()
			}
		}
	}
	now := time.Now().UTC()
	if err = u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
		if _, publishErr := tx.forms.PublishVersion(txCtx, eventFormRepo.Version{ID: uuid.Must(uuid.NewV7()), FormID: formID, EventID: eventID, Form: next, CreatedAt: now}, title); publishErr != nil {
			// Two people publishing the same form at once both read the same version: the second finds the number taken.
			if creator, ok := repositoryTools.UniqueViolationError(publishErr, eventModel.ErrEventModified); ok {
				return creator.Err()
			}
			return model.ErrPlatform.WithError(publishErr).WithMessage("Failed to version event form").Err()
		}
		return u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionFormUpdated,
			ObjectType: eventJournalModel.ObjectForm, ObjectID: formID, ObjectLabel: title,
			Before: eventJournalModel.Facts{"enabled": current.Enabled, "required": current.Required, "version": int(current.Current.Form.Version)},
			After:  eventJournalModel.Facts{"enabled": next.Enabled, "required": next.Required, "version": int(next.Version)}})
	}); err != nil {
		return EventFormView{}, err
	}
	return u.GetEventForm(ctx, eventID, formID)
}

// DeleteEventForm removes a form nobody has answered, with its versions, rules and deliveries. A form with an answer is
// kept (it can be switched off).
func (u *EventUseCase) DeleteEventForm(ctx context.Context, eventID, formID uuid.UUID) error {
	return u.inUnit(ctx, func(ctx context.Context, tx *EventUseCase) error {
		// Held against a version published or a rule given at the same moment.
		if err := tx.forms.LockForm(ctx, eventID, formID); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to lock the event form").Err()
		}
		current, err := tx.forms.GetForm(ctx, eventID, formID)
		if err != nil {
			if repositoryTools.IsObjectNotFoundError(err) {
				return participantModel.ErrEventFormNotFound.Err()
			}
			return model.ErrPlatform.WithError(err).WithMessage("Failed to get event form").Err()
		}
		deleted, err := tx.forms.DeleteForm(ctx, eventID, formID)
		if err != nil {
			// An answer written meanwhile holds its version: the database refuses.
			if repositoryTools.IsForeignKeyViolation(err) {
				return participantModel.ErrEventFormHasAnswers.Err()
			}
			return model.ErrPlatform.WithError(err).WithMessage("Failed to delete event form").Err()
		}
		if !deleted {
			return participantModel.ErrEventFormHasAnswers.Err()
		}
		return tx.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionFormDeleted,
			ObjectType: eventJournalModel.ObjectForm, ObjectID: formID, ObjectLabel: current.Title,
			Before: eventJournalModel.Facts{"enabled": current.Enabled, "required": current.Required, "version": int(current.Current.Form.Version)}})
	})
}

func (u *EventUseCase) ListEventFormAnswers(ctx context.Context, eventID, formID uuid.UUID) ([]EventFormAnswerView, error) {
	if _, err := u.forms.GetForm(ctx, eventID, formID); err != nil {
		return nil, err
	}
	answers, err := u.forms.ListAnswers(ctx, eventID, formID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list event form answers").Err()
	}
	result := make([]EventFormAnswerView, 0, len(answers))
	for _, answer := range answers {
		view := EventFormAnswerView{UserID: answer.UserID, Name: answer.Name, Email: answer.Email, FormVersionID: answer.FormVersionID, Version: answer.Version, Answers: answer.Values, ErasedAnswers: answer.ErasedKeys, Document: answer.Document, SubmittedAt: answer.SubmittedAt}
		if answer.TeamID != uuid.Nil {
			team := answer.TeamID
			view.TeamID = &team
		}
		result = append(result, view)
	}
	return result, nil
}

// Deliveries of a form come by pages: DefaultDeliveriesPage rows unless the caller asks for fewer or more, never more than
// MaxDeliveriesPage. A page of 500 is what the screen showed before the limit existed for events up to a few hundred people.
const (
	DefaultDeliveriesPage = 500
	MaxDeliveriesPage     = 1000
)

// DeliveryCursor is where the next page of deliveries starts.
type DeliveryCursor = eventFormRepo.DeliveryCursor

// EventFormDeliveriesPage is a page of the deliveries of a form; Next is the cursor of the following page, nil on the last one.
type EventFormDeliveriesPage struct {
	Items []EventFormDeliveryView
	Next  *eventFormRepo.DeliveryCursor
}

// ListEventFormDeliveries is the first page of the deliveries of a form (the way the list was read before it had pages).
func (u *EventUseCase) ListEventFormDeliveries(ctx context.Context, eventID, formID uuid.UUID) ([]EventFormDeliveryView, error) {
	page, err := u.ListEventFormDeliveriesPage(ctx, eventID, formID, nil, DefaultDeliveriesPage)
	return page.Items, err
}

// ListEventFormDeliveriesPage reads one page, oldest first, after a cursor (nil: from the start). A requirement of a team shows
// once per team on the page its first row falls on.
func (u *EventUseCase) ListEventFormDeliveriesPage(ctx context.Context, eventID, formID uuid.UUID, after *eventFormRepo.DeliveryCursor, limit int) (EventFormDeliveriesPage, error) {
	if limit <= 0 {
		limit = DefaultDeliveriesPage
	}
	limit = min(limit, MaxDeliveriesPage)
	if _, err := u.forms.GetForm(ctx, eventID, formID); err != nil {
		return EventFormDeliveriesPage{}, err
	}
	deliveries, err := u.forms.ListDeliveries(ctx, eventID, formID, after, limit+1)
	if err != nil {
		return EventFormDeliveriesPage{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event form deliveries").Err()
	}
	var next *eventFormRepo.DeliveryCursor
	if len(deliveries) > limit {
		deliveries = deliveries[:limit]
		last := deliveries[limit-1]
		next = &eventFormRepo.DeliveryCursor{CreatedAt: last.CreatedAt, UserID: last.UserID, FormVersionID: last.FormVersionID}
	}
	items, err := u.deliveryViews(ctx, eventID, formID, deliveries)
	return EventFormDeliveriesPage{Items: items, Next: next}, err
}

func (u *EventUseCase) deliveryViews(ctx context.Context, eventID, formID uuid.UUID, deliveries []eventFormRepo.Delivery) ([]EventFormDeliveryView, error) {
	assignments, err := u.forms.ListAssignments(ctx, eventID, formID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list the assignments of the form").Err()
	}
	deadlines := make(map[uuid.UUID]*time.Time, len(assignments))
	teamSubject := make(map[uuid.UUID]bool, len(assignments))
	for _, assignment := range assignments {
		deadlines[assignment.ID] = assignment.Rule.Deadline
		teamSubject[assignment.ID] = assignment.Rule.Subject.ForTeam()
	}
	teamOf := map[uuid.UUID]uuid.UUID{}
	for _, delivery := range deliveries {
		if teamSubject[delivery.AssignmentID] {
			candidates, cerr := u.forms.ListRecipientCandidates(ctx, eventID)
			if cerr != nil {
				return nil, model.ErrPlatform.WithError(cerr).WithMessage("Failed to list the teams of the deliveries").Err()
			}
			for _, candidate := range candidates {
				if candidate.TeamID != nil {
					teamOf[candidate.UserID] = *candidate.TeamID
				}
			}
			break
		}
	}
	now := time.Now().UTC()
	result := make([]EventFormDeliveryView, 0, len(deliveries))
	// A requirement of a team is one row per team: the delivery of the member who answered stands for it (the
	// first one while nobody has), so the reviewer sees the team once; Members is how many people it covers.
	type teamKey struct{ assignment, team uuid.UUID }
	grouped := map[teamKey]int{}
	for _, delivery := range deliveries {
		deadline := deadlines[delivery.AssignmentID]
		var teamID *uuid.UUID
		if team, ok := teamOf[delivery.UserID]; ok && teamSubject[delivery.AssignmentID] {
			teamID = &team
			key := teamKey{delivery.AssignmentID, team}
			if at, seen := grouped[key]; seen {
				result[at].Members++
				if delivery.AnsweredBy != nil && delivery.UserID == *delivery.AnsweredBy && result[at].UserID != *delivery.AnsweredBy {
					members := result[at].Members
					result[at] = toListedDeliveryView(delivery, deadline, teamID, now)
					result[at].Members = members
				}
				continue
			}
			grouped[key] = len(result)
		}
		view := toListedDeliveryView(delivery, deadline, teamID, now)
		if teamID != nil {
			view.Members = 1
		}
		result = append(result, view)
	}
	return result, nil
}

func toListedDeliveryView(delivery eventFormRepo.Delivery, deadline *time.Time, teamID *uuid.UUID, now time.Time) EventFormDeliveryView {
	return EventFormDeliveryView{TeamID: teamID, DeadlineAt: deadline, Overdue: eventFormModel.Overdue(deadline, delivery.State.Done(), now), FormVersionID: delivery.FormVersionID, UserID: delivery.UserID, AssignmentID: delivery.AssignmentID, Presentation: delivery.Presentation, Dismissible: delivery.Dismissible, Gates: delivery.Gates, CompletedAt: delivery.CompletedAt, CreatedAt: delivery.CreatedAt, AnsweredBy: delivery.AnsweredBy,
		State: delivery.State, SubmittedAt: delivery.SubmittedAt, ReviewedAt: delivery.ReviewedAt, WaivedAt: delivery.WaivedAt,
		ReviewedBy: delivery.ReviewedBy, WaivedBy: delivery.WaivedBy, ReturnReason: delivery.ReturnReason, WaiveReason: delivery.WaiveReason}
}

func (u *EventUseCase) AssignEventForm(ctx context.Context, eventID, formID uuid.UUID, in CreateEventFormAssignmentInput) error {
	return u.inUnit(ctx, func(ctx context.Context, tx *EventUseCase) error { return tx.assignEventForm(ctx, eventID, formID, in) })
}

func (u *EventUseCase) assignEventForm(ctx context.Context, eventID, formID uuid.UUID, in CreateEventFormAssignmentInput) error {
	// A refused rule is the client's mistake (a 4xx that names the field and the reason), never a failure of the platform.
	if err := in.Rule.Validate(); err != nil {
		return ruleRefused(err)
	}
	if err := u.forms.LockForm(ctx, eventID, formID); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to lock the event form").Err()
	}
	form, err := u.forms.GetForm(ctx, eventID, formID)
	if err != nil {
		return err
	}
	if err = u.checkAudienceNotSensitive(ctx, eventID, in.Rule.Audience); err != nil {
		return err
	}
	if err = eventFormModel.FileNeedsReview(form.Current.Form, in.Rule.Review); err != nil {
		return participantModel.ErrParticipantFormInvalid.WithMessage(err.Error()).Err()
	}
	blocks, err := u.blocksOnCreation(ctx, eventID, in.BlocksEnabled)
	if err != nil {
		return err
	}
	assignment, err := u.forms.CreateAssignment(ctx, eventFormRepo.Assignment{ID: uuid.Must(uuid.NewV7()), EventID: eventID, FormID: formID, Rule: in.Rule, BlocksEnabled: blocks}, in.IncludeFuture, in.Enabled, time.Now().UTC())
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to assign event form").Err()
	}
	if in.Rule.Trigger == eventFormModel.TriggerManual && in.Enabled {
		version, err := u.forms.LatestByFormID(ctx, formID)
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to resolve event form version for manual delivery").Err()
		}
		store := NewFormDeliveryRepositoryStore(u.forms, time.Now)
		if err = MaterializeFormDeliveries(ctx, store, eventID, FormDeliveryAssignment{ID: assignment.ID, FormVersionID: version.ID, Assignment: assignment.Rule}, nil); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to deliver event form").Err()
		}
		if err = u.forms.MarkAssignmentMaterialized(ctx, assignment.ID, time.Now().UTC()); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to record event form delivery snapshot").Err()
		}
	}
	delivered := 0
	if in.Enabled && (in.ForExisting == nil || *in.ForExisting) {
		count, deliverErr := u.deliverToThoseWhoPassed(ctx, eventID, assignment)
		if deliverErr != nil {
			return deliverErr
		}
		delivered = count
	}
	return u.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionFormAssigned,
		ObjectType: eventJournalModel.ObjectForm, ObjectID: formID,
		After: eventJournalModel.Facts{"trigger": string(in.Rule.Trigger), "enabled": in.Enabled, "include_future": in.IncludeFuture, "blocks": blocks, "for_existing": delivered}})
}

func (u *EventUseCase) ListPendingEventForms(ctx context.Context, eventID, userID uuid.UUID) ([]PendingEventFormView, error) {
	rows, err := u.forms.ListPendingDeliveries(ctx, eventID, userID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list pending event forms").Err()
	}
	out := make([]PendingEventFormView, 0, len(rows))
	for _, row := range rows {
		form := toEventFormView(row.Form)
		if form.SensitiveAfterAcceptance, err = u.sensitiveFromAcceptance(ctx, eventID, form.SensitiveRetentionDays); err != nil {
			return nil, err
		}
		out = append(out, PendingEventFormView{Form: form, FormVersionID: row.FormVersionID, Presentation: row.Presentation, Dismissible: row.Dismissible, Gates: row.Gates, CreatedAt: row.CreatedAt, State: row.State, ReturnReason: row.ReturnReason,
			DeadlineAt: row.Deadline, BlocksNow: eventFormModel.BlocksNow(row.BlocksEnabled, row.Deadline, row.AfterDeadline, time.Now().UTC()), Overdue: eventFormModel.Overdue(row.Deadline, false, time.Now().UTC())})
	}
	return out, nil
}

func (u *EventUseCase) SubmitEventFormResponse(ctx context.Context, eventID, formID, userID uuid.UUID, in SubmitEventFormResponseInput) error {
	return u.inUnit(ctx, func(ctx context.Context, tx *EventUseCase) error {
		return tx.submitEventFormResponse(ctx, eventID, formID, userID, in)
	})
}

// lockedDelivery reads the delivery of a person and takes the row locks of an answer or a decision on it (for a requirement
// of a team, the deliveries of the whole team, in the order of user_id), then reads it again: the state it returns is the one
// nobody else can change until the end of the transaction.
func (u *EventUseCase) lockedDelivery(ctx context.Context, eventID, formID, userID uuid.UUID) (eventFormRepo.Delivery, error) {
	delivery, err := u.forms.GetDelivery(ctx, eventID, formID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventFormRepo.Delivery{}, participantModel.ErrEventFormNotFoundForAnswer.Err()
		}
		return eventFormRepo.Delivery{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event form delivery").Err()
	}
	subject, err := u.forms.SubjectOf(ctx, delivery.AssignmentID)
	if err != nil {
		return eventFormRepo.Delivery{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read who the form is for").Err()
	}
	if err = u.forms.LockDeliveryGroup(ctx, eventID, delivery.AssignmentID, userID, subject.ForTeam()); err != nil {
		return eventFormRepo.Delivery{}, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the event form delivery").Err()
	}
	if delivery, err = u.forms.GetDelivery(ctx, eventID, formID, userID); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			// Withdrawn between the read and the lock (the rule was deleted).
			return eventFormRepo.Delivery{}, participantModel.ErrEventFormNotFoundForAnswer.Err()
		}
		return eventFormRepo.Delivery{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event form delivery").Err()
	}
	return delivery, nil
}

func (u *EventUseCase) submitEventFormResponse(ctx context.Context, eventID, formID, userID uuid.UUID, in SubmitEventFormResponseInput) error {
	delivery, err := u.lockedDelivery(ctx, eventID, formID, userID)
	if err != nil {
		return err
	}
	if live, liveErr := u.forms.AssignmentLive(ctx, delivery.AssignmentID); liveErr != nil || !live {
		// The rule was deleted: there is nothing to answer any more.
		if liveErr != nil {
			return model.ErrPlatform.WithError(liveErr).WithMessage("Failed to read the rule of the delivery").Err()
		}
		return participantModel.ErrEventFormNotFoundForAnswer.Err()
	}
	if delivery.FormVersionID != in.FormVersionID {
		return model.ErrPlatform.WithMessage("Event form version does not match its delivery").Err()
	}
	version, err := u.forms.GetVersion(ctx, eventID, in.FormVersionID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get delivered event form version").Err()
	}
	// A requirement of a team is answered for the team the person is in now: the answer and its files belong to that team.
	subject, err := u.forms.SubjectOf(ctx, delivery.AssignmentID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read who the form is for").Err()
	}
	answerTeam := uuid.Nil
	if subject.ForTeam() {
		if answerTeam, err = u.forms.UserTeam(ctx, eventID, userID); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to read the team of the person").Err()
		}
	}
	answerOwner := userID
	if answerTeam != uuid.Nil {
		answerOwner = answerTeam
	}
	bound, err := bindFormAnswerFiles(ctx, u.answerFiles, eventID, formID, userID, answerOwner, version.Form, in.Answers)
	if err != nil {
		return err
	}
	if err = version.Form.ValidateAnswers(bound.values); err != nil {
		return participantAnswersError(err)
	}
	previous, err := u.forms.Answer(ctx, eventID, userID, version.ID)
	if err != nil && !repositoryTools.IsObjectNotFoundError(err) && err != pgx.ErrNoRows {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event form response").Err()
	}
	if err = version.Form.CheckAnswers(bound.values, previous.Values); err != nil {
		return participantAnswersError(err)
	}
	review, err := u.forms.ReviewOf(ctx, delivery.AssignmentID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read how the form is checked").Err()
	}
	next, err := eventFormModel.OnSubmit(delivery.State, review)
	if err != nil {
		return participantModel.ErrEventFormAnswerLocked.Err()
	}
	now := time.Now().UTC()
	if _, err = u.forms.SaveAnswer(ctx, eventFormRepo.Answer{EventID: eventID, UserID: userID, FormVersionID: version.ID, Values: bound.values, SubmittedAt: now, TeamID: answerTeam}); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to save event form response").Err()
	}
	if err = bound.attach(ctx, u.answerFiles, eventID, eventFormModel.AnswerScopeForm, eventFormModel.FormAnswerOwner(formID, answerOwner)); err != nil {
		return err
	}
	var changed bool
	if next == eventFormModel.StateSubmitted {
		if changed, err = u.forms.Submit(ctx, version.ID, userID, now); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to hand the event form response in for a check").Err()
		}
	} else if changed, err = u.forms.CompleteDelivery(ctx, version.ID, userID, now); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to complete event form delivery").Err()
	}
	// An answer without a check may be corrected after it was accepted: nothing changes in the delivery then.
	if !changed && !(next == eventFormModel.StateAccepted && delivery.State == eventFormModel.StateAccepted) {
		// The delivery moved on between the read and the write: the answer is not kept (the transaction is rolled back).
		return participantModel.ErrEventFormAnswerLocked.Err()
	}
	if err = u.followTeam(ctx, delivery.AssignmentID, version.ID, userID); err != nil {
		return err
	}
	return u.settleSuperseded(ctx, version.ID, now)
}

// settleSuperseded lets go of the older versions of a form once a newer one is finished.
func (u *EventUseCase) settleSuperseded(ctx context.Context, versionID uuid.UUID, at time.Time) error {
	if err := u.forms.SettleSuperseded(ctx, versionID, at); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to finish the older versions of the form").Err()
	}
	return nil
}

// followTeam gives the other members of the team the state of the delivery of one member when the requirement is of a team as a
// whole: an answer or a decision on one delivery is the team's.
func (u *EventUseCase) followTeam(ctx context.Context, assignmentID, formVersionID, userID uuid.UUID) error {
	subject, err := u.forms.SubjectOf(ctx, assignmentID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read who the form is for").Err()
	}
	if !subject.ForTeam() {
		return nil
	}
	if err = u.forms.PropagateToTeam(ctx, formVersionID, userID); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to give the answer to the team").Err()
	}
	return nil
}

// ReviewAction is what an organizer does with the delivery of one person.
type ReviewAction string

const (
	ReviewAccept ReviewAction = "accept"
	ReviewReturn ReviewAction = "return"
	ReviewWaive  ReviewAction = "waive"
)

// ReviewEventFormDelivery accepts or returns an answer that waits for a check, or waives what a person has still to do.
// A return and a waiver need a reason; every decision is in the journal (who, whom, why). Nobody answers in the name of
// a person: the organizer can only let the person off.
func (u *EventUseCase) ReviewEventFormDelivery(ctx context.Context, eventID, formID, userID uuid.UUID, action ReviewAction, reason string, by uuid.UUID) (EventFormDeliveryView, error) {
	form, err := u.forms.GetForm(ctx, eventID, formID)
	if err != nil {
		return EventFormDeliveryView{}, err
	}
	var cleaned string
	if action == ReviewReturn || action == ReviewWaive {
		if cleaned, err = eventFormModel.CleanReason(reason); err != nil {
			return EventFormDeliveryView{}, participantModel.ErrEventFormReasonInvalid.Err()
		}
	}
	var view EventFormDeliveryView
	err = u.inUnit(ctx, func(ctx context.Context, tx *EventUseCase) error {
		delivery, getErr := tx.lockedDelivery(ctx, eventID, formID, userID)
		if getErr != nil {
			return getErr
		}
		now := time.Now().UTC()
		var (
			next          eventFormModel.State
			changed       bool
			journalAction string
			transitionErr error
		)
		switch action {
		case ReviewAccept:
			if next, transitionErr = eventFormModel.OnAccept(delivery.State); transitionErr == nil {
				changed, getErr = tx.forms.Accept(ctx, delivery.FormVersionID, userID, by, now)
			}
			journalAction = eventJournalModel.ActionRequirementAccepted
		case ReviewReturn:
			if next, transitionErr = eventFormModel.OnReturn(delivery.State); transitionErr == nil {
				changed, getErr = tx.forms.Return(ctx, delivery.FormVersionID, userID, by, now, cleaned)
			}
			journalAction = eventJournalModel.ActionRequirementReturned
		case ReviewWaive:
			if next, transitionErr = eventFormModel.OnWaive(delivery.State); transitionErr == nil {
				changed, getErr = tx.forms.Waive(ctx, delivery.FormVersionID, userID, by, now, cleaned)
			}
			journalAction = eventJournalModel.ActionRequirementWaived
		default:
			return participantModel.ErrEventFormReviewTransition.Err()
		}
		if transitionErr != nil || (getErr == nil && !changed) {
			return participantModel.ErrEventFormReviewTransition.Err()
		}
		if getErr != nil {
			return model.ErrPlatform.WithError(getErr).WithMessage("Failed to decide on the event form answer").Err()
		}
		if journalErr := tx.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: journalAction,
			ObjectType: eventJournalModel.ObjectForm, ObjectID: formID, ObjectLabel: form.Title,
			Before: eventJournalModel.Facts{"state": string(delivery.State)},
			After:  eventJournalModel.Facts{"state": string(next), "person": userID}, Reason: cleaned}); journalErr != nil {
			return journalErr
		}
		if followErr := tx.followTeam(ctx, delivery.AssignmentID, delivery.FormVersionID, userID); followErr != nil {
			return followErr
		}
		if next.Done() {
			if settleErr := tx.settleSuperseded(ctx, delivery.FormVersionID, now); settleErr != nil {
				return settleErr
			}
		}
		updated, readErr := tx.forms.GetDelivery(ctx, eventID, formID, userID)
		if readErr != nil {
			return model.ErrPlatform.WithError(readErr).WithMessage("Failed to read the event form delivery").Err()
		}
		view = toEventFormDeliveryView(updated)
		return nil
	})
	return view, err
}

func toEventFormDeliveryView(delivery eventFormRepo.Delivery) EventFormDeliveryView {
	return EventFormDeliveryView{FormVersionID: delivery.FormVersionID, UserID: delivery.UserID, AssignmentID: delivery.AssignmentID, Presentation: delivery.Presentation, Dismissible: delivery.Dismissible, Gates: delivery.Gates, CompletedAt: delivery.CompletedAt, CreatedAt: delivery.CreatedAt,
		State: delivery.State, SubmittedAt: delivery.SubmittedAt, ReviewedAt: delivery.ReviewedAt, WaivedAt: delivery.WaivedAt,
		ReviewedBy: delivery.ReviewedBy, WaivedBy: delivery.WaivedBy, ReturnReason: delivery.ReturnReason, WaiveReason: delivery.WaiveReason, AnsweredBy: delivery.AnsweredBy}
}

func toEventFormView(value eventFormRepo.Form) EventFormView {
	return EventFormView{HasAnswers: value.HasAnswers, ID: value.ID, EventID: value.EventID, Title: value.Title, Enabled: value.Enabled, Required: value.Required, CurrentVersionID: value.Current.ID, Version: value.Current.Form.Version, Document: value.Current.Form.Document, CreatedAt: value.CreatedAt, UpdatedAt: value.UpdatedAt,
		SensitiveRetentionDays: sensitiveDays(value.Current.Form.Document)}
}

// validateSurveyForm checks a form that is delivered: its file questions are all sensitive (deleted 30 days after the event).
func validateSurveyForm(form eventFormModel.Form) error {
	// A file is asked only as a sensitive question: a document with no deletion date is never collected.
	for key, field := range form.FileFields() {
		if !field.Sensitive {
			return participantModel.ErrParticipantFormInvalid.WithMessage("a file question of a form must be sensitive: " + key).Err()
		}
	}
	if err := form.Validate(); err != nil {
		return participantModel.ErrParticipantFormInvalid.WithMessage(err.Error()).Err()
	}
	return nil
}

// deliverToThoseWhoPassed gives a rule of a signal trigger (after the registration, the application, the approval) to the people
// who have passed that moment already: the signal fired for them before the rule existed and will not fire again. It answers how
// many people the rule was handed to (the audience can leave some out).
func (u *EventUseCase) deliverToThoseWhoPassed(ctx context.Context, eventID uuid.UUID, assignment eventFormRepo.Assignment) (int, error) {
	passed, err := u.forms.PassedSubjects(ctx, eventID, assignment.Rule.Trigger)
	if err != nil {
		return 0, model.ErrPlatform.WithError(err).WithMessage("Failed to list the people who have passed the moment of the rule").Err()
	}
	if len(passed) == 0 {
		return 0, nil
	}
	version, err := u.forms.LatestByFormID(ctx, assignment.FormID)
	if err != nil {
		return 0, model.ErrPlatform.WithError(err).WithMessage("Failed to resolve event form version for the people who passed").Err()
	}
	store := NewFormDeliveryRepositoryStore(u.forms, time.Now)
	delivery := FormDeliveryAssignment{ID: assignment.ID, FormVersionID: version.ID, Assignment: assignment.Rule}
	if assignment.Rule.Audience.Kind != eventFormModel.AudienceSignalSubject {
		// This audience does not depend on who passed: once is enough.
		if err = MaterializeFormDeliveries(ctx, store, eventID, delivery, nil); err != nil {
			return 0, model.ErrPlatform.WithError(err).WithMessage("Failed to deliver event form to the people who passed").Err()
		}
		return len(passed), nil
	}
	// The person of the signal is each of them; the teams are read once for all, not once for each person.
	recipients := passed
	if assignment.Rule.Subject.ForTeam() {
		if recipients, err = store.ExpandFormDeliveryToTeams(ctx, eventID, passed); err != nil {
			return 0, model.ErrPlatform.WithError(err).WithMessage("Failed to list the teams of the people who passed").Err()
		}
	}
	for _, person := range recipients {
		if err = store.CreateFormDelivery(ctx, delivery, person); err != nil {
			return 0, model.ErrPlatform.WithError(err).WithMessage("Failed to deliver event form to the people who passed").Err()
		}
	}
	return len(passed), nil
}
