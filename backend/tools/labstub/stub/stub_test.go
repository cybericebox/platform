package stub_test

import (
	"context"
	"errors"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	labpb "github.com/cybericebox/laboratory/pkg/agent/protobuf"

	"github.com/cybericebox/platform/backend/internal/delivery/infrastructure/labagent"
	eventLabModel "github.com/cybericebox/platform/backend/internal/model/eventLab"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	infraModel "github.com/cybericebox/platform/backend/internal/model/infrastructure"
	labAccessModel "github.com/cybericebox/platform/backend/internal/model/labAccess"
	"github.com/cybericebox/platform/backend/pkg/agentcrypto"
	"github.com/cybericebox/platform/backend/tools/labstub/stub"
)

// connect runs a stub and enrolls at it exactly as the platform does.
func connect(t *testing.T, more ...func(*stub.Options)) (*stub.Stub, *labagent.Client) {
	t.Helper()
	dir := t.TempDir()
	options := stub.Options{Dir: dir, Delay: 200 * time.Millisecond, Tick: 20 * time.Millisecond}
	for _, set := range more {
		set(&options)
	}
	s, err := stub.New(options)
	require.NoError(t, err)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	go func() { _ = s.Serve(ctx, listener) }()

	clientKey, err := agentcrypto.NewClientKey()
	require.NoError(t, err)
	accessKey, err := agentcrypto.NewAccessKey()
	require.NoError(t, err)
	token := readToken(t, dir)
	cert, err := labagent.Enroll(ctx, listener.Addr().String(), "", s.CAPEM(), token, clientKey.CSRPEM, accessKey.PublicKeyPEM, accessKey.ID)
	require.NoError(t, err)
	_, err = labagent.Enroll(ctx, listener.Addr().String(), "", s.CAPEM(), token, clientKey.CSRPEM, accessKey.PublicKeyPEM, accessKey.ID)
	require.ErrorIs(t, err, infraModel.ErrEnrollmentDenied, "the token is one-time")

	client, err := labagent.NewFromConnection(labagent.Connection{Endpoint: listener.Addr().String(), CertPEM: []byte(cert), KeyPEM: []byte(clientKey.KeyPEM), CAPEM: s.CAPEM()}, "test")
	require.NoError(t, err)
	t.Cleanup(func() { _ = client.Close() })
	require.NoError(t, client.Health(ctx))
	return s, client
}

func topology() exerciseModel.Topology {
	gateway, web, sw := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	return exerciseModel.Topology{
		Devices: []exerciseModel.Device{
			{ID: gateway, Name: "vpn", Type: exerciseModel.DeviceTypeVPNGateway},
			{ID: web, Name: "web", Type: exerciseModel.DeviceTypeNode, Profile: exerciseModel.NodeProfileContainer, Image: "nginx:alpine",
				Access:     []exerciseModel.Access{{Kind: exerciseModel.AccessHTTP, Port: 80, Protocol: "http"}},
				Interfaces: []exerciseModel.Interface{{Name: "eth0", IP: exerciseModel.IPConfig{Type: exerciseModel.IPConfigTypeStatic, Addresses: []string{"10.10.0.2/24"}}}}},
			{ID: sw, Name: "sw", Type: exerciseModel.DeviceTypeUnmanagedSwitch},
		},
		Connections: []exerciseModel.Connection{
			{Endpoints: []exerciseModel.Endpoint{{Kind: exerciseModel.EndpointDevice, DeviceID: web, Interface: "eth0"}, {Kind: exerciseModel.EndpointDevice, DeviceID: sw, Interface: "GigabitEthernet0/1"}}},
			{Endpoints: []exerciseModel.Endpoint{{Kind: exerciseModel.EndpointDevice, DeviceID: gateway, Interface: "eth0"}, {Kind: exerciseModel.EndpointDevice, DeviceID: sw, Interface: "GigabitEthernet0/2"}}},
		},
	}
}

func eventually(t *testing.T, check func() bool) {
	t.Helper()
	require.Eventually(t, check, 5*time.Second, 20*time.Millisecond)
}

