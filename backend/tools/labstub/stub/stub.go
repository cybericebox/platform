// Package stub is a stand-in of the laboratory for tests only. It speaks the real agent protocol (enrollment with a one-time
// token, mutual TLS, the LabManager service), so a platform treats it as a connected laboratory, but it runs nothing: labs,
// devices, VPN clients and checks are state in memory that changes with time and with the chosen scenario. It is never part
// of the daemon or of the production image.
package stub

import (
	"context"
	"crypto/subtle"
	"crypto/tls"
	"crypto/x509"
	"fmt"
	"net"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/gofrs/uuid"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/peer"
	"google.golang.org/grpc/status"

	labclient "github.com/cybericebox/laboratory/pkg/agent/client"
	labpb "github.com/cybericebox/laboratory/pkg/agent/protobuf"
)

// Tenant is the tenant name of the one platform the stub serves (the CN of its certificate).
const Tenant = "labstub"

// The scenarios; they are switched while the stub runs.
const (
	ScenarioOK          = "ok"           // everything starts after the delay
	ScenarioSlow        = "slow"         // the delay is ten times longer
	ScenarioDeviceFail  = "device-fail"  // the first device of every lab does not start
	ScenarioNoResources = "no-resources" // what has not started yet waits in the queue
	ScenarioLost        = "lost"         // the laboratory answers nothing and its stream breaks
)

// Scenarios lists what Scenario accepts.
func Scenarios() []string {
	return []string{ScenarioOK, ScenarioSlow, ScenarioDeviceFail, ScenarioNoResources, ScenarioLost}
}

// Options configure a stub.
type Options struct {
	// Dir holds the CA, the enrollment token and the control socket.
	Dir string
	// Hosts are the names and addresses of the serving certificate.
	Hosts []string
	// Delay is how long a lab takes to start (default 5s).
	Delay time.Duration
	// LabsDomain and WebScheme form the web addresses of devices: <scheme>://<label>.<domain>.
	LabsDomain string
	WebScheme  string
	Scenario   string
	// VPNConfigFile is a WireGuard configuration of a real test network that every VPN client is given instead of the made-up one,
	// so whoever joins with it reaches something. It is read for every client: the network may start after the stub.
	VPNConfigFile string
	// Tick is how often the monitoring stream looks for changes (default 500ms).
	Tick time.Duration
}

// Stub is the laboratory stand-in: the LabManager service over its state.
type Stub struct {
	labpb.UnimplementedLabManagerServer

	opts  Options
	ca    *authority
	epoch string

	mu           sync.Mutex
	scenario     string
	vpnOff       bool
	checksPass   bool
	tokenHash    string
	accessKeys   map[string]string
	groups       map[string]*group
	labs         map[labKey]*lab
	clients      map[labKey]*vpnClient
	policies     map[string]*policy
	reservations map[string]*reservation
	prewarmed    map[string]time.Time
	sequence     int64
	sequenceOfIP int
}

// New prepares a stub: the CA of the state directory (made on the first run) and a fresh one-time enrollment token.
func New(opts Options) (*Stub, error) {
	if opts.Delay <= 0 {
		opts.Delay = 5 * time.Second
	}
	if opts.Tick <= 0 {
		opts.Tick = 500 * time.Millisecond
	}
	if opts.LabsDomain == "" {
		opts.LabsDomain = "labs.localhost:18444"
	}
	if opts.WebScheme == "" {
		opts.WebScheme = "http"
	}
	if opts.Scenario == "" {
		opts.Scenario = ScenarioOK
	}
	if len(opts.Hosts) == 0 {
		opts.Hosts = []string{"localhost", "127.0.0.1", "::1", "host.docker.internal"}
	}
	if err := os.MkdirAll(opts.Dir, 0o700); err != nil {
		return nil, err
	}
	ca, err := loadAuthority(opts.Dir)
	if err != nil {
		return nil, err
	}
	s := &Stub{
		opts: opts, ca: ca, epoch: newID(), accessKeys: map[string]string{},
		groups: map[string]*group{}, labs: map[labKey]*lab{}, clients: map[labKey]*vpnClient{}, policies: map[string]*policy{},
		reservations: map[string]*reservation{}, prewarmed: map[string]time.Time{},
	}
	if err = s.Scenario(opts.Scenario); err != nil {
		return nil, err
	}
	if _, err = s.NewToken(); err != nil {
		return nil, err
	}
	return s, nil
}

func newID() string { return uuid.Must(uuid.NewV4()).String() }

// NewToken issues a new one-time enrollment token; it is also written to the state directory.
func (s *Stub) NewToken() (string, error) {
	token, err := newToken(s.opts.Dir)
	if err != nil {
		return "", err
	}
	s.mu.Lock()
	s.tokenHash = tokenHash(token)
	s.mu.Unlock()
	return token, nil
}

// CAPEM verifies the serving certificate of the stub.
func (s *Stub) CAPEM() []byte { return s.ca.pem }

// Scenario switches what the laboratory does.
func (s *Stub) Scenario(name string) error {
	for _, known := range Scenarios() {
		if name == known {
			s.mu.Lock()
			s.scenario = name
			s.mu.Unlock()
			return nil
		}
	}
	return fmt.Errorf("unknown scenario %q (one of: %s)", name, strings.Join(Scenarios(), ", "))
}

// SetVPN says whether the VPN clients are connected.
func (s *Stub) SetVPN(connected bool) {
	s.mu.Lock()
	s.vpnOff = !connected
	s.mu.Unlock()
}

