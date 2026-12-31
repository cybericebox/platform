// Package eventExerciseRepo maps immutable event exercise links to PostgreSQL.
package eventExerciseRepo

import (
	"context"
	"errors"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
)

type Queries interface {
	EventPinsExerciseVersion(ctx context.Context, arg postgres.EventPinsExerciseVersionParams) (bool, error)
	CreateEventExercise(ctx context.Context, arg postgres.CreateEventExerciseParams) (postgres.EventExercise, error)
	GetEventExerciseByID(ctx context.Context, arg postgres.GetEventExerciseByIDParams) (postgres.EventExercise, error)
	SupersedeEventExercise(ctx context.Context, arg postgres.SupersedeEventExerciseParams) (int64, error)
	ListEventExercises(ctx context.Context, eventID uuid.UUID) ([]postgres.EventExercise, error)
	UpdateEventExerciseSource(ctx context.Context, arg postgres.UpdateEventExerciseSourceParams) (postgres.EventExercise, error)
	DetachEventExercise(ctx context.Context, arg postgres.DetachEventExerciseParams) (int64, error)
	SetEventExerciseStage(ctx context.Context, arg postgres.SetEventExerciseStageParams) (postgres.EventExercise, error)
	DeleteEventExercise(ctx context.Context, arg postgres.DeleteEventExerciseParams) (int64, error)
	EventExerciseHasAttempts(ctx context.Context, eventExerciseID uuid.UUID) (bool, error)
	EventHasActiveExerciseFamily(ctx context.Context, arg postgres.EventHasActiveExerciseFamilyParams) (bool, error)
	CountEventInfrastructureExercises(ctx context.Context, eventID uuid.UUID) (int32, error)
	ListEventExerciseDetails(ctx context.Context, eventID uuid.UUID) ([]postgres.ListEventExerciseDetailsRow, error)
	ListEventCatalog(ctx context.Context, arg postgres.ListEventCatalogParams) ([]postgres.ListEventCatalogRow, error)
	ListEventCatalogTags(ctx context.Context, arg postgres.ListEventCatalogTagsParams) ([]postgres.ListEventCatalogTagsRow, error)
	UpdateEventExercisePlacement(ctx context.Context, arg postgres.UpdateEventExercisePlacementParams) (postgres.EventExercise, error)
	SetEventExerciseShowing(ctx context.Context, arg postgres.SetEventExerciseShowingParams) (int64, error)
	OpenEventExercise(ctx context.Context, arg postgres.OpenEventExerciseParams) (postgres.EventExercise, error)
	LockEventExercisesOfEvent(ctx context.Context, eventID uuid.UUID) ([]uuid.UUID, error)
	ListEventExerciseAfter(ctx context.Context, eventID uuid.UUID) ([]postgres.ListEventExerciseAfterRow, error)
	DeleteEventExerciseAfter(ctx context.Context, arg postgres.DeleteEventExerciseAfterParams) error
	DeleteEventExerciseAfterLinks(ctx context.Context, arg postgres.DeleteEventExerciseAfterLinksParams) error
	SetEventExerciseSortOrder(ctx context.Context, arg postgres.SetEventExerciseSortOrderParams) (int64, error)
	CreateEventExerciseAfter(ctx context.Context, arg postgres.CreateEventExerciseAfterParams) error
}

type Repository struct{ q Queries }

func New(q Queries) *Repository { return &Repository{q: q} }

func (r *Repository) Create(ctx context.Context, value eventExerciseModel.EventExercise) (eventExerciseModel.EventExercise, error) {
	row, err := r.q.CreateEventExercise(ctx, postgres.CreateEventExerciseParams{
		ID: value.ID, EventID: value.EventID, ExerciseID: value.ExerciseID, ExerciseVersionID: value.ExerciseVersionID,
		VariantMode: int16(value.VariantMode), FixedVariantIndex: nullableInt32(value.FixedVariantIndex), Revision: value.Revision,
		Status: int16(value.Status), ReplacesEventExerciseID: nullableUUID(value.ReplacesID), CreatedAt: value.CreatedAt, CreatedBy: value.CreatedBy,
		OpenMode: int16(value.OpenMode),
	})
	if err != nil {
		return eventExerciseModel.EventExercise{}, err
	}
	return ToDomain(row), nil
}

