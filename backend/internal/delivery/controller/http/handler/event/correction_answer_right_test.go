package event_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// acceptUC may decide on attempts; whether it may read answers is noAnswers.
type acceptUC struct {
	*accessContractUC
	noAnswers bool
	askedFor  []uuid.UUID
	accepted  string
}

func (u *acceptUC) RequireEventRight(_ context.Context, _, _ uuid.UUID, right rights.Right) error {
	if u.noAnswers && right == rights.EventAnswersView {
		return eventManagerModel.ErrEventManagementForbidden.Err()
	}
	return nil
}

func (u *acceptUC) SolutionAttemptAnswer(_ context.Context, _, _ uuid.UUID, challengeID *uuid.UUID) (string, error) {
	u.askedFor = append(u.askedFor, *challengeID)
	return "flag{sent}", nil
}

func (u *acceptUC) PreviewAcceptAnswer(_ context.Context, in eventUseCase.QuestionCorrectionInput) (eventUseCase.CorrectionPreview, error) {
	u.accepted = in.Answer
	return eventUseCase.CorrectionPreview{Fingerprint: "f", AttemptsJudged: 1}, nil
}

func (u *acceptUC) SolutionAttemptRightAnswers(context.Context, uuid.UUID, uuid.UUID) ([]string, error) {
	return []string{"flag{right}"}, nil
}

func TestTheRightAnswerOfAnAttemptNeedsTheRightToReadAnswers(t *testing.T) {
	actor := uuid.Must(uuid.NewV7())
	url := "/api/events/" + uuid.Must(uuid.NewV7()).String() + "/manage/solution-attempts/" + uuid.Must(uuid.NewV7()).String() + "/right-answer"
	for name, noAnswers := range map[string]bool{"may read answers": false, "may not": true} {
		u := &acceptUC{accessContractUC: &accessContractUC{}, noAnswers: noAnswers}
		w := httptest.NewRecorder()
		routerAs(u, u.accessContractUC, actor).ServeHTTP(w, httptest.NewRequest(http.MethodGet, url, nil))
		if noAnswers {
			require.Equal(t, http.StatusForbidden, w.Code, name)
			require.NotContains(t, w.Body.String(), "flag{right}", name)
			continue
		}
		require.Equal(t, http.StatusOK, w.Code, name)
		require.Contains(t, w.Body.String(), "flag{right}", name)
		require.Equal(t, "private, no-store", w.Header().Get("Cache-Control"), name)
	}
}

func TestAcceptingWhatAnAttemptSentNeedsTheRightToReadAnswers(t *testing.T) {
	actor, challenge, attempt := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	url := "/api/events/" + uuid.Must(uuid.NewV7()).String() + "/manage/question-corrections/preview"
	body := `{"ChallengeID":"` + challenge.String() + `","Kind":"answer","AttemptID":"` + attempt.String() + `"}`
	for name, noAnswers := range map[string]bool{"may read answers": false, "may not": true} {
		u := &acceptUC{accessContractUC: &accessContractUC{}, noAnswers: noAnswers}
		w := httptest.NewRecorder()
		routerAs(u, u.accessContractUC, actor).ServeHTTP(w, httptest.NewRequest(http.MethodPost, url, strings.NewReader(body)))
		require.NotContains(t, w.Body.String(), "flag{sent}", name)
		if noAnswers {
			require.Equal(t, http.StatusForbidden, w.Code, name)
			require.Empty(t, u.askedFor, name)
			require.Empty(t, u.accepted, name)
			continue
		}
		require.Equal(t, http.StatusOK, w.Code, name)
		require.Equal(t, []uuid.UUID{challenge}, u.askedFor, "the attempt is looked for in the task being corrected")
		require.Equal(t, "flag{sent}", u.accepted, name)
	}
}
