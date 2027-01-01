package imageRegistryUseCase

import (
	"context"
	"errors"
	"time"

	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/model/errorJournal"
	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
	inboxUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/inbox"
	"github.com/cybericebox/platform/backend/pkg/ociregistry"
)

// Alert keys of the platform keys.
const (
	keyPlatformPush = "platform_push"
	keyPlatformPull = "platform_pull"
)

// CheckNotifier tells the people who can fix a credential. The check calls it only on a transition: once when a
// credential breaks, once when it works again, and quietly when it ceases to exist. A nil notifier is allowed.
type CheckNotifier interface {
	RegistryCredentialBroken(ctx context.Context, a inboxUseCase.RegistryCredentialAlert) error
	RegistryCredentialRestored(ctx context.Context, a inboxUseCase.RegistryCredentialAlert) error
	RegistryCredentialClosed(ctx context.Context, key string) error
}

// SetCheckNotifier wires the notifier (built after this use case).
func (u *ImageRegistryUseCase) SetCheckNotifier(n CheckNotifier) { u.notifier = n }

type (
	// CheckView is the last check result of a credential as the panels see it: reason codes and times, never a token.
	CheckView struct {
		// State is "ok", "broken" or "" (never checked).
		State string
		// CheckedAt is when State was concluded.
		CheckedAt *time.Time
		// Reason says why a broken credential is broken.
		Reason string
		// AttemptedAt is the last attempt; Failure is why it gave no verdict (it will be retried), "" when it did.
		AttemptedAt *time.Time
		Failure     string
	}
)

func toCheckView(c imageRegistryModel.Check) CheckView {
	v := CheckView{State: string(c.State), Reason: string(c.Reason), Failure: string(c.Failure)}
	if !c.CheckedAt.IsZero() {
		at := c.CheckedAt
		v.CheckedAt = &at
	}
	if !c.AttemptedAt.IsZero() {
		at := c.AttemptedAt
		v.AttemptedAt = &at
	}
	return v
}

// outcomeOf reads a ping error. Only an auth refusal (401/403) is a verdict on the credential; a provider
// error, throttling, a timeout or a network failure says nothing about it and is retried.
func outcomeOf(err error) imageRegistryModel.Outcome {
	switch {
	case err == nil:
		return imageRegistryModel.Working()
	case errors.Is(err, errMalformedKey):
		return imageRegistryModel.Refused(imageRegistryModel.ReasonInvalidKey)
	case errors.Is(err, errPasswordTooLong):
		return imageRegistryModel.Refused(imageRegistryModel.ReasonPasswordTooLong)
	case errors.Is(err, ociregistry.ErrUnauthorized):
		return imageRegistryModel.Refused(imageRegistryModel.ReasonUnauthorized)
	case errors.Is(err, ociregistry.ErrNotFound):
		// a missing repository is a permanent configuration fault, not a passing trouble
		return imageRegistryModel.Refused(imageRegistryModel.ReasonNotFound)
	}
	return imageRegistryModel.Inconclusive(ReasonOf(err))
}

// errPasswordTooLong: the key works, but no laboratory takes the password the registry gives for it.
var errPasswordTooLong = errors.New("the password of the registry is longer than a laboratory takes")

// try proves a key under the per-call timeout: it signs in anew and runs one call of the client. forLabs says that the
// labs pull with this key.
func (u *ImageRegistryUseCase) try(ctx context.Context, key imageRegistryModel.Key, forLabs bool, call func(*ociregistry.Client, context.Context) error) imageRegistryModel.Outcome {
	ctx, cancel := context.WithTimeout(ctx, u.callTimeout)
	defer cancel()
	client, login, err := u.client(ctx, key, true)
	if err == nil {
		err = call(client, ctx)
	}
	if err == nil && forLabs && len(login.password) > imageRegistryModel.MaxPullPasswordBytes {
		err = errPasswordTooLong
	}
	return outcomeOf(err)
}

// notify sends the alert of a transition. A failure is logged, never raised: the new state is already stored.
func (u *ImageRegistryUseCase) notify(ctx context.Context, t imageRegistryModel.Transition, a inboxUseCase.RegistryCredentialAlert) {
	if u.notifier == nil || t == imageRegistryModel.TransitionNone {
		return
	}
	var err error
	if t == imageRegistryModel.TransitionBroke {
		err = u.notifier.RegistryCredentialBroken(ctx, a)
	} else {
		err = u.notifier.RegistryCredentialRestored(ctx, a)
	}
	if err != nil {
		log.Warn().Err(err).Str("credential", a.Key).Msg("Failed to notify about the registry credential check")
	}
}

