package event

import (
	"testing"

	"github.com/stretchr/testify/require"

	infraModel "github.com/cybericebox/platform/backend/internal/model/infrastructure"
	resourcesModel "github.com/cybericebox/platform/backend/internal/model/resources"
)

func TestGroupSizesNeedAGatewayOnlyForInternetLabs(t *testing.T) {
	pod := resourcesModel.Amount{CPUMillicores: 100, MemoryBytes: 128 << 20}
	vpnOnly, both := infraModel.GroupSizes{VPN: pod}, infraModel.GroupSizes{VPN: pod, Gateway: pod}
	closed, internet := infraModel.GroupPlan{}, infraModel.GroupPlan{InternetLabs: 1}

	require.True(t, groupSizesUsable(closed, vpnOnly, true))
	require.True(t, groupSizesUsable(internet, both, true))
	require.False(t, groupSizesUsable(internet, vpnOnly, true), "internet labs without a gateway size")
	require.False(t, groupSizesUsable(internet, infraModel.GroupSizes{VPN: pod, Gateway: resourcesModel.Amount{CPUMillicores: 100}}, true))
	require.False(t, groupSizesUsable(closed, infraModel.GroupSizes{Gateway: pod}, true), "no VPN size")
	require.False(t, groupSizesUsable(closed, vpnOnly, false))
}

func TestSizingFallsBackToFiveOnlyWhenUsersUnknown(t *testing.T) {
	require.Equal(t, 3, plannedUsers(8, 3, true, true))
	require.Equal(t, 8, plannedUsers(8, 3, true, false))
	require.Equal(t, 5, plannedUsers(0, 0, false, false))
	require.Equal(t, 1, plannedUsers(0, 0, true, true))
}
