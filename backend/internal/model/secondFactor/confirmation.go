package secondFactorModel

import "context"

type confirmationKey struct{}

// WithConfirmation puts on the context of a request how a fresh confirmation is asked, for a route whose use case
// decides by what is changed whether one is needed.
func WithConfirmation(ctx context.Context, check func(context.Context) error) context.Context {
	return context.WithValue(ctx, confirmationKey{}, check)
}

// RequireConfirmation asks the fresh confirmation the context was given; ErrStepUpRequired when there is none yet. A
// context without it asks nothing: the route asks before the use case, or the work is nobody's request.
func RequireConfirmation(ctx context.Context) error {
	if check, ok := ctx.Value(confirmationKey{}).(func(context.Context) error); ok {
		return check(ctx)
	}
	return nil
}
