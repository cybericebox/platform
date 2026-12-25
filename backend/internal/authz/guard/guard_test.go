package guard

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
)

type source struct {
	state            State
	grants           rights.Grants
	states, loads    int
	failState, fails error
}

func (s *source) State(context.Context, uuid.UUID) (State, error) {
	s.states++
	return s.state, s.failState
}

type inTx struct{}

// InTransaction: the test says so on the context.
func (s *source) InTransaction(ctx context.Context) bool { return ctx.Value(inTx{}) != nil }

func (s *source) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	s.loads++
	return s.grants, s.fails
}

type factor bool

func (f factor) HasSecondFactor(context.Context, uuid.UUID) (bool, error) { return bool(f), nil }

var somebody = uuid.Must(uuid.NewV4())

func onAll(rs ...rights.Right) rights.Grants {
	return rights.Grants{All: []rights.Grant{{Rights: rs}}}
}

func setup(grants rights.Grants) (*source, *Guard, *time.Time) {
	s := &source{state: State{Version: 1, Admitted: true, Active: true}, grants: grants}
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	g := New(s, factor(true))
	g.now = func() time.Time { return now }
	return s, g, &now
}

func can(t *testing.T, ctx context.Context, r rights.Right) bool {
	t.Helper()
	ok, err := Can(ctx, r, rights.All())
	require.NoError(t, err)
	return ok
}

func TestNoCallerIsRefused(t *testing.T) {
	ok, err := Can(context.Background(), rights.ModuleList, rights.All())
	require.False(t, ok)
	require.ErrorIs(t, err, ErrNoCaller)
	_, err = Where(context.Background(), rights.ModuleList)
	require.ErrorIs(t, err, ErrNoCaller)
	_, err = Person(context.Background())
	require.ErrorIs(t, err, ErrNoCaller)
}

func TestLoadsOnceAndLooksAgainAfterMaxAge(t *testing.T) {
	s, g, now := setup(onAll(rights.ModuleList))
	ctx := With(context.Background(), g.Person(somebody, ViaSite, nil))
	require.Equal(t, 0, s.loads, "nothing is read before the first question")
	require.True(t, can(t, ctx, rights.ModuleList))
	require.True(t, can(t, ctx, rights.ModuleList))
	require.Equal(t, []int{1, 1}, []int{s.states, s.loads})

	// A change is not seen while the snapshot is young.
	s.grants, s.state.Version = rights.Grants{}, 2
	*now = now.Add(MaxAge - time.Second)
	require.True(t, can(t, ctx, rights.ModuleList))
	require.Equal(t, []int{1, 1}, []int{s.states, s.loads})

	*now = now.Add(time.Second)
	require.False(t, can(t, ctx, rights.ModuleList))
	require.Equal(t, []int{2, 2}, []int{s.states, s.loads})

	// Nothing changed: the state is read, the grants are not.
	*now = now.Add(MaxAge)
	require.False(t, can(t, ctx, rights.ModuleList))
	require.Equal(t, []int{3, 2}, []int{s.states, s.loads})
}

func TestABlockedAccountHoldsNothing(t *testing.T) {
	s, g, now := setup(onAll(rights.ModuleList))
	ctx := With(context.Background(), g.Person(somebody, ViaSite, nil))
	require.True(t, can(t, ctx, rights.ModuleList))
	s.state.Admitted, s.state.Active = false, false
	*now = now.Add(MaxAge)
	require.False(t, can(t, ctx, rights.ModuleList))
}

func TestReloadForgets(t *testing.T) {
	s, g, _ := setup(rights.Grants{})
	ctx := With(context.Background(), g.Person(somebody, ViaSite, nil))
	require.False(t, can(t, ctx, rights.ModuleList))
	s.grants = onAll(rights.ModuleList)
	require.False(t, can(t, ctx, rights.ModuleList))
	Reload(ctx)
	require.True(t, can(t, ctx, rights.ModuleList))
}

func TestExpiryIsJudgedAtTheTimeOfTheQuestion(t *testing.T) {
	_, g, now := setup(rights.Grants{})
	s := g.source.(*source)
	s.grants = rights.Grants{All: []rights.Grant{{Rights: []rights.Right{rights.ModuleList}, ExpiresAt: now.Add(time.Second)}}}
	ctx := With(context.Background(), g.Person(somebody, ViaSite, nil))
	require.True(t, can(t, ctx, rights.ModuleList))
	*now = now.Add(2 * time.Second)
	require.False(t, can(t, ctx, rights.ModuleList))
}

func TestALostSessionHoldsNothing(t *testing.T) {
	_, g, _ := setup(onAll(rights.ModuleList))
	alive := true
	ctx := With(context.Background(), g.Person(somebody, ViaSite, func() bool { return alive }))
	require.True(t, can(t, ctx, rights.ModuleList))
	alive = false
	require.False(t, can(t, ctx, rights.ModuleList))
	_, err := Person(ctx)
	require.ErrorIs(t, err, ErrNotAPerson)
}

func TestAFailedReadRefuses(t *testing.T) {
	s, g, now := setup(onAll(rights.ModuleList))
	ctx := With(context.Background(), g.Person(somebody, ViaSite, nil))
	require.True(t, can(t, ctx, rights.ModuleList))
	s.failState = errors.New("database is away")
	*now = now.Add(MaxAge)
	ok, err := Can(ctx, rights.ModuleList, rights.All())
	require.False(t, ok)
	require.Error(t, err)
}

