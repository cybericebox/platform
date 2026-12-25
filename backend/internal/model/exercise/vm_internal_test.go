package exerciseModel

import (
	"encoding/json"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestVMViolations(t *testing.T) {
	vm := func(change func(*Device)) Device {
		d := Device{Name: "srv", Type: DeviceTypeNode, Profile: NodeProfileVM, Image: "disks/ubuntu", Access: []Access{{Kind: AccessVNC}}}
		if change != nil {
			change(&d)
		}
		return d
	}
	windows := func(b Bootstrap) Device { return vm(func(d *Device) { d.System, d.Bootstrap = SystemWindows, b }) }
	for name, c := range map[string]struct {
		device        Device
		field, reason string
	}{
		"a linux vm with a screen":          {device: vm(nil)},
		"a linux vm takes env and a script": {device: vm(func(d *Device) { d.Bootstrap = Bootstrap{Env: []EnvVar{{Name: "A"}}, Script: "true"} })},
		"the guest's serial console":        {device: vm(func(d *Device) { d.ConsolePorts = []ConsolePort{{Name: "console0"}} })},
		"a windows vm":                      {device: windows(Bootstrap{})},
		"windows takes no variables":        {windows(Bootstrap{Env: []EnvVar{{Name: "FLAG"}}}), "bootstrap", ReasonWindowsNoDelivery},
		"windows takes no script":           {windows(Bootstrap{Script: "x"}), "bootstrap", ReasonWindowsNoDelivery},
		"no web access":                     {vm(func(d *Device) { d.Access = []Access{{Kind: AccessHTTP, Port: 80}} }), "access[1].kind", ReasonVMWeb},
		"no terminal":                       {vm(func(d *Device) { d.Access = append(d.Access, Access{Kind: AccessTerminal}) }), "access[2].kind", ReasonVMTerminal},
		"no command":                        {vm(func(d *Device) { d.Command = []string{"sh"} }), "command", ReasonVMService},
		"no ready file":                     {vm(func(d *Device) { d.WaitReadyFile = true }), "wait_ready_file", ReasonVMUnsupported},
		"only console0":                     {vm(func(d *Device) { d.ConsolePorts = []ConsolePort{{Name: "aux0"}} }), "console_ports[1]", ReasonVMUnsupported},
		"eight interfaces":                  {vm(func(d *Device) { d.Interfaces = make([]Interface, 9) }), "interfaces", ReasonVMInterfaces},
		"an unknown firmware":               {vm(func(d *Device) { d.VM.Firmware = "coreboot" }), "vm.firmware", ReasonVMInvalid},
		"too big a disk":                    {vm(func(d *Device) { d.VM.DiskSizeGiB = 2048 }), "vm.disk_size_gib", ReasonVMInvalid},
		"settings on a container":           {Device{Type: DeviceTypeNode, VM: VMSettings{Firmware: VMFirmwareUEFI}}, "vm", ReasonVMOnly},
		"a screen on a container":           {Device{Type: DeviceTypeNode, Access: []Access{{Kind: AccessVNC}}}, "access[1].kind", ReasonVMOnly},
	} {
		field, reason := c.device.vmViolation()
		assert.Equal(t, c.field, field, name)
		assert.Equal(t, c.reason, reason, name)
	}
}

func TestAStoredScreenPortIsDropped(t *testing.T) {
	var d Device
	require.NoError(t, json.Unmarshal([]byte(`{"type":"node","profile":"vm","access":[{"kind":"vnc","port":5900}]}`), &d))
	assert.Equal(t, []Access{{Kind: AccessVNC}}, d.Access)
}

func TestAStateCheckDoesNotObserveAVM(t *testing.T) {
	id := uuid.Must(uuid.NewV7())
	v := Variant{
		Topology: Topology{Devices: []Device{{ID: id, Name: "srv", Type: DeviceTypeNode, Profile: NodeProfileVM}}},
		Tasks:    []Task{{Key: "a", Check: Check{State: &StateCheck{Conditions: []Condition{{DeviceID: id}}}}}},
	}
	require.ErrorIs(t, v.validateVM(), ErrDeviceRuntimeInvalid.Err())
}
