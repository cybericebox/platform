package stub

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"math/rand/v2"
	"slices"
	"strings"
	"time"

	labclient "github.com/cybericebox/laboratory/pkg/agent/client"
	labpb "github.com/cybericebox/laboratory/pkg/agent/protobuf"
)

func checkIDs(checks *labpb.LabChecks) []string {
	var out []string
	for _, c := range checks.GetItems() {
		out = append(out, c.GetId())
	}
	return out
}

func (s *Stub) CreateLabs(_ context.Context, in *labpb.CreateLabsRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	variants := map[string]*labpb.LabVariant{}
	for _, v := range in.GetVariants() {
		variants[v.GetVariantId()] = v
	}
	out := &labpb.BatchResult{}
	for _, item := range in.GetItems() {
		ref := &labpb.ItemRef{LabGroup: item.GetLabGroup(), Name: item.GetName()}
		g, v := s.groups[item.GetLabGroup()], variants[item.GetVariantId()]
		key := labKey{item.GetLabGroup(), item.GetName()}
		switch {
		case g == nil || !g.deletedAt.IsZero():
			out.Results = append(out.Results, failed(ref, "", "the lab group is not there"))
			continue
		case v == nil:
			out.Results = append(out.Results, failed(ref, "", "unknown variant"))
			continue
		case item.GetExpectedGroupUid() != "" && item.GetExpectedGroupUid() != g.uid:
			out.Results = append(out.Results, failed(ref, "", "birth group admission changed"))
			continue
		case s.labs[key] != nil:
			out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_EXISTS))
			continue
		}
		l := &lab{
			group: g.name, name: item.GetName(), uid: newID(), specJSON: v.GetSpecJson(), labels: merged(in.GetLabels(), item.GetLabels()),
			deployGroup: item.GetDeployGroup(), deployAfter: item.GetDeployAfter(), reservation: item.GetReservationId(),
			generation: 1, createdAt: now, startedAt: now, restarted: map[string]time.Time{}, restarts: map[string]int32{}, stoppedDevs: map[string]bool{},
			rescue: map[string]bool{}, checkRuns: map[string]time.Time{}, passedAt: map[string]time.Time{}, checkAt: map[string]checkSeen{},
			checks: append(checkIDs(v.GetChecks()), checkIDs(item.GetChecks())...),
		}
		s.sequenceOfIP++
		l.index = s.sequenceOfIP
		if err := json.Unmarshal(v.GetSpecJson(), &l.spec); err != nil {
			out.Results = append(out.Results, failed(ref, "", "the lab definition is not readable: %v", err))
			continue
		}
		if start := l.spec.Lifecycle; start != nil {
			l.life = &intent{desired: start.DesiredState, operation: start.OperationID, revision: start.Revision, at: now}
		}
		if item.GetExpectedGroupUid() != "" && l.life != nil {
			hash, err := labclient.CreationDefinitionHash(v.GetSpecJson(), item.GetDeployGroup(), item.GetDeployAfter())
			if err != nil {
				out.Results = append(out.Results, failed(ref, "", "%v", err))
				continue
			}
			l.receipt = &receipt{groupUID: g.uid, namespaceUID: "ns-" + g.uid, operation: l.life.operation, revision: l.life.revision, definitionHash: hash, creationID: newID()}
		}
		s.labs[key] = l
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_CREATED))
	}
	return out, nil
}

func (l *lab) machines() []specDevice {
	var out []specDevice
	for _, d := range l.spec.Devices {
		if d.runs() {
			out = append(out, d)
		}
	}
	return out
}

func (l *lab) requests() *labpb.ResourceAmounts {
	out := &labpb.ResourceAmounts{}
	for _, d := range l.machines() {
		cpu, memory, _, _ := d.amounts()
		out.CpuMillicores, out.MemoryBytes = out.CpuMillicores+cpu, out.MemoryBytes+memory
	}
	return out
}

