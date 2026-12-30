// Package eventAnalyticsModel owns the event analytics rules
// (docs/EVENT-ANALYTICS.md): who may see which report (§7), how VPN sessions
// are derived from handshakes (D5) and when the rollups of an event are
// final (§5).
package eventAnalyticsModel

// Access is what one viewer may see in the analytics of one event.
type Access struct {
	// Sections: every analytics section and the event report on the screen.
	Sections bool
	// Sensitive: individual-level views — the text of wrong answers and the
	// integrity section.
	Sensitive bool
	// Answers: the answer texts and the right answers of the tasks (the right event.answers.view).
	Answers bool
	// Export: the CSV exports and the report download. Data leaves the system
	// only with the owner, write moderators and platform admins; a read-only
	// moderator (observer) and an admin viewer read it on the screen.
	Export bool
	// People: per-person rows (names, last visits, VPN sessions) of
	// "Usage". A read-only moderator gets the aggregates only.
	People bool
	// Traffic: byte and proxy request figures (usage, stands, lab telemetry). Platform staff who read the
	// statistics, never the event's own staff; for everyone else the fields are absent from the answers.
	Traffic bool
}
