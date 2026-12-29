package auth_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/auth"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/pkg/password"
)

type codeEnv struct {
	t         *testing.T
	db        *testhelpers.TestDB
	auth      *auth.AuthUseCase
	events    *event.EventUseCase
	organizer uuid.UUID
	cfg       config.AuthConfig
}

var testEntryKeys = authModel.EntryCodeKeys{{7}}

// instance is one replica: its own runtime and use case over the shared database.
func (e *codeEnv) instance() *auth.AuthUseCase {
	uc := auth.NewAuthUseCase(auth.Dependencies{
		Repo: e.db.Queries, Password: password.New(password.Config{HashCost: 4}), Sessions: testSessions(e.t),
		Config: e.cfg,
	})
	uc.SetFactorUnitOfWork(postgres.NewUnitOfWorker[auth.IRepository](postgres.NewUoWFactory(e.db.Pool)))
	uc.SetEntryCodeKeys(testEntryKeys)
	return uc
}

func newCodeEnv(t *testing.T) *codeEnv {
	t.Helper()
	e := &codeEnv{t: t, db: testhelpers.SetupTestDB(t),
		cfg: config.AuthConfig{SessionIdleTTL: time.Hour, SessionAbsoluteTTL: 48 * time.Hour, Hosts: testHosts("example.test")}}
	testhelpers.GrantAccountRoles(t, e.db)
	e.auth = e.instance()
	e.events = event.NewEventUseCase(event.Dependencies{Repo: e.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(e.db.Pool))})
	e.events.SetEntryCodes(testEntryKeys, e.auth)
	e.organizer = e.person("user", "active")
	return e
}

func (e *codeEnv) exec(sql string, args ...any) {
	e.t.Helper()
	_, err := e.db.Pool.Exec(context.Background(), sql, args...)
	require.NoError(e.t, err)
}

func (e *codeEnv) count(sql string, args ...any) (n int) {
	e.t.Helper()
	require.NoError(e.t, e.db.Pool.QueryRow(context.Background(), sql, args...).Scan(&n))
	return n
}

func (e *codeEnv) person(role, status string) uuid.UUID {
	e.t.Helper()
	id := uuid.Must(uuid.NewV7())
	_, err := userRepo.New(e.db.Queries).Create(context.Background(), userModel.NewGoogleUser(id, id.String()+"@example.test", "Ann", "Lee", time.Now()))
	require.NoError(e.t, err)
	e.exec(`UPDATE users SET role = $2, status = $3 WHERE id = $1`, id, role, status)
	return id
}

func (e *codeEnv) event(tag string, on bool) uuid.UUID {
	e.t.Helper()
	ctx, now := context.Background(), time.Now()
	ev, err := eventModel.NewEvent(tag, "Event "+tag, now.Add(-time.Hour), time.Time{}, e.organizer, now)
	require.NoError(e.t, err)
	created, err := eventRepo.New(e.db.Queries).Create(ctx, ev)
	require.NoError(e.t, err)
	_, err = eventConfigRepo.New(e.db.Queries).Create(ctx, eventConfigModel.NewEventConfig(created.ID, now))
	require.NoError(e.t, err)
	// The sign-in by code is for people in the room.
	e.exec(`UPDATE event_configs SET venue = 'onsite' WHERE event_id = $1`, created.ID)
	if on {
		require.NoError(e.t, e.events.SetSignInCodeEnabled(e.actor(), created.ID, true))
	}
	return created.ID
}

func (e *codeEnv) actor() context.Context {
	return rbac.ContextWithCurrentUserSession(context.Background(), rbac.Claims{UserID: e.organizer, Role: rbac.RoleUser})
}

func (e *codeEnv) participant(eventID uuid.UUID) uuid.UUID {
	id := e.person("user", "active")
	e.exec(`INSERT INTO event_participants (event_id, user_id, status, created_at) VALUES ($1, $2, 2, now())`, eventID, id)
	return id
}

func (e *codeEnv) issue(eventID, userID uuid.UUID) string {
	e.t.Helper()
	issued, err := e.events.IssueSignInCode(e.actor(), eventID, userID, e.organizer)
	require.NoError(e.t, err)
	return issued.Code
}

