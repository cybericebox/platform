package auth_test

import (
	"testing"

	"github.com/stretchr/testify/require"

	authModel "github.com/cybericebox/backend/internal/model/auth"
	secondFactorModel "github.com/cybericebox/backend/internal/model/secondFactor"
	"github.com/cybericebox/backend/internal/useCase/auth"
)

// A session signed in long ago downloads the data after a confirmation on it.
func TestExportAfterAStepUp(t *testing.T) {
	e := newFactorEnv(t, true)
	_, err := e.uc.ExportMyData(e.ctx(), e.userID)
	wantErr(t, err, authModel.ErrAuthReauthRequired)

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
	wantErr(t, err, authModel.ErrAuthReauthRequired)

	require.NoError(t, e.totpStepUp(enrolment, 1))
	_, err = e.uc.ExportMyData(e.ctx(), e.userID)
	require.NoError(t, err)
}
