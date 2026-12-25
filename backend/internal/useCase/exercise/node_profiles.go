package exercise

import (
	"context"

	"github.com/rs/zerolog/log"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	infraModel "github.com/cybericebox/platform/backend/internal/model/infrastructure"
)

// SupportedProfiles are the node profiles the platform supports (the setting "Node profiles"); the container only
// while none is saved or when the setting cannot be read.
func (u *ExerciseUseCase) SupportedProfiles(ctx context.Context) exerciseModel.SupportedProfiles {
	if u.settings == nil {
		return exerciseModel.DefaultSupportedProfiles()
	}
	supported, err := u.settings.NodeProfiles(ctx)
	if err != nil {
		log.Warn().Err(err).Msg("Node profiles cannot be read, the container only applies")
		return exerciseModel.DefaultSupportedProfiles()
	}
	return supported
}

// LabCapabilitiesView is what the laboratories can run, for the catalog editor: the aggregate of the agents that are used
// (infraModel.CapabilitiesOf) and the node profiles the platform promises. It names no agent and carries no count.
type LabCapabilitiesView struct {
	infraModel.LabCapabilities
	// Profiles are the node profiles (container, microvm, vm). "none" for a profile the platform setting does not tick;
	// for a ticked one, how many laboratories can run it now (the container runs on every one).
	Profiles map[string]infraModel.Availability
	// PlatformProfiles says which profiles the platform setting ticks, so "not offered" and "no node can run it" are told
	// apart.
	PlatformProfiles map[string]bool
}

// LabCapabilities reads the cached features of the agents (no call is made). Without an infrastructure that reports them,
// or before any agent has reported, every option is "unknown".
func (u *ExerciseUseCase) LabCapabilities(ctx context.Context) LabCapabilitiesView {
	view := LabCapabilitiesView{LabCapabilities: infraModel.CapabilitiesOf(nil), Profiles: map[string]infraModel.Availability{}, PlatformProfiles: map[string]bool{}}
	if reporter, ok := u.infra.(interface {
		LabCapabilities() infraModel.LabCapabilities
	}); ok {
		view.LabCapabilities = reporter.LabCapabilities()
	}
	supported := u.SupportedProfiles(ctx)
	for _, profile := range exerciseModel.NodeProfiles {
		key := string(profile)
		view.PlatformProfiles[key] = supported.Has(profile)
		switch availability, reported := view.NodeProfiles[key]; {
		case !supported.Has(profile):
			view.Profiles[key] = infraModel.AvailabilityNone
		case profile == exerciseModel.NodeProfileContainer:
			view.Profiles[key] = infraModel.AvailabilityAll
		case reported:
			view.Profiles[key] = availability
		default:
			view.Profiles[key] = infraModel.AvailabilityUnknown
		}
	}
	return view
}

// requireProfilesSupported refuses a version with a node whose profile the platform does not support (save, publish
// and import all pass it).
func (u *ExerciseUseCase) requireProfilesSupported(
	ctx context.Context,
	variants []exerciseModel.Variant,
) error {
	return u.SupportedProfiles(ctx).UnsupportedProfile(variants)
}
