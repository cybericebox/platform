package event_test

import (
	"context"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/event"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// jurorUC is the event of a person who decides the cases and does not work on the attempts: the jury.
type jurorUC struct {
	*fairPlayHTTPUC
	jury, holds bool
}

func (u jurorUC) RequireEventRight(_ context.Context, _, _ uuid.UUID, right rights.Right) error {
	switch right {
	case rights.EventOpen, rights.EventVerdictsDecide, rights.EventFairplayView, rights.EventAnswersView:
		if u.holds {
			return nil
		}
	}
	return eventManagerModel.ErrEventManagementForbidden.Err()
}
func (u jurorUC) EventKeys(context.Context, uuid.UUID, rbac.Claims) ([]authz.Key, error) {
	return nil, nil
}
func (u jurorUC) GetEvent(context.Context, uuid.UUID) (eventUseCase.EventView, error) {
	return eventUseCase.EventView{}, nil
}

func jurorRouter(uc event.IUseCase, actor uuid.UUID) *gin.Engine {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.Use(response.WithErrorHandler)
	router.Use(func(ctx *gin.Context) {
		ctx.Request = ctx.Request.WithContext(rbac.ContextWithCurrentUserSession(ctx.Request.Context(), rbac.Claims{UserID: actor, Role: rbac.RoleUser}))
		ctx.Next()
	})
	event.NewEventAPIHandler(uc, allowEventCRUD{}).Init(router.Group("api"))
	return router
}
