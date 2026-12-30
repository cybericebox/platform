package eventAnalytics_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
	labTraffic "github.com/cybericebox/platform/backend/internal/model/labTraffic"
	"github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

// reviewStore keeps the organizers' notes in memory.
type reviewStore struct {
	*sectionsStore
	solves map[uuid.UUID]bool
}

type integrityFixture struct {
	uc         *eventAnalytics.EventAnalyticsUseCase
	store      *reviewStore
	eventID    uuid.UUID
	noAccess   uuid.UUID // team challenge of a solve without any access
	noLab      uuid.UUID
	teamA      uuid.UUID
	taskWeb    uuid.UUID
	taskCrypto uuid.UUID
}

func newIntegrityFixture(t *testing.T) integrityFixture {
	t.Helper()
	clock := now.Add(3 * time.Hour)
	event := runningEvent()
	start := event.Lifecycle.StartAt
	teamA, teamB := uuid.UUID{15: 1}, uuid.UUID{15: 2}
	web, crypto := uuid.UUID{15: 9}, uuid.UUID{15: 10}
	tcNoAccess, tcNoLab, tcClean := uuid.UUID{15: 21}, uuid.UUID{15: 22}, uuid.UUID{15: 23}
	open := start.Add(time.Minute)
	facts := eventAnalyticsModel.IntegrityFacts{
		CollectorStart: &open,
		Solves: []eventAnalyticsModel.IntegritySolve{
			{TeamChallengeID: tcNoAccess, TeamID: teamA, TeamName: "A", ChallengeID: web, ChallengeName: "Web", Level: "easy", SolvedAt: start.Add(30 * time.Minute)},
			{TeamChallengeID: tcNoLab, TeamID: teamB, TeamName: "B", ChallengeID: web, ChallengeName: "Web", Level: "hard", SolvedAt: start.Add(time.Hour), FirstOpen: &open, HasLab: true, Lab: eventAnalyticsModel.LabUntouched},
			{TeamChallengeID: tcClean, TeamID: teamA, TeamName: "A", ChallengeID: crypto, ChallengeName: "Crypto", Level: "hard", SolvedAt: start.Add(90 * time.Minute), FirstOpen: &open},
		},
	}
	store := &reviewStore{
		sectionsStore: &sectionsStore{fakeStore: &fakeStore{}, facts: facts},
		solves:        map[uuid.UUID]bool{tcNoAccess: true, tcNoLab: true, tcClean: true},
	}
	return integrityFixture{
		uc: newUCWithStore(store, event, &clock), store: store, eventID: event.ID,
		noAccess: tcNoAccess, noLab: tcNoLab, teamA: teamA, taskWeb: web, taskCrypto: crypto,
	}
}

func TestGetEventAnalyticsIntegrity_ListsFlaggedSolves(t *testing.T) {
	f := newIntegrityFixture(t)
	ctx := context.Background()
	v, err := f.uc.GetEventAnalyticsIntegrity(ctx, f.eventID, nil, nil, eventAnalytics.IntegrityFilter{})
	require.NoError(t, err)
	require.Equal(t, 2, v.Total)
	require.Len(t, v.Items, 2)
	require.Equal(t, f.noLab, v.Items[0].TeamChallengeID, "newest first at equal signal count")
	require.Equal(t, eventAnalyticsModel.IntegrityNoWork, v.Items[0].Signals[0].Kind)
	require.True(t, v.Items[0].Signals[0].NoLab)
	require.True(t, v.Items[1].Signals[0].NoAccess)
	require.Equal(t, 2, v.Counts[eventAnalyticsModel.IntegrityNoWork])

	t.Run("filters", func(t *testing.T) {
		got, err := f.uc.GetEventAnalyticsIntegrity(ctx, f.eventID, nil, nil, eventAnalytics.IntegrityFilter{Signals: []eventAnalyticsModel.IntegrityKind{eventAnalyticsModel.IntegrityCrossFlag}})
		require.NoError(t, err)
		require.Empty(t, got.Items)
		require.Equal(t, 2, got.Counts[eventAnalyticsModel.IntegrityNoWork], "chips keep counting the other signals")

		got, err = f.uc.GetEventAnalyticsIntegrity(ctx, f.eventID, nil, nil, eventAnalytics.IntegrityFilter{TeamIDs: []uuid.UUID{f.teamA}})
		require.NoError(t, err)
		require.Len(t, got.Items, 1)
		require.Equal(t, f.noAccess, got.Items[0].TeamChallengeID)

		got, err = f.uc.GetEventAnalyticsIntegrity(ctx, f.eventID, nil, nil, eventAnalytics.IntegrityFilter{ChallengeIDs: []uuid.UUID{f.taskCrypto}})
		require.NoError(t, err)
		require.Empty(t, got.Items)
		require.Equal(t, 0, got.Total)
	})
}

type fakeLab struct {
	answers map[uuid.UUID]labTraffic.Verdict
	err     bool
	asked   int
	// surfaces of the last question.
	surfaces []labTraffic.Surface
}

func (f *fakeLab) Ask(_ context.Context, q labTraffic.Question) (labTraffic.Answer, error) {
	f.asked++
	f.surfaces = q.Surfaces
	if f.err {
		return labTraffic.Answer{}, context.DeadlineExceeded
	}
	return labTraffic.Answer{Verdict: f.answers[q.TeamID]}, nil
}

