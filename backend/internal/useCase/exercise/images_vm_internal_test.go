package exercise

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	imageRegistryUseCase "github.com/cybericebox/platform/backend/internal/useCase/imageRegistry"
)

// imageConfigs answers with the stored start configuration of each image; every other call of the registry is unused.
type imageConfigs struct {
	IImageAccess
	services map[string]exerciseModel.ImageService
}

func (imageConfigs) ExerciseImageScope(context.Context, uuid.UUID) (imageRegistryUseCase.Scope, error) {
	return imageRegistryUseCase.Scope{}, nil
}

func (c imageConfigs) ResolveImageServices(_ context.Context, _ imageRegistryUseCase.Scope, images []string) []imageRegistryUseCase.ImageServiceInfo {
	out := make([]imageRegistryUseCase.ImageServiceInfo, 0, len(images))
	for _, image := range images {
		service, known := c.services[image]
		out = append(out, imageRegistryUseCase.ImageServiceInfo{Image: image, Known: known, Service: service})
	}
	return out
}

// An image that declares a program to start is an application image, not a disk. One that declares nothing, or cannot be
// read, is left to the laboratory.
func TestRequireDiskImages(t *testing.T) {
	u := &ExerciseUseCase{images: imageConfigs{services: map[string]exerciseModel.ImageService{
		"disk": {}, "entry": {Entrypoint: []string{"/app"}}, "cmd": {Cmd: []string{"sh"}},
	}}}
	variants := func(profile exerciseModel.NodeProfile, image string) []exerciseModel.Variant {
		return []exerciseModel.Variant{{Topology: exerciseModel.Topology{Devices: []exerciseModel.Device{
			{Name: "pc", Type: exerciseModel.DeviceTypeNode, Profile: profile, Image: image},
		}}}}
	}
	for _, image := range []string{"disk", "unreadable"} {
		require.NoError(t, u.requireDiskImages(context.Background(), uuid.Nil, variants(exerciseModel.NodeProfileVM, image)), image)
	}
	for _, image := range []string{"entry", "cmd"} {
		require.ErrorIs(t, u.requireDiskImages(context.Background(), uuid.Nil, variants(exerciseModel.NodeProfileVM, image)), exerciseModel.ErrDeviceRuntimeInvalid.Err(), image)
	}
	require.NoError(t, u.requireDiskImages(context.Background(), uuid.Nil, variants(exerciseModel.NodeProfileContainer, "entry")))
}
