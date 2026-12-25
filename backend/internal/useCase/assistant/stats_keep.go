package assistant

import (
	"context"
	"fmt"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/assistantStatsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

// keepBatch is how many finished events one read of KeepEndedBefore lists.
const keepBatch = 100

// StatsKeeper keeps the anonymous statistics of tasks when the event they come from is about to lose them: before it is
// deleted and before the retention job purges the logs the figures are made from. What each team contributed is stored
// without anything that identifies the event, the team or a person, and from then on only that counts for the event. The
// teams left out of the live figures (hidden, moderators, refused) are left out of what is kept.
type StatsKeeper struct {
	// Exclusion and Activity are the same as the live figures' (EventsSource).
	Exclusion ParticipantFilter
	Activity  LabActivitySource
	// UoW opens the transaction KeepEndedBefore keeps one event in.
	UoW postgres.IUnitOfWorker[assistantStatsRepo.Queries]
	// Now is the clock; nil means time.Now.
	Now func() time.Time
}

// KeepEvent keeps the facts of one event, once: a second call does nothing. ctx and tx are of the transaction the caller
// deletes or purges in, so the facts are kept if and only if that commits.
func (k StatsKeeper) KeepEvent(ctx context.Context, tx assistantStatsRepo.Queries, event uuid.UUID) error {
	store := assistantStatsRepo.New(tx)
	claimed, err := store.ClaimKeptEvent(ctx, event)
	if err != nil || !claimed {
		return err
	}
	on, err := collectionOn(ctx, store, event)
	if err != nil {
		return err
	}
	var excluded []uuid.UUID
	if k.Exclusion != nil {
		if excluded, err = k.Exclusion.Excluded(ctx); err != nil {
			return err
		}
	}
	now := time.Now
	if k.Now != nil {
		now = k.Now
	}
	facts, err := store.EventFacts(ctx, event, now().UTC(), excluded)
	if err != nil {
		return err
	}
	if err = attachActivity(ctx, k.Activity, facts); err != nil {
		return err
	}
	variants, err := versionVariants(ctx, store.VersionVariants, facts)
	if err != nil {
		return err
	}
	kept := make([]assistantStatsRepo.NewKeptFact, 0, len(facts))
	for _, f := range facts {
		image, _ := imageAndKind(variants[f.VersionID])
		kept = append(kept, assistantStatsRepo.NewKeptFact{Fact: f, Image: image, CollectionOn: on})
	}
	return store.KeepFacts(ctx, kept)
}

// collectionOn says whether collection for Cyber Brain is on for the event: its own mode, else the platform default.
func collectionOn(ctx context.Context, store *assistantStatsRepo.Repository, event uuid.UUID) (bool, error) {
	mode, err := store.EventMode(ctx, event)
	if err != nil {
		return false, err
	}
	if mode == assistantModel.StatsModeDefault {
		defaults, defaultsErr := store.Defaults(ctx)
		if defaultsErr != nil {
			return false, defaultsErr
		}
		mode = defaults[assistantModel.SourceEvents]
	}
	return mode == assistantModel.StatsModeFinal || mode == assistantModel.StatsModeContinuous, nil
}

// KeepEndedBefore keeps the facts of every event finished before the cutoff, each in its own transaction, so a stop half
// way leaves every event either kept or not. An event that fails does not stop the others; its logs are not purged
// until it is kept.
func (k StatsKeeper) KeepEndedBefore(ctx context.Context, endedBefore time.Time) error {
	var after uuid.UUID
	var failed error
	for {
		events, err := k.eventsToKeep(ctx, endedBefore, after)
		if err != nil {
			return fmt.Errorf("list the events to keep: %w", err)
		}
		for _, event := range events {
			if err = k.keepInTransaction(ctx, event); err != nil {
				failed = fmt.Errorf("keep the statistics of event %s: %w", event, err)
			}
			after = event
		}
		if len(events) < keepBatch {
			return failed
		}
		if err = ctx.Err(); err != nil {
			return err
		}
	}
}

func (k StatsKeeper) eventsToKeep(ctx context.Context, endedBefore time.Time, after uuid.UUID) ([]uuid.UUID, error) {
	txCtx, tx, unit, err := k.UoW.UnitOfWork(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = unit.Restore() }()
	return assistantStatsRepo.New(tx).EventsToKeep(txCtx, endedBefore, after, keepBatch)
}

func (k StatsKeeper) keepInTransaction(ctx context.Context, event uuid.UUID) error {
	txCtx, tx, unit, err := k.UoW.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = unit.Restore() }()
	if err = k.KeepEvent(txCtx, tx, event); err != nil {
		return err
	}
	return unit.Save()
}
