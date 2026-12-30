package eventContentModel_test

import (
	"testing"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
)

// A page and a required form block the same things under the same names: one mechanism, one vocabulary.
func TestPageBlocksShareTheNamesOfFormCapabilities(t *testing.T) {
	pairs := map[eventContentModel.PageBlock]eventFormModel.Capability{
		eventContentModel.BlockTasks:      eventFormModel.CapabilityChallengeView,
		eventContentModel.BlockTeamJoin:   eventFormModel.CapabilityTeamJoinOrCreate,
		eventContentModel.BlockTeamManage: eventFormModel.CapabilityTeamManage,
	}
	for block, capability := range pairs {
		if string(block) != string(capability) {
			t.Errorf("page block %q and form capability %q must be one name", block, capability)
		}
		if !eventContentModel.ValidPageBlock(block) {
			t.Errorf("%q is not a valid page block", block)
		}
	}
}

func TestCleanPageBlocks(t *testing.T) {
	got, err := eventContentModel.CleanPageBlocks([]eventContentModel.PageBlock{eventContentModel.BlockTeamManage, eventContentModel.BlockTasks, eventContentModel.BlockTeamManage})
	if err != nil || len(got) != 2 || got[0] != eventContentModel.BlockTasks || got[1] != eventContentModel.BlockTeamManage {
		t.Fatalf("blocks = %v, %v: want each once, in a stable order", got, err)
	}
	if got, err = eventContentModel.CleanPageBlocks(nil); err != nil || len(got) != 0 {
		t.Fatalf("an empty list switches the gate off: %v, %v", got, err)
	}
	for _, refused := range []eventContentModel.PageBlock{"everything", "challenge.submit", "lab.access"} {
		if _, err = eventContentModel.CleanPageBlocks([]eventContentModel.PageBlock{refused}); err == nil {
			t.Fatalf("%q must be refused", refused)
		}
	}
}

func TestCleanWaiveReason(t *testing.T) {
	if _, err := eventContentModel.CleanWaiveReason("   "); err == nil {
		t.Fatal("a waiver needs a reason")
	}
	if reason, err := eventContentModel.CleanWaiveReason(" paper form "); err != nil || reason != "paper form" {
		t.Fatalf("reason = %q, %v", reason, err)
	}
}
