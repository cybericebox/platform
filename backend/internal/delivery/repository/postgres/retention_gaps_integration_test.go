package postgres_test

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/retentionRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userExportRepo"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

func rgCount(t *testing.T, db *testhelpers.TestDB, sql string, args ...any) (n int) {
	t.Helper()
	if err := db.Pool.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatalf("count %q: %v", sql, err)
	}
	return n
}

// Entry codes that expired unused, wrong tries past their window and the scan state of long finished events go with the
// retention run; what is still needed stays.
func TestRetention_EntryCodesAndScanStates(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := anSeed(t, db, "gaps")
	mate := mustSeedUser(t, db, "gaps-mate@test.test")
	later := mustSeedEventForParticipants(t, db, "gaps-later")
	now := anStart.AddDate(0, 0, 200)
	rtExec(t, db, `UPDATE events SET lifecycle_configured = true, publish_at = $2, start_at = $3, finish_at = $4, withdraw_at = $5 WHERE id = $1`,
		later.ID, anStart, anStart.Add(time.Hour), now.AddDate(0, 0, -1), now.AddDate(0, 1, 0))

	for user, expires := range map[uuid.UUID]time.Time{f.user: now.Add(-time.Second), mate: now.Add(time.Minute)} {
		rtExec(t, db, `INSERT INTO event_sign_in_codes (event_id, user_id, code_hash, created_at, expires_at) VALUES ($1, $2, $3, $4, $5)`,
			f.event, user, user.String(), now.Add(-time.Hour), expires)
	}
	for _, at := range []time.Time{now.Add(-time.Hour), now.Add(-time.Second)} {
		rtExec(t, db, `INSERT INTO event_sign_in_failures (event_id, browser_hash, address_hash, created_at) VALUES ($1, 'b', 'a', $2)`, f.event, at)
	}
	for _, event := range []uuid.UUID{f.event, later.ID} {
		rtExec(t, db, `INSERT INTO fairplay_scan_state (event_id, scanned_at, finished_scanned) VALUES ($1, $2, true)`, event, anStart.Add(5*time.Hour))
	}

	repo := retentionRepo.New(db.Queries)
	for name, purge := range map[string]func() (int64, error){
		"codes":    func() (int64, error) { return repo.PurgeExpiredEventSignInCodes(ctx, now, 100) },
		"failures": func() (int64, error) { return repo.PurgeEventSignInFailures(ctx, now.Add(-time.Minute), 100) },
		"scans":    func() (int64, error) { return repo.PurgeFairplayScanState(ctx, now.AddDate(0, 0, -90), 100) },
	} {
		if n, err := purge(); err != nil || n != 1 {
			t.Errorf("%s: purged %d, %v", name, n, err)
		}
	}
	if n := rgCount(t, db, `SELECT count(*) FROM event_sign_in_codes WHERE user_id = $1`, mate); n != 1 {
		t.Errorf("the live code went")
	}
	if n := rgCount(t, db, `SELECT count(*) FROM fairplay_scan_state WHERE event_id = $1`, later.ID); n != 1 {
		t.Errorf("the scan state of a recent event went")
	}
}

// The read marks of theory and the entry codes go with a deleted account.
func TestRetention_DeletedAccountTheoryReadsAndCodes(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := anSeed(t, db, "gone")
	mate := mustSeedUser(t, db, "gone-mate@test.test")
	for _, user := range []uuid.UUID{f.user, mate} {
		rtExec(t, db, `INSERT INTO event_theory_reads (event_id, user_id, event_challenge_id, read_at) VALUES ($1, $2, $3, $4)`, f.event, user, f.challenge, anStart)
		rtExec(t, db, `INSERT INTO event_sign_in_codes (event_id, user_id, code_hash, created_at, expires_at) VALUES ($1, $2, $3, $4, $4)`,
			f.event, user, user.String(), anStart.AddDate(1, 0, 0))
	}
	rtExec(t, db, `UPDATE users SET deleted_at = $2 WHERE id = $1`, f.user, anStart)

	if _, err := retentionRepo.New(db.Queries).PurgeDeletedAccounts(ctx, anStart.Add(time.Hour), 100); err != nil {
		t.Fatal(err)
	}
	for _, table := range []string{"event_theory_reads", "event_sign_in_codes"} {
		if n := rgCount(t, db, `SELECT count(*) FROM `+table+` WHERE user_id = $1`, f.user); n != 0 {
			t.Errorf("%s of the deleted account stays", table)
		}
		if n := rgCount(t, db, `SELECT count(*) FROM `+table+` WHERE user_id = $1`, mate); n != 1 {
			t.Errorf("%s of another person went", table)
		}
	}
}

