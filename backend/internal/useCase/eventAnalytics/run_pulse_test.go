package eventAnalytics

import (
	"testing"

	eventStandModel "github.com/cybericebox/platform/backend/internal/model/eventStand"
)

// The reasons are built with the same constants and helpers the stand engine writes them with, never with a copy of the text.
func TestPulseReason_SortsWhatTheEngineWrites(t *testing.T) {
	for _, tc := range []struct{ reason, want string }{
		{eventStandModel.ImageUnavailableReason("registry/web:1"), PulseReasonImageUnavailable},
		{eventStandModel.FailureReason(eventStandModel.ReasonStatusUnavailable, "timeout"), PulseReasonStatusUnavailable},
		{eventStandModel.FailureReason(eventStandModel.ReasonTopologyUnavailable, "no topology"), PulseReasonTopologyUnavailable},
		{eventStandModel.FailureReason(eventStandModel.ReasonBootstrapFailed, "no flag"), PulseReasonBootstrapFailed},
		{eventStandModel.FailureReason(eventStandModel.ReasonDeployFailed, "boom"), PulseReasonDeployFailed},
		{"something the agent wrote", PulseReasonLabFailed},
		{"", PulseReasonLabFailed},
	} {
		if got, _ := pulseReason(tc.reason); got != tc.want {
			t.Errorf("%q = %q, want %q", tc.reason, got, tc.want)
		}
	}
	if _, device := pulseReason(eventStandModel.ImageUnavailableReason("registry/web:1")); device != "registry/web:1" {
		t.Errorf("device = %q", device)
	}
}