func signInWith(uc *auth.AuthUseCase, eventID uuid.UUID, code, browser, address string) (string, error) {
	return uc.SignInWithEventCode(context.Background(), auth.EventCodeSignIn{
		EventID: eventID, Code: code, Browser: browser, Address: address,
		Meta: authModel.SessionMetadata{IP: authModel.SessionIP(address)},
	})
}

func TestEventCodeSignIn(t *testing.T) {
	e := newCodeEnv(t)
	eventID := e.event("ctf", false)
	person := e.participant(eventID)

	// Off by default: nothing is issued or taken.
	_, err := e.events.IssueSignInCode(e.actor(), eventID, person, e.organizer)
	require.ErrorIs(t, err, authModel.ErrAuthEventSessionDisabled.Err())
	_, err = signInWith(e.auth, eventID, "K7MP-4XRT", "b", "203.0.113.1")
	require.ErrorIs(t, err, authModel.ErrAuthEventSessionDisabled.Err())

	require.NoError(t, e.events.SetSignInCodeEnabled(e.actor(), eventID, true))
	require.Equal(t, 1, e.count(`SELECT count(*) FROM event_journal WHERE event_id = $1 AND action = 'settings.sign_in_code_updated' AND actor_id = $2`, eventID, e.organizer))

	first := e.issue(eventID, person)
	require.Regexp(t, `^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$`, first)
	require.Zero(t, e.count(`SELECT count(*) FROM event_sign_in_codes WHERE code_hash LIKE '%' || $1 || '%'`, first[:4]))
	require.Equal(t, 1, e.count(`SELECT count(*) FROM event_journal WHERE action = 'participant.code_issued' AND object_id = $1 AND after IS NOT DISTINCT FROM before`, person))

	// A new code kills the one before.
	second := e.issue(eventID, person)
	_, err = signInWith(e.auth, eventID, first, "b1", "203.0.113.1")
	require.ErrorIs(t, err, authModel.ErrAuthEntryCodeInvalid.Err())
	// Lower case, no dash.
	cookie, err := signInWith(e.auth, eventID, lower(second), "b1", "203.0.113.1")
	require.NoError(t, err)
	pass, err := e.auth.OpenSession(cookie)
	require.NoError(t, err)
	require.Equal(t, eventID, pass.Ticket.EventID)
	claims, err := e.auth.LoadCaller(context.Background(), pass)
	require.NoError(t, err)
	require.Equal(t, person, claims.UserID)
	require.Equal(t, "ctf", claims.EventTag)
	require.Equal(t, 1, e.count(`SELECT count(*) FROM sign_in_attempts WHERE user_id = $1 AND method = 'event-code' AND outcome = 'success'`, person))

	// One use.
	_, err = signInWith(e.auth, eventID, second, "b2", "203.0.113.1")
	require.ErrorIs(t, err, authModel.ErrAuthEntryCodeInvalid.Err())

	// The next code ends the session the last one opened.
	third := e.issue(eventID, person)
	_, err = e.auth.OpenSession(cookie)
	require.ErrorIs(t, err, authModel.ErrAuthInvalidSession.Err())

	// Expired.
	e.exec(`UPDATE event_sign_in_codes SET expires_at = now() - interval '1 second' WHERE user_id = $1`, person)
	_, err = signInWith(e.auth, eventID, third, "b3", "203.0.113.1")
	require.ErrorIs(t, err, authModel.ErrAuthEntryCodeInvalid.Err())

	// Another event's code.
	other := e.event("other", true)
	fourth := e.issue(eventID, person)
	_, err = signInWith(e.auth, other, fourth, "b4", "203.0.113.1")
	require.ErrorIs(t, err, authModel.ErrAuthEntryCodeInvalid.Err())

	// The person stopped being in the event after the code was issued: the same answer as a wrong code.
	e.exec(`UPDATE event_participants SET status = 3 WHERE event_id = $1 AND user_id = $2`, eventID, person)
	_, err = signInWith(e.auth, eventID, fourth, "b5", "203.0.113.1")
	require.ErrorIs(t, err, authModel.ErrAuthEntryCodeInvalid.Err())
}