// CountInfrastructure counts the active attachments whose pinned set has a lab topology.
func (r *Repository) CountInfrastructure(ctx context.Context, eventID uuid.UUID) (int, error) {
	n, err := r.q.CountEventInfrastructureExercises(ctx, eventID)
	return int(n), err
}

func (r *Repository) List(ctx context.Context, eventID uuid.UUID) ([]eventExerciseModel.EventExercise, error) {
	rows, err := r.q.ListEventExercises(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]eventExerciseModel.EventExercise, 0, len(rows))
	for _, row := range rows {
		out = append(out, ToDomain(row))
	}
	return out, nil
}

func (r *Repository) GetByID(ctx context.Context, eventID, id uuid.UUID) (eventExerciseModel.EventExercise, error) {
	row, err := r.q.GetEventExerciseByID(ctx, postgres.GetEventExerciseByIDParams{ID: id, EventID: eventID})
	if err != nil {
		return eventExerciseModel.EventExercise{}, err
	}
	return ToDomain(row), nil
}

func (r *Repository) Supersede(ctx context.Context, eventID, id uuid.UUID, now time.Time) (int64, error) {
	return r.q.SupersedeEventExercise(ctx, postgres.SupersedeEventExerciseParams{ID: id, EventID: eventID, SupersededAt: pgtype.Timestamptz{Time: now, Valid: true}})
}

func nullableInt32(value *int32) pgtype.Int4 {
	if value == nil {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: *value, Valid: true}
}

func nullableUUID(value *uuid.UUID) uuid.NullUUID {
	if value == nil {
		return uuid.NullUUID{}
	}
	return uuid.NullUUID{UUID: *value, Valid: true}
}

func ToDomain(row postgres.EventExercise) eventExerciseModel.EventExercise {
	var fixed *int32
	if row.FixedVariantIndex.Valid {
		value := row.FixedVariantIndex.Int32
		fixed = &value
	}
	var replaces *uuid.UUID
	if row.ReplacesEventExerciseID.Valid {
		value := row.ReplacesEventExerciseID.UUID
		replaces = &value
	}
	var supersededAt *time.Time
	if row.SupersededAt.Valid {
		value := row.SupersededAt.Time
		supersededAt = &value
	}
	var detachedAt *time.Time
	if row.DetachedAt.Valid {
		value := row.DetachedAt.Time
		detachedAt = &value
	}
	return eventExerciseModel.EventExercise{ID: row.ID, EventID: row.EventID, ExerciseID: row.ExerciseID, ExerciseVersionID: row.ExerciseVersionID, VariantMode: eventExerciseModel.VariantMode(row.VariantMode), FixedVariantIndex: fixed, Revision: row.Revision, Status: eventExerciseModel.Status(row.Status), ReplacesID: replaces, SupersededAt: supersededAt, DetachedAt: detachedAt, CreatedAt: row.CreatedAt, CreatedBy: row.CreatedBy, StageID: stageIDFromDB(row.StageID),
		SortOrder: row.SortOrder, OpenMode: eventExerciseModel.OpenMode(row.OpenMode), OpenAt: timeFromDB(row.OpenAt), CloseAt: timeFromDB(row.CloseAt), OpenedAt: timeFromDB(row.OpenedAt),
		OpenAfterSeconds: secondsFromDB(row.OpenAfterSeconds), CloseAfterSeconds: secondsFromDB(row.CloseAfterSeconds),
		ShownBeforeOpen: row.ShownBeforeOpen, KeptAfterClose: boolFromDB(row.KeptAfterClose)}
}

func boolFromDB(value pgtype.Bool) *bool {
	if !value.Valid {
		return nil
	}
	v := value.Bool
	return &v
}

func optionalBool(value *bool) pgtype.Bool {
	if value == nil {
		return pgtype.Bool{}
	}
	return pgtype.Bool{Bool: *value, Valid: true}
}

func stageIDFromDB(value uuid.NullUUID) *uuid.UUID {
	if !value.Valid {
		return nil
	}
	id := value.UUID
	return &id
}

