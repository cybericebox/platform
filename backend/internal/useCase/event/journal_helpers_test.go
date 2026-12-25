package event_test

import (
	"go.uber.org/mock/gomock"

	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
)

// allowJournal lets a mock-based test pass over the journal write: these tests
// check the change itself, the journal has its own integration tests.
func allowJournal(q *postgresMocks.MockQuerier) {
	q.EXPECT().CreateEventJournalEntry(gomock.Any(), gomock.Any()).Return(nil).AnyTimes()
}
