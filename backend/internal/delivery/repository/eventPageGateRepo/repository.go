package eventPageGateRepo

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

type Queries interface {
	GetEventPageGate(context.Context, postgres.GetEventPageGateParams) (postgres.EventPageGate, error)
	ListEventPageGates(context.Context, uuid.UUID) ([]postgres.EventPageGate, error)
	UpsertEventPageGate(context.Context, postgres.UpsertEventPageGateParams) (postgres.EventPageGate, error)
	ListConfirmedEventPageGates(context.Context, postgres.ListConfirmedEventPageGatesParams) ([]postgres.ListConfirmedEventPageGatesRow, error)
	ListUnconfirmedEventPageGates(context.Context, postgres.ListUnconfirmedEventPageGatesParams) ([]postgres.ListUnconfirmedEventPageGatesRow, error)
	ConfirmEventPage(context.Context, postgres.ConfirmEventPageParams) (postgres.EventPageConfirmation, error)
	WaiveEventPage(context.Context, postgres.WaiveEventPageParams) (postgres.EventPageConfirmation, error)
	ListEventPageGatePeople(context.Context, postgres.ListEventPageGatePeopleParams) ([]postgres.ListEventPageGatePeopleRow, error)
	CountEventPageConfirmations(context.Context, postgres.CountEventPageConfirmationsParams) (postgres.CountEventPageConfirmationsRow, error)
}

type Repository struct{ q Queries }

func New(q Queries) *Repository { return &Repository{q: q} }

func toGate(row postgres.EventPageGate) (eventContentModel.PageGate, error) {
	var blocks []eventContentModel.PageBlock
	if err := json.Unmarshal(row.Blocks, &blocks); err != nil {
		return eventContentModel.PageGate{}, fmt.Errorf("decode page blocks: %w", err)
	}
	gate := eventContentModel.PageGate{PageID: row.PageID, EventID: row.EventID, Blocks: blocks, Version: row.Version, AgreeText: row.AgreeText, AgreeAlign: row.AgreeAlign, AgreedText: row.AgreedText, UpdatedAt: row.UpdatedAt}
	if row.UpdatedBy.Valid {
		by := row.UpdatedBy.UUID
		gate.UpdatedBy = &by
	}
	return gate, nil
}

// Get reads the gate of one page of the event.
func (r *Repository) Get(ctx context.Context, eventID, pageID uuid.UUID) (eventContentModel.PageGate, error) {
	row, err := r.q.GetEventPageGate(ctx, postgres.GetEventPageGateParams{PageID: pageID, EventID: eventID})
	if err != nil {
		return eventContentModel.PageGate{}, err
	}
	return toGate(row)
}

