// Package eventRepo is the repository for the platform Event aggregate: it
// accepts/returns whole domain entities and keeps all pgtype/sqlc mapping out
// of the business layer.
//
// Narrow queries deliberately NOT wrapped here:
//   - ListEventsCursor / CountEvents — query-side list shapes.
package eventRepo

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
)

// Queries is the narrow slice of the sqlc Querier this repository needs.
type Queries interface {
	CreateEvent(ctx context.Context, arg postgres.CreateEventParams) (postgres.Event, error)
	GetEventByID(ctx context.Context, id uuid.UUID) (postgres.Event, error)
	LockEventForTeamChange(ctx context.Context, id uuid.UUID) (uuid.UUID, error)
	UpdateEvent(ctx context.Context, arg postgres.UpdateEventParams) (int64, error)
	ArchiveEvent(ctx context.Context, arg postgres.ArchiveEventParams) (int64, error)
	RestoreEvent(ctx context.Context, arg postgres.RestoreEventParams) (int64, error)
	SaveEventArchiveSnapshot(ctx context.Context, arg postgres.SaveEventArchiveSnapshotParams) error
	GetEventArchiveSnapshot(ctx context.Context, eventID uuid.UUID) (postgres.EventArchiveSnapshot, error)
	DeleteEventArchiveSnapshot(ctx context.Context, eventID uuid.UUID) error
	UpdateEventInfrastructure(ctx context.Context, arg postgres.UpdateEventInfrastructureParams) (int64, error)
	UpdateEventLifecycle(ctx context.Context, arg postgres.UpdateEventLifecycleParams) (int64, error)
	ListPublicationGateCandidates(ctx context.Context, arg postgres.ListPublicationGateCandidatesParams) ([]uuid.UUID, error)
	SetEventPublicationHold(ctx context.Context, arg postgres.SetEventPublicationHoldParams) (int64, error)
	HoldCopiedEventPublication(ctx context.Context, arg postgres.HoldCopiedEventPublicationParams) error
	ConfirmCopiedEventSchedule(ctx context.Context, id uuid.UUID) error
	GetEventClock(ctx context.Context) (time.Time, error)
	TryLockEventAnswersShared(ctx context.Context, eventID uuid.UUID) (bool, error)
	LockEventFinish(ctx context.Context, eventID uuid.UUID) error
	GetEventRunRevision(ctx context.Context, id uuid.UUID) (postgres.GetEventRunRevisionRow, error)
	GetEventRunRevisionForParticipants(ctx context.Context, id uuid.UUID) (postgres.GetEventRunRevisionForParticipantsRow, error)
	UpdateEventPublicName(ctx context.Context, arg postgres.UpdateEventPublicNameParams) (int64, error)
	UpdateEventScoringProfile(ctx context.Context, arg postgres.UpdateEventScoringProfileParams) (int64, error)
	DeleteEvent(ctx context.Context, id uuid.UUID) (int64, error)
	GetLiveEventByTag(ctx context.Context, arg postgres.GetLiveEventByTagParams) (postgres.Event, error)
	GetPendingEventByTag(ctx context.Context, arg postgres.GetPendingEventByTagParams) (postgres.Event, error)
	ResolveEventSite(ctx context.Context, arg postgres.ResolveEventSiteParams) (postgres.ResolveEventSiteRow, error)
	ListEventsDueForScoringPopulation(ctx context.Context, now time.Time) ([]postgres.ListEventsDueForScoringPopulationRow, error)
	InsertEventScoringPopulation(ctx context.Context, arg postgres.InsertEventScoringPopulationParams) (postgres.EventScoringPopulation, error)
	CountLiveEventsWithTag(ctx context.Context, arg postgres.CountLiveEventsWithTagParams) (int64, error)
	ListEventsCursor(ctx context.Context, arg postgres.ListEventsCursorParams) ([]postgres.Event, error)
	ListEventsPage(ctx context.Context, arg postgres.ListEventsPageParams) ([]postgres.Event, error)
	CountEventsPage(ctx context.Context, arg postgres.CountEventsPageParams) (int64, error)
	CountEventsFacet(
		ctx context.Context,
		arg postgres.CountEventsFacetParams,
	) ([]postgres.CountEventsFacetRow, error)
	ListEventOrganizers(ctx context.Context) ([]postgres.ListEventOrganizersRow, error)
	ListEventCounts(
		ctx context.Context,
		eventIds []uuid.UUID,
	) ([]postgres.ListEventCountsRow, error)
	CountEvents(ctx context.Context, arg postgres.CountEventsParams) (int64, error)
	ListEventScheduleChanges(
		ctx context.Context,
		eventID uuid.UUID,
	) ([]postgres.ListEventScheduleChangesRow, error)
}

