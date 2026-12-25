package assistant

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"

	cbchat "github.com/cybericebox/cyber-brain-api/chat"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/infrastructure/brain"
	"github.com/cybericebox/platform/backend/internal/model"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

// The states of the connection as the panel shows them.
const (
	ConnectionOff         = "off"
	ConnectionConnected   = "connected"
	ConnectionUnreachable = "unreachable"
)

const (
	// checkTTL is how old the answer of the last check may get before the page's read checks again.
	checkTTL = time.Minute
	// checkTimeout bounds one check, so the page never hangs.
	checkTimeout = 5 * time.Second
)

type (
	// ConnectInput is what the administrator gives to connect. Without a GRPCEndpoint the control plane is on Endpoint.
	ConnectInput struct {
		Endpoint, GRPCEndpoint, EnrollmentToken, CAPEM string
	}

	// ConnectionView is the connection as the panel sees it: never the token, the key or the certificate.
	ConnectionView struct {
		State, Endpoint, GRPCEndpoint, Tenant string
		CertExpiresAt, ConnectedAt, CheckedAt *time.Time
		// Error is why the state is unreachable: a fixed code (see probe), the page has the words.
		Error string
	}

	connectionCheck struct {
		of      assistantModel.Connection
		at      time.Time
		failure string
	}
)

// ConnectBrain enrolls the platform at the given brain with the one-time token and makes that the connection. It is also
// the reconnect: the stored connection is replaced only after the new enrollment succeeded.
func (u *UseCase) ConnectBrain(ctx context.Context, in ConnectInput) (ConnectionView, error) {
	none := ConnectionView{}
	if u.cipher == nil {
		return none, assistantModel.ErrBrainSecretsKeyMissing.Err()
	}
	endpoint, grpcEndpoint := strings.TrimSpace(in.Endpoint), strings.TrimSpace(in.GRPCEndpoint)
	if !hostPort(endpoint) {
		return none, assistantModel.ErrBrainEndpoint.WithPublicContext("field", "Endpoint").Err()
	}
	if grpcEndpoint == "" {
		grpcEndpoint = endpoint // the brain answers both on one address
	}
	if !hostPort(grpcEndpoint) {
		return none, assistantModel.ErrBrainEndpoint.WithPublicContext("field", "GRPCEndpoint").Err()
	}
	token := strings.TrimSpace(in.EnrollmentToken)
	if token == "" {
		return none, assistantModel.ErrBrainTokenRefused.WithPublicContext("field", "EnrollmentToken").Err()
	}
	ca := []byte(strings.TrimSpace(in.CAPEM))
	switch {
	case len(ca) > 0:
		if !x509.NewCertPool().AppendCertsFromPEM(ca) {
			return none, assistantModel.ErrBrainCA.WithPublicContext("field", "CAPEM").Err()
		}
	case endpoint == u.endpoint():
		var err error
		if ca, err = u.operatorCA(); err != nil {
			return none, model.ErrPlatform.WithError(err).WithMessage("Failed to read BRAIN_CA_FILE").Err()
		}
	default:
		ca = nil
	}
	conn, err := u.enrollAt(ctx, endpoint, grpcEndpoint, ca, token)
	if err != nil {
		return none, enrollmentError(err)
	}
	if err = u.store.Replace(ctx, conn); err != nil {
		return none, model.ErrPlatform.WithError(err).WithMessage("Failed to save the cyber-brain connection").Err()
	}
	u.reload()
	log.Info().Str("endpoint", endpoint).Msg("Connected to cyber-brain")
	return u.BrainConnection(ctx, true)
}

func enrollmentError(err error) error {
	var untrusted *tls.CertificateVerificationError
	var api *brain.APIError
	switch {
	case errors.Is(err, brain.ErrEnrollmentDenied), errors.Is(err, cbchat.ErrUnauthenticated), errors.Is(err, cbchat.ErrBadRequest):
		return assistantModel.ErrBrainTokenRefused.WithPublicContext("field", "EnrollmentToken").Err()
	case errors.As(err, &untrusted):
		return assistantModel.ErrBrainCA.WithPublicContext("field", "CAPEM").WithError(err).Err()
	case errors.Is(err, brain.ErrUnreachable):
		return assistantModel.ErrAssistantBrainUnreachable.WithPublicContext("field", "Endpoint").WithError(err).Err()
	case errors.As(err, &api):
		return assistantModel.ErrAssistantUpstream.WithError(err).Err()
	}
	return assistantModel.ErrAssistantUpstream.WithError(err).Err()
}