// An online event has no sign-in by code: it can not be switched on, and going online ends what was open.
func TestSignInCode_OnlineEvent(t *testing.T) {
	e := newCodeEnv(t)
	eventID := e.event("room", true)
	person := e.participant(eventID)
	cookie, err := signInWith(e.auth, eventID, e.issue(eventID, person), "b1", "203.0.113.1")
	require.NoError(t, err)
	unused := e.issue(eventID, e.participant(eventID))

	config, err := e.events.GetEventConfig(context.Background(), eventID)
	require.NoError(t, err)
	save := func(venue eventConfigModel.Venue) {
		t.Helper()
		saved, saveErr := e.events.UpdateEventConfig(e.actor(), eventID, event.UpdateConfigInput{
			Registration: config.Registration, ScoreboardVisibility: config.ScoreboardVisibility,
			ParticipantsVisibility: config.ParticipantsVisibility, MaxTeamSize: config.MaxTeamSize, Venue: &venue,
		}, e.organizer)
		require.NoError(t, saveErr)
		require.Equal(t, venue, saved.Venue)
	}
	save(eventConfigModel.VenueHybrid)
	_, err = e.auth.OpenSession(cookie)
	require.NoError(t, err, "a hybrid event keeps the codes")

	save(eventConfigModel.VenueOnline)
	_, err = e.auth.OpenSession(cookie)
	require.ErrorIs(t, err, authModel.ErrAuthInvalidSession.Err())
	enabled, err := e.events.SignInCodeEnabled(context.Background(), eventID)
	require.NoError(t, err)
	require.False(t, enabled)
	require.Zero(t, e.count(`SELECT count(*) FROM event_sign_in_codes WHERE event_id = $1`, eventID))
	_, err = signInWith(e.auth, eventID, unused, "b2", "203.0.113.1")
	require.ErrorIs(t, err, authModel.ErrAuthEventSessionDisabled.Err())
	require.Equal(t, 1, e.count(`SELECT count(*) FROM event_journal WHERE event_id = $1 AND action = 'settings.sign_in_code_updated' AND after @> '{"enabled":false}'`, eventID))
	require.Equal(t, 1, e.count(`SELECT count(*) FROM event_journal WHERE event_id = $1 AND after @> '{"venue":"online"}'`, eventID))

	require.ErrorIs(t, e.events.SetSignInCodeEnabled(e.actor(), eventID, true), eventConfigModel.ErrSignInCodeOnline.Err())
	// back in the room the switch stays off until the organizer turns it on
	save(eventConfigModel.VenueOnSite)
	enabled, err = e.events.SignInCodeEnabled(context.Background(), eventID)
	require.NoError(t, err)
	require.False(t, enabled)
	require.NoError(t, e.events.SetSignInCodeEnabled(e.actor(), eventID, true))
}

func lower(code string) string {
	out := []byte(code[:4] + code[5:])
	for i, c := range out {
		if c >= 'A' && c <= 'Z' {
			out[i] = c + 'a' - 'A'
		}
	}
	return string(out)
}

