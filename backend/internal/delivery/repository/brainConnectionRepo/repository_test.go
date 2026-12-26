package brainConnectionRepo

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

type fakeQueries struct {
	replaced postgres.ReplaceBrainConnectionParams
	row      *postgres.BrainConnection
	creates  int64
	updates  int64
	lastSet  postgres.SetBrainConnectionCertificateParams
	lastMake postgres.CreateBrainConnectionParams
	marked   postgres.SetBrainConnectionSpeaksV2Params
}

func (f *fakeQueries) GetBrainConnection(context.Context) (postgres.BrainConnection, error) {
	if f.row == nil {
		return postgres.BrainConnection{}, pgx.ErrNoRows
	}
	return *f.row, nil
}

func (f *fakeQueries) CreateBrainConnection(_ context.Context, p postgres.CreateBrainConnectionParams) (int64, error) {
	f.lastMake = p
	return f.creates, nil
}

func (f *fakeQueries) SetBrainConnectionCertificate(_ context.Context, p postgres.SetBrainConnectionCertificateParams) (int64, error) {
	f.lastSet = p
	return f.updates, nil
}

func (f *fakeQueries) ReplaceBrainConnection(_ context.Context, p postgres.ReplaceBrainConnectionParams) error {
	f.replaced = p
	return nil
}

func (f *fakeQueries) SetBrainConnectionSpeaksV2(_ context.Context, p postgres.SetBrainConnectionSpeaksV2Params) error {
	f.marked = p
	return nil
}

func TestMarkSpeaksV2NamesTheEnrollment(t *testing.T) {
	f, at := &fakeQueries{}, time.Unix(1, 0)
	if err := New(f).MarkSpeaksV2(context.Background(), assistantModel.Connection{Endpoint: "b:1", CreatedAt: at}); err != nil || f.marked.Endpoint != "b:1" || !f.marked.CreatedAt.Equal(at) {
		t.Fatalf("mark: %+v %v", f.marked, err)
	}
}

func TestCurrentReportsAbsenceWithoutError(t *testing.T) {
	_, found, err := New(&fakeQueries{}).Current(context.Background())
	if err != nil || found {
		t.Fatalf("absent connection: found=%v err=%v", found, err)
	}
}

func TestCurrentMapsTheRow(t *testing.T) {
	at := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	r := New(&fakeQueries{row: &postgres.BrainConnection{Endpoint: "b:1", GrpcEndpoint: "b:2", Tenant: "t", ClientCertPem: "cert", ClientKeyCiphertext: "ct", CaPem: "ca", CertNotAfter: at}})
	c, found, err := r.Current(context.Background())
	want := assistantModel.Connection{Endpoint: "b:1", GRPCEndpoint: "b:2", Tenant: "t", CertPEM: "cert", KeyCiphertext: "ct", CAPEM: "ca", CertNotAfter: at}
	if err != nil || !found || c != want {
		t.Fatalf("got %+v found=%v err=%v", c, found, err)
	}
}

func TestCreateSaysWhetherThisReplicaWon(t *testing.T) {
	won, err := New(&fakeQueries{creates: 1}).Create(context.Background(), assistantModel.Connection{Endpoint: "b:1"})
	if err != nil || !won {
		t.Fatalf("first insert: won=%v err=%v", won, err)
	}
	won, err = New(&fakeQueries{creates: 0}).Create(context.Background(), assistantModel.Connection{Endpoint: "b:1"})
	if err != nil || won {
		t.Fatalf("conflicting insert: won=%v err=%v", won, err)
	}
}

func TestSetCertificateNamesTheEnrollment(t *testing.T) {
	f := &fakeQueries{updates: 1}
	at := time.Unix(1, 0)
	ok, err := New(f).SetCertificate(context.Background(), assistantModel.Connection{Endpoint: "b:1", Tenant: "tenant", CreatedAt: at}, "cert", "ct", "ca", time.Unix(10, 0), time.Unix(5, 0))
	if err != nil || !ok || f.lastSet.Endpoint != "b:1" || f.lastSet.Tenant != "tenant" || !f.lastSet.CreatedAt.Equal(at) || f.lastSet.ClientKeyCiphertext != "ct" {
		t.Fatalf("set: ok=%v err=%v params=%+v", ok, err, f.lastSet)
	}
}

func TestReplaceStoresTheWholeConnection(t *testing.T) {
	f := &fakeQueries{}
	if err := New(f).Replace(context.Background(), assistantModel.Connection{Endpoint: "b:1", GRPCEndpoint: "b:2"}); err != nil || f.replaced.Endpoint != "b:1" || f.replaced.GrpcEndpoint != "b:2" {
		t.Fatalf("replace: %+v %v", f.replaced, err)
	}
}
