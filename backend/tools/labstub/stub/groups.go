package stub

import (
	"context"
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"

	labpb "github.com/cybericebox/laboratory/pkg/agent/protobuf"
)

// namespaceDelay is short: the platform waits for the namespace inside one call.
const namespaceDelay = 300 * time.Millisecond

func result(ref *labpb.ItemRef, state labpb.ItemState) *labpb.ItemResult {
	return &labpb.ItemResult{Ref: ref, State: state}
}

func failed(ref *labpb.ItemRef, reason, format string, args ...any) *labpb.ItemResult {
	return &labpb.ItemResult{Ref: ref, State: labpb.ItemState_ITEM_STATE_FAILED, Reason: reason, Error: fmt.Sprintf(format, args...)}
}

// matches reads an equality selector ("a=b,c=d"); an empty one matches everything.
func matches(selector string, labels map[string]string) bool {
	for _, part := range strings.Split(selector, ",") {
		if part = strings.TrimSpace(part); part == "" {
			continue
		}
		key, value, ok := strings.Cut(part, "=")
		if !ok || labels[strings.TrimSpace(key)] != strings.TrimSpace(strings.TrimPrefix(value, "=")) {
			return false
		}
	}
	return true
}

func merged(common, own map[string]string) map[string]string {
	out := map[string]string{}
	maps.Copy(out, common)
	maps.Copy(out, own)
	return out
}

func sizeOf(p *labpb.PodSize) amount {
	if p == nil {
		return amount{cpu: 100, memory: 128 * mib}
	}
	return amount{cpu: p.GetCpuMillicores(), memory: p.GetMemoryBytes()}
}

func (s *Stub) CreateLabGroups(_ context.Context, in *labpb.CreateLabGroupsRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.BatchResult{}
	for _, item := range in.GetItems() {
		ref := &labpb.ItemRef{Name: item.GetName()}
		if g := s.groups[item.GetName()]; g != nil {
			if !g.deletedAt.IsZero() {
				r := failed(ref, "", "the group is still being deleted")
				r.Retryable = true
				out.Results = append(out.Results, r)
				continue
			}
			out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_EXISTS))
			continue
		}
		vpn := !item.GetVpnDisabled()
		if item.VpnEnabled != nil {
			vpn = item.GetVpnEnabled()
		}
		internet := item.VpnEnabled == nil && item.InternetEnabled == nil || item.GetInternetEnabled()
		s.sequenceOfIP++
		s.groups[item.GetName()] = &group{
			name: item.GetName(), uid: newID(), index: s.sequenceOfIP, labels: merged(in.GetLabels(), item.GetLabels()),
			deployGroup: item.GetDeployGroup(), deployAfter: item.GetDeployAfter(), reservation: item.GetReservationId(),
			vpn: vpn, internet: internet, suspended: item.GetSuspended(), probe: item.GetProbeWhileSuspended(),
			vpnSize: sizeOf(item.GetVpnSize()), gatewaySize: sizeOf(item.GetGatewaySize()), createdAt: now, generation: 1,
		}
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_CREATED))
	}
	return out, nil
}

func (s *Stub) vpnBootID(g *group) string { return "stub-boot-" + stable(s.epoch, g.uid) }

func clientSubnet(g *group) string { return fmt.Sprintf("10.128.%d.0/24", g.index%250+1) }

