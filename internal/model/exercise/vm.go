package exerciseModel

import "fmt"

// VMFirmware is the firmware a vm device boots with; empty is bios.
type VMFirmware string

const (
	VMFirmwareBIOS VMFirmware = "bios"
	VMFirmwareUEFI VMFirmware = "uefi"
)

// VMSettings is what a vm device needs besides its image (the guest system is Device.System). The disk itself ships
// inside the image.
type VMSettings struct {
	Firmware VMFirmware `json:"firmware,omitempty"`
	// DiskSizeGiB is how much the guest may write over the image disk; 0 is the laboratory's default.
	DiskSizeGiB int32 `json:"disk_size_gib,omitempty"`
	// ClipboardAgent asks the guest to install its clipboard agent at the first boot, so the screen's clipboard works
	// both ways. Off leaves the guest as its image is.
	ClipboardAgent bool `json:"clipboard_agent,omitempty"`
}

const (
	// MaxVMDiskSizeGiB and MaxVMInterfaces are the laboratory's limits for a vm device.
	MaxVMDiskSizeGiB = 1024
	MaxVMInterfaces  = 8
	// VMSerialConsole is the one console port of a vm device: the guest's first serial port.
	VMSerialConsole = "console0"
)

// Why a vm setting is refused: the reason of ErrDeviceRuntimeInvalid.
const (
	ReasonVMOnly            = "vm_only"
	ReasonVMInvalid         = "invalid"
	ReasonVMService         = "vm_service"
	ReasonVMWeb             = "vm_web"
	ReasonVMTerminal        = "vm_terminal"
	ReasonVMUnsupported     = "vm_unsupported"
	ReasonVMInterfaces      = "vm_interfaces"
	ReasonWindowsNoDelivery = "windows_no_delivery"
	// ReasonImageMissing: a node has no image to run.
	ReasonImageMissing = "image_missing"
	// ReasonNotADisk: the image of a vm device is an application image, not a disk.
	ReasonNotADisk = "not_a_disk"
)

// IsVM reports a node with the vm profile.
func (d Device) IsVM() bool { return d.EffectiveProfile() == NodeProfileVM }

// vmViolation names the first setting of the device that does not go with its profile: the field in document terms and
// the reason. Both are empty when the device is fine.
func (d Device) vmViolation() (field, reason string) {
	if !d.IsVM() {
		if d.VM != (VMSettings{}) {
			return "vm", ReasonVMOnly
		}
		for i, a := range d.Access {
			if a.Kind == AccessVNC {
				return fmt.Sprintf("access[%d].kind", i+1), ReasonVMOnly
			}
		}
		return "", ""
	}
	switch {
	case d.VM.Firmware != "" && d.VM.Firmware != VMFirmwareBIOS && d.VM.Firmware != VMFirmwareUEFI:
		return "vm.firmware", ReasonVMInvalid
	case d.VM.DiskSizeGiB < 0 || d.VM.DiskSizeGiB > MaxVMDiskSizeGiB:
		return "vm.disk_size_gib", ReasonVMInvalid
	case len(d.Command) > 0:
		return "command", ReasonVMService
	case len(d.Args) > 0:
		return "args", ReasonVMService
	case d.WaitReadyFile:
		return "wait_ready_file", ReasonVMUnsupported
	case d.SecurityPreset == SecurityPresetExtended:
		return "security_preset", ReasonVMUnsupported
	case len(d.Interfaces) > MaxVMInterfaces:
		return "interfaces", ReasonVMInterfaces
	case len(d.SerialPorts) > 0:
		return "serial_ports", ReasonVMUnsupported
	}
	for i, p := range d.ConsolePorts {
		if p.Name != VMSerialConsole || len(p.Command) > 0 || p.User != "" || p.Native != nil {
			return fmt.Sprintf("console_ports[%d]", i+1), ReasonVMUnsupported
		}
	}
	for i, a := range d.Access {
		switch a.Kind {
		case AccessHTTP:
			return fmt.Sprintf("access[%d].kind", i+1), ReasonVMWeb
		case AccessTerminal:
			return fmt.Sprintf("access[%d].kind", i+1), ReasonVMTerminal
		}
	}
	// A Windows guest has no cloud-init to carry variables, files or a script, so a generated or per-team value cannot
	// reach it.
	if d.System == SystemWindows && d.HasBootstrapList() || d.System == SystemWindows && len(d.Bootstrap.Env) > 0 {
		return "bootstrap", ReasonWindowsNoDelivery
	}
	return "", ""
}

// validateVM is the publish check of the vm settings and of the checks that observe a vm device.
func (v Variant) validateVM() error {
	return firstFailure(v.vmFailures)
}

func (v Variant) vmFailures(f *failures) {
	vm := map[string]string{}
	for _, d := range v.Topology.Devices {
		if field, reason := d.vmViolation(); reason != "" {
			failure := ErrDeviceRuntimeInvalid.WithPublicContext("device", d.Name).
				WithPublicContext("field", field).WithPublicContext("reason", reason)
			if reason == ReasonVMInterfaces {
				failure = failure.WithPublicContext("limit", MaxVMInterfaces)
			}
			f.add(failure.Err())
		}
		if d.IsVM() {
			vm[d.ID.String()] = d.Name
		}
	}
	for _, task := range v.StateTasks() {
		for _, c := range task.Check.State.Conditions {
			if name, ok := vm[c.DeviceID.String()]; ok {
				f.add(forTask(ErrDeviceRuntimeInvalid, task).WithPublicContext("device", name).
					WithPublicContext("field", "check.state").WithPublicContext("reason", ReasonVMUnsupported).Err())
			}
		}
	}
}
