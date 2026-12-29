package stub

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	labpb "github.com/cybericebox/laboratory/pkg/agent/protobuf"
)

func refuse(what string) error {
	return status.Errorf(codes.FailedPrecondition, "the laboratory stub runs no machines: %s is not imitated", what)
}

// eachDevice applies change to every named device; items name the device as lab_group, lab, name.
func (s *Stub) eachDevice(items []*labpb.ItemRef, change func(l *lab, device string, now time.Time)) *labpb.BatchResult {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.BatchResult{}
	for _, ref := range items {
		l := s.labs[labKey{ref.GetLabGroup(), ref.GetLab()}]
		if l == nil || !slices.ContainsFunc(l.spec.Devices, func(d specDevice) bool { return d.Name == ref.GetName() }) {
			out.Results = append(out.Results, &labpb.ItemResult{Ref: ref, State: labpb.ItemState_ITEM_STATE_NOT_FOUND, Error: "no such device"})
			continue
		}
		change(l, ref.GetName(), now)
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_UPDATED))
	}
	return out
}

func restart(l *lab, device string, now time.Time) {
	l.restarted[device] = now
	l.restarts[device]++
}

func (s *Stub) ResetDevices(_ context.Context, in *labpb.DevicesRequest) (*labpb.BatchResult, error) {
	return s.eachDevice(in.GetItems(), restart), nil
}

func (s *Stub) RescueDevices(_ context.Context, in *labpb.RescueDevicesRequest) (*labpb.BatchResult, error) {
	return s.eachDevice(in.GetDevices().GetItems(), func(l *lab, device string, now time.Time) {
		l.rescue[device] = in.GetEnable()
		restart(l, device, now)
	}), nil
}

func (s *Stub) StopDevices(_ context.Context, in *labpb.DevicesRequest) (*labpb.BatchResult, error) {
	return s.eachDevice(in.GetItems(), func(l *lab, device string, _ time.Time) { l.stoppedDevs[device] = true }), nil
}

func (s *Stub) StartDevices(_ context.Context, in *labpb.DevicesRequest) (*labpb.BatchResult, error) {
	return s.eachDevice(in.GetItems(), func(l *lab, device string, now time.Time) {
		delete(l.stoppedDevs, device)
		restart(l, device, now)
	}), nil
}

func (s *Stub) RemoveDevices(_ context.Context, in *labpb.DevicesRequest) (*labpb.BatchResult, error) {
	return s.eachDevice(in.GetItems(), func(l *lab, device string, _ time.Time) {
		l.spec.Devices = slices.DeleteFunc(l.spec.Devices, func(d specDevice) bool { return d.Name == device })
		l.respec()
	}), nil
}

// respec writes the changed device list back into the definition the lab reports.
func (l *lab) respec() {
	raw := map[string]json.RawMessage{}
	if err := json.Unmarshal(l.specJSON, &raw); err != nil {
		return
	}
	devices, err := json.Marshal(l.spec.Devices)
	if err != nil {
		return
	}
	raw["devices"] = devices
	if next, marshalErr := json.Marshal(raw); marshalErr == nil {
		l.specJSON = next
	}
	l.generation++
}

func (s *Stub) putDevices(items []*labpb.LabDevicesItem) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.BatchResult{}
	for _, item := range items {
		ref := &labpb.ItemRef{LabGroup: item.GetLabGroup(), Name: item.GetLab()}
		l := s.labs[labKey{item.GetLabGroup(), item.GetLab()}]
		if l == nil {
			out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_NOT_FOUND))
			continue
		}
		var next labSpec
		if err := json.Unmarshal(item.GetSpecJson(), &next); err != nil {
			out.Results = append(out.Results, failed(ref, "", "the definition is not readable"))
			continue
		}
		for _, d := range next.Devices {
			if i := slices.IndexFunc(l.spec.Devices, func(old specDevice) bool { return old.Name == d.Name }); i >= 0 {
				l.spec.Devices[i] = d
			} else {
				l.spec.Devices = append(l.spec.Devices, d)
			}
			restart(l, d.Name, now)
		}
		l.respec()
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_UPDATED))
	}
	return out, nil
}

