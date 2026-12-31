package exercise_test

import (
	"context"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
	inboxUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/inbox"
)

type fakeProposalInbox struct {
	decided  []inboxUseCase.Proposal
	approved []bool
	by       []uuid.UUID
	err      error
}

func (f *fakeProposalInbox) ProposalSubmitted(context.Context, inboxUseCase.Proposal) error {
	return f.err
}
func (f *fakeProposalInbox) ProposalDecided(_ context.Context, p inboxUseCase.Proposal, approved bool, by uuid.UUID) error {
	f.decided, f.approved, f.by = append(f.decided, p), append(f.approved, approved), append(f.by, by)
	return f.err
}
func (f *fakeProposalInbox) ProposalReturned(_ context.Context, p inboxUseCase.Proposal, by uuid.UUID) error {
	f.decided, f.by = append(f.decided, p), append(f.by, by)
	return f.err
}
func (f *fakeProposalInbox) ProposalWithdrawn(context.Context, uuid.UUID) error { return f.err }

func (f *fakeProposalInbox) SharingClosed(context.Context, inboxUseCase.Proposal, uuid.UUID) error {
	return f.err
}

// TestRejectProposal_ReportsDecisionToInbox: the rejection reaches the inbox
// (resolving the admins' request, telling the proposer); an inbox failure
// never fails the already stored decision.
func TestRejectProposal_ReportsDecisionToInbox(t *testing.T) {
	for _, inboxErr := range []error{nil, errors.New("dispatch down")} {
		ctrl := gomock.NewController(t)
		q := postgresMocks.NewMockQuerier(ctrl)
		q.EXPECT().ListModuleAuthors(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
		proposalID, exerciseID, proposer, admin := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
		q.EXPECT().GetExerciseProposal(gomock.Any(), proposalID).Return(postgres.ExerciseProposal{
			ID: proposalID, ExerciseID: exerciseID, ProposedBy: uuid.NullUUID{UUID: proposer, Valid: true},
		}, nil)
		q.EXPECT().DecideExerciseProposal(gomock.Any(), gomock.Any()).Return(int64(1), nil)
		q.EXPECT().GetExerciseByID(gomock.Any(), exerciseID).Return(postgres.Exercise{ID: exerciseID, Name: "Web"}, nil)
		q.EXPECT().ListExerciseProposals(gomock.Any(), gomock.Any()).Return([]postgres.ListExerciseProposalsRow{{ID: proposalID, ExerciseID: exerciseID, Status: 2}}, nil)
		inbox := &fakeProposalInbox{err: inboxErr}
		uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: q, Media: newFakeMedia()})
		uc.SetProposalInbox(inbox)

		if _, err := uc.RejectProposal(context.Background(), exercise.Actor{UserID: admin}, proposalID, "later"); err != nil {
			t.Fatalf("RejectProposal: %v", err)
		}
		if len(inbox.decided) != 1 || inbox.approved[0] || inbox.by[0] != admin {
			t.Fatalf("inbox decision = %+v approved=%v by=%v", inbox.decided, inbox.approved, inbox.by)
		}
		got := inbox.decided[0]
		if got.ID != proposalID || got.ProposedBy != proposer || got.ExerciseName != "Web" || got.DecisionNote != "later" {
			t.Fatalf("proposal notice = %+v", got)
		}
	}
}
