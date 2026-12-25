package dispatchModel

import (
	"errors"

	"github.com/cybericebox/platform/backend/internal/model/usertext"
)

// SkippedMessageReserved is the journal text of a recipient on a reserved domain.
const SkippedMessageReserved = usertext.SkippedReserved

// SkippedError means the message was deliberately not sent and never will be (for example the recipient is
// on a reserved domain that cannot receive mail). It is not a failure: nothing is retried or reported, and the
// journal shows the target as skipped, with this text and code.
type SkippedError struct {
	Message string
	Code    string
}

func (e *SkippedError) Error() string      { return e.Message }
func (e *SkippedError) ReasonCode() string { return e.Code }

// AsSkipped returns the SkippedError in err's chain, if any.
func AsSkipped(err error) (*SkippedError, bool) {
	var s *SkippedError
	if errors.As(err, &s) {
		return s, true
	}
	return nil, false
}
