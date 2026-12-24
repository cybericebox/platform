package auth_test

import (
	"context"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	authModel "github.com/cybericebox/backend/internal/model/auth"
	"github.com/cybericebox/backend/internal/model/rbac"
	secondFactorModel "github.com/cybericebox/backend/internal/model/secondFactor"
	userModel "github.com/cybericebox/backend/internal/model/user"
	authUseCase "github.com/cybericebox/backend/internal/useCase/auth"
)

func unconfirmed(ctx context.Context) context.Context {
	return secondFactorModel.WithConfirmation(ctx, func(context.Context) error { return secondFactorModel.ErrStepUpRequired.Err() })
}

// Blocking a person who holds nothing is routine; blocking somebody with a role asks a fresh confirmation.
func TestBlockingSomebodyWithARoleIsConfirmed(t *testing.T) {
	for role, asked := range map[rbac.Role]bool{rbac.RoleUser: false, rbac.RoleAdminViewer: true, rbac.RoleAdmin: true} {
		t.Run(string(role), func(t *testing.T) {
			uc, repo := newAdminUC(t)
			uid := uuid.Must(uuid.NewV7())
			holdsRole(uid, role)
			repo.EXPECT().GetUserByID(gomock.Any(), uid).Return(postgres.User{ID: uid, Role: string(role), Status: "active"}, nil)
			if !asked {
				repo.EXPECT().CountUsers(gomock.Any(), gomock.Any()).Return(int64(2), nil).AnyTimes()
				repo.EXPECT().UpdateUser(gomock.Any(), gomock.Any()).Return(int64(1), nil)
				repo.EXPECT().RevokeUserSessions(gomock.Any(), gomock.Any()).Return(revokedRows(0), nil)
				repo.EXPECT().DeleteAllUserDraftKeys(gomock.Any(), uid).Return(int64(0), nil)
			}
			err := uc.UpdateUserStatus(unconfirmed(adminCtx(rbac.RoleSuperAdmin)), uid, userModel.UserStatusBlocked)
			if asked != errors.Is(err, secondFactorModel.ErrStepUpRequired.Err()) || (!asked && err != nil) {
				t.Fatalf("asked=%v, err=%v", asked, err)
			}
		})
	}
}

// An administrator blocks nobody who holds full access, one by one or among others.
func TestAnAdministratorCannotBlockFullAccess(t *testing.T) {
	uc, repo := newAdminUC(t)
	root := uuid.Must(uuid.NewV7())
	holdsRole(root, rbac.RoleSuperAdmin)
	repo.EXPECT().GetUserByID(gomock.Any(), root).Return(postgres.User{ID: root, Role: string(rbac.RoleSuperAdmin), Status: "active"}, nil).AnyTimes()

	err := uc.UpdateUserStatus(adminCtx(rbac.RoleAdmin), root, userModel.UserStatusBlocked)
	if !errors.Is(err, authModel.ErrInsufficientPermission.Err()) {
		t.Fatalf("single: %v", err)
	}
	results, err := uc.BulkUserAction(adminCtx(rbac.RoleAdmin), authUseCase.BulkBlock, []uuid.UUID{root})
	if err != nil {
		t.Fatalf("bulk: %v", err)
	}
	if len(results) != 1 || !errors.Is(results[0].Err, authModel.ErrInsufficientPermission.Err()) {
		t.Fatalf("bulk results %+v", results)
	}
}
