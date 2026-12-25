package exerciseModel

import (
	"bytes"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/gofrs/uuid"

	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
)

// Limits of a theory task.
const (
	MaxContentBlocks   = 100
	MaxContentBytes    = 200 << 10
	MaxBlockLabelRunes = 300
	maxFileNameRunes   = 255
)

var videoIDRe = map[EmbedProvider]*regexp.Regexp{
	EmbedYouTube: regexp.MustCompile(`^[A-Za-z0-9_-]{11}$`),
	EmbedVimeo:   regexp.MustCompile(`^[0-9]{6,12}$`),
}

// Limits of the media a theory task shows inside the page; a longer film is an embed.
const (
	MaxTheoryImageBytes     = 5 << 20
	MaxTheoryVideoBytes     = 50 << 20
	MaxTheorySubtitlesBytes = 1 << 20
)

// StoredFile is what the media check reads of a file.
type StoredFile interface {
	Size(id uuid.UUID) (int64, error)
	// Head is the first mediaModel.InlineHeadBytes of the content (fewer for a shorter file).
	Head(id uuid.UUID) ([]byte, error)
}

// ValidateContentMedia refuses what a theory task shows inside the page when it is over its limit or of a type a page
// does not take (pictures and posters: PNG, JPEG, WebP; films: MP4, WebM; subtitles: WebVTT), judged by the content and
// not the name. A block without a file yet passes: a draft keeps what is half-filled.
func (v Variant) ValidateContentMedia(files StoredFile) error {
	type kind struct {
		limit int64
		media string
	}
	picture, film, subtitles := kind{MaxTheoryImageBytes, "image/"}, kind{MaxTheoryVideoBytes, "video/"}, kind{MaxTheorySubtitlesBytes, "text/vtt"}
	for _, task := range v.Tasks {
		for i, block := range task.Content {
			check := func(id uuid.UUID, key string, want kind) error {
				if id == uuid.Nil {
					return nil
				}
				field := fmt.Sprintf("content[%d].%s", i+1, key)
				n, err := files.Size(id)
				if err != nil {
					return err
				}
				if n > want.limit {
					return forTask(ErrTheoryMediaTooLarge, task).WithPublicContext("field", field).WithPublicContext("limit", want.limit).Err()
				}
				head, err := files.Head(id)
				if err != nil {
					return err
				}
				if contentType, ok := mediaModel.InlineType(head); !ok || !strings.HasPrefix(contentType, want.media) || contentType == "image/gif" {
					// A page can show a GIF (a module cover), but the theory takes no animated picture.
					return forTask(ErrTheoryMediaType, task).WithPublicContext("field", field).Err()
				}
				return nil
			}
			var err error
			switch block.Type {
			case ContentImage:
				err = check(block.FileID, "file", picture)
			case ContentVideo:
				err = check(block.FileID, "file", film)
			}
			if err == nil && block.Poster != nil {
				err = check(block.Poster.FileID, "poster", picture)
			}
			if err == nil && block.Subtitles != nil {
				err = check(block.Subtitles.FileID, "subtitles", subtitles)
			}
			if err != nil {
				return err
			}
		}
	}
	return nil
}

// HasFile reports whether the block shows a stored file.
func (b ContentBlock) HasFile() bool {
	return b.Type == ContentImage || b.Type == ContentVideo || b.Type == ContentFile
}

// validateKind holds what a task of each kind may carry: a theory task is only read, a practice task has no content.
func validateKind(task Task) error {
	bad := func(field string) error {
		return forTask(ErrTaskKindInvalid, task).WithPublicContext("field", field).Err()
	}
	switch task.Kind {
	case "", TaskKindPractice:
		if len(task.Content) > 0 {
			return bad("content")
		}
		return nil
	case TaskKindTheory:
	default:
		return bad("kind")
	}
	switch {
	case task.Difficulty != "":
		return bad("difficulty")
	case task.Check.count() > 0:
		return bad("check")
	case len(task.Description) > 0 && string(task.Description) != "null":
		return bad("description")
	case len(task.Hints) > 0:
		return bad("hints")
	case len(task.Placeholders) > 0:
		return bad("placeholders")
	}
	return validateContent(task)
}

