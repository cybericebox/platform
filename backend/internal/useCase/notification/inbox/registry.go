package inboxUseCase

import (
	"context"
	"fmt"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"

	inboxModel "github.com/cybericebox/platform/backend/internal/model/notification/inbox"
)

// RegistryCredentialAlert is the snapshot of a registry credential the periodic check reports. It names the
// credential (host, repository), never its token.
type RegistryCredentialAlert struct {
	// Key ties the alert to its credential: "platform_push" or "platform_pull".
	Key string
	// Kind is the credential class: platform_push or platform_pull.
	Kind string
	// Label is what the credential is for (registry host and repository).
	Label string
	// Reason is the reason code of the refusal.
	Reason string
	At     time.Time
}

func (a RegistryCredentialAlert) vars() map[string]any {
	return map[string]any{"label": a.Label, "reason": a.Reason}
}

// registryRecipients are the people who can fix the credential: the platform admins.
func (r *RequestRouter) registryRecipients(ctx context.Context) ([]uuid.UUID, inboxModel.RecipientRole, error) {
	admins, err := r.holders(ctx, rights.SettingsEdit)
	if err != nil {
		return nil, "", fmt.Errorf("inbox requests: list platform admins: %w", err)
	}
	return admins, inboxModel.RoleAdmin, nil
}

// RegistryCredentialBroken asks the people who can fix the credential to do it. The check sends it once, on the
// transition to broken.
func (r *RequestRouter) RegistryCredentialBroken(ctx context.Context, a RegistryCredentialAlert) error {
	to, role, err := r.registryRecipients(ctx)
	if err != nil {
		return err
	}
	typ, _ := inboxModel.RegistryCredentialTypes(a.Kind)
	meta := inboxModel.NewMeta(typ, role, inboxModel.RegistryCredentialRef(a.Key)).Raised(a.At)
	return r.fanOut(ctx, to, typ, a.vars(), meta)
}

// RegistryCredentialRestored closes the request and tells the same people the credential works again. The check
// sends it once, on the transition back to ok.
func (r *RequestRouter) RegistryCredentialRestored(ctx context.Context, a RegistryCredentialAlert) error {
	if err := r.resolve(ctx, inboxModel.RegistryCredentialRef(a.Key), inboxModel.ResolutionResolved, uuid.Nil); err != nil {
		return err
	}
	to, role, err := r.registryRecipients(ctx)
	if err != nil {
		return err
	}
	_, typ := inboxModel.RegistryCredentialTypes(a.Kind)
	meta := inboxModel.NewMeta(typ, role, "").Raised(a.At)
	return r.fanOut(ctx, to, typ, a.vars(), meta)
}

// RegistryCredentialClosed closes the request of a credential that no longer exists (removed or replaced
// settings), with no note.
func (r *RequestRouter) RegistryCredentialClosed(ctx context.Context, key string) error {
	return r.resolve(ctx, inboxModel.RegistryCredentialRef(key), inboxModel.ResolutionResolved, uuid.Nil)
}
