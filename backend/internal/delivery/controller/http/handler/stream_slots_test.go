package handler

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"reflect"
	"regexp"
	"runtime"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
)

// streamingFuncs reads the sources of the handlers and names every function that answers with an event stream:
// it starts one (sse.WriteHeaders), or calls a function that does. Keys are "<package>.<function>".
func streamingFuncs(t *testing.T) map[string]bool {
	t.Helper()
	calls := map[string][]string{}
	streams := map[string]bool{}
	files := token.NewFileSet()
	err := filepath.WalkDir(".", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		parsed, err := parser.ParseFile(files, path, nil, parser.SkipObjectResolution)
		if err != nil {
			return err
		}
		for _, decl := range parsed.Decls {
			fn, ok := decl.(*ast.FuncDecl)
			if !ok || fn.Body == nil {
				continue
			}
			pkg := parsed.Name.Name
			key := pkg + "." + fn.Name.Name
			ast.Inspect(fn.Body, func(node ast.Node) bool {
				call, ok := node.(*ast.CallExpr)
				if !ok {
					return true
				}
				switch target := call.Fun.(type) {
				case *ast.Ident:
					calls[key] = append(calls[key], pkg+"."+target.Name)
				case *ast.SelectorExpr:
					if from, ok := target.X.(*ast.Ident); ok {
						if from.Name == "sse" && target.Sel.Name == "WriteHeaders" {
							streams[key] = true
						}
						calls[key] = append(calls[key], from.Name+"."+target.Sel.Name, pkg+"."+target.Sel.Name)
					}
				}
				return true
			})
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for found := true; found; {
		found = false
		for key, called := range calls {
			for _, name := range called {
				if !streams[key] && streams[name] {
					streams[key], found = true, true
				}
			}
		}
	}
	return streams
}

var handlerName = regexp.MustCompile(`/([A-Za-z0-9_]+)\.(?:\(\*?[A-Za-z0-9_]+\)\.)?([A-Za-z0-9_]+)(?:-fm|\.func[0-9.]+)?$`)

// A live stream is held for minutes: counted as a general request it takes one of the few general slots (and one of the
// session's own) for all that time, and a hall of participants would fill the server. The routes that stream are found
// in the sources, so a new one cannot be forgotten: each takes a stream slot, and nothing else is in that list.
func TestEveryStreamingRouteTakesAStreamSlot(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	NewAPIHandler(nil, probeProtector{}, config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", Hosts: hosts}).Init(router)
	exempt := map[string]bool{}
	for _, route := range middleware.RateLimitExemptRoutes() {
		if route != "/api/health" {
			exempt[route] = true
		}
	}
	streaming := streamingFuncs(t)
	found := 0
	for key, chain := range routeChains(t, router) {
		_, path, _ := strings.Cut(key, " ")
		name := runtime.FuncForPC(reflect.ValueOf(chain[len(chain)-1]).Pointer()).Name()
		parts := handlerName.FindStringSubmatch(name)
		if parts == nil || !streaming[parts[1]+"."+parts[2]] {
			if exempt[path] {
				t.Errorf("%s is counted as a stream and does not stream (%s)", path, name)
			}
			continue
		}
		found++
		if !exempt[path] {
			t.Errorf("%s streams and is counted as an ordinary request: add it to exemptFromRateLimit", path)
		}
	}
	if found < len(exempt) || found == 0 {
		t.Fatalf("found %d streaming routes of %d listed: the search of the sources is broken", found, len(exempt))
	}
}
