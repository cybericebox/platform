package eventAnalytics

import (
	"context"
	"io"
	"strings"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

const (
	// maxFileRows bounds one table of the archive.
	maxFileRows = 100_000
	// maxFileCases bounds the fair play cases of the archive.
	maxFileCases = 10_000
	// maxFilePartners and maxFileLogoBytes bound the logos drawn into a report.
	maxFilePartners  = 16
	maxFileLogoBytes = 5 << 20
)

// FileStore is the statement port of the archive.
type FileStore interface {
	FileParticipants(ctx context.Context, eventID uuid.UUID) ([]eventAnalyticsRepo.FileParticipant, error)
	FileAttempts(ctx context.Context, eventID uuid.UUID, limit int32) ([]eventAnalyticsRepo.FileAttempt, error)
	FileHints(ctx context.Context, eventID uuid.UUID) ([]eventAnalyticsRepo.FileHint, error)
	FileFormAnswers(ctx context.Context, eventID uuid.UUID) ([]eventAnalyticsRepo.FileFormAnswer, error)
	FileCases(ctx context.Context, eventID uuid.UUID, limit int32) ([]eventAnalyticsRepo.FileCase, error)
}

type (
	// Media reads the pictures of an event (satisfied by the media use case).
	Media interface {
		GetReferences(ctx context.Context, refType string, refID uuid.UUID) ([]uuid.UUID, error)
		StreamFile(ctx context.Context, fileID uuid.UUID) (io.ReadCloser, mediaModel.File, error)
	}

	// Content reads the pages of an event (satisfied by *eventContentRepo.Repository).
	Content interface {
		GetSettings(ctx context.Context, eventID uuid.UUID) (eventContentModel.Settings, error)
		List(ctx context.Context, eventID uuid.UUID) ([]eventContentModel.Page, error)
	}

	// Journal writes the log of the organisers' actions (satisfied by *eventJournalRepo.Repository).
	Journal interface {
		Append(ctx context.Context, entry eventJournalModel.Entry) error
	}
)

// FileRights is what the reader of a file may see in it, by their rights at the event. Every column of personal data
// or of answers needs its own right: the right to export gives none of them.
type FileRights struct {
	// People: names of participants.
	People bool
	// Emails: full e-mail addresses, the right to personal data, which the sensitive questions of a form need too;
	// Forms: answers in the registration form. Both need People too.
	Emails, Forms bool
	// Attempts: opened hints, as the page of opened hints shows them; Answers: the attempts with their text and the
	// manual decisions with their reasons, as the page of attempts shows them.
	Attempts, Answers bool
	// Fairplay: cases of fair play.
	Fairplay bool
}

// EventAnalyticsFileRights reads what the viewer may see now.
func (u *EventAnalyticsUseCase) EventAnalyticsFileRights(ctx context.Context, eventID uuid.UUID, viewer rbac.Claims) (FileRights, error) {
	var out FileRights
	for _, level := range []struct {
		right rights.Right
		dst   *bool
	}{
		{rights.EventStatsPeople, &out.People},
		{rights.EventParticipantsPersonal, &out.Emails},
		{rights.EventFormsAnswers, &out.Forms},
		{rights.EventAttemptsView, &out.Attempts},
		{rights.EventAnswersView, &out.Answers},
		{rights.EventFairplayView, &out.Fairplay},
	} {
		held, err := rights.Can(ctx, viewer.UserID, level.right, rights.Event(eventID))
		if err != nil {
			return FileRights{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read your rights").Err()
		}
		*level.dst = held
	}
	out.Emails, out.Forms = out.Emails && out.People, out.Forms && out.People
	return out, nil
}

// EventBrandView is what a report carries of the event's own look. A picture that cannot be read is left out.
type EventBrandView struct {
	Logo     []byte
	Partners []PartnerView
}

type PartnerView struct {
	Name string
	Logo []byte
}

// GetEventAnalyticsBrand reads the event's logo and the logos of its partners from the published pages.
func (u *EventAnalyticsUseCase) GetEventAnalyticsBrand(ctx context.Context, eventID uuid.UUID) EventBrandView {
	var out EventBrandView
	if u.media == nil {
		return out
	}
	if ids, err := u.media.GetReferences(ctx, mediaModel.RefTypeEventLogo, eventID); err == nil && len(ids) > 0 {
		out.Logo = u.picture(ctx, ids[0])
	}
	if u.content == nil {
		return out
	}
	owned, err := u.media.GetReferences(ctx, mediaModel.RefTypeEventContentImage, eventID)
	if err != nil {
		return out
	}
	// Only the event's own pictures are read, by the id their address ends with.
	files := make(map[string]uuid.UUID, len(owned))
	for _, id := range owned {
		files[id.String()] = id
	}
	var documents []eventContentModel.Document
	if settings, err := u.content.GetSettings(ctx, eventID); err == nil {
		documents = append(documents, settings.Landing)
	}
	if pages, err := u.content.List(ctx, eventID); err == nil {
		for _, page := range pages {
			if page.PublishedAt != nil {
				documents = append(documents, page.Document)
			}
		}
	}
	seen := map[string]bool{}
	for _, document := range documents {
		for _, block := range document.Blocks {
			if block.Type != eventContentModel.BlockPartners {
				continue
			}
			for _, group := range block.Groups {
				for _, logo := range group.Items {
					name := logo.ImageURL[strings.LastIndex(logo.ImageURL, "/")+1:]
					id, ok := files[name]
					if !ok || seen[name] || len(out.Partners) >= maxFilePartners {
						continue
					}
					seen[name] = true
					out.Partners = append(out.Partners, PartnerView{Name: logo.Name, Logo: u.picture(ctx, id)})
				}
			}
		}
	}
	return out
}

func (u *EventAnalyticsUseCase) picture(ctx context.Context, fileID uuid.UUID) []byte {
	reader, _, err := u.media.StreamFile(ctx, fileID)
	if err != nil {
		return nil
	}
	defer func() { _ = reader.Close() }()
	data, err := io.ReadAll(io.LimitReader(reader, maxFileLogoBytes+1))
	if err != nil || len(data) > maxFileLogoBytes {
		return nil
	}
	return data
}

// EventArchiveView is what the archive holds besides the story. A table the reader may not see is nil.
type EventArchiveView struct {
	Participants []eventAnalyticsRepo.FileParticipant
	Attempts     []eventAnalyticsRepo.FileAttempt
	Hints        []eventAnalyticsRepo.FileHint
	Cases        []eventAnalyticsRepo.FileCase
	Questions    []eventContentModel.Block
	FormAnswers  []eventAnalyticsRepo.FileFormAnswer
}

// GetEventAnalyticsArchive reads the tables of the archive the reader has the rights for.
func (u *EventAnalyticsUseCase) GetEventAnalyticsArchive(ctx context.Context, eventID uuid.UUID, may FileRights) (EventArchiveView, error) {
	var out EventArchiveView
	fail := func(err error, what string) (EventArchiveView, error) {
		return EventArchiveView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read " + what).Err()
	}
	var err error
	if may.People {
		if out.Participants, err = u.store.FileParticipants(ctx, eventID); err != nil {
			return fail(err, "event participants")
		}
		if !may.Emails {
			for i := range out.Participants {
				out.Participants[i].Email = ""
			}
		}
	}
	// Without the right to read answers neither they nor the decisions about them are read at all.
	if may.Answers {
		if out.Attempts, err = u.store.FileAttempts(ctx, eventID, maxFileRows); err != nil {
			return fail(err, "event answers")
		}
		if !may.People {
			for i := range out.Attempts {
				out.Attempts[i].Name = ""
			}
		}
	}
	if may.Attempts {
		if out.Hints, err = u.store.FileHints(ctx, eventID); err != nil {
			return fail(err, "opened hints")
		}
		if !may.People {
			for i := range out.Hints {
				out.Hints[i].Name = ""
			}
		}
	}
	if may.Fairplay {
		if out.Cases, err = u.store.FileCases(ctx, eventID, maxFileCases); err != nil {
			return fail(err, "fair play cases")
		}
	}
	if may.Forms {
		versions, verr := u.store.RegistrationFormVersions(ctx, eventID)
		if verr != nil {
			return fail(verr, "the registration form")
		}
		// The questions of every version; the newest definition of a key wins. A sensitive question needs the right
		// to personal data too, and once sensitive in any version it stays so.
		index, sensitive := map[string]int{}, map[string]bool{}
		for _, version := range versions {
			for _, block := range version.Blocks {
				if block.Type == eventContentModel.BlockField && block.Sensitive {
					sensitive[block.Key] = true
				}
			}
		}
		for _, version := range versions {
			for _, block := range version.Blocks {
				if block.Type != eventContentModel.BlockField || block.Key == "" || (sensitive[block.Key] && !may.Emails) {
					continue
				}
				if i, ok := index[block.Key]; ok {
					out.Questions[i] = block
					continue
				}
				index[block.Key] = len(out.Questions)
				out.Questions = append(out.Questions, block)
			}
		}
		if out.FormAnswers, err = u.store.FileFormAnswers(ctx, eventID); err != nil {
			return fail(err, "registration answers")
		}
		if !may.Emails {
			for i := range out.FormAnswers {
				out.FormAnswers[i].Answers = eventContentModel.WithoutSensitiveAnswers(out.FormAnswers[i].Answers, sensitive)
			}
		}
	}
	return out, nil
}

// RequireEventAnalyticsFiles says whether the files of the event may be made: only after the finish.
func (u *EventAnalyticsUseCase) RequireEventAnalyticsFiles(ctx context.Context, eventID uuid.UUID) error {
	e, err := u.event(ctx, eventID)
	if err != nil {
		return err
	}
	finish := e.Lifecycle.EffectiveFinishAt()
	if finish == nil || u.now().Before(*finish) {
		return eventAnalyticsModel.ErrEventAnalyticsReportNotReady.Err()
	}
	return nil
}

// JournalEventAnalyticsFile records that a file of the event was made: which one and whether it carries a password,
// never the password itself. The download goes on when the entry cannot be written.
func (u *EventAnalyticsUseCase) JournalEventAnalyticsFile(ctx context.Context, eventID, actorID uuid.UUID, kind string, protected bool) error {
	if u.journal == nil {
		return nil
	}
	id, err := uuid.NewV7()
	if err != nil {
		return err
	}
	return u.journal.Append(ctx, eventJournalModel.Entry{
		ID: id, EventID: eventID, At: u.now().UTC(), ActorID: actorID, Action: eventJournalModel.ActionReportDownloaded,
		ObjectType: eventJournalModel.ObjectEvent, ObjectID: eventID, After: eventJournalModel.Facts{"file": kind, "protected": protected},
	})
}
