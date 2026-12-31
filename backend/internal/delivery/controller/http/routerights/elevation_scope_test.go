package routerights_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/routerights"
)

type grantsOn struct{ module, event uuid.UUID }

func (g grantsOn) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	held := []rights.Grant{{Rights: []rights.Right{
		rights.ModuleList, rights.ModuleOpenFull, rights.ModuleCreate, rights.ModuleElevationDecide, rights.ModuleProposalsDecide, rights.InfraView, rights.InfraOperate,
	}}}
	return rights.Grants{Modules: map[uuid.UUID][]rights.Grant{g.module: held}, Events: map[uuid.UUID][]rights.Grant{g.event: held}}, nil
}

// The attack: the decisions of requests and proposals name no module in their address, so they admit whoever holds the
// right somewhere. A grant on one module or one event must therefore never hold these rights.
func TestAGrantOnOneModuleOrEventDecidesNothingByID(t *testing.T) {
	checker := rights.NewChecker(grantsOn{module: uuid.Must(uuid.NewV7()), event: uuid.Must(uuid.NewV7())}, rights.FactorsOff, nil)
	for _, route := range []struct{ method, path string }{
		{"GET", "/exercises/elevations"},
		{"GET", "/exercises/elevations/pending-count"},
		{"GET", "/exercises/elevations/:elevationID"},
		{"POST", "/exercises/elevations/:elevationID/approve"},
		{"POST", "/exercises/elevations/:elevationID/reject"},
		{"GET", "/resource-requests"},
		{"GET", "/resource-requests/:kind/:requestID"},
		{"GET", "/exercises/proposals"},
		{"POST", "/exercises/proposals/:proposalID/approve"},
		{"POST", "/exercises/proposals/:proposalID/reject"},
		{"POST", "/exercises/proposals/:proposalID/return"},
	} {
		verdict, _, listed, err := routerights.Admit(context.Background(), checker, nil, routerights.Request{
			UserID: uuid.Must(uuid.NewV7()), Method: route.method, Path: route.path,
			Decl: authz.AnyOf(authz.SourceCatalog, authz.ExercisesRead), Param: func(string) string { return "" },
		})
		require.NoError(t, err)
		require.True(t, listed, route.path)
		require.Equal(t, routerights.Refused, verdict, "%s %s", route.method, route.path)
	}
}