// SetStage attaches the set to a stage (nil: the whole event); ErrNoRows when it is not active.
func (r *Repository) SetStage(ctx context.Context, eventID, id uuid.UUID, stageID *uuid.UUID) (eventExerciseModel.EventExercise, error) {
	row, err := r.q.SetEventExerciseStage(ctx, postgres.SetEventExerciseStageParams{ID: id, EventID: eventID, StageID: nullableUUID(stageID)})
	if err != nil {
		return eventExerciseModel.EventExercise{}, err
	}
	return ToDomain(row), nil
}

// UpdateSource switches an active attachment to another exercise version in
// place (revision + 1); ErrNoRows when it is not active.
func (r *Repository) UpdateSource(ctx context.Context, eventID, id, exerciseID, versionID uuid.UUID) (eventExerciseModel.EventExercise, error) {
	row, err := r.q.UpdateEventExerciseSource(ctx, postgres.UpdateEventExerciseSourceParams{ID: id, EventID: eventID, ExerciseID: exerciseID, ExerciseVersionID: versionID})
	if err != nil {
		return eventExerciseModel.EventExercise{}, err
	}
	return ToDomain(row), nil
}

func (r *Repository) Detach(ctx context.Context, eventID, id, by uuid.UUID, now time.Time) (int64, error) {
	return r.q.DetachEventExercise(ctx, postgres.DetachEventExerciseParams{ID: id, EventID: eventID, DetachedAt: pgtype.Timestamptz{Time: now, Valid: true}, DetachedBy: uuid.NullUUID{UUID: by, Valid: by != uuid.Nil}})
}

func (r *Repository) Delete(ctx context.Context, eventID, id uuid.UUID) (int64, error) {
	return r.q.DeleteEventExercise(ctx, postgres.DeleteEventExerciseParams{ID: id, EventID: eventID})
}

func (r *Repository) HasAttempts(ctx context.Context, id uuid.UUID) (bool, error) {
	return r.q.EventExerciseHasAttempts(ctx, id)
}

// HasActiveFamily: an active attachment already uses the exercise, a fork of
// it or its fork source.
func (r *Repository) PinsVersion(ctx context.Context, eventID, exerciseID, versionID uuid.UUID) (bool, error) {
	return r.q.EventPinsExerciseVersion(ctx, postgres.EventPinsExerciseVersionParams{EventID: eventID, ExerciseID: exerciseID, ExerciseVersionID: versionID})
}

func (r *Repository) HasActiveFamily(ctx context.Context, eventID, exerciseID uuid.UUID) (bool, error) {
	return r.q.EventHasActiveExerciseFamily(ctx, postgres.EventHasActiveExerciseFamilyParams{EventID: eventID, ExerciseID: exerciseID})
}

// Detail is one attachment with what the manage list shows (query shape).
type Detail struct {
	EventExercise eventExerciseModel.EventExercise
	ExerciseName  string
	Scope         int16
	// AttachedBy is who connected the module; AccessLost: they may not use it any more.
	AttachedBy     uuid.NullUUID
	AttachedByName string
	AccessLost     bool
	// ExerciseTags: the exercise's categories (catalog tags).
	ExerciseTags              []string
	ExerciseDescription       string
	LatestVersionID           uuid.NullUUID
	VersionNumber             int32
	LatestVersionNumber       int32
	ForkedFromExerciseID      uuid.NullUUID
	ForkedFromVersionID       uuid.NullUUID
	SourceName                string
	SourceLatestVersionID     uuid.NullUUID
	SourceVersionNumber       int32
	SourceLatestVersionNumber int32
	Infrastructure            bool
	VariantCount              int32
	ChallengeCount            int32
	PublishedCount            int32
	HasAttempts               bool
	// The pinned version: the average difficulty (nil: none), the subtask count (nil: no variant) and the
	// subtask names of the fixed variant of a fixed attachment, else of the first one.
	AvgDifficulty *float64
	TaskCount     *int
	TaskNames     []string
	// AfterIDs are the big tasks this one comes after; NarrativeJSON is the stored narrative of the pinned version.
	AfterIDs      []uuid.UUID
	NarrativeJSON []byte
}

