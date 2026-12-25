package routerights_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/routerights"
)

// Every change that takes a right with a second factor says whether it asks a confirmation: a new one cannot be left
// out by accident. The list names no route that is not there.
func TestEveryChangeOfASecondFactorRightSaysWhetherItIsConfirmed(t *testing.T) {
	table, confirmations := routerights.Table(), routerights.Confirmations()
	for route, need := range table {
		method, _, _ := strings.Cut(route, " ")
		if method == http.MethodGet || method == http.MethodHead {
			continue
		}
		flagged := slices.ContainsFunc(need.Rights(), func(r rights.Right) bool {
			spec, ok := rights.Lookup(r)
			if !ok {
				t.Fatalf("%s: unknown right %s", route, r)
			}
			return spec.RequiresSecondFactor
		})
		if _, listed := confirmations[route]; flagged && !listed {
			t.Errorf("%s: not in the table of confirmations", route)
		}
	}
	for route := range confirmations {
		if _, listed := table[route]; !listed {
			t.Errorf("%s: a confirmation for a route that is not in the table of rights", route)
		}
	}
}
