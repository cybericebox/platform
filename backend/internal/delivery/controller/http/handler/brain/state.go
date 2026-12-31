package brain

import (
	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
)

// stateResponse is read only. A null limit means there is none; times are in seconds, sizes in bytes.
type stateResponse struct {
	// Supported is false when the connected cyber-brain tells nothing of its state: the page shows no such block.
	Supported bool                `json:"Supported"`
	Version   string              `json:"Version"`
	Limits    stateLimitsResponse `json:"Limits"`
	Usage     stateUsageResponse  `json:"Usage"`
}

type stateLimitsResponse struct {
	ChatsPerSubject       *int32 `json:"ChatsPerSubject"`
	AwakePerSubject       *int32 `json:"AwakePerSubject"`
	Awake                 *int32 `json:"Awake"`
	DiskBytes             *int64 `json:"DiskBytes"`
	DiskBytesPerChat      *int64 `json:"DiskBytesPerChat"`
	SleepAfterSeconds     *int64 `json:"SleepAfterSeconds"`
	RemoveAfterSeconds    *int64 `json:"RemoveAfterSeconds"`
	StatisticsKeptSeconds *int64 `json:"StatisticsKeptSeconds"`
}

type stateUsageResponse struct {
	ChatsAwake  int32 `json:"ChatsAwake"`
	ChatsAsleep int32 `json:"ChatsAsleep"`
	DiskBytes   int64 `json:"DiskBytes"`
}

// GetBrainState godoc
// @Summary  The version of cyber-brain, the limits of its installation and their use (read only)
// @Tags     brain
// @Produce  json
// @Success  200  {object}  response.Response{data=stateResponse}
// @Router   /brain/state [get]
func (h *Handler) state(ctx *gin.Context) {
	v, err := h.useCase.BrainState(ctx)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, stateResponse{
		Supported: v.Supported, Version: v.Version,
		Limits: stateLimitsResponse{
			ChatsPerSubject: v.ChatsPerSubject, AwakePerSubject: v.AwakePerSubject, Awake: v.Awake,
			DiskBytes: v.DiskBytes, DiskBytesPerChat: v.DiskBytesPerChat,
			SleepAfterSeconds: v.SleepAfter, RemoveAfterSeconds: v.RemoveAfter, StatisticsKeptSeconds: v.StatisticsKept,
		},
		Usage: stateUsageResponse{ChatsAwake: v.ChatsAwake, ChatsAsleep: v.ChatsAsleep, DiskBytes: v.DiskBytesUsed},
	})
}
