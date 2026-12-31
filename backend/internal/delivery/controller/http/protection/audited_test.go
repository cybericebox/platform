package protection

import (
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/audit"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// Every POST of the route table that leaves no audit entry because it only reads. A new one shows up here: add it
// only if it changes nothing.
func TestOnlyReadingPostsAreLeftOutOfTheJournal(t *testing.T) {
	golden, err := os.ReadFile("../handler/testdata/routes.golden")
	if err != nil {
		t.Fatal(err)
	}
	gin.SetMode(gin.TestMode)
	var skipped []string
	for _, line := range strings.Split(string(golden), "\n") {
		method, rest, _ := strings.Cut(line, " ")
		path := strings.TrimSpace(strings.Split(rest, "|")[0])
		if method != http.MethodPost {
			continue
		}
		r := gin.New()
		r.POST(path, func(c *gin.Context) {
			if !isAuditedAction(rbac.PermEventsWrite, c) {
				skipped = append(skipped, c.FullPath())
			}
		})
		r.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, path, nil))
	}
	slices.Sort(skipped)
	if got := strings.Join(skipped, "\n"); got != strings.Join(readingPosts, "\n") {
		t.Fatalf("POST routes without an entry:\n%s", got)
	}
}

var readingPosts = []string{
	"/api/brain/connection/check",
	"/api/brain/inference/check",
	"/api/brain/inference/roles/:role/check",
	"/api/events/:id/manage/broadcasts/audience-count",
	"/api/events/:id/manage/exercises/:exerciseID/update/preview",
	"/api/events/:id/manage/notification-templates/email/preview",
	"/api/events/:id/manage/participants/invitations/check",
	"/api/events/:id/manage/question-corrections/preview",
	"/api/events/:id/manage/teams/:teamID/invitations/check",
	"/api/events/:id/manage/teams/batch/check",
	"/api/events/:id/teams/challenges/:challengeID/run-checks",
	"/api/exercises/:id/files/lookup",
	"/api/exercises/:id/images/blobs/missing",
	"/api/exercises/:id/images/check",
	"/api/exercises/answer-check",
	"/api/exercises/deploys/:deployID/check",
	"/api/exercises/deploys/:deployID/tasks/:taskID/run-checks",
	"/api/exercises/import/preview",
	"/api/infrastructure/agents/:agentID/check",
	"/api/mail/settings/footer/preview",
	"/api/notifications/broadcasts/audience-count",
	"/api/notifications/templates/email/preview",
	"/api/settings/image-registry/check",
	"/api/settings/image-registry/repositories",
}

// An entry keeps the right the route asked, not the name of the sign-in gate in front of it.
func TestAuditRecordsTheRightOfTheRoute(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, c := range []struct{ method, path, want string }{
		{http.MethodPut, "/api/mail/settings/footer", "mail.edit"},
		{http.MethodPost, "/api/auth/passkeys/registration/finish", "self"},
	} {
		r, got := gin.New(), ""
		gate := rbac.PermSelf
		if c.want != "self" {
			gate = rbac.PermPlatformSettingsWrite
		}
		r.Handle(c.method, c.path, func(ctx *gin.Context) { got = audit.Permission(ctx, gate) })
		r.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(c.method, c.path, nil))
		if got != c.want {
			t.Errorf("%s %s: %q, want %q", c.method, c.path, got, c.want)
		}
	}
}
