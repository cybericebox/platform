package labagent

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

func TestBuildLabSpecOfAVM(t *testing.T) {
	id := uuid.Must(uuid.NewV7())
	spec, env, err := BuildLabSpec(exerciseModel.Topology{Devices: []exerciseModel.Device{{
		ID: id, Name: "win", Type: exerciseModel.DeviceTypeNode, Profile: exerciseModel.NodeProfileVM, Image: "disks/win",
		System: exerciseModel.SystemWindows, VM: exerciseModel.VMSettings{Firmware: exerciseModel.VMFirmwareUEFI, DiskSizeGiB: 60, ClipboardAgent: true},
		Access: []exerciseModel.Access{{Kind: exerciseModel.AccessVNC}}, ConsolePorts: []exerciseModel.ConsolePort{},
	}, {
		ID: uuid.Must(uuid.NewV7()), Name: "lin", Type: exerciseModel.DeviceTypeNode, Profile: exerciseModel.NodeProfileVM, Image: "disks/ubuntu",
		ConsolePorts: []exerciseModel.ConsolePort{{Name: "console0"}},
	}}})
	require.NoError(t, err)
	require.Empty(t, env)
	require.JSONEq(t, `{"devices":[
		{"name":"win","type":"container","profile":"vm","image":"disks/win","access":[{"kind":"vnc"}],
		 "vm":{"os":"windows","firmware":"uefi","diskSizeGi":60,"clipboardAgent":"install"}},
		{"name":"lin","type":"container","profile":"vm","image":"disks/ubuntu","vm":{"os":"linux"},
		 "consolePorts":[{"name":"console0","native":{"kind":"vm-serial"}}]}
	]}`, string(spec))
}
