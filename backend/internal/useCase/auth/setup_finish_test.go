package auth_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/pkg/oauth"
	"github.com/cybericebox/platform/backend/pkg/token"
)

// The return from Google on the setup page finishes the registration at once: one write makes the account active and a
// session starts, so closing the tab afterwards loses nothing.
func TestFinishSetupWithGoogle_RegistersAtOnce(t *testing.T) {
	uid := uuid.Must(uuid.NewV7())
	uc, repo := newGoogleUCRedirect(t, &oauth.GoogleUser{GoogleID: "g-7", Email: "s@b.test"}, "https://id.test/profile/?x=1")
	setupToken := liveSetupLink(t, repo, token.MustNew(token.Config{TokenSignature: "test-signing-key-that-is-long-enough"}), uid)
	account := postgres.User{ID: uid, Email: "s@b.test", FirstName: "Ann", LastName: "Lee", Picture: "p", Status: string(userModel.UserStatusIncomplete), Role: "user"}
	repo.EXPECT().GetUserByID(gomock.Any(), uid).Return(account, nil).AnyTimes()
	gomock.InOrder(
		repo.EXPECT().GetUserByProvider(gomock.Any(), gomock.Any()).Return(postgres.User{}, pgx.ErrNoRows),
		repo.EXPECT().CreateUserProvider(gomock.Any(), gomock.Any()).Return(postgres.UserProvider{}, nil),
	)
	repo.EXPECT().GetUserProviders(gomock.Any(), uid).Return([]postgres.UserProvider{{UserID: uid, Provider: "google", ProviderUserID: "g-7"}}, nil)
	repo.EXPECT().UpdateUser(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, arg postgres.UpdateUserParams) (int64, error) {
		if arg.Status != string(userModel.UserStatusActive) || arg.HashedPassword.Valid {
			t.Fatalf("want an active account without a password, got %+v", arg)
		}
		return 1, nil
	})
	repo.EXPECT().CreateSession(gomock.Any(), gomock.Any()).
		Return(postgres.Session{ID: uuid.Must(uuid.NewV7()), UserID: uid, ExpiresAt: time.Now().Add(time.Hour)}, nil)

	cookie, redirect, _, err := uc.FinishSetupWithGoogle(context.Background(), setupToken, "code", "state", nil, authModel.SessionMetadata{})
	if err != nil || cookie == "" || redirect != "https://id.test/profile/?x=1" {
		t.Fatalf("cookie=%q redirect=%q err=%v", cookie, redirect, err)
	}
}
