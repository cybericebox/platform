package auth_test

import (
	"context"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/pkg/oauth"
	"github.com/cybericebox/platform/backend/pkg/token"
)

// An unfinished account that already has another Google identity: a second Google account of the same address gets a
// clear refusal, and nothing is linked, replaced or signed in, on the setup page and at the sign-in alike.
func TestSecondGoogleOfAnUnfinishedAccountIsRefused(t *testing.T) {
	uid := uuid.Must(uuid.NewV7())
	account := postgres.User{ID: uid, Email: "a@b.test", Status: string(userModel.UserStatusIncomplete), Role: "user"}
	taken := &pgconn.PgError{Code: "23505", ConstraintName: "user_provider_user_kind_uidx"}
	gu := &oauth.GoogleUser{GoogleID: "g-new", Email: "a@b.test", EmailVerified: true}

	refused := func(t *testing.T, repoSetup func(), call func() error) {
		t.Helper()
		repoSetup()
		if err := call(); !errors.Is(err, authModel.ErrAuthGoogleOtherLinked.Err()) {
			t.Fatalf("want ErrAuthGoogleOtherLinked, got %v", err)
		}
	}
	t.Run("sign-in", func(t *testing.T) {
		uc, repo := newGoogleUC(t, gu)
		refused(t, func() {
			repo.EXPECT().GetUserByProvider(gomock.Any(), gomock.Any()).Return(postgres.User{}, pgx.ErrNoRows)
			repo.EXPECT().GetUserByEmail(gomock.Any(), "a@b.test").Return(account, nil)
			repo.EXPECT().CreateUserProvider(gomock.Any(), gomock.Any()).Return(postgres.UserProvider{}, taken)
		}, func() error {
			_, _, err := uc.GoogleAuth(context.Background(), "code", "state", authModel.SessionMetadata{})
			return err
		})
	})
	t.Run("setup page", func(t *testing.T) {
		uc, repo := newGoogleUC(t, gu)
		setupToken := liveSetupLink(t, repo, token.MustNew(token.Config{TokenSignature: "test-signing-key-that-is-long-enough"}), uid)
		refused(t, func() {
			repo.EXPECT().GetUserByID(gomock.Any(), uid).Return(account, nil)
			repo.EXPECT().GetUserByProvider(gomock.Any(), gomock.Any()).Return(postgres.User{}, pgx.ErrNoRows)
			repo.EXPECT().CreateUserProvider(gomock.Any(), gomock.Any()).Return(postgres.UserProvider{}, taken)
		}, func() error {
			_, _, _, err := uc.FinishSetupWithGoogle(context.Background(), setupToken, "code", "state", nil, authModel.SessionMetadata{})
			return err
		})
	})
}
