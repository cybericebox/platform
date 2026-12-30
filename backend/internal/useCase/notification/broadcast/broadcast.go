// Package broadcastUseCase composes, sends and lists custom broadcasts. A
// broadcast goes out through the regular dispatch pipeline: every recipient is
// one dispatch (so it lands in the delivery journal) whose channels render the
// authored content instead of a stored template.
package broadcastUseCase

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/broadcastRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventJournalRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	jobsModel "github.com/cybericebox/platform/backend/internal/model/jobs"
	notificationModel "github.com/cybericebox/platform/backend/internal/model/notification"
	broadcastModel "github.com/cybericebox/platform/backend/internal/model/notification/broadcast"
	dispatchModel "github.com/cybericebox/platform/backend/internal/model/notification/dispatch"
	inboxModel "github.com/cybericebox/platform/backend/internal/model/notification/inbox"
	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
	notificationPayloads "github.com/cybericebox/platform/backend/internal/model/notification/types/payloads"
	"github.com/cybericebox/platform/backend/internal/useCase/notification/channels/render"
	"github.com/cybericebox/platform/backend/pkg/worker"
)

const (
	// chunkSize bounds the recipients one job run queues (River jobs time out
	// after a minute); the job queues itself again while recipients remain.
	chunkSize = 200
	// exportPage is the page size of a CSV export read.
	exportPage = 500
)

type (
	Repository interface {
		broadcastRepo.Queries
		broadcastRepo.TemplateQueries
		eventRepo.Queries
		eventJournalRepo.Queries
	}

	// Notifier is the dispatcher's enqueue side.
	Notifier interface {
		Notify(ctx context.Context, userID uuid.UUID, n notificationTypes.NotificationPayload, opts ...dispatchModel.NotifyOption) error
	}

	Dependencies struct {
		Repo         Repository
		UnitOfWorker postgres.IUnitOfWorker[Repository]
		Enqueuer     worker.IEnqueuer
		Notifier     Notifier
		// Enqueue queues one sender run (the River enqueuer in production).
		Enqueue func(ctx context.Context, args jobsModel.BroadcastSendArgs) error
		// EventDomain is the domain event sites live under (<tag>.<domain>).
		EventDomain string
		// Images checks the files an email body embeds against the broadcast's scope; nil admits no image.
		Images ImagePolicy
	}

	// ImagePolicy decides which uploaded files a broadcast body may embed.
	ImagePolicy interface {
		ValidateBroadcastBody(ctx context.Context, scopeEventID *uuid.UUID, actor uuid.UUID, body json.RawMessage) error
	}

	NotificationBroadcastUseCase struct {
		broadcasts   *broadcastRepo.Repository
		templates    *broadcastRepo.TemplateRepository
		events       *eventRepo.Repository
		notifier     Notifier
		enqueue      func(ctx context.Context, args jobsModel.BroadcastSendArgs) error
		domain       string
		images       ImagePolicy
		unitOfWorker postgres.IUnitOfWorker[Repository]
		enqueuer     worker.IEnqueuer
	}

	// SendInput is one broadcast to send. ScopeEventID nil is the platform.
	SendInput struct {
		ScopeEventID *uuid.UUID
		ActorID      uuid.UUID
		Content      broadcastModel.Content
		Audience     broadcastModel.Audience
	}
)

func NewNotificationBroadcastUseCase(deps Dependencies) *NotificationBroadcastUseCase {
	u := &NotificationBroadcastUseCase{
		broadcasts:   broadcastRepo.New(deps.Repo),
		templates:    broadcastRepo.NewTemplates(deps.Repo),
		events:       eventRepo.New(deps.Repo),
		notifier:     deps.Notifier,
		enqueue:      deps.Enqueue,
		domain:       deps.EventDomain,
		images:       deps.Images,
		unitOfWorker: deps.UnitOfWorker, enqueuer: deps.Enqueuer,
	}
	return u
}

// CountBroadcastAudience is the recipient count shown before sending.
func (u *NotificationBroadcastUseCase) CountBroadcastAudience(ctx context.Context, scopeEventID *uuid.UUID, a broadcastModel.Audience) (int, error) {
	if err := a.Validate(scopeEventID != nil); err != nil {
		return 0, err
	}
	if err := u.checkFilter(ctx, a); err != nil {
		return 0, err
	}
	recipients, err := u.broadcasts.Audience(ctx, scopeEventID, a)
	if err != nil {
		return 0, model.ErrPlatform.WithError(err).WithMessage("Failed to resolve the audience").Err()
	}
	return len(recipients), nil
}

