package postgres_test

import (
	"go/ast"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"golang.org/x/tools/go/packages"
)

// users.role and event_managers are dead: the grant tables say who holds which role (migration 0311). The column and the
// table stay until migration 0312 drops them, and nothing may read them meanwhile. The exceptions, by name:
//   - PurgeDeletedAccountsPersonalData removes the old rows of a purged account (goes with 0312);
//   - the migrations themselves.
func TestNothingReadsTheOldRoleColumnsAndTables(t *testing.T) {
	files, err := filepath.Glob("queries/*.sql")
	if err != nil || len(files) == 0 {
		t.Fatalf("no queries: %v", err)
	}
	comment := regexp.MustCompile(`(?m)^\s*--.*$`)
	usersTable := regexp.MustCompile(`(?i)\b(FROM|JOIN|UPDATE|INTO)\s+users\b`)
	// The names that are no column of users.
	// A literal, the argument or the output named role, and the alias of the table of roles.
	allowed := regexp.MustCompile(`(?i)'[^']*'|sqlc\.n?arg\(role\)|\bAS\s+role\b|\baccess_roles\s+role\b|\brole\.`)
	column := regexp.MustCompile(`(?i)\b(users|u)\.role\b|(^|[^._a-z])role\b`)
	for _, name := range files {
		body, readErr := os.ReadFile(name)
		if readErr != nil {
			t.Fatal(readErr)
		}
		for _, query := range strings.Split(string(body), "-- name: ")[1:] {
			title, _, _ := strings.Cut(query, " ")
			code := comment.ReplaceAllString(query[strings.Index(query, "\n")+1:], "")
			if strings.Contains(code, "event_managers") && title != "PurgeDeletedAccountsPersonalData" {
				t.Errorf("%s: %s reads event_managers", name, title)
			}
			if usersTable.MatchString(code) && column.MatchString(allowed.ReplaceAllString(code, "")) {
				t.Errorf("%s: %s names the role column of users", name, title)
			}
		}
	}

	// A whole row of users still carries the column: no code takes it from there.
	loaded, err := packages.Load(&packages.Config{
		Mode: packages.NeedName | packages.NeedSyntax | packages.NeedTypes | packages.NeedTypesInfo | packages.NeedFiles,
		Dir:  "../../../..",
	}, "./internal/...", "./cmd/...")
	if err != nil {
		t.Fatal(err)
	}
	const row = "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres.User"
	seen := 0
	for _, pkg := range loaded {
		if len(pkg.Errors) > 0 {
			t.Fatalf("%s: %v", pkg.PkgPath, pkg.Errors[0])
		}
		for _, file := range pkg.Syntax {
			seen++
			// The generated scan of a whole row is no reading.
			if strings.HasSuffix(pkg.Fset.Position(file.Pos()).Filename, ".sql.go") {
				continue
			}
			ast.Inspect(file, func(n ast.Node) bool {
				selector, ok := n.(*ast.SelectorExpr)
				if !ok || selector.Sel.Name != "Role" {
					return true
				}
				if of := pkg.TypesInfo.TypeOf(selector.X); of != nil && strings.TrimPrefix(of.String(), "*") == row {
					t.Errorf("%s reads the role column of users", pkg.Fset.Position(selector.Pos()))
				}
				return true
			})
		}
	}
	if seen < 100 {
		t.Fatalf("only %d files were looked at", seen)
	}
}
