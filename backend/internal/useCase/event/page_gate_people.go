package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/pkg/pagination"
)

// The states of a person against a page that blocks, at its current version.
const (
	PageGateAgreed  = "agreed"
	PageGateWaiting = "waiting"
	PageGateWaived  = "waived"
)

// PageGatePeopleFilter narrows the organizer's list; a zero value means no filter.
type PageGatePeopleFilter struct {
	EventID, PageID uuid.UUID
	State, Search   string
	Cursor          uuid.UUID
	PageSize        int
	// HideEmails: the caller sees the addresses masked, so does not find people by them.
	HideEmails bool
}

// PageGatePerson is one person the page asks. Name is what organizers see elsewhere: the person's name, else the
// participant's public name.
type PageGatePerson struct {
	UserID   uuid.UUID
	Name     string
	Email    string
	TeamName string
	State    string
	// At is when they agreed or were waived; nil while the page waits for them.
	At *time.Time
}

// PageGatePeopleCounts counts everybody the page asks, whatever the filters.
type PageGatePeopleCounts struct {
	Total, Agreed, Waiting, Waived int64
}

// PageGatePeopleView is one step of the list. Total counts the rows matching the filters.
type PageGatePeopleView struct {
	Items      []PageGatePerson
	NextCursor uuid.UUID
	HasMore    bool
	Total      int64
	Counts     PageGatePeopleCounts
}

// ListEventPageGatePeople says who agreed with a page that blocks and who has not. A page that was never set to block
// asks nobody.
func (u *EventUseCase) ListEventPageGatePeople(ctx context.Context, f PageGatePeopleFilter) (PageGatePeopleView, error) {
	if _, err := u.eventPage(ctx, f.EventID, f.PageID); err != nil {
		return PageGatePeopleView{}, err
	}
	limit := f.PageSize
	if limit <= 0 || limit > pagination.MaxPageSize {
		limit = pagination.DefaultPageSize
	}
	curTs, curID := cursorSentinelTime, maxUUID
	if f.Cursor != uuid.Nil {
		if row, err := u.participants.Get(ctx, f.EventID, f.Cursor); err == nil {
			curTs, curID = row.CreatedAt, row.UserID
		}
	}
	rows, err := u.pageGates.People(ctx, postgres.ListEventPageGatePeopleParams{EventID: f.EventID, PageID: f.PageID,
		State: f.State, Search: f.Search, HideEmails: f.HideEmails, CursorCreatedAt: curTs, CursorID: curID, LimitVal: int32(limit + 1)})
	if err != nil {
		return PageGatePeopleView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list the people of a page").Err()
	}
	total, agreed, waived, err := u.pageGates.Counts(ctx, f.EventID, f.PageID)
	if err != nil {
		return PageGatePeopleView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count page confirmations").Err()
	}
	out := PageGatePeopleView{Items: []PageGatePerson{}, Counts: PageGatePeopleCounts{Total: total, Agreed: agreed, Waived: waived, Waiting: total - agreed - waived}}
	if len(rows) > limit {
		out.HasMore, rows = true, rows[:limit]
		out.NextCursor = rows[limit-1].UserID
	}
	for _, row := range rows {
		out.Total = row.MatchingTotal
		person := PageGatePerson{UserID: row.UserID, Name: row.FullName, Email: row.Email, TeamName: row.TeamName, State: row.State}
		if person.Name == "" {
			person.Name = row.PublicName
		}
		switch {
		case row.State == PageGateAgreed && row.ConfirmedAt.Valid:
			person.At = &row.ConfirmedAt.Time
		case row.State == PageGateWaived && row.WaivedAt.Valid:
			person.At = &row.WaivedAt.Time
		}
		out.Items = append(out.Items, person)
	}
	return out, nil
}
