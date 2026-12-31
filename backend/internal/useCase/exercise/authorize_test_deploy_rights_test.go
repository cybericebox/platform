package exercise_test

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"testing"

	"github.com/gofrs/uuid"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// heldRights are the grants of one person, as they are.
type heldRights rights.Grants

func (h heldRights) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	return rights.Grants(h), nil
}

// A test lab needs the right to test beside the one to edit. Every ready-made role that edits modules holds both, so the only
// role refused here is one an administrator made without the right to test.
func TestAuthorizeTestDeploy_NeedsTheRightToTest(t *testing.T) {
	exerciseID, versionID, variantID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	variants, _ := json.Marshal([]exerciseModel.Variant{{ID: variantID, Topology: exerciseModel.Topology{Devices: []exerciseModel.Device{{Name: "web"}}}}})
	check := func(t *testing.T, held rights.Grants, ofEvent bool) (deploy error, solve bool) {
		t.Helper()
		row := postgres.Exercise{ID: exerciseID}
		if ofEvent {
			row.Scope, row.OwnerEventID = 1, uuid.NullUUID{UUID: rightsEvent, Valid: true}
		}
		q := postgresMocks.NewMockQuerier(gomock.NewController(t))
		q.EXPECT().ListModuleAuthors(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
		q.EXPECT().GetExerciseByID(gomock.Any(), exerciseID).Return(row, nil).AnyTimes()
		q.EXPECT().GetExerciseVersionByID(gomock.Any(), versionID).Return(postgres.ExerciseVersion{ID: versionID, ExerciseID: exerciseID, Variants: variants}, nil).AnyTimes()
		q.EXPECT().GetEventInfrastructureAllowed(gomock.Any(), rightsEvent).Return(true, nil).AnyTimes()
		uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: rights.NewChecker(heldRights(held), rights.FactorsOff, nil), Repo: q, Media: newFakeMedia()})
		actor := exercise.Actor{UserID: uuid.Must(uuid.NewV7())}
		solve, err := uc.MaySolve(context.Background(), actor, exerciseID)
		if err != nil {
			t.Fatal(err)
		}
		return uc.AuthorizeTestDeploy(context.Background(), actor, exerciseID, versionID, variantID), solve
	}
	brain := rights.Grant{Role: "brain", Rights: []rights.Right{rights.BrainUse}}

	editors := 0
	for _, role := range rights.ReadyRoles() {
		if !role.Builtin && !slices.Contains(role.Rights, rights.ModuleEdit) {
			continue
		}
		editors++
		t.Run(role.Key, func(t *testing.T) {
			grant := rights.Grant{Role: role.Key, Full: role.Builtin, Rights: role.Rights}
			held, ofEvent := rights.Grants{All: []rights.Grant{brain}}, false
			switch role.Kind {
			case rights.KindEvent:
				held.Events, ofEvent = map[uuid.UUID][]rights.Grant{rightsEvent: {grant}}, true
			case rights.KindModule:
				held.Modules = map[uuid.UUID][]rights.Grant{exerciseID: {grant}}
			default:
				held.All = append(held.All, grant)
			}
			if deploy, solve := check(t, held, ofEvent); deploy != nil || !solve {
				t.Fatalf("deploy %v, solve %v", deploy, solve)
			}
		})
	}
	if editors < 8 {
		t.Fatalf("only %d ready-made roles edit modules", editors)
	}

	edits := []rights.Right{rights.ModuleList, rights.ModuleOpenFull, rights.ModuleFlagsView, rights.ModuleEdit}
	on := func(list ...rights.Right) rights.Grants {
		return rights.Grants{All: []rights.Grant{brain}, Modules: map[uuid.UUID][]rights.Grant{exerciseID: {{Role: "custom", Rights: list}}}}
	}
	for name, tc := range map[string]struct {
		held   rights.Grants
		allows bool
	}{
		"edits, does not test": {on(edits...), false},
		"edits and tests":      {on(append(slices.Clone(edits), rights.ModuleChecks)...), true},
	} {
		t.Run(name, func(t *testing.T) {
			deploy, solve := check(t, tc.held, false)
			if tc.allows != (deploy == nil) || !tc.allows && !errors.Is(deploy, exerciseModel.ErrExerciseForbidden.Err()) || solve != tc.allows {
				t.Fatalf("deploy %v, solve %v", deploy, solve)
			}
		})
	}
	// Testing alone does not open the working copy of a module the person may not edit.
	if deploy, _ := check(t, on(rights.ModuleList, rights.ModuleOpenFull, rights.ModuleChecks), false); !errors.Is(deploy, exerciseModel.ErrExerciseForbidden.Err()) {
		t.Fatalf("deploy without the right to edit: %v", deploy)
	}
}
