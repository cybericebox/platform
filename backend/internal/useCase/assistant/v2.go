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
	"github.com/rs/zerolog/log"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

const (
	// detectTimeout bounds the question which protocol the brain serves.
	detectTimeout = 5 * time.Second
	// askAgain is how long after the last question a brain not known to serve v2 is asked again: it may have been updated.
	askAgain = time.Minute
	// wakeTimeout is how long a request of a page waits for a chat that is being woken: under the 60 s the proxy in front
	// of the platform waits for an answer.
	wakeTimeout = 45 * time.Second
)

// v2Brain is the v2 client of one stored connection with what is known about the brain.
type v2Brain struct {
	client *cbclient.Client
	// remember records with the connection that the brain serves v2.
	remember func(context.Context) error

	mu     sync.Mutex
	serves bool
	asking bool
	asked  time.Time
}

func newV2Brain(address string, certPEM, keyPEM, caPEM []byte, known bool, remember func(context.Context) error) (*v2Brain, error) {
	client, err := cbclient.New(cbclient.Config{
		ControllerAddress: address, Credentials: cbclient.Credentials{CertificatePEM: certPEM, KeyPEM: keyPEM, CAPEM: caPEM},
		WakeTimeout: wakeTimeout,
	})
	if err != nil {
		return nil, fmt.Errorf("cyber-brain controller %q: %w", address, err)
	}
	return &v2Brain{client: client, serves: known, remember: remember}, nil
}

func (b *v2Brain) close() {
	if b != nil {
		_ = b.client.Close()
	}
}

// speaks says whether the brain is known to serve v2. Until it is, the brain is spoken to as before and is asked in the
// background, so an old brain whose controller port does not answer keeps its chat.
func (b *v2Brain) speaks(now time.Time) bool {
	if b == nil {
		return false
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.serves {
		return true
	}
	if !b.asking && now.Sub(b.asked) >= askAgain {
		b.asking, b.asked = true, now
		go func() {
			_, _ = b.ask(context.Background())
			b.mu.Lock()
			b.asking = false
			b.mu.Unlock()
		}()
	}
	return false
}

// ask asks the brain now and waits for the answer: for the checks that run beside the requests of pages. The error says
// why it could not be asked; a brain without the controller is no error.
func (b *v2Brain) ask(ctx context.Context) (bool, error) {
	if b == nil {
		return false, nil
	}
	b.mu.Lock()
	known := b.serves
	b.mu.Unlock()
	if known {
		return true, nil
	}
	ctx, cancel := context.WithTimeout(ctx, detectTimeout)
	defer cancel()
	if _, err := b.client.ListIdeas(ctx); err != nil {
		if status.Code(err) == codes.Unimplemented {
			return false, nil
		}
		return false, err
	}
	b.mu.Lock()
	b.serves = true
	b.mu.Unlock()
	if err := b.remember(context.WithoutCancel(ctx)); err != nil {
		log.Warn().Err(err).Msg("That cyber-brain speaks v2 was not stored; it is asked again after a restart")
	}
	return true, nil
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
		KeyCiphertext: sealed, CAPEM: string(credentials.CAPEM), CertNotAfter: cert.NotAfter, CreatedAt: now, UpdatedAt: now, SpeaksV2: true,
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