// List reads every gate of the event, by page.
func (r *Repository) List(ctx context.Context, eventID uuid.UUID) (map[uuid.UUID]eventContentModel.PageGate, error) {
	rows, err := r.q.ListEventPageGates(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make(map[uuid.UUID]eventContentModel.PageGate, len(rows))
	for _, row := range rows {
		gate, convErr := toGate(row)
		if convErr != nil {
			return nil, convErr
		}
		out[gate.PageID] = gate
	}
	return out, nil
}

// Save stores what the page blocks; reconfirm moves the version so everybody is asked again; a nil text or place of the button keeps it.
func (r *Repository) Save(ctx context.Context, eventID, pageID uuid.UUID, blocks []eventContentModel.PageBlock, reconfirm bool, agreeText, agreeAlign, agreedText *string, by *uuid.UUID, at time.Time) (eventContentModel.PageGate, error) {
	raw, err := json.Marshal(blocks)
	if err != nil {
		return eventContentModel.PageGate{}, err
	}
	var updatedBy uuid.NullUUID
	if by != nil {
		updatedBy = uuid.NullUUID{UUID: *by, Valid: true}
	}
	optional := func(value *string) pgtype.Text {
		if value == nil {
			return pgtype.Text{}
		}
		return pgtype.Text{String: *value, Valid: true}
	}
	row, err := r.q.UpsertEventPageGate(ctx, postgres.UpsertEventPageGateParams{PageID: pageID, EventID: eventID, Blocks: raw, UpdatedBy: updatedBy, UpdatedAt: at, Reconfirm: reconfirm, AgreeText: optional(agreeText), AgreeAlign: optional(agreeAlign), AgreedText: optional(agreedText)})
	if err != nil {
		return eventContentModel.PageGate{}, err
	}
	return toGate(row)
}

// Pending lists the gated, published pages the person has not confirmed (and nobody waived) at their current version.
func (r *Repository) Pending(ctx context.Context, eventID, userID uuid.UUID) ([]eventContentModel.PendingPage, error) {
	rows, err := r.q.ListUnconfirmedEventPageGates(ctx, postgres.ListUnconfirmedEventPageGatesParams{EventID: eventID, UserID: userID})
	if err != nil {
		return nil, err
	}
	out := make([]eventContentModel.PendingPage, 0, len(rows))
	for _, row := range rows {
		var blocks []eventContentModel.PageBlock
		if err = json.Unmarshal(row.Blocks, &blocks); err != nil {
			return nil, fmt.Errorf("decode page blocks: %w", err)
		}
		out = append(out, eventContentModel.PendingPage{PageID: row.PageID, Slug: row.Slug, Title: row.Title, Blocks: blocks, Version: row.Version, AgreeText: row.AgreeText, AgreeAlign: row.AgreeAlign})
	}
	return out, nil
}

func toConfirmation(row postgres.EventPageConfirmation) eventContentModel.PageConfirmation {
	out := eventContentModel.PageConfirmation{PageID: row.PageID, EventID: row.EventID, UserID: row.UserID, WaiveReason: row.WaiveReason}
	if row.ConfirmedVersion.Valid {
		v := row.ConfirmedVersion.Int32
		out.ConfirmedVersion = &v
	}
	if row.ConfirmedAt.Valid {
		t := row.ConfirmedAt.Time
		out.ConfirmedAt = &t
	}
	if row.WaivedVersion.Valid {
		v := row.WaivedVersion.Int32
		out.WaivedVersion = &v
	}
	if row.WaivedBy.Valid {
		by := row.WaivedBy.UUID
		out.WaivedBy = &by
	}
	if row.WaivedAt.Valid {
		t := row.WaivedAt.Time
		out.WaivedAt = &t
	}
	return out
}

// Confirm records the person's own confirmation of a version of the page.
func (r *Repository) Confirm(ctx context.Context, eventID, pageID, userID uuid.UUID, version int32, at time.Time) (eventContentModel.PageConfirmation, error) {
	row, err := r.q.ConfirmEventPage(ctx, postgres.ConfirmEventPageParams{PageID: pageID, EventID: eventID, UserID: userID,
		Version: pgtype.Int4{Int32: version, Valid: true}, At: pgtype.Timestamptz{Time: at, Valid: true}})
	if err != nil {
		return eventContentModel.PageConfirmation{}, err
	}
	return toConfirmation(row), nil
}

// Waive records that an organiser waived the page for one person at a version, with the reason.
func (r *Repository) Waive(ctx context.Context, eventID, pageID, userID, by uuid.UUID, version int32, reason string, at time.Time) (eventContentModel.PageConfirmation, error) {
	row, err := r.q.WaiveEventPage(ctx, postgres.WaiveEventPageParams{PageID: pageID, EventID: eventID, UserID: userID,
		Version: pgtype.Int4{Int32: version, Valid: true}, WaivedBy: uuid.NullUUID{UUID: by, Valid: true}, At: pgtype.Timestamptz{Time: at, Valid: true}, Reason: reason})
	if err != nil {
		return eventContentModel.PageConfirmation{}, err
	}
	return toConfirmation(row), nil
}

// Counts says how many people the page asks and how many of them confirmed or were waived at the current version.
func (r *Repository) Counts(ctx context.Context, eventID, pageID uuid.UUID) (total, confirmed, waived int64, err error) {
	row, err := r.q.CountEventPageConfirmations(ctx, postgres.CountEventPageConfirmationsParams{PageID: pageID, EventID: eventID})
	if err != nil {
		return 0, 0, 0, err
	}
	return row.Total, row.Confirmed, row.Waived, nil
}

// People lists the people the page asks, newest first, from a keyset position.
func (r *Repository) People(ctx context.Context, params postgres.ListEventPageGatePeopleParams) ([]postgres.ListEventPageGatePeopleRow, error) {
	return r.q.ListEventPageGatePeople(ctx, params)
}

// Agreed lists the gated, published pages the person has agreed to at their current version.
func (r *Repository) Agreed(ctx context.Context, eventID, userID uuid.UUID) ([]eventContentModel.AgreedPage, error) {
	rows, err := r.q.ListConfirmedEventPageGates(ctx, postgres.ListConfirmedEventPageGatesParams{EventID: eventID, UserID: userID})
	if err != nil {
		return nil, err
	}
	out := make([]eventContentModel.AgreedPage, 0, len(rows))
	for _, row := range rows {
		out = append(out, eventContentModel.AgreedPage{PageID: row.PageID, Slug: row.Slug, Title: row.Title, AgreedText: row.AgreedText, AgreeAlign: row.AgreeAlign, AgreedAt: row.ConfirmedAt.Time})
	}
	return out, nil
}