func (s *Stub) accessEntries(l *lab) []*labpb.LabAccessEntry {
	var out []*labpb.LabAccessEntry
	add := func(device string, port int32, protocol string, kind byte) {
		url := fmt.Sprintf("%s://%s-%s%c.%s", s.opts.WebScheme, device, stable(l.uid, device), kind, s.opts.LabsDomain)
		out = append(out, &labpb.LabAccessEntry{Device: device, Port: port, Protocol: protocol, Url: url})
	}
	for _, d := range l.machines() {
		terminal := len(d.ConsolePorts) > 0
		for _, a := range d.Access {
			switch a.Kind {
			case "http":
				protocol := a.Protocol
				if protocol == "" {
					protocol = "http"
				}
				add(d.Name, a.Port, protocol, 'w')
			case "terminal":
				terminal = true
			case "vnc":
				add(d.Name, 0, "vnc", 'v')
			}
		}
		if terminal {
			add(d.Name, 0, "terminal", 't')
		}
	}
	return out
}

// deviceProto is one machine of a lab; failing says the scenario breaks it.
func (s *Stub) deviceProto(l *lab, d specDevice, failing bool, now time.Time) *labpb.LabDeviceStatus {
	cpu, memory, cpuLimit, memoryLimit := d.amounts()
	out := &labpb.LabDeviceStatus{
		Name: d.Name, CpuRequestMillicores: cpu, MemoryRequestBytes: memory, CpuLimitMillicores: cpuLimit, MemoryLimitBytes: memoryLimit,
		PodPhase: "Pending", RestartCount: l.restarts[d.Name],
	}
	pod := &labpb.PodScheduling{State: labpb.PodState_POD_STATE_QUEUED, QueuedUnixMs: millis(l.startedAt)}
	elapsed := now.Sub(l.startedAt)
	restarting := now.Sub(l.restarted[d.Name]) < s.delay()
	switch {
	case l.stopped() || l.stoppedDevs[d.Name]:
		out.Stopped, out.PodPhase, pod = true, "", nil
	case failing:
		if elapsed >= s.delay() {
			pod.State, pod.DispatchedUnixMs = labpb.PodState_POD_STATE_FAILED, millis(l.startedAt.Add(s.delay()/3))
			pod.Failure = &labpb.PodFailure{Reason: "ImagePullBackOff", Message: "laboratory stub: the image cannot be pulled", AtUnixMs: millis(l.startedAt.Add(s.delay()))}
			out.PodReason = "ImagePullBackOff"
		} else {
			pod.State = labpb.PodState_POD_STATE_STARTING
		}
	case restarting:
		pod.State, out.PodReason = labpb.PodState_POD_STATE_STARTING, "Restarting"
	case l.ready:
		pod.State, pod.DispatchedUnixMs, pod.StartedUnixMs = labpb.PodState_POD_STATE_STARTED, millis(l.startedAt.Add(s.delay()/3)), millis(l.startedAt.Add(s.delay()))
		out.Ready, out.PodPhase = true, "Running"
		out.UsageAvailable, out.CpuMillicores, out.MemoryBytes = true, cpu/10+rand.Int64N(cpu/10+1), memory/3+rand.Int64N(memory/10+1)
	case s.scenario != ScenarioNoResources && elapsed >= s.delay()/3:
		pod.State, pod.DispatchedUnixMs = labpb.PodState_POD_STATE_STARTING, millis(l.startedAt.Add(s.delay()/3))
	}
	out.Scheduling = pod
	if d.Persistence != nil && d.Persistence.Enabled {
		out.Snapshot = &labpb.DeviceSnapshotStatus{Rescue: l.rescue[d.Name]}
		if l.ready {
			out.Snapshot.LastSnapshotUnixMs, out.Snapshot.SizeBytes = millis(l.startedAt.Add(s.delay())), 12*mib
		}
	}
	return out
}