// SetChecksPass makes every state check of every lab pass (or not).
func (s *Stub) SetChecksPass(pass bool) {
	s.mu.Lock()
	s.checksPass = pass
	s.mu.Unlock()
}

// Summary is one line for the control command.
func (s *Stub) Summary() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.advance(now)
	ready := 0
	for _, l := range s.labs {
		if l.ready {
			ready++
		}
	}
	vpn := "connected"
	if s.vpnOff {
		vpn = "disconnected"
	}
	return fmt.Sprintf("scenario=%s vpn=%s checks-pass=%t groups=%d labs=%d ready=%d clients=%d", s.scenario, vpn, s.checksPass, len(s.groups), len(s.labs), ready, len(s.clients))
}

// GRPCServer builds the server: TLS with an optional client certificate (Enroll has none yet), and every other call requires
// the certificate this stub issued.
func (s *Stub) GRPCServer() (*grpc.Server, error) {
	certPEM, keyPEM, err := s.ca.serverCertificate(s.opts.Hosts)
	if err != nil {
		return nil, err
	}
	pair, err := tls.X509KeyPair(certPEM, keyPEM)
	if err != nil {
		return nil, err
	}
	pool := x509.NewCertPool()
	pool.AddCert(s.ca.cert)
	server := grpc.NewServer(
		grpc.Creds(credentials.NewTLS(&tls.Config{Certificates: []tls.Certificate{pair}, ClientCAs: pool, ClientAuth: tls.VerifyClientCertIfGiven, MinVersion: tls.VersionTLS13})),
		grpc.MaxRecvMsgSize(labclient.MaxMessageSize), grpc.MaxSendMsgSize(labclient.MaxMessageSize),
		grpc.UnaryInterceptor(func(ctx context.Context, req any, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (any, error) {
			if err := s.admit(ctx, info.FullMethod); err != nil {
				return nil, err
			}
			return handler(ctx, req)
		}),
		grpc.StreamInterceptor(func(srv any, stream grpc.ServerStream, info *grpc.StreamServerInfo, handler grpc.StreamHandler) error {
			if err := s.admit(stream.Context(), info.FullMethod); err != nil {
				return err
			}
			return handler(srv, stream)
		}),
	)
	labpb.RegisterLabManagerServer(server, s)
	return server, nil
}

// Serve runs the protocol on the listener until ctx ends.
func (s *Stub) Serve(ctx context.Context, listener net.Listener) error {
	server, err := s.GRPCServer()
	if err != nil {
		return err
	}
	stop := context.AfterFunc(ctx, server.Stop)
	defer stop()
	return server.Serve(listener)
}

func (s *Stub) lost() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.scenario == ScenarioLost
}

func (s *Stub) admit(ctx context.Context, method string) error {
	if s.lost() {
		return status.Error(codes.Unavailable, "the laboratory stub plays a lost laboratory")
	}
	if method == labpb.LabManager_Enroll_FullMethodName {
		return nil
	}
	if p, ok := peer.FromContext(ctx); ok {
		if info, isTLS := p.AuthInfo.(credentials.TLSInfo); isTLS && len(info.State.VerifiedChains) > 0 &&
			info.State.VerifiedChains[0][0].Subject.CommonName == Tenant {
			return nil
		}
	}
	return status.Error(codes.Unauthenticated, "a client certificate is required")
}

// Enroll exchanges the one-time token for the client certificate of the tenant.
func (s *Stub) Enroll(_ context.Context, in *labpb.EnrollRequest) (*labpb.CertificateResponse, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.tokenHash == "" || subtle.ConstantTimeCompare([]byte(tokenHash(in.GetToken())), []byte(s.tokenHash)) != 1 {
		return nil, status.Error(codes.PermissionDenied, "invalid, expired or already used enrollment token")
	}
	if in.GetAccessPublicKeyPem() == "" || in.GetAccessKeyId() == "" {
		return nil, status.Error(codes.InvalidArgument, "the access public key and its id are required")
	}
	response, err := s.issue(in.GetCsrPem())
	if err != nil {
		return nil, err
	}
	s.tokenHash = ""
	s.accessKeys = map[string]string{in.GetAccessKeyId(): in.GetAccessPublicKeyPem()}
	return response, nil
}

func (s *Stub) issue(csrPEM string) (*labpb.CertificateResponse, error) {
	certPEM, notAfter, err := s.ca.clientCertificate(csrPEM, Tenant)
	if err != nil {
		return nil, status.Errorf(codes.InvalidArgument, "csr_pem: %v", err)
	}
	return &labpb.CertificateResponse{CertificatePem: string(certPEM), ChainPem: string(s.ca.pem), NotAfterUnix: notAfter.Unix()}, nil
}

func (s *Stub) RenewCertificate(_ context.Context, in *labpb.RenewCertificateRequest) (*labpb.CertificateResponse, error) {
	return s.issue(in.GetCsrPem())
}

func (s *Stub) RotateAccessKey(_ context.Context, in *labpb.RotateAccessKeyRequest) (*labpb.Empty, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.accessKeys[in.GetKeyId()] = in.GetPublicKeyPem()
	return &labpb.Empty{}, nil
}

func (s *Stub) RemoveAccessKey(_ context.Context, in *labpb.RemoveAccessKeyRequest) (*labpb.Empty, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.accessKeys[in.GetKeyId()]; !ok {
		return nil, status.Error(codes.NotFound, "no such access key")
	}
	delete(s.accessKeys, in.GetKeyId())
	return &labpb.Empty{}, nil
}

func (s *Stub) Ping(context.Context, *labpb.Empty) (*labpb.Empty, error) { return &labpb.Empty{}, nil }
