package exercisedoc

import (
	"bytes"
	"encoding/json"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// archiveSchema is the version of the document's `schema` key: the import reads only it and the export always writes it.
// Version 1 evolves in place until the first release, so every key (the console keys too: a device's console_ports and
// serial_ports, a connection's kind, an opponent's seat, a variant's defender block) is part of 1.0.
const archiveSchema = "cib-exercise/1.0"

// The DTOs below are the portable document (snake_case keys). Domain types are reused where
// their JSON shape already is the document shape (placeholders, interfaces, env vars, ...);
// everything that differs (names instead of ids, optional ids, image forms) has its own DTO.
type (
	archiveDocV2 struct {
		Schema   string            `json:"schema"`
		Exercise archiveExerciseV2 `json:"exercise"`
		// Edit is written only into the export a task is given for editing (ExportTaskVersionForEdit): what the edit started
		// from. The editor returns it unchanged; saving the edit refuses a working copy that is no longer at it.
		Edit     *archiveEditV2     `json:"edit,omitempty"`
		Versions []archiveVersionV2 `json:"versions"`
	}

	// archiveEditV2 is the base of an edit: the version the editor was given and the revision of the task's working copy then
	// (empty: it had none). Both are opaque to the editor.
	archiveEditV2 struct {
		Version       string `json:"version,omitempty"`
		DraftRevision string `json:"draft_revision,omitempty"`
		// PublishedVersion is the task's published version at the export ("" when it had none).
		PublishedVersion string `json:"published_version,omitempty"`
	}

	// archiveExerciseV2: id suggests a re-import target; a new exercise gets its own.
	archiveExerciseV2 struct {
		ID          string   `json:"id,omitempty"`
		Name        string   `json:"name"`
		Description string   `json:"description,omitempty"`
		Tags        []string `json:"tags,omitempty"`
	}

	// archiveVersionV2: id is accepted and ignored.
	archiveVersionV2 struct {
		ID     string                      `json:"id,omitempty"`
		Status exerciseModel.VersionStatus `json:"status,omitempty"`
		// Older archives keep metadata only at the root. New archives preserve
		// the authored metadata of each snapshot, including historical names.
		Exercise  *archiveExerciseV2 `json:"exercise,omitempty"`
		AdminNote string             `json:"admin_note,omitempty"`
		Label     string             `json:"label,omitempty"`
		// ExpectedMinutes is the author's estimate of the time the module takes, in minutes (0: none).
		ExpectedMinutes int `json:"expected_minutes,omitempty"`
		// Narrative is what the task tells beside its questions: a cover and a story.
		Narrative *archiveNarrativeV2 `json:"narrative,omitempty"`
		Variants  []archiveVariantV2  `json:"variants"`
	}

	// archiveNarrativeV2: cover is a picture file relative to the task folder (png, jpeg, gif or webp); story is
	// a rich-text document like the description of a task: the same placeholders, no substitutions.
	archiveNarrativeV2 struct {
		Cover string          `json:"cover,omitempty"`
		Story json.RawMessage `json:"story,omitempty"`
		// Placeholders declare the {{key}} values of the story, like the placeholders of a task.
		Placeholders []exerciseModel.Placeholder `json:"placeholders,omitempty"`
		// Files (cib-exercise/2.0): the files of the whole module, written like the attachments of a task.
		Files []archiveAttachmentV2 `json:"files,omitempty"`
	}

	archiveVariantV2 struct {
		ID    string `json:"id,omitempty"`
		Index int32  `json:"index,omitempty"`
		Note  string `json:"note,omitempty"`
		// LinkedTo: the 1-based position of the base variant; the variant then holds only its own parts.
		LinkedTo *int `json:"linked_to,omitempty"`
		// Weight: how often the variant is given out relative to the others (absent = 1).
		Weight *int `json:"weight,omitempty"`
		// DeviceImages (a linked variant only): its own image for base devices, by device name.
		DeviceImages map[string]archiveImageV2 `json:"device_images,omitempty"`
		Tasks        []archiveTaskV2           `json:"tasks,omitempty"`
		Topology     archiveTopologyV2         `json:"topology"`
		// Opponents (Academy only): the automated attackers and defenders of the variant. The platform alone decides
		// their image, toolset, keys and budget: naming one of those is refused. Not for a linked variant (it takes its
		// base's).
		Opponents []exerciseModel.Opponent `json:"opponents,omitempty"`
		// Defender: what the defender of the lab is told (seat, topology, off_limits, credentials). A secret
		// credential value travels only in a password-protected archive. Not for a linked variant (it takes its base's).
		Defender *exerciseModel.Defender `json:"defender,omitempty"`
	}

	archiveTaskV2 struct {
		ID   string `json:"id,omitempty"`
		Key  string `json:"key,omitempty"`
		Name string `json:"name"`
		// Kind (cib-exercise/2.0): practice (also when absent) or theory, which has Content and nothing to answer.
		Kind        exerciseModel.TaskKind   `json:"kind,omitempty"`
		Content     []archiveContentV2       `json:"content,omitempty"`
		Description json.RawMessage          `json:"description,omitempty"`
		Difficulty  exerciseModel.Difficulty `json:"difficulty,omitempty"`
		Requires    []string                 `json:"requires,omitempty"`
		// WithPrevious (cib-exercise/2.0): the item stands on the same step as the one above it.
		WithPrevious bool `json:"with_previous,omitempty"`
		// Check holds exactly one of answer and state (a linked variant's task may carry only check.answer.values).
		Check        *archiveCheckV2             `json:"check,omitempty"`
		Attachments  []archiveAttachmentV2       `json:"attachments,omitempty"`
		Placeholders []exerciseModel.Placeholder `json:"placeholders,omitempty"`
		Hints        []archiveHintV2             `json:"hints,omitempty"`
	}

	archiveCheckV2 struct {
		Answer *archiveAnswerV2 `json:"answer,omitempty"`
		State  *archiveStateV2  `json:"state,omitempty"`
	}

	// archiveAnswerV2: ignore_case and trim are pointers so that naming them on a flag is seen and refused.
	archiveAnswerV2 struct {
		Type       exerciseModel.AnswerType `json:"type,omitempty"`
		Values     []string                 `json:"values,omitempty"`
		InputHint  string                   `json:"input_hint,omitempty"`
		IgnoreCase *bool                    `json:"ignore_case,omitempty"`
		Trim       *bool                    `json:"trim,omitempty"`
		// cib-exercise/2.0: accepted spellings and a pattern of a text answer; the lists of the choice kinds.
		Accept      []string          `json:"accept,omitempty"`
		Pattern     string            `json:"pattern,omitempty"`
		Options     []archiveOptionV2 `json:"options,omitempty"`
		Pairs       []archivePairV2   `json:"pairs,omitempty"`
		Distractors []archiveItemV2   `json:"distractors,omitempty"`
	}

	archiveStateV2 struct {
		Mode       exerciseModel.StateMode `json:"mode,omitempty"`
		Interval   archiveInterval         `json:"interval,omitempty"`
		Manual     bool                    `json:"manual,omitempty"`
		Conditions []archiveConditionV2    `json:"conditions,omitempty"`
	}

	// archiveConditionV2 names its device (Device) or addresses it by id (DeviceID, wins when both; written when the
	// name does not find it). A draft may name none yet.
	archiveConditionV2 struct {
		Device   string `json:"device"`
		DeviceID string `json:"device_id,omitempty"`
		Timeout  string `json:"timeout,omitempty"`
		// Exactly one observation. The keys of the built-in ones are the document's and the model's own.
		File        *archiveFileCheckV2                   `json:"file,omitempty"`
		Directory   *exerciseModel.DirectoryObservation   `json:"directory,omitempty"`
		Process     *exerciseModel.ProcessObservation     `json:"process,omitempty"`
		Port        *exerciseModel.PortObservation        `json:"port,omitempty"`
		KernelParam *exerciseModel.KernelParamObservation `json:"kernel_param,omitempty"`
		Request     *exerciseModel.RequestObservation     `json:"request,omitempty"`
		Permission  *exerciseModel.PermissionObservation  `json:"permission,omitempty"`
		Custom      *archiveCustomCheckV2                 `json:"custom,omitempty"`
	}

	archiveFileCheckV2 struct {
		Path     string `json:"path"`
		Exists   *bool  `json:"exists,omitempty"`
		Type     string `json:"type,omitempty"`
		Contains string `json:"contains,omitempty"`
		Matches  string `json:"matches,omitempty"`
		Checksum string `json:"checksum,omitempty"`
		Mode     string `json:"mode,omitempty"`
		Owner    string `json:"owner,omitempty"`
		Group    string `json:"group,omitempty"`
	}

	archiveCustomCheckV2 struct {
		Run            string `json:"run"`
		Interpreter    string `json:"interpreter,omitempty"`
		User           string `json:"user,omitempty"`
		OutputContains string `json:"output_contains,omitempty"`
		OutputMatches  string `json:"output_matches,omitempty"`
	}

	// archiveAttachmentV2: File is relative to the task folder; Name defaults to its base name.
	archiveAttachmentV2 struct {
		File string `json:"file"`
		Name string `json:"name,omitempty"`
	}

	archiveHintV2 struct {
		ID    string                  `json:"id,omitempty"`
		Text  string                  `json:"text"`
		Level exerciseModel.HintLevel `json:"level,omitempty"`
	}

	archiveTopologyV2 struct {
		Variables   []archiveVariableV2   `json:"variables,omitempty"`
		Devices     []archiveDeviceV2     `json:"devices,omitempty"`
		Connections []archiveConnectionV2 `json:"connections,omitempty"`
		// VisualRender is the picture of the schema by device name. Absent keeps the picture an updated module has; an
		// empty object clears it.
		VisualRender *exerciseModel.NamedLayout `json:"visual_render,omitempty"`
	}

	archiveDeviceV2 struct {
		ID             string                           `json:"id,omitempty"`
		Name           string                           `json:"name"`
		Type           exerciseModel.DeviceType         `json:"type"`
		Profile        exerciseModel.NodeProfile        `json:"profile,omitempty"`
		Image          archiveImageV2                   `json:"image,omitzero"`
		SecurityPreset exerciseModel.SecurityPreset     `json:"security_preset,omitempty"`
		ResourcePreset string                           `json:"resource_preset,omitempty"`
		Interfaces     []exerciseModel.Interface        `json:"interfaces,omitempty"`
		Command        []string                         `json:"command,omitempty"`
		Args           []string                         `json:"args,omitempty"`
		System         exerciseModel.SystemKind         `json:"system,omitempty"`
		Hardware       exerciseModel.HardwareKind       `json:"hardware,omitempty"`
		VM             exerciseModel.VMSettings         `json:"vm,omitzero"`
		Bootstrap      *archiveBootstrapV2              `json:"bootstrap,omitempty"`
		Access         []exerciseModel.Access           `json:"access,omitempty"`
		Persistence    *exerciseModel.DevicePersistence `json:"persistence,omitempty"`
		WaitReadyFile  bool                             `json:"wait_ready_file,omitempty"`
		SignIn         []exerciseModel.SignIn           `json:"sign_in,omitempty"`
		// StartAfter: the names of the nodes this node is started after.
		StartAfter []string `json:"start_after,omitempty"`
		// The settings of a gateway (vpn_gateway, internet_gateway).
		DHCP               bool                      `json:"dhcp,omitempty"`
		DHCPRanges         []exerciseModel.DHCPRange `json:"dhcp_ranges,omitempty"`
		DNS                string                    `json:"dns,omitempty"`
		ReverseConnections bool                      `json:"reverse_connections,omitempty"`
		// The console and serial ports of a node.
		ConsolePorts []exerciseModel.ConsolePort `json:"console_ports,omitempty"`
		SerialPorts  []exerciseModel.SerialPort  `json:"serial_ports,omitempty"`
		// KernelLog: the guest kernel's log on the first console port that is not native (a microvm node only).
		KernelLog bool `json:"kernel_log,omitempty"`
	}

	// archiveEnvVarV2 is a bootstrap env var as the document writes it (the server-side origin of a secret is not).
	archiveEnvVarV2 struct {
		Name   string `json:"name"`
		Value  string `json:"value"`
		Secret bool   `json:"secret,omitempty"`
	}

	archiveBootstrapV2 struct {
		Timeout     string                   `json:"timeout,omitempty"`
		Env         []archiveEnvVarV2        `json:"env,omitempty"`
		Files       []archiveBootstrapFileV2 `json:"files,omitempty"`
		Script      string                   `json:"script,omitempty"`
		Interpreter string                   `json:"interpreter,omitempty"`
	}

	// archiveBootstrapFileV2: Source is a file of the archive (relative to the task folder), like an attachment.
	archiveBootstrapFileV2 struct {
		Path    string `json:"path"`
		Content string `json:"content,omitempty"`
		Source  string `json:"source,omitempty"`
		Owner   string `json:"owner,omitempty"`
		Group   string `json:"group,omitempty"`
		Mode    string `json:"mode,omitempty"`
	}

	archiveVariableV2 struct {
		Name     string `json:"name"`
		Value    string `json:"value,omitempty"`
		Template string `json:"template,omitempty"`
	}

	archiveConnectionV2 struct {
		// Kind is empty for a network connection and console for a console cable.
		Kind      exerciseModel.ConnectionKind `json:"kind,omitempty"`
		Endpoints []archiveEndpointV2          `json:"endpoints"`
	}

	// archiveEndpointV2: a device is named (Device) or addressed by id (DeviceID, wins when both).
	archiveEndpointV2 struct {
		Kind      exerciseModel.EndpointKind `json:"kind"`
		Device    string                     `json:"device,omitempty"`
		DeviceID  string                     `json:"device_id,omitempty"`
		Interface string                     `json:"interface,omitempty"`
	}
)

// archiveInterval is the schedule of a state check: a duration text ("30s"), or the number 0 for no schedule.
type archiveInterval string

func (i *archiveInterval) UnmarshalJSON(data []byte) error {
	trimmed := bytes.TrimSpace(data)
	if bytes.Equal(trimmed, []byte("null")) {
		return nil
	}
	if bytes.Equal(trimmed, []byte("0")) {
		*i = "0"
		return nil
	}
	var text string
	if json.Unmarshal(trimmed, &text) != nil {
		return archiveInvalid("interval must be a duration such as 30s, or 0")
	}
	*i = archiveInterval(text)
	return nil
}

// archiveImageV2 is a device image: a reference string ("nginx:1.27") or the reserved object
// form {"file": "<path>"} for an image shipped inside the archive.
type archiveImageV2 struct {
	Ref  string
	File string
}

const archiveImageShape = "image must be a reference string or an object with the single key file"

func (i *archiveImageV2) UnmarshalJSON(data []byte) error {
	trimmed := bytes.TrimSpace(data)
	if bytes.Equal(trimmed, []byte("null")) {
		return nil
	}
	var ref string
	if json.Unmarshal(trimmed, &ref) == nil {
		*i = archiveImageV2{Ref: ref}
		return nil
	}
	var object map[string]json.RawMessage
	if json.Unmarshal(trimmed, &object) != nil || len(object) != 1 {
		return archiveInvalid(archiveImageShape)
	}
	rawFile, ok := object["file"]
	var file string
	if !ok || json.Unmarshal(rawFile, &file) != nil {
		return archiveInvalid(archiveImageShape)
	}
	if file == "" {
		return archiveInvalid("image.file must name a file; the object form is reserved")
	}
	*i = archiveImageV2{File: file}
	return nil
}

func (i archiveImageV2) MarshalJSON() ([]byte, error) {
	if i.File != "" {
		return json.Marshal(map[string]string{"file": i.File})
	}
	return json.Marshal(i.Ref)
}