func (s *Stub) checkResults(l *lab, now time.Time) []*labpb.CheckResult {
	var out []*labpb.CheckResult
	for _, id := range l.checks {
		r := &labpb.CheckResult{Id: id}
		if l.ready {
			run, ran := l.checkRuns[id]
			passed := s.checksPass || (ran && now.Sub(run) >= s.delay()/2)
			seen, known := l.checkAt[id]
			if !known || seen.passed != passed {
				seen = checkSeen{passed: passed, changed: now}
				l.checkAt[id] = seen
			}
			r.State, r.ChangedUnixMs = labpb.CheckState_CHECK_STATE_NOT_PASSED, millis(seen.changed)
			if passed {
				if _, ok := l.passedAt[id]; !ok {
					l.passedAt[id] = seen.changed
				}
				r.State = labpb.CheckState_CHECK_STATE_PASSED
			}
			r.FirstPassedUnixMs = millis(l.passedAt[id])
			r.Detail = "laboratory stub"
		}
		out = append(out, r)
	}
	return out
}

func (s *Stub) labProto(l *lab, now time.Time) *labpb.Lab {
	g := s.groups[l.group]
	st := &labpb.LabStatus{Phase: "Pending"}
	devices := l.machines()
	for i, d := range devices {
		failing := s.scenario == ScenarioDeviceFail && i == 0
		st.Devices = append(st.Devices, s.deviceProto(l, d, failing, now))
	}
	elapsed := now.Sub(l.startedAt)
	switch {
	case l.ready && s.scenario != ScenarioDeviceFail:
		st.Phase, st.Ready = "Ready", true
	case s.scenario == ScenarioNoResources && !l.ready:
		st.Phase = "Queued"
		st.Scheduling = &labpb.Scheduling{Group: l.group, Position: 1, Length: 1, Reason: "InsufficientResources", Message: "laboratory stub: no node has room", Pods: int32(len(devices)), Pending: int32(len(devices))}
	case s.scenario == ScenarioDeviceFail && elapsed >= s.delay():
		st.Phase = "Failed"
	case elapsed >= s.delay()/3:
		st.Phase = "Provisioning"
	}
	if s.scenario == ScenarioDeviceFail {
		for _, device := range st.Devices[min(1, len(st.Devices)):] {
			if elapsed >= s.delay() && !device.Stopped {
				device.Ready, device.PodPhase = true, "Running"
				device.Scheduling.State = labpb.PodState_POD_STATE_STARTED
			}
		}
	}
	for i := range l.spec.Connections {
		st.Connections = append(st.Connections, &labpb.LabConnectionStatus{Name: fmt.Sprintf("conn-%d", i), Ready: st.Ready})
	}
	for _, gw := range l.spec.Gateways {
		st.Gateways = append(st.Gateways, &labpb.LabGatewayStatus{Name: gw.Name, Kind: gw.Kind, Cidr: fmt.Sprintf("10.%d.%d.0/24", 129+l.index/250, l.index%250), Ready: st.Ready, LabInitiatedBlocked: gw.Kind == "vpn"})
	}
	for _, c := range l.spec.ConsoleCables {
		cable := &labpb.ConsoleCableStatus{SerialDevice: c.Serial.Device, SerialPort: c.Serial.Port, ConsoleDevice: c.Console.Device, ConsolePort: c.Console.Port, LineUp: st.Ready}
		if !st.Ready {
			cable.Reason = "WaitingForDevice"
		}
		st.ConsoleCables = append(st.ConsoleCables, cable)
	}
	if st.Ready {
		st.Access = s.accessEntries(l)
		for _, a := range st.Access {
			st.AccessUrls = append(st.AccessUrls, a.Url)
		}
	}
	st.Checks = s.checkResults(l, now)
	for _, at := range l.checkRuns {
		st.ChecksRunAck = max(st.ChecksRunAck, millis(at))
	}
	st.Resources = s.labResources(l, now)
	if life := l.life; life != nil {
		st.Lifecycle = s.labLifecycle(l, g, st.Ready, now)
		st.Resources.OperationId, st.Resources.LifecycleRevision = life.operation, life.revision
	}
	if l.retired != nil {
		st.Retirement = s.retirementProto(l.retired, l.generation, now)
	}
	if !l.deletedAt.IsZero() {
		st.Phase, st.Ready, st.Access, st.AccessUrls = "Removing", false, nil, nil
	}
	out := &labpb.Lab{
		Namespace: "lab-" + l.group, Name: l.name, LabGroupName: l.group, SpecJson: l.specJSON, Status: st, Labels: l.labels,
		DeployGroup: l.deployGroup, DeployAfter: l.deployAfter, Uid: l.uid, Generation: l.generation, ReservationId: l.reservation,
	}
	if r := l.receipt; r != nil {
		out.CreationReceipt = &labpb.LabCreationReceipt{GroupUid: r.groupUID, NamespaceUid: r.namespaceUID, OperationId: r.operation, Revision: r.revision, DefinitionHash: r.definitionHash, CreationId: r.creationID, LabUid: l.uid, Committed: true}
	}
	return out
}

