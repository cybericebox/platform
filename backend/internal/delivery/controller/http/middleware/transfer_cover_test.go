package middleware

import (
	"slices"
	"testing"
)

// The cover of a big task is a stored file every participant downloads: it takes a transfer slot like the other downloads, never a general one.
func TestTheCoverOfABigTaskIsATransferRoute(t *testing.T) {
	const cover = "/api/events/:id/teams/exercises/:exerciseID/cover"
	if !slices.Contains(TransferRoutes(), cover) {
		t.Fatalf("%s streams a stored file but is not a transfer route", cover)
	}
}
