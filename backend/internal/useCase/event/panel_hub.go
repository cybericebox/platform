package event

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"time"

	"github.com/gofrs/uuid"
)

// The parts of the frame of the organizers' panel that the stream of the run can carry besides the run: what participants
// see now and the reports that wait for an answer. Each is a signal, like the run: one poller per event and process reads
// the part and tells when its revision changes; a client reads the part again by its own GET, under its own rights.

// PanelPart names a part of the frame of the panel.
type PanelPart string

const (
	// PanelShowing is GET manage/showing.
	PanelShowing PanelPart = "showing"
	// PanelReports is the waiting reports of GET manage/fairplay/reports.
	PanelReports PanelPart = "reports"
	// PanelJuryReports is the same as a juror who decides no attempts sees it (only the reports tied to a case).
	PanelJuryReports PanelPart = "reports-jury"
)

// panelPollInterval is how often a part is read: the period the pages asked it on by themselves.
const panelPollInterval = 30 * time.Second

// panelWaiting is how many waiting reports the panel reads.
const panelWaiting = 100

// WatchPanelPart joins the stream of a part of the frame: the current signal, the channel of the next ones and the
// function that leaves. The caller checks the right to read the part; this only says that it changed.
func (u *EventUseCase) WatchPanelPart(ctx context.Context, eventID uuid.UUID, part PanelPart) (RunSignal, <-chan RunSignal, func(), error) {
	u.runHub.panelOnce.Do(func() {
		u.runHub.panel = map[PanelPart]*runHub{}
		for _, p := range []PanelPart{PanelShowing, PanelReports, PanelJuryReports} {
			hub := newRunHub(func(ctx context.Context, id uuid.UUID) (RunSignal, error) {
				revision, err := u.panelRevision(ctx, id, p)
				return RunSignal{Revision: revision}, err
			})
			hub.interval = panelPollInterval
			u.runHub.panel[p] = hub
		}
	})
	return u.runHub.panel[part].Subscribe(ctx, eventID)
}

// panelRevision is a hash of what the read of the part answers, so it changes exactly when the page would show another
// thing.
func (u *EventUseCase) panelRevision(ctx context.Context, eventID uuid.UUID, part PanelPart) (string, error) {
	var answer any
	switch part {
	case PanelShowing:
		view, err := u.GetModuleShowing(ctx, eventID)
		if err != nil {
			return "", err
		}
		answer = view
	default:
		items, total, err := u.ListFairPlayReportsPage(ctx, eventID, FairPlayTableQuery{
			Page: 1, PageSize: panelWaiting, Statuses: []string{"open"}, JuryView: part == PanelJuryReports,
		})
		if err != nil {
			return "", err
		}
		answer = struct {
			Items []FairPlayReportView
			Total int64
		}{items, total}
	}
	encoded, err := json.Marshal(answer)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(encoded)
	return hex.EncodeToString(sum[:8]), nil
}
