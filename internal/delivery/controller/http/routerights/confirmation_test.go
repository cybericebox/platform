package routerights_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/cybericebox/backend/internal/authz/rights"
	"github.com/cybericebox/backend/internal/delivery/controller/http/routerights"
)

// A change that takes a right with a second factor asks a fresh confirmation, and the middleware reads that off the line
// of the route. A line with alternatives of both kinds would not say which one opened it, so there is none: split such a
// route, or give it alternatives of one kind.
func TestNoChangingRouteMixesRightsWithAndWithoutASecondFactor(t *testing.T) {
	for route, need := range routerights.Table() {
		method, _, _ := strings.Cut(route, " ")
		if method == http.MethodGet || method == http.MethodHead {
			continue
		}
		with, without := 0, 0
		for _, right := range need.Any {
			spec, ok := rights.Lookup(right)
			if !ok {
				t.Fatalf("%s: unknown right %s", route, right)
			}
			if spec.RequiresSecondFactor {
				with++
			} else {
				without++
			}
		}
		if with > 0 && without > 0 {
			t.Errorf("%s: its alternatives %v are of both kinds, so a change could pass without the confirmation", route, need.Any)
		}
	}
}
