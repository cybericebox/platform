package middleware

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

func TestAsParticipantAsksForASignedInCallerOnly(t *testing.T) {
	eventID, userID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	for name, signedIn := range map[string]bool{"signed in": true, "not signed in": false} {
		t.Run(name, func(t *testing.T) {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Request = httptest.NewRequest(http.MethodGet, "/", nil)
			if signedIn {
				ctx.Request = ctx.Request.WithContext(rbac.ContextWithCurrentUserSession(ctx.Request.Context(), rbac.Claims{UserID: userID}))
			}
			asked := false
			ok := AsParticipant(ctx, eventID, func(got context.Context, gotEvent, gotUser uuid.UUID) (context.Context, error) {
				asked = gotEvent == eventID && gotUser == userID
				return got, nil
			})
			if !ok || asked != signedIn {
				t.Fatalf("ok = %v, asked = %v, want %v", ok, asked, signedIn)
			}
		})
	}
}