func (s *Stub) groupProto(g *group, now time.Time) *labpb.LabGroup {
	namespace := ""
	if now.Sub(g.createdAt) >= namespaceDelay {
		namespace = "lab-" + g.name
	}
	vpnSize, gatewaySize := &labpb.PodSize{CpuMillicores: g.vpnSize.cpu, MemoryBytes: g.vpnSize.memory}, &labpb.PodSize{CpuMillicores: g.gatewaySize.cpu, MemoryBytes: g.gatewaySize.memory}
	out := &labpb.LabGroup{
		Name: g.name, Uid: g.uid, Generation: g.generation, Labels: g.labels, DeployGroup: g.deployGroup, DeployAfter: g.deployAfter,
		CreatedUnixMs: millis(g.createdAt), ReservationId: g.reservation, VpnEnabled: g.vpn, InternetEnabled: g.internet, VpnSize: vpnSize, GatewaySize: gatewaySize,
	}
	st := &labpb.LabGroupStatus{Phase: "Provisioning", Namespace: namespace, Suspended: g.suspended}
	if namespace != "" {
		st.Phase = "Ready"
		st.VpnClientSubnet = clientSubnet(g)
		if g.vpn && !g.suspended {
			st.VpnRegistered = true
			st.CurrentVpnBootId, st.CurrentVpnBootAvailable, st.CurrentVpnBootObservedUnixMs = s.vpnBootID(g), true, observed(now)
		}
		if g.suspended {
			st.Phase = "Suspended"
		}
	}
	allocated := &labpb.ResourceAmounts{CpuMillicores: g.vpnSize.cpu + g.gatewaySize.cpu, MemoryBytes: g.vpnSize.memory + g.gatewaySize.memory}
	resources := &labpb.ResourceAllocation{
		ConfiguredRequests: allocated, ConfiguredLimits: allocated, AllocatedRequests: allocated, RuntimeState: "Allocated", StorageState: "None",
		ObservedUnixMs: observed(now), UsageAvailable: true, Used: &labpb.ResourceAmounts{CpuMillicores: allocated.CpuMillicores / 5, MemoryBytes: allocated.MemoryBytes / 3},
	}
	if life := g.life; life != nil {
		out.Lifecycle = &labpb.GroupLifecycleSpec{DesiredState: life.desired, OperationId: life.operation, Revision: life.revision, RequireAllLabsStopped: life.desired == "Stopped"}
		settled := now.Sub(life.at) >= s.teardown()
		ls := &labpb.LabLifecycleStatus{DesiredState: life.desired, OperationId: life.operation, LifecycleRevision: life.revision, LabUid: g.uid, ObservedGeneration: g.generation, RequestedUnixMs: millis(life.at)}
		switch {
		case life.desired == "Running":
			ls.ObservedState = "Starting"
			if settled {
				ls.ObservedState = "Running"
			}
		case !settled:
			ls.ObservedState = "Stopping"
			resources.RuntimeState = "Releasing"
		default:
			stoppedAt := life.at.Add(s.teardown())
			ls.ObservedState, ls.Reason, ls.StoppedUnixMs = "Stopped", "ServicesReleased", millis(stoppedAt)
			ls.AccessFenced, ls.AccessFencedUnixMs = true, millis(life.at)
			st.Phase, st.Suspended, st.VpnRegistered, st.CurrentVpnBootAvailable, st.CurrentVpnBootId = "Suspended", true, false, false, ""
			zero := &labpb.ResourceAmounts{}
			resources.RuntimeState, resources.AllocatedRequests, resources.Used, resources.ReleasedUnixMs = "Released", zero, zero, millis(stoppedAt)
		}
		st.Lifecycle = ls
		resources.OperationId, resources.LifecycleRevision = life.operation, life.revision
	}
	if g.retired != nil {
		st.Retirement = s.retirementProto(g.retired, g.generation, now)
	}
	if !g.deletedAt.IsZero() {
		st.Phase = "Terminating"
	}
	st.Resources = resources
	out.Status = st
	return out
}

func (s *Stub) retirementProto(r *retirement, generation int64, now time.Time) *labpb.RetirementStatus {
	out := &labpb.RetirementStatus{
		ExpectedUid: r.expectedUID, StopOperationId: r.stopOperation, StopRevision: r.stopRevision, OperationId: r.operation, Revision: r.revision,
		ObservedGeneration: generation, State: "CleanupPending", ObservedUnixMs: observed(now), RequestedUnixMs: millis(r.at), StorageState: "CleanupPending",
	}
	if now.Sub(r.at) >= s.teardown() {
		out.State, out.StorageState, out.RuntimeAbsent, out.CleanupComplete, out.PhysicalStorageBytesAvailable = "Deleted", "Deleted", true, true, true
	}
	return out
}

func sortedGroups(groups map[string]*group) []*group {
	return slices.SortedFunc(maps.Values(groups), func(a, b *group) int { return strings.Compare(a.name, b.name) })
}

func (s *Stub) ListLabGroups(_ context.Context, in *labpb.ListRequest) (*labpb.LabGroupList, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.LabGroupList{}
	for _, g := range sortedGroups(s.groups) {
		if !matches(in.GetSelector(), g.labels) || (len(in.GetItems()) > 0 && !slices.ContainsFunc(in.GetItems(), func(r *labpb.ItemRef) bool { return r.GetName() == g.name })) {
			continue
		}
		out.Items = append(out.Items, s.groupProto(g, now))
	}
	return out, nil
}

