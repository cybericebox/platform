package assistant

// The protocol of Cyber Brain v2 (module cyber-brain-api): the controller over gRPC and the chats over HTTP. It works
// beside the old one; what the connected brain serves decides: a brain that does not know the controller service is
// spoken to as before.

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	cbchat "github.com/cybericebox/cyber-brain-api/chat"
	cbclient "github.com/cybericebox/cyber-brain-api/client"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

const (
	// detectTimeout bounds the question which protocol the brain serves.
	detectTimeout = 5 * time.Second
	// oldProtocolTTL is how long a brain is taken for one without v2 before it is asked again: it may have been updated.
	oldProtocolTTL = time.Minute
	// wakeTimeout is how long a request of a page waits for a chat that is being woken.
	wakeTimeout = time.Minute
)

// v2Brain is the v2 client of one stored connection with what is known about the brain.
type v2Brain struct {
	client *cbclient.Client
	// separate: the controller has an address of its own beside the HTTP one, as only an old brain does.
	separate bool

	mu      sync.Mutex
	asked   time.Time
	serves  bool
	decided bool
}

func newV2Brain(address string, certPEM, keyPEM, caPEM []byte) (*v2Brain, error) {
	client, err := cbclient.New(cbclient.Config{
		ControllerAddress: address, Credentials: cbclient.Credentials{CertificatePEM: certPEM, KeyPEM: keyPEM, CAPEM: caPEM},
		WakeTimeout: wakeTimeout,
	})
	if err != nil {
		return nil, fmt.Errorf("cyber-brain controller %q: %w", address, err)
	}
	return &v2Brain{client: client}, nil
}

func (b *v2Brain) close() {
	if b != nil {
		_ = b.client.Close()
	}
}

// speaks says whether the brain serves the v2 controller. When it cannot be asked, what it said before holds. A brain
// never heard from is taken for an old one when its gRPC and HTTP addresses differ (the chat of an old brain works while
// its gRPC port is down); otherwise that is an error, or the page would be told a chat is gone by the wrong protocol.
func (b *v2Brain) speaks(ctx context.Context, now time.Time) (bool, error) {
	if b == nil {
		return false, nil
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.decided && (b.serves || now.Sub(b.asked) < oldProtocolTTL) {
		return b.serves, nil
	}
	ctx, cancel := context.WithTimeout(ctx, detectTimeout)
	defer cancel()
	_, err := b.client.ListIdeas(ctx)
	switch {
	case err == nil:
		b.serves = true
	case status.Code(err) == codes.Unimplemented:
		b.serves = false
	case b.decided:
		return b.serves, nil
	case b.separate:
		return false, nil
	default:
		return false, err
	}
	b.decided, b.asked = true, now
	return b.serves, nil
}

// enrollV2 enrolls by the controller. old is true when the brain may be one of the old protocol: it does not know the
// service, or nothing there answers as a controller. The token is not used up then.
func (u *UseCase) enrollV2(ctx context.Context, endpoint, grpcEndpoint string, ca []byte, token string) (conn assistantModel.Connection, old bool, err error) {
	none := assistantModel.Connection{}
	credentials, err := cbclient.Enroll(ctx, cbclient.EnrollConfig{ControllerAddress: grpcEndpoint, CAPEM: ca, Token: token})
	if err != nil {
		code := status.Code(err)
		old = errors.Is(err, cbchat.ErrUnreachable) || code == codes.Unimplemented || code == codes.Unavailable
		return none, old, err
	}
	cert, err := checkCertificate(string(credentials.CertificatePEM), string(credentials.KeyPEM))
	if err != nil {
		return none, false, err
	}
	if strings.TrimSpace(string(credentials.CAPEM)) == "" {
		return none, false, errors.New("cyber-brain returned no CA to pin")
	}
	sealed, err := u.sealKey(endpoint, string(credentials.KeyPEM))
	if err != nil {
		return none, false, err
	}
	now := u.now().UTC().Truncate(time.Microsecond)
	return assistantModel.Connection{
		Endpoint: endpoint, GRPCEndpoint: grpcEndpoint, Tenant: cert.Tenant, CertPEM: string(credentials.CertificatePEM),
		KeyCiphertext: sealed, CAPEM: string(credentials.CAPEM), CertNotAfter: cert.NotAfter, CreatedAt: now, UpdatedAt: now,
	}, false, nil
}

// renewV2 gets a new certificate for the same key from the controller.
func renewV2(ctx context.Context, b *v2Brain) (assistantModel.Enrollment, error) {
	credentials, err := b.client.Renew(ctx)
	if err != nil {
		return assistantModel.Enrollment{}, err
	}
	return assistantModel.Enrollment{CertPEM: string(credentials.CertificatePEM), CAPEM: string(credentials.CAPEM)}, nil
}
