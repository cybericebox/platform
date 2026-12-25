package adminAudit

import (
	"slices"
	"testing"
)

func TestTargetRefsReadKindsFromTheRoute(t *testing.T) {
	for _, c := range []struct {
		route, target string
		want          []targetRef
	}{
		{"/api/events/:id/manage/teams/:teamID", "id:e teamID:t", []targetRef{{"event", "e"}, {"team", "t"}}},
		{"/api/exercises/:id", "id:x", []targetRef{{"exercise", "x"}}},
		{"/api/access/groups/:id/members/:userID", "id:g userID:u", []targetRef{{"group", "g"}, {"user", "u"}}},
		{"/api/notifications/templates/email/:id", "id:m", []targetRef{{"email-template", "m"}}},
		{"/api/events/:id/manage/notification-templates/in-app/:templateID", "id:e templateID:m", []targetRef{{"event", "e"}, {"inapp-template", "m"}}},
		{"/api/admin/errors/:groupID/status", "groupID:g", []targetRef{{"error-group", "g"}}},
		{"/api/users/bulk/block", "user:u", []targetRef{{"user", "u"}}},
		{"/api/events/bulk/archive", "bulk:archive", nil},
		{"/api/x", "exercise:x source:assistant", []targetRef{{"exercise", "x"}}},
	} {
		if got := targetRefs(c.route, c.target); !slices.Equal(got, c.want) {
			t.Errorf("%s %q: %v, want %v", c.route, c.target, got, c.want)
		}
	}
}

func TestAnAddressIsNeverAName(t *testing.T) {
	if got := noAddress("team of ann@example.test"); got != "" {
		t.Errorf("an address stayed: %q", got)
	}
	if got := noAddress("Red @ Foxes"); got != "Red @ Foxes" {
		t.Errorf("an ordinary name went: %q", got)
	}
}
