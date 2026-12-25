package assistant_test

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/useCase/assistant"
)

func TestTheSaveStatusFollowsTheStoredSave(t *testing.T) {
	ctx := context.Background()
	s := newSaveRig(t, false)
	status := func() assistant.SaveStatus {
		t.Helper()
		out, err := s.uc.SaveStatus(ctx, userOne, "s1")
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	if got := status(); got != (assistant.SaveStatus{State: assistant.SaveNone}) {
		t.Fatalf("never asked: %+v", got)
	}
	s.importer.err = exerciseModel.ErrExerciseForbidden.Err()
	_, _ = s.save(t)
	if got := status(); got.State != assistantModel.SaveFailed || got.Code != exerciseModel.ErrExerciseForbidden.Err().StatusCode().FullCode() {
		t.Fatalf("failed: %+v", got)
	}
	s.importer.err = nil
	if _, err := s.save(t); err != nil {
		t.Fatal(err)
	}
	if got := status(); got != (assistant.SaveStatus{State: assistantModel.SaveDone, ExerciseID: taskID}) {
		t.Fatalf("done: %+v", got)
	}
}

func TestTheSaveStatusOfAnImageImportIsPendingAndADeadClaimIsNot(t *testing.T) {
	ctx := context.Background()
	s := newSaveRig(t, true)
	s.importer.setJob(running())
	if _, err := s.save(t); err != nil {
		t.Fatal(err)
	}
	if got, err := s.uc.SaveStatus(ctx, userOne, "s1"); err != nil || got.State != assistantModel.SavePending {
		t.Fatalf("running: %+v %v", got, err)
	}
	// A claim of a request that died, without a job.
	s.saves.rows[key("s2", userOne)] = assistantModel.Save{Session: "s2", Author: userOne, State: assistantModel.SavePending}
	if got, err := s.uc.SaveStatus(ctx, userOne, "s2"); err != nil || got.State != assistant.SaveNone {
		t.Fatalf("dead claim: %+v %v", got, err)
	}
}

func TestTheSaveStatusOfAForeignSessionIsNotFound(t *testing.T) {
	ctx := context.Background()
	store := &memSessions{rows: map[string]string{}, authors: map[string]uuid.UUID{}}
	r := enrolledRig(t, func(d *assistant.Dependencies) {
		d.Sessions, d.Saves = store, &memSaves{rows: map[string]assistantModel.Save{}, hash: map[string]string{}}
	})
	r.fake.Assistant = http.HandlerFunc(func(http.ResponseWriter, *http.Request) { t.Error("the brain is not asked") })
	if err := store.Create(ctx, userOne, "s1", "brain:443", time.Now(), time.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := r.uc.SaveStatus(ctx, userOne, "s1"); err != nil {
		t.Fatal(err)
	}
	if _, err := r.uc.SaveStatus(ctx, userTwo, "s1"); !errors.Is(err, assistantModel.ErrAssistantNotFound.Err()) {
		t.Fatalf("somebody else's session: %v", err)
	}
}