// SendBroadcast validates the message, stores it and queues the sender. The
// recipients are dispatched by the sender job, not in the request.
func (u *NotificationBroadcastUseCase) SendBroadcast(ctx context.Context, in SendInput) (broadcastModel.Broadcast, error) {
	if err := in.Content.Validate(); err != nil {
		return broadcastModel.Broadcast{}, err
	}
	if err := in.Audience.Validate(in.ScopeEventID != nil); err != nil {
		return broadcastModel.Broadcast{}, err
	}
	if err := u.checkFilter(ctx, in.Audience); err != nil {
		return broadcastModel.Broadcast{}, err
	}
	if err := u.checkImages(ctx, in); err != nil {
		return broadcastModel.Broadcast{}, err
	}
	recipients, err := u.broadcasts.Audience(ctx, in.ScopeEventID, in.Audience)
	if err != nil {
		return broadcastModel.Broadcast{}, model.ErrPlatform.WithError(err).WithMessage("Failed to resolve the audience").Err()
	}
	if len(recipients) == 0 {
		return broadcastModel.Broadcast{}, notificationModel.ErrBroadcastNoRecipients.Err()
	}
	b := broadcastModel.Broadcast{
		ID:             uuid.Must(uuid.NewV7()),
		ScopeEventID:   in.ScopeEventID,
		CreatedBy:      &in.ActorID,
		Content:        in.Content,
		Audience:       in.Audience,
		RecipientCount: int32(len(recipients)),
		Status:         broadcastModel.StatusSending,
	}
	if u.unitOfWorker == nil {
		return broadcastModel.Broadcast{}, model.ErrPlatform.WithMessage("Broadcast transaction unavailable").Err()
	}
	queue, ok := u.enqueuer.(worker.TransactionalEnqueuer)
	if !ok {
		return broadcastModel.Broadcast{}, model.ErrPlatform.WithMessage("Transactional broadcast queue unavailable").Err()
	}
	txCtx, repo, unit, err := u.unitOfWorker.UnitOfWork(ctx)
	if err != nil {
		return broadcastModel.Broadcast{}, err
	}
	defer unit.Restore()
	tx, ok := postgres.TransactionFromContext(txCtx)
	if !ok {
		return broadcastModel.Broadcast{}, model.ErrPlatform.WithMessage("Broadcast transaction missing").Err()
	}
	if err := broadcastRepo.New(repo).Create(txCtx, b, emailImages(b.Content)...); err != nil {
		return broadcastModel.Broadcast{}, model.ErrPlatform.WithError(err).WithMessage("Failed to store broadcast").Err()
	}
	if err := queue.EnqueueTx(txCtx, tx, jobsModel.BroadcastSendArgs{BroadcastID: b.ID}); err != nil {
		return broadcastModel.Broadcast{}, model.ErrPlatform.WithError(err).WithMessage("Failed to queue broadcast").Err()
	}
	// A message of an event is an organiser's action: it goes into the event's log together with the message.
	if b.ScopeEventID != nil {
		if err := eventJournalRepo.New(repo).Append(txCtx, sentEntry(b, in.ActorID)); err != nil {
			return broadcastModel.Broadcast{}, model.ErrPlatform.WithError(err).WithMessage("Failed to write the event journal").Err()
		}
	}
	if err := unit.Save(); err != nil {
		return broadcastModel.Broadcast{}, err
	}

	// The broadcast is stored and queued: an error now would make its author send it again.
	if err := u.nameAudiences(ctx, &b); err != nil {
		log.Warn().Err(err).Str("broadcast", b.ID.String()).Msg("Failed to name the audience of a sent broadcast")
	}
	return b, nil
}