func (r *Repository) ListDueForScoringPopulation(ctx context.Context, now time.Time) ([]postgres.ListEventsDueForScoringPopulationRow, error) {
	return r.q.ListEventsDueForScoringPopulation(ctx, now)
}

func (r *Repository) CaptureScoringPopulation(ctx context.Context, eventID uuid.UUID, unitsCount int32, capturedAt time.Time) (postgres.EventScoringPopulation, error) {
	return r.q.InsertEventScoringPopulation(ctx, postgres.InsertEventScoringPopulationParams{EventID: eventID, UnitsCount: unitsCount, CapturedAt: capturedAt})
}

// ListParams is the keyset-page query for the events list, in domain terms.
type ListParams struct {
	Search          string
	CursorCreatedAt time.Time
	CursorID        uuid.UUID
	Limit           int32
	// Only, when not nil, keeps these events.
	Only []uuid.UUID
}

type PageParams struct {
	Search string
	// Statuses and OrganizerIDs: any of them; empty does not filter.
	Statuses []string
	SortBy   string
	SortDir  string
	Now      time.Time
	Limit    int32
	Offset   int32
	// StartFrom / StartTo bound the event start (to is exclusive); OrganizerIDs keeps the events these users manage;
	// Infrastructure is "", "true" or "false".
	StartFrom, StartTo *time.Time
	OrganizerIDs       []uuid.UUID
	Infrastructure     string
	// NeedsReservation "true" keeps the events that run stands, have not finished and have no active reservation.
	NeedsReservation string
	// Only, when not nil, keeps these events.
	Only []uuid.UUID
}

type Repository struct {
	q Queries
}

func New(q Queries) *Repository {
	return &Repository{q: q}
}

// CountOverlappingWithTag checks half-open platform availability windows,
// optionally excluding one id (self, on update).
func (r *Repository) CountOverlappingWithTag(ctx context.Context, tag string, availableFrom, archiveAt time.Time, excludeID uuid.UUID) (int64, error) {
	return r.q.CountLiveEventsWithTag(ctx, postgres.CountLiveEventsWithTagParams{Tag: tag, AvailableFrom: availableFrom, ArchiveAt: optionalPGTime(archiveAt), ExcludeID: excludeID})
}

// ListCursor returns a keyset page of events as domain entities.
func (r *Repository) ListCursor(ctx context.Context, p ListParams) ([]eventModel.Event, error) {
	rows, err := r.q.ListEventsCursor(ctx, postgres.ListEventsCursorParams{
		Search:          p.Search,
		CursorCreatedAt: p.CursorCreatedAt,
		CursorID:        p.CursorID,
		LimitVal:        p.Limit,
		Narrowed:        p.Only != nil,
		OnlyIds:         p.Only,
	})
	if err != nil {
		return nil, err
	}
	out := make([]eventModel.Event, 0, len(rows))
	for _, row := range rows {
		out = append(out, ToDomain(row))
	}
	return out, nil
}

func (r *Repository) ListPage(ctx context.Context, p PageParams) ([]eventModel.Event, error) {
	rows, err := r.q.ListEventsPage(ctx, postgres.ListEventsPageParams{
		Search:           p.Search,
		Statuses:         p.Statuses,
		SortBy:           p.SortBy,
		SortDir:          p.SortDir,
		Now:              p.Now,
		LimitVal:         p.Limit,
		OffsetVal:        p.Offset,
		StartFrom:        optionalTimestamptz(p.StartFrom),
		StartTo:          optionalTimestamptz(p.StartTo),
		OrganizerIds:     p.OrganizerIDs,
		Infrastructure:   p.Infrastructure,
		NeedsReservation: p.NeedsReservation,
		Narrowed:         p.Only != nil,
		OnlyIds:          p.Only,
	})
	if err != nil {
		return nil, err
	}
	out := make([]eventModel.Event, 0, len(rows))
	for _, row := range rows {
		out = append(out, ToDomain(row))
	}
	return out, nil
}