func (s *Stub) AddDevices(_ context.Context, in *labpb.AddDevicesRequest) (*labpb.BatchResult, error) {
	return s.putDevices(in.GetItems())
}

func (s *Stub) ReplaceDevices(_ context.Context, in *labpb.ReplaceDevicesRequest) (*labpb.BatchResult, error) {
	return s.putDevices(in.GetItems())
}

func (s *Stub) RunChecks(_ context.Context, in *labpb.RunChecksRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.BatchResult{}
	for _, item := range in.GetItems() {
		ref := &labpb.ItemRef{LabGroup: item.GetLabGroup(), Name: item.GetLab()}
		l := s.labs[labKey{item.GetLabGroup(), item.GetLab()}]
		if l == nil {
			out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_NOT_FOUND))
			continue
		}
		ids := item.GetCheckIds()
		if len(ids) == 0 {
			ids = l.checks
		}
		for _, id := range ids {
			l.checkRuns[id] = now
		}
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_UPDATED))
	}
	return out, nil
}

// PrewarmImages imitates the image cache: an image is warm a delay after it was first asked for.
func (s *Stub) PrewarmImages(_ context.Context, in *labpb.PrewarmImagesRequest) (*labpb.PrewarmImagesResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	out := &labpb.PrewarmImagesResult{}
	for _, image := range in.GetImages() {
		at, ok := s.prewarmed[image]
		if !ok {
			at = now
			s.prewarmed[image] = at
		}
		st := &labpb.PrewarmImageStatus{Image: image, State: labpb.PrewarmState_PREWARM_STATE_WARMING, UpdatedUnixMs: millis(at)}
		if now.Sub(at) >= s.delay() {
			st.State, st.Digest = labpb.PrewarmState_PREWARM_STATE_DONE, fmt.Sprintf("sha256:%064s", stable(image))
		}
		out.Images = append(out.Images, st)
	}
	return out, nil
}

// GetLabGroupActivity reports, per connected VPN client, the address it came from and the machines it touched.
func (s *Stub) GetLabGroupActivity(_ context.Context, in *labpb.GetLabGroupActivityRequest) (*labpb.GetLabGroupActivityResponse, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	var events []*labpb.ActivityEvent
	for _, c := range sortedClients(s.clients) {
		if c.group != in.GetLabGroupName() || !s.connected(c, now) {
			continue
		}
		at := millis(c.createdAt.Add(s.delay()))
		events = append(events, &labpb.ActivityEvent{AtMs: at, Fact: &labpb.ActivityEvent_ClientAddress{ClientAddress: &labpb.ClientAddress{Client: c.name, ClientAddress: "203.0.113.10", Surface: "vpn", FirstSeenMs: at, LastSeenMs: now.UnixMilli()}}})
		for _, l := range sortedLabs(s.labs) {
			if l.group == c.group && l.ready {
				events = append(events, &labpb.ActivityEvent{AtMs: at, LabName: l.name, Fact: &labpb.ActivityEvent_Touch{Touch: &labpb.DeviceTouch{Client: c.name, DstAddress: fmt.Sprintf("10.%d.%d.10", 129+l.index/250, l.index%250), Protocol: "tcp", BytesOut: 2048, BytesIn: 8192, FirstSeenMs: at, LastSeenMs: now.UnixMilli(), ConnectionsOut: 3}}})
			}
		}
	}
	// Every read is the current picture: a reader that has a cursor has seen it.
	response := &labpb.GetLabGroupActivityResponse{NextCursor: "seen"}
	if in.GetCursor() == "" {
		response.Events = events
	}
	return response, nil
}

func (s *Stub) ExecDevice(*labpb.ExecDeviceRequest, grpc.ServerStreamingServer[labpb.ExecDeviceChunk]) error {
	return refuse("running a command")
}

func (s *Stub) ExportDeviceSnapshot(*labpb.DeviceSnapshotRequest, grpc.ServerStreamingServer[labpb.SnapshotChunk]) error {
	return refuse("exporting a snapshot")
}

func (s *Stub) PromoteSnapshot(context.Context, *labpb.PromoteSnapshotRequest) (*labpb.PromoteSnapshotResponse, error) {
	return nil, refuse("promoting a snapshot")
}
