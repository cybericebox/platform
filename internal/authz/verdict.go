package authz

// VerdictAdmits is the rule of who decides the cases of fair play (POST .../fairplay/cases/:id/decision and the
// revision), for one request.
//
//   - Keys mode: whoever holds event.verdicts.decide at the event. The owner does not hold it by default; the owner may
//     give it to themself (the jury role), which the event journal records.
//   - Gate mode, and compare mode (where the gate decides): while the event has no live jury, today's gate (an organiser
//     of the event); as soon as it has at least one holder of the jury role, only the holders of event.verdicts.decide.
//     So appointing a jury takes the decision away from the organisers at once, before the key check decides anything else.
//
// gate is today's check and is asked only when it can decide; holds is whether the caller holds event.verdicts.decide.
func VerdictAdmits(mode Mode, juryExists, holds bool, gate func() (bool, error)) (bool, error) {
	if mode == ModeKeys || juryExists {
		return holds, nil
	}
	return gate()
}
