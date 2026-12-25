package inappdefaults

import "github.com/cybericebox/platform/backend/internal/model/usertext"

// Some variables of a notification are texts of the platform itself, not data: the reason of a readiness alarm, the
// name of a ready role, the sentence of a head change and the neutral messages of fair play. The emitters give them
// in Ukrainian; EnglishVars swaps them for the English wording when the English copy is rendered. Anything else
// (names, a composed role, a message a person wrote) stays as it is.

// EnglishVars returns vars with every platform text among the values in English. vars is not changed.
func EnglishVars(vars map[string]any) map[string]any {
	out := make(map[string]any, len(vars))
	for name, value := range vars {
		out[name] = value
		text, ok := value.(string)
		if !ok {
			continue
		}
		if english, known := englishValues[name][text]; known {
			out[name] = english
		}
	}
	return out
}

// englishValues is keyed by variable name, then by the Ukrainian text.
var englishValues = buildEnglishValues() //nolint:gochecknoglobals // a constant table

func buildEnglishValues() map[string]map[string]string {
	alarms := map[string]string{}
	for kind, text := range alarmReasons[UK] {
		alarms[text] = alarmReasons[EN][kind]
	}
	roles := map[string]string{}
	for key, english := range staffRolesEN {
		roles[usertext.StaffRoleInstrumental(key)] = english
	}
	return map[string]map[string]string{
		"alarm_kind": alarms,
		"role_name":  roles,
		"note": {
			usertext.HeadAssignedNote:       "You now have all rights at the event.",
			usertext.HeadPassedNote:         "You handed the event over.",
			usertext.HeadChangedByAdminNote: "A platform administrator changed the owner.",
			usertext.HeadSelfAppointedNote:  "A platform administrator appointed themselves the owner.",
		},
		"message": {
			usertext.FairPlayWarning:        "The jury has looked at the course of the competition and asks your team to follow the rules carefully. Thank you for understanding.",
			usertext.FairPlayTeamSuspended:  "The jury has suspended your team from solving tasks.",
			usertext.FairPlayTeamExcluded:   "The jury has excluded your team from the rating: answers are not accepted, the tasks can still be read.",
			usertext.FairPlayPersonExcluded: "The jury has excluded one member of your team from the event.",
			usertext.FairPlayRevised:        "The jury has revised its earlier decision about your team. Ask the organizers for details.",
			usertext.FairPlayAnswerAnnulled: "The jury has not counted your team's answer to one of the tasks.",
		},
	}
}

// staffRolesEN is the English name of the ready roles of an event, by role key.
var staffRolesEN = map[string]string{ //nolint:gochecknoglobals // a constant table
	"event_owner":          "owner",
	"event_manager":        "manager",
	"event_moderator":      "moderator",
	"event_observer":       "observer",
	"event_task_author":    "exercise author",
	"event_analyst":        "analyst",
	"event_jury":           "jury member",
	"event_content":        "content manager",
	"event_teams":          "team manager",
	"event_lab_operator":   "lab operator",
	"event_communications": "communications manager",
}
