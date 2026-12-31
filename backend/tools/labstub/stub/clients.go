package stub

import (
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"maps"
	"os"
	"slices"
	"strings"
	"time"

	labpb "github.com/cybericebox/laboratory/pkg/agent/protobuf"
)

type vpnClient struct {
	group, name string
	labels      map[string]string
	public      string
	ip          string
	createdAt   time.Time
}

// wireGuardKey is a throwaway X25519 key pair in WireGuard's encoding.
func wireGuardKey() (private, public string, err error) {
	key, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		return "", "", err
	}
	return base64.StdEncoding.EncodeToString(key.Bytes()), base64.StdEncoding.EncodeToString(key.PublicKey().Bytes()), nil
}

// connected says whether the peer has shaken hands; it connects a delay after it was made.
func (s *Stub) connected(c *vpnClient, now time.Time) bool {
	g := s.groups[c.group]
	return !s.vpnOff && g != nil && g.vpn && !g.suspended && now.Sub(c.createdAt) >= s.delay()
}

func (s *Stub) clientProto(c *vpnClient, now time.Time) *labpb.LabGroupClient {
	st := &labpb.LabGroupClientStatus{AssignedIp: c.ip, Ready: true}
	if s.connected(c, now) {
		age := int64(now.Sub(c.createdAt).Seconds())
		st.Statistics = &labpb.LabGroupClientStatistics{LastHandshakeUnix: now.Truncate(30 * time.Second).Unix(), RxBytes: 1024 * age, TxBytes: 4096 * age, Endpoint: "203.0.113.10:51820"}
	}
	return &labpb.LabGroupClient{Namespace: "lab-" + c.group, Name: c.name, LabGroupName: c.group, PublicKey: c.public, Labels: c.labels, Status: st}
}

func (s *Stub) CreateLabGroupClients(_ context.Context, in *labpb.CreateLabGroupClientsRequest) (*labpb.CreateLabGroupClientsResponse, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.CreateLabGroupClientsResponse{}
	for _, item := range in.GetItems() {
		ref := &labpb.ItemRef{LabGroup: item.GetLabGroup(), Name: item.GetName()}
		g := s.groups[item.GetLabGroup()]
		key := labKey{item.GetLabGroup(), item.GetName()}
		switch {
		case g == nil || !g.deletedAt.IsZero():
			out.Results = append(out.Results, &labpb.LabGroupClientResult{Result: failed(ref, "", "the lab group is not there")})
			continue
		case !g.vpn:
			out.Results = append(out.Results, &labpb.LabGroupClientResult{Result: failed(ref, "GROUP_VPN_OFF", "the VPN of the group is off")})
			continue
		case s.clients[key] != nil:
			out.Results = append(out.Results, &labpb.LabGroupClientResult{Result: result(ref, labpb.ItemState_ITEM_STATE_EXISTS), Client: s.clientProto(s.clients[key], now)})
			continue
		}
		var given []byte
		if file := s.opts.VPNConfigFile; file != "" {
			var readErr error
			if given, readErr = os.ReadFile(file); readErr != nil {
				out.Results = append(out.Results, &labpb.LabGroupClientResult{Result: failed(ref, "", "the VPN configuration of the test network cannot be read")})
				continue
			}
		}
		private, public, err := wireGuardKey()
		if err != nil {
			return nil, err
		}
		_, serverPublic, err := wireGuardKey()
		if err != nil {
			return nil, err
		}
		taken := 2
		for _, c := range s.clients {
			if c.group == g.name {
				taken++
			}
		}
		c := &vpnClient{group: g.name, name: item.GetName(), labels: merged(in.GetLabels(), item.GetLabels()), public: public, ip: fmt.Sprintf("10.128.%d.%d", g.index%250+1, taken%254), createdAt: now}
		s.clients[key] = c
		view := s.clientProto(c, now)
		// The private key is in this answer only, as with a real laboratory.
		view.Status.Config = fmt.Sprintf("[Interface]\nPrivateKey = %s\nAddress = %s/32\n\n[Peer]\nPublicKey = %s\nEndpoint = vpn.stub.localhost:51820\nAllowedIPs = 10.128.0.0/9\nPersistentKeepalive = 15\n", private, c.ip, serverPublic)
		if given != nil {
			view.Status.Config = string(given)
		}
		out.Results = append(out.Results, &labpb.LabGroupClientResult{Result: result(ref, labpb.ItemState_ITEM_STATE_CREATED), Client: view})
	}
	return out, nil
}

func sortedClients(clients map[labKey]*vpnClient) []*vpnClient {
	return slices.SortedFunc(maps.Values(clients), func(a, b *vpnClient) int {
		return strings.Compare(a.group+"/"+a.name, b.group+"/"+b.name)
	})
}

func (s *Stub) ListLabGroupClients(_ context.Context, in *labpb.ListRequest) (*labpb.LabGroupClientList, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	out := &labpb.LabGroupClientList{}
	for _, c := range sortedClients(s.clients) {
		if (in.GetLabGroup() != "" && in.GetLabGroup() != c.group) || !matches(in.GetSelector(), c.labels) || !wanted(in.GetItems(), c.group, c.name) {
			continue
		}
		out.Items = append(out.Items, s.clientProto(c, now))
	}
	return out, nil
}

func (s *Stub) UpdateLabGroupClients(_ context.Context, in *labpb.UpdateLabGroupClientsRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := &labpb.BatchResult{}
	for _, item := range in.GetItems() {
		ref := &labpb.ItemRef{LabGroup: item.GetLabGroup(), Name: item.GetName()}
		c := s.clients[labKey{item.GetLabGroup(), item.GetName()}]
		if c == nil {
			out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_NOT_FOUND))
			continue
		}
		c.labels = merged(c.labels, item.GetLabels().GetSet())
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_UPDATED))
	}
	return out, nil
}

func (s *Stub) DeleteLabGroupClients(_ context.Context, in *labpb.DeleteRequest) (*labpb.BatchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := &labpb.BatchResult{}
	for _, item := range in.GetItems() {
		ref := &labpb.ItemRef{LabGroup: item.GetLabGroup(), Name: item.GetName()}
		key := labKey{item.GetLabGroup(), item.GetName()}
		if s.clients[key] == nil {
			out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_NOT_FOUND))
			continue
		}
		delete(s.clients, key)
		out.Results = append(out.Results, result(ref, labpb.ItemState_ITEM_STATE_DELETED))
	}
	return out, nil
}
