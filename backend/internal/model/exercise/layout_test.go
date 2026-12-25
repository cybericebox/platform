package exerciseModel_test

import (
	"encoding/json"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

func layoutTopology() (exerciseModel.Topology, string) {
	id := uuid.Must(uuid.NewV7())
	return exerciseModel.Topology{Devices: []exerciseModel.Device{{
		ID: id, Name: "web", Type: exerciseModel.DeviceTypeNode,
		Interfaces: []exerciseModel.Interface{{Name: "eth0"}},
	}}}, id.String()
}

func TestLayoutNamesBecomeIDsAndBack(t *testing.T) {
	topology, id := layoutTopology()
	named := &exerciseModel.NamedLayout{
		Positions:        map[string]exerciseModel.LayoutPoint{"web": {X: 0.5, Y: 0.25}, "ghost": {X: 1}},
		PortLabelOffsets: map[string]map[string]exerciseModel.LayoutPoint{"web": {"eth0": {Y: 2}}},
	}
	stored := exerciseModel.StoredLayout(named, topology.Devices)
	require.Contains(t, string(stored), id)
	require.NotContains(t, string(stored), `"web"`)
	require.Equal(t, named, exerciseModel.DocumentLayout(stored, topology.Devices))
}

func TestLayoutAbsentIsNothingAndEmptyClears(t *testing.T) {
	require.Nil(t, exerciseModel.StoredLayout(nil, nil))
	require.JSONEq(t, `{"version":1}`, string(exerciseModel.StoredLayout(&exerciseModel.NamedLayout{}, nil)))
}

func TestCarryLayoutDropsRemovedDevices(t *testing.T) {
	topology, id := layoutTopology()
	gone := uuid.Must(uuid.NewV7()).String()
	raw := json.RawMessage(`{"version":1,"positions":{"` + id + `":{"x":0.1,"y":0.2},"` + gone + `":{"x":0.3,"y":0.4},"kept name":{"x":0,"y":0}}}`)
	carried := string(exerciseModel.CarryLayout(raw, topology.Devices))
	require.Contains(t, carried, id)
	require.Contains(t, carried, "kept name")
	require.NotContains(t, carried, gone)
	require.Nil(t, exerciseModel.CarryLayout(nil, topology.Devices))
}

func TestWarnings(t *testing.T) {
	topology, _ := layoutTopology()
	topology.Devices[0].Interfaces[0].IP = exerciseModel.IPConfig{Type: exerciseModel.IPConfigTypeStatic, Addresses: []string{"10.200.0.5/24"}}
	topology.VisualRender = exerciseModel.StoredLayout(&exerciseModel.NamedLayout{
		Icons:            map[string]string{"web": "no-such-icon"},
		PortLabelOffsets: map[string]map[string]exerciseModel.LayoutPoint{"web": {"eth9": {}}},
		Positions:        map[string]exerciseModel.LayoutPoint{"ghost": {}},
	}, topology.Devices)
	gateway := exerciseModel.Device{ID: uuid.Must(uuid.NewV7()), Name: "out", Type: exerciseModel.DeviceTypeInternetGateway}
	client := exerciseModel.Device{ID: uuid.Must(uuid.NewV7()), Name: "pc", Type: exerciseModel.DeviceTypeNode,
		Interfaces: []exerciseModel.Interface{{Name: "eth0", IP: exerciseModel.IPConfig{Type: exerciseModel.IPConfigTypeDHCP}}}}
	topology.Devices = append(topology.Devices, gateway, client)
	topology.Connections = []exerciseModel.Connection{{Endpoints: []exerciseModel.Endpoint{
		{Kind: exerciseModel.EndpointDevice, DeviceID: client.ID, Interface: "eth0"},
		{Kind: exerciseModel.EndpointDevice, DeviceID: gateway.ID, Interface: exerciseModel.GatewayPort},
	}}}

	names := func() []string {
		version := exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{{Topology: topology}}}
		var out []string
		for name, warning := range version.Warnings() {
			require.Error(t, warning)
			out = append(out, name)
		}
		return out
	}
	require.Equal(t, []string{
		exerciseModel.WarnOwnAddressInPlatformRange, exerciseModel.WarnDHCPWithoutServer,
		exerciseModel.WarnLayoutUnknownName, exerciseModel.WarnLayoutUnknownName, exerciseModel.WarnLayoutUnknownName,
	}, names())

	topology.Devices[1].DHCP = true
	require.NotContains(t, names(), exerciseModel.WarnDHCPWithoutServer)
}

func TestPublicationRefusesWhatTheLaboratoryWouldNotTake(t *testing.T) {
	for name, tc := range map[string]struct{ iface, mac, field string }{
		"upper case":       {iface: "Eth0", field: "name"},
		"too long":         {iface: "abcdefghijklmnop", field: "name"},
		"reserved":         {iface: "eda", field: "name"},
		"loopback":         {iface: "lo", field: "name"},
		"not a mac":        {iface: "eth0", mac: "zz", field: "mac"},
		"multicast":        {iface: "eth0", mac: "01:00:00:00:00:01", field: "mac"},
		"all zeros":        {iface: "eth0", mac: "00:00:00:00:00:00", field: "mac"},
		"a platform's leg": {iface: "eth0", mac: "0a:00:00:00:00:01", field: "mac"},
		"eight bytes":      {iface: "eth0", mac: "02:00:00:00:00:00:00:01", field: "mac"},
	} {
		t.Run(name, func(t *testing.T) {
			topology, _ := layoutTopology()
			topology.Devices[0].Interfaces[0] = exerciseModel.Interface{Name: tc.iface, MAC: tc.mac, IP: exerciseModel.IPConfig{Type: exerciseModel.IPConfigTypeDHCP}}
			version := exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{{Topology: topology}}}
			var fields []any
			for failure := range version.PublishFailures() {
				if errors.Is(failure, exerciseModel.ErrDeviceInterfaceInvalid.Err()) {
					fields = append(fields, publicContext(t, failure)["field"])
				}
			}
			require.Contains(t, fields, tc.field)
		})
	}
}
