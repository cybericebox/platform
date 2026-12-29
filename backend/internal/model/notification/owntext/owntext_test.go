package owntext

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

const email = `[{"type":"rich_text","content":{"root":{"type":"root","children":[
	{"type":"heading","tag":"h1","children":[{"type":"text","text":"Head"}]},
	{"type":"paragraph","children":[{"type":"text","text":"From "},{"type":"variable","varName":"min"}]},
	{"type":"paragraph","children":[{"type":"text","text":"Team "},{"type":"variable","varName":"team_name"}]}]}}},
	{"type":"button","label":"Open","url":"{{event_url}}"}]`

func TestOwnWordsReplaceTheReadyTextAndKeepTheRest(t *testing.T) {
	vars := map[string]string{"min": "2", "team_name": "Alpha"}
	require.Equal(t, "From 2", EmailText([]byte(email), vars, "team_name"))
	require.Equal(t, "Team Alpha", EmailKept([]byte(email), vars, "team_name"))

	body, err := Email([]byte(email), "one\ntwo", "team_name")
	require.NoError(t, err)
	require.Equal(t, "one\ntwo", EmailText(body, vars, "team_name"))
	require.Equal(t, "Team Alpha", EmailKept(body, vars, "team_name"))
	require.Contains(t, string(body), `"Head"`)
	require.Contains(t, string(body), `"button"`)
	require.False(t, strings.Contains(string(body), "From "))

	html := HTML("<p>From {{.min}}</p><p>Team {{.team_name}}</p>", "<b>x</b> {{.user_email}}\ny", "team_name")
	require.Equal(t, "<p>&lt;b&gt;x&lt;/b&gt; &#123;&#123;.user_email}}<br>y</p><p>Team {{.team_name}}</p>", html)
}