func (r *Repository) CountPage(ctx context.Context, p PageParams) (int64, error) {
	return r.q.CountEventsPage(ctx, postgres.CountEventsPageParams{
		Narrowed:         p.Only != nil,
		OnlyIds:          p.Only,
		Search:           p.Search,
		Statuses:         p.Statuses,
		Now:              p.Now,
		StartFrom:        optionalTimestamptz(p.StartFrom),
		StartTo:          optionalTimestamptz(p.StartTo),
		OrganizerIds:     p.OrganizerIDs,
		Infrastructure:   p.Infrastructure,
		NeedsReservation: p.NeedsReservation,
	})
}

func optionalTimestamptz(t *time.Time) pgtype.Timestamptz {
	if t == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *t, Valid: true}
}

// Counts are the counters of one event in the admin table.
type Counts struct {
	Participants, Teams, StandsReady, StandsTotal int64
}

// CountsOf reads the counters of many events at once (one query).
func (r *Repository) CountsOf(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]Counts, error) {
	out := make(map[uuid.UUID]Counts, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := r.q.ListEventCounts(ctx, ids)
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		out[row.EventID] = Counts{
			Participants: row.Participants,
			Teams:        row.Teams,
			StandsReady:  row.StandsReady,
			StandsTotal:  row.StandsTotal,
		}
	}
	return out, nil
}

// Count returns the number of events matching the search filter.
func (r *Repository) Count(ctx context.Context, search string, only []uuid.UUID) (int64, error) {
	return r.q.CountEvents(ctx, postgres.CountEventsParams{Search: search, Narrowed: only != nil, OnlyIds: only})
}

func (r *Repository) Create(ctx context.Context, e eventModel.Event) (eventModel.Event, error) {
	row, err := r.q.CreateEvent(ctx, postgres.CreateEventParams{
		ID:            e.ID,
		Tag:           e.Tag,
		Name:          e.Name,
		InternalName:  e.InternalName,
		AvailableFrom: e.AvailableFrom,
		ArchiveAt:     optionalPGTime(e.ArchiveAt),
		CreatedAt:     e.CreatedAt,
		CreatedBy:     e.CreatedBy,
		UpdatedAt:     pgtype.Timestamptz{Time: e.UpdatedAt, Valid: true},
		UpdatedBy:     e.UpdatedBy,
		// Set here and by UpdateInfrastructure: UpdateEvent never sets the column.
		InfrastructureAllowed: e.InfrastructureAllowed,
	})
	if err != nil {
		return eventModel.Event{}, err
	}
	return ToDomain(row), nil
}

func (r *Repository) GetByID(ctx context.Context, id uuid.UUID) (eventModel.Event, error) {
	row, err := r.q.GetEventByID(ctx, id)
	if err != nil {
		return eventModel.Event{}, err
	}
	return ToDomain(row), nil
}

func (r *Repository) LockForTeamChange(ctx context.Context, id uuid.UUID) error {
	_, err := r.q.LockEventForTeamChange(ctx, id)
	return err
}

// Update writes the mutable columns in one statement guarded by the optimistic
// lock (created_at/created_by are immutable and excluded).
func (r *Repository) Update(ctx context.Context, e eventModel.Event, expectedUpdatedAt time.Time) (int64, error) {
	return r.q.UpdateEvent(ctx, postgres.UpdateEventParams{
		ID:                e.ID,
		Tag:               e.Tag,
		InternalName:      e.InternalName,
		AvailableFrom:     e.AvailableFrom,
		ArchiveAt:         optionalPGTime(e.ArchiveAt),
		UpdatedAt:         pgtype.Timestamptz{Time: e.UpdatedAt, Valid: true},
		UpdatedBy:         e.UpdatedBy,
		ExpectedUpdatedAt: pgtype.Timestamptz{Time: expectedUpdatedAt, Valid: true},
	})
}

