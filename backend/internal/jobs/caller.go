package jobsRegistry

import (
	"context"

	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"

	"github.com/cybericebox/platform/backend/internal/authz/guard"
)

// platformCaller names the platform as the caller of every job, with no rights: a job whose use case asks for one has
// to name it, and a job that works for a person says so itself.
type platformCaller struct {
	river.MiddlewareDefaults
	guard *guard.Guard
}

// PlatformCaller is the worker middleware that puts the caller of a job on its context.
func PlatformCaller(g *guard.Guard) rivertype.Middleware { return &platformCaller{guard: g} }

func (m *platformCaller) Work(ctx context.Context, job *rivertype.JobRow, doInner func(context.Context) error) error {
	return doInner(guard.With(ctx, m.guard.Platform("job:"+job.Kind)))
}
