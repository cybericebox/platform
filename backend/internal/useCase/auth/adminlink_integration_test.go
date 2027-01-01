package auth_test

import (
	"bytes"
	"context"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog"
	"github.com/rs/zerolog/log"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	payloads "github.com/cybericebox/platform/backend/internal/model/notification/types/payloads"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	temporalCodeModel "github.com/cybericebox/platform/backend/internal/model/temporalCode"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/auth"
	"github.com/cybericebox/platform/backend/pkg/password"
	"github.com/cybericebox/platform/backend/pkg/token"
)

// firstAdminEnv is a fresh platform on a real database, with the use case of the server and of the operator command.
type firstAdminEnv struct {
	t    *testing.T
	db   *testhelpers.TestDB
	uc   *auth.AuthUseCase
	mail *fakeNotifier
}

func newFirstAdminEnv(t *testing.T) *firstAdminEnv {
	t.Helper()
	db := testhelpers.SetupTestDB(t)
	e := &firstAdminEnv{t: t, db: db, mail: &fakeNotifier{}}
	e.uc = auth.NewAuthUseCase(auth.Dependencies{
		Repo:     db.Queries,
		Accounts: e.accounts(),
		Token:    token.MustNew(token.Config{TokenSignature: "test-signing-key-that-is-long-enough"}),
		Password: password.New(password.Config{HashCost: 4}),
		Notifier: e.mail,
		Sessions: testSessions(t),
		Config:   config.AuthConfig{SessionIdleTTL: time.Hour, SignupSetupTokenTTL: time.Hour, Hosts: testHosts("example.test")},
	})
	e.uc.SetFactorUnitOfWork(postgres.NewUnitOfWorker[auth.IRepository](postgres.NewUoWFactory(db.Pool)))
	return e
}

func (e *firstAdminEnv) accounts() *rights.Accounts {
	store := rightsRepo.New(e.db.Queries)
	return rights.NewAccounts(rights.NewChecker(store, rights.FactorsOff, nil), store)
}

func (e *firstAdminEnv) issue(email string) auth.AdminLink {
	e.t.Helper()
	link, err := e.uc.IssueFirstAdminLink(context.Background(), email)
	require.NoError(e.t, err)
	return link
}

// finish is the set-up page opened with the link and sent.
func (e *firstAdminEnv) finish(url string) error {
	_, raw, found := strings.Cut(url, "token=")
	require.True(e.t, found, url)
	_, _, err := e.uc.CompleteRegistration(context.Background(), raw, "Root", "Admin", "Secret!1", nil, "", authModel.SessionMetadata{})
	return err
}

func (e *firstAdminEnv) fullAccess(email string) bool {
	e.t.Helper()
	user, err := e.db.Queries.GetUserByEmail(context.Background(), email)
	require.NoError(e.t, err)
	full, err := e.accounts().HoldsFullAccess(context.Background(), user.ID)
	require.NoError(e.t, err)
	return full
}

func (e *firstAdminEnv) count(query string, args ...any) (n int) {
	e.t.Helper()
	require.NoError(e.t, e.db.Pool.QueryRow(context.Background(), query, args...).Scan(&n))
	return n
}

const grantsCount = `SELECT count(*) FROM access_grants`