func (r *Repository) UpdatePublicName(ctx context.Context, e eventModel.Event, expectedUpdatedAt time.Time) (int64, error) {
	return r.q.UpdateEventPublicName(ctx, postgres.UpdateEventPublicNameParams{
		ID: e.ID, Name: e.Name,
		UpdatedAt: pgtype.Timestamptz{Time: e.UpdatedAt, Valid: true}, UpdatedBy: e.UpdatedBy,
		ExpectedUpdatedAt: pgtype.Timestamptz{Time: expectedUpdatedAt, Valid: true},
	})
}

// Archive persists the legacy archive time and the canonical withdrawn
// lifecycle as one optimistic-lock update, retaining the original start date.
func (r *Repository) Archive(ctx context.Context, e eventModel.Event, expectedUpdatedAt time.Time) (int64, error) {
	return r.q.ArchiveEvent(ctx, postgres.ArchiveEventParams{
		ID: e.ID, ArchiveAt: e.ArchiveAt,
		PublishAt: e.Lifecycle.PublishAt, StartAt: e.Lifecycle.StartAt,
		FinishAt: *e.Lifecycle.FinishAt, WithdrawAt: *e.Lifecycle.WithdrawAt,
		UpdatedAt: pgtype.Timestamptz{Time: e.UpdatedAt, Valid: true}, UpdatedBy: e.UpdatedBy,
		ExpectedUpdatedAt: pgtype.Timestamptz{Time: expectedUpdatedAt, Valid: true},
	})
}

// SaveArchiveSnapshot keeps what the archive of the event overwrites, so a restore can bring the times back.
func (r *Repository) SaveArchiveSnapshot(ctx context.Context, s eventModel.ArchiveSnapshot) error {
	l := s.Lifecycle
	return r.q.SaveEventArchiveSnapshot(ctx, postgres.SaveEventArchiveSnapshotParams{
		EventID: s.EventID, ArchivedAt: s.ArchivedAt, ArchivedBy: s.ArchivedBy, ArchiveAt: optionalPGTime(s.ArchiveAt),
		LifecycleConfigured: l.Configured, JoinPolicy: int16(l.JoinPolicy),
		PublishAt: l.PublishAt, StartAt: l.StartAt,
		FinishAt: nullablePGTime(l.FinishAt), WithdrawAt: nullablePGTime(l.WithdrawAt), ManualFinishedAt: nullablePGTime(l.ManualFinishAt),
	})
}

// GetArchiveSnapshot returns the snapshot of an event, or nil when the event was archived before snapshots were kept.
func (r *Repository) GetArchiveSnapshot(ctx context.Context, eventID uuid.UUID) (*eventModel.ArchiveSnapshot, error) {
	row, err := r.q.GetEventArchiveSnapshot(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil, nil
		}
		return nil, err
	}
	return &eventModel.ArchiveSnapshot{
		EventID: row.EventID, ArchivedAt: row.ArchivedAt, ArchivedBy: row.ArchivedBy,
		ArchiveAt: row.ArchiveAt.Time,
		Lifecycle: eventModel.Lifecycle{
			Configured: row.LifecycleConfigured, JoinPolicy: eventModel.JoinPolicy(row.JoinPolicy),
			PublishAt: row.PublishAt, StartAt: row.StartAt,
			FinishAt: nullableTime(row.FinishAt), WithdrawAt: nullableTime(row.WithdrawAt), ManualFinishAt: nullableTime(row.ManualFinishedAt),
		},
	}, nil
}

// PublicationCandidates lists the events the publication gate looks at: held ones and those publishing until then.
func (r *Repository) PublicationCandidates(ctx context.Context, now, until time.Time) ([]uuid.UUID, error) {
	return r.q.ListPublicationGateCandidates(ctx, postgres.ListPublicationGateCandidatesParams{Now: now, Until: until})
}

// SetPublicationHold holds or releases the publication; true says that the hold flipped.
func (r *Repository) SetPublicationHold(ctx context.Context, id uuid.UUID, held bool, now time.Time) (bool, error) {
	n, err := r.q.SetEventPublicationHold(ctx, postgres.SetEventPublicationHoldParams{ID: id, Held: held, Now: now})
	return n > 0, err
}

// HoldCopiedPublication holds the publication of a copy until the organiser saves its schedule.
func (r *Repository) HoldCopiedPublication(ctx context.Context, id uuid.UUID, now time.Time) error {
	return r.q.HoldCopiedEventPublication(ctx, postgres.HoldCopiedEventPublicationParams{ID: id, Now: now})
}

