package labagent

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	infraModel "github.com/cybericebox/platform/backend/internal/model/infrastructure"
)

func TestStartOrderReachesTheLabByNames(t *testing.T) {
	web, db := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	topology := exerciseModel.Topology{Devices: []exerciseModel.Device{
		{ID: web, Name: "web", Type: exerciseModel.DeviceTypeNode, Image: "nginx:1", StartAfter: []uuid.UUID{db}},
		{ID: db, Name: "db", Type: exerciseModel.DeviceTypeNode, Image: "redis:7"},
	}}
	build, err := BuildLabFor(topology, nil, false)
	require.NoError(t, err)
	require.Contains(t, string(build.SpecJSON), `"startAfter":["db"]`)

	needs := exerciseModel.NeedsOf(topology, nil)
	require.Equal(t, 1, needs.StartOrder)
	require.ErrorIs(t, infraModel.AgentFeatures{}.RequireLabOptions(needs), exerciseModel.ErrLabOptionUnavailable.Err())
	require.NoError(t, infraModel.AgentFeatures{StartOrder: &infraModel.StartOrderFeature{Enabled: true, MaxDependencies: 8}}.RequireLabOptions(needs))
}
