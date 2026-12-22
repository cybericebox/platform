package eventContentModel

import (
	"slices"
	"strings"
	"time"

	"github.com/gofrs/uuid"
)

// PageBlock is a thing a page may block until a person confirms it. The names are the capabilities the required forms
// block with (one mechanism, not two): the same string means the same thing in both places.
type PageBlock string

const (
	// BlockTasks: seeing the tasks, their files and hints.
	BlockTasks PageBlock = "challenge.view"
	// BlockAnswers: answering and opening hints.
	BlockAnswers PageBlock = "challenge.submit"
	// BlockMachines: stands, the lab links and the VPN profile of the event's tasks.
	BlockMachines PageBlock = "lab.access"
	// BlockTeamJoin: creating or joining a team.
	BlockTeamJoin PageBlock = "team.join_or_create"
	// BlockTeamManage: the captain's team management.
	BlockTeamManage PageBlock = "team.manage"
)

var pageBlocks = []PageBlock{BlockTasks, BlockAnswers, BlockMachines, BlockTeamJoin, BlockTeamManage}

// ValidPageBlock says the block is one the platform knows.
func ValidPageBlock(b PageBlock) bool { return slices.Contains(pageBlocks, b) }

// PageGate is the organiser's setting of a page that blocks things until it is confirmed. Version counts the
// confirmations the organiser asked for: a person confirmed version N, and a new version asks again.
type PageGate struct {
	PageID    uuid.UUID
	EventID   uuid.UUID
	Blocks    []PageBlock
	Version   int32
	UpdatedBy *uuid.UUID
	UpdatedAt time.Time
}

// Active says the page blocks something.
func (g PageGate) Active() bool { return len(g.Blocks) > 0 }

// CleanPageBlocks validates the list an organiser sends: known blocks, each once, in a stable order. An empty list
// switches the gate off.
func CleanPageBlocks(blocks []PageBlock) ([]PageBlock, error) {
	out := make([]PageBlock, 0, len(blocks))
	for _, block := range blocks {
		if !ValidPageBlock(block) {
			return nil, ErrPageInvalid.WithMessage("A page can block only tasks, answers, machines or the team").Err()
		}
		if !slices.Contains(out, block) {
			out = append(out, block)
		}
	}
	slices.SortFunc(out, func(a, b PageBlock) int { return slices.Index(pageBlocks, a) - slices.Index(pageBlocks, b) })
	return out, nil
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
}