// ConfirmCopiedSchedule records that the organiser has saved the schedule of a copy.
func (r *Repository) ConfirmCopiedSchedule(ctx context.Context, id uuid.UUID) error {
	return r.q.ConfirmCopiedEventSchedule(ctx, id)
}

// DeleteArchiveSnapshot drops the snapshot after a restore.
func (r *Repository) DeleteArchiveSnapshot(ctx context.Context, eventID uuid.UUID) error {
	return r.q.DeleteEventArchiveSnapshot(ctx, eventID)
}

// Restore writes the window end and the canonical lifecycle of a restored event under the optimistic lock.
func (r *Repository) Restore(ctx context.Context, e eventModel.Event, expectedUpdatedAt time.Time) (int64, error) {
	l := e.Lifecycle
	return r.q.RestoreEvent(ctx, postgres.RestoreEventParams{
		ID: e.ID, ArchiveAt: optionalPGTime(e.ArchiveAt),
		LifecycleConfigured: l.Configured, JoinPolicy: int16(l.JoinPolicy),
		PublishAt: l.PublishAt, StartAt: l.StartAt,
		FinishAt: nullablePGTime(l.FinishAt), WithdrawAt: nullablePGTime(l.WithdrawAt), ManualFinishedAt: nullablePGTime(l.ManualFinishAt),
		UpdatedAt: pgtype.Timestamptz{Time: e.UpdatedAt, Valid: true}, UpdatedBy: e.UpdatedBy,
		ExpectedUpdatedAt: pgtype.Timestamptz{Time: expectedUpdatedAt, Valid: true},
	})
}

// UpdateInfrastructure writes only the administrator's infrastructure flag.
func (r *Repository) UpdateInfrastructure(ctx context.Context, e eventModel.Event, expectedUpdatedAt time.Time) (int64, error) {
	return r.q.UpdateEventInfrastructure(ctx, postgres.UpdateEventInfrastructureParams{
		ID: e.ID, InfrastructureAllowed: e.InfrastructureAllowed,
		UpdatedAt: pgtype.Timestamptz{Time: e.UpdatedAt, Valid: true}, UpdatedBy: e.UpdatedBy,
		ExpectedUpdatedAt: pgtype.Timestamptz{Time: expectedUpdatedAt, Valid: true},
	})
}

// UpdateLifecycle writes only the canonical runtime fields. It is intentionally
// separate from Update so that the temporary legacy window cannot overwrite a
// manager's lifecycle decision.
func (r *Repository) UpdateLifecycle(ctx context.Context, e eventModel.Event, expectedUpdatedAt time.Time) (int64, error) {
	lifecycle := e.Lifecycle
	return r.q.UpdateEventLifecycle(ctx, postgres.UpdateEventLifecycleParams{
		JoinPolicy:        int16(lifecycle.JoinPolicy),
		PublishAt:         lifecycle.PublishAt,
		StartAt:           lifecycle.StartAt,
		FinishAt:          nullablePGTime(lifecycle.FinishAt),
		WithdrawAt:        nullablePGTime(lifecycle.WithdrawAt),
		ManualFinishedAt:  nullablePGTime(lifecycle.ManualFinishAt),
		StartMode:         int16(lifecycle.StartMode),
		StartedAt:         nullablePGTime(lifecycle.StartedAt),
		PlannedStartAt:    nullablePGTime(lifecycle.PlannedStartAt),
		PlannedFinishAt:   nullablePGTime(lifecycle.PlannedFinishAt),
		CountdownSeconds:  int32(lifecycle.CountdownSeconds),
		ReadyBy:           nullablePGTime(lifecycle.ReadyBy),
		UpdatedAt:         pgtype.Timestamptz{Time: e.UpdatedAt, Valid: true},
		UpdatedBy:         e.UpdatedBy,
		ID:                e.ID,
		ExpectedUpdatedAt: pgtype.Timestamptz{Time: expectedUpdatedAt, Valid: true},
	})
}

