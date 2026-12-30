package event

import (
	"context"
	"math"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/challengeAttemptRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/emailTemplateRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventActivityRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnswerFileRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventChallengeRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventContentRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventExerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventFormRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventJournalRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventLabObservationRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventLabRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventManagerRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventNotificationRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventPageGateRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventResultRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventStageRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventStandRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/inAppTemplateRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/labAccessSyncRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/labBindingRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/liveScreenRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/mailRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/participantRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/requestIdempotencyRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/scoreboardRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/signalRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/teamChallengeRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// The log of the organizer's actions (migration 0269). An entry is written in the transaction of the change it records, so the two
// commit or fail together. The repositories of this use case are bound to the pool and do not join a transaction through the
// context: a change that must commit with its entry writes with the repositories of the unit of work (a function that opens
// one gets them from it; inUnit hands out the use case bound to it), and the entry follows through the context (unitRepo).

const (
	// journalPageSize is the default and the largest page of the log.
	journalDefaultPage = 50
	journalMaxPage     = 200
)

// unitRepoKey carries, in the context of a unit of work, the repository bound to its transaction. The repositories of the
// use case itself are bound to the pool and do not join a transaction by context: what must commit together with a change is
// written with this one.
type unitRepoKey struct{}

// unitRepo is the repository of the unit of work the context belongs to; nil outside one.
func unitRepo(ctx context.Context) IRepository {
	repo, _ := ctx.Value(unitRepoKey{}).(IRepository)
	return repo
}

// journalUnitOfWorker is the unit of work of the use case: it hands out the same units as the one it wraps and puts the
// transaction's repository into their context (unitRepo).
type journalUnitOfWorker struct {
	inner postgres.IUnitOfWorker[IRepository]
}

func (w journalUnitOfWorker) UnitOfWork(ctx context.Context) (context.Context, IRepository, postgres.UoW, error) {
	txCtx, repo, unit, err := w.inner.UnitOfWork(ctx)
	if err != nil {
		return txCtx, repo, unit, err
	}
	return context.WithValue(txCtx, unitRepoKey{}, repo), repo, unit, nil
}

// withJournalUnit wraps a unit of work so that its context carries the transaction's repository; nil stays nil.
func withJournalUnit(inner postgres.IUnitOfWorker[IRepository]) postgres.IUnitOfWorker[IRepository] {
	if inner == nil {
		return nil
	}
	return journalUnitOfWorker{inner: inner}
}

// journalEntry writes one entry of the log. Inside a unit of work it joins the transaction; the actor is the signed-in person
// of the context (none for a change the platform made on its own) and the time is the moment of the call. A failure fails the
// change it belongs to.
func (u *EventUseCase) journalEntry(ctx context.Context, e eventJournalModel.Entry) error {
	if u.journal == nil {
		return nil
	}
	journal := u.journal
	if repo := unitRepo(ctx); repo != nil {
		journal = eventJournalRepo.New(repo)
	}
	if e.ID == uuid.Nil {
		id, err := uuid.NewV7()
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to write the event journal").Err()
		}
		e.ID = id
	}
	if e.At.IsZero() {
		e.At = time.Now().UTC()
	}
	if e.ActorID == uuid.Nil {
		if claims, ok := rbac.CurrentUserSessionFromContext(ctx); ok {
			e.ActorID = claims.UserID
		}
	}
	if err := journal.Append(ctx, e); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to write the event journal").Err()
	}
	return nil
}

