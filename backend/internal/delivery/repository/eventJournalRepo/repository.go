// Package eventJournalRepo stores the log of the organiser's actions of an event. Append is written with the repository
// of the unit of work that makes the change, so the entry and the change commit together.
package eventJournalRepo

import (
	"context"
	"encoding/json"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
)

type Queries interface {
	CreateEventJournalEntry(context.Context, postgres.CreateEventJournalEntryParams) error
	ListEventJournal(context.Context, postgres.ListEventJournalParams) ([]postgres.ListEventJournalRow, error)
	ListEventJournalLabels(context.Context, postgres.ListEventJournalLabelsParams) ([]postgres.ListEventJournalLabelsRow, error)
}

type Repository struct{ q Queries }

func New(q Queries) *Repository { return &Repository{q: q} }

// Filter narrows a read; a zero value means no filter. Action matches the whole action or its dotted prefix.
type Filter struct {
	From, To   *time.Time
	Action     string
	ObjectType string
	ObjectID   uuid.UUID
	ActorID    uuid.UUID
	After      uuid.UUID
}

// Row is one entry as it is read.
type Row struct {
	ID          uuid.UUID
	At          time.Time
	ActorID     uuid.UUID
	ActorName   string
	Action      string
	ObjectType  string
	ObjectID    uuid.UUID
	ObjectLabel string
	Before      json.RawMessage
	After       json.RawMessage
	Reason      string
}

// Append writes one entry. The entry is validated first: a fact that could hold personal data is refused.
func (r *Repository) Append(ctx context.Context, e eventJournalModel.Entry) error {
	if err := e.Validate(); err != nil {
		return err
	}
	before, err := encode(e.Before)
	if err != nil {
		return err
	}
	after, err := encode(e.After)
	if err != nil {
		return err
	}
	id := e.ID
	if id == uuid.Nil {
		if id, err = uuid.NewV7(); err != nil {
			return err
		}
	}
	return r.q.CreateEventJournalEntry(ctx, postgres.CreateEventJournalEntryParams{
		ID: id, EventID: e.EventID, At: e.At, ActorID: nullable(e.ActorID), Action: e.Action, ObjectType: e.ObjectType,
		ObjectID: nullable(e.ObjectID), ObjectLabel: e.ObjectLabel, Before: before, After: after, Reason: e.Reason,
	})
}

// List reads up to limit rows, newest first, after the row Filter.After names.
func (r *Repository) List(ctx context.Context, eventID uuid.UUID, f Filter, limit int32) ([]Row, error) {
	p := postgres.ListEventJournalParams{EventID: eventID, RowLimit: limit, AfterID: nullable(f.After),
		ObjectID: nullable(f.ObjectID), ActorID: nullable(f.ActorID),
		Action: text(f.Action), ObjectType: text(f.ObjectType)}
	if f.From != nil {
		p.FromAt = pgtype.Timestamptz{Time: *f.From, Valid: true}
	}
	if f.To != nil {
		p.ToAt = pgtype.Timestamptz{Time: *f.To, Valid: true}
	}
	rows, err := r.q.ListEventJournal(ctx, p)
	if err != nil {
		return nil, err
	}
	out := make([]Row, 0, len(rows))
	for _, v := range rows {
		out = append(out, Row{
			ID: v.ID, At: v.At, ActorID: v.ActorID.UUID, ActorName: v.ActorName, Action: v.Action, ObjectType: v.ObjectType,
			ObjectID: v.ObjectID.UUID, ObjectLabel: v.ObjectLabel, Before: v.Before, After: v.After, Reason: v.Reason,
		})
	}
	return out, nil
}

// LabelIDs are the ids of one page of the log by what they name.
type LabelIDs struct {
	Teams, Challenges, Tasks, Pages, Stages, Forms, People []uuid.UUID
}

// Empty reports whether there is nothing to name.
func (l LabelIDs) Empty() bool {
	return len(l.Teams)+len(l.Challenges)+len(l.Tasks)+len(l.Pages)+len(l.Stages)+len(l.Forms)+len(l.People) == 0
}

// Labels names the ids in one statement: id to label. A deleted object has no label; people only with withPeople.
func (r *Repository) Labels(ctx context.Context, eventID uuid.UUID, ids LabelIDs, withPeople bool) (map[uuid.UUID]string, error) {
	out := map[uuid.UUID]string{}
	if ids.Empty() {
		return out, nil
	}
	rows, err := r.q.ListEventJournalLabels(ctx, postgres.ListEventJournalLabelsParams{EventID: eventID, TeamIds: nonNil(ids.Teams),
		ChallengeIds: nonNil(ids.Challenges), TaskIds: nonNil(ids.Tasks), PageIds: nonNil(ids.Pages), StageIds: nonNil(ids.Stages),
		FormIds: nonNil(ids.Forms), WithPeople: withPeople, PersonIds: nonNil(ids.People)})
	if err != nil {
		return nil, err
	}
	for _, v := range rows {
		if v.Label != "" {
			out[v.ID] = v.Label
		}
	}
	return out, nil
}

func nonNil(ids []uuid.UUID) []uuid.UUID {
	if ids == nil {
		return []uuid.UUID{}
	}
	return ids
}

func encode(f eventJournalModel.Facts) ([]byte, error) {
	if len(f) == 0 {
		return []byte("{}"), nil
	}
	return json.Marshal(f)
}

func text(s string) pgtype.Text { return pgtype.Text{String: s, Valid: s != ""} }

func nullable(id uuid.UUID) uuid.NullUUID { return uuid.NullUUID{UUID: id, Valid: id != uuid.Nil} }
