package eventContentModel

import (
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/gofrs/uuid"
)

// PageBlock is a thing a page may block until a person confirms it. The names are the capabilities the required forms
// block with (one mechanism, not two): the same string means the same thing in both places.
type PageBlock string

const (
	// BlockTasks: the tasks with everything in them: the board, texts, files, hints, answers, stands and the VPN profile.
	// There is no narrower block on the tasks.
	BlockTasks PageBlock = "challenge.view"
	// BlockTeamJoin: creating or joining a team.
	BlockTeamJoin PageBlock = "team.join_or_create"
	// BlockTeamManage: the captain's team management.
	BlockTeamManage PageBlock = "team.manage"
)

var pageBlocks = []PageBlock{BlockTasks, BlockTeamJoin, BlockTeamManage}

// ValidPageBlock says the block is one the platform knows.
func ValidPageBlock(b PageBlock) bool { return slices.Contains(pageBlocks, b) }

// PageGate is the organiser's setting of a page that blocks things until it is confirmed. Version counts the
// confirmations the organiser asked for: a person confirmed version N, and a new version asks again.
type PageGate struct {
	PageID  uuid.UUID
	EventID uuid.UUID
	Blocks  []PageBlock
	Version int32
	// AgreeText is the organiser's own text of the button of agreement; empty: the default of the site.
	AgreeText string
	// AgreeAlign is where that button stands: left, center or right.
	AgreeAlign string
	// AgreedText is its text once the person has agreed; empty: the default of the site.
	AgreedText string
	UpdatedBy  *uuid.UUID
	UpdatedAt  time.Time
}

// Active says the page blocks something.
func (g PageGate) Active() bool { return len(g.Blocks) > 0 }

// CleanPageBlocks validates the list an organiser sends: known blocks, each once, in a stable order. An empty list
// switches the gate off.
func CleanPageBlocks(blocks []PageBlock) ([]PageBlock, error) {
	out := make([]PageBlock, 0, len(blocks))
	for _, block := range blocks {
		if !ValidPageBlock(block) {
			return nil, ErrPageInvalid.WithMessage("A page can block only the tasks or the team").Err()
		}
		if !slices.Contains(out, block) {
			out = append(out, block)
		}
	}
	slices.SortFunc(out, func(a, b PageBlock) int { return slices.Index(pageBlocks, a) - slices.Index(pageBlocks, b) })
	return out, nil
}

// MaxAgreeTextRunes bounds the text of the button of agreement.
const MaxAgreeTextRunes = 40

// CleanAgreeText trims the text an organiser puts on the button of agreement: one short line. Empty brings the default back.
func CleanAgreeText(text string) (string, error) {
	return cleanButtonText(text, "button_text")
}

// CleanAgreedText is CleanAgreeText for the text of the button after the agreement.
func CleanAgreedText(text string) (string, error) {
	return cleanButtonText(text, "agreed_text")
}

func cleanButtonText(text, field string) (string, error) {
	text = strings.TrimSpace(text)
	if !utf8.ValidString(text) || utf8.RuneCountInString(text) > MaxAgreeTextRunes || strings.ContainsFunc(text, func(r rune) bool {
		return unicode.IsControl(r) || unicode.In(r, unicode.Zl, unicode.Zp, unicode.Bidi_Control)
	}) {
		return "", ErrPageButtonTextInvalid.WithPublicContext("field", field).Err()
	}
	return text, nil
}

// The places of the button of agreement.
const (
	AgreeLeft   = "left"
	AgreeCenter = "center"
	AgreeRight  = "right"
)

// CleanAgreeAlign accepts a place of the button; empty brings the default (left) back.
func CleanAgreeAlign(align string) (string, error) {
	switch align {
	case "":
		return AgreeLeft, nil
	case AgreeLeft, AgreeCenter, AgreeRight:
		return align, nil
	}
	return "", ErrPageInvalid.WithMessage("The button stands left, in the center or right").Err()
}

// CleanWaiveReason trims the reason an organiser gives for waiving a confirmation; it must not be empty, because the
// waiver is a line of the log that has to say why.
func CleanWaiveReason(reason string) (string, error) {
	reason = strings.TrimSpace(reason)
	if reason == "" || len([]rune(reason)) > 500 {
		return "", ErrPageInvalid.WithMessage("Say why the confirmation is waived (up to 500 characters)").Err()
	}
	return reason, nil
}

// PageConfirmation is what a person did with a gated page: confirmed a version, or was waived by an organiser.
type PageConfirmation struct {
	PageID           uuid.UUID
	EventID          uuid.UUID
	UserID           uuid.UUID
	ConfirmedVersion *int32
	ConfirmedAt      *time.Time
	WaivedVersion    *int32
	WaivedBy         *uuid.UUID
	WaivedAt         *time.Time
	WaiveReason      string
}

// PendingPage is a gated page a person has not confirmed (and nobody waived) at its current version.
type PendingPage struct {
	PageID  uuid.UUID
	Slug    string
	Title   string
	Blocks  []PageBlock
	Version int32
	// AgreeText and AgreeAlign: see PageGate.
	AgreeText  string
	AgreeAlign string
}

// AgreedPage is a gated page a person has agreed to at its current version.
type AgreedPage struct {
	PageID uuid.UUID
	Slug   string
	Title  string
	// AgreedText and AgreeAlign: see PageGate.
	AgreedText string
	AgreeAlign string
	AgreedAt   time.Time
}