func (s *Stub) labResources(l *lab, now time.Time) *labpb.ResourceAllocation {
	requests := l.requests()
	out := &labpb.ResourceAllocation{
		ConfiguredRequests: requests, ConfiguredLimits: &labpb.ResourceAmounts{CpuMillicores: 2 * requests.CpuMillicores, MemoryBytes: 2 * requests.MemoryBytes},
		AllocatedRequests: requests, RuntimeState: "Allocated", StorageState: "None", ObservedUnixMs: observed(now),
		UsageAvailable: l.ready, Used: &labpb.ResourceAmounts{CpuMillicores: requests.CpuMillicores / 5, MemoryBytes: requests.MemoryBytes / 3},
	}
	if l.stopped() {
		if now.Sub(l.life.at) < s.teardown() {
			out.RuntimeState = "Releasing"
		} else {
			zero := &labpb.ResourceAmounts{}
			out.RuntimeState, out.AllocatedRequests, out.Used, out.ReleasedUnixMs = "Released", zero, zero, millis(l.life.at.Add(s.teardown()))
		}
	}
	return out
}

func (s *Stub) labLifecycle(l *lab, g *group, ready bool, now time.Time) *labpb.LabLifecycleStatus {
	life := l.life
	out := &labpb.LabLifecycleStatus{DesiredState: life.desired, OperationId: life.operation, LifecycleRevision: life.revision, LabUid: l.uid, ObservedGeneration: l.generation, RequestedUnixMs: millis(life.at)}
	switch {
	case life.desired == "Running" && ready:
		out.ObservedState = "Running"
	case life.desired == "Running":
		out.ObservedState = "Starting"
	case now.Sub(life.at) < s.teardown():
		out.ObservedState = "Stopping"
		if life.snapshot {
			out.ObservedState = "Snapshotting"
		}
	default:
		out.ObservedState, out.StoppedUnixMs, out.SnapshotComplete = "Stopped", millis(life.at.Add(s.teardown())), life.snapshot
		out.AccessFenced, out.AccessFencedUnixMs = true, millis(life.at)
		if g != nil {
			out.AccessFenceVpnBootId = s.vpnBootID(g)
		}
	}
	return out
}

func sortedLabs(labs map[labKey]*lab) []*lab {
	return slices.SortedFunc(maps.Values(labs), func(a, b *lab) int {
		return strings.Compare(a.group+"/"+a.name, b.group+"/"+b.name)
	})
}

// wanted says whether a list or delete request names the object.
func wanted(items []*labpb.ItemRef, group, name string) bool {
	return len(items) == 0 || slices.ContainsFunc(items, func(r *labpb.ItemRef) bool {
		return (r.GetLabGroup() == "" || r.GetLabGroup() == group) && (r.GetName() == "" || r.GetName() == name)
	})
}

func (s *Stub) ListLabs(_ context.Context, in *labpb.ListRequest) (*labpb.LabList, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.LabList{}
	for _, l := range sortedLabs(s.labs) {
		if (in.GetLabGroup() != "" && in.GetLabGroup() != l.group) || !matches(in.GetSelector(), l.labels) || !wanted(in.GetItems(), l.group, l.name) {
			continue
		}
		out.Items = append(out.Items, s.labProto(l, now))
	}
	return out, nil
}

