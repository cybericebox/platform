package imageRegistryUseCase

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/cybericebox/platform/backend/internal/model"
	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
	inboxUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/inbox"
	appErr "github.com/cybericebox/platform/backend/pkg/err"
	"github.com/cybericebox/platform/backend/pkg/ociregistry"
)

type (
	// SettingsView is what the platform panel sees. It never carries a token,
	// only whether one is stored.
	SettingsView struct {
		Configured   bool
		Provider     string
		Account      string
		Repository   string
		PushTokenSet bool
		PullTokenSet bool
		// SecretsKeyMissing: PLATFORM_SECRETS_KEY is unset, so stored tokens
		// cannot be opened and new ones cannot be saved.
		SecretsKeyMissing bool
		UpdatedAt         *time.Time
		// PushCheck and PullCheck are the last results of the periodic credential check (PullCheck is empty
		// without a pull token: the push token pulls).
		PushCheck, PullCheck CheckView
	}

	// SaveSettingsInput: an empty token keeps the stored one (when the provider
	// and account stay the same); ClearPullToken removes the pull token. For Google the repository opens with the
	// registry host, the account is always _json_key and a token is the JSON key of a service account. Amazon is the
	// same with the account AWS and "<access key id>:<secret access key>".
	SaveSettingsInput struct {
		Provider, Account, Repository string
		PushToken, PullToken          string
		ClearPullToken                bool
	}

	// ListRepositoriesInput: an empty Token uses the stored push token when the
	// provider and account are the saved ones.
	ListRepositoriesInput struct {
		Provider, Account, Token string
	}
)

// toView reports a token as set only when it can be opened (cipher present,
// ciphertext opens), so the panel never claims a token the platform cannot use.
func (u *ImageRegistryUseCase) toView(s imageRegistryModel.Settings, found bool) SettingsView {
	if !found {
		return SettingsView{SecretsKeyMissing: u.cipher == nil}
	}
	at := s.UpdatedAt
	pushSet := u.open(s.PushTokenCiphertext, PushContext) != ""
	return SettingsView{
		Configured:        s.Configured() && pushSet,
		Provider:          string(s.Provider),
		Account:           s.Account,
		Repository:        s.Repository,
		PushTokenSet:      pushSet,
		PullTokenSet:      u.open(s.PullTokenCiphertext, PullContext) != "",
		SecretsKeyMissing: u.cipher == nil,
		UpdatedAt:         &at,
		PushCheck:         toCheckView(s.PushCheck),
		PullCheck:         toCheckView(s.PullCheck),
	}
}

// GetImageRegistrySettings returns the saved settings without tokens; none saved: not configured.
func (u *ImageRegistryUseCase) GetImageRegistrySettings(ctx context.Context) (SettingsView, error) {
	s, found, err := u.load(ctx)
	if err != nil {
		return SettingsView{}, err
	}
	return u.toView(s, found), nil
}

// SaveImageRegistrySettings validates the settings, proves the push token may push to the
// repository (and the pull token may pull) and stores them with the tokens
// sealed. Nothing is stored when a check fails.
func (u *ImageRegistryUseCase) SaveImageRegistrySettings(ctx context.Context, in SaveSettingsInput) (SettingsView, error) {
	if u.cipher == nil {
		return SettingsView{}, imageRegistryModel.ErrSecretsKeyMissing.Err()
	}
	if in.PullToken != "" && in.ClearPullToken {
		return SettingsView{}, imageRegistryModel.ErrConflictingPullToken.Err()
	}
	now := u.now()
	next, err := imageRegistryModel.NewSettings(in.Provider, in.Account, in.Repository, now)
	if err != nil {
		return SettingsView{}, err
	}
	if in.PushToken, err = newToken(next.Provider, in.PushToken, pushTokenName); err != nil {
		return SettingsView{}, err
	}
	if in.PullToken, err = newToken(next.Provider, in.PullToken, pullTokenName); err != nil {
		return SettingsView{}, err
	}
	prev, found, err := u.load(ctx)
	if err != nil {
		return SettingsView{}, err
	}
	sameAccount := found && prev.SameAccount(next.Provider, next.Account)

	push, err := u.pushToken(prev, sameAccount, in.PushToken)
	if err != nil {
		return SettingsView{}, err
	}
	if err := u.pingWith(next, push, (*ociregistry.Client).Ping)(ctx); err != nil {
		return SettingsView{}, Unavailable(err, "push")
	}
	// The pull token to verify: the new one, else the kept one (it must still
	// read the possibly new repository). A kept one that no longer opens is dropped.
	pull, dropKeptPull := in.PullToken, false
	if pull == "" && !in.ClearPullToken && sameAccount && prev.PullTokenCiphertext != "" {
		pull = u.open(prev.PullTokenCiphertext, PullContext)
		dropKeptPull = pull == ""
	}
	if pull != "" {
		if err := u.pingWith(next, pull, (*ociregistry.Client).PingPull)(ctx); err != nil {
			return SettingsView{}, Unavailable(err, "pull")
		}
	}
	// what a lab will pull with (made by the pings just now) must be something the laboratory takes
	pulling := pull
	if pulling == "" {
		pulling = push
	}
	if l, err := u.login(ctx, next.Provider, next.Repository, next.Account, pulling, false); err != nil {
		return SettingsView{}, Unavailable(err, "")
	} else if next.Provider == imageRegistryModel.ProviderAmazon && len(l.password) > imageRegistryModel.MaxPullPasswordBytes {
		return SettingsView{}, imageRegistryModel.ErrPullPasswordTooLong.Err()
	}

	if sameAccount {
		next.SetTokens(prev.PushTokenCiphertext, prev.PullTokenCiphertext, now)
	}
	var pushCT, pullCT string
	if in.PushToken != "" {
		if pushCT, err = u.seal(in.PushToken, PushContext); err != nil {
			return SettingsView{}, err
		}
	}
	if in.PullToken != "" {
		if pullCT, err = u.seal(in.PullToken, PullContext); err != nil {
			return SettingsView{}, err
		}
	}
	next.SetTokens(pushCT, pullCT, now)
	if in.ClearPullToken || dropKeptPull {
		next.ClearPullToken(now)
	}

	// both tokens were just proven by the pings above
	next.Verified(pull != "", now)
	if err := u.settings.Save(ctx, next); err != nil {
		return SettingsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to save the image registry settings").Err()
	}
	if found {
		u.settled(ctx, prev, next, now)
	}
	return u.toView(next, true), nil
}

