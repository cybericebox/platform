package app

import (
	"context"
	"errors"
	"fmt"
	"io"
	"time"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/repository"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/secondFactorRepo"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
	"github.com/cybericebox/platform/backend/pkg/token"
)

// adminLinkIssuer is the part of the auth use case the admin-link command needs.
type adminLinkIssuer interface {
	IssueFirstAdminLink(ctx context.Context, email string) (authUseCase.AdminLink, error)
}

// RunAdminLink is the `admin-link <e-mail>` subcommand: it makes the account of the first administrator and prints the
// one-time link that finishes it with full access. It works only while nobody holds full access. It does not migrate (the
// server does) and refuses a database whose schema is not current. The link goes to out only.
func RunAdminLink(ctx context.Context, cfg *config.Config, email string, out io.Writer) error {
	return withAdminAuth(cfg, func(uc *authUseCase.AuthUseCase) error { return printAdminLink(ctx, uc, email, out) })
}

// adminFactorResetter is the part of the auth use case the admin-reset-factor command needs.
type adminFactorResetter interface {
	ResetSuperAdminSecondFactor(ctx context.Context, email string) error
}

// RunAdminResetFactor is the `admin-reset-factor <e-mail>` subcommand, the break-glass of the mandatory second factor: it
// removes the authenticator app, the passkeys and the recovery codes of an account that holds full access and ends its
// sessions, so the next sign-in (with the password) must enrol a new factor. It runs against the database like admin-link,
// so it needs the operator's server access.
func RunAdminResetFactor(ctx context.Context, cfg *config.Config, email string, out io.Writer) error {
	return withAdminAuth(cfg, func(uc *authUseCase.AuthUseCase) error { return resetAdminFactor(ctx, uc, email, out) })
}

// withAdminAuth runs an operator command on the auth use case over the database of the server.
func withAdminAuth(cfg *config.Config, run func(*authUseCase.AuthUseCase) error) error {
	repo := repository.NewRepository(repository.Dependencies{PostgresConfig: &cfg.Infrastructure.Postgres})
	defer repo.Close()
	if err := repo.SchemaCurrent(); err != nil {
		return err
	}
	store := rightsRepo.New(repo)
	uc := authUseCase.NewAuthUseCase(authUseCase.Dependencies{
		Repo:     repo,
		Accounts: rights.NewAccounts(rights.NewChecker(store, rights.FactorsOff, nil), store),
		Token:    token.MustNew(token.Config{Keys: cfg.Auth.SetupTokenKeys, TokenSignature: cfg.Auth.TokenSignature, SetupTokenTTL: cfg.Auth.SetupTokenTTL}),
		Config:   cfg.Auth,
	})
	uc.SetFactorJournal(secondFactorRepo.New(repo))
	uc.SetFactorUnitOfWork(postgres.NewUnitOfWorker[authUseCase.IRepository](repo.UoWFactory()))
	return run(uc)
}

func resetAdminFactor(ctx context.Context, resetter adminFactorResetter, email string, out io.Writer) error {
	if err := resetter.ResetSuperAdminSecondFactor(ctx, email); err != nil {
		return err
	}
	if _, err := fmt.Fprintln(out, "the second factor of the administrator was removed and their sessions ended; the next sign-in must enrol a new one"); err != nil {
		return errors.Join(errors.New("write the result"), err)
	}
	return nil
}

func printAdminLink(ctx context.Context, issuer adminLinkIssuer, email string, out io.Writer) error {
	link, err := issuer.IssueFirstAdminLink(ctx, email)
	if err != nil {
		return err
	}
	if _, err = fmt.Fprintf(out, "%s\nexpires at %s (single use)\n", link.URL, link.ExpiresAt.UTC().Format(time.RFC3339)); err != nil {
		return errors.Join(errors.New("write the admin link"), err)
	}
	return nil
}