// The link makes the account, and full access comes as the set-up is finished by it, not before.
func TestTheFirstAdminLinkGivesFullAccessOnceTheSetUpIsFinished(t *testing.T) {
	e := newFirstAdminEnv(t)
	before := time.Now()
	link := e.issue(" Root@Example.test ")
	require.True(t, strings.HasPrefix(link.URL, "https://id.example.test/setup/?token="), link.URL)
	require.WithinDuration(t, before.Add(30*time.Minute), link.ExpiresAt, time.Minute)
	require.Zero(t, e.mail.calls, "nothing is mailed")
	require.Zero(t, e.count(grantsCount), "issuing the link gives nothing")

	_, raw, _ := strings.Cut(link.URL, "token=")
	setup, err := e.uc.GetSetupContext(context.Background(), raw)
	require.NoError(t, err)
	require.Equal(t, "root@example.test", setup.Email)
	require.Zero(t, e.count(grantsCount), "opening the link gives nothing")

	require.NoError(t, e.finish(link.URL))
	require.True(t, e.fullAccess("root@example.test"))

	// used: neither the link nor the command gives anything any more
	require.ErrorIs(t, e.finish(link.URL), authModel.ErrInvalidToken.Err())
	_, err = e.uc.IssueFirstAdminLink(context.Background(), "second@example.test")
	require.ErrorIs(t, err, auth.ErrFullAccessHeld)
	require.Zero(t, e.count(`SELECT count(*) FROM users WHERE email = 'second@example.test'`), "a refusal leaves no account")
}

// Registration on the site gives no role to any address, also to the one the link was issued for.
func TestRegistrationOnTheSiteGivesNoRole(t *testing.T) {
	e := newFirstAdminEnv(t)
	t.Setenv("SUPER_ADMIN_EMAIL", "root@example.test")
	ctx := context.Background()
	link := e.issue("root@example.test")
	for _, email := range []string{"root@example.test", "anybody@example.test"} {
		require.NoError(t, e.uc.BeginEmailRegistration(ctx, email, ""))
		require.NoError(t, e.finish(e.mail.registrationURL(t)))
		require.False(t, e.fullAccess(email), email)
	}
	require.Zero(t, e.count(grantsCount))
	// the account is registered: the operator's link is over with it, and a new one needs another address
	require.Error(t, e.finish(link.URL))
	_, err := e.uc.IssueFirstAdminLink(ctx, "root@example.test")
	require.ErrorIs(t, err, auth.ErrAdminLinkAccountExists)
	require.Zero(t, e.count(grantsCount))
}

// Whoever asks the site for a registration letter with the address cannot end the operator's link.
func TestASignUpDoesNotEndTheFirstAdminLink(t *testing.T) {
	e := newFirstAdminEnv(t)
	link := e.issue("root@example.test")
	require.NoError(t, e.uc.BeginEmailRegistration(context.Background(), "root@example.test", ""))
	mailed := e.mail.registrationURL(t)
	require.NoError(t, e.finish(link.URL))
	require.True(t, e.fullAccess("root@example.test"))
	require.Error(t, e.finish(mailed), "the mailed link is over with the set-up")
}

func TestAnExpiredOrReplacedFirstAdminLinkGivesNothing(t *testing.T) {
	e := newFirstAdminEnv(t)
	replaced := e.issue("one@example.test")
	again := e.issue("two@example.test")
	require.Equal(t, 1, e.count(`SELECT count(*) FROM temporal_codes WHERE type = $1`, temporalCodeModel.FirstAdminLinkCodeType), "one link lives at a time")
	require.ErrorIs(t, e.finish(replaced.URL), authModel.ErrInvalidToken.Err())

	_, err := e.db.Pool.Exec(context.Background(), `UPDATE temporal_codes SET expires_at = now() - interval '1 second'`)
	require.NoError(t, err)
	require.ErrorIs(t, e.finish(again.URL), authModel.ErrInvalidToken.Err())
	require.Zero(t, e.count(grantsCount))
	require.Zero(t, e.count(`SELECT count(*) FROM users WHERE status = 'active'`))

	// the command takes the unfinished account again
	require.NoError(t, e.finish(e.issue("two@example.test").URL))
	require.True(t, e.fullAccess("two@example.test"))
}

