package exercise

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// A test run is refused by name when nothing says what a device starts; the tools devices added to the run are
// not the variant's and are left alone.
func TestRequireStartable(t *testing.T) {
	web := exerciseModel.Device{ID: uuid.Must(uuid.NewV7()), Name: "web", Type: exerciseModel.DeviceTypeNode, Image: "x", Bootstrap: exerciseModel.Bootstrap{Script: "true"}}
	own := exerciseModel.Topology{Devices: []exerciseModel.Device{web}}
	err := requireStartable(own, own)
	require.ErrorIs(t, err, exerciseModel.ErrServiceCommandUnknown.Err())

	web.ImageService = &exerciseModel.ImageService{Cmd: []string{"/app"}}
	require.NoError(t, requireStartable(exerciseModel.Topology{Devices: []exerciseModel.Device{web}}, own))

	web.ImageService = nil
	require.NoError(t, requireStartable(exerciseModel.Topology{Devices: []exerciseModel.Device{web}}, exerciseModel.Topology{}))
}
