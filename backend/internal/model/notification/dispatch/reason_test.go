package dispatchModel_test

import (
	"errors"
	"fmt"
	"testing"

	"github.com/stretchr/testify/require"

	dispatchModel "github.com/cybericebox/platform/backend/internal/model/notification/dispatch"
	"github.com/cybericebox/platform/backend/pkg/email"
)

func TestReasonCode(t *testing.T) {
	base := errors.New("boom")
	marked := dispatchModel.WithReason(dispatchModel.ReasonMailNotConfigured, base)
	require.ErrorIs(t, marked, base)
	require.Equal(t, "boom", marked.Error())
	for name, tc := range map[string]struct {
		err  error
		code string
	}{
		"marked, wrapped":         {fmt.Errorf("send: %w", marked), dispatchModel.ReasonMailNotConfigured},
		"skipped":                 {&dispatchModel.SkippedError{Message: "x", Code: dispatchModel.ReasonSkippedReservedDomain}, dispatchModel.ReasonSkippedReservedDomain},
		"deferred":                {&dispatchModel.DeferredError{Message: "x", Code: dispatchModel.ReasonDeferredRate}, dispatchModel.ReasonDeferredRate},
		"deferred without a code": {&dispatchModel.DeferredError{Message: "x"}, ""},
		"blocked destination":     {fmt.Errorf("send: %w", &email.SendError{Kind: email.FailureBlocked}), dispatchModel.ReasonSMTPDestinationBlocked},
		"a reply of the server":   {&email.SendError{Kind: email.FailureRejected}, ""},
		"anything else":           {base, ""},
		"none":                    {nil, ""},
	} {
		require.Equal(t, tc.code, dispatchModel.ReasonCode(tc.err), name)
	}
	require.NoError(t, dispatchModel.WithReason("x", nil))
}