// withTx is the use case with every repository bound to a transaction. It is what a change that must commit with its journal
// entry writes with; the entry joins the same transaction through the context.
func (u *EventUseCase) withTx(q IRepository) *EventUseCase {
	tx := *u
	tx.repo = q
	tx.userProfiles = q
	tx.events, tx.configs, tx.participants = eventRepo.New(q), eventConfigRepo.New(q), participantRepo.New(q)
	tx.users, tx.managers, tx.teams = userRepo.New(q), eventManagerRepo.New(q), eventTeamRepo.New(q)
	tx.eventExercises, tx.forms, tx.answerFiles = eventExerciseRepo.New(q), eventFormRepo.New(q), eventAnswerFileRepo.New(q)
	tx.eventChallenges, tx.content, tx.liveScreens = eventChallengeRepo.New(q), eventContentRepo.New(q), liveScreenRepo.New(q)
	tx.teamChallenges, tx.attempts, tx.idempotency = teamChallengeRepo.New(q), challengeAttemptRepo.New(q), requestIdempotencyRepo.New(q)
	tx.results, tx.scoreboard, tx.labBindings = eventResultRepo.New(q), scoreboardRepo.New(q), labBindingRepo.New(q)
	tx.labs, tx.observations, tx.labAccessSyncs = eventLabRepo.New(q), eventLabObservationRepo.New(q), labAccessSyncRepo.New(q)
	tx.labObservations, tx.stands, tx.stages = eventLabObservationRepo.New(q), eventStandRepo.New(q), eventStageRepo.New(q)
	tx.notificationDefaults, tx.emailTemplates = eventNotificationRepo.New(q), emailTemplateRepo.New(q)
	tx.inAppTemplates, tx.exercises, tx.mail = inAppTemplateRepo.New(q), exerciseRepo.New(q), mailRepo.New(q)
	tx.activity, tx.journal = eventActivityRepo.New(q), eventJournalRepo.New(q)
	tx.pageGates = eventPageGateRepo.New(q)
	tx.signals = signalRepo.New(q)
	return &tx
}

// journalAccepted logs an action whose work happens outside the database (a laboratory command): the entry is written once
// the laboratory accepted the request, in a transaction of its own. A failure to write it is logged, not returned: the
// command has been given and the organizer must not be told that it failed.
func (u *EventUseCase) journalAccepted(ctx context.Context, e eventJournalModel.Entry) {
	if err := u.inUnit(context.WithoutCancel(ctx), func(txCtx context.Context, tx *EventUseCase) error { return tx.journalEntry(txCtx, e) }); err != nil {
		log.Warn().Err(err).Stringer("event_id", e.EventID).Str("action", e.Action).Msg("event journal: the entry of an accepted action was not written")
	}
}

// inUnit runs fn in a unit of work, so a change and its journal entry commit together. fn gets the context of the
// transaction and the use case bound to it: a change writes with tx, not with u. A failure rolls everything back. Already in a
// unit of work, fn joins it. Without a unit of work (a unit test with no database) fn runs as it is.
func (u *EventUseCase) inUnit(ctx context.Context, fn func(ctx context.Context, tx *EventUseCase) error) error {
	if repo := unitRepo(ctx); repo != nil {
		return fn(ctx, u.withTx(repo))
	}
	if u.uow == nil {
		return fn(ctx, u)
	}
	txCtx, repo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if err = fn(txCtx, u.withTx(repo)); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to save the change").Err()
	}
	return nil
}

// JournalFilter narrows a read of the log; a zero value means no filter.
type JournalFilter struct {
	From, To   *time.Time
	Actions    []string
	ObjectType string
	ObjectID   uuid.UUID
	ActorIDs   []uuid.UUID
	// Search is a case-insensitive "contains" on what a row shows.
	Search      string
	OldestFirst bool
	// Page is the number of a numbered page, from 1; 0 reads by cursor.
	Page int
	// WithPeople: name the people of the page (a person's name is shown only to who may see participants).
	WithPeople bool
}

// JournalEntryView is one row of the log.
type JournalEntryView struct {
	ID          uuid.UUID
	At          time.Time
	ActorID     uuid.UUID
	ActorName   string
	Action      string
	ObjectType  string
	ObjectID    uuid.UUID
	ObjectLabel string
	Before      []byte
	After       []byte
	Reason      string
}

