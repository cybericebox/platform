package user

import (
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
)

func TestParsePeopleFilter(t *testing.T) {
	parse := func(query string) (authUseCase.PeopleFilter, error) {
		ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
		ctx.Request = httptest.NewRequest("GET", "/users?"+query, nil)
		return parsePeopleFilter(ctx)
	}
	a, b := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())

	got, err := parse("group=" + a.String() + "&group=" + b.String() + "&event=" + a.String() + "&active=30")
	require.NoError(t, err)
	require.Equal(t, authUseCase.PeopleFilter{
		GroupIDs: []uuid.UUID{a, b}, EventIDs: []uuid.UUID{a}, EventPart: authUseCase.PartParticipants, ActiveDays: 30,
	}, got)
	got, err = parse("eventPart=everyone")
	require.NoError(t, err)
	require.Equal(t, authUseCase.PartEveryone, got.EventPart)

	for _, query := range []string{
		"group=x", "group=", "event=" + uuid.Nil.String(), "eventPart=owner", "active=0", "active=366", "active=-1", "active=week",
	} {
		_, err = parse(query)
		require.Error(t, err, query)
	}
}
