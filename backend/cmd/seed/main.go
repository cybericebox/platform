// Command seed fills a development database with test data for live end-to-end checks, or
// removes it again (--delete). It reads the same environment as the daemon (`mise run seed` loads
// .env) and refuses to run in production. See the README, section «Test data».
package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/repository"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	"github.com/cybericebox/platform/backend/internal/seed"
	calendar "github.com/cybericebox/platform/backend/internal/useCase/resourceCalendar"
	"github.com/cybericebox/platform/backend/pkg/password"
	"github.com/cybericebox/platform/backend/pkg/secret"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "seed:", err)
		os.Exit(1)
	}
}

func run() error {
	var (
		profile      = flag.String("profile", "small", "event size: small (3 teams x 3 users) or load (16 teams x 5 users)")
		startIn      = flag.Duration("start-in", 30*time.Minute, "how long from now the event starts (at least 1m)")
		duration     = flag.Duration("duration", 3*time.Hour, "how long the event lasts")
		reveal       = flag.String("reveal", string(eventConfigModel.RevealAllReady), "task reveal mode: all_ready or as_ready")
		tag          = flag.String("event-tag", seed.DefaultEventTag, "event subdomain; must start with \""+seed.TagPrefix+"\"")
		infra        = flag.Bool("infrastructure", true, "allow dynamic labs on the event and seed the lab exercises")
		credentials  = flag.String("credentials", seed.DefaultCredentialsPath, "file for the seeded accounts and their password (gitignored)")
		del          = flag.Bool("delete", false, "remove everything the seeder created instead of creating it")
		dryRun       = flag.Bool("dry-run", false, "with --delete: list what would be removed")
		stand        = flag.Bool("stand", false, "the stand event \""+seed.StandEventTag+"\" instead: 3 teams; a lab of one machine, a lab with a network, a module without machines")
		lab          laboratory
		keep         = flag.Bool("keep-passwords", false, "leave the passwords of the accounts that exist and write no credentials file")
		people       = flag.Bool("catalog-people", false, "only add to a seeded database what the catalog is looked at with: Cyber Brain for an ordinary author, proposals, readers of a module with a stand")
		peopleAccess = flag.Bool("catalog-access", false, "with --catalog-people: give those people their rights; without it the rights are taken back")
		proposals    = flag.Bool("proposals", false, "only add to a seeded database the offers of modules to all events, one of every state; no right is given to anybody")
		steps        = flag.Bool("steps", false, "only add to a seeded database the module \"[seed] Stages\" (steps with several questions)")
		allowRemote  = flag.Bool("allow-remote", false, "allow a database that is not on this machine")
	)
	flag.StringVar(&lab.endpoint, "lab-endpoint", "", "connect the laboratory agent at host:port first (with --lab-ca and --lab-token-file)")
	flag.StringVar(&lab.caFile, "lab-ca", "", "the CA certificate of that laboratory")
	flag.StringVar(&lab.tokenFile, "lab-token-file", "", "the file with its one-time enrollment token")
	flag.Parse()

	// Before any config or connection: a production environment is never touched.
	if strings.EqualFold(strings.TrimSpace(os.Getenv("ENV")), config.Production) {
		return fmt.Errorf("refusing to run: ENV=%s", config.Production)
	}
	if *dryRun && !*del {
		return fmt.Errorf("--dry-run only goes with --delete")
	}
	selected, err := seed.ProfileByName(*profile)
	if err != nil {
		return err
	}

	cfg := config.MustGetConfig()
	if cfg.Environment == config.Production {
		return fmt.Errorf("refusing to run: ENV=%s", config.Production)
	}
	if host := cfg.Infrastructure.Postgres.Host; !*allowRemote && !isLocal(host) {
		return fmt.Errorf("the database host %q is not local; pass --allow-remote if this is meant", host)
	}

	repo := repository.NewRepository(repository.Dependencies{PostgresConfig: &cfg.Infrastructure.Postgres})
	defer repo.Close()

	deps := seed.Deps{
		Queries:           repo.Queries,
		Pool:              repo.Pool(),
		RequiredDocuments: cfg.Auth.RequiredDocuments(),
		Password: password.New(password.Config{Complexity: password.ComplexityConfig{
			MinLength:            cfg.Auth.Password.MinLength,
			MaxLength:            cfg.Auth.Password.MaxLength,
			MinCapitalLetters:    cfg.Auth.Password.MinCapitalLetters,
			MinSmallLetters:      cfg.Auth.Password.MinSmallLetters,
			MinDigits:            cfg.Auth.Password.MinDigits,
			MinSpecialCharacters: cfg.Auth.Password.MinSpecialCharacters,
		}}),
	}
	// The key comes from the same loader as the daemon's (master key, key directories): see config.ResolveKeys.
	if key := cfg.Exercise.SecretsKey; key != "" {
		cipher, err := secret.New(key)
		if err != nil {
			return fmt.Errorf("the exercise secrets key: %w", err)
		}
		deps.Cipher = cipher
	}
	seeder := seed.New(deps)
	opts := seed.Options{
		Profile:         selected,
		StartIn:         *startIn,
		Duration:        *duration,
		RevealMode:      eventConfigModel.TaskRevealMode(*reveal),
		EventTag:        *tag,
		Infrastructure:  *infra,
		CredentialsPath: *credentials,
		KeepPasswords:   *keep,
		DryRun:          *dryRun,
		Out:             os.Stdout,
	}
	if *stand {
		if !*infra || *profile != "small" {
			return fmt.Errorf("--stand is a small event with infrastructure")
		}
		if opts.EventTag == seed.DefaultEventTag {
			opts.EventTag = seed.StandEventTag
		}
		opts.EventName, opts.Exercises = seed.StandEventName, seed.StandExercises()
	}
	ctx := context.Background()

	if *steps {
		return seeder.SeedSteps(ctx, os.Stdout)
	}

	if *proposals {
		names, seedErr := seeder.SeedProposals(ctx, os.Stdout)
		if seedErr != nil {
			return seedErr
		}
		fmt.Printf("\nAuthor: %s.\n", names.Author)
		return nil
	}

	if *people {
		names, seedErr := seeder.SeedCatalogPeople(ctx, *peopleAccess, os.Stdout)
		if seedErr != nil {
			return seedErr
		}
		fmt.Printf("\nAuthor: %s. Uses: %s. Reads: %s.\n", names.Author, names.Uses, names.Reads)
		return nil
	}

	if *del {
		report, cleanupErr := seeder.Cleanup(ctx, opts)
		if cleanupErr != nil {
			return cleanupErr
		}
		for _, kept := range report.Kept {
			fmt.Println("kept:", kept)
		}
		return nil
	}

	if lab.endpoint != "" {
		if err = connectLaboratory(ctx, cfg, repo, lab); err != nil {
			return err
		}
	}

	report, err := seeder.Seed(ctx, opts)
	if err != nil {
		return err
	}
	if *stand {
		// The labs of an event start only under its reservation. A laboratory connected by this very run has not reported
		// what it holds yet: run again in a minute.
		c := cfg.Calendar
		if err = seeder.Book(ctx, report.EventID, calendar.Config{
			BufferPercent: c.BufferPercent, TailGap: c.TailGap, LeadMargin: c.LeadMargin, SearchHorizon: c.SearchHorizon,
			AgentFresh: c.AgentFresh, TestLabLease: cfg.Exercise.TestDeployTTL,
		}); err != nil {
			return err
		}
	}
	fmt.Printf("\nDone: %d accounts, %d exercises, %d teams.\n", report.Users, report.Exercises, report.Teams)
	fmt.Printf("Event: %s.%s, starts %s.\n", report.EventTag, cfg.Auth.Hosts.EventDomain, report.StartAt.Local().Format("15:04:05"))
	fmt.Printf("Accounts and the password: %s\n", report.CredentialsPath)
	return nil
}

func isLocal(host string) bool {
	switch strings.ToLower(host) {
	case "", "localhost", "127.0.0.1", "::1", "host.docker.internal":
		return true
	}
	return false
}
