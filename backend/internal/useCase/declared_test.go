package useCase_test

import (
	"flag"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

var updateUnguarded = flag.Bool("update-unguarded", false, "rewrite testdata/unguarded.txt, keeping the reasons")

const unguardedPath = "testdata/unguarded.txt"

// The reasons a use case may stand without the check: not moved yet, open to everybody, about the caller's own data
// (found by who they are, not by a right), or called by the platform only.
var reasons = []string{"pending", "public", "own", "platform"}

// Every exported method of a use case type asks the one check (internal/authz/guard), itself or through a method of the
// same type it calls, or is listed with a reason. The list only shrinks: a method that asks has to leave it, and a new
// method either asks or says why not.
func TestEveryUseCaseAsksOrSaysWhyNot(t *testing.T) {
	declared := useCaseMethods(t)

	listed := map[string]string{}
	content, err := os.ReadFile(unguardedPath)
	if err != nil && !*updateUnguarded {
		t.Fatal(err)
	}
	for _, line := range strings.Split(string(content), "\n") {
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		name, reason, _ := strings.Cut(line, " ")
		if !slices.Contains(reasons, reason) {
			t.Errorf("%s: %q is not a reason", name, reason)
		}
		listed[name] = reason
	}

	var open []string
	for name, asks := range declared {
		if !asks {
			open = append(open, name)
		}
	}
	slices.Sort(open)

	if *updateUnguarded {
		var out strings.Builder
		out.WriteString("# Use cases that do not ask the one check yet, with the reason (declared_test.go). Only removals are expected.\n")
		for _, name := range open {
			reason := listed[name]
			if reason == "" {
				reason = "pending"
			}
			out.WriteString(name + " " + reason + "\n")
		}
		if err := os.WriteFile(unguardedPath, []byte(out.String()), 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	for _, name := range open {
		if _, ok := listed[name]; !ok {
			t.Errorf("%s does not ask the check and is not listed in %s", name, unguardedPath)
		}
	}
	for name := range listed {
		if asks, ok := declared[name]; !ok || asks {
			t.Errorf("%s is listed in %s but it asks the check now or is gone: remove the line", name, unguardedPath)
		}
	}
}

type method struct {
	receiver string // the name of the receiver variable
	body     *ast.BlockStmt
}

// useCaseMethods returns "package.Type.Method" of every exported method of an exported type under internal/useCase,
// with whether it asks the check.
func useCaseMethods(t *testing.T) map[string]bool {
	t.Helper()
	types := map[string]map[string]method{}
	set := token.NewFileSet()
	err := filepath.WalkDir(".", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		file, err := parser.ParseFile(set, path, nil, 0)
		if err != nil {
			return err
		}
		for _, declaration := range file.Decls {
			fn, ok := declaration.(*ast.FuncDecl)
			if !ok || fn.Recv == nil || fn.Body == nil {
				continue
			}
			receiver := fn.Recv.List[0]
			kind := receiver.Type
			if star, ok := kind.(*ast.StarExpr); ok {
				kind = star.X
			}
			ident, ok := kind.(*ast.Ident)
			if !ok {
				continue
			}
			name := ""
			if len(receiver.Names) > 0 {
				name = receiver.Names[0].Name
			}
			key := filepath.ToSlash(filepath.Dir(path)) + "." + ident.Name
			if types[key] == nil {
				types[key] = map[string]method{}
			}
			types[key][fn.Name.Name] = method{receiver: name, body: fn.Body}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}

	out := map[string]bool{}
	for key, methods := range types {
		asks := map[string]bool{}
		for changed := true; changed; {
			changed = false
			for name, m := range methods {
				if !asks[name] && callsCheck(m, asks) {
					asks[name], changed = true, true
				}
			}
		}
		_, kind, _ := strings.Cut(strings.TrimPrefix(key, "./"), ".")
		if !ast.IsExported(kind) {
			continue
		}
		for name := range methods {
			if ast.IsExported(name) {
				out[key+"."+name] = asks[name]
			}
		}
	}
	return out
}

// callsCheck: the body calls guard.Can, Where, Person or Observe, or a method of its own receiver that does.
func callsCheck(m method, asks map[string]bool) bool {
	found := false
	ast.Inspect(m.body, func(node ast.Node) bool {
		call, ok := node.(*ast.CallExpr)
		if !ok {
			return true
		}
		selector, ok := call.Fun.(*ast.SelectorExpr)
		if !ok {
			return true
		}
		if base, ok := selector.X.(*ast.Ident); ok {
			switch {
			case base.Name == "guard" && slices.Contains([]string{"Can", "Where", "Person", "Observe"}, selector.Sel.Name):
				found = true
			case base.Name == m.receiver && asks[selector.Sel.Name]:
				found = true
			}
		}
		return !found
	})
	return found
}
