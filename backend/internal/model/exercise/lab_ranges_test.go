package exerciseModel_test

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

func TestOwnAddressIsJudgedByTheRangeOfTheLaboratory(t *testing.T) {
	require.Equal(t, exerciseModel.PlatformAddressRange, exerciseModel.LabRanges(nil)[0])
	require.Equal(t, exerciseModel.PlatformAddressRange, exerciseModel.LabRanges([]string{"nonsense"})[0])

	version := exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{{Topology: exerciseModel.Topology{Devices: []exerciseModel.Device{{
		ID: uuid.Must(uuid.NewV7()), Name: "web", Type: exerciseModel.DeviceTypeNode,
		Interfaces: []exerciseModel.Interface{{Name: "eth0", IP: exerciseModel.IPConfig{Type: exerciseModel.IPConfigTypeStatic, Addresses: []string{"172.20.0.5/24"}}}},
	}}}}}}
	count := func(reported ...string) (n int) {
		for name, warning := range version.Warnings(exerciseModel.LabRanges(reported)...) {
			require.Error(t, warning)
			if name == exerciseModel.WarnOwnAddressInPlatformRange {
				n++
			}
		}
		return n
	}
	require.Zero(t, count())
	require.Equal(t, 1, count("172.16.0.0/12"))
}
