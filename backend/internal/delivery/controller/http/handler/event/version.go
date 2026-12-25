package event

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
)

// The version of a setting is the moment it was last written. A read answers with it in the ETag header; a write may send
// the version it read in If-Match and is refused with 409 (the event-modified error) when someone else wrote the setting
// since. Without If-Match nothing is checked. The events row (name, schedule, scoring, the event itself), the event
// settings (config, theme, results, stands timing), a form, a stage and the registration form and team fields are each one
// version; a write changes only its own.

// setVersionHeader puts the version of a setting into the response.
func setVersionHeader(ctx *gin.Context, at time.Time) {
	if !at.IsZero() {
		ctx.Header("ETag", eventModel.Version(at))
	}
}

// bindExpectedVersion hands the version of If-Match to the use case through the request context. A malformed value is a 400;
// "*" and no header mean no check. Reads carry no version.
func bindExpectedVersion(ctx *gin.Context) {
	switch ctx.Request.Method {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return
	}
	raw := ctx.GetHeader("If-Match")
	if raw == "" || raw == "*" {
		return
	}
	at, ok := eventModel.ParseVersion(raw)
	if !ok {
		response.AbortWithBadRequest(ctx)
		return
	}
	ctx.Request = ctx.Request.WithContext(eventModel.WithExpectedVersion(ctx.Request.Context(), at))
}
