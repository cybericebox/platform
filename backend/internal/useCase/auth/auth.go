package auth

import (
	"context"
	"io"
	"reflect"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/draftKeyRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventSignInRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/googleLinkTicketRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/passkeyRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/secondFactorRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/sessionRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/tablePrefsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/temporalCodeRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userExportRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	dispatchModel "github.com/cybericebox/platform/backend/internal/model/notification/dispatch"
	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	temporalCodeModel "github.com/cybericebox/platform/backend/internal/model/temporalCode"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/session"
	accessUseCase "github.com/cybericebox/platform/backend/internal/useCase/access"
	appError "github.com/cybericebox/platform/backend/pkg/err"
	"github.com/cybericebox/platform/backend/pkg/oauth"
	"github.com/cybericebox/platform/backend/pkg/password"
	"github.com/cybericebox/platform/backend/pkg/secret"
)

// IRepository is the narrow data port: the User, Session and TemporalCode repos'
// query slices, so the use case holds no postgres.* types. The gomock Querier and
// the real Queries both satisfy it structurally.
type IRepository interface {
	userRepo.Queries
	sessionRepo.Queries
	temporalCodeRepo.Queries
	passkeyRepo.Queries
	secondFactorRepo.Queries
	userExportRepo.Queries
	tablePrefsRepo.Queries
	draftKeyRepo.Queries
	googleLinkTicketRepo.Queries
	eventSignInRepo.Queries
	LockFullAccess(context.Context) error
	PermanentFullAccessExists(context.Context) (bool, error)
	RemoveAccountAccess(context.Context, postgres.RemoveAccountAccessParams) error
	DeleteFileReferences(context.Context, postgres.DeleteFileReferencesParams) (int64, error)
}

// ITokenClient is the crypto port (satisfied by *token.Client).
type ITokenClient interface {
	ISetupTokenSigner
}

// IPasswordClient is the password port (satisfied by *password.Client).
type IPasswordClient interface {
	Matches(plaintext, hashed string) (bool, error)
	Hash(plaintext string) (string, error)
	CheckPasswordComplexity(password string) error
	Complexity() password.ComplexityConfig
}

// INotifier is the dispatch port (satisfied by the aggregate *NotificationDispatcher).
type INotifier interface {
	Notify(ctx context.Context, userID uuid.UUID, n notificationTypes.NotificationPayload, opts ...dispatchModel.NotifyOption) error
}

// IOAuthClient is the OAuth port (satisfied by *oauth.Client).
type IOAuthClient interface {
	GetGoogleLoginURL(redirect, loginHint string) (loginURL, state string, err error)
	GetGoogleUser(ctx context.Context, code, state string) (*oauth.GoogleUser, string, error)
}

// IStorageClient is the object-store port used ONLY for the legacy avatar
// path: reading (and best-effort cleaning up) pre-migration avatars that were
// written directly to the "avatars/<userID>" key, before avatars moved onto
// the shared media service. New avatar writes never use this port.
type IStorageClient interface {
	Get(ctx context.Context, key string) (io.ReadCloser, string, error)
	Remove(ctx context.Context, key string) error
}

// IAvatarStorage is the narrow media-service port avatar operations need:
// store the sniffed image as a media file, stream it back by ID, and manage
// the "current avatar" reference for a user. Declared here (rather than
// importing the media use case package) to keep useCase/auth free of a
// useCase/media import; satisfied structurally by *mediaUseCase.MediaUseCase,
// wired together in useCase/useCase.go where both use cases are constructed.
type IAvatarStorage interface {
	UploadFile(ctx context.Context, name, contentType string, r io.Reader, createdBy uuid.UUID) (mediaModel.File, error)
	StreamFile(ctx context.Context, id uuid.UUID) (io.ReadCloser, mediaModel.File, error)
	ReplaceReferences(ctx context.Context, refType string, refID uuid.UUID, fileIDs []uuid.UUID) error
	GetReferences(ctx context.Context, refType string, refID uuid.UUID) ([]uuid.UUID, error)
}

