package accessRole

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	accessUseCase "github.com/cybericebox/platform/backend/internal/useCase/access"
)

type journalUC struct {
	IUseCase
	filter accessUseCase.JournalFilter
}

func (u *journalUC) AccessJournal(_ context.Context, f accessUseCase.JournalFilter) (accessUseCase.Journal, error) {
	u.filter = f
	return accessUseCase.Journal{}, nil
}

func TestJournalFiltersTakeSeveralValues(t *testing.T) {
	gin.SetMode(gin.TestMode)
	uc := &journalUC{}
	handler := &Handler{useCase: uc}
	first, second := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
	query := "?role=a&role=b"
	for _, name := range []string{"eventID", "moduleID", "personID"} {
		query += "&" + name + "=" + first.String() + "&" + name + "=" + second.String()
	}
	ctx.Request = httptest.NewRequest(http.MethodGet, "/api/access/journal"+query, nil)

	handler.journal(ctx)

	both := []uuid.UUID{first, second}
	require.Equal(t, accessUseCase.JournalFilter{Roles: []string{"a", "b"}, EventIDs: both, ModuleIDs: both, PersonIDs: both}, uc.filter)
}