func TestAnonymousHoldsNothing(t *testing.T) {
	_, g, _ := setup(onAll(rights.ModuleList))
	ctx := With(context.Background(), g.Anonymous())
	require.False(t, can(t, ctx, rights.ModuleList))
	scopes, err := Where(ctx, rights.ModuleList)
	require.NoError(t, err)
	require.False(t, scopes.All)
	_, err = Person(ctx)
	require.ErrorIs(t, err, ErrNotAPerson)
}

func TestThePlatformHoldsWhatItNamesAndNothingElse(t *testing.T) {
	s, g, _ := setup(onAll(rights.ModuleDelete))
	ctx := With(context.Background(), g.Platform("job:test", rights.ModuleEdit))
	require.True(t, can(t, ctx, rights.ModuleEdit))
	require.True(t, can(t, ctx, rights.ModuleList), "what the right requires comes with it")
	require.False(t, can(t, ctx, rights.ModuleDelete))
	require.Equal(t, 0, s.states+s.loads)
}

func TestARightThatWaitsForASecondFactorSaysSo(t *testing.T) {
	_, g, _ := setup(onAll(rights.UsersView, rights.UsersDelete))
	g.factors = factor(false)
	ctx := With(context.Background(), g.Person(somebody, ViaSite, nil))
	ok, err := Can(ctx, rights.UsersDelete, rights.All())
	require.False(t, ok)
	require.ErrorIs(t, err, secondFactorModel.ErrSecondFactorNeeded.Err())
}

func TestWhatIsReadInATransactionIsNotRemembered(t *testing.T) {
	s, g, _ := setup(rights.Grants{})
	ctx := With(context.Background(), g.Person(somebody, ViaSite, nil))
	open := context.WithValue(ctx, inTx{}, true)
	// Granted by the transaction, seen inside it.
	s.grants = onAll(rights.ModuleList)
	require.True(t, can(t, open, rights.ModuleList))
	// Rolled back.
	s.grants = rights.Grants{}
	require.False(t, can(t, ctx, rights.ModuleList))
}

func TestASessionOfASignInCodeHoldsOnlyWhatAParticipantHas(t *testing.T) {
	event, other := uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4())
	// The person holds roles, on everything and on the event of the session.
	grants := onAll(rights.ModuleList)
	grants.Events = map[uuid.UUID][]rights.Grant{event: {{Rights: []rights.Right{rights.EventSee, rights.ModuleList}}}}
	_, g, _ := setup(grants)
	ctx := With(context.Background(), g.EventSession(somebody, event, nil))
	for _, on := range []rights.Object{rights.All(), rights.Event(event), rights.Event(other), rights.Module(uuid.Must(uuid.NewV4()), event)} {
		for _, r := range []rights.Right{rights.ModuleList, rights.EventSee} {
			ok, err := Can(ctx, r, on)
			require.NoError(t, err)
			require.False(t, ok, "%s on %+v", r, on)
			ok, err = Holds(ctx, r, on)
			require.NoError(t, err)
			require.False(t, ok, "%s on %+v", r, on)
		}
	}
	scopes, err := Where(ctx, rights.ModuleList)
	require.NoError(t, err)
	require.Equal(t, rights.Scopes{}, scopes)
	_, err = Person(ctx)
	require.ErrorIs(t, err, ErrEventSession)
	_, err = Own(ctx, other)
	require.ErrorIs(t, err, ErrNotAPerson)
	id, err := Own(ctx, event)
	require.NoError(t, err)
	require.Equal(t, somebody, id)
}

// The gate refuses only a blocked or removed account: one whose set-up is not finished keeps its own rows. Its roles
// count once the set-up is done, which changes no version.
func TestAnUnfinishedAccountHasItsOwnRowsAndNoRoles(t *testing.T) {
	s, g, now := setup(rights.Grants{})
	s.state.Active = false
	ctx := With(context.Background(), g.Person(somebody, ViaSite, nil))
	id, err := Person(ctx)
	require.NoError(t, err)
	require.Equal(t, somebody, id)
	require.False(t, can(t, ctx, rights.ModuleList))

	s.grants, s.state.Active = onAll(rights.ModuleList), true
	*now = now.Add(MaxAge)
	require.True(t, can(t, ctx, rights.ModuleList))
}

func TestABlockedPersonHasNothingOfTheirOwn(t *testing.T) {
	s, g, now := setup(rights.Grants{})
	ctx := With(context.Background(), g.Person(somebody, ViaJob, nil))
	id, err := Person(ctx)
	require.NoError(t, err)
	require.Equal(t, somebody, id)
	s.state.Admitted, s.state.Active = false, false
	*now = now.Add(MaxAge)
	_, err = Person(ctx)
	require.ErrorIs(t, err, ErrNotAPerson)
	_, err = Own(ctx, uuid.Must(uuid.NewV4()))
	require.ErrorIs(t, err, ErrNotAPerson)
}

func TestHoldsIsQuietAboutTheSecondFactor(t *testing.T) {
	_, g, _ := setup(onAll(rights.UsersView, rights.UsersDelete))
	g.factors = factor(false)
	ctx := With(context.Background(), g.Person(somebody, ViaSite, nil))
	ok, err := Holds(ctx, rights.UsersDelete, rights.All())
	require.NoError(t, err)
	require.False(t, ok)
	scopes, err := Where(ctx, rights.UsersDelete)
	require.NoError(t, err)
	require.Equal(t, rights.Scopes{}, scopes)
}