func TestDeployVPNAndScenarios(t *testing.T) {
	s, client := connect(t)
	ctx := context.Background()
	require.NoError(t, client.DeployLab(ctx, "g1", "lab", infraModel.LabMeta{}, topology()))
	var status exerciseModel.LabDeployStatus
	eventually(t, func() bool {
		var err error
		status, err = client.LabStatus(ctx, "g1", "lab")
		require.NoError(t, err)
		return status.Ready
	})
	require.Len(t, status.Devices, 1)
	require.Len(t, status.Gateways, 1)
	require.NotEmpty(t, status.Gateways[0].CIDR)
	require.Len(t, status.Access, 1)
	require.True(t, strings.HasSuffix(strings.Split(strings.TrimPrefix(status.Access[0].URL, "http://"), ".")[0], "w"))

	config, err := client.EnsureLabClient(ctx, "g1", "p-1")
	require.NoError(t, err)
	require.Contains(t, config, "[Interface]")
	require.Contains(t, config, "PrivateKey = ")
	eventually(t, func() bool {
		at, handshakeErr := client.LabClientHandshake(ctx, "g1", "p-1")
		require.NoError(t, handshakeErr)
		return !at.IsZero()
	})
	s.SetVPN(false)
	at, err := client.LabClientHandshake(ctx, "g1", "p-1")
	require.NoError(t, err)
	require.True(t, at.IsZero())

	require.NoError(t, client.ReconcileLabGroupAccess(ctx, "g1", []labAccessModel.ClientPolicy{}))

	require.NoError(t, s.Scenario(stub.ScenarioDeviceFail))
	status, err = client.LabStatus(ctx, "g1", "lab")
	require.NoError(t, err)
	require.False(t, status.Ready)
	require.Equal(t, exerciseModel.DeployPhaseFailed, status.Phase)

	require.NoError(t, s.Scenario(stub.ScenarioNoResources))
	require.NoError(t, client.DeployLab(ctx, "g2", "lab", infraModel.LabMeta{}, topology()))
	status, err = client.LabStatus(ctx, "g2", "lab")
	require.NoError(t, err)
	require.Equal(t, exerciseModel.DeployPhaseQueued, status.Phase)

	require.NoError(t, s.Scenario(stub.ScenarioLost))
	require.Error(t, client.Health(ctx))
	require.NoError(t, s.Scenario(stub.ScenarioOK))
	eventually(t, func() bool { return client.Health(ctx) == nil })

	require.NoError(t, client.DestroyLabGroup(ctx, "g2"))
	eventually(t, func() bool {
		exists, existsErr := client.LabGroupExists(ctx, "g2")
		require.NoError(t, existsErr)
		return !exists
	})
}

// A stub with a test network of its own hands its configuration out, as it is at that moment.
func TestVPNConfigOfATestNetwork(t *testing.T) {
	file := filepath.Join(t.TempDir(), "lab.conf")
	_, client := connect(t, func(o *stub.Options) { o.VPNConfigFile = file })
	ctx := context.Background()
	require.NoError(t, client.DeployLab(ctx, "g1", "lab", infraModel.LabMeta{}, topology()))
	_, err := client.EnsureLabClient(ctx, "g1", "p-1")
	require.Error(t, err, "the network is not there yet")
	given := "[Interface]\nPrivateKey = test\n"
	require.NoError(t, os.WriteFile(file, []byte(given), 0o600))
	config, err := client.EnsureLabClient(ctx, "g1", "p-1")
	require.NoError(t, err)
	require.Equal(t, given, config)
}

