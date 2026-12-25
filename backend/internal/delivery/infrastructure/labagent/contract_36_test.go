package labagent

import (
	"testing"

	labpb "github.com/cybericebox/laboratory/pkg/agent/protobuf"
)

// What contracts 3.4 to 3.6 add and the backend already has a model for.
func TestContract36FeatureAndStatusFields(t *testing.T) {
	f := FeaturesOf(&labpb.FeaturesResponse{
		ContractVersion:  "3.6",
		StatePersistence: &labpb.StatePersistenceFeature{Available: true, WriteQuotaBytes: 1, MaxFileSizeBytes: 2, VmWriteQuotaBytes: 8 << 30, VmMaxFileSizeBytes: 4 << 30},
		Access:           &labpb.AccessFeature{Http: true, Terminal: true, Vnc: true},
	})
	if p := f.Persistence; p.VMWriteQuotaBytes != 8<<30 || p.VMMaxFileSizeBytes != 4<<30 || p.WriteQuotaBytes != 1 || p.MaxFileSizeBytes != 2 {
		t.Errorf("the persistence limits of the vm profile: %+v", p)
	}
	if f.Access == nil || !f.Access.VNC || !f.Access.Terminal {
		t.Errorf("the vnc access: %+v", f.Access)
	}
	if old := FeaturesOf(&labpb.FeaturesResponse{ContractVersion: "3.3", StatePersistence: &labpb.StatePersistenceFeature{Available: true}}); old.Persistence.VMWriteQuotaBytes != 0 || old.Persistence.VMMaxFileSizeBytes != 0 {
		t.Errorf("an older agent reports no vm limits: %+v", old.Persistence)
	}

	st := mapLabStatus(&labpb.Lab{Status: &labpb.LabStatus{Devices: []*labpb.LabDeviceStatus{
		{Name: "vm1", Guest: &labpb.GuestAgentsStatus{ClipboardAgent: true, GuestAgent: true, ObservedUnixMs: 1700000000000}},
		{Name: "off", Stopped: true},
		{Name: "plain"},
	}}})
	if len(st.Devices) != 3 {
		t.Fatalf("devices: %+v", st.Devices)
	}
	if g := st.Devices[0].Guest; g == nil || !g.ClipboardAgent || !g.GuestAgent || g.ObservedAt.UnixMilli() != 1700000000000 || st.Devices[0].Stopped {
		t.Errorf("the guest agents of a vm: %+v", st.Devices[0])
	}
	if !st.Devices[1].Stopped || st.Devices[1].Guest != nil || st.Devices[2].Stopped || st.Devices[2].Guest != nil {
		t.Errorf("stopped and guest: %+v %+v", st.Devices[1], st.Devices[2])
	}

	page := ActivityPageOf(&labpb.GetLabGroupActivityResponse{Events: []*labpb.ActivityEvent{{Fact: &labpb.ActivityEvent_Touch{Touch: &labpb.DeviceTouch{Client: "c", BytesOut: 1, ConnectionsOut: 3, ConnectionsIn: 2}}}}})
	if len(page.Events) != 1 || page.Events[0].Touch == nil || page.Events[0].Touch.ConnectionsOut != 3 || page.Events[0].Touch.ConnectionsIn != 2 {
		t.Errorf("the connections of a touch: %+v", page.Events)
	}
}
