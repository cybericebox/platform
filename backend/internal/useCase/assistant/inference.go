package assistant

// Where the models of Cyber Brain come from: the brain keeps the setting and the access key. The platform passes a change
// through and keeps nothing of it: not in its database, its logs, its errors or its journal.

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	cbchat "github.com/cybericebox/cyber-brain-api/chat"
	cbclient "github.com/cybericebox/cyber-brain-api/client"
	brainv2 "github.com/cybericebox/cyber-brain-api/gen/cybericebox/brain/v2"
	"github.com/rs/zerolog/log"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

// Where the setting comes from and the protocols of a server of models, as the page names them.
const (
	InferenceNone    = "none"
	InferenceDefault = "default"
	InferenceCustom  = "custom"

	ProtocolOpenAI    = "openai"
	ProtocolAnthropic = "anthropic"

	StandInMain = "main_model"
	StandInRole = "other_role"
	StandInNone = "left_out"
)

// inferenceTimeout bounds a read or a change; a check has the client's own, longer one.
const inferenceTimeout = 10 * time.Second

type (
	// InferenceView is the setting as the page sees it: never the key, only whether there is one.
	InferenceView struct {
		// Supported is false without a connected brain that knows the setting: the page hides the section.
		Supported, Changeable, KeySet                      bool
		Source, Protocol, BaseURL, Model, Preset, Revision string
		RoleModels                                         map[string]string
		// RoleServers are the roles that have a server of their own.
		RoleServers map[string]RoleServerView
		Roles       []string
		// RoleList and RoleGroups describe the roles as the brain sends them, in its order. No key is known here.
		RoleList   []RoleDescriptionView
		RoleGroups []RoleGroupView
		UpdatedAt  *time.Time
	}

	// RoleDescriptionView is one kind of work that may have a model of its own. Title and About are by language code.
	RoleDescriptionView struct {
		Key, Group   string
		Title, About map[string]string
		// StandIn is what does the work while the role has no model: StandInMain, StandInRole (then StandInRoleKey),
		// StandInNone, or "" when the brain does not say.
		StandIn, StandInRoleKey string
		NeedsPictures, NotInUse bool
	}

	RoleGroupView struct {
		Key   string
		Title map[string]string
	}

	// InferenceInput is what to change; a nil field stays as it is. AccessKey prints only whether it is set.
	InferenceInput struct {
		Protocol   *string
		BaseURL    *string
		AccessKey  *cbclient.AccessKey
		Model      *string
		RoleModels map[string]string
		Preset     *string
	}

	// ModelCheck is the answer of one model; Problem "" says it answered. Role names the role whose own server was
	// asked, "" for the server of the setting.
	ModelCheck struct{ Model, Problem, Role string }

	// InferenceCheck is what a try of a change found, with the models the server says it has.
	InferenceCheck struct {
		Checks  []ModelCheck
		Offered []string
	}
)

// Fields names what the change sets, for the journal: names alone, never a value.
func (in InferenceInput) Fields() []string {
	out := []string{}
	for name, set := range map[string]bool{"Protocol": in.Protocol != nil, "BaseURL": in.BaseURL != nil, "AccessKey": in.AccessKey != nil,
		"Model": in.Model != nil, "RoleModels": in.RoleModels != nil, "Preset": in.Preset != nil} {
		if set {
			out = append(out, name)
		}
	}
	slices.Sort(out)
	return out
}

func (in InferenceInput) change() (cbclient.InferenceChange, error) {
	trimmed := func(p *string) *string {
		if p == nil {
			return nil
		}
		v := strings.TrimSpace(*p)
		return &v
	}
	out := cbclient.InferenceChange{BaseURL: trimmed(in.BaseURL), AccessKey: in.AccessKey, Model: trimmed(in.Model), RoleModels: in.RoleModels, Preset: in.Preset}
	if in.Protocol != nil {
		protocol, known := protocolValue(*in.Protocol)
		if !known {
			return out, refusedInference("Protocol", string(cbclient.InferenceProtocolRequired))
		}
		out.Protocol = &protocol
	}
	return out, nil
}

func refusedInference(field, reason string) error {
	return refusedRole("", field, reason)
}

// refusedRole says at which field, and of which role when it is one role's, a change is wrong.
func refusedRole(role, field, reason string) error {
	refused := assistantModel.ErrBrainInference.WithPublicContext("field", field).WithPublicContext("reason", reason)
	if role != "" {
		refused = refused.WithPublicContext("role", role)
	}
	return refused.Err()
}

