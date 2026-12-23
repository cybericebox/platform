package rights

import "strings"

// The sections the screen of roles groups the rights into. A right is in exactly one.
const (
	SectionPeople         = "people"
	SectionRoles          = "roles"
	SectionJournals       = "journals"
	SectionSettings       = "settings"
	SectionMessages       = "messages"
	SectionAnalytics      = "analytics"
	SectionInfrastructure = "infrastructure"
	SectionBrain          = "brain"
	SectionEvent          = "event"
	SectionEventSettings  = "eventSettings"
	SectionPages          = "pages"
	SectionForms          = "forms"
	SectionParticipants   = "participants"
	SectionTeams          = "teams"
	SectionTasks          = "tasks"
	SectionJudging        = "judging"
	SectionLabs           = "labs"
	SectionCommunications = "communications"
	SectionStaff          = "staff"
	SectionModules        = "modules"
)

// platformSections are by the first word of a platform right.
var platformSections = map[string]string{
	"users": SectionPeople, "roles": SectionRoles, "groups": SectionRoles, "audit": SectionJournals, "errors": SectionJournals,
	"settings": SectionSettings, "mail": SectionMessages, "templates": SectionMessages, "broadcast": SectionMessages,
	"analytics": SectionAnalytics, "infra": SectionInfrastructure, "brain": SectionBrain,
}

// eventSections are by the second word of an event right; the words not listed are about the event itself.
var eventSections = map[string]string{
	"settings": SectionEventSettings, "pages": SectionPages, "forms": SectionForms, "participants": SectionParticipants,
	"teams": SectionTeams, "tasks": SectionTasks, "attempts": SectionJudging, "answers": SectionJudging,
	"verdicts": SectionJudging, "fairplay": SectionJudging, "results": SectionJudging, "labs": SectionLabs,
	"registry": SectionLabs, "comms": SectionCommunications, "mail": SectionCommunications, "stats": SectionAnalytics,
	"staff": SectionStaff,
}

// Section is the section of a right.
func Section(r Right) string {
	first, rest, _ := strings.Cut(string(r), ".")
	switch first {
	case "module":
		return SectionModules
	case "event":
		second, _, _ := strings.Cut(rest, ".")
		if section, ok := eventSections[second]; ok {
			return section
		}
		return SectionEvent
	}
	return platformSections[first]
}
