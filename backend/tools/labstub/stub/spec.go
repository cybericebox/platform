package stub

import (
	"encoding/json"

	"k8s.io/apimachinery/pkg/api/resource"
)

// labSpec is the part of the lab definition the stub imitates.
type labSpec struct {
	Lifecycle     *specLifecycle    `json:"lifecycle"`
	Gateways      []specGateway     `json:"gateways"`
	Devices       []specDevice      `json:"devices"`
	Connections   []json.RawMessage `json:"connections"`
	ConsoleCables []specCable       `json:"consoleCables"`
}

type specLifecycle struct {
	DesiredState string `json:"desiredState"`
	OperationID  string `json:"operationId"`
	Revision     int64  `json:"revision"`
}

type specGateway struct {
	Name string `json:"name"`
	Kind string `json:"kind"`
}

type specDevice struct {
	Name         string            `json:"name"`
	Type         string            `json:"type"`
	Image        string            `json:"image"`
	Access       []specAccess      `json:"access"`
	ConsolePorts []json.RawMessage `json:"consolePorts"`
	Resources    *specResources    `json:"resources"`
	Persistence  *struct {
		Enabled bool `json:"enabled"`
	} `json:"persistence"`
}

type specAccess struct {
	Kind     string `json:"kind"`
	Port     int32  `json:"port"`
	Protocol string `json:"protocol"`
}

type specResources struct {
	CPURequest    string `json:"cpuRequest"`
	MemoryRequest string `json:"memoryRequest"`
	CPULimit      string `json:"cpuLimit"`
	MemoryLimit   string `json:"memoryLimit"`
}

type specCable struct {
	Serial  specPort `json:"serial"`
	Console specPort `json:"console"`
}

type specPort struct {
	Device string `json:"device"`
	Port   string `json:"port"`
}

// runs says whether the device is a machine (switches and hubs have no pod).
func (d specDevice) runs() bool { return d.Type == "container" || d.Image != "" }

func quantity(text string, fallback int64, milli bool) int64 {
	q, err := resource.ParseQuantity(text)
	if err != nil {
		return fallback
	}
	if milli {
		return q.MilliValue()
	}
	return q.Value()
}

func (d specDevice) amounts() (cpu, memory, cpuLimit, memoryLimit int64) {
	r := specResources{}
	if d.Resources != nil {
		r = *d.Resources
	}
	cpu, memory = quantity(r.CPURequest, 100, true), quantity(r.MemoryRequest, 128*mib, false)
	return cpu, memory, quantity(r.CPULimit, 2*cpu, true), quantity(r.MemoryLimit, 2*memory, false)
}