// sentEntry is the event journal row of a sent message: the channels and the number of people, never who they are.
func sentEntry(b broadcastModel.Broadcast, actorID uuid.UUID) eventJournalModel.Entry {
	channels := make([]string, 0, len(b.Content.Channels))
	for _, channel := range b.Content.Channels {
		channels = append(channels, string(channel))
	}
	return eventJournalModel.Entry{
		ID: uuid.Must(uuid.NewV7()), EventID: *b.ScopeEventID, At: time.Now().UTC(), ActorID: actorID,
		Action: eventJournalModel.ActionBroadcastSent, ObjectType: eventJournalModel.ObjectBroadcast, ObjectID: b.ID,
		After: eventJournalModel.Facts{"channels": channels, "recipients": b.RecipientCount},
	}
}

// emailImages are the uploaded files the email body of a message embeds; a message without the email channel embeds
// none, and its body is not checked.
func emailImages(c broadcastModel.Content) []uuid.UUID {
	if !c.HasChannel(notificationTypes.NotificationChannelEmail) {
		return nil
	}
	return render.ImageFileIDs(c.EmailBody)
}

// checkFilter refuses a filter that names an event, a group or a platform role that is not there.
func (u *NotificationBroadcastUseCase) checkFilter(ctx context.Context, a broadcastModel.Audience) error {
	if a.Kind != broadcastModel.KindFilter {
		return nil
	}
	live, err := u.broadcasts.NameAudiences(ctx, []*broadcastModel.Broadcast{{Audience: a}})
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to check the audience").Err()
	}
	missing := func(field, msg string) error {
		return notificationModel.ErrBroadcastInvalid.WithMessage(msg).WithPublicContext("field", field).Err()
	}
	for _, id := range a.EventIDs {
		if !live["event:"+id.String()] {
			return missing("EventIDs", "Event not found")
		}
	}
	for _, id := range a.GroupIDs {
		if !live["group:"+id.String()] {
			return missing("GroupIDs", "Group not found")
		}
	}
	for _, key := range a.Roles {
		if key != broadcastModel.RoleNone && !live["role:"+key] {
			return missing("Roles", "Unknown role")
		}
	}
	return nil
}

func (u *NotificationBroadcastUseCase) nameAudiences(ctx context.Context, items ...*broadcastModel.Broadcast) error {
	if _, err := u.broadcasts.NameAudiences(ctx, items); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to name the audience").Err()
	}
	return nil
}

func (u *NotificationBroadcastUseCase) named(ctx context.Context, items []broadcastModel.Broadcast) ([]broadcastModel.Broadcast, error) {
	refs := make([]*broadcastModel.Broadcast, len(items))
	for i := range items {
		refs[i] = &items[i]
	}
	return items, u.nameAudiences(ctx, refs...)
}

// checkImages requires the files of the email body to belong to the broadcast's scope.
func (u *NotificationBroadcastUseCase) checkImages(ctx context.Context, in SendInput) error {
	return u.checkContentImages(ctx, in.ScopeEventID, in.ActorID, in.Content)
}

func (u *NotificationBroadcastUseCase) checkContentImages(ctx context.Context, scopeEventID *uuid.UUID, actor uuid.UUID, c broadcastModel.Content) error {
	if len(emailImages(c)) == 0 {
		return nil
	}
	if u.images == nil {
		return notificationModel.ErrBroadcastInvalid.WithMessage("Images are not available").Err()
	}
	return u.images.ValidateBroadcastBody(ctx, scopeEventID, actor, c.EmailBody)
}