// The export holds the read marks, the person's own reports and the decisions they were told of: the outcome and the
// message, nothing of other people and no reasoning of the jury.
func TestUserExport_TheoryReadsAndFairPlay(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := anSeed(t, db, "told")
	mate := mustSeedUser(t, db, "fp-mate@test.test")
	rtExec(t, db, `INSERT INTO event_theory_reads (event_id, user_id, event_challenge_id, read_at) VALUES ($1, $2, $3, $4)`, f.event, f.user, f.challenge, anStart)
	for author, body := range map[uuid.UUID]string{f.user: "MY-REPORT", mate: "MATE-REPORT"} {
		rtExec(t, db, `INSERT INTO fair_play_reports (id, event_id, team_id, author_id, kind, body, created_at) VALUES ($1, $2, $3, $4, 'problem', $5, $6)`,
			uuid.Must(uuid.NewV7()), f.event, f.team, author, body, anStart)
	}
	kase := uuid.Must(uuid.NewV7())
	rtExec(t, db, `INSERT INTO fair_play_cases (id, event_id, rule, level, case_key, status, opened_at, updated_at, outcome, decided_at)
VALUES ($1, $2, 'manual', 'check', 'k', 'decided', $3, $3, 1, $3)`, kase, f.event, anStart)
	decide := func(message string, outcome int, target uuid.NullUUID, at time.Time) {
		rtExec(t, db, `INSERT INTO fair_play_case_decisions (id, case_id, kind, outcome, reason, decided_at, team_message, target_user_id, notify_team_ids)
VALUES ($1, $2, 'decision', $3, 'JURY-REASON', $4, $5, $6, ARRAY[$7]::uuid[])`, uuid.Must(uuid.NewV7()), kase, outcome, at, message, target, f.team)
	}
	decide("TEAM-WARNING", 1, uuid.NullUUID{}, anStart.Add(time.Hour))
	decide("ABOUT-ME", 5, uuid.NullUUID{UUID: f.user, Valid: true}, anStart.Add(2*time.Hour))
	decide("ABOUT-MATE", 5, uuid.NullUUID{UUID: mate, Valid: true}, anStart.Add(3*time.Hour))
	decide("", 0, uuid.NullUUID{}, anStart.Add(4*time.Hour))
	decide("BEFORE-I-JOINED", 1, uuid.NullUUID{}, anStart.Add(-time.Hour))

	var out userModel.DataExport
	if err := userExportRepo.New(db.Queries).Fill(ctx, f.user, &out); err != nil {
		t.Fatal(err)
	}
	if len(out.TheoryReads) != 1 || out.TheoryReads[0].EventID != f.event {
		t.Errorf("theory reads: %+v", out.TheoryReads)
	}
	if len(out.FairPlayReports) != 1 || out.FairPlayReports[0].Body != "MY-REPORT" {
		t.Errorf("reports: %+v", out.FairPlayReports)
	}
	if len(out.FairPlayDecisions) != 2 || out.FairPlayDecisions[0].Message != "TEAM-WARNING" || out.FairPlayDecisions[0].Outcome != "warning" ||
		out.FairPlayDecisions[1].Message != "ABOUT-ME" || out.FairPlayDecisions[1].Outcome != "person_excluded" {
		t.Errorf("decisions: %+v", out.FairPlayDecisions)
	}
	raw, _ := json.Marshal(out) //nolint:musttag // PascalCase field names are the file format
	for _, foreign := range []string{"MATE-REPORT", "ABOUT-MATE", "JURY-REASON", "BEFORE-I-JOINED"} {
		if strings.Contains(string(raw), foreign) {
			t.Errorf("%q is in the export", foreign)
		}
	}
}
