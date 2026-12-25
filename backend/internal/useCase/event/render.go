package event

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"time"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	"github.com/gofrs/uuid"
)

// ErrRenderRevisionChanged asks the caller to load a fresh manifest, never cache a mixed bundle.
var ErrRenderRevisionChanged = errors.New("event common page revision changed")

type RenderPageInfo struct {
	Slug  string `json:"Slug"`
	Title string `json:"Title"`
}
type EventRenderManifestView struct {
	Event      EventInfoView
	Revision   string
	Audience   string
	Page       RenderPageInfo
	CacheUntil int64
	// passed is the moment the revision was counted from.
	passed time.Time
}
type EventRenderPageView struct {
	Images    map[string]RenderImageDimensions
	Revision  string
	Event     EventInfoView
	Page      RenderPageInfo
	Document  eventContentModel.Document
	Variables map[string]any
	// NextChangeAt is the next moment another set of blocks is due.
	NextChangeAt *time.Time
}

// renderRevision names one exact content: the published source, the phase of the event and, within a phase, the last
// moment passed at which blocks change (a date of the event, or one a block is set to appear at).
func renderRevision(revision string, phase eventModel.LifecycleStatus, passed time.Time) string {
	hash := sha256.Sum256([]byte(fmt.Sprintf("%s:%d:%d", revision, phase, passed.UnixNano())))
	return hex.EncodeToString(hash[:])
}

// renderMoments are the moments at which the content of a page of the event may change by the clock.
func renderMoments(l eventModel.Lifecycle, showFrom []time.Time) []time.Time {
	out := append([]time.Time{l.PublishAt, l.StartAt}, showFrom...)
	for _, at := range []*time.Time{l.FinishAt, l.ManualFinishAt, l.WithdrawAt} {
		if at != nil {
			out = append(out, *at)
		}
	}
	return out
}

// lastPassed is the latest of the moments that has come; zero when none has.
func lastPassed(moments []time.Time, now time.Time) time.Time {
	var out time.Time
	for _, at := range moments {
		if !at.After(now) && at.After(out) {
			out = at
		}
	}
	return out
}

// GetEventRenderManifest is intentionally independent of GetEventInfo (which
// resolves infrastructure) and GetEventContent (which reads live statistics).
// preview is an authority already authenticated by the dedicated render delivery
// path. It is never an identity or permission for any other application method.
func (u *EventUseCase) GetEventRenderManifest(ctx context.Context, eventID uuid.UUID, slug string, preview bool, now time.Time) (EventRenderManifestView, error) {
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventRenderManifestView{}, eventModel.ErrEventNotFound.Err()
		}
		return EventRenderManifestView{}, model.ErrPlatform.WithError(err).Err()
	}
	phase := e.Lifecycle.Status(now)
	hidden := phase == eventModel.LifecycleNotPublished || phase == eventModel.LifecycleWithdrawn
	if hidden && !preview {
		return EventRenderManifestView{}, eventModel.ErrEventNotFound.Err()
	}
	meta, err := u.content.RenderMetadata(ctx, eventID, slug)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventRenderManifestView{}, eventModel.ErrEventNotFound.Err()
		}
		return EventRenderManifestView{}, model.ErrPlatform.WithError(err).Err()
	}
	if !meta.Allowed {
		return EventRenderManifestView{}, eventModel.ErrEventNotFound.Err()
	}
	cfg, err := u.configs.Get(ctx, eventID)
	if err != nil {
		return EventRenderManifestView{}, model.ErrPlatform.WithError(err).Err()
	}
	info := toEventInfoView(e, now, cfg, EventInfrastructurePlan{})
	if u.brandMedia != nil {
		info.LogoURL, err = u.EventLogoURL(ctx, eventID)
		if err != nil {
			return EventRenderManifestView{}, err
		}
		info.FaviconURL, err = u.EventFaviconURL(ctx, eventID)
		if err != nil {
			return EventRenderManifestView{}, err
		}
	}
	until := now.Add(time.Second)
	moments := renderMoments(e.Lifecycle, meta.ShowFrom)
	for _, at := range append([]time.Time{e.AvailableFrom, e.ArchiveAt}, moments...) {
		if at.After(now) && at.Before(until) {
			until = at
		}
	}
	audience := "public"
	if preview {
		audience = "staff"
	}
	passed := lastPassed(moments, now)
	return EventRenderManifestView{passed: passed, Event: info, Revision: renderRevision(meta.Revision, phase, passed), Audience: audience, Page: RenderPageInfo{Slug: meta.Slug, Title: meta.Title}, CacheUntil: until.UnixMilli()}, nil
}

func (u *EventUseCase) GetEventRenderPage(ctx context.Context, eventID uuid.UUID, slug, revision string, preview bool, now time.Time) (EventRenderPageView, error) {
	before, err := u.GetEventRenderManifest(ctx, eventID, slug, preview, now)
	if err != nil {
		return EventRenderPageView{}, err
	}
	if before.Revision != revision {
		return EventRenderPageView{}, ErrRenderRevisionChanged
	}
	meta, document, err := u.content.RenderDocument(ctx, eventID, slug)
	if err != nil {
		return EventRenderPageView{}, model.ErrPlatform.WithError(err).Err()
	}
	if !meta.Allowed {
		return EventRenderPageView{}, eventModel.ErrEventNotFound.Err()
	}
	if renderRevision(meta.Revision, before.Event.Status, before.passed) != revision {
		return EventRenderPageView{}, ErrRenderRevisionChanged
	}
	if err = validateContentAudience(document, eventContentModel.PageVisibilityPublic); err != nil {
		return EventRenderPageView{}, eventContentModel.ErrPageInvalid.WithError(err).Err()
	}
	content, err := u.GetEventContent(ctx, eventID)
	if err != nil {
		return EventRenderPageView{}, err
	}
	var nextChangeAt *time.Time
	if !preview {
		due := dueDocument(document, content.Boundaries, time.Now().UTC(), content.ValuesAt)
		document, nextChangeAt = due.Document, due.NextChangeAt
	}
	values := projectContentVariables(document, content.Variables, eventContentModel.PageVisibilityPublic)
	for key, value := range values {
		if at, ok := value.(time.Time); ok {
			values[key] = at.Format(time.RFC3339Nano)
		}
	}
	images := u.renderBannerDimensions(ctx, eventID, document, before.Event.PreviewPicture)
	after, err := u.GetEventRenderManifest(ctx, eventID, slug, preview, time.Now().UTC())
	if err != nil {
		return EventRenderPageView{}, err
	}
	if after.Revision != revision || after.Audience != before.Audience {
		return EventRenderPageView{}, ErrRenderRevisionChanged
	}
	return EventRenderPageView{Revision: revision, Event: after.Event, Page: after.Page, Document: document, Variables: values, Images: images, NextChangeAt: nextChangeAt}, nil
}