var inferenceFields = map[cbclient.InferenceReason]string{
	cbclient.InferenceProtocolRequired: "Protocol", cbclient.InferenceAddressRequired: "BaseURL", cbclient.InferenceAddressInvalid: "BaseURL",
	cbclient.InferenceAddressNotAllowed: "BaseURL", cbclient.InferenceKeyRequired: "AccessKey", cbclient.InferenceKeyInvalid: "AccessKey",
	cbclient.InferenceModelRequired: "Model", cbclient.InferenceModelInvalid: "Model", cbclient.InferenceRoleUnknown: "RoleModels",
	cbclient.InferencePresetInvalid: "Preset",
}

// inferenceError gives the failure of a call a meaning. The answer of the brain is never attached: a change carries the
// key, and nothing of it may reach a log or an error.
func inferenceError(err error) error {
	switch reason := cbclient.InferenceReasonOf(err); {
	case reason != "":
		return refusedRole(cbclient.InferenceRoleOf(err), inferenceFields[reason], string(reason))
	case errors.Is(err, cbchat.ErrConflict):
		return assistantModel.ErrBrainInferenceChanged.Err()
	case errors.Is(err, cbchat.ErrUnreachable):
		return assistantModel.ErrAssistantBrainUnreachable.Err()
	case status.Code(err) == codes.Unimplemented:
		return assistantModel.ErrBrainInferenceUnsupported.Err()
	}
	log.Warn().Str("code", status.Code(err).String()).Msg("Cyber-brain failed a request about the source of the models")
	return assistantModel.ErrAssistantUpstream.Err()
}

// modelsClient is the client of the connected brain, nil when there is none that speaks the new protocol.
func (u *UseCase) modelsClient(ctx context.Context) (*cbclient.Client, error) {
	c, err := u.connection(ctx)
	if errors.Is(err, assistantModel.ErrAssistantUnavailable.Err()) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	modern, err := c.v2.ask(ctx)
	if err != nil {
		return nil, assistantModel.ErrAssistantBrainUnreachable.WithError(err).Err()
	}
	if !modern {
		return nil, nil
	}
	return c.v2.client, nil
}

func inferenceView(in *brainv2.Inference) InferenceView {
	out := InferenceView{
		Supported: true, Changeable: in.GetChangeable(), KeySet: in.GetKeySet(), Source: InferenceNone, BaseURL: in.GetBaseUrl(),
		Model: in.GetModel(), Preset: in.GetPreset(), Revision: in.GetRevision(), RoleModels: in.GetRoleModels(), Roles: in.GetRoles(),
		RoleServers: map[string]RoleServerView{},
	}
	for role, server := range in.GetRoleServers() {
		out.RoleServers[role] = RoleServerView{Protocol: protocolName(server.GetProtocol()), BaseURL: server.GetBaseUrl(), Model: server.GetModel(), KeySet: server.GetKeySet()}
	}
	out.RoleList, out.RoleGroups = describeRoles(in)
	switch in.GetSource() {
	case brainv2.InferenceSource_INFERENCE_SOURCE_DEFAULT:
		out.Source = InferenceDefault
	case brainv2.InferenceSource_INFERENCE_SOURCE_CLIENT:
		out.Source = InferenceCustom
	}
	out.Protocol = protocolName(in.GetProtocol())
	if in.GetUpdatedAt() != nil {
		at := in.GetUpdatedAt().AsTime()
		out.UpdatedAt = &at
	}
	return out
}

func describeRoles(in *brainv2.Inference) ([]RoleDescriptionView, []RoleGroupView) {
	roles := make([]RoleDescriptionView, 0, len(in.GetRoleList()))
	for _, role := range in.GetRoleList() {
		view := RoleDescriptionView{Key: role.GetKey(), Group: role.GetGroup(), Title: role.GetTitle(), About: role.GetAbout(),
			NeedsPictures: role.GetNeedsPictures(), NotInUse: role.GetNotInUse()}
		switch without := role.GetWithoutModel().(type) {
		case *brainv2.Role_MainModel:
			view.StandIn = StandInMain
		case *brainv2.Role_OtherRole:
			view.StandIn, view.StandInRoleKey = StandInRole, without.OtherRole
		case *brainv2.Role_LeftOut:
			view.StandIn = StandInNone
		}
		roles = append(roles, view)
	}
	groups := make([]RoleGroupView, 0, len(in.GetRoleGroups()))
	for _, group := range in.GetRoleGroups() {
		groups = append(groups, RoleGroupView{Key: group.GetKey(), Title: group.GetTitle()})
	}
	return roles, groups
}

