package stub

import (
	"crypto/sha256"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"

	labpb "github.com/cybericebox/laboratory/pkg/agent/protobuf"
)

const (
	agentID = "labstub"
	// snapshotEvery is how often the whole state is sent again, so observation times stay fresh.
	snapshotEvery = 10 * time.Second
)

// record is one object of the stream with what tells whether it changed (usage and observation times do not count).
type record struct {
	key     *labpb.MonitoringDeletedKey
	version [32]byte
	add     func(*labpb.MonitoringUpdate)
}

func versionOf(message proto.Message) [32]byte {
	raw, err := proto.MarshalOptions{Deterministic: true}.Marshal(message)
	if err != nil {
		return [32]byte{}
	}
	return sha256.Sum256(raw)
}

func quiet(a *labpb.ResourceAllocation) {
	if a != nil {
		a.ObservedUnixMs, a.Used = 0, nil
	}
}

// records is the state as the stream sees it; the caller holds the lock.
func (s *Stub) records(selector string, now time.Time) []record {
	var out []record
	key := func(kind, group, name string) *labpb.MonitoringDeletedKey {
		return &labpb.MonitoringDeletedKey{Kind: kind, LabGroupName: group, Name: name}
	}
	for _, g := range sortedGroups(s.groups) {
		if !matches(selector, g.labels) {
			continue
		}
		view := s.groupProto(g, now)
		still := proto.Clone(view).(*labpb.LabGroup)
		still.Status.CurrentVpnBootObservedUnixMs = 0
		quiet(still.Status.Resources)
		if r := still.Status.Retirement; r != nil {
			r.ObservedUnixMs = 0
		}
		out = append(out, record{key: key("lab_group", g.name, g.name), version: versionOf(still), add: func(u *labpb.MonitoringUpdate) { u.Groups = append(u.Groups, view) }})
		if p := s.policies[g.name]; p != nil {
			wire := s.policyProto(p, g, now)
			out = append(out, record{key: key("policy", g.name, g.name), version: versionOf(wire), add: func(u *labpb.MonitoringUpdate) { u.Policies = append(u.Policies, wire) }})
		}
	}
	for _, l := range sortedLabs(s.labs) {
		if !matches(selector, l.labels) {
			continue
		}
		view := s.labProto(l, now)
		still := proto.Clone(view).(*labpb.Lab)
		quiet(still.Status.Resources)
		for _, d := range still.Status.Devices {
			d.CpuMillicores, d.MemoryBytes = 0, 0
		}
		if r := still.Status.Retirement; r != nil {
			r.ObservedUnixMs = 0
		}
		out = append(out, record{key: key("lab", l.group, l.name), version: versionOf(still), add: func(u *labpb.MonitoringUpdate) { u.Labs = append(u.Labs, view) }})
	}
	for _, c := range sortedClients(s.clients) {
		if !matches(selector, c.labels) {
			continue
		}
		view := s.clientProto(c, now)
		still := proto.Clone(view).(*labpb.LabGroupClient)
		if st := still.Status.Statistics; st != nil {
			st.RxBytes, st.TxBytes, st.LastHandshakeUnix = 0, 0, 0
		}
		out = append(out, record{key: key("client", c.group, c.name), version: versionOf(still), add: func(u *labpb.MonitoringUpdate) { u.Clients = append(u.Clients, view) }})
	}
	for _, r := range sortedReservations(s.reservations) {
		if !matches(selector, r.labels) {
			continue
		}
		view := s.reservationProto(r, now)
		still := proto.Clone(view).(*labpb.Reservation)
		still.Status.UsedAtUnixMs = 0
		out = append(out, record{key: key("Reservation", "", r.id), version: versionOf(still), add: func(u *labpb.MonitoringUpdate) { u.Reservations = append(u.Reservations, view) }})
	}
	return out
}

type subscription struct {
	selector string
	sent     map[string]record
	capacity [32]byte
	full     time.Time
}