// RunRevision is what changes whenever the run of the event changes, with the clock of the database.
func (r *Repository) RunRevision(ctx context.Context, id uuid.UUID) (string, time.Time, error) {
	row, err := r.q.GetEventRunRevision(ctx, id)
	if err != nil {
		return "", time.Time{}, err
	}
	return fmt.Sprintf("%d.%d.%d.%d.%s", row.EventUpdatedAt.Time.UnixMicro(), row.StagesUpdatedAt.UnixMicro(), row.Stages, row.ExercisesOpenedAt.UnixMicro(), row.Placement), row.Now, nil
}

// RunRevisionForParticipants is RunRevision from what a participant can see: an autosave of the settings of the event moves
// nothing in it.
func (r *Repository) RunRevisionForParticipants(ctx context.Context, id uuid.UUID) (string, time.Time, error) {
	row, err := r.q.GetEventRunRevisionForParticipants(ctx, id)
	if err != nil {
		return "", time.Time{}, err
	}
	return fmt.Sprintf("p.%s.%s.%s.%d.%s", row.Lifecycle, row.Stages, row.StageTeams, row.ExercisesOpenedAt.UnixMicro(), row.Placement), row.Now, nil
}

// TryLockAnswersShared is taken by an answer or a hint before anything is read (see LockFinish); false: the event is
// being finished.
func (r *Repository) TryLockAnswersShared(ctx context.Context, eventID uuid.UUID) (bool, error) {
	return r.q.TryLockEventAnswersShared(ctx, eventID)
}

// LockFinish waits for the answers in flight and holds back the new ones until the transaction ends.
func (r *Repository) LockFinish(ctx context.Context, eventID uuid.UUID) error {
	return r.q.LockEventFinish(ctx, eventID)
}

// DatabaseNow is the clock of the database.
func (r *Repository) DatabaseNow(ctx context.Context) (time.Time, error) {
	return r.q.GetEventClock(ctx)
}

func (r *Repository) UpdateScoringProfile(ctx context.Context, e eventModel.Event, expectedUpdatedAt time.Time) (int64, error) {
	p := e.ScoringProfile
	return r.q.UpdateEventScoringProfile(ctx, postgres.UpdateEventScoringProfileParams{
		ScoringMode: int16(p.Mode), DynamicAlgorithm: dynamicAlgorithm(p.Mode), DynamicMinPercent: p.MinPercent,
		DynamicFloorAtPercent: p.FloorAtPercent,
		ForceEventScoring:     e.ForceEventScoring,
		FirstSolveBonus1:      int16(e.FirstSolveBonus[0]), FirstSolveBonus2: int16(e.FirstSolveBonus[1]), FirstSolveBonus3: int16(e.FirstSolveBonus[2]),
		PointsByDifficulty: pointsTableToDB(e.PointsByDifficulty),
		UpdatedAt:          pgtype.Timestamptz{Time: e.UpdatedAt, Valid: true},
		UpdatedBy:          e.UpdatedBy, ID: e.ID, ExpectedUpdatedAt: pgtype.Timestamptz{Time: expectedUpdatedAt, Valid: true},
	})
}

func (r *Repository) Delete(ctx context.Context, id uuid.UUID) (int64, error) {
	return r.q.DeleteEvent(ctx, id)
}

// GetLiveByTag resolves the tenant event from a subdomain tag: the single
// non-archived event sharing the tag as of now.
func (r *Repository) GetLiveByTag(ctx context.Context, tag string, now time.Time) (eventModel.Event, error) {
	row, err := r.q.GetLiveEventByTag(ctx, postgres.GetLiveEventByTagParams{Tag: tag, Now: now})
	if err != nil {
		return eventModel.Event{}, err
	}
	return ToDomain(row), nil
}

// ResolveSite reads, in one statement, what a request of the event site of the tag is judged by.
func (r *Repository) ResolveSite(ctx context.Context, tag string, now time.Time) (postgres.ResolveEventSiteRow, error) {
	return r.q.ResolveEventSite(ctx, postgres.ResolveEventSiteParams{Tag: tag, Now: now})
}

// GetPendingByTag reads the nearest event of the tag that is not available yet.
func (r *Repository) GetPendingByTag(ctx context.Context, tag string, now time.Time) (eventModel.Event, error) {
	row, err := r.q.GetPendingEventByTag(ctx, postgres.GetPendingEventByTagParams{Tag: tag, Now: now})
	if err != nil {
		return eventModel.Event{}, err
	}
	return ToDomain(row), nil
}

