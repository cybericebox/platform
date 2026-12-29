package handler

import (
	"reflect"
	"testing"

	signalsHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/signals"
)

// A name of the organisers' signals is granted by the rule of its read: the read must be mounted with the very keys the
// stream asks about, or the name is refused to everybody (or granted to more than the read).
func TestEverySignalOfTheOrganisersStandsForAMountedRead(t *testing.T) {
	mounted := map[string]routeSummary{}
	for _, s := range buildRoutePolicy(t) {
		if s.method == "GET" {
			mounted[s.path] = s
		}
	}
	for path, decl := range signalsHandler.ManageReads() {
		route, ok := mounted["/api/events/:id/manage/"+path]
		if !ok || route.decl == nil {
			t.Errorf("manage/%s is not a declared read", path)
			continue
		}
		got := *route.decl
		got.Data = nil // what the answer shows of the data is not what admits
		if !reflect.DeepEqual(got, decl) {
			t.Errorf("manage/%s admits by %+v, the signal by %+v", path, got, decl)
		}
	}
}
