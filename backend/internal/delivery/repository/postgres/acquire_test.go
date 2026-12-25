package postgres_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/pkg/overload"
)

// patient is the acquire timeout of a test that is not about the timeout: long enough that a loaded machine never reaches it,
// so the test depends on what happens and not on a clock.
const patient = time.Minute

// onePool is a pool of a single connection on its own test database, so a test can hold the only connection. The
// connection is opened before the test starts (a dial on a loaded machine must not count against an acquire timeout).
func onePool(t *testing.T) *pgxpool.Pool {
	pool, _ := onePoolWithAdmin(t)
	return pool
}

// onePoolWithAdmin also gives the pool of the test database itself, for what a test does from outside (a lock, a look at
// the sessions).
func onePoolWithAdmin(t *testing.T) (*pgxpool.Pool, *pgxpool.Pool) {
	t.Helper()
	db := testhelpers.SetupTestDB(t)
	return warmOnePool(t, db), db.Pool
}

func warmOnePool(t *testing.T, db *testhelpers.TestDB) *pgxpool.Pool {
	t.Helper()
	cfg := db.Pool.Config()
	cfg.MaxConns = 1
	pool, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	conn, err := pool.Acquire(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	conn.Release()
	return pool
}

// runBlocked runs call while another session holds an advisory lock the call waits for. It returns when the call has
// been seen waiting for the lock and has outlasted hold, which is a minimum (a loaded machine only makes it longer),
// then lets it go and gives its error.
func runBlocked(t *testing.T, admin *pgxpool.Pool, hold time.Duration, call func() error) error {
	t.Helper()
	ctx := context.Background()
	locker, err := admin.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer locker.Release()
	if _, err = locker.Exec(ctx, "SELECT pg_advisory_lock(70001)"); err != nil {
		t.Fatal(err)
	}
	unlocked := false
	unlock := func() {
		if !unlocked {
			unlocked = true
			_, _ = locker.Exec(ctx, "SELECT pg_advisory_unlock(70001)")
		}
	}
	defer unlock()
	done := make(chan error, 1)
	go func() { done <- call() }()
	deadline := time.Now().Add(time.Minute)
	for {
		var waiting int
		if err = admin.QueryRow(ctx, "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND wait_event = 'advisory'").Scan(&waiting); err != nil {
			t.Fatal(err)
		}
		if waiting > 0 {
			break
		}
		select {
		case err = <-done:
			t.Fatalf("the call ended without waiting for the lock: %v", err)
		case <-time.After(5 * time.Millisecond):
		}
		if time.Now().After(deadline) {
			t.Fatal("the call never waited for the lock")
		}
	}
	time.Sleep(hold)
	unlock()
	return <-done
}

// holdOnlyConn takes the only connection of the pool until the test ends.
func holdOnlyConn(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	conn, err := pool.Acquire(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(conn.Release)
}

func assertReleased(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	if n := pool.Stat().AcquiredConns(); n != 0 {
		t.Fatalf("acquired connections = %d, want 0", n)
	}
}

func TestAcquireTimesOutWithDBBusy(t *testing.T) {
	pool := onePool(t)
	holdOnlyConn(t, pool)
	db := postgres.NewAcquireLimited(pool, 100*time.Millisecond)
	ctx := context.Background()

	calls := map[string]func() error{
		"exec": func() error { _, err := db.Exec(ctx, "SELECT 1"); return err },
		"query": func() error {
			rows, err := db.Query(ctx, "SELECT 1")
			if err == nil {
				rows.Close()
			}
			return err
		},
		"query row": func() error { var n int; return db.QueryRow(ctx, "SELECT 1").Scan(&n) },
		"begin": func() error {
			tx, err := db.Begin(ctx)
			if err == nil {
				_ = tx.Rollback(ctx)
			}
			return err
		},
		"begin tx": func() error {
			tx, err := db.BeginTx(ctx, pgx.TxOptions{})
			if err == nil {
				_ = tx.Rollback(ctx)
			}
			return err
		},
	}
	for name, call := range calls {
		start := time.Now()
		err := call()
		elapsed := time.Since(start)
		if !errors.Is(err, overload.ErrDBBusy) {
			t.Errorf("%s: err = %v, want ErrDBBusy", name, err)
		}
		// A floor only: a loaded machine may take longer, but it must never give up before the timeout.
		if elapsed < 90*time.Millisecond {
			t.Errorf("%s: gave up after %v, want at least 100ms", name, elapsed)
		}
	}
}

func TestAcquireDeadlineDoesNotCutRunningQuery(t *testing.T) {
	pool, admin := onePoolWithAdmin(t)
	const timeout = 500 * time.Millisecond
	db := postgres.NewAcquireLimited(pool, timeout)
	ctx := context.Background()
	// Each statement waits for a lock longer than the acquire timeout: the timeout covers the wait for a connection only.
	hold := timeout + 100*time.Millisecond

	if err := runBlocked(t, admin, hold, func() error {
		_, err := db.Exec(ctx, "SELECT pg_advisory_xact_lock(70001)")
		return err
	}); err != nil {
		t.Fatalf("exec: %v", err)
	}
	if err := runBlocked(t, admin, hold, func() error {
		var n int
		return db.QueryRow(ctx, "SELECT 1 FROM (SELECT pg_advisory_xact_lock(70001)) l").Scan(&n)
	}); err != nil {
		t.Fatalf("query row: %v", err)
	}
	if err := runBlocked(t, admin, hold, func() error {
		rows, err := db.Query(ctx, "SELECT g FROM generate_series(1, 2) g, (SELECT pg_advisory_xact_lock(70001)) l")
		if err != nil {
			return err
		}
		got, err := pgx.CollectRows(rows, pgx.RowTo[int])
		if err == nil && len(got) != 2 {
			err = errors.New("want two rows")
		}
		return err
	}); err != nil {
		t.Fatalf("query: %v", err)
	}
	assertReleased(t, pool)
}

func TestCallerCancelNotDBBusy(t *testing.T) {
	pool := onePool(t)
	holdOnlyConn(t, pool)
	db := postgres.NewAcquireLimited(pool, patient)

	cancelled, cancel := context.WithCancel(context.Background())
	time.AfterFunc(20*time.Millisecond, cancel)
	_, err := db.Exec(cancelled, "SELECT 1")
	if errors.Is(err, overload.ErrDBBusy) || !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled caller: err = %v, want context.Canceled and not ErrDBBusy", err)
	}

	// A caller deadline shorter than the acquire timeout is the caller's own deadline, not a busy pool.
	expiring, stop := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer stop()
	_, err = db.Exec(expiring, "SELECT 1")
	if errors.Is(err, overload.ErrDBBusy) || !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("expired caller: err = %v, want context.DeadlineExceeded and not ErrDBBusy", err)
	}
}