// A link that is still good gives nothing once somebody holds full access: the account stays unfinished.
func TestTheFirstAdminLinkIsDeadOnceSomebodyHoldsFullAccess(t *testing.T) {
	e := newFirstAdminEnv(t)
	ctx := context.Background()
	link := e.issue("root@example.test")
	holder := uuid.Must(uuid.NewV7())
	_, err := e.db.Pool.Exec(ctx, `INSERT INTO users (id, email, status, email_confirmed) VALUES ($1, 'holder@example.test', 'active', true)`, holder)
	require.NoError(t, err)
	require.NoError(t, e.db.Queries.SetUserPlatformRole(ctx, postgres.SetUserPlatformRoleParams{UserID: holder, Role: string(rbac.RoleSuperAdmin)}))

	require.ErrorIs(t, e.finish(link.URL), authModel.ErrInvalidToken.Err())
	require.False(t, e.fullAccess("root@example.test"))
	require.Equal(t, 1, e.count(`SELECT count(*) FROM users WHERE email = 'root@example.test' AND status = 'incomplete'`))
}

// Two runs of the command at once, and two people finishing at once: one link lives, one administrator comes out.
func TestParallelRunsLeaveOneFirstAdministrator(t *testing.T) {
	e := newFirstAdminEnv(t)
	emails := []string{"one@example.test", "two@example.test", "one@example.test", "two@example.test"}
	links := make([]auth.AdminLink, len(emails))
	parallel := func(work func(int)) {
		var wg sync.WaitGroup
		for i := range emails {
			wg.Add(1)
			go func() { defer wg.Done(); work(i) }()
		}
		wg.Wait()
	}
	errs := make([]error, len(emails))
	parallel(func(i int) { links[i], errs[i] = e.uc.IssueFirstAdminLink(context.Background(), emails[i]) })
	for _, err := range errs {
		require.NoError(t, err)
	}
	require.Equal(t, 1, e.count(`SELECT count(*) FROM temporal_codes`))
	require.Equal(t, 2, e.count(`SELECT count(*) FROM users`))

	parallel(func(i int) { errs[i] = e.finish(links[i].URL) })
	finished := 0
	for _, err := range errs {
		if err == nil {
			finished++
		}
	}
	require.Equal(t, 1, finished)
	require.Equal(t, 1, e.count(grantsCount))

	// the same link twice at once
	again := newFirstAdminEnv(t)
	link := again.issue("root@example.test")
	parallel(func(i int) { errs[i] = again.finish(link.URL) })
	finished = 0
	for _, err := range errs {
		if err == nil {
			finished++
		}
	}
	require.Equal(t, 1, finished)
	require.Equal(t, 1, again.count(grantsCount))
}

// The log names the account; the link and its token are in the answer only, the database keeps a hash.
func TestTheFirstAdminLinkIsNotLoggedOrStored(t *testing.T) {
	e := newFirstAdminEnv(t)
	var logged bytes.Buffer
	before := log.Logger
	log.Logger = zerolog.New(&logged)
	t.Cleanup(func() { log.Logger = before })
	link := e.issue("root@example.test")
	_, raw, _ := strings.Cut(link.URL, "token=")
	require.Contains(t, logged.String(), "The link of the first administrator was issued")
	require.NotContains(t, logged.String(), "token=")
	require.NotContains(t, logged.String(), raw)
	require.NotContains(t, logged.String(), "root@example.test")
	require.Zero(t, e.count(`SELECT count(*) FROM temporal_codes WHERE code = $1 OR data::text LIKE '%' || $1 || '%'`, raw))
}

func TestTheFirstAdminLinkNeedsAnAddress(t *testing.T) {
	e := newFirstAdminEnv(t)
	for _, email := range []string{"", "root", "Root <root@example.test>"} {
		_, err := e.uc.IssueFirstAdminLink(context.Background(), email)
		require.ErrorIs(t, err, authModel.ErrAuthInvalidEmail.Err(), email)
	}
	require.Zero(t, e.count(`SELECT count(*) FROM users`))
}

// registrationURL is the link of the last registration letter.
func (f *fakeNotifier) registrationURL(t *testing.T) string {
	t.Helper()
	payload, ok := f.lastPayload.(payloads.ContinueRegistrationPayload)
	require.True(t, ok, "the last letter is %T", f.lastPayload)
	return payload.RegistrationURL
}
