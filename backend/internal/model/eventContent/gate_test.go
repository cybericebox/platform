package eventContentModel_test

import (
	"testing"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	taskAccessModel "github.com/cybericebox/platform/backend/internal/model/taskAccess"
)

// A page and a required form block the same things under the same names: one mechanism, one vocabulary.
func TestPageBlocksShareTheNamesOfFormCapabilities(t *testing.T) {
	pairs := map[eventContentModel.PageBlock]eventFormModel.Capability{
		eventContentModel.BlockTasks:      eventFormModel.CapabilityChallengeView,
		eventContentModel.BlockAnswers:    eventFormModel.CapabilityChallengeSubmit,
		eventContentModel.BlockMachines:   eventFormModel.CapabilityLabAccess,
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
	for capability, name := range map[taskAccessModel.Capability]eventContentModel.PageBlock{
		taskAccessModel.CapabilityView:   eventContentModel.BlockTasks,
		taskAccessModel.CapabilitySubmit: eventContentModel.BlockAnswers,
		taskAccessModel.CapabilityLab:    eventContentModel.BlockMachines,
	} {
		if string(capability) != string(name) {
			t.Errorf("task access capability %q and page block %q must be one name", capability, name)
		}
	}
}

func TestCleanPageBlocks(t *testing.T) {
	got, err := eventContentModel.CleanPageBlocks([]eventContentModel.PageBlock{eventContentModel.BlockMachines, eventContentModel.BlockTasks, eventContentModel.BlockMachines})
	if err != nil || len(got) != 2 || got[0] != eventContentModel.BlockTasks || got[1] != eventContentModel.BlockMachines {
		t.Fatalf("blocks = %v, %v: want each once, in a stable order", got, err)
	}
	if got, err = eventContentModel.CleanPageBlocks(nil); err != nil || len(got) != 0 {
		t.Fatalf("an empty list switches the gate off: %v, %v", got, err)
	}
	if _, err = eventContentModel.CleanPageBlocks([]eventContentModel.PageBlock{"everything"}); err == nil {
		t.Fatal("an unknown block must be refused")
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
