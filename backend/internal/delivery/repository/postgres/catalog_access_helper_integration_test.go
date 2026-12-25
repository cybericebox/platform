package postgres_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// mustUseEveryModule gives the person the use of every catalog module (and so to read them).
func mustUseEveryModule(t *testing.T, db *testhelpers.TestDB, userID uuid.UUID) {
	t.Helper()
	if _, err := db.Pool.Exec(context.Background(), `UPDATE users SET status = 'active' WHERE id = $1`, userID); err != nil {
		t.Fatalf("activate: %v", err)
	}
	if _, err := db.Pool.Exec(context.Background(), `INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'module_uses') ON CONFLICT DO NOTHING`, userID); err != nil {
		t.Fatalf("give the use of modules: %v", err)
	}
}

// mustShareWithEvents opens a catalog module to the given events: it is closed until then.
func mustShareWithEvents(t *testing.T, db *testhelpers.TestDB, id uuid.UUID, eventIDs ...uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	if _, err := db.Pool.Exec(ctx, `UPDATE exercises SET access_level = $2 WHERE id = $1`, id, int16(exerciseModel.AccessSelectedEvents)); err != nil {
		t.Fatalf("share module: %v", err)
	}
	if err := exerciseRepo.New(db.Queries).ReplaceAccessEvents(ctx, id, eventIDs); err != nil {
		t.Fatalf("share module: %v", err)
	}
}
