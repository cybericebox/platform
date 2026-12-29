package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/infrastructure/agentfleet"
	"github.com/cybericebox/platform/backend/internal/delivery/infrastructure/labagent"
	"github.com/cybericebox/platform/backend/internal/delivery/repository"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/infrastructureAgentRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/labPlacementRepo"
	infraModel "github.com/cybericebox/platform/backend/internal/model/infrastructure"
	infrastructureUseCase "github.com/cybericebox/platform/backend/internal/useCase/infrastructure"
	"github.com/cybericebox/platform/backend/pkg/secret"
)

// laboratory is a laboratory to connect before seeding: the address of its agent and the files of its CA and one-time token.
type laboratory struct{ endpoint, caFile, tokenFile string }

// connectLaboratory enrolls the platform at the laboratory, by the same use case as «add a laboratory» in the admin panel: the
// keys are made and sealed here, the running daemon takes the laboratory over at its next reload. An endpoint that is
// connected already is left as it is. Neither the token nor a key is printed.
func connectLaboratory(ctx context.Context, cfg *config.Config, repo *repository.Repository, lab laboratory) error {
	store := infrastructureAgentRepo.New(repo.Queries)
	records, err := store.ListRecords(ctx)
	if err != nil {
		return fmt.Errorf("list the laboratories: %w", err)
	}
	for _, r := range records {
		if r.Endpoint == lab.endpoint {
			fmt.Println("laboratory: already connected at " + lab.endpoint)
			return nil
		}
	}
	if cfg.Platform.SecretsKey == "" {
		return errors.New("the platform secrets key is not configured")
	}
	cipher, err := secret.New(cfg.Platform.SecretsKey)
	if err != nil {
		return fmt.Errorf("the platform secrets key: %w", err)
	}
	ca, err := os.ReadFile(lab.caFile)
	if err != nil {
		return fmt.Errorf("the CA of the laboratory: %w", err)
	}
	token, err := os.ReadFile(lab.tokenFile)
	if err != nil {
		return fmt.Errorf("the enrollment token: %w", err)
	}
	manager := agentfleet.New(agentfleet.Config{
		Instance: cfg.Infrastructure.Agent.InstanceID, Registry: store, Cipher: cipher,
		Fleet: labagent.NewFleet(labPlacementRepo.New(repo.Queries), nil), Enroll: labagent.Enroll,
		Profiles: labagent.NewProfileCells(nil),
	})
	agents := infrastructureUseCase.NewAgentsUseCase(infrastructureUseCase.AgentsDependencies{
		Store: store, Placements: labPlacementRepo.New(repo.Queries), Sealer: cipher, Fleet: manager, Remote: manager,
	})
	view, err := agents.EnrollAgent(ctx, infraModel.AgentEnrollment{
		Name: "Test stand-in", Endpoint: lab.endpoint, Token: strings.TrimSpace(string(token)), CAPEM: string(ca), Enabled: true,
	})
	if err != nil {
		return fmt.Errorf("connect the laboratory: %w", err)
	}
	fmt.Printf("laboratory: connected at %s, answers: %t\n", lab.endpoint, view.Probe.Healthy)
	return nil
}
