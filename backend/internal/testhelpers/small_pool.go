package testhelpers

import (
	"context"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// Limit puts the database behind a pool of at most conns connections, for a test of calls that wait for one
// another: a call that asks for a second connection while it holds one then stops instead of passing by chance.
// Call it before anything is built on the database, and give the calls under test a context with a deadline.
func (db *TestDB) Limit(t *testing.T, conns int32) {
	t.Helper()
	cfg := db.Pool.Config()
	cfg.MaxConns, cfg.MinConns = conns, 0
	pool, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		t.Fatalf("open the small pool: %v", err)
	}
	// Closed before the pool of the database: cleanups run last in, first out.
	t.Cleanup(pool.Close)
	db.Pool, db.Queries = pool, postgres.New(pool)
}
