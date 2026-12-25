package accessGroup_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
)

func unconfirmed(ctx context.Context) context.Context {
	return secondFactorModel.WithConfirmation(ctx, func(context.Context) error { return secondFactorModel.ErrStepUpRequired.Err() })
}

// Deleting a group asks a confirmation when it has people: it takes from them what the group gives. An empty one goes
// without it.
func TestDeletingAGroupWithMembersIsConfirmed(t *testing.T) {
	h, ctx := setup(rights.RoleFullAccess, nil)
	with, empty := h.repo.addGroup(false), h.repo.addGroup(false)
	h.repo.members[with] = []uuid.UUID{id()}

	isErr(t, h.uc.ArchiveGroup(unconfirmed(ctx), with), secondFactorModel.ErrStepUpRequired)
	assert.Zero(t, h.uow.saved)
	require.NoError(t, h.uc.ArchiveGroup(unconfirmed(ctx), empty))
	require.NoError(t, h.uc.ArchiveGroup(ctx, with), "confirmed, it goes")
}