func TestQueryRowReleasesAfterScan(t *testing.T) {
	pool := onePool(t)
	db := postgres.NewAcquireLimited(pool, patient)
	ctx := context.Background()

	var n int
	if err := db.QueryRow(ctx, "SELECT 7").Scan(&n); err != nil || n != 7 {
		t.Fatalf("scan = %d, %v", n, err)
	}
	assertReleased(t, pool)
	// A statement error is reported by Scan and releases too.
	if err := db.QueryRow(ctx, "SELECT 1/0").Scan(&n); err == nil {
		t.Fatal("division by zero must fail")
	}
	assertReleased(t, pool)
}

func TestRowsCloseReleases(t *testing.T) {
	pool := onePool(t)
	db := postgres.NewAcquireLimited(pool, patient)
	ctx := context.Background()

	rows, err := db.Query(ctx, "SELECT g FROM generate_series(1, 3) g")
	if err != nil {
		t.Fatal(err)
	}
	if !rows.Next() {
		t.Fatal("no first row")
	}
	rows.Close()
	rows.Close() // a second Close is harmless
	assertReleased(t, pool)

	// Reading to the end releases even before Close.
	rows, err = db.Query(ctx, "SELECT g FROM generate_series(1, 3) g")
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
	}
	if err = rows.Err(); err != nil {
		t.Fatal(err)
	}
	assertReleased(t, pool)
	rows.Close()
	assertReleased(t, pool)

	// A statement that fails leaves nothing acquired.
	rows, err = db.Query(ctx, "SELEC 1")
	if err == nil {
		rows.Close()
		err = rows.Err()
	}
	if err == nil {
		t.Fatal("syntax error must fail")
	}
	assertReleased(t, pool)
}

func TestTxReleasesOnCommitAndRollback(t *testing.T) {
	pool := onePool(t)
	db := postgres.NewAcquireLimited(pool, patient)
	ctx := context.Background()

	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "CREATE TEMP TABLE acquire_probe (n int)"); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	assertReleased(t, pool)
	// The deferred Rollback of a committed unit of work must not release twice.
	if err = tx.Rollback(ctx); !errors.Is(err, pgx.ErrTxClosed) {
		t.Fatalf("rollback after commit = %v, want ErrTxClosed", err)
	}
	assertReleased(t, pool)

	tx, err = db.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if err = tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	assertReleased(t, pool)

	// A failed commit (the transaction aborted) still gives the connection back.
	tx, err = db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = tx.Exec(ctx, "SELECT 1/0")
	_ = tx.Commit(ctx)
	assertReleased(t, pool)
}
