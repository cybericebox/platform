package stub

import (
	"context"
	"time"

	"google.golang.org/protobuf/proto"

	labpb "github.com/cybericebox/laboratory/pkg/agent/protobuf"
)

// applyDelay is how long the VPN takes to apply a new access policy.
const applyDelay = time.Second

type policy struct {
	wire       *labpb.LabGroupAccessPolicy
	uid        string
	generation int64
	setAt      time.Time
}

func (s *Stub) SetLabGroupAccess(_ context.Context, in *labpb.SetLabGroupAccessRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.BatchResult{}
	for _, wire := range in.GetPolicies() {
		ref := &labpb.ItemRef{Name: wire.GetLabGroupName()}
		g := s.groups[wire.GetLabGroupName()]
		if g == nil || (wire.GetExpectedGroupUid() != "" && wire.GetExpectedGroupUid() != g.uid) {
			out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_NOT_FOUND))
			continue
		}
		next := proto.Clone(wire).(*labpb.LabGroupAccessPolicy)
		next.Labels = merged(in.GetLabels(), wire.GetLabels())
		current := s.policies[g.name]
		if current == nil {
			current = &policy{uid: newID()}
			s.policies[g.name] = current
		}
		current.wire, current.setAt = next, now
		current.generation++
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_UPDATED))
	}
	return out, nil
}

func (s *Stub) policyProto(p *policy, g *group, now time.Time) *labpb.LabGroupAccessPolicy {
	out := proto.Clone(p.wire).(*labpb.LabGroupAccessPolicy)
	out.PolicyUid, out.Generation, out.Namespace = p.uid, p.generation, "lab-"+g.name
	st := &labpb.LabGroupAccessPolicyStatus{State: "Pending", OperationId: out.GetOperationId()}
	if now.Sub(p.setAt) >= applyDelay {
		st.State, st.ObservedGeneration, st.AppliedRevision = "Applied", p.generation, out.GetDesiredRevision()
		st.AppliedAtUnixMs, st.VpnBootId = millis(p.setAt.Add(applyDelay)), s.vpnBootID(g)
	}
	out.Status = st
	return out
}