// ProcessBroadcast queues the next chunk of recipients that have no dispatch
// yet, paced by batch. It queues itself again while recipients remain and
// closes the broadcast when none do; re-running it after a failure never
// duplicates a message (one dispatch per recipient and broadcast).
func (u *NotificationBroadcastUseCase) ProcessBroadcast(ctx context.Context, args jobsModel.BroadcastSendArgs) error {
	b, err := u.broadcasts.Get(ctx, args.BroadcastID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil // deleted with its event: nothing to send
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to load the broadcast").Err()
	}
	if b.Status != broadcastModel.StatusSending {
		return nil
	}
	recipients, err := u.broadcasts.Audience(ctx, b.ScopeEventID, b.Audience)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to resolve the audience").Err()
	}
	queued, err := u.broadcasts.QueuedUserIDs(ctx, b.ID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to load the queued recipients").Err()
	}
	pending := make([]broadcastModel.Recipient, 0, len(recipients))
	for _, r := range recipients {
		if !queued[r.ID] {
			pending = append(pending, r)
		}
	}

	eventVars, err := u.eventVars(ctx, b.ScopeEventID)
	if err != nil {
		return err
	}
	role := inboxModel.RoleSubject
	if b.ScopeEventID != nil {
		role = inboxModel.RoleParticipant
	}
	channels := b.Content.Channels

	chunk := pending
	if len(chunk) > chunkSize {
		chunk = chunk[:chunkSize]
	}
	failed := 0
	var enqueueErrors []error
	// Queuing is cheap; the send rate is the SMTP transport's limit, enforced
	// where each message is sent.
	for _, r := range chunk {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		payload := notificationPayloads.BroadcastPayload{
			UserID: r.ID.String(), UserEmail: r.Email, UserFirstName: r.FirstName, UserLastName: r.LastName,
			UserName:  strings.TrimSpace(r.FirstName + " " + r.LastName),
			EventName: eventVars.name, EventTag: eventVars.tag, EventURL: eventVars.url,
		}
		opts := []dispatchModel.NotifyOption{
			dispatchModel.WithDispatchID(uuid.NewV5(b.ID, "broadcast/"+r.ID.String())),
			dispatchModel.WithOverrideChannels(channels...),
			dispatchModel.WithBroadcastID(b.ID),
			dispatchModel.WithInbox(inboxModel.NewMeta(string(notificationTypes.NotificationTypeBroadcast), role, "")),
		}
		if b.ScopeEventID != nil {
			opts = append(opts, dispatchModel.WithEventScope(*b.ScopeEventID))
		}
		if err = u.notifier.Notify(ctx, r.ID, payload, opts...); err != nil {
			failed++
			enqueueErrors = append(enqueueErrors, err)
			log.Error().Err(err).Str("broadcast", b.ID.String()).Str("user", r.ID.String()).Msg("broadcast recipient was not queued")
		}
	}

	remaining := len(pending) - len(chunk) + failed
	if remaining > 0 && failed < len(chunk) {
		// More recipients (or retryable failures) remain: continue in a new run.
		if err = u.enqueue(ctx, jobsModel.BroadcastSendArgs{BroadcastID: b.ID}); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to queue the next broadcast chunk").Err()
		}
		return nil
	}
	if failed > 0 {
		return errors.Join(enqueueErrors...)
	}
	status := broadcastModel.StatusDone
	if err = u.broadcasts.Finish(ctx, b.ID, status, int32(len(recipients))); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to close the broadcast").Err()
	}
	return nil
}

type eventVars struct{ name, tag, url string }

func (u *NotificationBroadcastUseCase) eventVars(ctx context.Context, eventID *uuid.UUID) (eventVars, error) {
	if eventID == nil {
		return eventVars{}, nil
	}
	e, err := u.events.GetByID(ctx, *eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventVars{}, nil
		}
		return eventVars{}, model.ErrPlatform.WithError(err).WithMessage("Failed to load the event").Err()
	}
	v := eventVars{name: e.Name, tag: e.Tag}
	if e.Tag != "" && u.domain != "" {
		v.url = "https://" + e.Tag + "." + u.domain + "/"
	}
	return v, nil
}

// ListBroadcasts is one history page. scope is "" (all), "platform" or an
// Event id.
func (u *NotificationBroadcastUseCase) ListBroadcasts(ctx context.Context, f broadcastModel.ListFilter) ([]broadcastModel.Broadcast, error) {
	f.Limit = clampLimit(f.Limit)
	items, err := u.broadcasts.List(ctx, f)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list broadcasts").Err()
	}
	return u.named(ctx, items)
}

// ListBroadcastsPage is the history in the page-number mode: one page behind the filter and the total.
func (u *NotificationBroadcastUseCase) ListBroadcastsPage(
	ctx context.Context,
	f broadcastModel.ListFilter,
) ([]broadcastModel.Broadcast, int64, error) {
	f.Limit, f.Cursor = clampLimit(f.Limit), ""
	items, err := u.broadcasts.List(ctx, f)
	if err != nil {
		return nil, 0, model.ErrPlatform.WithError(err).
			WithMessage("Failed to list broadcasts").
			Err()
	}
	total, err := u.broadcasts.Count(ctx, f)
	if err != nil {
		return nil, 0, model.ErrPlatform.WithError(err).
			WithMessage("Failed to count broadcasts").
			Err()
	}
	items, err = u.named(ctx, items)
	return items, total, err
}

