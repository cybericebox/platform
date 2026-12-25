package exerciseModel_test

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// Which devices need an image: every node (a container, a micro VM, a VM); not a switch, a hub or a gateway. A linked
// variant takes the base's image or its own.
func TestPublishNeedsAnImageOnEveryNode(t *testing.T) {
	missing := func(version exerciseModel.ExerciseVersion) map[string]bool {
		out := map[string]bool{}
		for failure := range version.PublishFailures() {
			var coded interface{ PublicContext() map[string]any }
			require.ErrorAs(t, failure, &coded)
			public := coded.PublicContext()
			if public["reason"] == exerciseModel.ReasonImageMissing {
				out[public["device"].(string)] = true
			}
		}
		return out
	}
	device := func(name string, kind exerciseModel.DeviceType, profile exerciseModel.NodeProfile, image string) exerciseModel.Device {
		return exerciseModel.Device{ID: uuid.Must(uuid.NewV7()), Name: name, Type: kind, Profile: profile, Image: image}
	}
	devices := []exerciseModel.Device{
		device("container", exerciseModel.DeviceTypeNode, exerciseModel.NodeProfileContainer, ""),
		device("legacy", exerciseModel.DeviceTypeContainer, "", ""),
		device("vm", exerciseModel.DeviceTypeNode, exerciseModel.NodeProfileVM, ""),
		device("ready", exerciseModel.DeviceTypeNode, "", "nginx:1"),
		device("switch", exerciseModel.DeviceTypeUnmanagedSwitch, "", ""),
		device("hub", exerciseModel.DeviceTypeHub, "", ""),
		device("vpn-1", exerciseModel.DeviceTypeVPNGateway, "", ""),
		device("internet-1", exerciseModel.DeviceTypeInternetGateway, "", ""),
	}
	base := exerciseModel.Variant{ID: uuid.Must(uuid.NewV7()), Topology: exerciseModel.Topology{Devices: devices}}
	version := exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{base}}
	assert.Equal(t, map[string]bool{"container": true, "legacy": true, "vm": true}, missing(version))

	linked := exerciseModel.Variant{
		ID: uuid.Must(uuid.NewV7()), LinkedTo: uuid.NullUUID{UUID: base.ID, Valid: true},
		ImageOverrides: []exerciseModel.ImageOverride{{DeviceID: devices[3].ID, Image: "nginx:2"}},
	}
	version.Variants = append(version.Variants, linked)
	require.NoError(t, version.SyncLinkedVariants())
	assert.Equal(t, "nginx:2", version.Variants[1].Topology.Devices[3].Image)
	assert.False(t, missing(version)["ready"])
}
