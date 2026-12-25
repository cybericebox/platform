package user

import (
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
)

// lookupsPerMinute bounds how fast one person can search people: a form asks while the person types.
const (
	lookupsPerMinute = 60
	lookupWindow     = time.Minute
)

type (
	personHintResponse struct {
		ID        uuid.UUID `json:"ID"`
		FirstName string    `json:"FirstName"`
		LastName  string    `json:"LastName"`
		Picture   string    `json:"Picture"`
		// EmailHint is the address partly hidden; in full for who may see addresses and for who typed it exactly.
		EmailHint string `json:"EmailHint"`
	}

	peopleLookupResponse struct {
		Items []personHintResponse `json:"Items"`
	}
)

// lookupPeople godoc
// @Summary  Search the people of the platform, to add or replace a person
// @Description At most 10 active accounts, names that start with the text first. A name matches by a part of it, an address only when it is exactly the text. Requires, anywhere (platform, an event or a module), one of roles.grant, groups.manage, event.staff.grant, event.owner.replace, event.create, module.access.grant or module.owner.replace. 60 requests a minute per person.
// @Tags     users
// @Produce  json
// @Param    q  query  string  true  "2 to 100 characters"
// @Success  200  {object}  response.Response{data=peopleLookupResponse}
// @Failure  400  {object}  response.Response
// @Failure  403  {object}  response.Response
// @Failure  429  {object}  response.Response
// @Router   /people/lookup [get]
func (h *Handler) lookupPeople(ctx *gin.Context) {
	ctx.Header("Cache-Control", "private, no-store")
	people, err := h.useCase.LookupPeople(ctx.Request.Context(), ctx.Query("q"))
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := peopleLookupResponse{Items: make([]personHintResponse, len(people))}
	for i, p := range people {
		out.Items[i] = personHintResponse(p)
	}
	response.AbortWithData(ctx, out)
}
