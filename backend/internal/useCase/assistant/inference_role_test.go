package assistant_test

import (
	"context"
	"strings"
	"testing"

	cbclient "github.com/cybericebox/cyber-brain-api/client"
	brainv2 "github.com/cybericebox/cyber-brain-api/gen/cybericebox/brain/v2"
	"github.com/stretchr/testify/require"

	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	"github.com/cybericebox/platform/backend/internal/useCase/assistant"
)

// One role is changed or removed at a time, and no other role loses its model or its server by it.
func TestOneRoleIsChangedAloneAndTheOthersStay(t *testing.T) {
	r := newV2Rig(t)
	ctx := context.Background()
	// The roles are whatever the brain lists.
	r.brain.SetRoles([]*brainv2.Role{{Key: "first"}, {Key: "second"}, {Key: "third"}})
	text := func(v string) *string { return &v }
	mainKey, roleKey := cbclient.AccessKey("sk-main"), cbclient.AccessKey("sk-role")
	set, err := r.uc.SetInference(ctx, assistant.InferenceInput{Protocol: text("openai"), BaseURL: text("https://main.example.org"),
		AccessKey: &mainKey, Model: text("big")}, "")
	require.NoError(t, err)

	own := assistant.RoleInput{Protocol: "anthropic", BaseURL: "https://small.example.org", AccessKey: &roleKey, Model: "small"}
	set, err = r.uc.SetInferenceRole(ctx, "first", own, set.Revision)
	require.NoError(t, err)
	require.Equal(t, assistant.RoleServerView{Protocol: "anthropic", BaseURL: "https://small.example.org", Model: "small", KeySet: true}, set.RoleServers["first"])

	// The server of the setting with an empty key: the key of the setting serves, so it is a model there.
	empty := cbclient.AccessKey("")
	set, err = r.uc.SetInferenceRole(ctx, "second", assistant.RoleInput{Protocol: "openai", BaseURL: "https://main.example.org", AccessKey: &empty, Model: "coding"}, set.Revision)
	require.NoError(t, err)
	require.Equal(t, "coding", set.RoleModels["second"])
	require.NotContains(t, set.RoleServers, "second")
	require.True(t, set.RoleServers["first"].KeySet, "the other role keeps its server and its key")

	set, err = r.uc.SetInferenceRole(ctx, "third", assistant.RoleInput{Model: "next"}, set.Revision)
	require.NoError(t, err)
	require.Equal(t, map[string]string{"second": "coding", "third": "next"}, set.RoleModels)
	require.True(t, set.RoleServers["first"].KeySet)

	// The model of the role changes, its key is not sent again.
	set, err = r.uc.SetInferenceRole(ctx, "first", assistant.RoleInput{Protocol: "anthropic", BaseURL: "https://small.example.org", Model: "smaller"}, set.Revision)
	require.NoError(t, err)
	require.Equal(t, "smaller", set.RoleServers["first"].Model)
	require.True(t, set.RoleServers["first"].KeySet)

	// The general form of the setting cannot wipe the roles it does not name.
	set, err = r.uc.SetInference(ctx, assistant.InferenceInput{Model: text("bigger"), RoleModels: map[string]string{}}, set.Revision)
	require.NoError(t, err)
	require.Len(t, set.RoleModels, 2)
	set, err = r.uc.SetInference(ctx, assistant.InferenceInput{RoleModels: map[string]string{"second": ""}}, set.Revision)
	require.NoError(t, err)
	require.Equal(t, map[string]string{"third": "next"}, set.RoleModels)
	require.Contains(t, set.RoleServers, "first")

	// A change made on an older reading is refused, and nothing changes.
	stale := set.Revision
	set, err = r.uc.RemoveInferenceRole(ctx, "third", stale)
	require.NoError(t, err)
	require.Empty(t, set.RoleModels)
	require.Contains(t, set.RoleServers, "first")
	_, err = r.uc.RemoveInferenceRole(ctx, "first", stale)
	require.ErrorIs(t, err, assistantModel.ErrBrainInferenceChanged.Err())

	// A refusal says which role and which field; the key is nowhere.
	_, err = r.uc.SetInferenceRole(ctx, "first", assistant.RoleInput{Protocol: "anthropic", BaseURL: "https://moved.example.org", Model: "small"}, "")
	require.ErrorIs(t, err, assistantModel.ErrBrainInference.Err())
	require.Equal(t, "first", publicContext(err)["role"])
	require.Equal(t, "AccessKey", publicContext(err)["field"])
	_, err = r.uc.SetInferenceRole(ctx, "unknown_role", assistant.RoleInput{Model: "x"}, "")
	require.ErrorIs(t, err, assistantModel.ErrBrainInference.Err())

	check, err := r.uc.CheckInferenceRole(ctx, "first", assistant.RoleInput{Protocol: "anthropic", BaseURL: "https://small.example.org", Model: "tried"})
	require.NoError(t, err)
	require.Equal(t, []assistant.ModelCheck{{Model: "tried", Role: "first"}}, check.Checks)

	set, err = r.uc.RemoveInferenceRole(ctx, "first", "")
	require.NoError(t, err)
	require.Empty(t, set.RoleServers)

	require.NotContains(t, strings.Join(own.Fields("first"), ","), "sk-role")
	require.Equal(t, []string{"Role.first", "AccessKey", "BaseURL", "Model", "Protocol"}, own.Fields("first"))
}
