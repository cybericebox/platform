// Package fairplaycasesJob wires the scan that opens the cases of fair play into River.
package fairplaycasesJob

import (
	"context"

	"github.com/riverqueue/river"

	jobsModel "github.com/cybericebox/platform/backend/internal/model/jobs"
)

type IUseCase interface{ ScanFairPlayCases(context.Context) error }

type worker struct {
	river.WorkerDefaults[jobsModel.FairPlayCasesArgs]
	uc IUseCase
}

func (w *worker) Work(ctx context.Context, _ *river.Job[jobsModel.FairPlayCasesArgs]) error {
	return w.uc.ScanFairPlayCases(ctx)
}

func NewWorker(uc IUseCase) *worker { return &worker{uc: uc} }