// ToDomain maps a sqlc row to the domain entity. updated_at is nullable at
// the column level (pgtype.Timestamptz) but the domain field is a plain
// time.Time — every row this repository ever reads was written by Create/
// Update above, which always set it valid.
// pointsTableToDB stores a table; an event without one keeps the default.
func pointsTableToDB(table eventModel.PointsTable) []byte {
	if table == (eventModel.PointsTable{}) {
		table = eventModel.DefaultPointsTable()
	}
	raw, err := json.Marshal(table)
	if err != nil {
		return []byte("{}")
	}
	return raw
}

func pointsTableFromDB(raw []byte) eventModel.PointsTable {
	table := eventModel.PointsTable{}
	if json.Unmarshal(raw, &table) != nil {
		return eventModel.DefaultPointsTable()
	}
	return table
}

func ToDomain(row postgres.Event) eventModel.Event {
	archiveAt := time.Time{}
	if row.ArchiveAt.Valid {
		archiveAt = row.ArchiveAt.Time
	}
	lifecycle, lifecycleErr := eventModel.NewLifecycle(
		eventModel.JoinPolicy(row.JoinPolicy), row.PublishAt,
		row.StartAt,
		nullableTime(row.FinishAt),
		nullableTime(row.WithdrawAt),
		nullableTime(row.ManualFinishedAt),
	)
	// Mocks and rows created before migration 0021 have no canonical columns.
	// Map those consistently to the compatibility scheduled lifecycle until
	// every writer has moved to the event-local management API.
	if lifecycleErr != nil {
		finishAt := archiveAt
		if finishAt.IsZero() || !finishAt.After(row.AvailableFrom) {
			finishAt = row.AvailableFrom.Add(time.Hour)
		}
		withdrawAt := finishAt.Add(time.Microsecond)
		publishAt := row.CreatedAt
		if publishAt.IsZero() || publishAt.After(row.AvailableFrom) {
			publishAt = row.AvailableFrom
		}
		lifecycle, _ = eventModel.NewLifecycle(eventModel.JoinPolicyLockedAtStart,
			publishAt, row.AvailableFrom, &finishAt, &withdrawAt, nil)
	}
	lifecycle.Configured = row.LifecycleConfigured
	lifecycle.PublishHeld = row.PublishHeldAt.Valid
	lifecycle.PublishUnchecked = row.PublishUnchecked
	lifecycle.StartMode = eventModel.StartMode(row.StartMode)
	lifecycle.StartedAt, lifecycle.PlannedStartAt, lifecycle.PlannedFinishAt = nullableTime(row.StartedAt), nullableTime(row.PlannedStartAt), nullableTime(row.PlannedFinishAt)
	lifecycle.CountdownSeconds, lifecycle.ReadyBy = int(row.CountdownSeconds), nullableTime(row.ReadyBy)
	return eventModel.Event{
		ID:                    row.ID,
		Tag:                   row.Tag,
		Name:                  row.Name,
		InternalName:          row.InternalName,
		Lifecycle:             lifecycle,
		ScoringProfile:        eventModel.ScoringProfile{Mode: eventModel.ScoringMode(row.ScoringMode), MinPercent: row.DynamicMinPercent, FloorAtPercent: row.DynamicFloorAtPercent},
		ForceEventScoring:     row.ForceEventScoring,
		FirstSolveBonus:       [3]int32{int32(row.FirstSolveBonus1), int32(row.FirstSolveBonus2), int32(row.FirstSolveBonus3)},
		PointsByDifficulty:    pointsTableFromDB(row.PointsByDifficulty),
		InfrastructureAllowed: row.InfrastructureAllowed,
		AvailableFrom:         row.AvailableFrom,
		ArchiveAt:             archiveAt,
		CreatedAt:             row.CreatedAt,
		CreatedBy:             row.CreatedBy,
		UpdatedAt:             row.UpdatedAt.Time,
		UpdatedBy:             row.UpdatedBy,
	}
}

func optionalPGTime(value time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: value, Valid: !value.IsZero()}
}

func dynamicAlgorithm(mode eventModel.ScoringMode) int16 {
	if mode == eventModel.ScoringStatic {
		return 0
	}
	return int16(mode - 1)
}

