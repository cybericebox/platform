package eventStaff

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/audit"
	eventStaffUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventStaff"
)

type byAccountUC struct {
	IUseCase
	grant eventStaffUseCase.GrantInput
	head  eventStaffUseCase.HeadInput
}

func (u *byAccountUC) GrantStaff(_ context.Context, _ uuid.UUID, in eventStaffUseCase.GrantInput) (eventStaffUseCase.GrantResult, error) {
	u.grant = in
	return eventStaffUseCase.GrantResult{Email: "secret@example.test", Role: in.Role}, nil
}

func (u *byAccountUC) SetHead(_ context.Context, _ uuid.UUID, in eventStaffUseCase.HeadInput) (eventStaffUseCase.HeadResult, error) {
	u.head = in
	return eventStaffUseCase.HeadResult{Email: "secret@example.test"}, nil
}

// A person is named by the address or by the account, never both; an account chosen from the search never gives its
// address away.
func TestStaffAndHeadTakeAnAccount(t *testing.T) {
	gin.SetMode(gin.TestMode)
	uc := &byAccountUC{}
	h := &Handler{useCase: uc}
	person := uuid.Must(uuid.NewV7()).String()
	var created []string
	call := func(handle gin.HandlerFunc, body string) (int, string) {
		w := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(w)
		ctx.Params = gin.Params{{Key: "id", Value: uuid.Must(uuid.NewV7()).String()}}
		ctx.Request = httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		handle(ctx)
		created = audit.Created(ctx)
		return ctx.Writer.Status(), w.Body.String()
	}
	for _, handle := range []gin.HandlerFunc{h.grant, h.setHead} {
		for _, bad := range []string{`{"Role":"event_jury"}`, `{"Role":"event_jury","Email":"a@b.test","UserID":"` + person + `"}`} {
			uc.grant, uc.head = eventStaffUseCase.GrantInput{}, eventStaffUseCase.HeadInput{}
			call(handle, bad)
			require.Empty(t, uc.grant.Role+uc.grant.Email+uc.head.Email, bad)
			require.True(t, uc.head.UserID.IsNil() && uc.grant.UserID.IsNil(), bad)
		}
		code, body := call(handle, `{"Role":"event_jury","UserID":"`+person+`"}`)
		require.Equal(t, http.StatusOK, code, body)
		require.NotContains(t, body, "secret@example.test")
		require.Contains(t, created, "user:"+person, "the audit entry names the chosen account")
		require.Contains(t, []string{uc.grant.UserID.String(), uc.head.UserID.String()}, person)
	}
}
