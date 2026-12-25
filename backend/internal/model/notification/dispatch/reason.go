package dispatchModel

import (
	"errors"

	"github.com/cybericebox/platform/backend/pkg/email"
)

// Reason codes of the platform's own lines in the mail journal: why a letter was skipped, put off or not sent. A code
// is stored where the reason is made, beside the text; the reply of a mail server has none (ClassifyMailError reads
// it). The sites have their own words for each code.
const (
	ReasonSkippedReservedDomain  = "skipped_reserved_domain"
	ReasonDeferredQuota          = "deferred_quota"
	ReasonDeferredRate           = "deferred_rate"
	ReasonNoTemplate             = "no_template"
	ReasonEventDeleted           = "event_deleted"
	ReasonTemplateRenderFailed   = "template_render_failed"
	ReasonInlineImagesTooLarge   = "inline_images_too_large"
	ReasonEventSenderInvalid     = "event_sender_invalid"
	ReasonMailNotConfigured      = "mail_not_configured"
	ReasonSMTPPasswordUnreadable = "smtp_password_unreadable"
	ReasonSMTPDestinationBlocked = "smtp_destination_blocked"
)

// reasoned is an error that knows its reason code.
type reasoned interface{ ReasonCode() string }

type reasonError struct {
	code string
	err  error
}

func (e *reasonError) Error() string      { return e.err.Error() }
func (e *reasonError) Unwrap() error      { return e.err }
func (e *reasonError) ReasonCode() string { return e.code }

// WithReason marks err with its reason code; the text and the chain stay.
func WithReason(code string, err error) error {
	if err == nil {
		return nil
	}
	return &reasonError{code: code, err: err}
}

// ReasonCode is the code of the reason err was made for; empty for an error that has none.
func ReasonCode(err error) string {
	var r reasoned
	if errors.As(err, &r) {
		return r.ReasonCode()
	}
	// The SMTP client refuses a destination itself, before any server answers.
	var send *email.SendError
	if errors.As(err, &send) && send.Kind == email.FailureBlocked {
		return ReasonSMTPDestinationBlocked
	}
	return ""
}