func (r *Repository) Details(ctx context.Context, eventID uuid.UUID) ([]Detail, error) {
	rows, err := r.q.ListEventExerciseDetails(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]Detail, 0, len(rows))
	for _, row := range rows {
		link := ToDomain(postgres.EventExercise{ID: row.ID, EventID: row.EventID, ExerciseID: row.ExerciseID, ExerciseVersionID: row.ExerciseVersionID, VariantMode: row.VariantMode,
			FixedVariantIndex: row.FixedVariantIndex, Revision: row.Revision, Status: row.Status, ReplacesEventExerciseID: row.ReplacesEventExerciseID,
			SupersededAt: row.SupersededAt, DetachedAt: row.DetachedAt, CreatedAt: row.CreatedAt, StageID: row.StageID,
			SortOrder: row.SortOrder, OpenMode: row.OpenMode, OpenAt: row.OpenAt, CloseAt: row.CloseAt, OpenedAt: row.OpenedAt,
			OpenAfterSeconds: row.OpenAfterSeconds, CloseAfterSeconds: row.CloseAfterSeconds,
			ShownBeforeOpen: row.ShownBeforeOpen, KeptAfterClose: row.KeptAfterClose})
		link.ShownAt = knownTime(row.ShownAt)
		out = append(out, Detail{AfterIDs: row.AfterIds, NarrativeJSON: row.Narrative, EventExercise: link, ExerciseName: row.ExerciseName, Scope: row.Scope, LatestVersionID: uuid.NullUUID{UUID: row.LatestVersionID, Valid: true},
			VersionNumber: row.VersionNumber, LatestVersionNumber: row.LatestVersionNumber, ForkedFromExerciseID: row.ForkedFromExerciseID,
			ForkedFromVersionID: row.ForkedFromVersionID, SourceName: row.SourceName, SourceLatestVersionID: row.SourceLatestVersionID,
			SourceVersionNumber: row.SourceVersionNumber, SourceLatestVersionNumber: row.SourceLatestVersionNumber, Infrastructure: row.Infrastructure,
			VariantCount: row.VariantCount, ChallengeCount: row.ChallengeCount, PublishedCount: row.PublishedCount, HasAttempts: row.HasAttempts,
			TaskNames: row.TaskNames, ExerciseTags: row.ExerciseTags, ExerciseDescription: row.ExerciseDescription,
			AttachedBy: row.AttachedBy, AttachedByName: row.AttachedByName, AccessLost: row.AccessLost})
		item := &out[len(out)-1]
		if item.TaskNames == nil {
			item.TaskNames = []string{}
		}
		if item.ExerciseTags == nil {
			item.ExerciseTags = []string{}
		}
		if row.HasAvgDifficulty {
			avg := row.AvgDifficulty
			item.AvgDifficulty = &avg
		}
		if row.HasTaskCount {
			count := len(row.TaskNames)
			item.TaskCount = &count
		}
	}
	return out, nil
}

// CatalogItem is one published exercise the event may attach.
type CatalogItem struct {
	ID                 uuid.UUID
	Name               string
	Description        string
	Tags               []string
	Scope              int16
	PublishedVersionID uuid.UUID
	Infrastructure     bool
	Fit                string
	WithoutFlag        int
	StateTask          string
	Attached           bool
	// The published version's first variant: the average difficulty (nil: none), the subtask count (nil: no
	// variant) and the subtask names in order.
	AvgDifficulty *float64
	TaskCount     *int
	TaskNames     []string
	// MatchedCount: the exercises matching the filters before the list's limit; AvailableCount: all the event may
	// attach (the same on every row).
	MatchedCount   int
	AvailableCount int
	// ShownCount: the other events that already showed the module; LastShownAt: when the latest of them started (nil:
	// none); ShownEventNames: those of them the viewer is in the team of.
	ShownCount      int
	LastShownAt     *time.Time
	ShownEventNames []string
}

// CatalogFilter narrows Catalog. Tags match any (overlap); Difficulties are rounded average levels 1..6 (0: no
// difficulty), any of them; Attached is yes, no or ” (both). Empty fields do not filter.
type CatalogFilter struct {
	Search         string
	Infrastructure string
	Fit            string
	Tags           []string
	Difficulties   []int32
	Attached       string
	// ViewerID: whose events are named among those that already showed a module.
	ViewerID uuid.UUID
}

