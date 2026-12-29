package auth_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/pkg/oauth"
)

// A sign-in by Google is journalled as the others are, a refused one too.
func TestGoogleSignInIsJournalled(t *testing.T) {
	uc, repo := newGoogleUCRedirect(t, &oauth.GoogleUser{GoogleID: "g-1", Email: "a@b.test"}, "")
	user := uuid.Must(uuid.NewV7())
	repo.EXPECT().GetUserByProvider(gomock.Any(), gomock.Any()).
		Return(postgres.User{ID: user, Status: string(userModel.UserStatusBlocked)}, nil)

	_, _, _ = uc.GoogleAuth(context.Background(), "code", "state", authModel.SessionMetadata{})

	got := signInAttemptsOf(t)
	if len(got) != 1 || got[0].Method != "google" || got[0].Outcome != "blocked" || got[0].UserID.UUID != user {
		t.Fatalf("journal %+v", got)
	}
}