// next is the message the subscriber is due: a snapshot, a delta, or nil when nothing changed.
func (s *Stub) next(sub *subscription, now time.Time) *labpb.MonitoringUpdate {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.advance(now)
	snapshot := sub.sent == nil || now.Sub(sub.full) >= snapshotEvery
	update := &labpb.MonitoringUpdate{AgentId: agentID, AgentEpoch: s.epoch, ObservedAtUnixMs: observed(now), SchemaVersion: 1, Snapshot: snapshot}
	current := map[string]record{}
	changed := false
	for _, r := range s.records(sub.selector, now) {
		id := r.key.Kind + "/" + r.key.LabGroupName + "/" + r.key.Name
		current[id] = r
		if old, ok := sub.sent[id]; snapshot || !ok || old.version != r.version {
			r.add(update)
			changed = true
		}
	}
	if !snapshot {
		for id, old := range sub.sent {
			if _, ok := current[id]; !ok {
				update.DeletedKeys = append(update.DeletedKeys, old.key)
				changed = true
			}
		}
	}
	capacity := s.capacityProto()
	stillCapacity := proto.Clone(capacity).(*labpb.CapacityResponse)
	stillCapacity.CpuUsedMillicores, stillCapacity.MemoryUsedBytes = 0, 0
	if version := versionOf(stillCapacity); snapshot || version != sub.capacity {
		update.Capacity, sub.capacity, changed = capacity, version, true
	}
	sub.sent = current
	if snapshot {
		sub.full = now
		update.Features = s.featuresProto()
		update.Traffic = s.traffic(now)
	}
	if !snapshot && !changed {
		return nil
	}
	s.sequence++
	update.Sequence = s.sequence
	return update
}

// Monitoring sends the state and then what changes. A resumed subscription gets a snapshot as well, which the contract
// allows.
func (s *Stub) Monitoring(in *labpb.MonitoringRequest, stream grpc.ServerStreamingServer[labpb.MonitoringUpdate]) error {
	sub := &subscription{selector: in.GetSelector()}
	ticker := time.NewTicker(s.opts.Tick)
	defer ticker.Stop()
	for {
		if s.lost() {
			return status.Error(codes.Unavailable, "the laboratory stub plays a lost laboratory")
		}
		if update := s.next(sub, time.Now()); update != nil {
			if err := stream.Send(update); err != nil {
				return err
			}
		}
		select {
		case <-stream.Context().Done():
			return nil
		case <-ticker.C:
		}
	}
}

// traffic is the ledger of the connected VPN clients to the ready labs of their group.
func (s *Stub) traffic(now time.Time) []*labpb.TrafficReport {
	var out []*labpb.TrafficReport
	for _, g := range sortedGroups(s.groups) {
		report := &labpb.TrafficReport{
			LabGroupName: g.name, Namespace: "lab-" + g.name, Source: "stub-" + g.name, Kind: "vpn", Instance: "labstub", BootId: s.vpnBootID(g),
			CoveredFromUnixMs: millis(g.createdAt), CoveredToUnixMs: now.UnixMilli(),
		}
		for _, c := range sortedClients(s.clients) {
			if c.group != g.name || !s.connected(c, now) {
				continue
			}
			first := c.createdAt.Add(s.delay())
			seconds := int64(now.Sub(first).Seconds())
			for _, l := range sortedLabs(s.labs) {
				machines := l.machines()
				if l.group != g.name || !l.ready || len(machines) == 0 {
					continue
				}
				report.Ledger = append(report.Ledger, &labpb.TrafficTouch{
					Subject: c.name, LabName: l.name, Device: machines[0].Name, Proto: "tcp", DstPort: 80, Attempts: 1 + seconds/60,
					PacketsOut: 10 + seconds, PacketsIn: 10 + seconds, BytesOut: 512 + 64*seconds, BytesIn: 2048 + 256*seconds,
					FirstSeenUnixMs: millis(first), LastSeenUnixMs: now.UnixMilli(), FirstRespondedUnixMs: millis(first),
				})
			}
		}
		if len(report.Ledger) > 0 {
			out = append(out, report)
		}
	}
	return out
}