// Inference reads where the models come from now.
func (u *UseCase) Inference(ctx context.Context) (InferenceView, error) {
	client, err := u.modelsClient(ctx)
	if err != nil || client == nil {
		return InferenceView{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, inferenceTimeout)
	defer cancel()
	now, err := client.Inference(ctx)
	if status.Code(err) == codes.Unimplemented {
		return InferenceView{}, nil
	}
	if err != nil {
		return InferenceView{}, inferenceError(err)
	}
	return inferenceView(now), nil
}

// SetInference changes the setting made at revision ifRevision. The models of roles it names are changed one by one ("" takes
// a role's model away); a role it does not name keeps what it has.
func (u *UseCase) SetInference(ctx context.Context, in InferenceInput, ifRevision string) (InferenceView, error) {
	change, err := in.change()
	if err != nil {
		return InferenceView{}, err
	}
	return u.changeInference(ctx, func(ctx context.Context, client *cbclient.Client) (*brainv2.Inference, error) {
		if change.RoleModels == nil {
			return client.SetInference(ctx, change, ifRevision)
		}
		roles, err := readRoles(ctx, client, ifRevision)
		if err != nil {
			return nil, err
		}
		for role, model := range change.RoleModels {
			if model = strings.TrimSpace(model); model == "" {
				delete(roles.models, role)
			} else {
				roles.models[role] = model
			}
		}
		change.RoleModels = roles.models
		return client.SetInference(ctx, change, roles.revision)
	})
}

// ResetInference goes back to the default of the brain's installation; its stored key is removed.
func (u *UseCase) ResetInference(ctx context.Context, ifRevision string) (InferenceView, error) {
	return u.changeInference(ctx, func(ctx context.Context, client *cbclient.Client) (*brainv2.Inference, error) {
		return client.ResetInference(ctx, ifRevision)
	})
}

func (u *UseCase) changeInference(ctx context.Context, call func(context.Context, *cbclient.Client) (*brainv2.Inference, error)) (InferenceView, error) {
	client, err := u.modelsClient(ctx)
	if err != nil {
		return InferenceView{}, err
	}
	if client == nil {
		return InferenceView{}, assistantModel.ErrBrainInferenceUnsupported.Err()
	}
	ctx, cancel := context.WithTimeout(ctx, inferenceTimeout)
	defer cancel()
	now, err := call(ctx, client)
	if err != nil {
		return InferenceView{}, inferenceError(err)
	}
	return inferenceView(now), nil
}

var inferenceProblems = map[brainv2.InferenceProblem]string{
	brainv2.InferenceProblem_INFERENCE_PROBLEM_UNSPECIFIED:    "",
	brainv2.InferenceProblem_INFERENCE_PROBLEM_UNREACHABLE:    "unreachable",
	brainv2.InferenceProblem_INFERENCE_PROBLEM_CERTIFICATE:    "certificate",
	brainv2.InferenceProblem_INFERENCE_PROBLEM_KEY_REFUSED:    "key_refused",
	brainv2.InferenceProblem_INFERENCE_PROBLEM_MODEL_UNKNOWN:  "model_unknown",
	brainv2.InferenceProblem_INFERENCE_PROBLEM_LIMIT:          "limit",
	brainv2.InferenceProblem_INFERENCE_PROBLEM_NOT_UNDERSTOOD: "not_understood",
	brainv2.InferenceProblem_INFERENCE_PROBLEM_SERVER_FAILED:  "server_failed",
	brainv2.InferenceProblem_INFERENCE_PROBLEM_NO_PICTURES:    "no_pictures",
}

// CheckInference tries a change out without keeping it; an empty one tries what works now.
func (u *UseCase) CheckInference(ctx context.Context, in InferenceInput) (InferenceCheck, error) {
	change, err := in.change()
	if err != nil {
		return InferenceCheck{}, err
	}
	client, err := u.modelsClient(ctx)
	if err != nil {
		return InferenceCheck{}, err
	}
	if client == nil {
		return InferenceCheck{}, assistantModel.ErrBrainInferenceUnsupported.Err()
	}
	return tryInference(ctx, client, change)
}

func tryInference(ctx context.Context, client *cbclient.Client, change cbclient.InferenceChange) (InferenceCheck, error) {
	// The try asks every model and may take a minute; a page that went away does not cut it short halfway.
	answer, err := client.CheckInference(ctx, change)
	if err != nil {
		return InferenceCheck{}, inferenceError(err)
	}
	out := InferenceCheck{Checks: []ModelCheck{}, Offered: append([]string{}, answer.GetOfferedModels()...)}
	for _, check := range answer.GetChecks() {
		problem, known := inferenceProblems[check.GetProblem()]
		if !known {
			problem = "failed"
		}
		out.Checks = append(out.Checks, ModelCheck{Model: check.GetModel(), Problem: problem, Role: check.GetRole()})
	}
	return out, nil
}
