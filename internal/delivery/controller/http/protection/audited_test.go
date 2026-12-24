package protection

import (
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/backend/internal/model/rbac"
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
	"/api/events/:id/manage/broadcasts/audience-count",
	"/api/events/:id/manage/exercises/:exerciseID/update/preview",
	"/api/events/:id/manage/notification-templates/email/preview",
	"/api/events/:id/manage/question-corrections/preview",
	"/api/events/:id/manage/registry-secrets/:secretId/check",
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