func (u *ImageRegistryUseCase) closeAlert(ctx context.Context, key string) {
	if u.notifier == nil {
		return
	}
	if err := u.notifier.RegistryCredentialClosed(ctx, key); err != nil {
		log.Warn().Err(err).Str("credential", key).Msg("Failed to close the registry credential alert")
	}
}

// CheckPlatformRegistry checks the write key (Ping) and the read key (PingPull) now, stores the results and tells the
// platform admins about a change. Not configured: ErrRegistryNotConfigured.
func (u *ImageRegistryUseCase) CheckPlatformRegistry(ctx context.Context) (SettingsView, error) {
	if !u.settings.Configured() {
		return SettingsView{}, imageRegistryModel.ErrRegistryNotConfigured.Err()
	}
	prev, err := u.checks(ctx)
	if err != nil {
		return SettingsView{}, err
	}
	return u.view(u.checkPlatform(ctx, prev)), nil
}

// checkPlatform runs the check of both keys and returns the new results (the previous ones when they could not be
// stored).
func (u *ImageRegistryUseCase) checkPlatform(ctx context.Context, prev imageRegistryModel.Checks) imageRegistryModel.Checks {
	now, s := u.now(), u.settings
	next := prev
	pushT := next.Push.Apply(u.try(ctx, s.PushKey, !s.PullKey.Set(), (*ociregistry.Client).Ping), now)
	var pullT imageRegistryModel.Transition
	if s.PullKey.Set() {
		pullT = next.Pull.Apply(u.try(ctx, s.PullKey, true, (*ociregistry.Client).PingPull), now)
	} else {
		// the write key reads: there is nothing separate to check
		next.Pull = imageRegistryModel.Check{}
	}
	if err := u.records.SaveChecks(ctx, next); err != nil {
		log.Warn().Err(err).Msg("Failed to store the image registry check results")
		return prev
	}
	u.tell(ctx, keyPlatformPush, pushT, prev.Push, next.Push)
	u.tell(ctx, keyPlatformPull, pullT, prev.Pull, next.Pull)
	return next
}

// tell passes the result of one key on: a refused key goes to the error journal (one group per key and reason), a change
// to the people who can fix it, and an alert of a key whose earlier state is not known (another registry was set, or the
// key was removed) is closed without a word.
func (u *ImageRegistryUseCase) tell(ctx context.Context, key string, t imageRegistryModel.Transition, prev, next imageRegistryModel.Check) {
	label := u.settings.Reference()
	if next.State == imageRegistryModel.CheckBroken && next.Failure == "" {
		log.Error().Str("credential", key).Str("registry", label).Str("reason", string(next.Reason)).Msg("The image registry key does not work")
		errorJournal.Report(errorJournal.Event{
			Kind: errorJournal.KindImageRegistry, Source: "image-registry/" + key,
			Message: "The image registry key does not work: " + string(next.Reason), Key: key + ":" + string(next.Reason),
			Details: map[string]string{"registry": label, "reason": string(next.Reason)}, At: next.AttemptedAt,
		})
	}
	if t == imageRegistryModel.TransitionNone && next.State != imageRegistryModel.CheckBroken && next.State != prev.State {
		u.closeAlert(ctx, key)
	}
	u.notify(ctx, t, inboxUseCase.RegistryCredentialAlert{Key: key, Kind: key, Label: label, Reason: string(next.Reason), At: next.AttemptedAt})
}

// RunRegistryChecks is the periodic pass over the platform keys, also run when the server starts. It is cheap
// (authentication only, no image is read). With no registry set it drops the results and the alerts of the earlier one.
func (u *ImageRegistryUseCase) RunRegistryChecks(ctx context.Context) error {
	if !u.settings.Configured() {
		had, err := u.records.DeleteChecks(ctx)
		if err != nil {
			log.Warn().Err(err).Msg("Failed to drop the results of the image registry check")
		}
		if had {
			u.closeAlert(ctx, keyPlatformPush)
			u.closeAlert(ctx, keyPlatformPull)
		}
		return nil
	}
	prev, err := u.checks(ctx)
	if err != nil {
		log.Warn().Err(err).Msg("Failed to load the results of the image registry check")
		return nil
	}
	u.checkPlatform(ctx, prev)
	return nil
}
