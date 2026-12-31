package exercise

import (
	"context"
	"errors"

	"github.com/gofrs/uuid"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	infraModel "github.com/cybericebox/platform/backend/internal/model/infrastructure"
	imageRegistryUseCase "github.com/cybericebox/platform/backend/internal/useCase/imageRegistry"
)

// IImageAccess checks a lab's images right before its deploy and gives the
// topology to send (platform references rewritten) with exactly the pull
// credentials it needs (satisfied by imageRegistryUseCase.ImageRegistryUseCase).
type IImageAccess interface {
	PrepareDeployImages(ctx context.Context, topo exerciseModel.Topology) (imageRegistryUseCase.DeployImages, error)
}

// imageServiceReader is the optional part of the image registry that gives the start configuration of images, reading and
// storing that of an external image the first time it is asked for.
type imageServiceReader interface {
	ResolveImageServices(ctx context.Context, images []string) []imageRegistryUseCase.ImageServiceInfo
}

// requireServiceUsersKnown is the publish gate of the service user: a device that is started through the launcher (a
// bootstrap list, a command or arguments) runs as the user its image declares. The platform knows it for a platform image
// (stored when it was uploaded) and reads it for an image by reference to an external registry, from its manifest and config
// blob without a layer, at this moment, so a deploy never needs the registry. An image that cannot be read (the registry does
// not answer or refuses, a private image without a credential, a user that differs between linux/amd64 and linux/arm64)
// cannot be published with such a device: the platform does not guess the user. Drafts are not checked. The error names the
// variant, the device, field "image" and the reason. Skipped without an image registry that can tell (narrow constructions).
func (u *ExerciseUseCase) requireServiceUsersKnown(ctx context.Context, exerciseID uuid.UUID, variants []exerciseModel.Variant) error {
	reader, ok := u.images.(imageServiceReader)
	if !ok {
		return nil
	}
	var images []string
	for _, variant := range variants {
		for _, device := range variant.Topology.Devices {
			if device.NeedsServiceCommand() && device.Image != "" {
				images = append(images, device.Image)
			}
		}
	}
	if len(images) == 0 {
		return nil
	}
	configs := map[string]*exerciseModel.ImageService{}
	reasons := map[string]string{}
	for _, info := range reader.ResolveImageServices(ctx, images) {
		if info.Known {
			service := info.Service
			configs[info.Image] = &service
		} else {
			reasons[info.Image] = info.Reason
		}
	}
	for position, variant := range variants {
		for _, device := range variant.Topology.Devices {
			if !device.NeedsServiceCommand() || device.Image == "" {
				continue
			}
			started := device
			started.ImageService = configs[device.Image]
			if _, err := started.LabService(); started.ImageService != nil && errors.Is(err, exerciseModel.ErrServiceCommandUnknown.Err()) {
				return exerciseModel.InVariant(err, position+1)
			}
			if _, known := device.ResolveServiceUser(configs[device.Image]); !known {
				failure := exerciseModel.ErrServiceUserUnknown.WithPublicContext("variant", position+1).
					WithPublicContext("device", device.Name).WithPublicContext("field", "image")
				if reason := reasons[device.Image]; reason != "" {
					failure = failure.WithPublicContext("reason", reason)
				}
				return failure.Err()
			}
		}
	}
	return nil
}

// requireDiskImages is the publish gate of a vm device's image: it carries a disk, so an image whose configuration
// declares a program to start is an application image picked by mistake. Only the configuration is read, never the
// layers: an image that cannot be read, or an application image that declares nothing, is found out when the lab starts.
func (u *ExerciseUseCase) requireDiskImages(ctx context.Context, exerciseID uuid.UUID, variants []exerciseModel.Variant) error {
	reader, ok := u.images.(imageServiceReader)
	if !ok {
		return nil
	}
	var images []string
	for _, variant := range variants {
		for _, device := range variant.Topology.Devices {
			if device.IsVM() && device.Image != "" {
				images = append(images, device.Image)
			}
		}
	}
	if len(images) == 0 {
		return nil
	}
	applications := map[string]bool{}
	for _, info := range reader.ResolveImageServices(ctx, images) {
		applications[info.Image] = info.Known && (len(info.Service.Entrypoint) > 0 || len(info.Service.Cmd) > 0)
	}
	for position, variant := range variants {
		for _, device := range variant.Topology.Devices {
			if device.IsVM() && applications[device.Image] {
				return exerciseModel.ErrDeviceRuntimeInvalid.WithPublicContext("variant", position+1).
					WithPublicContext("device", device.Name).WithPublicContext("field", "image").
					WithPublicContext("reason", exerciseModel.ReasonNotADisk).Err()
			}
		}
	}
	return nil
}

// SetImageAccess wires the image registry; nil (narrow constructions) deploys
// the topology as stored, without checks or credentials.
func (u *ExerciseUseCase) SetImageAccess(a IImageAccess) { u.images = a }

// learnImageServices reads, once, what the images of an author's test run start: a draft never passed the publish
// gate that stores it. A registry that does not answer leaves the device to the refusal of requireStartable.
func (u *ExerciseUseCase) learnImageServices(ctx context.Context, topo exerciseModel.Topology) {
	reader, ok := u.images.(imageServiceReader)
	if !ok {
		return
	}
	var images []string
	for _, device := range topo.Devices {
		if device.NeedsServiceCommand() && device.Image != "" {
			images = append(images, device.Image)
		}
	}
	if len(images) > 0 {
		reader.ResolveImageServices(ctx, images)
	}
}

// requireStartable refuses the devices of the variant that need a service command nothing gives. prepared is the
// topology with what is known of the images; own names the devices that are the variant's.
func requireStartable(prepared, own exerciseModel.Topology) error {
	names := map[uuid.UUID]bool{}
	for _, device := range own.Devices {
		names[device.ID] = true
	}
	for _, device := range prepared.Devices {
		if !names[device.ID] {
			continue
		}
		if _, err := device.LabService(); err != nil {
			return err
		}
	}
	return nil
}

// prepareLabImages checks the images of a test or preview lab before anything is created. An unavailable image
// returns ErrImagesUnavailable as it is.
func (u *ExerciseUseCase) prepareLabImages(ctx context.Context, topo exerciseModel.Topology) (exerciseModel.Topology, []infraModel.RegistryCredential, error) {
	if u.images == nil {
		return topo, nil, nil
	}
	prepared, err := u.images.PrepareDeployImages(ctx, topo)
	if err != nil {
		return exerciseModel.Topology{}, nil, err
	}
	return prepared.Topology, prepared.Credentials, nil
}
