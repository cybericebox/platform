package postgres_test

import (
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

// countedTeamsExempt lists the statements that touch event_teams without applying the
// "which teams count" rule, with the reason. Everything else in the analytics, results
// and dashboard queries must apply it. The rule is written once, in the database:
//
//	competing  = event_team_visible(...): not hidden, not the moderators team, admitted;
//	registered = NOT hidden AND NOT moderators (registration numbers keep teams that are
//	             not admitted yet).
//
// Visibility is applied when a number is read, never when it is stored.
var countedTeamsExempt = map[string]string{
	"event_analytics.sql:RefreshEventActivityBuckets":                         "the buckets store every team but the moderators team; each read of them joins the visibility",
	"event_analytics_lab_telemetry.sql:ListEventTeamLabUsageMinutes":          "operational: what every stand consumed, whoever it belongs to",
	"event_analytics_lab_telemetry.sql:ListEventTeamLabMinutes":               "operational: what every stand consumed, whoever it belongs to",
	"event_analytics_lab_telemetry.sql:ListEventTeamVPNClientMinutes":         "operational: who is connected, whoever the team is",
	"event_analytics_lab_telemetry.sql:ListEventTeamLabTransitions":           "operational: stand transitions, whoever the team is",
	"event_analytics_stands.sql:ListEventStandTeams":                          "operational: a hidden test team's stand is still a stand to fix",
	"event_analytics_stands.sql:ListEventStandTransitions":                    "operational: a hidden test team's stand is still a stand to fix",
	"event_analytics_stands.sql:ListEventStandResources":                      "operational: a hidden test team's stand is still a stand to fix",
	"event_analytics_stands.sql:ListEventVPNUsage":                            "operational: who is connected, whoever the team is",
	"event_analytics_usage.sql:ListEventUsageUsers":                           "operational: VPN and lab access of every participant, for the staff",
	"platform_analytics_infrastructure_labs.sql:ListPlatformInfraHoursByKind": "infrastructure cost: every stand counts, by kind",
	"scoreboard.sql:ListTeamScoreTimeline":                                    "one team's own timeline",
}

// guardedQueryFiles are the files whose statements are numbers about the competition.
var guardedQueryFile = regexp.MustCompile(`^(event_analytics.*|platform_analytics.*|admin_dashboard|scoreboard|mail_funnels|participation_stats)\.sql$`)

// visibleCall finds every call of the predicate; standardShape is the one allowed form: the same
// alias on all seven columns, in this order.
var visibleCall = regexp.MustCompile(`event_team_visible\(([^)]*)\)`)

// stripComments drops the whole-line comments, so a mention in a comment neither fails the shape
// check nor satisfies the rule; the statement names are read before (they are comments too).
func stripComments(text string) string {
	var out []string
	for _, line := range strings.Split(text, "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "-- name: ") || !strings.HasPrefix(trimmed, "--") {
			out = append(out, line)
		}
	}
	return strings.Join(out, "\n")
}

func standardShape(args string) bool {
	args = strings.Join(strings.Fields(args), " ")
	if args == "hidden, moderators, event_id, individual, admitted_manually, admission_locked, member_count" {
		return true // inside a statement over event_teams itself, no alias
	}
	alias, _, found := strings.Cut(args, ".hidden")
	if !found || alias == "" {
		return false
	}
	return args == alias+".hidden, "+alias+".moderators, "+alias+".event_id, "+alias+".individual, "+alias+".admitted_manually, "+alias+".admission_locked, "+alias+".member_count"
}

var hiddenFilter = regexp.MustCompile(`\.hidden\b`)

// TestCountedTeams_EveryQueryAppliesTheRule keeps the rule from drifting: a new analytics
// statement that reads event_teams (or the 5-minute buckets) must call event_team_visible
// or filter on hidden, or be listed above with a reason; and the predicate has one shape.
func TestCountedTeams_EveryQueryAppliesTheRule(t *testing.T) {
	entries, err := os.ReadDir("queries")
	if err != nil {
		t.Fatal(err)
	}
	var problems []string
	seenExempt := map[string]bool{}
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".sql") {
			continue
		}
		raw, err := os.ReadFile(filepath.Join("queries", entry.Name()))
		if err != nil {
			t.Fatal(err)
		}
		text := stripComments(string(raw))
		// Every use of the predicate has the one shape, in every file.
		for _, call := range visibleCall.FindAllStringSubmatch(text, -1) {
			if !standardShape(call[1]) {
				problems = append(problems, entry.Name()+": event_team_visible is called in another shape: ("+call[1]+")")
			}
		}
		if !guardedQueryFile.MatchString(entry.Name()) {
			continue
		}
		for _, block := range strings.Split(text, "-- name: ")[1:] {
			name := strings.Fields(block)[0]
			key := entry.Name() + ":" + name
			if _, exempt := countedTeamsExempt[key]; exempt {
				seenExempt[key] = true
				continue
			}
			readsTeams := strings.Contains(block, "event_teams")
			readsBuckets := strings.Contains(block, "event_activity_buckets")
			if !readsTeams && !readsBuckets {
				continue
			}
			if readsBuckets && !strings.Contains(block, "event_team_visible(") {
				problems = append(problems, key+": reads the buckets without the visibility join")
			} else if !strings.Contains(block, "event_team_visible(") && !hiddenFilter.MatchString(block) {
				problems = append(problems, key+": reads event_teams without the counted-teams rule")
			}
		}
	}
	for key := range countedTeamsExempt {
		if !seenExempt[key] {
			problems = append(problems, key+": listed as exempt but no such statement (remove it from countedTeamsExempt)")
		}
	}
	sort.Strings(problems)
	for _, p := range problems {
		t.Error(p)
	}
}
