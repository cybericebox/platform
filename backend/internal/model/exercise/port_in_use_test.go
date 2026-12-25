package exerciseModel_test

import (
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// The failure names both connections that want the port.
func TestPortInUseNamesBothConnections(t *testing.T) {
	device := func(name string, kind exerciseModel.DeviceType) exerciseModel.Device {
		d := exerciseModel.Device{ID: uuid.Must(uuid.NewV7()), Name: name, Type: kind}
		if kind == exerciseModel.DeviceTypeNode {
			d.Interfaces = []exerciseModel.Interface{{Name: "eth0"}}
		}
		return d
	}
	gateway, web, db := device("vpn", exerciseModel.DeviceTypeVPNGateway), device("web", exerciseModel.DeviceTypeNode), device("db", exerciseModel.DeviceTypeNode)
	cable := func(a, b exerciseModel.Device) exerciseModel.Connection {
		return exerciseModel.Connection{Endpoints: []exerciseModel.Endpoint{
			{Kind: exerciseModel.EndpointDevice, DeviceID: a.ID, Interface: "eth0"},
			{Kind: exerciseModel.EndpointDevice, DeviceID: b.ID, Interface: "eth0"},
		}}
	}
	version := exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{{Topology: exerciseModel.Topology{
		Devices:     []exerciseModel.Device{gateway, web, db},
		Connections: []exerciseModel.Connection{cable(gateway, web), cable(gateway, db)},
	}}}}

	var found bool
	for failure := range version.PublishFailures() {
		if !errors.Is(failure, exerciseModel.ErrPortInUse.Err()) {
			continue
		}
		found = true
		context := publicContext(t, failure)
		require.Equal(t, 2, context["connection"])
		require.Equal(t, 1, context["other_connection"])
		require.Equal(t, "vpn", context["device"])
	}
	require.True(t, found)
}