type AuthUseCase struct {
	accounts AccountRule
	holders  holderReader
	sessions *sessionRepo.Repository
	// entryCodes and entryKeys are the sign-in by the entry code of an event.
	entryCodes *eventSignInRepo.Repository
	entryKeys  authModel.EntryCodeKeys
	users      *userRepo.Repository
	codes      *temporalCodeRepo.Repository
	passkeys   *passkeyRepo.Repository
	factors    *secondFactorRepo.Repository
	// factorCipher seals the authenticator secrets at rest; nil when PLATFORM_SECRETS_KEY is unset.
	factorCipher *secret.Cipher
	// factorJournal records the second-factor events (the log until the grant journal lands).
	factorJournal IFactorJournal
	// factorUnit gives the factor changes their transaction (nil: none, isolated tests).
	factorUnit postgres.IUnitOfWorker[IRepository]
	exports    *userExportRepo.Repository
	tablePrefs *tablePrefsRepo.Repository
	draftKeys  *draftKeyRepo.Repository
	// draftCipher seals the draft keys at rest; nil when PLATFORM_SECRETS_KEY is unset.
	draftCipher *secret.Cipher
	// webauthn is the relying party of passkey sign-in; nil when the hosts do not allow one.
	webauthn           *webauthn.WebAuthn
	googleTickets      *googleLinkTicketRepo.Repository
	token              ITokenClient
	password           IPasswordClient
	notifier           INotifier
	oauth              IOAuthClient
	oauthConfigured    bool
	storage            IStorageClient
	storageConfigured  bool
	avatar             IAvatarStorage
	cfg                config.AuthConfig
	rt                 *session.Runtime
	inboxRequests      IInboxRequests         // nil until wired
	staffInvitations   StaffInvitationClaimer // nil until wired
	headedEvents       func(ctx context.Context, userID uuid.UUID) ([]string, error)
	limits             *authLimits
	attempts           attemptCoalescer
	attemptAsync       func(func())
	background         func(func())
	delivery           *authDeliveryQueue
	pendingRevocations *[]sessionRepo.Revoked
	setupTokens        *SetupTokenStore
	// superAdminMu serializes the operations that can take a super_admin out of
	// service (demote, block, delete): the "last one" check and its write are one decision.
	// In process: with several replicas the window is the length of one request.
	superAdminMu sync.Mutex
}

// IInboxRequests withdraws a removed account's undecided applications for
// every Event manager (satisfied by inbox.RequestRouter).
type IInboxRequests interface {
	UserDeleted(ctx context.Context, userID uuid.UUID) error
}

// StaffInvitationClaimer turns the staff invitations of a signed-in person's address into grants (the event staff page).
type StaffInvitationClaimer interface {
	ClaimInvitations(ctx context.Context, userID uuid.UUID) error
}

// SetStaffInvitations wires the claim of staff invitations that runs when a person signs in.
func (u *AuthUseCase) SetStaffInvitations(c StaffInvitationClaimer) { u.staffInvitations = c }

// SetHeadedEvents wires the names of the events that are not archived whose head a person is: such an account is not
// removed (the database holds the same rule).
func (u *AuthUseCase) SetHeadedEvents(f func(ctx context.Context, userID uuid.UUID) ([]string, error)) {
	u.headedEvents = f
}

// requireNoHeadedEvents refuses with the given error, naming the events in its context.
func (u *AuthUseCase) requireNoHeadedEvents(ctx context.Context, userID uuid.UUID, refusal appError.ErrorCreator) error {
	if u.headedEvents == nil {
		return nil
	}
	names, err := u.headedEvents(ctx, userID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read the events of the head").Err()
	}
	if len(names) == 0 {
		return nil
	}
	return refusal.WithPublicContext("events", strings.Join(names, ", ")).Err()
}

// claimStaffInvitations runs the claim of the invitations of the signed-in person's address. A failure never fails the
// sign-in; the next sign-in tries again.
func (u *AuthUseCase) claimStaffInvitations(ctx context.Context, userID uuid.UUID) {
	if u.staffInvitations == nil {
		return
	}
	if err := u.staffInvitations.ClaimInvitations(ctx, userID); err != nil {
		log.Warn().Err(err).Str("user_id", userID.String()).Msg("Failed to claim the staff invitations of a signed-in person")
	}
}

// SetInboxRequests wires the inbox request router after the dispatcher exists.
func (u *AuthUseCase) SetInboxRequests(requests IInboxRequests) {
	u.inboxRequests = requests
}

type Dependencies struct {
	Repo     IRepository
	Token    ITokenClient
	Password IPasswordClient
	Notifier INotifier
	OAuth    IOAuthClient
	Storage  IStorageClient
	Avatar   IAvatarStorage
	Config   config.AuthConfig
	// Sessions is the cookie codec, the revoked-session set and the last_seen batching of this replica.
	Sessions *session.Runtime
	// Background is an executor seam for isolated auth tests. Production public mail uses the durable delivery queue; nil runs inline.
	Background func(func())
	// AttemptLog runs the write of a sign-in attempt record off the request path (production: a goroutine); nil runs it inline.
	AttemptLog func(func())
	// SetupTokens is shared with the event invitations; nil builds one from Repo and Token.
	SetupTokens *SetupTokenStore
	// Accounts is the rule of what may be done to the account of somebody else; nil refuses all of it.
	Accounts AccountRule
}

