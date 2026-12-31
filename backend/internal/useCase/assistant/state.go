package assistant

import (
	"context"

	brainv2 "github.com/cybericebox/cyber-brain-api/gen/cybericebox/brain/v2"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/durationpb"
)

// ServerStateView is the version of the connected brain, the limits of its installation and how much of them is used. All
// of it is read only. Supported is false without a connected brain that tells it: the page shows no such block. A nil
// limit means there is none.
type ServerStateView struct {
	Supported bool
	Version   string

	ChatsPerSubject, AwakePerSubject, Awake *int32
	DiskBytes, DiskBytesPerChat             *int64
	// Seconds.
	SleepAfter, RemoveAfter, StatisticsKept *int64

	ChatsAwake, ChatsAsleep int32
	DiskBytesUsed           int64
}

// BrainState reads the state of the connected brain.
func (u *UseCase) BrainState(ctx context.Context) (ServerStateView, error) {
	client, err := u.modelsClient(ctx)
	if err != nil || client == nil {
		return ServerStateView{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, inferenceTimeout)
	defer cancel()
	now, err := client.ServerState(ctx)
	if status.Code(err) == codes.Unimplemented {
		return ServerStateView{}, nil
	}
	if err != nil {
		return ServerStateView{}, inferenceError(err)
	}
	return stateView(now), nil
}

func stateView(in *brainv2.GetServerStateResponse) ServerStateView {
	limits, usage := in.GetLimits(), in.GetUsage()
	seconds := func(d *durationpb.Duration) *int64 {
		if d == nil {
			return nil
		}
		v := d.GetSeconds()
		return &v
	}
	out := ServerStateView{
		Supported: true, Version: in.GetVersion(),
		ChatsAwake: usage.GetChatsAwake(), ChatsAsleep: usage.GetChatsAsleep(), DiskBytesUsed: usage.GetDiskBytes(),
	}
	if limits != nil {
		out.ChatsPerSubject, out.AwakePerSubject, out.Awake = limits.ChatsPerSubject, limits.AwakePerSubject, limits.Awake
		out.DiskBytes, out.DiskBytesPerChat = limits.DiskBytes, limits.DiskBytesPerChat
		out.SleepAfter, out.RemoveAfter = seconds(limits.GetSleepAfter()), seconds(limits.GetRemoveAfter())
		out.StatisticsKept = seconds(limits.GetStatisticsKept())
	}
	return out
}