// JournalPage is a page of the log, newest first. NextCursor is the id to pass as the cursor of the next page; it is
// uuid.Nil on the last page.
type JournalPage struct {
	Items      []JournalEntryView
	NextCursor uuid.UUID
	// Total is how many entries the filters match; set on every numbered page and on the first page of a cursor read.
	Total *int64
	// Actors are the people who have acted in the event, by name, whatever the filters; given with Total.
	Actors []JournalActorView
	// Labels name the ids the page shows (teams, tasks, pages, stages, forms and, with WithPeople, people): the log keeps ids only.
	// An object that is gone, or a person the reader may not see, has none.
	Labels map[uuid.UUID]string
}

// ListEventJournal reads the log of one event.
func (u *EventUseCase) ListEventJournal(ctx context.Context, eventID uuid.UUID, f JournalFilter, cursor uuid.UUID, pageSize int) (JournalPage, error) {
	if _, err := u.events.GetByID(ctx, eventID); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return JournalPage{}, eventModel.ErrEventNotFound.Err()
		}
		return JournalPage{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	if pageSize <= 0 {
		pageSize = journalDefaultPage
	}
	if pageSize > journalMaxPage {
		pageSize = journalMaxPage
	}
	filter := eventJournalRepo.Filter{
		From: f.From, To: f.To, Actions: f.Actions, ObjectType: f.ObjectType, ObjectID: f.ObjectID, ActorIDs: f.ActorIDs,
		Search: f.Search, OldestFirst: f.OldestFirst, After: cursor,
	}
	if f.Page > 0 {
		filter.After, filter.Offset = uuid.Nil, int32((f.Page-1)*pageSize) //nolint:gosec // the handler bounds page and size
	}
	if f.Search != "" {
		named, err := u.journal.SearchNames(ctx, eventID, f.Search, f.WithPeople)
		if err != nil {
			return JournalPage{}, model.ErrPlatform.WithError(err).WithMessage("Failed to search the event journal").Err()
		}
		filter.NamedIDs = named
	}
	limit := pageSize
	if f.Page == 0 {
		limit++ // one more row says whether a next page follows
	}
	read := int32(journalDefaultPage)
	if limit > 0 && limit <= math.MaxInt32 {
		read = int32(limit)
	}
	rows, err := u.journal.List(ctx, eventID, filter, read)
	if err != nil {
		return JournalPage{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the event journal").Err()
	}
	page := JournalPage{Items: make([]JournalEntryView, 0, len(rows))}
	for i, row := range rows {
		if i == pageSize {
			page.NextCursor = rows[i-1].ID
			break
		}
		page.Items = append(page.Items, JournalEntryView{
			ID: row.ID, At: row.At, ActorID: row.ActorID, ActorName: row.ActorName, Action: row.Action, ObjectType: row.ObjectType,
			ObjectID: row.ObjectID, ObjectLabel: row.ObjectLabel, Before: row.Before, After: row.After, Reason: row.Reason,
		})
	}
	labels, err := u.journal.Labels(ctx, eventID, journalLabelIDs(page.Items), f.WithPeople)
	if err != nil {
		return JournalPage{}, model.ErrPlatform.WithError(err).WithMessage("Failed to name the objects of the event journal").Err()
	}
	page.Labels = labels
	if f.Page > 0 || cursor == uuid.Nil {
		total, err := u.journal.Count(ctx, eventID, filter)
		if err != nil {
			return JournalPage{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count the event journal").Err()
		}
		page.Total = &total
		actors, err := u.journal.Actors(ctx, eventID)
		if err != nil {
			return JournalPage{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the people of the event journal").Err()
		}
		for _, actor := range actors {
			page.Actors = append(page.Actors, JournalActorView(actor))
		}
	}
	return page, nil
}

// JournalActorView is a person who has acted in the event.
type JournalActorView struct {
	ID   uuid.UUID
	Name string
}

// cleanReason trims a reason a person typed and refuses one longer than the log keeps.
func cleanReason(reason string) (string, error) {
	reason = strings.TrimSpace(reason)
	if utf8.RuneCountInString(reason) > eventJournalModel.MaxReasonLength {
		return "", eventModel.ErrEventJournalReasonTooLong.Err()
	}
	return reason, nil
}