// isOAuthConfigured returns true only when deps.OAuth is a non-nil interface
// holding a non-nil concrete value. A plain `deps.OAuth != nil` check is
// insufficient because assigning a typed-nil pointer (e.g. (*oauth.Client)(nil))
// to the IOAuthClient interface yields a non-nil interface that wraps nil —
// calling any method on it would panic. reflect.ValueOf(...).IsNil() detects
// that case so both a true-nil interface and a typed-nil-wrapping interface are
// treated as "not configured".
func isOAuthConfigured(o IOAuthClient) bool {
	if o == nil {
		return false
	}
	v := reflect.ValueOf(o)
	return v.Kind() != reflect.Ptr || !v.IsNil()
}

func NewAuthUseCase(deps Dependencies) *AuthUseCase {
	setupTokens := deps.SetupTokens
	if setupTokens == nil {
		setupTokens = NewSetupTokenStore(deps.Repo, deps.Token)
	}
	uc := &AuthUseCase{
		accounts:          deps.Accounts,
		holders:           deps.Repo,
		setupTokens:       setupTokens,
		sessions:          sessionRepo.New(deps.Repo),
		entryCodes:        eventSignInRepo.New(deps.Repo),
		users:             userRepo.New(deps.Repo),
		codes:             temporalCodeRepo.New(deps.Repo),
		passkeys:          passkeyRepo.New(deps.Repo),
		factors:           secondFactorRepo.New(deps.Repo),
		factorJournal:     logFactorJournal{},
		exports:           userExportRepo.New(deps.Repo),
		tablePrefs:        tablePrefsRepo.New(deps.Repo),
		draftKeys:         draftKeyRepo.New(deps.Repo),
		googleTickets:     googleLinkTicketRepo.New(deps.Repo),
		token:             deps.Token,
		password:          deps.Password,
		notifier:          deps.Notifier,
		oauth:             deps.OAuth,
		oauthConfigured:   isOAuthConfigured(deps.OAuth),
		storage:           deps.Storage,
		storageConfigured: isStorageConfigured(deps.Storage),
		avatar:            deps.Avatar,
		cfg:               deps.Config,
		rt:                deps.Sessions,
		limits:            newAuthLimits(),
		background:        deps.Background,
		attemptAsync:      deps.AttemptLog,
	}
	if rp, err := newWebAuthn(deps.Config.Hosts); err != nil {
		log.Warn().Err(err).Msg("Passkeys are unavailable: the relying party could not be built")
	} else {
		uc.webauthn = rp
	}
	if deps.Sessions != nil && deps.Sessions.Seen != nil {
		deps.Sessions.Seen.SetWriter(uc)
	}
	return uc
}

// isStorageConfigured mirrors isOAuthConfigured: true only for a non-nil
// interface holding a non-nil concrete value (guards against a typed-nil).
func isStorageConfigured(s IStorageClient) bool {
	if s == nil {
		return false
	}
	v := reflect.ValueOf(s)
	return v.Kind() != reflect.Ptr || !v.IsNil()
}

// mutateUser loads the User aggregate, applies a domain mutation, and writes
// the whole entity back in one statement. A read miss and a write miss (the
// row vanished in between) both surface ErrUserNotFound.
func (u *AuthUseCase) mutateUser(ctx context.Context, userID uuid.UUID, mutate func(*userModel.User) error) error {
	_, err := u.mutateUserReturning(ctx, userID, userModel.ErrUserNotFound.Err(), mutate)
	return err
}

// mutateUserReturning is the shared fetch → snapshot → mutate → whole-aggregate
// write path behind the optimistic lock, returning the mutated entity for callers
// that need it afterwards (e.g. to create a session). The snapshot is taken BEFORE
// mutate, so the lock always compares the LOADED updated_at, never the value a
// domain touch just wrote — capturing it after the mutation would never match the
// stored row (zero rows every time). notFound is returned on both the initial read
// miss and the post-write re-read miss, so callers pick ErrUserNotFound (404) or
// the anti-enumeration ErrInvalidToken; a row still present on the re-read is a
// concurrent write → ErrUserModified (409).
func (u *AuthUseCase) mutateUserReturning(
	ctx context.Context,
	userID uuid.UUID,
	notFound error,
	mutate func(*userModel.User) error,
) (userModel.User, error) {
	return mutateUserIn(ctx, u.users, userID, notFound, mutate)
}

