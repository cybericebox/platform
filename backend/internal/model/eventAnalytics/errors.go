package eventAnalyticsModel

import (
	"github.com/cybericebox/platform/backend/pkg/err"

	"github.com/cybericebox/platform/backend/internal/model"
)

// EventAnalyticsObjectCode — next free detail code: 11
var (
	// ErrEventAnalyticsForbidden: the viewer has no analytics access to the
	// event. A missing event looks the same (no event enumeration).
	ErrEventAnalyticsForbidden = err.ErrForbidden.WithObjectCode(model.EventAnalyticsObjectCode).
					WithMessage("User cannot view the analytics of this event").WithDetailCode(1)
	// ErrEventAnalyticsSensitiveForbidden: wrong answers and integrity are
	// for the owner, organizers with edit rights and platform admins only (§7).
	ErrEventAnalyticsSensitiveForbidden = err.ErrForbidden.WithObjectCode(model.EventAnalyticsObjectCode).
						WithMessage("Only the event owner, organizers with edit rights and platform admins can view answers and integrity signals").WithDetailCode(2)
	ErrEventAnalyticsPeriodInvalid = err.ErrInvalidData.WithObjectCode(model.EventAnalyticsObjectCode).
					WithMessage("The analytics period is invalid").WithDetailCode(3)
	// ErrEventAnalyticsReportNotReady: the event report exists only after
	// the finish (§6.8).
	ErrEventAnalyticsReportNotReady = err.ErrConflict.WithObjectCode(model.EventAnalyticsObjectCode).
					WithMessage("The event report is available after the event finishes").WithDetailCode(4)
	// ErrEventAnalyticsExportForbidden: CSV exports and the report download are
	// for the owner, organizers with edit rights and platform admins; a read-only
	// moderator (observer) reads the sections on the screen only.
	ErrEventAnalyticsExportForbidden = err.ErrForbidden.WithObjectCode(model.EventAnalyticsObjectCode).
						WithMessage("Only the event owner, organizers with edit rights and platform admins can export the event data").WithDetailCode(8)
	// ErrEventAnalyticsTeamNotFound: the team is not of this event, or it does not compete (hidden, not admitted).
	ErrEventAnalyticsTeamNotFound = err.ErrObjectNotFound.WithObjectCode(model.EventAnalyticsObjectCode).
					WithMessage("The team is not found in the analytics of this event").WithDetailCode(9)
	// ErrEventAnalyticsFilePassword: the password of a file of the event is only spaces or too long.
	ErrEventAnalyticsFilePassword = err.ErrInvalidData.WithObjectCode(model.EventAnalyticsObjectCode).
					WithMessage("The password of the file is only spaces or longer than 127 bytes").WithDetailCode(10)
)
