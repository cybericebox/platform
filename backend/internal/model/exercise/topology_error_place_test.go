package exerciseModel_test

import (
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// The author (and the assistant that wrote the document) is told which device, interface, field or connection is wrong.
func TestTopologyErrorsNameThePlace(t *testing.T) {
	const eth0 = "eth0"
	build := func() exerciseModel.Topology {
		web := exerciseModel.Device{
			ID: uuid.Must(uuid.NewV7()), Name: "web", Type: exerciseModel.DeviceTypeNode, Image: "nginx:1",
			Interfaces: []exerciseModel.Interface{{Name: eth0, IP: exerciseModel.IPConfig{Type: exerciseModel.IPConfigTypeDHCP}}},
		}
		office := exerciseModel.Device{ID: uuid.Must(uuid.NewV7()), Name: "office", Type: exerciseModel.DeviceTypeUnmanagedSwitch}
		return exerciseModel.Topology{
			Devices: []exerciseModel.Device{web, office, gw("vpn", exerciseModel.DeviceTypeVPNGateway)},
			Connections: []exerciseModel.Connection{
				conn(exerciseModel.Endpoint{Kind: exerciseModel.EndpointDevice, DeviceID: web.ID, Interface: eth0}, exerciseModel.Endpoint{Kind: exerciseModel.EndpointDevice, DeviceID: office.ID, Interface: "GigabitEthernet0/1"}),
			},
		}
	}
	for name, tc := range map[string]struct {
		mutate func(*exerciseModel.Topology)
		want   map[string]any
	}{
		"gateway reference": {func(topo *exerciseModel.Topology) {
			topo.Devices[0].Interfaces[0].IP = exerciseModel.IPConfig{
				Type: exerciseModel.IPConfigTypeStatic, AddressRef: &exerciseModel.NetworkIPRef{Gateway: "vpn", Host: 10}, GatewayRef: &exerciseModel.NetworkIPRef{Gateway: "vpn"},
			}
		}, map[string]any{"device": "web", "interface": eth0, "field": "ip.gateway_ref"}},
		"address reference of another network": {func(topo *exerciseModel.Topology) {
			topo.Devices[0].Interfaces[0].IP = exerciseModel.IPConfig{Type: exerciseModel.IPConfigTypeStatic, AddressRef: &exerciseModel.NetworkIPRef{Gateway: "vpn", Host: 10}}
		}, map[string]any{"device": "web", "interface": eth0, "gateway": "vpn"}},
		"switch port":       {func(topo *exerciseModel.Topology) { topo.Connections[0].Endpoints[1].Interface = eth0 }, map[string]any{"device": "office", "interface": eth0}},
		"missing interface": {func(topo *exerciseModel.Topology) { topo.Connections[0].Endpoints[0].Interface = "eth7" }, map[string]any{"connection": 1, "device": "web", "interface": "eth7"}},
	} {
		t.Run(name, func(t *testing.T) {
			topo := build()
			tc.mutate(&topo)
			version := exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{publishVariant(topo)}}
			err := version.ValidateForPublish()
			var coded interface{ PublicContext() map[string]any }
			require.True(t, errors.As(err, &coded), "%v", err)
			got := coded.PublicContext()
			for key, value := range tc.want {
				require.Equal(t, value, got[key], "%s of %v", key, got)
			}
		})
	}
}