// mutateUserIn is mutateUserReturning over the given repository (a transaction's, for the removals).
func mutateUserIn(
	ctx context.Context,
	users *userRepo.Repository,
	userID uuid.UUID,
	notFound error,
	mutate func(*userModel.User) error,
) (userModel.User, error) {
	user, err := users.GetByID(ctx, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return userModel.User{}, notFound
		}
		return userModel.User{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get user").Err()
	}
	expectedUpdatedAt := user.UpdatedAt // optimistic-lock snapshot, before the mutation touches it
	if err = mutate(&user); err != nil {
		return userModel.User{}, err
	}
	if actor, ok := rbac.CurrentUserSessionFromContext(ctx); ok {
		user.UpdatedBy = uuid.NullUUID{UUID: actor.UserID, Valid: true}
	}
	affected, err := users.Update(ctx, user, expectedUpdatedAt)
	if err != nil {
		return userModel.User{}, model.ErrPlatform.WithError(err).WithMessage("Failed to update user").Err()
	}
	if affected == 0 {
		if _, err := users.GetByID(ctx, userID); err != nil {
			return userModel.User{}, notFound
		}
		return userModel.User{}, userModel.ErrUserModified.Err()
	}
	return user, nil
}

// keepingFullAccess runs a change that takes an account out of use in one transaction and refuses it when nobody would
// be left with full access, their own or through a group. Without a unit of work (isolated tests) it only runs the change.
func (u *AuthUseCase) keepingFullAccess(ctx context.Context, change func(ctx context.Context, users *userRepo.Repository, repo IRepository) error) error {
	if u.factorUnit == nil {
		return change(ctx, u.users, nil)
	}
	txCtx, repo, unit, err := u.factorUnit.UnitOfWork(ctx)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to begin the change of the account").Err()
	}
	defer func() { _ = unit.Restore() }()
	if err = accessUseCase.KeepFullAccess(txCtx, repo, func() error { return change(txCtx, userRepo.New(repo), repo) }); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to save the change of the account").Err()
	}
	return nil
}

// mayGiveAccountRole refuses an actor who may not make role the one role of the account: they give it and take away every
// role this removes. The grant tables say what is removed, not the role column of the account.
func (u *AuthUseCase) mayGiveAccountRole(ctx context.Context, users *userRepo.Repository, actorID, userID uuid.UUID, role rbac.Role) error {
	held, err := users.DirectRoles(ctx, userID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read the roles of the user").Err()
	}
	changed := []rbac.Role{}
	for _, key := range held {
		if key != string(role) {
			changed = append(changed, rbac.Role(key))
		}
	}
	if !slices.Contains(held, string(role)) {
		changed = append(changed, role)
	}
	return u.requireMayGive(ctx, actorID, changed...)
}

// setAccountRole writes the role in the transaction of users. It is safe to repeat: only real changes are written and
// journaled.
func setAccountRole(ctx context.Context, users *userRepo.Repository, userID uuid.UUID, role rbac.Role) error {
	if err := users.SetPlatformRole(ctx, userID, role); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to set the role of the user").Err()
	}
	return nil
}

