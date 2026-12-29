package handler

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// A person who only uses a module downloads the files its published version names; a file of a draft answers them as a
// file that does not exist.
func TestCatalogFileOfADraftIsNotThereForWhoUsesTheModule(t *testing.T) {
	f := newCatalogEntry(t)
	// A newer working copy next to the published version.
	variant := exerciseModel.Variant{ID: uuid.Must(uuid.NewV7()), Tasks: []exerciseModel.Task{{ID: uuid.Must(uuid.NewV7()), Name: "Task",
		Description: []byte(`{"blocks":[]}`), Difficulty: exerciseModel.DifficultyEasy, Key: "task", Check: exerciseModel.FlagCheck("ICE{next}")}}}
	saved, err := exerciseRepo.New(f.db.Queries).ForceUpsertDraft(context.Background(), f.mine, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{variant}}, time.Now(), uuid.NullUUID{})
	require.NoError(t, err)
	draft := saved.ID
	file := func(version uuid.UUID) uuid.UUID {
		id := uuid.Must(uuid.NewV7())
		_, err := f.db.Queries.CreateFile(context.Background(), postgres.CreateFileParams{ID: id, Name: "f", SizeBytes: 1, ContentType: "text/plain",
			ContentHash: id.String(), ObjectKey: id.String(), CreatedBy: uuid.NullUUID{UUID: f.author, Valid: true}, CreatedAt: time.Now()})
		require.NoError(t, err)
		f.exec(`INSERT INTO file_references (file_id, ref_type, ref_id) VALUES ($1, 'exercise_version', $2)`, id, version)
		return id
	}
	open, hidden := file(f.version), file(draft)
	person := func(role string) uuid.UUID {
		id := f.person(uuid.Must(uuid.NewV7()).String()+"@entry.test", "Grantee")
		f.exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, $3)`, f.mine, id, role)
		return id
	}
	meta := func(who, id uuid.UUID) (int, string) {
		return f.call(who, http.MethodGet, "/api/exercises/files/"+id.String()+"/meta")
	}
	uses, reads := person(rights.RoleModuleUses), person(rights.RoleModuleReads)

	code, body := meta(uses, open)
	require.Equal(t, http.StatusOK, code, body)
	code, body = meta(uses, hidden)
	missingCode, missing := meta(uses, uuid.Must(uuid.NewV7()))
	require.Equal(t, missingCode, code, body)
	require.JSONEq(t, missing, body)
	code, body = meta(reads, hidden)
	require.Equal(t, http.StatusOK, code, body)
}
