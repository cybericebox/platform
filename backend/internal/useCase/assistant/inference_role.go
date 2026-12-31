package assistant

import (
	"context"
	"errors"
	"maps"
	"regexp"
	"slices"
	"strings"

	cbchat "github.com/cybericebox/cyber-brain-api/chat"
	cbclient "github.com/cybericebox/cyber-brain-api/client"
	brainv2 "github.com/cybericebox/cyber-brain-api/gen/cybericebox/brain/v2"

	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

// One role at a time. The brain replaces each map of roles whole, so the platform reads what is there, changes the one
// role and sends both maps back against the revision it read: the other roles cannot be touched by accident. The roles
// are whatever the brain lists; none of them is known here by name.

type (
	// RoleServerView is the server a role has of its own: never the key, only whether there is one.
	RoleServerView struct {
		Protocol, BaseURL, Model string
		KeySet                   bool
	}

	// RoleInput is what one role gets. Without protocol and address the model is asked of the server of the setting.
	// AccessKey nil keeps the key the role has; "" at the server of the setting uses the key of the setting.
	RoleInput struct {
		Protocol  string
		BaseURL   string
		AccessKey *cbclient.AccessKey
		Model     string
	}

	// roleMaps are the models and servers of all roles as they are now, ready to be sent back.
	roleMaps struct {
		models   map[string]string
		servers  map[string]cbclient.RoleServer
		main     *brainv2.Inference
		revision string
	}
)

// roleName is what a role may be called: the brain decides which roles exist, this only keeps the journal and the
// address of the request clean.
var roleName = regexp.MustCompile(`^[A-Za-z0-9_.:-]{1,100}$`)

// Fields names what the change of a role sets, for the journal: names alone, never a value.
func (in RoleInput) Fields(role string) []string {
	if !roleName.MatchString(role) {
		role = "unknown"
	}
	out := []string{"Role." + role}
	for _, field := range []struct {
		name string
		set  bool
	}{{"AccessKey", in.AccessKey != nil}, {"BaseURL", in.BaseURL != ""}, {"Model", in.Model != ""}, {"Protocol", in.Protocol != ""}} {
		if field.set {
			out = append(out, field.name)
		}
	}
	return out
}

func protocolValue(name string) (brainv2.InferenceProtocol, bool) {
	switch name {
	case ProtocolOpenAI:
		return brainv2.InferenceProtocol_INFERENCE_PROTOCOL_OPENAI, true
	case ProtocolAnthropic:
		return brainv2.InferenceProtocol_INFERENCE_PROTOCOL_ANTHROPIC, true
	}
	return brainv2.InferenceProtocol_INFERENCE_PROTOCOL_UNSPECIFIED, false
}

func protocolName(p brainv2.InferenceProtocol) string {
	switch p {
	case brainv2.InferenceProtocol_INFERENCE_PROTOCOL_OPENAI:
		return ProtocolOpenAI
	case brainv2.InferenceProtocol_INFERENCE_PROTOCOL_ANTHROPIC:
		return ProtocolAnthropic
	}
	return ""
}

// readRoles reads the maps of roles; a caller that made its change on an older revision is refused.
func readRoles(ctx context.Context, client *cbclient.Client, ifRevision string) (roleMaps, error) {
	now, err := client.Inference(ctx)
	if err != nil {
		return roleMaps{}, err
	}
	if ifRevision != "" && ifRevision != now.GetRevision() {
		return roleMaps{}, cbchat.ErrConflict
	}
	out := roleMaps{models: maps.Clone(now.GetRoleModels()), servers: map[string]cbclient.RoleServer{}, main: now, revision: now.GetRevision()}
	if out.models == nil {
		out.models = map[string]string{}
	}
	for role, server := range now.GetRoleServers() {
		// No key: the stored one stays.
		out.servers[role] = cbclient.RoleServer{Protocol: server.GetProtocol(), BaseURL: server.GetBaseUrl(), Model: server.GetModel()}
	}
	return out, nil
}

// put sets one role in the maps.
func (m roleMaps) put(role string, in RoleInput) error {
	model, address := strings.TrimSpace(in.Model), strings.TrimSpace(in.BaseURL)
	if model == "" {
		return refusedRole(role, "Model", string(cbclient.InferenceModelRequired))
	}
	delete(m.models, role)
	stored, had := m.main.GetRoleServers()[role]
	delete(m.servers, role)
	if address == "" && in.Protocol == "" {
		m.models[role] = model
		return nil
	}
	protocol, known := protocolValue(in.Protocol)
	if !known {
		return refusedRole(role, "Protocol", string(cbclient.InferenceProtocolRequired))
	}
	// The server of the setting with no key of the role's own is the server of the setting, with its key.
	atMain := protocol == m.main.GetProtocol() && address == m.main.GetBaseUrl()
	keeps := in.AccessKey == nil && had && stored.GetKeySet() && stored.GetProtocol() == protocol && stored.GetBaseUrl() == address
	if atMain && !keeps && (in.AccessKey == nil || *in.AccessKey == "") {
		m.models[role] = model
		return nil
	}
	m.servers[role] = cbclient.RoleServer{Protocol: protocol, BaseURL: address, AccessKey: in.AccessKey, Model: model}
	return nil
}

func (m roleMaps) change() cbclient.InferenceChange {
	return cbclient.InferenceChange{RoleModels: m.models, RoleServers: m.servers}
}

// SetInferenceRole gives one role its model, at a server of its own or at the server of the setting.
func (u *UseCase) SetInferenceRole(ctx context.Context, role string, in RoleInput, ifRevision string) (InferenceView, error) {
	if !roleName.MatchString(role) {
		return InferenceView{}, refusedRole("", "RoleModels", string(cbclient.InferenceRoleUnknown))
	}
	var refused error
	view, err := u.changeInference(ctx, func(ctx context.Context, client *cbclient.Client) (*brainv2.Inference, error) {
		roles, err := readRoles(ctx, client, ifRevision)
		if err != nil {
			return nil, err
		}
		if refused = roles.put(role, in); refused != nil {
			return nil, refused
		}
		now, err := client.SetInference(ctx, roles.change(), roles.revision)
		if err == nil && roles.servers[role].BaseURL != "" && now.GetRoleServers()[role] == nil {
			// A brain that knows no servers of roles leaves them out without a word.
			refused = assistantModel.ErrBrainInferenceUnsupported.Err()
			return nil, refused
		}
		return now, err
	})
	if refused != nil {
		return InferenceView{}, refused
	}
	return view, err
}

// RemoveInferenceRole takes the model and the server of one role away: the role is served as every other one without.
func (u *UseCase) RemoveInferenceRole(ctx context.Context, role, ifRevision string) (InferenceView, error) {
	if !roleName.MatchString(role) {
		return InferenceView{}, refusedRole("", "RoleModels", string(cbclient.InferenceRoleUnknown))
	}
	return u.changeInference(ctx, func(ctx context.Context, client *cbclient.Client) (*brainv2.Inference, error) {
		roles, err := readRoles(ctx, client, ifRevision)
		if err != nil {
			return nil, err
		}
		delete(roles.models, role)
		delete(roles.servers, role)
		return client.SetInference(ctx, roles.change(), roles.revision)
	})
}

// CheckInferenceRole tries the change of one role out without keeping it. Only the checks of that role are answered.
func (u *UseCase) CheckInferenceRole(ctx context.Context, role string, in RoleInput) (InferenceCheck, error) {
	if !roleName.MatchString(role) {
		return InferenceCheck{}, refusedRole("", "RoleModels", string(cbclient.InferenceRoleUnknown))
	}
	client, err := u.modelsClient(ctx)
	if err != nil {
		return InferenceCheck{}, err
	}
	if client == nil {
		return InferenceCheck{}, assistantModel.ErrBrainInferenceUnsupported.Err()
	}
	read, cancel := context.WithTimeout(ctx, inferenceTimeout)
	defer cancel()
	roles, err := readRoles(read, client, "")
	if err != nil {
		if errors.Is(err, cbchat.ErrConflict) {
			return InferenceCheck{}, assistantModel.ErrBrainInferenceChanged.Err()
		}
		return InferenceCheck{}, inferenceError(err)
	}
	if err = roles.put(role, in); err != nil {
		return InferenceCheck{}, err
	}
	out, err := tryInference(ctx, client, roles.change())
	if err != nil {
		return InferenceCheck{}, err
	}
	model := strings.TrimSpace(in.Model)
	own := roles.servers[role].BaseURL != ""
	out.Checks = slices.DeleteFunc(out.Checks, func(check ModelCheck) bool {
		return check.Role != role && (own || check.Role != "" || check.Model != model)
	})
	return out, nil
}
