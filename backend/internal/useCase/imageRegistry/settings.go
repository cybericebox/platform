package imageRegistryUseCase

import (
	"context"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
)

// SettingsView is what the platform panel sees: where the images are and whether the keys work. It never carries a key,
// only whether there is a separate one for reading.
type SettingsView struct {
	Configured bool
	Provider   string
	Repository string
	PullKeySet bool
	// PushCheck and PullCheck are the last results of the check of the keys (PullCheck is empty without a read key: the
	// write key reads).
	PushCheck, PullCheck CheckView
}

func (u *ImageRegistryUseCase) view(checks imageRegistryModel.Checks) SettingsView {
	return SettingsView{
		Configured: true,
		Provider:   string(u.settings.Provider),
		Repository: u.settings.Repository,
		PullKeySet: u.settings.PullKey.Set(),
		PushCheck:  toCheckView(checks.Push),
		PullCheck:  toCheckView(checks.Pull),
	}
}

// GetImageRegistrySettings returns the registry the server is set to, with the last results of checking its keys.
func (u *ImageRegistryUseCase) GetImageRegistrySettings(ctx context.Context) (SettingsView, error) {
	if !u.settings.Configured() {
		return SettingsView{}, nil
	}
	checks, err := u.checks(ctx)
	if err != nil {
		return SettingsView{}, err
	}
	return u.view(checks), nil
}

// checks reads the last results of the registry in use; results of another repository are not its own.
func (u *ImageRegistryUseCase) checks(ctx context.Context) (imageRegistryModel.Checks, error) {
	c, err := u.records.GetChecks(ctx)
	if err != nil && !repositoryTools.IsObjectNotFoundError(err) {
		return imageRegistryModel.Checks{}, model.ErrPlatform.WithError(err).WithMessage("Failed to load the results of the image registry check").Err()
	}
	if err != nil || c.Registry != u.settings.Reference() {
		return imageRegistryModel.Checks{Registry: u.settings.Reference()}, nil
	}
	return c, nil
}