// GetBroadcast loads one broadcast; expectedEventID (when not nil) hides a
// broadcast of another scope behind a plain not-found.
func (u *NotificationBroadcastUseCase) GetBroadcast(ctx context.Context, id uuid.UUID, scopeEventID *uuid.UUID) (broadcastModel.Broadcast, error) {
	b, err := u.broadcasts.Get(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return broadcastModel.Broadcast{}, notificationModel.ErrBroadcastNotFound.Err()
		}
		return broadcastModel.Broadcast{}, model.ErrPlatform.WithError(err).WithMessage("Failed to load the broadcast").Err()
	}
	if scopeEventID != nil && (b.ScopeEventID == nil || *b.ScopeEventID != *scopeEventID) {
		return broadcastModel.Broadcast{}, notificationModel.ErrBroadcastNotFound.Err()
	}
	return b, u.nameAudiences(ctx, &b)
}

// ListBroadcastDeliveries lists the recipients' outcomes, failures first, with the total
// for the same status filter (any of "error", "done", "waiting"; empty: all).
func (u *NotificationBroadcastUseCase) ListBroadcastDeliveries(
	ctx context.Context,
	id uuid.UUID,
	statuses []string,
	limit, offset int32,
) ([]broadcastModel.Delivery, int64, error) {
	if !validDeliveryStatuses(statuses) {
		return nil, 0, notificationModel.ErrBroadcastInvalid.WithMessage("Unknown delivery status").
			Err()
	}
	items, err := u.broadcasts.Deliveries(ctx, id, statuses, clampLimit(limit), offset)
	if err != nil {
		return nil, 0, model.ErrPlatform.WithError(err).
			WithMessage("Failed to list broadcast deliveries").
			Err()
	}
	total, err := u.broadcasts.CountDeliveries(ctx, id, statuses)
	if err != nil {
		return nil, 0, model.ErrPlatform.WithError(err).
			WithMessage("Failed to count broadcast deliveries").
			Err()
	}
	return items, total, nil
}

// ExportBroadcastDeliveries hands every delivery row matching the status filter to emit, page by page.
func (u *NotificationBroadcastUseCase) ExportBroadcastDeliveries(
	ctx context.Context,
	id uuid.UUID,
	statuses []string,
	emit func(broadcastModel.Delivery) error,
) error {
	if !validDeliveryStatuses(statuses) {
		return notificationModel.ErrBroadcastInvalid.WithMessage("Unknown delivery status").Err()
	}
	for offset := int32(0); ; offset += exportPage {
		items, err := u.broadcasts.Deliveries(ctx, id, statuses, exportPage, offset)
		if err != nil {
			return model.ErrPlatform.WithError(err).
				WithMessage("Failed to list broadcast deliveries").
				Err()
		}
		for _, d := range items {
			if err = emit(d); err != nil {
				return err
			}
		}
		if len(items) < exportPage {
			return nil
		}
	}
}

// CancelBroadcast stops a broadcast that is still being sent: no further recipients are queued.
// Recipients already queued still get their message. expectedEventID scopes the lookup like GetBroadcast.
func (u *NotificationBroadcastUseCase) CancelBroadcast(
	ctx context.Context,
	id uuid.UUID,
	scopeEventID *uuid.UUID,
) (broadcastModel.Broadcast, error) {
	if _, err := u.GetBroadcast(ctx, id, scopeEventID); err != nil {
		return broadcastModel.Broadcast{}, err
	}
	canceled, err := u.broadcasts.Cancel(ctx, id)
	if err != nil {
		return broadcastModel.Broadcast{}, model.ErrPlatform.WithError(err).
			WithMessage("Failed to cancel the broadcast").
			Err()
	}
	if !canceled {
		return broadcastModel.Broadcast{}, notificationModel.ErrBroadcastNotRunning.Err()
	}
	return u.GetBroadcast(ctx, id, scopeEventID)
}

func clampLimit(limit int32) int32 {
	if limit <= 0 {
		return 50
	}
	return min(limit, 100)
}

func validDeliveryStatuses(statuses []string) bool {
	return !slices.ContainsFunc(statuses, func(s string) bool { return !broadcastModel.ValidDeliveryStatus(s) })
}
