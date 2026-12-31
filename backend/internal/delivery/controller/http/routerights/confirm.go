package routerights

import "strings"

// Confirmation says when a change asks a fresh confirmation (step-up). Whether a right needs a second factor is another
// matter: that is the flag of the right.
type Confirmation uint8

const (
	// ConfirmNever: the change asks none.
	ConfirmNever Confirmation = iota
	// ConfirmAlways: every such request asks one.
	ConfirmAlways
	// ConfirmByCase: it depends on what is changed, so the use case asks (secondFactor.RequireConfirmation).
	ConfirmByCase
)

// confirmations lists every changing route of a right that needs a second factor, and the routes outside them that may
// ask one. A route that is not here asks none. A test keeps the list complete.
var confirmations = map[string]Confirmation{
	// Giving, taking and shaping roles, deleting, secrets, keys, mail servers, signing in as somebody.
	"POST /access/roles":                                        ConfirmAlways,
	"PATCH /access/roles/:key":                                  ConfirmAlways,
	"DELETE /access/roles/:key":                                 ConfirmAlways,
	"POST /access/grants":                                       ConfirmAlways,
	"DELETE /access/grants/:grantID":                            ConfirmAlways,
	"POST /events/:id/manage/roles":                             ConfirmAlways,
	"PATCH /events/:id/manage/roles/:key":                       ConfirmAlways,
	"DELETE /events/:id/manage/roles/:key":                      ConfirmAlways,
	"POST /events/:id/manage/grants":                            ConfirmAlways,
	"DELETE /events/:id/manage/grants/:grantID":                 ConfirmAlways,
	"PUT /exercises/:id/owner":                                  ConfirmAlways,
	"POST /brain/connection":                                    ConfirmAlways,
	"DELETE /brain/connection":                                  ConfirmAlways,
	"PUT /brain/inference":                                      ConfirmAlways,
	"DELETE /brain/inference":                                   ConfirmAlways,
	"POST /brain/inference/check":                               ConfirmAlways,
	"PUT /brain/inference/roles/:role":                          ConfirmAlways,
	"DELETE /brain/inference/roles/:role":                       ConfirmAlways,
	"POST /brain/inference/roles/:role/check":                   ConfirmAlways,
	"DELETE /access/groups/:id/members/:userID":                 ConfirmAlways,
	"PUT /access/groups/:id/members/:userID":                    ConfirmAlways,
	"DELETE /events/:id":                                        ConfirmAlways,
	"PUT /events/:id/manage/head":                               ConfirmAlways,
	"PUT /events/:id/manage/mail/identity":                      ConfirmAlways,
	"DELETE /events/:id/manage/mail/smtp":                       ConfirmAlways,
	"PUT /events/:id/manage/mail/smtp":                          ConfirmAlways,
	"POST /events/:id/manage/mail/smtp/test":                    ConfirmAlways,
	"POST /events/:id/manage/participants/:userID/sign-in-code": ConfirmAlways,
	"POST /events/:id/manage/staff":                             ConfirmAlways,
	"DELETE /events/:id/manage/staff/:staffID":                  ConfirmAlways,
	"PATCH /events/:id/manage/staff/:staffID":                   ConfirmAlways,
	"DELETE /events/:id/managers/:userID":                       ConfirmAlways,
	"PUT /events/:id/managers/:userID":                          ConfirmAlways,
	"DELETE /exercises/:id":                                     ConfirmAlways,
	"POST /infrastructure/agents":                               ConfirmAlways,
	"DELETE /infrastructure/agents/:agentID":                    ConfirmAlways,
	"PUT /infrastructure/agents/:agentID":                       ConfirmAlways,
	"POST /infrastructure/agents/:agentID/check":                ConfirmAlways,
	"POST /infrastructure/agents/:agentID/reconnect":            ConfirmAlways,
	"POST /infrastructure/agents/:agentID/renew-certificate":    ConfirmAlways,
	"POST /infrastructure/agents/:agentID/rotate-access-key":    ConfirmAlways,
	"POST /infrastructure/stands/:eventID/:teamID/challenges/:challengeID/devices/:device/rescue": ConfirmAlways,
	"POST /infrastructure/stands/:eventID/:teamID/challenges/:challengeID/devices/:device/reset":  ConfirmAlways,
	"POST /infrastructure/test-labs/:labID/devices/:device/rescue":                                ConfirmAlways,
	"POST /infrastructure/test-labs/:labID/devices/:device/reset":                                 ConfirmAlways,
	"PUT /mail/settings/identity":                        ConfirmAlways,
	"POST /mail/settings/providers":                      ConfirmAlways,
	"DELETE /mail/settings/providers/:providerId":        ConfirmAlways,
	"PUT /mail/settings/providers/:providerId":           ConfirmAlways,
	"PATCH /mail/settings/providers/:providerId/enabled": ConfirmAlways,
	"POST /mail/settings/providers/:providerId/test":     ConfirmAlways,
	"PUT /mail/settings/providers/order":                 ConfirmAlways,
	"POST /mail/settings/providers/test":                 ConfirmAlways,
	"DELETE /settings/image-registry":                    ConfirmAlways,
	"PUT /settings/image-registry":                       ConfirmAlways,
	"POST /settings/image-registry/check":                ConfirmAlways,
	"POST /settings/image-registry/repositories":         ConfirmAlways,
	"DELETE /users/:userID":                              ConfirmAlways,
	"PATCH /users/:userID/role":                          ConfirmAlways,
	"POST /users/:userID/sessions/end":                   ConfirmAlways,
	"POST /users/bulk/block":                             ConfirmAlways,
	"POST /users/bulk/end-sessions":                      ConfirmAlways,

	// A group with members; a module given or taken with more than viewing and using; a status change that blocks
	// (unblocking asks none); an export that carries secret values.
	"DELETE /access/groups/:id":             ConfirmByCase,
	"POST /exercises/:id/grants":            ConfirmByCase,
	"PATCH /exercises/:id/grants/:grantID":  ConfirmByCase,
	"DELETE /exercises/:id/grants/:grantID": ConfirmByCase,
	"PATCH /users/:userID/status":           ConfirmByCase,
	"POST /exercises/export":                ConfirmByCase,
	// A download, as the exports by GET are: the POST only keeps the password of the file out of the address.
	"POST /events/:id/manage/analytics/report/files": ConfirmNever,

	// Routine work: a group without members, stands, test labs, reservations, ordinary settings, unblocking.
	"POST /brain/connection/check":                                      ConfirmNever,
	"POST /access/groups":                                               ConfirmNever,
	"PATCH /access/groups/:id":                                          ConfirmNever,
	"POST /infrastructure/stands/:eventID/:teamID/recreate":             ConfirmNever,
	"POST /infrastructure/stands/bulk/recreate":                         ConfirmNever,
	"POST /infrastructure/test-labs/:labID/terminate":                   ConfirmNever,
	"POST /infrastructure/test-labs/bulk/terminate":                     ConfirmNever,
	"PUT /infrastructure/calendar/events/:eventID/reservation":          ConfirmNever,
	"DELETE /infrastructure/calendar/events/:eventID/reservation":       ConfirmNever,
	"POST /infrastructure/calendar/reservations/:reservationID/replan":  ConfirmNever,
	"POST /infrastructure/calendar/change-requests/:requestID/decision": ConfirmNever,
	"POST /infrastructure/calendar/alarms/:alarmID/acknowledge":         ConfirmNever,
	"POST /infrastructure/calendar/recheck":                             ConfirmNever,
	"PUT /infrastructure/calendar/settings":                             ConfirmNever,
	"PUT /settings/:key":                                                ConfirmNever,
	"PUT /settings/archive-limits":                                      ConfirmNever,
	"DELETE /settings/archive-limits":                                   ConfirmNever,
	"PUT /settings/node-profiles":                                       ConfirmNever,
	"DELETE /settings/node-profiles":                                    ConfirmNever,
	"PUT /settings/retention":                                           ConfirmNever,
	"DELETE /settings/retention":                                        ConfirmNever,
	"PUT /settings/test-runs":                                           ConfirmNever,
	"DELETE /settings/test-runs":                                        ConfirmNever,
	"PUT /mail/settings/footer":                                         ConfirmNever,
	"POST /users/bulk/unblock":                                          ConfirmNever,
}

// ConfirmationOf is the confirmation of a route by its method and mounted path.
func ConfirmationOf(method, path string) Confirmation {
	return confirmations[method+" "+strings.TrimPrefix(path, "/api")]
}

// Confirmations returns the whole table, keyed "METHOD /path".
func Confirmations() map[string]Confirmation {
	out := make(map[string]Confirmation, len(confirmations))
	for route, c := range confirmations {
		out[route] = c
	}
	return out
}