// Catalog lists what the event may attach.
func (r *Repository) Catalog(ctx context.Context, eventID uuid.UUID, filter CatalogFilter) ([]CatalogItem, error) {
	tags, difficulties := filter.Tags, filter.Difficulties
	if tags == nil {
		tags = []string{}
	}
	if difficulties == nil {
		difficulties = []int32{}
	}
	rows, err := r.q.ListEventCatalog(ctx, postgres.ListEventCatalogParams{EventID: eventID, Search: filter.Search, Infrastructure: filter.Infrastructure, Fit: filter.Fit,
		Tags: tags, Difficulties: difficulties, Attached: filter.Attached, ViewerID: filter.ViewerID})
	if err != nil {
		return nil, err
	}
	out := make([]CatalogItem, 0, len(rows))
	for _, row := range rows {
		item := CatalogItem{Fit: row.Fit, WithoutFlag: int(row.WithoutFlag), StateTask: row.StateTask, ID: row.ID, Name: row.Name, Description: row.Description, Tags: row.Tags, Scope: row.Scope,
			PublishedVersionID: row.PublishedVersionID, Infrastructure: row.Infrastructure, Attached: row.Attached, TaskNames: row.TaskNames,
			MatchedCount: int(row.MatchedCount), AvailableCount: int(row.AvailableCount)}
		item.ShownCount, item.ShownEventNames = int(row.ShownCount), row.ShownEventNames
		if item.ShownEventNames == nil {
			item.ShownEventNames = []string{}
		}
		if row.ShownCount > 0 {
			last := row.LastShownAt
			item.LastShownAt = &last
		}
		if item.TaskNames == nil {
			item.TaskNames = []string{}
		}
		if row.HasAvgDifficulty {
			avg := row.AvgDifficulty
			item.AvgDifficulty = &avg
		}
		if row.HasTaskCount {
			count := len(row.TaskNames)
			item.TaskCount = &count
		}
		out = append(out, item)
	}
	return out, nil
}

// TagCount is a tag and how many catalog exercises of the event carry it.
type TagCount struct {
	Tag   string
	Count int64
}

// CatalogTags ranks the tags of the exercises Catalog offers the event; an
// empty prefix returns the most used.
func (r *Repository) CatalogTags(ctx context.Context, eventID, viewerID uuid.UUID, prefix string, limit int32) ([]TagCount, error) {
	rows, err := r.q.ListEventCatalogTags(ctx, postgres.ListEventCatalogTagsParams{EventID: eventID, ViewerID: viewerID, Prefix: prefix, LimitVal: limit})
	if err != nil {
		return nil, err
	}
	out := make([]TagCount, 0, len(rows))
	for _, row := range rows {
		out = append(out, TagCount{Tag: row.Tag, Count: row.ExerciseCount})
	}
	return out, nil
}

// knownTime reads a moment a query answers with the epoch when it is not known.
func knownTime(value time.Time) *time.Time {
	if value.Unix() <= 0 {
		return nil
	}
	return &value
}

func secondsFromDB(value pgtype.Int4) *int32 {
	if !value.Valid {
		return nil
	}
	v := value.Int32
	return &v
}

func seconds(value *int32) pgtype.Int4 {
	if value == nil {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: *value, Valid: true}
}

// SetShowing gives active modules one "show" setting; returns how many changed.
func (r *Repository) SetShowing(ctx context.Context, eventID uuid.UUID, ids []uuid.UUID, s eventExerciseModel.Showing) (int64, error) {
	return r.q.SetEventExerciseShowing(ctx, postgres.SetEventExerciseShowingParams{EventID: eventID, Ids: ids, OpenMode: int16(s.OpenMode),
		OpenAt: timestamptz(s.OpenAt), OpenAfterSeconds: seconds(s.OpenAfterSeconds), CloseAt: timestamptz(s.CloseAt), CloseAfterSeconds: seconds(s.CloseAfterSeconds),
		ShownBeforeOpen: optionalBool(s.ShownBeforeOpen), SetKept: s.KeptAfterClose.Set, KeptAfterClose: optionalBool(s.KeptAfterClose.Value)})
}