// The managed lifecycle of an event: the birth receipt, a fenced and released stop, a restart and the retirement.
func TestManagedLifecycle(t *testing.T) {
	_, client := connect(t)
	ctx := context.Background()
	ref := eventLabModel.Ref{Group: "g1", Lab: "lab"}
	operation := uuid.Must(uuid.NewV7())
	var dispatch infraModel.LabCreateDispatch
	meta := infraModel.LabMeta{
		InitialLifecycle: &infraModel.LabInitialLifecycle{OperationID: operation, Revision: 1},
		BeforeCreate: func(_ context.Context, d infraModel.LabCreateDispatch) error {
			dispatch = d
			return nil
		},
	}
	require.NoError(t, client.DeployLab(ctx, ref.Group, ref.Lab, meta, topology()))
	observe := func() eventLabModel.Observation {
		o, err := client.ObserveLab(ctx, ref)
		require.NoError(t, err)
		return o
	}
	eventually(t, func() bool { return observe().RuntimeReady })
	// The platform takes its "now" before it asks: an observation must not be later than that.
	asked := time.Now()
	born := observe()
	require.NotNil(t, born.ObservedAt)
	require.False(t, born.ObservedAt.After(asked))
	require.NotNil(t, born.Creation)
	require.True(t, born.Creation.Committed)
	require.Equal(t, dispatch.DefinitionHash, born.Creation.DefinitionHash)
	require.Equal(t, dispatch.GroupUID, born.Creation.GroupUID)
	require.Equal(t, "Allocated", born.Allocation.RuntimeState)

	stop := eventLabModel.Target{Ref: ref, ExpectedUID: born.UID, OperationID: uuid.Must(uuid.NewV7()), Revision: 2}
	require.NoError(t, client.StopLab(ctx, eventLabModel.StopRequest{Target: stop, SnapshotMode: "skip"}))
	eventually(t, func() bool {
		o := observe()
		return o.ActualState == "Stopped" && o.Allocation.RuntimeState == "Released"
	})
	require.True(t, observe().AccessFenced)

	retire := eventLabModel.RetirementRequest{StopTarget: stop, OperationID: uuid.Must(uuid.NewV7()), Revision: 3}
	require.NoError(t, client.RetireLab(ctx, retire))
	eventually(t, func() bool { o := observe(); return o.Retirement != nil && o.Retirement.State == "Deleted" })

	start := eventLabModel.Target{Ref: ref, ExpectedUID: born.UID, OperationID: uuid.Must(uuid.NewV7()), Revision: 4}
	require.NoError(t, client.StartLab(ctx, start))
	eventually(t, func() bool { o := observe(); return o.RuntimeReady && o.Revision == 4 })

	group, err := client.ObserveLabGroup(ctx, ref.Group)
	require.NoError(t, err)
	require.True(t, group.InitialReady)
	groupStop := eventLabModel.GroupTarget{Group: ref.Group, ExpectedUID: group.UID, OperationID: uuid.Must(uuid.NewV7()), Revision: 2}
	require.NoError(t, client.StopLabGroup(ctx, groupStop))
	eventually(t, func() bool {
		o, observeErr := client.ObserveLabGroup(ctx, ref.Group)
		require.NoError(t, observeErr)
		return o.ServiceReleaseCertified
	})
}

func TestMonitoringAndReservations(t *testing.T) {
	s, client := connect(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	id := uuid.Must(uuid.NewV7())
	outcomes, err := client.CreateReservations(ctx, []infraModel.ClusterReservation{{ID: id, From: time.Now(), To: time.Now().Add(time.Hour)}})
	require.NoError(t, err)
	require.True(t, outcomes[0].OK)
	listed, err := client.ListReservations(ctx)
	require.NoError(t, err)
	require.Len(t, listed, 1)

	stream, err := client.Monitoring(ctx, &labpb.MonitoringRequest{Selector: client.MonitoringSelector()})
	require.NoError(t, err)
	first, err := stream.Recv()
	require.NoError(t, err)
	require.True(t, first.GetSnapshot())
	require.NotNil(t, first.GetCapacity())
	require.NotNil(t, first.GetFeatures())
	require.Len(t, first.GetReservations(), 1)

	require.NoError(t, client.DeployLab(ctx, "g1", "lab", infraModel.LabMeta{}, topology()))
	ready := false
	for !ready {
		update, recvErr := stream.Recv()
		require.NoError(t, recvErr)
		require.Greater(t, update.GetSequence(), first.GetSequence())
		for _, l := range update.GetLabs() {
			ready = l.GetStatus().GetReady()
		}
	}
	require.NoError(t, s.Scenario(stub.ScenarioLost))
	for err == nil {
		_, err = stream.Recv()
	}
	require.False(t, errors.Is(err, context.DeadlineExceeded))
}
