package middleware

import (
	"context"
	"net/url"
	"strings"

	"github.com/cybericebox/platform/backend/internal/config"
)

// OriginPolicy is the one allow-list of browser origins, shared by CORS and the origin guard: the platform hosts and
// every event site <tag>.<EVENT_DOMAIN> whose tag is not reserved. It does not ask whether the event exists: an
// answer that differs by that tells a visitor which events there are (ResolveEventTenant is the one place that knows).
type OriginPolicy struct {
	Hosts config.HostsConfig
}

// Allowed reports whether origin may talk to the API; reason is for logs only.
func (p OriginPolicy) Allowed(_ context.Context, origin string) (reason string, ok bool) {
	return p.Hosts.OriginAllowed(origin)
}

// PublicReadRoutes are the route templates whose GET/HEAD serve PUBLIC, unauthenticated data (public
// event info and content, the public scoreboard, public media, avatars, the OAuth and setup
// redirects): they are read by embeds, link previews and redirects from anywhere, so the origin guard
// does not look at their Origin or Referer (the CORS gate still refuses a foreign Origin: a foreign
// page cannot READ them with fetch). Everything else is authenticated and gets the full check. The
// set is the routes with no gate or only public gates; a test in the handler package compares it
// with the mounted router.
var PublicReadRoutes = map[string]bool{
	"/api/render/events/:tag/manifest": true,
	"/api/render/events/:tag/page":     true,
	"/api/render/key":                  true,
	"/api/auth/avatar/:id":             true,
	// only the GET (is the entry code switched on): the POST of the same path is guarded like every write
	"/api/events/self/sign-in-code":                        true,
	"/api/auth/google":                                     true,
	"/api/auth/google/callback":                            true,
	"/api/auth/google/pending":                             true,
	"/api/auth/last-email":                                 true,
	"/api/auth/sign-in/second-step":                        true,
	"/api/auth/google/register":                            true,
	"/api/auth/password/policy":                            true,
	"/api/auth/setup":                                      true,
	"/api/events/:id/content-images/:fileID":               true,
	"/api/events/:id/content/pages":                        true,
	"/api/events/:id/content/pages/:slug":                  true,
	"/api/events/:id/content/pages/:slug/results/:blockID": true,
	"/api/events/:id/favicon/:fileID":                      true,
	"/api/events/:id/logo/:fileID":                         true,
	"/api/events/:id/preview-picture/:fileID":              true,
	"/api/events/:id/results":                              true,
	"/api/events/:id/results/screen":                       true,
	"/api/events/:id/results/changes":                      true,
	"/api/events/:id/results/live":                         true,
	"/api/events/self/live-screen":                         true,
	"/api/events/self/live-screen/version":                 true,
	"/api/events/self/live-screen/results":                 true,
	"/api/events/self/live-screen/results/live":            true,
	"/api/events/self/public-info":                         true,
	"/api/notifications/banners":                           true,
	"/api/notifications/pulse":                             true,
}

func originHost(origin string) string {
	parsed, err := url.Parse(origin)
	if err != nil {
		return ""
	}
	return strings.ToLower(strings.TrimSuffix(parsed.Hostname(), "."))
}