func TestIssueSignInCode_Refusals(t *testing.T) {
	e := newCodeEnv(t)
	eventID := e.event("ctf", true)
	issue := func(userID uuid.UUID) error {
		_, err := e.events.IssueSignInCode(e.actor(), eventID, userID, e.organizer)
		return err
	}
	require.ErrorIs(t, issue(e.organizer), authModel.ErrAuthEntryCodeForSelf.Err())

	manager := e.participant(eventID)
	e.exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key, granted_at) VALUES ($1, $2, 'event_moderator', now())`, eventID, manager)
	require.ErrorIs(t, issue(manager), authModel.ErrAuthEventSessionStaff.Err())

	for name, c := range map[string]struct {
		sql  string
		want error
	}{
		"platform role": {`UPDATE users SET role = 'admin' WHERE id = $1`, authModel.ErrAuthEventSessionStaff.Err()},
		"blocked":       {`UPDATE users SET status = 'blocked' WHERE id = $1`, authModel.ErrAuthEventSessionBlocked.Err()},
		"rejected":      {`UPDATE event_participants SET status = 3 WHERE user_id = $1`, authModel.ErrAuthEventSessionNotMember.Err()},
	} {
		userID := e.participant(eventID)
		e.exec(c.sql, userID)
		require.ErrorIs(t, issue(userID), c.want, name)
	}
	require.ErrorIs(t, issue(e.person("user", "active")), authModel.ErrAuthEventSessionNotMember.Err())

	late := e.participant(eventID)
	e.exec(`UPDATE events SET archive_at = now() - interval '1 second' WHERE id = $1`, eventID)
	require.ErrorIs(t, issue(late), authModel.ErrAuthEventSessionEventOver.Err())
	require.Zero(t, e.count(`SELECT count(*) FROM event_sign_in_codes`))
	require.Zero(t, e.count(`SELECT count(*) FROM event_journal WHERE action = 'participant.code_issued'`))
}

// An unfinished account enters with a code, takes its step, stays unfinished, keeps its place when it finishes the
// set-up later, and is not purged while it takes part.
func TestEventCodeUnfinishedAccount(t *testing.T) {
	e := newCodeEnv(t)
	ctx := context.Background()
	eventID := e.event("ctf", true)
	person := e.participant(eventID)
	e.exec(`UPDATE users SET status = 'incomplete', first_name = '', last_name = '', hashed_password = NULL, email_confirmed = false, tos_accepted_at = NULL, legal_documents = '{}', created_at = now() - interval '40 days' WHERE id = $1`, person)
	e.cfg.TermsURL, e.cfg.PrivacyURL = "https://example.test/terms", "https://example.test/privacy"
	uc := e.instance()

	cookie, err := signInWith(uc, eventID, e.issue(eventID, person), "b", "203.0.113.1")
	require.NoError(t, err)
	load := func() authModel.AuthClaims {
		pass, err := uc.OpenSession(cookie)
		require.NoError(t, err)
		claims, err := uc.LoadCaller(ctx, pass)
		require.NoError(t, err)
		return claims
	}
	require.True(t, load().EventStepPending)
	step, err := uc.GetEventProfileStep(ctx, person)
	require.NoError(t, err)
	require.Equal(t, auth.EventProfileStep{Required: true, Documents: []string{"terms", "privacy"}}, step)
	require.ErrorIs(t, uc.CompleteEventProfileStep(ctx, person, "Ann", "Lee", []string{"terms"}), authModel.ErrTosNotAccepted.Err())
	require.NoError(t, uc.CompleteEventProfileStep(ctx, person, "Ann", "Lee", []string{"terms", "privacy"}))
	claims := load()
	require.False(t, claims.EventStepPending)
	require.True(t, claims.ProfileUnfinished)
	require.Equal(t, 1, e.count(`SELECT count(*) FROM users WHERE id = $1 AND status = 'incomplete' AND NOT email_confirmed AND hashed_password IS NULL
		AND first_name = 'Ann' AND tos_accepted_at IS NOT NULL AND legal_documents = '{terms,privacy}'`, person))

	// The purge of unconfirmed accounts, 40 days on: the participant stays; somebody who takes part in nothing goes.
	stranger := e.person("user", "incomplete")
	e.exec(`UPDATE users SET created_at = now() - interval '40 days' WHERE id = $1`, stranger)
	purged, err := e.db.Queries.PurgeUnconfirmedAccounts(ctx, postgres.PurgeUnconfirmedAccountsParams{CreatedBefore: time.Now().Add(-30 * 24 * time.Hour), NowAt: time.Now(), BatchSize: 100})
	require.NoError(t, err)
	require.EqualValues(t, 1, purged)
	require.Equal(t, 1, e.count(`SELECT count(*) FROM users WHERE id = $1`, person))

	// The set-up finishes later on the normal path and keeps the participation and the accepted documents.
	user, err := userRepo.New(e.db.Queries).GetByID(ctx, person)
	require.NoError(t, err)
	before := user.UpdatedAt
	require.NoError(t, user.CompleteSetup("Ann", "Lee", "hash", []string{"terms", "privacy"}, []string{"terms", "privacy"}, func() (bool, error) { return false, nil }, time.Now()))
	affected, err := userRepo.New(e.db.Queries).Update(ctx, user, before)
	require.NoError(t, err)
	require.EqualValues(t, 1, affected)
	require.False(t, load().ProfileUnfinished)
	require.Equal(t, 1, e.count(`SELECT count(*) FROM event_participants WHERE user_id = $1 AND status = 2`, person))

	// The account that never finished stays while the event is not over and 30 days after its effective finish or its
	// archiving; an event without any finish keeps it however old it is.
	e.exec(`UPDATE users SET status = 'incomplete' WHERE id = $1`, person)
	day := 24 * time.Hour
	at := func(ago time.Duration) *time.Time { v := time.Now().Add(-ago); return &v }
	for _, c := range []struct {
		name                     string
		finish, manual, archived *time.Time
		purged                   int64
	}{
		{name: "no finish at all"},
		{name: "not yet finished", finish: at(-day)},
		{name: "finished 30 days ago less an hour", finish: at(30*day - time.Hour)},
		{name: "finished by hand 30 days ago less an hour", manual: at(30*day - time.Hour)},
		{name: "archived 30 days ago less an hour", archived: at(30*day - time.Hour)},
		{name: "finished 30 days and an hour ago", finish: at(30*day + time.Hour), purged: 1},
	} {
		e.exec(`UPDATE events SET lifecycle_configured = true, publish_at = $2, start_at = $2, available_from = $2,
			finish_at = $3, withdraw_at = NULL, manual_finished_at = $4, archive_at = $5 WHERE id = $1`,
			eventID, at(90*day), c.finish, c.manual, c.archived)
		purged, err = e.db.Queries.PurgeUnconfirmedAccounts(ctx, postgres.PurgeUnconfirmedAccountsParams{CreatedBefore: time.Now().Add(-30 * day), NowAt: time.Now(), BatchSize: 100})
		require.NoError(t, err, c.name)
		require.Equal(t, c.purged, purged, c.name)
	}
}

// After the finish an open session goes on (12 hours): the results and the closing forms are read, no code is issued
// or taken. Then it is dead. (That it can not answer is held by the event: useCase/event.)
func TestEventCodeAfterTheFinish(t *testing.T) {
	e := newCodeEnv(t)
	ctx := context.Background()
	eventID := e.event("ctf", true)
	lifecycle := func(finishedAgo time.Duration) {
		e.exec(`UPDATE events SET lifecycle_configured = true, publish_at = now() - interval '2 days', start_at = now() - interval '2 days',
			available_from = now() - interval '2 days', finish_at = $2, withdraw_at = NULL WHERE id = $1`, eventID, time.Now().Add(-finishedAgo))
	}
	e.exec(`UPDATE event_configs SET scoreboard_visibility = 2 WHERE event_id = $1`, eventID) // the results are public
	lifecycle(-time.Hour)
	person, late := e.participant(eventID), e.participant(eventID)
	team := uuid.Must(uuid.NewV7())
	e.exec(`INSERT INTO event_teams (id, event_id, name, join_code, captain_id, member_count, individual, created_at, updated_at) VALUES ($1, $2, 'Team', 'code', $3, 1, true, now(), now())`, team, eventID, person)
	e.exec(`UPDATE event_participants SET team_id = $1, team_role = 0 WHERE event_id = $2 AND user_id = $3`, team, eventID, person)
	cookie, err := signInWith(e.auth, eventID, e.issue(eventID, person), "b", "203.0.113.1")
	require.NoError(t, err)
	unused := e.issue(eventID, late)
	pass, err := e.auth.OpenSession(cookie)
	require.NoError(t, err)

	lifecycle(time.Minute)
	claims, err := e.auth.LoadCaller(ctx, pass)
	require.NoError(t, err)
	session := rbac.ContextWithCurrentUserSession(ctx, claims)
	_, err = e.events.ListPendingEventForms(session, eventID, person)
	require.NoError(t, err)
	_, err = e.events.GetOwnTeamResults(session, eventID, person)
	require.NoError(t, err)
	_, err = e.events.IssueSignInCode(e.actor(), eventID, late, e.organizer)
	require.ErrorIs(t, err, authModel.ErrAuthEventSessionEventOver.Err())
	_, err = signInWith(e.auth, eventID, unused, "b2", "203.0.113.1")
	require.ErrorIs(t, err, authModel.ErrAuthEntryCodeInvalid.Err())

	lifecycle(authModel.EventSessionAfterFinish)
	_, err = e.auth.LoadCaller(ctx, pass)
	require.ErrorIs(t, err, authModel.ErrAuthInvalidSession.Err())
}

func TestEventCodeSwitchOff(t *testing.T) {
	e := newCodeEnv(t)
	eventID := e.event("ctf", true)
	signedIn, waiting := e.participant(eventID), e.participant(eventID)
	cookie, err := signInWith(e.auth, eventID, e.issue(eventID, signedIn), "b", "203.0.113.1")
	require.NoError(t, err)
	pass, err := e.auth.OpenSession(cookie)
	require.NoError(t, err)
	code := e.issue(eventID, waiting)

	require.NoError(t, e.events.SetSignInCodeEnabled(e.actor(), eventID, false))
	_, err = e.auth.OpenSession(cookie)
	require.ErrorIs(t, err, authModel.ErrAuthInvalidSession.Err(), "revoked")
	_, err = e.auth.LoadCaller(context.Background(), pass)
	require.ErrorIs(t, err, authModel.ErrAuthInvalidSession.Err(), "and refused by the per-request check")
	require.NoError(t, e.events.SetSignInCodeEnabled(e.actor(), eventID, true))
	_, err = signInWith(e.auth, eventID, code, "b", "203.0.113.1")
	require.ErrorIs(t, err, authModel.ErrAuthEntryCodeInvalid.Err(), "the codes went with the switch")
}

// Only wrong tries are counted, per browser, per address and per event, across instances.
func TestEventCodeLimits(t *testing.T) {
	e := newCodeEnv(t)
	eventID := e.event("ctf", true)
	code := e.issue(eventID, e.participant(eventID))
	second := e.instance()
	wrong := func(uc *auth.AuthUseCase, browser, address string) error {
		_, err := signInWith(uc, eventID, "AAAA-AAAA", browser, address)
		return err
	}
	limited := authModel.ErrAuthTooManyRequests.Err()
	invalid := authModel.ErrAuthEntryCodeInvalid.Err()

	// 20 tries of one browser at once on two instances: exactly 5 are looked at.
	var wg sync.WaitGroup
	results := make(chan error, 20)
	for i := range 20 {
		uc := e.auth
		if i%2 == 1 {
			uc = second
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			results <- wrong(uc, "one", "203.0.113.1")
		}()
	}
	wg.Wait()
	close(results)
	looked := 0
	for err := range results {
		if errors.Is(err, invalid) {
			looked++
		} else {
			require.ErrorIs(t, err, limited)
		}
	}
	require.Equal(t, 5, looked)
	_, err := signInWith(second, eventID, code, "one", "203.0.113.1")
	require.ErrorIs(t, err, limited, "the right code waits too")

	// The address: 30 wrong tries, whatever the browser.
	for i := range 25 {
		require.ErrorIs(t, wrong(e.auth, "browser-"+string(rune('a'+i)), "203.0.113.1"), invalid)
	}
	require.ErrorIs(t, wrong(second, "fresh", "203.0.113.1"), limited)

	// The event: 100 wrong tries, whatever the address.
	for i := range 70 {
		require.ErrorIs(t, wrong(e.auth, "n"+string(rune('a'+i)), "198.51.100."+string(rune('0'+i%10))+string(rune('0'+i/10))), invalid)
	}
	require.ErrorIs(t, wrong(e.auth, "fresh", "192.0.2.77"), limited)

	// A minute later the event takes codes again, and a right code leaves no failure behind.
	e.exec(`UPDATE event_sign_in_failures SET created_at = created_at - interval '61 seconds'`)
	_, err = signInWith(e.auth, eventID, code, "one", "203.0.113.1")
	require.NoError(t, err)
	require.Zero(t, e.count(`SELECT count(*) FROM event_sign_in_failures`))
	require.Zero(t, e.count(`SELECT count(*) FROM event_sign_in_failures WHERE address_hash LIKE '%203.0.113%'`))
}