// validateContent checks the blocks of a theory task, naming the wrong one as content[n].key.
func validateContent(task Task) error {
	bad := func(field string) error {
		return forTask(ErrTheoryContentInvalid, task).WithPublicContext("field", field).Err()
	}
	if len(task.Content) > MaxContentBlocks {
		return bad("content")
	}
	total := 0
	for i, b := range task.Content {
		at := func(key string) error { return bad(fmt.Sprintf("content[%d].%s", i+1, key)) }
		total += len(b.Doc)
		if total > MaxContentBytes {
			return at("doc")
		}
		if !b.HasFile() && b.FileID != uuid.Nil {
			return at("file")
		}
		if b.HasFile() {
			if b.FileID == uuid.Nil {
				return at("file")
			}
			if !validLabel(b.Name, maxFileNameRunes) || strings.TrimSpace(b.Name) == "" || strings.ContainsAny(b.Name, `/\`) {
				return at("name")
			}
		} else if b.Name != "" {
			return at("name")
		}
		if b.Type != ContentText && len(b.Doc) > 0 {
			return at("doc")
		}
		if b.Type != ContentImage && b.Alt != "" || !validLabel(b.Alt, MaxBlockLabelRunes) {
			return at("alt")
		}
		if b.Type != ContentVideo && b.Type != ContentEmbed && b.Title != "" || !validLabel(b.Title, MaxBlockLabelRunes) {
			return at("title")
		}
		if b.Type != ContentImage && b.Type != ContentVideo && b.Type != ContentEmbed && b.Caption != "" || !validLabel(b.Caption, MaxBlockLabelRunes) {
			return at("caption")
		}
		if b.Poster != nil && (b.Type != ContentVideo && b.Type != ContentEmbed || !validFileRef(*b.Poster)) {
			return at("poster")
		}
		if b.Subtitles != nil && (b.Type != ContentVideo || !validFileRef(*b.Subtitles)) {
			return at("subtitles")
		}
		if b.Type != ContentEmbed && (b.Provider != "" || b.VideoID != "") {
			return at("provider")
		}
		switch b.Type {
		case ContentText:
			var doc map[string]any
			if json.Unmarshal(bytes.TrimSpace(b.Doc), &doc) != nil || doc == nil {
				return at("doc")
			}
			if hasSubstitutionInJSON(b.Doc) {
				return forTask(ErrSubstitutionNotAllowed, task).WithPublicContext("field", fmt.Sprintf("content[%d].doc", i+1)).Err()
			}
		case ContentImage, ContentVideo, ContentFile:
		case ContentEmbed:
			pattern, known := videoIDRe[b.Provider]
			if !known {
				return at("provider")
			}
			if !pattern.MatchString(b.VideoID) {
				return at("video_id")
			}
		default:
			return at("type")
		}
	}
	return nil
}

// validFileRef: a file of a block names a file and the name it is saved under.
func validFileRef(ref AttachmentRef) bool {
	return ref.FileID != uuid.Nil && validLabel(ref.Name, maxFileNameRunes) && strings.TrimSpace(ref.Name) != "" && !strings.ContainsAny(ref.Name, `/\`)
}

func validLabel(s string, limit int) bool {
	return utf8.RuneCountInString(s) <= limit && !strings.ContainsFunc(s, unicode.IsControl)
}

// hasTheoryContent: a theory task that is published shows something.
func hasTheoryContent(blocks []ContentBlock) bool {
	for _, b := range blocks {
		if b.Type != ContentText || hasTaskDescriptionContent(b.Doc) {
			return true
		}
	}
	return false
}
