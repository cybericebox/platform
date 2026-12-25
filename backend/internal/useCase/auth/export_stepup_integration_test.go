package auth_test

import (
	"testing"

	"github.com/stretchr/testify/require"

	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	"github.com/cybericebox/platform/backend/internal/useCase/auth"
)

// A session downloads the data after a confirmation on it, the password one for an account without a factor.
func TestExportAfterAStepUp(t *testing.T) {
	e := newFactorEnv(t, true)
	_, err := e.uc.ExportMyData(e.ctx(), e.userID)
	wantErr(t, err, secondFactorModel.ErrStepUpRequired)

	_, err = e.uc.StepUp(e.ctx(), e.userID, auth.StepUpRequest{Method: secondFactorModel.MethodPassword, Password: factorPass})
	require.NoError(t, err)
	data, err := e.uc.ExportMyData(e.ctx(), e.userID)
	require.NoError(t, err)
	require.Equal(t, e.userID, data.Profile.ID)
}

// With a second factor the password confirms nothing, so it opens no export either; the factor does.
func TestExportWithASecondFactorNeedsIt(t *testing.T) {
	e := newFactorEnv(t, true)
	enrolment, _ := e.enrol(e.signedIn(0), factorPass)

	_, err := e.uc.StepUp(e.ctx(), e.userID, auth.StepUpRequest{Method: secondFactorModel.MethodPassword, Password: factorPass})
	wantErr(t, err, secondFactorModel.ErrStepUpMethodNotAllowed)
	_, err = e.uc.ExportMyData(e.ctx(), e.userID)
	wantErr(t, err, secondFactorModel.ErrStepUpRequired)

	require.NoError(t, e.totpStepUp(enrolment, 1))
	_, err = e.uc.ExportMyData(e.ctx(), e.userID)
	require.NoError(t, err)
}