// ListImageRegistryRepositories lists the repositories the token can see on the provider,
// for the admin to pick one.
func (u *ImageRegistryUseCase) ListImageRegistryRepositories(ctx context.Context, in ListRepositoriesInput) ([]string, error) {
	p := imageRegistryModel.Provider(strings.TrimSpace(in.Provider))
	account := strings.TrimSpace(in.Account)
	adapter := u.adapter(p)
	if !p.ListsRepositories() || account == "" || adapter == nil {
		return nil, imageRegistryModel.ErrInvalidRepositoryListing.Err()
	}
	var prev imageRegistryModel.Settings
	found := false
	if in.Token == "" {
		var err error
		if prev, found, err = u.load(ctx); err != nil {
			return nil, err
		}
	}
	token, err := u.pushToken(prev, found && prev.SameAccount(p, account), in.Token)
	if err != nil {
		return nil, err
	}
	repos, err := adapter.ListRepositories(ctx, account, token)
	if err != nil {
		return nil, Unavailable(err, "")
	}
	if repos == nil {
		repos = []string{}
	}
	return repos, nil
}

// ClearImageRegistrySettings removes the settings and the stored tokens.
func (u *ImageRegistryUseCase) ClearImageRegistrySettings(ctx context.Context) error {
	if err := u.settings.Delete(ctx); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to clear the image registry settings").Err()
	}
	u.closeAlert(ctx, keyPlatformPush)
	u.closeAlert(ctx, keyPlatformPull)
	return nil
}

// settled tells about the credentials a save has fixed: a token that was broken and has just been proven works
// again; a pull token that was broken and is now removed leaves its alert closed without a note.
func (u *ImageRegistryUseCase) settled(ctx context.Context, prev, next imageRegistryModel.Settings, now time.Time) {
	label := next.Provider.Reference(next.Repository)
	alert := func(key string) inboxUseCase.RegistryCredentialAlert {
		return inboxUseCase.RegistryCredentialAlert{Key: key, Kind: key, Label: label, At: now}
	}
	if prev.PushCheck.State == imageRegistryModel.CheckBroken {
		u.notify(ctx, imageRegistryModel.TransitionRestored, alert(keyPlatformPush))
	}
	if prev.PullCheck.State == imageRegistryModel.CheckBroken {
		if next.PullCheck.State == imageRegistryModel.CheckOK {
			u.notify(ctx, imageRegistryModel.TransitionRestored, alert(keyPlatformPull))
		} else {
			u.closeAlert(ctx, keyPlatformPull)
		}
	}
}

// newToken is a typed token as the provider needs it ("" stays ""); a refusal names which token it was.
func newToken(p imageRegistryModel.Provider, token, name string) (string, error) {
	if token == "" {
		return "", nil
	}
	token, err := p.NormalizeToken(token)
	var refused appErr.ErrorCreator
	if errors.As(err, &refused) {
		return "", refused.WithPublicContext(imageRegistryModel.ContextToken, name).Err()
	}
	return token, err
}

// pushToken is the token to use: the given one, else the stored push token of
// the same provider account; none: ErrPushTokenRequired.
func (u *ImageRegistryUseCase) pushToken(prev imageRegistryModel.Settings, sameAccount bool, given string) (string, error) {
	if given != "" {
		return given, nil
	}
	if sameAccount {
		if t := u.open(prev.PushTokenCiphertext, PushContext); t != "" {
			return t, nil
		}
	}
	return "", imageRegistryModel.ErrPushTokenRequired.Err()
}
