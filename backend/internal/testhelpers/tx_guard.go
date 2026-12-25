package testhelpers

import (
	"context"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// txGuard records the statements sent to the pool while a transaction is held: by its context, or by the goroutine that
// began it (a reader built on the pool and given the outer context). Such a statement takes a second
// connection while the first is held, so a pool full of transactions waiting for one another stops for good, and it does
// not see what the transaction wrote.
type txGuard struct {
	mu    sync.Mutex
	found []string
	// held is the transaction each goroutine has open.
	held map[string][]heldTx
}

type heldTx struct {
	conn *pgx.Conn
	// site is the line of a test the transaction was begun under.
	site string
}

// testSite is the innermost line of a test on the stack. A statement that comes from another line than the
// transaction did is the test's own concurrency (a transaction it holds, a hook it runs inside a unit of work),
// not a path of the code.
func testSite() string {
	pcs := make([]uintptr, 64)
	frames := runtime.CallersFrames(pcs[:runtime.Callers(3, pcs)])
	for {
		frame, more := frames.Next()
		if strings.HasSuffix(frame.File, "_test.go") {
			return frame.File + ":" + strconv.Itoa(frame.Line)
		}
		if !more {
			return ""
		}
	}
}

func (g *txGuard) TraceQueryStart(ctx context.Context, conn *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	me := goroutine()
	statement := strings.ToLower(strings.TrimSpace(data.SQL))
	site := testSite()
	g.mu.Lock()
	open := g.held[me]
	on := func(held heldTx) bool { return held.conn == conn }
	// A statement of a transaction the goroutine holds is at home; any other one, a second "begin" as well, is
	// beside the transactions begun by the same call.
	beside := !slices.ContainsFunc(open, on) && slices.ContainsFunc(open, func(held heldTx) bool { return held.site == site })
	switch {
	case strings.HasPrefix(statement, "begin"):
		if g.held == nil {
			g.held = map[string][]heldTx{}
		}
		g.held[me] = append(open, heldTx{conn: conn, site: site})
	case statement == "commit" || statement == "rollback":
		g.held[me] = slices.DeleteFunc(open, on)
	}
	g.mu.Unlock()
	// A transaction that is over is no holder of anything.
	if tx, ok := postgres.TransactionFromContext(ctx); ok && tx.Conn() != conn && tx.Conn().PgConn().TxStatus() != 'I' {
		beside = true
	}
	if !beside {
		return ctx
	}
	pcs := make([]uintptr, 40)
	frames := runtime.CallersFrames(pcs[:runtime.Callers(3, pcs)])
	path := []string{}
	ofCode := false
	for {
		frame, more := frames.Next()
		if strings.Contains(frame.Function, "cybericebox/platform/backend/internal/") && !strings.HasSuffix(frame.File, ".sql.go") {
			ofCode = ofCode || !strings.HasSuffix(frame.File, "_test.go") && !strings.Contains(frame.File, "/testhelpers/")
			path = append(path, frame.File[strings.LastIndex(frame.File, "/internal/")+1:]+":"+strconv.Itoa(frame.Line))
		}
		if !more || len(path) == 8 {
			break
		}
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	// A test that holds a transaction of its own and looks at the database beside it is no fault of the code.
	if at := strings.Join(path, " < "); ofCode && !slices.Contains(g.found, at) {
		g.found = append(g.found, at)
	}
	return ctx
}

// goroutine names the goroutine that runs.
func goroutine() string {
	buffer := make([]byte, 64)
	line := string(buffer[:runtime.Stack(buffer, false)])
	name, _, _ := strings.Cut(strings.TrimPrefix(line, "goroutine "), " ")
	return name
}

func (g *txGuard) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

func (g *txGuard) report(t *testing.T) {
	g.mu.Lock()
	defer g.mu.Unlock()
	for _, at := range g.found {
		t.Errorf("a statement went to the pool while a transaction was held: %s", at)
	}
}
