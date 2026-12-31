package exercise_test

import (
	"context"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// Who decides by the right to manage modules does not accept their own offer; the full access of the platform may.
func TestWhoDecidesDoesNotAcceptTheirOwnModule(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	person := func(email, role string) uuid.UUID {
		user := userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), email, importJobT0)
		_, err := userRepo.New(db.Queries).Create(ctx, user)
		require.NoError(t, err)
		_, err = db.Pool.Exec(ctx, `UPDATE users SET status = 'active' WHERE id = $1`, user.ID)
		require.NoError(t, err)
		if role != "" {
			testhelpers.GiveRole(t, db, user.ID, role)
		}
		return user.ID
	}
	manager := person("manager@test.test", rights.RoleCatalogManager)
	full := person("full@test.test", "super_admin")
	author := person("author@test.test", "")

	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: rights.NewChecker(rightsRepo.New(db.Queries), rights.FactorsOff, nil), Repo: db.Queries, Media: newFakeMedia(),
		CatalogUoW: postgres.NewUnitOfWorker[exercise.CatalogRepository](postgres.NewUoWFactory(db.Pool))})
	repo := exerciseRepo.New(db.Queries)
	offer := func(name string, by uuid.UUID) uuid.UUID {
		module, err := exerciseModel.NewExercise(name, "text", nil, by, importJobT0)
		require.NoError(t, err)
		module, err = repo.Create(ctx, module)
		require.NoError(t, err)
		version := exerciseModel.ExerciseVersion{Name: name, Variants: []exerciseModel.Variant{{Tasks: []exerciseModel.Task{{Name: "task", Difficulty: exerciseModel.DifficultyEasy, Check: exerciseModel.FlagCheck("ICE{own}")}}}}}
		_, err = repo.ForceUpsertDraft(ctx, module.ID, uuid.Must(uuid.NewV7()), version, importJobT0, uuid.NullUUID{})
		require.NoError(t, err)
		_, err = repo.Publish(ctx, module.ID, importJobT0)
		require.NoError(t, err)
		proposal, err := uc.ProposeExercise(ctx, exercise.Actor{UserID: by}, module.ID, "")
		require.NoError(t, err)
		return proposal.ID
	}

	// writes gives the person a role on the module of one offer, by themselves or through a group.
	group := uuid.Must(uuid.NewV7())
	_, err := db.Pool.Exec(ctx, `INSERT INTO access_groups (id, name) VALUES ($1, 'writers')`, group)
	require.NoError(t, err)
	_, err = db.Pool.Exec(ctx, `INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, group, manager)
	require.NoError(t, err)
	writes := func(proposal, subject uuid.UUID, kind, role string) {
		_, err := db.Pool.Exec(ctx, `INSERT INTO module_access_grants (exercise_id, subject_type, subject_id, role_key, reason)
			SELECT exercise_id, $2, $3, $4, 'test' FROM exercise_proposals WHERE id = $1`, proposal, kind, subject, role)
		require.NoError(t, err)
	}

	cases := []struct {
		name           string
		decider, owner uuid.UUID
		subject        uuid.UUID
		kind, role     string
		may            bool
	}{
		{name: "a manager, their own", decider: manager, owner: manager},
		{name: "a manager, somebody else's", decider: manager, owner: author, may: true},
		{name: "a manager, co-author of it", decider: manager, owner: author, subject: manager, kind: "user", role: rights.RoleModuleAuthor},
		{name: "a manager, editor through a group", decider: manager, owner: author, subject: group, kind: "group", role: rights.RoleModuleEditor},
		{name: "a manager, only reads it", decider: manager, owner: author, subject: manager, kind: "user", role: rights.RoleModuleReads, may: true},
		{name: "full access, their own", decider: full, owner: full, may: true},
		{name: "full access, somebody else's", decider: full, owner: author, may: true},
	}
	for i, c := range cases {
		id := offer("Module "+string(rune('A'+i)), c.owner)
		if c.role != "" {
			writes(id, c.subject, c.kind, c.role)
		}
		actor := exercise.Actor{UserID: c.decider}
		waiting, err := uc.ListProposals(ctx, actor, "pending")
		require.NoError(t, err)
		found := false
		for _, p := range waiting {
			if p.ID == id {
				found = true
				require.Equal(t, c.may, p.CanAccept, c.name)
			}
		}
		require.True(t, found, c.name)
		_, err = uc.ApproveProposal(ctx, actor, id, "")
		if c.may {
			require.NoError(t, err, c.name)
			continue
		}
		require.True(t, errors.Is(err, exerciseModel.ErrExerciseProposalOwn.Err()), "%s: %v", c.name, err)
		// Returning or declining one's own stays possible: it opens nothing.
		_, err = uc.ReturnProposal(ctx, actor, id, "later")
		require.NoError(t, err, c.name)
	}
}
