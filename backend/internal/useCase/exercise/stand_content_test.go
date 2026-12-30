package exercise_test

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/gofrs/uuid"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	"github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

func standVersion(file uuid.UUID) exercise.VersionView {
	return exercise.VersionView{Variants: []exerciseModel.Variant{{
		Tasks: []exerciseModel.Task{{Name: "Root", Check: exerciseModel.Check{State: &exerciseModel.StateCheck{Conditions: []exerciseModel.Condition{{Timeout: "SECRET-CHECK"}}}}}},
		Topology: exerciseModel.Topology{
			Variables: []exerciseModel.Variable{{Name: "user", Value: "SECRET-VALUE", Template: "SECRET-TEMPLATE"}},
			Devices: []exerciseModel.Device{{
				Name: "web", Image: "nginx:1", Command: []string{"SECRET-COMMAND"}, Args: []string{"SECRET-ARG"},
				Access: []exerciseModel.Access{{Kind: exerciseModel.AccessHTTP, Port: 80}},
				Bootstrap: exerciseModel.Bootstrap{Script: "SECRET-SCRIPT", Env: []exerciseModel.EnvVar{{Name: "SECRET-ENV", Value: "SECRET-ENV-VALUE"}},
					Files: []exerciseModel.BootstrapFile{{Path: "/SECRET-PATH", Content: "SECRET-CONTENT", Source: &exerciseModel.AttachmentRef{FileID: file, Name: "SECRET-SOURCE"}}}},
			}},
		},
		Defender:  &exerciseModel.Defender{Credentials: []exerciseModel.DefenderCredential{{Device: "web", Value: "SECRET-CREDENTIAL"}}},
		Opponents: []exerciseModel.Opponent{{Brief: "SECRET-BRIEF"}},
	}}, FileHashes: map[uuid.UUID]string{file: "SECRET-HASH"}}
}

// Who may not change a module sees its machines and access, and nothing of what runs in them.
func TestWithoutStandKeepsTheShapeAndDropsWhatRuns(t *testing.T) {
	file := uuid.Must(uuid.NewV7())
	original := standVersion(file)
	out, err := json.Marshal(exercise.WithoutStand(original))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(out), "SECRET") {
		t.Fatalf("the stand leaks: %s", out)
	}
	for _, want := range []string{"nginx:1", `"web"`, `"port":80`, `"user"`} {
		if !strings.Contains(string(out), want) {
			t.Errorf("the shape lost %s: %s", want, out)
		}
	}
	kept, _ := json.Marshal(original)
	if strings.Count(string(kept), "SECRET") < 10 {
		t.Fatalf("the original was changed: %s", kept)
	}
}

func TestStandIsForWhoMayChangeTheModule(t *testing.T) {
	want := map[string]bool{
		rights.RoleFullAccess: true, rights.RoleAdministrator: true, rights.RoleObserver: false,
		rights.RoleModuleUses: false, rights.RoleModuleReads: false, rights.RoleModuleEditor: true,
	}
	for role, sees := range want {
		t.Run(role, func(t *testing.T) {
			uc, q := rightsUseCase(t, rightsCase{role: role})
			module := uuid.Must(uuid.NewV7())
			q.EXPECT().GetExerciseByID(gomock.Any(), module).Return(postgres.Exercise{ID: module}, nil)
			access, err := uc.AuthorizeExercise(context.Background(), exercise.Actor{UserID: uuid.Must(uuid.NewV7())}, module, exercise.ActionReadPublished)
			if err != nil || access.Stand != sees {
				t.Fatalf("stand=%v err=%v", access.Stand, err)
			}
		})
	}
}

// A file a device is given is not downloaded by its id either; a file the participants are offered is.
func TestStandFileIsNotDownloadedByAReader(t *testing.T) {
	standFile, attachment := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	variants, err := json.Marshal([]exerciseModel.Variant{{
		Tasks: []exerciseModel.Task{{Attachments: []exerciseModel.AttachmentRef{{FileID: attachment}}}},
		Topology: exerciseModel.Topology{Devices: []exerciseModel.Device{{Bootstrap: exerciseModel.Bootstrap{
			Files: []exerciseModel.BootstrapFile{{Path: "/x", Source: &exerciseModel.AttachmentRef{FileID: standFile}}}}}}},
	}})
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		role    string
		file    uuid.UUID
		allowed bool
	}{
		{rights.RoleModuleReads, standFile, false}, {rights.RoleModuleReads, attachment, true},
		{rights.RoleObserver, standFile, false}, {rights.RoleModuleEditor, standFile, true},
	} {
		uc, q := rightsUseCase(t, rightsCase{role: c.role})
		module := uuid.Must(uuid.NewV7())
		q.EXPECT().ListFileExerciseIDs(gomock.Any(), gomock.Any()).Return([]uuid.UUID{module}, nil)
		q.EXPECT().GetExerciseByID(gomock.Any(), module).Return(postgres.Exercise{ID: module}, nil)
		q.EXPECT().ListExerciseVersions(gomock.Any(), module).Return([]postgres.ExerciseVersion{{ID: uuid.Must(uuid.NewV7()), ExerciseID: module, Status: "published", Variants: variants}}, nil).AnyTimes()
		q.EXPECT().IsFileInPublishedExerciseVersion(gomock.Any(), gomock.Any()).Return(true, nil).AnyTimes()
		err := uc.AuthorizeFileDownload(context.Background(), exercise.Actor{UserID: uuid.Must(uuid.NewV7())}, mediaModel.File{ID: c.file})
		if c.allowed != (err == nil) || err != nil && !errors.Is(err, mediaModel.ErrFileNotFound.Err()) {
			t.Errorf("%s: %v", c.role, err)
		}
	}
}

// The right to export is given on purpose: who holds it takes the archive, and needs no right to change the module.
// Who only reads or uses takes none.
func TestExportIsForWhoWasGivenTheRight(t *testing.T) {
	for role, may := range map[string]bool{
		rights.RoleModuleExport: true, rights.RoleModuleReads: false, rights.RoleModuleUses: false, rights.RoleObserver: false,
	} {
		t.Run(role, func(t *testing.T) {
			uc, q := rightsUseCase(t, rightsCase{role: role})
			module := uuid.Must(uuid.NewV7())
			q.EXPECT().GetExerciseByID(gomock.Any(), module).Return(postgres.Exercise{ID: module}, nil).AnyTimes()
			err := uc.AuthorizeExport(context.Background(), exercise.Actor{UserID: uuid.Must(uuid.NewV7())}, []uuid.UUID{module})
			if may != (err == nil) {
				t.Fatalf("export: %v", err)
			}
		})
	}
}
