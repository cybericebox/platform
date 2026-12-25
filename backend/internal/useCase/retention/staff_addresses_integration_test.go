package retention_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/retentionRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	retentionModel "github.com/cybericebox/platform/backend/internal/model/retention"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/auth"
	"github.com/cybericebox/platform/backend/internal/useCase/retention"
)

// The addresses of people who never signed up (letter attempts and invitations) are personal data: the limits need one day of attempts, so
// an attempt older than two days, an invitation closed 30 days ago and one that ran out unclaimed 30 days ago must not stay, and a fresh
// attempt and a recent invitation must.
func TestRetention_StaffInvitationAddressesDoNotStayForever(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	t0 := time.Now().UTC().Truncate(time.Second)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := db.Pool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("exec %q: %v", sql, err)
		}
	}
	creator := uuid.Must(uuid.NewV7())
	exec("INSERT INTO users (id, email, first_name, last_name, role, status, email_confirmed, last_seen, created_at) VALUES ($1, 'c@x.test', 'A', 'B', 'user', 'active', true, now(), now())", creator)
	e, err := eventModel.NewEvent("hostile", "Hostile", t0.AddDate(-2, 0, 0), t0.AddDate(1, 0, 0), creator, t0.AddDate(-2, 0, 0))
	if err != nil {
		t.Fatal(err)
	}
	event, err := eventRepo.New(db.Queries).Create(ctx, e)
	if err != nil {
		t.Fatal(err)
	}
	old := t0.AddDate(-1, 0, 0)
	exec("INSERT INTO event_staff_letter_attempts (event_id, email, attempted_at) VALUES ($1, 'never@x.test', $2)", event.ID, old)
	exec("INSERT INTO event_staff_invitations (event_id, email, role_key, created_at, valid_until, closed_at, closed_reason) VALUES ($1, 'closed@x.test', 'event_jury', $2, $2, $2, 'withdrawn')", event.ID, old)
	exec("INSERT INTO event_staff_invitations (event_id, email, role_key, created_at, valid_until) VALUES ($1, 'expired@x.test', 'event_jury', $2, $2)", event.ID, old)

	exec("INSERT INTO event_staff_letter_attempts (event_id, email, attempted_at) VALUES ($1, 'recent@x.test', $2)", event.ID, t0.Add(-time.Hour))
	exec("INSERT INTO event_staff_invitations (event_id, email, role_key, created_at, valid_until, closed_at, closed_reason) VALUES ($1, 'recently-closed@x.test', 'event_jury', $2, $3, $2, 'withdrawn')", event.ID, t0.Add(-time.Hour), t0.AddDate(0, 0, 10))
	notifier := &fakeNotifier{}
	uc := retention.New(retention.Dependencies{
		Store:     retentionRepo.New(db.Queries),
		Notifier:  notifier,
		Accounts:  auth.NewAuthUseCase(auth.Dependencies{Repo: db.Queries, Notifier: notifier}),
		Policies:  &policySource{policy: retentionModel.DefaultPolicy()},
		SignInURL: "https://id.example.test/sign-in",
		Now:       func() time.Time { return t0 },
	})
	if err = uc.EnforceDataRetention(ctx); err != nil {
		t.Fatal(err)
	}
	var attempts, invitations int
	_ = db.Pool.QueryRow(ctx, "SELECT count(*) FROM event_staff_letter_attempts").Scan(&attempts)
	_ = db.Pool.QueryRow(ctx, "SELECT count(*) FROM event_staff_invitations WHERE email IN ('closed@x.test', 'expired@x.test')").Scan(&invitations)
	if attempts != 1 || invitations != 0 {
		t.Fatalf("year-old addresses stay after the retention run, or a recent attempt went: attempts=%d invitations=%d", attempts, invitations)
	}
	var recent int
	_ = db.Pool.QueryRow(ctx, "SELECT count(*) FROM event_staff_invitations WHERE email = 'recently-closed@x.test'").Scan(&recent)
	if recent != 1 {
		t.Fatalf("a recently closed invitation went: %d", recent)
	}
}
