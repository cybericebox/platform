package postgres_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/repository/exerciseRepo"
	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
	"github.com/cybericebox/backend/internal/testhelpers"
)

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
