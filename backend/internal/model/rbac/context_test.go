package rbac_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"

	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

func TestCurrentUserSessionContext_RoundTrip(t *testing.T) {
	claims := rbac.Claims{
		UserID:    uuid.Must(uuid.NewV7()),
		SessionID: uuid.Must(uuid.NewV7()),
		Role:      rbac.RoleAdmin,
	}
	ctx := rbac.ContextWithCurrentUserSession(context.Background(), claims)

	got, ok := rbac.CurrentUserSessionFromContext(ctx)
	assert.True(t, ok)
	assert.Equal(t, claims, got)
}

func TestCurrentUserSessionContext_Absent(t *testing.T) {
	if _, ok := rbac.CurrentUserSessionFromContext(context.Background()); ok {
		t.Fatal("empty context must report no session")
	}
}
