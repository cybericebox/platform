package emaildefaults

// StartupSeeded are the template types created at daemon start from these defaults instead of by
// a migration (see app.seedNotificationDefaults). Database tests that compare the migrated rows
// with the defaults skip them.
var StartupSeeded = map[string]bool{"email_changed": true, "google_link_code": true, "recovery_code_used": true,
	"sign_in_method_added": true, "second_factor_confirmation": true, "second_factor_added": true, "second_factor_removed": true, "second_factor_reset": true,
	"event.modules.unscheduled":      true,
	"event.modules.none_visible":     true,
	"event.publication.held":         true,
	"participant.fair_play.decision": true, "participant.fair_play.answer": true,
	"participant.team.size_changed":    true,
	"participant.requirement.reminder": true, "participant.requirement.deadline_near": true, "participant.requirement.overdue": true,
	"event.head.assigned": true, "event.head.removed": true}

// All returns the default templates of lang, one per notification type.
func All(lang Lang) []Template {
	if lang == EN {
		return enTemplates()
	}
	return ukTemplates()
}
