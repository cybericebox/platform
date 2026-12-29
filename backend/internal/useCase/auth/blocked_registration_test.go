package auth_test

import (
	"context"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/pkg/oauth"
)

// Registering on a blocked account is answered as registering on any account that exists: nothing is linked,
// confirmed or mailed.
func TestRegistrationLeavesABlockedAccountAlone(t *testing.T) {
	blocked := postgres.User{ID: uuid.Must(uuid.NewV7()), Status: string(userModel.UserStatusBlocked)}

	google, repo := newGoogleUC(t, &oauth.GoogleUser{GoogleID: "g-9", Email: "blocked@b.test"})
	repo.EXPECT().GetUserByProvider(gomock.Any(), gomock.Any()).Return(postgres.User{}, pgx.ErrNoRows)
	repo.EXPECT().GetUserByEmail(gomock.Any(), "blocked@b.test").Return(blocked, nil)
	if _, err := google.BeginGoogleRegistration(context.Background(), "code", "state", authModel.SessionMetadata{}); !errors.Is(err, authModel.ErrAuthAccountExistsSignIn.Err()) {
		t.Fatalf("want ErrAuthAccountExistsSignIn, got %v", err)
	}

	mail, mailRepo, _, notifier := newSignupUC(t)
	mailRepo.EXPECT().GetUserByEmail(gomock.Any(), "blocked@b.test").Return(blocked, nil)
	if err := mail.BeginEmailRegistration(context.Background(), "blocked@b.test", ""); err != nil {
		t.Fatal(err)
	}
	if notifier.calls != 0 {
		t.Fatalf("mailed %d times", notifier.calls)
	}
}
