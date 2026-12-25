package broadcastUseCase_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	broadcastModel "github.com/cybericebox/platform/backend/internal/model/notification/broadcast"
	broadcastUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/broadcast"
)

// Each field of a filter narrows the accounts, its values are alternatives, and fields narrow together.
func TestBroadcastAudienceFilter(t *testing.T) {
	db, _, uc, _ := harness2(t)
	ctx := context.Background()
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := db.Pool.Exec(ctx, sql, args...)
		require.NoError(t, err)
	}
	people := map[string]uuid.UUID{}
	for _, name := range []string{"root", "player", "pending", "staffer", "autumn", "support", "grouped", "stale", "plain"} {
		people[name] = seedUser(t, db, name+"@filter.test", name, "F")
	}
	event := func(tag string) uuid.UUID {
		now := time.Now()
		e, err := eventModel.NewEvent(tag, tag+" CTF", now, now.Add(24*time.Hour), people["root"], now)
		require.NoError(t, err)
		created, err := eventRepo.New(db.Queries).Create(ctx, e)
		require.NoError(t, err)
		return created.ID
	}
	spring, autumn := event("spring"), event("autumn")
	participant := `INSERT INTO event_participants (event_id, user_id, status, created_at) VALUES ($1, $2, $3, now())`
	exec(participant, spring, people["player"], 2)
	exec(participant, spring, people["pending"], 1)
	exec(participant, autumn, people["autumn"], 2)
	exec(participant, spring, people["stale"], 2)
	exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_manager')`, spring, people["staffer"])
	exec(`INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'support')`, people["support"])
	group, archived := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	exec(`INSERT INTO access_groups (id, name) VALUES ($1, 'Jury')`, group)
	exec(`INSERT INTO access_groups (id, name, archived_at) VALUES ($1, 'Old', now())`, archived)
	exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2), ($1, $3)`, group, people["grouped"], people["player"])
	// A role held through a group counts as one held directly.
	exec(`INSERT INTO access_grants (subject_type, subject_id, role_key) VALUES ('group', $1, 'admin_viewer')`, group)
	exec(`UPDATE users SET last_seen = now() - interval '40 days' WHERE id = $1`, people["stale"])

	filter := func(a broadcastModel.Audience) broadcastModel.Audience { a.Kind = broadcastModel.KindFilter; return a }
	events := func(part broadcastModel.EventPart, ids ...uuid.UUID) broadcastModel.Audience {
		return filter(broadcastModel.Audience{EventIDs: ids, EventPart: part})
	}
	for name, c := range map[string]struct {
		audience broadcastModel.Audience
		want     int
	}{
		"participants of one event":  {events(broadcastModel.PartParticipants, spring), 2},
		"participants of two events": {events(broadcastModel.PartParticipants, spring, autumn), 3},
		"staff":                      {events(broadcastModel.PartStaff, spring), 1},
		"everyone of the event":      {events(broadcastModel.PartEveryone, spring), 3},
		"a role":                     {filter(broadcastModel.Audience{Roles: []string{"support"}}), 1},
		"a role through a group":     {filter(broadcastModel.Audience{Roles: []string{"admin_viewer"}}), 2},
		"two roles":                  {filter(broadcastModel.Audience{Roles: []string{"support", "admin_viewer"}}), 3},
		"no role":                    {filter(broadcastModel.Audience{Roles: []string{broadcastModel.RoleNone}}), 6},
		"a group":                    {filter(broadcastModel.Audience{GroupIDs: []uuid.UUID{group}}), 2},
		"seen lately":                {filter(broadcastModel.Audience{ActiveDays: 30}), 8},
		"seen in a year":             {filter(broadcastModel.Audience{ActiveDays: 365}), 9},
		"participants seen lately":   {filter(broadcastModel.Audience{EventIDs: []uuid.UUID{spring}, EventPart: broadcastModel.PartParticipants, ActiveDays: 30}), 1},
		"participants in a group":    {filter(broadcastModel.Audience{EventIDs: []uuid.UUID{spring}, EventPart: broadcastModel.PartParticipants, GroupIDs: []uuid.UUID{group}}), 1},
	} {
		n, err := uc.CountBroadcastAudience(ctx, nil, c.audience)
		require.NoError(t, err, name)
		require.Equal(t, c.want, n, name)
	}

	for field, a := range map[string]broadcastModel.Audience{
		broadcastModel.FieldFilter: filter(broadcastModel.Audience{}),
		"EventPart":                filter(broadcastModel.Audience{EventIDs: []uuid.UUID{spring}}),
		"EventIDs":                 events(broadcastModel.PartStaff, uuid.Must(uuid.NewV7())),
		"GroupIDs":                 filter(broadcastModel.Audience{GroupIDs: []uuid.UUID{archived}}),
		"Roles":                    filter(broadcastModel.Audience{Roles: []string{"event_manager_of_nothing"}}),
		"ActiveDays":               filter(broadcastModel.Audience{ActiveDays: 366}),
	} {
		_, err := uc.CountBroadcastAudience(ctx, nil, a)
		var refusal interface{ PublicContext() map[string]any }
		require.ErrorAs(t, err, &refusal, field)
		require.Equal(t, field, refusal.PublicContext()["field"])
	}

	sent, err := uc.SendBroadcast(ctx, broadcastUseCase.SendInput{ActorID: people["root"], Content: emailAndInApp(), Audience: filter(broadcastModel.Audience{
		EventIDs: []uuid.UUID{spring}, EventPart: broadcastModel.PartEveryone, GroupIDs: []uuid.UUID{group}, Roles: []string{"admin_viewer", broadcastModel.RoleNone}})})
	require.NoError(t, err)
	require.Equal(t, int32(1), sent.RecipientCount)
	want := broadcastModel.AudienceNames{Events: []string{"spring CTF"}, Groups: []string{"Jury"}, Roles: []string{"Observer", ""}}
	require.Equal(t, want, sent.AudienceNames)
	got, err := uc.GetBroadcast(ctx, sent.ID, nil)
	require.NoError(t, err)
	require.Equal(t, want, got.AudienceNames)
	require.Equal(t, []uuid.UUID{spring}, got.Audience.EventIDs, "the filter is stored as it was chosen")
	list, total, err := uc.ListBroadcastsPage(ctx, broadcastModel.ListFilter{Scope: "platform", Limit: 10})
	require.NoError(t, err)
	require.EqualValues(t, 1, total)
	require.Equal(t, want, list[0].AudienceNames)
}
