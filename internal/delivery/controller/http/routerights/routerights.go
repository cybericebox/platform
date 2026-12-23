// Package routerights is the one table of the rights the routes of the API need. Nothing decides by it yet: the gates
// of the route declarations still do. A route whose caller is admitted by a relation (participant, captain, team
// member, owner of the object) has that relation in its declaration and, without a right, no line here.
package routerights

import (
	"maps"
	"strings"

	"github.com/cybericebox/backend/internal/authz/rights"
)

// Need is what a route asks: every right of All, and one of Any when Any is not empty.
type Need struct {
	All []rights.Right
	Any []rights.Right
}

// Rights returns every right the need names.
func (n Need) Rights() []rights.Right {
	return append(append([]rights.Right{}, n.All...), n.Any...)
}

func oneOf(rs ...rights.Right) Need { return Need{Any: rs} }

func all(rs ...rights.Right) Need { return Need{All: rs} }

// Of returns the need of a route by its method and mounted path.
func Of(method, path string) (Need, bool) {
	n, ok := routes[method+" "+strings.TrimPrefix(path, "/api")]
	return n, ok
}

// Table returns the whole table, keyed "METHOD /path".
func Table() map[string]Need { return maps.Clone(routes) }
