// Package eventSignInRepo is the repository of the entry codes of events: the switch, the codes and the wrong tries.
package eventSignInRepo

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// Queries is the narrow slice of the sqlc Querier this repository needs.
type Queries interface {
	GetEventSignInCodeEnabled(ctx context.Context, eventID uuid.UUID) (bool, error)
	SetEventSignInCodeEnabled(ctx context.Context, arg postgres.SetEventSignInCodeEnabledParams) (int64, error)
	UpsertEventSignInCode(ctx context.Context, arg postgres.UpsertEventSignInCodeParams) error
	ConsumeEventSignInCode(ctx context.Context, arg postgres.ConsumeEventSignInCodeParams) (uuid.UUID, error)
	DeleteEventSignInCodes(ctx context.Context, eventID uuid.UUID) error
	LockEventSignIn(ctx context.Context, eventID uuid.UUID) error
	DeleteOldEventSignInFailures(ctx context.Context, before time.Time) error
	CountEventSignInFailures(ctx context.Context, arg postgres.CountEventSignInFailuresParams) (postgres.CountEventSignInFailuresRow, error)
	CreateEventSignInFailure(ctx context.Context, arg postgres.CreateEventSignInFailureParams) error
}

type Repository struct{ q Queries }

func New(q Queries) *Repository { return &Repository{q: q} }

// Enabled reports the switch of the event; an event without settings has it off (the raw not-found propagates).
func (r *Repository) Enabled(ctx context.Context, eventID uuid.UUID) (bool, error) {
	return r.q.GetEventSignInCodeEnabled(ctx, eventID)
}

func (r *Repository) SetEnabled(ctx context.Context, eventID uuid.UUID, enabled bool) error {
	_, err := r.q.SetEventSignInCodeEnabled(ctx, postgres.SetEventSignInCodeEnabledParams{EventID: eventID, Enabled: enabled})
	return err
}

// Put stores the code of a person at an event, replacing the one before.
func (r *Repository) Put(ctx context.Context, eventID, userID, issuedBy uuid.UUID, hash string, now, expiresAt time.Time) error {
	return r.q.UpsertEventSignInCode(ctx, postgres.UpsertEventSignInCodeParams{
		EventID: eventID, UserID: userID, CodeHash: hash, CreatedAt: now, ExpiresAt: expiresAt,
		IssuedBy: uuid.NullUUID{UUID: issuedBy, Valid: issuedBy != uuid.Nil},
	})
}

// Consume spends the live code stored as one of hashes and returns its person; the raw not-found when there is none.
func (r *Repository) Consume(ctx context.Context, eventID uuid.UUID, hashes []string, now time.Time) (uuid.UUID, error) {
	return r.q.ConsumeEventSignInCode(ctx, postgres.ConsumeEventSignInCodeParams{EventID: eventID, CodeHashes: hashes, Now: now})
}

func (r *Repository) DeleteCodes(ctx context.Context, eventID uuid.UUID) error {
	return r.q.DeleteEventSignInCodes(ctx, eventID)
}

// Lock holds the tries of the event until the transaction ends.
func (r *Repository) Lock(ctx context.Context, eventID uuid.UUID) error {
	return r.q.LockEventSignIn(ctx, eventID)
}

// Failures are the wrong tries of one event since a moment: by this browser, from this address and in all.
type Failures struct{ Browser, Address, Event int64 }

// CountFailures forgets the tries older than since and counts the rest.
func (r *Repository) CountFailures(ctx context.Context, eventID uuid.UUID, browser, address string, since time.Time) (Failures, error) {
	if err := r.q.DeleteOldEventSignInFailures(ctx, since); err != nil {
		return Failures{}, err
	}
	row, err := r.q.CountEventSignInFailures(ctx, postgres.CountEventSignInFailuresParams{EventID: eventID, BrowserHash: browser, AddressHash: address, Since: since})
	return Failures{Browser: row.ByBrowser, Address: row.ByAddress, Event: row.ByEvent}, err
}

func (r *Repository) AddFailure(ctx context.Context, eventID uuid.UUID, browser, address string, at time.Time) error {
	return r.q.CreateEventSignInFailure(ctx, postgres.CreateEventSignInFailureParams{EventID: eventID, BrowserHash: browser, AddressHash: address, CreatedAt: at})
}