// deleteUserCascade is the single removal path shared by self-service
// DeleteAccount and admin DeleteUser: soft-delete the aggregate (PII scrub),
// then cut sessions and provider links so the freed email and identities can
// be reused. The last-super-admin lockout guard lives HERE — it is an
// invariant of account removal itself, enforced no matter who calls.
// Permission checks stay with the callers.
func (u *AuthUseCase) deleteUserCascade(ctx context.Context, userID uuid.UUID, authorize func(*userModel.User) error) error {
	u.superAdminMu.Lock()
	defer u.superAdminMu.Unlock()
	// Everything the database holds of the account goes in one transaction: a failure leaves the account as it was,
	// and the deletion can simply be asked again.
	var revoked []sessionRepo.Revoked
	if err := u.keepingFullAccess(ctx, func(ctx context.Context, users *userRepo.Repository, repo IRepository) error {
		if _, err := mutateUserIn(ctx, users, userID, userModel.ErrUserNotFound.Err(), func(user *userModel.User) error {
			if authorize != nil {
				if err := authorize(user); err != nil {
					return err
				}
			}
			if err := u.guardLastSuperAdmin(ctx, users, user); err != nil {
				return err
			}
			return user.SoftDelete(time.Now())
		}); err != nil {
			return err
		}
		bound := u.cleanupOn(repo, &revoked)
		if repo != nil {
			actor := userID
			if claims, ok := rbac.CurrentUserSessionFromContext(ctx); ok && claims.UserID != uuid.Nil {
				actor = claims.UserID
			}
			if err := repo.RemoveAccountAccess(ctx, postgres.RemoveAccountAccessParams{ActorID: actor, UserID: userID}); err != nil {
				return model.ErrPlatform.WithError(err).WithMessage("Failed to remove the access of the account").Err()
			}
			if _, err := repo.DeleteFileReferences(ctx, postgres.DeleteFileReferencesParams{RefType: mediaModel.RefTypeUserAvatar, RefID: userID}); err != nil {
				return model.ErrPlatform.WithError(err).WithMessage("Failed to remove the avatar of the account").Err()
			}
		}
		return bound.eraseAccountData(ctx, userID)
	}); err != nil {
		return err
	}
	// Only now, with the deletion saved: the sessions stop answering and what is kept outside the database goes.
	if _, err := u.noted(revoked, nil); err != nil {
		return err
	}
	u.removeAvatars(ctx, userID)
	if u.inboxRequests != nil {
		// Best-effort: the account is already removed.
		if err := u.inboxRequests.UserDeleted(ctx, userID); err != nil {
			log.Error().Err(err).Str("user_id", userID.String()).Msg("Failed to withdraw deleted user's applications")
		}
	}
	return nil
}

// cleanupOn is the use case over the transaction of a deletion; without one, over its own repositories. The sessions it
// revokes are collected, to be announced after the transaction is saved.
func (u *AuthUseCase) cleanupOn(repo IRepository, revoked *[]sessionRepo.Revoked) *AuthUseCase {
	bound := &AuthUseCase{cfg: u.cfg, users: u.users, sessions: u.sessions, codes: u.codes, tablePrefs: u.tablePrefs,
		draftKeys: u.draftKeys, passkeys: u.passkeys, factors: u.factors, pendingRevocations: revoked}
	if repo != nil {
		bound.users, bound.sessions, bound.codes = userRepo.New(repo), sessionRepo.New(repo), temporalCodeRepo.New(repo)
		bound.tablePrefs, bound.draftKeys = tablePrefsRepo.New(repo), draftKeyRepo.New(repo)
		bound.passkeys, bound.factors = passkeyRepo.New(repo), secondFactorRepo.New(repo)
	}
	return bound
}

// eraseAccountData removes what signs the person in or belongs to them alone. Nothing issued to the old account may
// survive it: reset links, email-change and setup links.
func (u *AuthUseCase) eraseAccountData(ctx context.Context, userID uuid.UUID) error {
	if _, err := u.revokeAll(ctx, userID); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to delete user sessions").Err()
	}
	if _, err := u.users.DeleteProviders(ctx, userID); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to delete user providers").Err()
	}
	if err := u.revokeCodes(ctx, userID,
		temporalCodeModel.PasswordResettingCodeType, temporalCodeModel.EmailChangeCodeType, temporalCodeModel.SetupLinkCodeType); err != nil {
		return err
	}
	if err := u.tablePrefs.DeleteAll(ctx, userID); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to delete user table views").Err()
	}
	if err := u.forgetAllDraftKeys(ctx, userID); err != nil {
		return err
	}
	if _, err := u.passkeys.DeleteAll(ctx, userID); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to delete user passkeys").Err()
	}
	if err := u.factors.DeleteAll(ctx, userID); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to delete user second factor").Err()
	}
	return nil
}

// backgroundTimeout bounds one piece of background work.
const backgroundTimeout = 30 * time.Second

// runInBackground supports callers without a configured delivery queue (isolated tests).
// Production public auth flows persist a command before acknowledging the request.
func (u *AuthUseCase) runInBackground(job string, work func(ctx context.Context) error) {
	run := func() {
		ctx, cancel := context.WithTimeout(context.Background(), backgroundTimeout)
		defer cancel()
		if err := work(ctx); err != nil {
			log.Error().Err(err).Str("job", job).Msg("Background auth work failed")
		}
	}
	if u.background != nil {
		u.background(run)
		return
	}
	// Production public mail is persisted through delivery. A caller without it must complete work inline.
	run()
}