func nullableTime(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}
	copy := value.Time
	return &copy
}

func nullablePGTime(value *time.Time) pgtype.Timestamptz {
	if value == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *value, Valid: true}
}

// ScheduleChange is one recorded change of an event's schedule.
type ScheduleChange struct {
	ID        uuid.UUID
	ChangedAt time.Time
	// ChangedBy is the account the application stored as the editor (nil: unknown); ChangedByName its name or
	// email. ByApplication false: the row changed without the application stamping the event (a hand edit); then
	// ChangedBy is only the previous editor and DBRole says who connected.
	ChangedBy                        *uuid.UUID
	ChangedByName                    string
	ByApplication                    bool
	DBRole                           string
	OldJoinPolicy, NewJoinPolicy     int16
	OldPublishAt, NewPublishAt       time.Time
	OldStartAt, NewStartAt           time.Time
	OldFinishAt, NewFinishAt         *time.Time
	OldWithdrawAt, NewWithdrawAt     *time.Time
	OldManualFinish, NewManualFinish *time.Time
}

// ScheduleChanges lists the latest changes of the event's schedule, newest first.
func (r *Repository) ScheduleChanges(
	ctx context.Context,
	eventID uuid.UUID,
) ([]ScheduleChange, error) {
	rows, err := r.q.ListEventScheduleChanges(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]ScheduleChange, 0, len(rows))
	for _, row := range rows {
		change := ScheduleChange{
			ID:            row.ID,
			ChangedAt:     row.ChangedAt,
			ChangedByName: row.ChangedByName,
			ByApplication: row.ByApplication,
			DBRole:        row.DbRole,
			OldJoinPolicy: row.OldJoinPolicy,
			NewJoinPolicy: row.NewJoinPolicy,
			OldPublishAt:  row.OldPublishAt,
			NewPublishAt:  row.NewPublishAt,
			OldStartAt:    row.OldStartAt,
			NewStartAt:    row.NewStartAt,
			OldFinishAt: timestamptzPtr(
				row.OldFinishAt,
			),
			NewFinishAt: timestamptzPtr(row.NewFinishAt),
			OldWithdrawAt: timestamptzPtr(
				row.OldWithdrawAt,
			),
			NewWithdrawAt: timestamptzPtr(row.NewWithdrawAt),
			OldManualFinish: timestamptzPtr(
				row.OldManualFinishedAt,
			),
			NewManualFinish: timestamptzPtr(row.NewManualFinishedAt),
		}
		if row.ChangedBy.Valid {
			id := row.ChangedBy.UUID
			change.ChangedBy = &id
		}
		out = append(out, change)
	}
	return out, nil
}

func timestamptzPtr(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}
	t := value.Time
	return &t
}

// Facet counts the events per value of a field (status, infrastructure, organizer) under the filters of the table;
// the caller has already left the field's own filter empty.
func (r *Repository) Facet(
	ctx context.Context,
	field string,
	p PageParams,
) (map[string]int64, error) {
	rows, err := r.q.CountEventsFacet(ctx, postgres.CountEventsFacetParams{
		Field:            field,
		Now:              p.Now,
		Search:           p.Search,
		Statuses:         p.Statuses,
		StartFrom:        optionalTimestamptz(p.StartFrom),
		StartTo:          optionalTimestamptz(p.StartTo),
		OrganizerIds:     p.OrganizerIDs,
		Infrastructure:   p.Infrastructure,
		NeedsReservation: p.NeedsReservation,
	})
	if err != nil {
		return nil, err
	}
	out := make(map[string]int64, len(rows))
	for _, row := range rows {
		out[row.Value] = row.Total
	}
	return out, nil
}

// Organizer is someone who manages at least one event.
type Organizer struct {
	UserID      uuid.UUID
	Name, Email string
}

// Organizers lists everyone who manages at least one event.
func (r *Repository) Organizers(ctx context.Context) ([]Organizer, error) {
	rows, err := r.q.ListEventOrganizers(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]Organizer, 0, len(rows))
	for _, row := range rows {
		out = append(out, Organizer{UserID: row.ID, Name: row.Name, Email: row.Email})
	}
	return out, nil
}
