package eventAnalytics

import "testing"

func TestPulseReason_ClosedList(t *testing.T) {
	for reason, want := range map[string]string{
		"ImageUnavailable: registry/web:1": PulseReasonImageUnavailable,
		"Laboratory status unavailable: x": PulseReasonStatusUnavailable,
		"Topology unavailable: x":          PulseReasonTopologyUnavailable,
		"Bootstrap resolution failed: x":   PulseReasonBootstrapFailed,
		"Deploy failed: x":                 PulseReasonDeployFailed,
		"something the agent wrote":        PulseReasonLabFailed,
		"":                                 PulseReasonLabFailed,
	} {
		if got, _ := pulseReason(reason); got != want {
			t.Errorf("%q = %q, want %q", reason, got, want)
		}
	}
	if _, device := pulseReason("ImageUnavailable: registry/web:1"); device != "registry/web:1" {
		t.Errorf("device = %q", device)
	}
}