func timeFromDB(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}
	at := value.Time
	return &at
}

func timestamptz(value *time.Time) pgtype.Timestamptz {
	if value == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *value, Valid: true}
}

// SetPlacement stores the order, the way of opening and the times of an active attachment; ErrNoRows when it is not active.
func (r *Repository) SetPlacement(ctx context.Context, eventID, id uuid.UUID, p eventExerciseModel.Placement) (eventExerciseModel.EventExercise, error) {
	row, err := r.q.UpdateEventExercisePlacement(ctx, postgres.UpdateEventExercisePlacementParams{ID: id, EventID: eventID, SortOrder: p.SortOrder, OpenMode: int16(p.OpenMode), OpenAt: timestamptz(p.OpenAt), CloseAt: timestamptz(p.CloseAt),
		OpenAfterSeconds: seconds(p.OpenAfterSeconds), CloseAfterSeconds: seconds(p.CloseAfterSeconds),
		ShownBeforeOpen: optionalBool(p.ShownBeforeOpen), SetKept: p.KeptAfterClose.Set, KeptAfterClose: optionalBool(p.KeptAfterClose.Value)})
	if err != nil {
		return eventExerciseModel.EventExercise{}, err
	}
	return ToDomain(row), nil
}

// Open presses the button of a big task: opened_at is the clock of the database. opened is false when it was already open
// (the same moment stays); a task that is not "by the button" or not active gives pgx.ErrNoRows through Get.
func (r *Repository) Open(ctx context.Context, eventID, id uuid.UUID) (set eventExerciseModel.EventExercise, opened bool, err error) {
	row, err := r.q.OpenEventExercise(ctx, postgres.OpenEventExerciseParams{ID: id, EventID: eventID})
	if err == nil {
		return ToDomain(row), true, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return eventExerciseModel.EventExercise{}, false, err
	}
	set, err = r.GetByID(ctx, eventID, id)
	return set, false, err
}

// LockEvent locks the attachments of the event: the writers of the "after" links take turns.
func (r *Repository) LockEvent(ctx context.Context, eventID uuid.UUID) error {
	_, err := r.q.LockEventExercisesOfEvent(ctx, eventID)
	return err
}

// After lists, for every attachment of the event that has any, the attachments it comes after.
func (r *Repository) After(ctx context.Context, eventID uuid.UUID) (map[uuid.UUID][]uuid.UUID, error) {
	rows, err := r.q.ListEventExerciseAfter(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := map[uuid.UUID][]uuid.UUID{}
	for _, row := range rows {
		out[row.EventExerciseID] = append(out[row.EventExerciseID], row.AfterID)
	}
	return out, nil
}

// DropAfterLinks removes every "after" link of the attachment, in both directions.
func (r *Repository) DropAfterLinks(ctx context.Context, eventID, id uuid.UUID) error {
	return r.q.DeleteEventExerciseAfterLinks(ctx, postgres.DeleteEventExerciseAfterLinksParams{EventID: eventID, EventExerciseID: id})
}

// SetSortOrder places an active attachment among the big tasks; 0 rows: it is not active.
func (r *Repository) SetSortOrder(ctx context.Context, eventID, id uuid.UUID, order int32) (int64, error) {
	return r.q.SetEventExerciseSortOrder(ctx, postgres.SetEventExerciseSortOrderParams{ID: id, EventID: eventID, SortOrder: order})
}

// ReplaceAfter makes after the whole list of attachments the attachment comes after.
func (r *Repository) ReplaceAfter(ctx context.Context, eventID, id uuid.UUID, after []uuid.UUID) error {
	if err := r.q.DeleteEventExerciseAfter(ctx, postgres.DeleteEventExerciseAfterParams{EventID: eventID, EventExerciseID: id}); err != nil {
		return err
	}
	for _, other := range after {
		if err := r.q.CreateEventExerciseAfter(ctx, postgres.CreateEventExerciseAfterParams{EventID: eventID, EventExerciseID: id, AfterID: other}); err != nil {
			return err
		}
	}
	return nil
}