func (s *Stub) UpdateLabs(_ context.Context, in *labpb.UpdateLabsRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.advance(time.Now())
	out := &labpb.BatchResult{}
	for _, item := range in.GetItems() {
		ref := &labpb.ItemRef{LabGroup: item.GetLabGroup(), Name: item.GetName()}
		l := s.labs[labKey{item.GetLabGroup(), item.GetName()}]
		if l == nil {
			out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_NOT_FOUND))
			continue
		}
		changes := item.GetChanges()
		l.labels = merged(l.labels, changes.GetLabels().GetSet())
		for _, key := range changes.GetLabels().GetRemove() {
			delete(l.labels, key)
		}
		if changes.ReservationId != nil {
			l.reservation = changes.GetReservationId()
		}
		if changes.GetChecks() != nil {
			l.checks = checkIDs(changes.GetChecks())
		}
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_UPDATED))
	}
	return out, nil
}

func (s *Stub) DeleteLabs(_ context.Context, in *labpb.DeleteRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.BatchResult{}
	for _, item := range in.GetItems() {
		ref := &labpb.ItemRef{LabGroup: item.GetLabGroup(), Name: item.GetName()}
		l := s.labs[labKey{item.GetLabGroup(), item.GetName()}]
		if l == nil {
			out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_NOT_FOUND))
			continue
		}
		if l.deletedAt.IsZero() {
			l.deletedAt = now
		}
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_DELETED))
	}
	return out, nil
}

// labCommand applies a stop or start of one lab.
func (s *Stub) labCommand(target *labpb.LabLifecycleTarget, desired string, snapshot bool, now time.Time) *labpb.ItemResult {
	ref := &labpb.ItemRef{LabGroup: target.GetRef().GetLabGroup(), Name: target.GetRef().GetName()}
	l := s.labs[labKey{ref.LabGroup, ref.Name}]
	if l == nil || l.uid != target.GetExpectedLabUid() {
		return failed(ref, "", "the lab is not the expected one")
	}
	if l.life == nil || l.life.operation != target.GetOperationId() {
		l.life = &intent{desired: desired, operation: target.GetOperationId(), revision: target.GetLifecycleRevision(), at: now, snapshot: snapshot}
		l.generation++
		l.ready, l.startedAt = false, now
	}
	return result(ref, labpb.ItemState_ITEM_STATE_UPDATED)
}

func (s *Stub) StopLabs(_ context.Context, in *labpb.StopLabsRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.BatchResult{}
	for _, item := range in.GetItems() {
		out.Results = append(out.Results, s.labCommand(item.GetTarget(), "Stopped", item.GetSnapshotMode() == labpb.StopSnapshotMode_STOP_SNAPSHOT_MODE_REQUIRED, now))
	}
	return out, nil
}

func (s *Stub) StartLabs(_ context.Context, in *labpb.StartLabsRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.BatchResult{}
	for _, target := range in.GetItems() {
		out.Results = append(out.Results, s.labCommand(target, "Running", false, now))
	}
	return out, nil
}

func (s *Stub) RetireLabs(_ context.Context, in *labpb.RetireLabsRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.BatchResult{}
	for _, item := range in.GetItems() {
		target := item.GetStopTarget()
		ref := &labpb.ItemRef{LabGroup: target.GetRef().GetLabGroup(), Name: target.GetRef().GetName()}
		l := s.labs[labKey{ref.LabGroup, ref.Name}]
		if l == nil || l.uid != target.GetExpectedLabUid() {
			out.Results = append(out.Results, failed(ref, "", "the lab is not the expected one"))
			continue
		}
		if l.retired == nil || l.retired.operation != item.GetRetirementOperationId() {
			l.retired = &retirement{expectedUID: l.uid, stopOperation: target.GetOperationId(), stopRevision: target.GetLifecycleRevision(), operation: item.GetRetirementOperationId(), revision: item.GetRetirementRevision(), at: now}
		}
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_UPDATED))
	}
	return out, nil
}