func TestLabTrafficDecidesNoLab(t *testing.T) {
	ctx := context.Background()
	run := func(lab *fakeLab) []eventAnalyticsModel.IntegrityKind {
		clock := now.Add(3 * time.Hour)
		event := runningEvent()
		start := event.Lifecycle.StartAt
		open := start.Add(time.Minute)
		team := uuid.UUID{15: 1}
		solve := eventAnalyticsModel.IntegritySolve{
			TeamChallengeID: uuid.UUID{15: 21}, TeamID: team, TeamName: "A", ChallengeID: uuid.UUID{15: 9}, ChallengeName: "Web",
			Level: "easy", SolvedAt: start.Add(30 * time.Minute), FirstOpen: &open, HasLab: true,
		}
		store := &reviewStore{
			sectionsStore: &sectionsStore{fakeStore: &fakeStore{}, facts: eventAnalyticsModel.IntegrityFacts{Solves: []eventAnalyticsModel.IntegritySolve{solve}}},
			solves:        map[uuid.UUID]bool{},
		}
		uc := eventAnalytics.New(eventAnalytics.Dependencies{
			Store: store, Events: fakeEvents{event}, Configs: fakeConfigs{}, Memberships: fakeMemberships{},
			LabTraffic: lab, Now: func() time.Time { return clock },
		})
		v, err := uc.GetEventAnalyticsIntegrity(ctx, event.ID, nil, nil, eventAnalytics.IntegrityFilter{})
		require.NoError(t, err)
		var kinds []eventAnalyticsModel.IntegrityKind
		for _, item := range v.Items {
			for _, s := range item.Signals {
				kinds = append(kinds, s.Kind)
			}
		}
		return kinds
	}
	team := uuid.UUID{15: 1}
	require.Equal(t, []eventAnalyticsModel.IntegrityKind{eventAnalyticsModel.IntegrityNoWork}, run(&fakeLab{answers: map[uuid.UUID]labTraffic.Verdict{team: labTraffic.Untouched}}))
	require.Empty(t, run(&fakeLab{answers: map[uuid.UUID]labTraffic.Verdict{team: labTraffic.Touched}}))
	// No data is never a signal.
	require.Empty(t, run(&fakeLab{answers: map[uuid.UUID]labTraffic.Verdict{team: labTraffic.Unknown}}))
	require.Empty(t, run(&fakeLab{err: true}))
}

// The lab-traffic question names the access paths of the task: a task offered
// over the VPN only must not be answered by proxy traffic, and the reverse.
func TestLabTrafficQuestionNamesTaskSurfaces(t *testing.T) {
	ctx := context.Background()
	run := func(vpn, proxy bool) (*fakeLab, int) {
		clock := now.Add(3 * time.Hour)
		event := runningEvent()
		start := event.Lifecycle.StartAt
		open := start.Add(time.Minute)
		solve := eventAnalyticsModel.IntegritySolve{
			TeamChallengeID: uuid.UUID{15: 21}, TeamID: uuid.UUID{15: 1}, TeamName: "A", ChallengeID: uuid.UUID{15: 9}, ChallengeName: "Web",
			Level: "easy", SolvedAt: start.Add(30 * time.Minute), FirstOpen: &open, HasLab: true, VPNAccess: vpn, ProxyAccess: proxy,
		}
		store := &reviewStore{
			sectionsStore: &sectionsStore{fakeStore: &fakeStore{}, facts: eventAnalyticsModel.IntegrityFacts{Solves: []eventAnalyticsModel.IntegritySolve{solve}}},
			solves:        map[uuid.UUID]bool{},
		}
		lab := &fakeLab{answers: map[uuid.UUID]labTraffic.Verdict{{15: 1}: labTraffic.Untouched}}
		uc := eventAnalytics.New(eventAnalytics.Dependencies{
			Store: store, Events: fakeEvents{event}, Configs: fakeConfigs{}, Memberships: fakeMemberships{},
			LabTraffic: lab, Now: func() time.Time { return clock },
		})
		v, err := uc.GetEventAnalyticsIntegrity(ctx, event.ID, nil, nil, eventAnalytics.IntegrityFilter{})
		require.NoError(t, err)
		noLab := 0
		for _, item := range v.Items {
			for _, s := range item.Signals {
				if s.NoLab {
					noLab++
				}
			}
		}
		return lab, noLab
	}
	lab, noLab := run(true, false)
	require.Equal(t, []labTraffic.Surface{labTraffic.SurfaceVPN}, lab.surfaces)
	require.Equal(t, 1, noLab, "an untouched stand is flagged")
	lab, noLab = run(true, true)
	require.Equal(t, []labTraffic.Surface{labTraffic.SurfaceVPN, labTraffic.SurfaceProxy}, lab.surfaces)
	require.Equal(t, 1, noLab)
	lab, noLab = run(false, true)
	require.Equal(t, []labTraffic.Surface{labTraffic.SurfaceProxy}, lab.surfaces)
	require.Equal(t, 1, noLab)
	lab, _ = run(false, false)
	require.Equal(t, []labTraffic.Surface{labTraffic.SurfaceVPN}, lab.surfaces)
}

func TestIntegrityFlagsMarkEveryFlaggedSolve(t *testing.T) {
	f := newIntegrityFixture(t)
	flags, err := f.uc.GetEventAnalyticsIntegrityFlags(context.Background(), f.eventID)
	require.NoError(t, err)
	require.Len(t, flags, 2)
}