// hostPort says s is host:port and nothing else (no scheme, path or credentials).
func hostPort(s string) bool {
	host, port, err := net.SplitHostPort(s)
	if err != nil || host == "" || strings.ContainsAny(host, "/@?# \t\r\n") {
		return false
	}
	n, err := strconv.Atoi(port)
	return err == nil && n > 0 && n <= 65535
}

// DisconnectBrain removes the connection: the key and the certificate are deleted, the clients closed and the streams
// stopped (the other replicas follow within connectionTTL). A mark stays stored, so the BRAIN_* configuration does not
// connect again.
func (u *UseCase) DisconnectBrain(ctx context.Context) error {
	if u.store == nil {
		return nil
	}
	now := u.now().UTC().Truncate(time.Microsecond)
	if err := u.store.Replace(ctx, assistantModel.Connection{CertNotAfter: now, CreatedAt: now, UpdatedAt: now}); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to remove the cyber-brain connection").Err()
	}
	u.reload()
	log.Info().Msg("Disconnected from cyber-brain")
	return nil
}

// reload applies a change of the stored connection to this replica at once.
func (u *UseCase) reload() {
	u.mu.Lock()
	u.loadedAt = time.Time{}
	u.mu.Unlock()
	if _, err := u.connection(context.Background()); err != nil && !errors.Is(err, assistantModel.ErrAssistantUnavailable.Err()) {
		log.Warn().Err(err).Msg("Loading the cyber-brain connection failed")
	}
}

// Connected says whether there is a brain to work with, without asking it: the sites offer the assistant only then.
func (u *UseCase) Connected(ctx context.Context) (bool, error) {
	_, ok, err := u.current(ctx)
	return ok, err
}

// BrainConnection is the stored connection with the answer of its last check; the brain is asked again when the answer is
// older than checkTTL, when the connection changed, or when force is set.
func (u *UseCase) BrainConnection(ctx context.Context, force bool) (ConnectionView, error) {
	off := ConnectionView{State: ConnectionOff}
	if u.store == nil {
		return off, nil
	}
	conn, found, err := u.store.Current(ctx)
	if err != nil {
		return ConnectionView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the cyber-brain connection").Err()
	}
	if !found || conn.Endpoint == "" {
		return off, nil
	}
	u.checkMu.Lock()
	defer u.checkMu.Unlock()
	last := u.checked
	if force || last.of.Endpoint != conn.Endpoint || !last.of.UpdatedAt.Equal(conn.UpdatedAt) || u.now().Sub(last.at) >= checkTTL {
		last = connectionCheck{of: conn, failure: u.probe(ctx, conn), at: u.now().UTC()}
		u.checked = last
	}
	out := ConnectionView{
		State: ConnectionConnected, Endpoint: conn.Endpoint, GRPCEndpoint: u.grpcFor(conn), Tenant: conn.Tenant,
		CertExpiresAt: &conn.CertNotAfter, ConnectedAt: &conn.CreatedAt, CheckedAt: &last.at, Error: last.failure,
	}
	if last.failure != "" {
		out.State = ConnectionUnreachable
	}
	return out, nil
}

// probe asks the brain over mutual TLS and returns why it cannot be used ("" when it can). The brain has no health route:
// any answer to a path it does not serve, but a refusal of the certificate or a server failure, means it is there.
func (u *UseCase) probe(ctx context.Context, conn assistantModel.Connection) string {
	if u.cipher == nil {
		return "secrets_key"
	}
	c, err := u.buildClients(conn)
	if err != nil {
		log.Warn().Err(err).Msg("The stored cyber-brain connection cannot be used")
		return "stored"
	}
	defer c.stop()
	// Detached from the request: a page that went away must not be remembered as an unreachable brain.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), checkTimeout)
	defer cancel()
	// A brain of the new protocol answers its controller; the old one is checked as before.
	modern, err := c.v2.speaks(ctx, u.now())
	if err == nil && modern {
		return ""
	}
	if errors.Is(err, cbchat.ErrUnauthenticated) || errors.Is(err, cbchat.ErrForbidden) {
		return "certificate_refused"
	}
	resp, err := c.http.Do(ctx, brain.Request{Method: http.MethodGet, Path: "/v1/ping"})
	var api *brain.APIError
	var untrusted *tls.CertificateVerificationError
	switch {
	case err == nil:
		_ = resp.Body.Close()
	case errors.As(err, &api):
		if api.Status == http.StatusUnauthorized || api.Status == http.StatusForbidden {
			return "certificate_refused"
		}
		if api.Status >= http.StatusInternalServerError {
			return "failure"
		}
	case errors.As(err, &untrusted):
		return "certificate_untrusted"
	default:
		return "unreachable"
	}
	if c.control != nil && c.control.Ready(ctx) != nil {
		return "grpc_unreachable"
	}
	return ""
}
