package seed

import (
	"context"
	"fmt"
	"io"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// The people and the modules to look at the catalog with: an ordinary author who may use Cyber Brain and has proposals
// waiting, accepted and declined, and two readers of a module whose stand runs scripts. Every person is a seeded team
// member who exists already; no account is made and no password is touched.
type CatalogPeople struct {
	Author, Uses, Reads string
}

func catalogPeople() CatalogPeople {
	return CatalogPeople{Author: participantEmail(1, 2), Uses: participantEmail(2, 2), Reads: participantEmail(2, 3)}
}

const (
	standScriptsName = NamePrefix + "Stand Scripts"
	catalogGrantWhy  = "test data of the local stand"
)

// SeedCatalogPeople adds that data to a seeded database; a re-run adds nothing twice. access gives the people their
// rights (Cyber Brain, the two readers); without it those rights are taken back and only the modules and proposals are
// seeded.
func (s *Seeder) SeedCatalogPeople(ctx context.Context, access bool, out io.Writer) (CatalogPeople, error) {
	if out != nil {
		s.out = out
	}
	names := catalogPeople()
	person := func(email string) (userModel.User, error) {
		user, err := s.users.GetByEmail(ctx, email)
		if err != nil {
			return user, fmt.Errorf("the seeded account %s is not there (run the seed first): %w", email, err)
		}
		return user, nil
	}
	admin, err := person(organizerEmail(1))
	if err != nil {
		return names, err
	}
	author, err := person(names.Author)
	if err != nil {
		return names, err
	}
	uses, err := person(names.Uses)
	if err != nil {
		return names, err
	}
	reads, err := person(names.Reads)
	if err != nil {
		return names, err
	}

	brain, err := s.deps.Queries.UpsertPlatformGrant(ctx, postgres.UpsertPlatformGrantParams{
		SubjectType: "user", SubjectID: author.ID, RoleKey: rights.RoleBrainUser, GrantedBy: admin.ID, Reason: catalogGrantWhy,
	})
	if err != nil {
		return names, fmt.Errorf("give Cyber Brain: %w", err)
	}
	if !access {
		if err = s.deps.Queries.DeletePlatformGrant(ctx, brain); err != nil {
			return names, fmt.Errorf("take Cyber Brain back: %w", err)
		}
	}
	s.logf("%s may use Cyber Brain: %t", names.Author, access)

	scripts, err := s.ensureModule(ctx, standScriptsName, nil, admin.ID, standScriptsVariants())
	if err != nil {
		return names, err
	}
	for _, grant := range []struct {
		user  userModel.User
		role  string
		label string
	}{{uses, rights.RoleModuleUses, "uses"}, {reads, rights.RoleModuleReads, "reads"}} {
		id, grantErr := s.deps.Queries.UpsertModuleGrant(ctx, postgres.UpsertModuleGrantParams{
			ModuleID: scripts, SubjectType: "user", SubjectID: grant.user.ID, RoleKey: grant.role, GrantedBy: admin.ID, Reason: catalogGrantWhy,
		})
		if grantErr != nil {
			return names, fmt.Errorf("give access to %q: %w", standScriptsName, grantErr)
		}
		if !access {
			if err = s.deps.Queries.DeleteModuleGrant(ctx, id); err != nil {
				return names, fmt.Errorf("take access to %q back: %w", standScriptsName, err)
			}
		}
		s.logf("%s %s %q: %t", grant.user.Email, grant.label, standScriptsName, access)
	}

	return names, s.seedProposals(ctx, author.ID, admin.ID)
}

// SeedProposals adds only the offers of the catalog, one of every state, by the author of catalogPeople: no right is
// given to anybody (the author owns the modules they made).
func (s *Seeder) SeedProposals(ctx context.Context, out io.Writer) (CatalogPeople, error) {
	if out != nil {
		s.out = out
	}
	names := catalogPeople()
	author, err := s.users.GetByEmail(ctx, names.Author)
	if err != nil {
		return names, fmt.Errorf("the seeded account %s is not there (run the seed first): %w", names.Author, err)
	}
	admin, err := s.users.GetByEmail(ctx, organizerEmail(1))
	if err != nil {
		return names, fmt.Errorf("the seeded organizer is not there (run the seed first): %w", err)
	}
	return names, s.seedProposals(ctx, author.ID, admin.ID)
}

// seedProposals makes modules of the catalog by the author and offers them to all events: one waits for its first
// check, one is open, one is open with a newer version waiting, one is returned with remarks, one is declined.
func (s *Seeder) seedProposals(ctx context.Context, author, admin uuid.UUID) error {
	known, err := s.exercises.ListProposals(ctx, exerciseUseCase.Actor{UserID: admin}, "")
	if err != nil {
		return fmt.Errorf("list proposals: %w", err)
	}
	proposed := map[uuid.UUID]bool{}
	for _, proposal := range known {
		proposed[proposal.ExerciseID] = true
	}
	for _, spec := range []struct{ name, state string }{
		{NamePrefix + "Proposal Waiting", "waits"},
		{NamePrefix + "Proposal Accepted", "accepted"},
		{NamePrefix + "Proposal Declined", "declined"},
		{NamePrefix + "Proposal Returned", "returned"},
		{NamePrefix + "Proposal Update", "update"},
	} {
		variants := []exerciseModel.Variant{{ID: seedID(spec.name, "variant"), Index: 0,
			Tasks: []exerciseModel.Task{{ID: seedID(spec.name, "task"), Name: "Find the flag", Description: mustJSON(lexical("Find the flag.")), Difficulty: exerciseModel.DifficultyEasy,
				Check: exerciseModel.FlagCheck("ICE{seed_proposal}")}},
			Topology: exerciseModel.Topology{Devices: []exerciseModel.Device{}, Connections: []exerciseModel.Connection{}}}}
		id, err := s.ensureModule(ctx, spec.name, nil, author, variants)
		if err != nil {
			return err
		}
		if proposed[id] {
			s.logf("proposal of %q %s: kept", spec.name, id)
			continue
		}
		view, err := s.exercises.ProposeExercise(ctx, exerciseUseCase.Actor{UserID: author}, id, "Please open it to all events.")
		if err != nil {
			return fmt.Errorf("propose %q: %w", spec.name, err)
		}
		switch spec.state {
		case "accepted":
			_, err = s.exercises.ApproveProposal(ctx, exerciseUseCase.Actor{UserID: admin}, view.ID, "Accepted.")
		case "declined":
			_, err = s.exercises.RejectProposal(ctx, exerciseUseCase.Actor{UserID: admin}, view.ID, "Too close to a module we already have.")
		case "returned":
			_, err = s.exercises.ReturnProposal(ctx, exerciseUseCase.Actor{UserID: admin}, view.ID, "Say in the task where the flag is to be looked for.")
		case "update":
			if _, err = s.exercises.ApproveProposal(ctx, exerciseUseCase.Actor{UserID: admin}, view.ID, "Accepted."); err == nil {
				err = s.offerNewer(ctx, author, id, variants)
			}
		}
		if err != nil {
			return fmt.Errorf("decide on %q: %w", spec.name, err)
		}
		s.logf("proposal of %q %s: %s", spec.name, id, spec.state)
	}
	return nil
}

// offerNewer publishes a second version of the module, with a harder task, and sends it to be checked.
func (s *Seeder) offerNewer(ctx context.Context, author, id uuid.UUID, variants []exerciseModel.Variant) error {
	variants[0].Tasks[0].Description = mustJSON(lexical("Find the flag in the newer version."))
	variants[0].Tasks[0].Difficulty = exerciseModel.DifficultyMedium
	if _, err := s.exercises.SaveDraft(ctx, id, exerciseUseCase.SaveDraftInput{Variants: variants, SavedBy: author}); err != nil {
		return fmt.Errorf("save the newer draft: %w", err)
	}
	if _, err := s.exercises.PublishDraft(ctx, id); err != nil {
		return fmt.Errorf("publish the newer version: %w", err)
	}
	_, err := s.exercises.ProposeExercise(ctx, exerciseUseCase.Actor{UserID: author}, id, "A harder task, please look again.")
	return err
}

// ensureModule publishes a module under the name once; one that is there already is left as it is.
func (s *Seeder) ensureModule(ctx context.Context, name string, event *uuid.UUID, by uuid.UUID, variants []exerciseModel.Variant) (uuid.UUID, error) {
	found, err := s.exercises.ListExercises(ctx, exerciseUseCase.ExercisesFilter{Search: name, Tags: []string{MarkerTag}, Archived: "exclude", PageSize: 50})
	if err != nil {
		return uuid.Nil, fmt.Errorf("find exercise %q: %w", name, err)
	}
	for _, item := range found.Exercises {
		if item.Name == name && (item.Scope == "event") == (event != nil) {
			return item.ID, nil
		}
	}
	view, err := s.exercises.CreateExercise(ctx, exerciseUseCase.CreateExerciseInput{Name: name, Description: "Test data of the local stand.",
		Tags: []string{MarkerTag}, CreatedBy: by, OwnerEventID: event})
	if err != nil {
		return uuid.Nil, fmt.Errorf("create exercise %q: %w", name, err)
	}
	if _, err = s.exercises.SaveDraft(ctx, view.ID, exerciseUseCase.SaveDraftInput{Variants: variants, SavedBy: by}); err != nil {
		return uuid.Nil, fmt.Errorf("save draft of %q: %w", name, err)
	}
	if _, err = s.exercises.PublishDraft(ctx, view.ID); err != nil {
		return uuid.Nil, fmt.Errorf("publish %q: %w", name, err)
	}
	return view.ID, nil
}

// standScriptsVariants is one machine that is told to run something: what only who may change the module sees.
func standScriptsVariants() []exerciseModel.Variant {
	topology, _ := variantSpec{Devices: []deviceSpec{{Key: "web", Name: "web", Image: imageWeb, Web: true}}}.topology("stand-scripts", "a")
	for i := range topology.Devices {
		if topology.Devices[i].Name == "web" {
			topology.Devices[i].Bootstrap = exerciseModel.Bootstrap{
				Env:    []exerciseModel.EnvVar{{Name: "SEED_HINT", Value: "look in the web root"}},
				Files:  []exerciseModel.BootstrapFile{{Path: "/usr/share/nginx/html/notes.txt", Content: "The answer is in this file.\n"}},
				Script: "#!/bin/sh\necho \"prepared\" > /usr/share/nginx/html/ready.txt\n", Interpreter: "/bin/sh",
			}
		}
	}
	return []exerciseModel.Variant{{ID: seedID("stand-scripts", "variant"), Index: 0, Topology: topology,
		Tasks: []exerciseModel.Task{{ID: seedID("stand-scripts", "task"), Name: "Read the notes", Description: mustJSON(lexical("Open the site and read the notes.")), Difficulty: exerciseModel.DifficultyEasy,
			Check: exerciseModel.FlagCheck("ICE{seed_scripts}")}}}}
}
