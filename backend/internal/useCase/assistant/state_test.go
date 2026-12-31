package assistant_test

import (
	"context"
	"testing"
	"time"

	brainv2 "github.com/cybericebox/cyber-brain-api/gen/cybericebox/brain/v2"
	"github.com/stretchr/testify/require"
	"google.golang.org/protobuf/types/known/durationpb"

	"github.com/cybericebox/platform/backend/internal/useCase/assistant"
)

// The roles reach the page as the brain describes them.
func TestRolesAreShownAsTheBrainDescribesThem(t *testing.T) {
	r := newV2Rig(t)
	r.brain.SetRoles([]*brainv2.Role{
		{Key: "first", Group: "g", Title: map[string]string{"uk": "Перша", "en": "First"}, WithoutModel: &brainv2.Role_MainModel{MainModel: true}},
		{Key: "second", WithoutModel: &brainv2.Role_OtherRole{OtherRole: "first"}, NeedsPictures: true, NotInUse: true},
		{Key: "third", WithoutModel: &brainv2.Role_LeftOut{LeftOut: true}},
	}, &brainv2.RoleGroup{Key: "g", Title: map[string]string{"en": "A group"}})

	view, err := r.uc.Inference(context.Background())
	require.NoError(t, err)
	require.Len(t, view.RoleList, 3)
	require.Equal(t, assistant.RoleDescriptionView{Key: "first", Group: "g", Title: map[string]string{"uk": "Перша", "en": "First"},
		StandIn: assistant.StandInMain}, view.RoleList[0])
	require.Equal(t, assistant.RoleDescriptionView{Key: "second", StandIn: assistant.StandInRole, StandInRoleKey: "first",
		NeedsPictures: true, NotInUse: true}, view.RoleList[1])
	require.Equal(t, assistant.StandInNone, view.RoleList[2].StandIn)
	require.Equal(t, []assistant.RoleGroupView{{Key: "g", Title: map[string]string{"en": "A group"}}}, view.RoleGroups)
}

// The state of the server is read; a limit it does not set stays empty.
func TestTheStateOfTheBrain(t *testing.T) {
	r := newV2Rig(t)
	perSubject := int32(3)
	r.brain.SetServerState(&brainv2.GetServerStateResponse{Version: "test",
		Limits: &brainv2.Limits{ChatsPerSubject: &perSubject, SleepAfter: durationpb.New(time.Hour)},
		Usage:  &brainv2.Usage{ChatsAwake: 1, ChatsAsleep: 2, DiskBytes: 10}})

	state, err := r.uc.BrainState(context.Background())
	require.NoError(t, err)
	hour := int64(3600)
	require.Equal(t, assistant.ServerStateView{Supported: true, Version: "test", ChatsPerSubject: &perSubject, SleepAfter: &hour,
		ChatsAwake: 1, ChatsAsleep: 2, DiskBytesUsed: 10}, state)
}
