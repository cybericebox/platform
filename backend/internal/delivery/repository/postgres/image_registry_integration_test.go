package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/imageRegistryRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

func TestImageRegistrySettingsSingletonRoundTrip(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := imageRegistryRepo.New(db.Queries)
	t0 := time.Date(2026, 10, 17, 9, 0, 0, 0, time.UTC)

	if _, err := repo.Get(ctx); !repositoryTools.IsObjectNotFoundError(err) {
		t.Fatalf("empty table should be not found, got %v", err)
	}

	first, err := imageRegistryModel.NewSettings("dockerhub", "acme", "acme/platform", t0)
	if err != nil {
		t.Fatal(err)
	}
	first.SetTokens("sealed-push", "sealed-pull", t0)
	if err := repo.Save(ctx, first); err != nil {
		t.Fatalf("save: %v", err)
	}
	got, err := repo.Get(ctx)
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	if got.Provider != imageRegistryModel.ProviderDockerHub || got.Account != "acme" || got.Repository != "acme/platform" ||
		got.PushTokenCiphertext != "sealed-push" || got.PullTokenCiphertext != "sealed-pull" || !got.UpdatedAt.Equal(t0) {
		t.Fatalf("round trip: %+v", got)
	}

	// A second save replaces the one row.
	t1 := t0.Add(time.Hour)
	second, _ := imageRegistryModel.NewSettings("ghcr", "octo", "octo/tasks", t1)
	second.SetTokens("sealed-push-2", "", t1)
	if err := repo.Save(ctx, second); err != nil {
		t.Fatalf("second save: %v", err)
	}
	got, err = repo.Get(ctx)
	if err != nil {
		t.Fatalf("get after replace: %v", err)
	}
	if got.Provider != imageRegistryModel.ProviderGHCR || got.Repository != "octo/tasks" ||
		got.PushTokenCiphertext != "sealed-push-2" || got.PullTokenCiphertext != "" || !got.UpdatedAt.Equal(t1) {
		t.Fatalf("replace: %+v", got)
	}
	var rows int
	if err := db.Pool.QueryRow(ctx, "SELECT count(*) FROM image_registry_settings").Scan(&rows); err != nil || rows != 1 {
		t.Fatalf("singleton rows=%d err=%v", rows, err)
	}

	if err := repo.Delete(ctx); err != nil {
		t.Fatalf("delete: %v", err)
	}
	if _, err := repo.Get(ctx); !repositoryTools.IsObjectNotFoundError(err) {
		t.Fatalf("deleted settings should be not found, got %v", err)
	}
}

// The periodic check result is a narrow write guarded by updated_at: a result for settings that were replaced
// meanwhile is dropped, and a whole-row save keeps the checks it is given.
func TestImageRegistryChecksAreGuardedByTheSettingsVersion(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := imageRegistryRepo.New(db.Queries)
	t0 := time.Date(2026, 10, 18, 9, 0, 0, 0, time.UTC)

	s, _ := imageRegistryModel.NewSettings("ghcr", "acme", "acme/platform", t0)
	s.SetTokens("sealed-push", "sealed-pull", t0)
	s.Verified(true, t0)
	if err := repo.Save(ctx, s); err != nil {
		t.Fatal(err)
	}
	got, err := repo.Get(ctx)
	if err != nil || got.PushCheck.State != imageRegistryModel.CheckOK || !got.PushCheck.CheckedAt.Equal(t0) || got.PullCheck.State != imageRegistryModel.CheckOK {
		t.Fatalf("saved checks: %+v err %v", got, err)
	}

	broken := imageRegistryModel.Check{State: imageRegistryModel.CheckBroken, CheckedAt: t0.Add(time.Hour), Reason: imageRegistryModel.ReasonUnauthorized, AttemptedAt: t0.Add(time.Hour)}
	if stored, err := repo.SaveChecks(ctx, t0, broken, imageRegistryModel.Check{}); err != nil || !stored {
		t.Fatalf("save checks: %v %v", stored, err)
	}
	got, _ = repo.Get(ctx)
	if got.PushCheck != broken || got.PullCheck != (imageRegistryModel.Check{}) || got.PushTokenCiphertext != "sealed-push" {
		t.Fatalf("after save checks: %+v", got)
	}

	// the settings are saved again (tokens replaced): a result for the old version is dropped
	s.SetTokens("sealed-push-2", "", t0.Add(2*time.Hour))
	s.Verified(false, t0.Add(2*time.Hour))
	if err := repo.Save(ctx, s); err != nil {
		t.Fatal(err)
	}
	if stored, err := repo.SaveChecks(ctx, t0, broken, broken); err != nil || stored {
		t.Fatalf("stale result stored: %v %v", stored, err)
	}
	got, _ = repo.Get(ctx)
	if got.PushCheck.State != imageRegistryModel.CheckOK {
		t.Fatalf("stale result overwrote the fresh one: %+v", got.PushCheck)
	}
}
