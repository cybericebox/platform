package routerights

import (
	"errors"
	"strings"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	"github.com/cybericebox/platform/backend/pkg/err"
)

// ActionContext is the key of the refusal's public context that names the action to confirm.
const ActionContext = "action"

// actions names what a confirmation is for, by route. The refusal carries the code (Status.Context.action), the site
// hands it to the confirmation page, and only that page turns it into words: a text in the address could be anybody's.
// A test keeps the list as complete as the table of confirmations.
var actions = map[string]string{
	"POST /access/roles":                        "role.save",
	"PATCH /access/roles/:key":                  "role.save",
	"DELETE /access/roles/:key":                 "role.delete",
	"POST /events/:id/manage/roles":             "role.save",
	"PATCH /events/:id/manage/roles/:key":       "role.save",
	"DELETE /events/:id/manage/roles/:key":      "role.delete",
	"POST /access/grants":                       "role.give",
	"DELETE /access/grants/:grantID":            "role.take",
	"POST /events/:id/manage/grants":            "role.give",
	"DELETE /events/:id/manage/grants/:grantID": "role.take",
	"PATCH /users/:userID/role":                 "role.give",

	"DELETE /access/groups/:id":                 "group.delete",
	"DELETE /access/groups/:id/members/:userID": "group.members",
	"PUT /access/groups/:id/members/:userID":    "group.members",

	"DELETE /users/:userID":            "user.delete",
	"PATCH /users/:userID/status":      "user.block",
	"POST /users/bulk/block":           "user.block",
	"POST /users/:userID/sessions/end": "user.sessions",
	"POST /users/bulk/end-sessions":    "user.sessions",

	"DELETE /events/:id":                                        "event.delete",
	"PUT /events/:id/manage/head":                               "event.owner",
	"POST /events/:id/manage/staff":                             "event.team",
	"DELETE /events/:id/manage/staff/:staffID":                  "event.team",
	"PATCH /events/:id/manage/staff/:staffID":                   "event.team",
	"DELETE /events/:id/managers/:userID":                       "event.team",
	"PUT /events/:id/managers/:userID":                          "event.team",
	"POST /events/:id/manage/participants/:userID/sign-in-code": "event.signInAs",

	"PUT /events/:id/manage/mail/identity":               "mail.sender",
	"PUT /mail/settings/identity":                        "mail.sender",
	"DELETE /events/:id/manage/mail/smtp":                "mail.server",
	"PUT /events/:id/manage/mail/smtp":                   "mail.server",
	"POST /mail/settings/providers":                      "mail.server",
	"DELETE /mail/settings/providers/:providerId":        "mail.server",
	"PUT /mail/settings/providers/:providerId":           "mail.server",
	"PATCH /mail/settings/providers/:providerId/enabled": "mail.server",
	"PUT /mail/settings/providers/order":                 "mail.server",
	"POST /events/:id/manage/mail/smtp/test":             "mail.check",
	"POST /mail/settings/providers/:providerId/test":     "mail.check",
	"POST /mail/settings/providers/test":                 "mail.check",

	"POST /events/:id/manage/registry-secrets":                 "registry.save",
	"DELETE /events/:id/manage/registry-secrets/:secretId":     "registry.save",
	"PUT /events/:id/manage/registry-secrets/:secretId":        "registry.save",
	"DELETE /settings/image-registry":                          "registry.save",
	"PUT /settings/image-registry":                             "registry.save",
	"POST /settings/image-registry/repositories":               "registry.check",
	"POST /settings/image-registry/check":                      "registry.check",
	"POST /events/:id/manage/registry-secrets/:secretId/check": "registry.check",

	"DELETE /exercises/:id":                 "module.delete",
	"PUT /exercises/:id/owner":              "module.owner",
	"POST /exercises/:id/grants":            "module.access",
	"PATCH /exercises/:id/grants/:grantID":  "module.access",
	"DELETE /exercises/:id/grants/:grantID": "module.access",
	"POST /exercises/export":                "module.export",

	"POST /brain/connection":                                                                      "brain.connect",
	"DELETE /brain/connection":                                                                    "brain.disconnect",
	"POST /infrastructure/agents":                                                                 "agent.add",
	"DELETE /infrastructure/agents/:agentID":                                                      "agent.delete",
	"PUT /infrastructure/agents/:agentID":                                                         "agent.save",
	"POST /infrastructure/agents/:agentID/check":                                                  "agent.check",
	"POST /infrastructure/agents/:agentID/reconnect":                                              "agent.keys",
	"POST /infrastructure/agents/:agentID/renew-certificate":                                      "agent.keys",
	"POST /infrastructure/agents/:agentID/rotate-access-key":                                      "agent.keys",
	"POST /infrastructure/stands/:eventID/:teamID/challenges/:challengeID/devices/:device/rescue": "device.rescue",
	"POST /infrastructure/test-labs/:labID/devices/:device/rescue":                                "device.rescue",
	"POST /infrastructure/stands/:eventID/:teamID/challenges/:challengeID/devices/:device/reset":  "device.reset",
	"POST /infrastructure/test-labs/:labID/devices/:device/reset":                                 "device.reset",

	// The person's own account: no right, yet the same confirmation.
	"GET /auth/account/export":                "account.export",
	"POST /auth/account/email":                "account.email",
	"DELETE /auth/account":                    "account.delete",
	"POST /auth/password/change":              "account.password",
	"POST /auth/passkeys/registration/begin":  "account.factor",
	"POST /auth/passkeys/registration/finish": "account.factor",
	"POST /auth/totp/finish":                  "account.factor",
	"DELETE /auth/passkeys/:id":               "account.factor",
	"POST /auth/totp/begin":                   "account.factor",
	"DELETE /auth/totp":                       "account.factor",
	"POST /auth/recovery-codes":               "account.factor",
	"POST /auth/google/link":                  "account.google",
	"DELETE /auth/google/link":                "account.google",
}

// ActionOf is the code of what a route does, for the confirmation it may ask; empty when it has none.
func ActionOf(method, path string) string {
	return actions[method+" "+strings.TrimPrefix(path, "/api")]
}

// NameConfirmation puts the action on a refusal that asks for a confirmation. It runs inside the error handler, so it
// sees the refusal of a gate and of a use case alike.
func NameConfirmation(ctx *gin.Context) {
	ctx.Next()
	stored, _ := ctx.Value(response.ErrorCtxKey).(error)
	if stored == nil || !errors.Is(stored, secondFactorModel.ErrStepUpRequired.Err()) {
		return
	}
	if action := ActionOf(ctx.Request.Method, ctx.FullPath()); action != "" {
		ctx.Set(response.ErrorCtxKey, err.AddPublicContext(stored, ActionContext, action))
	}
}
