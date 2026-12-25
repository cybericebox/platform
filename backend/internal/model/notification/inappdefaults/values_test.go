package inappdefaults_test

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/model/notification/inappdefaults"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
)

// A text of the platform among the variables is put in English; data stays as it is.
func TestEnglishVars(t *testing.T) {
	cases := map[string]struct{ name, ukrainian, english string }{
		"alarm kind": {"alarm_kind", inappdefaults.AlarmReason(inappdefaults.UK, "agent_lost"), inappdefaults.AlarmReason(inappdefaults.EN, "agent_lost")},
		"role":       {"role_name", usertext.StaffRoleInstrumental("event_owner"), "owner"},
		"head note":  {"note", usertext.HeadPassedNote, "You handed the event over."},
		"fair play":  {"message", usertext.FairPlayTeamSuspended, "The jury has suspended your team from solving tasks."},
		"own role":   {"role_name", "Наставники", "Наставники"},
		"own text":   {"message", "Привіт", "Привіт"},
		"name":       {"event_name", usertext.HeadPassedNote, usertext.HeadPassedNote},
	}
	for name, c := range cases {
		in := map[string]any{c.name: c.ukrainian, "units": 3}
		out := inappdefaults.EnglishVars(in)
		require.Equal(t, c.english, out[c.name], name)
		require.Equal(t, 3, out["units"], name)
		require.Equal(t, c.ukrainian, in[c.name], "%s: the Ukrainian values are not changed", name)
	}
}
