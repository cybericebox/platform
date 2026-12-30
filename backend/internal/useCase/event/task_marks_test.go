package event

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/gofrs/uuid"
	"go.uber.org/mock/gomock"

	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
)

func TestMarkTaskWrong(t *testing.T) {
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	u := &EventUseCase{repo: q}
	eventID, attachment, challenge := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())

	for _, comment := range []string{"   ", strings.Repeat("é", eventChallengeModel.MaxWrongMarkComment+1)} {
		if _, err := u.MarkTaskWrong(context.Background(), eventID, attachment, challenge, comment); !errors.Is(err, eventChallengeModel.ErrEventChallengeWrongMarkComment.Err()) {
			t.Fatalf("comment of %d bytes: err=%v", len(comment), err)
		}
	}

	q.EXPECT().SetExerciseTaskMark(gomock.Any(), gomock.Any()).Return(int64(0), nil)
	if _, err := u.MarkTaskWrong(context.Background(), eventID, attachment, challenge, "no such task"); !errors.Is(err, eventChallengeModel.ErrEventChallengeNotFound.Err()) {
		t.Fatalf("unknown task: err=%v", err)
	}

	q.EXPECT().SetExerciseTaskMark(gomock.Any(), gomock.Any()).Return(int64(1), nil)
	mark, err := u.MarkTaskWrong(context.Background(), eventID, attachment, challenge, "  wrong flag ")
	if err != nil || mark.Comment != "wrong flag" || mark.ChallengeID != challenge {
		t.Fatalf("mark=%+v err=%v", mark, err)
	}

	q.EXPECT().ClearExerciseTaskMark(gomock.Any(), gomock.Any()).Return(int64(0), nil)
	if err = u.UnmarkTaskWrong(context.Background(), eventID, challenge); err != nil {
		t.Fatalf("a task without a mark: %v", err)
	}
}
