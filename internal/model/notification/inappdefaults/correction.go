package inappdefaults

// The message to the members of a team whose question the organizers corrected. Created at daemon start (see
// startupdefaults.Seed). It names the question and nothing of its answer.
func init() {
	StartupSeeded["participant.question.corrected"] = true
	uk = append(uk,
		Template{"participant.question.corrected", "Питання виправлено", "Організатори виправили питання «{{.task_name}}» заходу «{{.event_name}}». Бали й місця могли змінитися: перегляньте результати.", "{{.event_url}}"},
	)
	en = append(en,
		Template{"participant.question.corrected", "A question was corrected", "The organizers corrected the question «{{.task_name}}» of «{{.event_name}}». Points and places may have changed: see the results.", "{{.event_url}}"},
	)
}