func (s *Stub) UpdateLabGroups(_ context.Context, in *labpb.UpdateLabGroupsRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.advance(time.Now())
	out := &labpb.BatchResult{}
	update := func(name string, changes *labpb.LabGroupChanges) {
		ref := &labpb.ItemRef{Name: name}
		g := s.groups[name]
		if g == nil {
			out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_NOT_FOUND))
			return
		}
		if changes.Suspended != nil {
			g.suspended = changes.GetSuspended()
		}
		if changes.VpnDisabled != nil {
			g.vpn = !changes.GetVpnDisabled()
		}
		if changes.VpnEnabled != nil {
			g.vpn = changes.GetVpnEnabled()
		}
		if changes.InternetEnabled != nil {
			g.internet = changes.GetInternetEnabled()
		}
		if changes.ProbeWhileSuspended != nil {
			g.probe = changes.GetProbeWhileSuspended()
		}
		if changes.ReservationId != nil {
			g.reservation = changes.GetReservationId()
		}
		g.labels = merged(g.labels, changes.GetLabels().GetSet())
		for _, key := range changes.GetLabels().GetRemove() {
			delete(g.labels, key)
		}
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_UPDATED))
	}
	for _, item := range in.GetItems() {
		update(item.GetName(), item.GetChanges())
	}
	if by := in.GetBySelector(); by != nil {
		for _, g := range sortedGroups(s.groups) {
			if matches(by.GetSelector(), g.labels) {
				update(g.name, in.GetChanges())
			}
		}
	}
	return out, nil
}

func (s *Stub) DeleteLabGroups(_ context.Context, in *labpb.DeleteRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.BatchResult{}
	drop := func(name string) {
		ref := &labpb.ItemRef{Name: name}
		g := s.groups[name]
		if g == nil {
			out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_NOT_FOUND))
			return
		}
		if g.deletedAt.IsZero() {
			g.deletedAt = now
		}
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_DELETED))
	}
	for _, item := range in.GetItems() {
		drop(item.GetName())
	}
	if by := in.GetBySelector(); by != nil {
		for _, g := range sortedGroups(s.groups) {
			if matches(by.GetSelector(), g.labels) {
				drop(g.name)
			}
		}
	}
	return out, nil
}

// groupCommand applies a stop or start of a group.
func (s *Stub) groupCommand(target *labpb.GroupTarget, desired string, now time.Time) *labpb.ItemResult {
	ref := &labpb.ItemRef{Name: target.GetGroup()}
	g := s.groups[target.GetGroup()]
	if g == nil || g.uid != target.GetExpectedUid() {
		return failed(ref, "", "the group is not the expected one")
	}
	if g.life == nil || g.life.operation != target.GetOperationId() {
		g.life = &intent{desired: desired, operation: target.GetOperationId(), revision: target.GetRevision(), at: now}
		g.generation++
		g.suspended = desired == "Stopped"
	}
	return result(ref, labpb.ItemState_ITEM_STATE_UPDATED)
}

func (s *Stub) StopLabGroups(_ context.Context, in *labpb.StopLabGroupsRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.BatchResult{}
	for _, item := range in.GetItems() {
		out.Results = append(out.Results, s.groupCommand(item.GetTarget(), "Stopped", now))
	}
	return out, nil
}

func (s *Stub) StartLabGroups(_ context.Context, in *labpb.StartLabGroupsRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.BatchResult{}
	for _, target := range in.GetItems() {
		out.Results = append(out.Results, s.groupCommand(target, "Running", now))
	}
	return out, nil
}

func (s *Stub) RetireLabGroups(_ context.Context, in *labpb.RetireLabGroupsRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.BatchResult{}
	for _, item := range in.GetItems() {
		target := item.GetStopTarget()
		ref := &labpb.ItemRef{Name: target.GetGroup()}
		g := s.groups[target.GetGroup()]
		if g == nil || g.uid != target.GetExpectedUid() {
			out.Results = append(out.Results, failed(ref, "", "the group is not the expected one"))
			continue
		}
		if g.retired == nil || g.retired.operation != item.GetRetirementOperationId() {
			g.retired = &retirement{expectedUID: g.uid, stopOperation: target.GetOperationId(), stopRevision: target.GetRevision(), operation: item.GetRetirementOperationId(), revision: item.GetRetirementRevision(), at: now}
		}
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_UPDATED))
	}
	return out, nil
}
