package stub

import (
	"context"
	"maps"
	"slices"
	"strings"
	"time"

	labpb "github.com/cybericebox/laboratory/pkg/agent/protobuf"
)

type reservation struct {
	id          string
	from, to    int64
	cpu, memory int64
	labels      map[string]string
	uid         string
}

func (s *Stub) reservationProto(r *reservation, now time.Time) *labpb.Reservation {
	st := &labpb.ReservationStatus{Phase: labpb.ReservationPhase_RESERVATION_PHASE_PENDING, EndsAtUnixMs: r.to, UsedAtUnixMs: now.Truncate(30 * time.Second).UnixMilli()}
	switch {
	case now.UnixMilli() >= r.to:
		st.Phase = labpb.ReservationPhase_RESERVATION_PHASE_ENDED
	case now.UnixMilli() >= r.to-(15*time.Minute).Milliseconds():
		st.Phase, st.NoticeAtUnixMs, st.EndingReason = labpb.ReservationPhase_RESERVATION_PHASE_ENDING, r.to-(15*time.Minute).Milliseconds(), "WindowClosing"
	case now.UnixMilli() >= r.from:
		st.Phase = labpb.ReservationPhase_RESERVATION_PHASE_ACTIVE
	}
	for _, g := range s.groups {
		if g.reservation == r.id {
			st.Groups++
			st.UsedCpuMillicores += g.vpnSize.cpu + g.gatewaySize.cpu
			st.UsedMemoryBytes += g.vpnSize.memory + g.gatewaySize.memory
		}
	}
	for _, l := range s.labs {
		if l.reservation == r.id && !l.stopped() {
			requests := l.requests()
			st.UsedCpuMillicores += requests.GetCpuMillicores()
			st.UsedMemoryBytes += requests.GetMemoryBytes()
		}
	}
	return &labpb.Reservation{Id: r.id, FromUnixMs: r.from, ToUnixMs: r.to, CpuMillicores: r.cpu, MemoryBytes: r.memory, Labels: r.labels, Uid: r.uid, Status: st}
}

func sortedReservations(all map[string]*reservation) []*reservation {
	return slices.SortedFunc(maps.Values(all), func(a, b *reservation) int { return strings.Compare(a.id, b.id) })
}

func (s *Stub) CreateReservations(_ context.Context, in *labpb.CreateReservationsRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := &labpb.BatchResult{}
	for _, item := range in.GetItems() {
		ref := &labpb.ItemRef{Name: item.GetId()}
		if s.reservations[item.GetId()] != nil {
			out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_EXISTS))
			continue
		}
		s.reservations[item.GetId()] = &reservation{id: item.GetId(), from: item.GetFromUnixMs(), to: item.GetToUnixMs(), cpu: item.GetCpuMillicores(), memory: item.GetMemoryBytes(), labels: merged(in.GetLabels(), item.GetLabels()), uid: newID()}
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_CREATED))
	}
	return out, nil
}

func (s *Stub) ListReservations(_ context.Context, in *labpb.ListRequest) (*labpb.ReservationList, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.ReservationList{}
	for _, r := range sortedReservations(s.reservations) {
		if matches(in.GetSelector(), r.labels) {
			out.Items = append(out.Items, s.reservationProto(r, now))
		}
	}
	return out, nil
}

func (s *Stub) UpdateReservations(_ context.Context, in *labpb.UpdateReservationsRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := &labpb.BatchResult{}
	for _, item := range in.GetItems() {
		ref := &labpb.ItemRef{Name: item.GetId()}
		r := s.reservations[item.GetId()]
		if r == nil {
			out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_NOT_FOUND))
			continue
		}
		c := item.GetChanges()
		if c.FromUnixMs != nil {
			r.from = c.GetFromUnixMs()
		}
		if c.ToUnixMs != nil {
			r.to = c.GetToUnixMs()
		}
		if c.CpuMillicores != nil {
			r.cpu = c.GetCpuMillicores()
		}
		if c.MemoryBytes != nil {
			r.memory = c.GetMemoryBytes()
		}
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_UPDATED))
	}
	return out, nil
}

func (s *Stub) DeleteReservations(_ context.Context, in *labpb.DeleteRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := &labpb.BatchResult{}
	for _, item := range in.GetItems() {
		ref := &labpb.ItemRef{Name: item.GetName()}
		if s.reservations[item.GetName()] == nil {
			out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_NOT_FOUND))
			continue
		}
		delete(s.reservations, item.GetName())
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_DELETED))
	}
	return out, nil
}
