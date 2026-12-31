package exercisedoc

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"iter"
	"slices"
	"strings"

	"github.com/gofrs/uuid"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	appErr "github.com/cybericebox/platform/backend/pkg/err"
)

// descriptionToRaw maps a task description to the stored editor document: a string is plain text
// with {{key}} variables, an object is an editor document taken as is, null or absent is none.
func descriptionToRaw(raw json.RawMessage, placeholders []exerciseModel.Placeholder, taskName string) (json.RawMessage, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return nil, nil
	}
	switch trimmed[0] {
	case '"':
		var text string
		if err := json.Unmarshal(trimmed, &text); err != nil {
			return nil, archiveInvalid("description must be text or an editor document")
		}
		return plainTextToDocument(text, placeholders, taskName)
	case '{':
		return raw, nil
	}
	return nil, archiveInvalid("description must be text or an editor document")
}

// optionalUUID parses an optional id; empty is uuid.Nil.
func optionalUUID(path, raw string) (uuid.UUID, error) {
	if raw == "" {
		return uuid.Nil, nil
	}
	id, err := uuid.FromString(raw)
	if err != nil || id == uuid.Nil {
		return uuid.Nil, archiveInvalid(path + " must be a UUID")
	}
	return id, nil
}

func freshID() uuid.UUID { return uuid.Must(uuid.NewV7()) }

// Input is what a document is parsed with.
type Input struct {
	// Files are the task folder's entries, paths relative to it.
	Files map[string][]byte
	// Images are the folder's device image files, path in the folder to archive entry; nil: an image file is refused.
	Images map[string]string
	// Assumed: the files are not at hand (a document checked before its archive is built), so every linked file is
	// taken to be there and its content is not looked at.
	Assumed bool
	// Report takes every failure of the checks that do not stop the parse (version is 1-based); nil: the first of them
	// is returned as the error of the parse.
	Report func(version int, failure error)
}

// Parsed is the domain form of a document.
type Parsed struct {
	SourceExerciseID uuid.UUID
	Exercise         exerciseModel.Exercise
	Versions         []exerciseModel.ExerciseVersion
	FileMeta         map[uuid.UUID]File
	// FilePaths maps each linked file id to the first folder path linking those bytes.
	FilePaths map[uuid.UUID]string
	// Images are the device image files the document names (each once).
	Images []LinkedImage
}

// File is what is known of a linked file.
type File struct {
	Name        string `json:"name"`
	ContentType string `json:"content_type"`
}

// exportedFile is the name the parser knows File by.
type exportedFile = File

// LinkedImage is a device image file a document names: Device is the first device naming it, Marker what the devices
// hold until the image is pushed.
type LinkedImage struct {
	Path   string
	Device string
	Marker string
}

// fail hands a failure to the report and lets the parse go on; without a report it is the parse's error.
func (l *archiveLinks) fail(failure error) error {
	if l.report == nil {
		return failure
	}
	l.report(l.version, failure)
	return nil
}

// ToParsed maps the document to the domain: fresh UUIDv7 for id-less variants and devices,
// device names to ids, optional ids parsed. Exercise and version ids are ignored. A device naming an image file gets
// a marker image (exerciseModel.PendingArchiveImagePrefix) the import replaces with the pushed image's platform
// reference.
func (d archiveDocV2) ToParsed(in Input) (Parsed, error) {
	parsed := Parsed{
		SourceExerciseID: uuid.FromStringOrNil(d.Exercise.ID),
		Exercise:         exerciseModel.Exercise{Name: d.Exercise.Name, Description: d.Exercise.Description, Tags: d.Exercise.Tags},
	}
	links := newArchiveLinks(in, &parsed)
	for vi, version := range d.Versions {
		links.version = vi + 1
		statusPath := fmt.Sprintf("versions[%d].status", vi+1)
		if version.Status == "" {
			version.Status = exerciseModel.VersionStatusDraft // optional: an import makes a draft whatever it says
		}
		if !version.Status.Valid() {
			return Parsed{}, unknownEnum(statusPath, string(version.Status))
		}
		metadata := d.Exercise
		if version.Exercise != nil {
			metadata = *version.Exercise
		}
		mapped := exerciseModel.ExerciseVersion{Status: version.Status, AdminNote: version.AdminNote, Label: version.Label, ExpectedMinutes: version.ExpectedMinutes,
			Name: metadata.Name, Description: metadata.Description, Tags: metadata.Tags}
		if version.ExpectedMinutes < 0 || version.ExpectedMinutes > exerciseModel.MaxExpectedMinutes {
			return Parsed{}, archiveInvalid(fmt.Sprintf("versions[%d].expected_minutes must be from 0 to %d", vi+1, exerciseModel.MaxExpectedMinutes))
		}
		narrative, narrativeErr := version.Narrative.toDomain(fmt.Sprintf("versions[%d].narrative", vi+1), links)
		if narrativeErr != nil {
			return Parsed{}, narrativeErr
		}
		mapped.Narrative = narrative
		// Ids first: a linked variant names its base by position, possibly a later one.
		// A repeated id would make the link name two variants at once.
		ids := make([]uuid.UUID, len(version.Variants))
		seen := make(map[uuid.UUID]bool, len(version.Variants))
		for xi, variant := range version.Variants {
			idPath := fmt.Sprintf("versions[%d].variants[%d].id", vi+1, xi+1)
			id, err := optionalUUID(idPath, variant.ID)
			if err != nil {
				return Parsed{}, err
			}
			if seen[id] {
				return Parsed{}, archiveInvalid(idPath + " repeats the id of another variant of the version")
			}
			if id == uuid.Nil {
				id = freshID()
			}
			seen[id] = true
			ids[xi] = id
		}
		// Unlinked variants first: a linked variant names the devices of its base (possibly a later one) by name.
		values := make([]exerciseModel.Variant, len(version.Variants))
		for _, linkedPass := range []bool{false, true} {
			for xi, variant := range version.Variants {
				if (variant.LinkedTo != nil) != linkedPass {
					continue
				}
				path := fmt.Sprintf("versions[%d].variants[%d]", vi+1, xi+1)
				var value exerciseModel.Variant
				var err error
				if variant.LinkedTo != nil {
					value, err = variant.toLinkedDomain(path, xi, version.Variants, values, ids, links)
				} else {
					value, err = variant.toDomain(path, xi+1, ids[xi], links)
				}
				if err != nil {
					return Parsed{}, err
				}
				values[xi] = value
			}
		}
		mapped.Variants = append(mapped.Variants, values...)
		parsed.Versions = append(parsed.Versions, mapped)
	}
	if err := links.orphan(); err != nil {
		return Parsed{}, err
	}
	return parsed, nil
}

// checkArchiveWeight refuses a variant weight outside 1..MaxVariantWeight; an absent weight (nil) means 1 and is not
// written into the document. Zero is refused: to stop giving a variant out, delete it.
// weightValue is the weight a document names (0 when it names none).
func weightValue(weight *int) int {
	if weight == nil {
		return 0
	}
	return *weight
}

func checkArchiveWeight(path string, weight *int) error {
	if weight != nil && (*weight < 1 || *weight > exerciseModel.MaxVariantWeight) {
		return archiveInvalid(fmt.Sprintf("%s.weight must be a whole number from 1 to %d", path, exerciseModel.MaxVariantWeight))
	}
	return nil
}

// toDomain maps one variant of the archive; number is its 1-based position in the version, named on the model errors.
func (v archiveVariantV2) toDomain(path string, number int, id uuid.UUID, links *archiveLinks) (exerciseModel.Variant, error) {
	if err := checkArchiveWeight(path, v.Weight); err != nil {
		return exerciseModel.Variant{}, err
	}
	if len(v.DeviceImages) > 0 {
		return exerciseModel.Variant{}, archiveInvalid(path + ".device_images is only for a linked variant (with linked_to)")
	}
	topology, deviceIDs, err := v.Topology.toDomain(path+".topology", links)
	if err != nil {
		return exerciseModel.Variant{}, err
	}
	for i, opponent := range v.Opponents {
		if err := knownValue(fmt.Sprintf("%s.opponents[%d].role", path, i+1), opponent.Role,
			exerciseModel.OpponentAttack, exerciseModel.OpponentDefense, exerciseModel.OpponentAttackDefense); err != nil {
			return exerciseModel.Variant{}, err
		}
	}
	if v.Defender != nil {
		if err := knownValue(path+".defender.topology", v.Defender.Topology,
			exerciseModel.DefenderTopologyFull, exerciseModel.DefenderTopologyOperates, exerciseModel.DefenderTopologyNone); err != nil {
			return exerciseModel.Variant{}, err
		}
	}
	// The number of a variant is its position.
	variant := exerciseModel.Variant{ID: id, Index: int32(number), Note: v.Note, Weight: weightValue(v.Weight), Topology: topology, Opponents: exerciseModel.CopyOpponents(v.Opponents), Defender: exerciseModel.CopyDefender(v.Defender)}
	for ti, task := range v.Tasks {
		value, taskErr := task.toDomain(fmt.Sprintf("%s.tasks[%d]", path, ti+1), deviceIDs, links)
		if taskErr != nil {
			return exerciseModel.Variant{}, taskErr
		}
		variant.Tasks = append(variant.Tasks, value)
	}
	variant.NormalizeTaskKeys()
	// Only what a draft save refuses too is refused here: what is unfinished or wrong in the content is a problem of the
	// draft, which the publication names.
	for _, failures := range []iter.Seq[error]{
		variant.RichTextFailures(),
		variant.BootstrapSizeFailures(links.sourceSize),
	} {
		for failure := range failures {
			if err = links.fail(withArchivePath(exerciseModel.InVariant(failure, number), path)); err != nil {
				return exerciseModel.Variant{}, err
			}
		}
	}
	return variant, nil
}

func (t archiveTaskV2) toDomain(path string, deviceIDs map[string]uuid.UUID, links *archiveLinks) (exerciseModel.Task, error) {
	id, err := optionalUUID(path+".id", t.ID)
	if err != nil {
		return exerciseModel.Task{}, err
	}
	if t.Difficulty != "" && !t.Difficulty.Valid() {
		return exerciseModel.Task{}, unknownEnum(path+".difficulty", string(t.Difficulty))
	}
	if err = knownValue(path+".kind", t.Kind, exerciseModel.TaskKindPractice, exerciseModel.TaskKindTheory); err != nil {
		return exerciseModel.Task{}, err
	}
	for i, block := range t.Content {
		at := fmt.Sprintf("%s.content[%d]", path, i+1)
		if err = knownValue(at+".type", block.Type, exerciseModel.ContentText, exerciseModel.ContentImage, exerciseModel.ContentVideo, exerciseModel.ContentEmbed, exerciseModel.ContentFile); err != nil {
			return exerciseModel.Task{}, err
		}
		if err = knownValue(at+".provider", block.Provider, exerciseModel.EmbedYouTube, exerciseModel.EmbedVimeo); err != nil {
			return exerciseModel.Task{}, err
		}
	}
	description, err := descriptionToRaw(t.Description, t.Placeholders, t.Name)
	if err != nil {
		return exerciseModel.Task{}, err
	}
	check, err := t.Check.toDomain(path+".check", deviceIDs)
	if err != nil {
		return exerciseModel.Task{}, err
	}
	task := exerciseModel.Task{
		ID:           id,
		Key:          t.Key,
		Name:         t.Name,
		Description:  description,
		Difficulty:   t.Difficulty,
		Requires:     t.Requires,
		WithPrevious: t.WithPrevious,
		Kind:         t.Kind,
		Check:        check,
		Placeholders: t.Placeholders,
	}
	for bi, block := range t.Content {
		at := fmt.Sprintf("%s.content[%d]", path, bi+1)
		mapped := exerciseModel.ContentBlock{Type: block.Type, Name: block.Name, Alt: block.Alt, Title: block.Title, Caption: block.Caption, Provider: block.Provider, VideoID: block.VideoID}
		// Like a description: a document of the editor, or plain text.
		if len(block.Doc) > 0 {
			doc, docErr := descriptionToRaw(block.Doc, nil, t.Name)
			if docErr != nil {
				return exerciseModel.Task{}, docErr
			}
			mapped.Doc = doc
		}
		if block.File != "" {
			ref, linkErr := links.attachment(at, archiveAttachmentV2{File: block.File, Name: block.Name})
			if linkErr != nil {
				return exerciseModel.Task{}, linkErr
			}
			mapped.FileID, mapped.Name = ref.FileID, ref.Name
		}
		for _, own := range []struct {
			file string
			into **exerciseModel.AttachmentRef
		}{{block.Poster, &mapped.Poster}, {block.Subtitles, &mapped.Subtitles}} {
			if own.file == "" {
				continue
			}
			ref, linkErr := links.attachment(at, archiveAttachmentV2{File: own.file})
			if linkErr != nil {
				return exerciseModel.Task{}, linkErr
			}
			*own.into = &ref
		}
		task.Content = append(task.Content, mapped)
	}
	for ai, attachment := range t.Attachments {
		ref, linkErr := links.attachment(fmt.Sprintf("%s.attachments[%d]", path, ai+1), attachment)
		if linkErr != nil {
			return exerciseModel.Task{}, linkErr
		}
		task.Attachments = append(task.Attachments, ref)
	}
	for hi, hint := range t.Hints {
		if !hintLevelValid(hint.Level) {
			return exerciseModel.Task{}, unknownEnum(fmt.Sprintf("%s.hints[%d].level", path, hi+1), string(hint.Level))
		}
		hintID, hintErr := optionalUUID(fmt.Sprintf("%s.hints[%d].id", path, hi+1), hint.ID)
		if hintErr != nil {
			return exerciseModel.Task{}, hintErr
		}
		level := hint.Level
		if level == "" {
			level = exerciseModel.HintLevelNudge // an omitted level is the lightest, like saved hints without one
		}
		task.Hints = append(task.Hints, exerciseModel.Hint{ID: hintID, Text: hint.Text, Level: level})
	}
	return task, nil
}

// toDomain maps the check of a task; a task with none, or with both, is an unfinished draft, which the publish
// check refuses. A linked variant's task never goes through this (it carries only the answer values).
func (c *archiveCheckV2) toDomain(
	path string,
	deviceIDs map[string]uuid.UUID,
) (exerciseModel.Check, error) {
	if c == nil || (c.Answer == nil && c.State == nil) {
		return exerciseModel.Check{}, nil // a draft may be incomplete; the publish check asks for exactly one
	}
	// Both at once is a draft too: the publication refuses it.
	var check exerciseModel.Check
	var err error
	if c.Answer != nil {
		if check.Answer, err = c.Answer.toDomain(path + ".answer"); err != nil {
			return exerciseModel.Check{}, err
		}
	}
	if c.State != nil {
		if check.State, err = c.State.toDomain(path+".state", deviceIDs); err != nil {
			return exerciseModel.Check{}, err
		}
	}
	return check, nil
}

func (a *archiveAnswerV2) toDomain(path string) (*exerciseModel.AnswerCheck, error) {
	// A draft may not have chosen the type yet.
	if a.Type != "" && !a.Type.Valid() {
		return nil, unknownEnum(path+".type", string(a.Type))
	}
	if a.Type == exerciseModel.AnswerTypeFlag && (a.IgnoreCase != nil || a.Trim != nil) {
		key := "ignore_case"
		if a.IgnoreCase == nil {
			key = "trim"
		}
		return nil, archiveInvalid(fmt.Sprintf("%s.%s is only for the type text", path, key))
	}
	answer := &exerciseModel.AnswerCheck{
		Type:      a.Type,
		Values:    a.Values,
		InputHint: a.InputHint,
		Trim:      a.Trim,
	}
	if a.IgnoreCase != nil {
		answer.IgnoreCase = *a.IgnoreCase
	}
	if err := a.choicesToDomain(path, answer); err != nil {
		return nil, err
	}
	return answer, nil
}

// ToDomain maps the check by the state of the lab on its own; devices are the ids of the variant's devices by name.
func (s *archiveStateV2) ToDomain(path string, deviceIDs map[string]uuid.UUID) (*exerciseModel.StateCheck, error) {
	return s.toDomain(path, deviceIDs)
}

func (s *archiveStateV2) toDomain(
	path string,
	deviceIDs map[string]uuid.UUID,
) (*exerciseModel.StateCheck, error) {
	if !s.Mode.Valid() {
		return nil, unknownEnum(path+".mode", string(s.Mode))
	}
	state := &exerciseModel.StateCheck{Mode: s.Mode, Interval: string(s.Interval), Manual: s.Manual}
	for ci, c := range s.Conditions {
		conditionPath := fmt.Sprintf("%s.conditions[%d]", path, ci+1)
		device, err := resolveDevice(conditionPath+".device", c.Device, c.DeviceID, deviceIDs)
		if err != nil {
			return nil, err
		}
		condition := exerciseModel.Condition{DeviceID: device, Timeout: c.Timeout}
		if f := c.File; f != nil {
			condition.File = &exerciseModel.FileObservation{
				Path:     f.Path,
				Exists:   f.Exists,
				Type:     f.Type,
				Contains: f.Contains,
				Matches:  f.Matches,
				Checksum: f.Checksum,
				Mode:     f.Mode,
				Owner:    f.Owner,
				Group:    f.Group,
			}
		}
		condition.Directory, condition.Process, condition.Port = c.Directory, c.Process, c.Port
		condition.KernelParam, condition.Request, condition.Permission = c.KernelParam, c.Request, c.Permission
		if o := c.Custom; o != nil {
			condition.Custom = &exerciseModel.CustomObservation{
				Run:            o.Run,
				Interpreter:    o.Interpreter,
				User:           o.User,
				OutputContains: o.OutputContains,
				OutputMatches:  o.OutputMatches,
			}
		}
		state.Conditions = append(state.Conditions, condition)
	}
	return state, nil
}

// withArchivePath adds the 1-based document path to a model validation error as its public "field"... the
// model names the task or device itself; the path says which variant of which version.
func withArchivePath(failure error, path string) error {
	var creator appErr.ErrorCreator
	if !errors.As(failure, &creator) {
		return failure
	}
	return creator.WithPublicContext("path", path).Err()
}

// knownValue refuses a value that is none of the known ones; an absent one passes, a draft may not have chosen it.
func knownValue[T ~string](path string, value T, known ...T) error {
	if value == "" || slices.Contains(known, value) {
		return nil
	}
	return unknownEnum(path, string(value))
}

// knownRuntimeValues refuses an unknown value of the named keys of a device that are not checked elsewhere.
func knownRuntimeValues(path string, device archiveDeviceV2) error {
	failures := []error{
		knownValue(path+".system", device.System, exerciseModel.SystemLinux, exerciseModel.SystemWindows),
		knownValue(path+".hardware", device.Hardware, exerciseModel.HardwareFast, exerciseModel.HardwareCompatible),
		knownValue(path+".vm.firmware", device.VM.Firmware, exerciseModel.VMFirmwareBIOS, exerciseModel.VMFirmwareUEFI),
	}
	for i, access := range device.Access {
		failures = append(failures, knownValue(fmt.Sprintf("%s.access[%d].kind", path, i+1), access.Kind,
			exerciseModel.AccessHTTP, exerciseModel.AccessTerminal, exerciseModel.AccessVNC, exerciseModel.AccessRDP))
	}
	for _, failure := range failures {
		if failure != nil {
			return failure
		}
	}
	return nil
}

// unknownEnum names the field and the value an enum name could not be matched for.
func unknownEnum(path, value string) error {
	return archiveInvalid(fmt.Sprintf("%s: unknown value %q", path, value))
}

// hintLevelValid accepts an omitted level (a nudge) or one of the four named levels.
func hintLevelValid(level exerciseModel.HintLevel) bool {
	switch level {
	case "", exerciseModel.HintLevelNudge, exerciseModel.HintLevelDirection, exerciseModel.HintLevelSteps, exerciseModel.HintLevelNearSolution:
		return true
	}
	return false
}

// ambiguousDevice marks a name two devices share, so a reference by that name cannot be resolved.
var ambiguousDevice = uuid.UUID{0xff}

// resolveDevice picks the device a reference points to: the id wins when both are given, a name
// must belong to exactly one device. Neither given is uuid.Nil.
func resolveDevice(path, name, rawID string, deviceIDs map[string]uuid.UUID) (uuid.UUID, error) {
	if rawID != "" {
		return optionalUUID(path+"_id", rawID)
	}
	if name == "" {
		return uuid.Nil, nil
	}
	id, ok := deviceIDs[name]
	if !ok || id == ambiguousDevice {
		return uuid.Nil, archiveInvalid(fmt.Sprintf("%s: no single device named %q", path, name))
	}
	return id, nil
}

func (t archiveTopologyV2) toDomain(
	path string,
	links *archiveLinks,
) (exerciseModel.Topology, map[string]uuid.UUID, error) {
	topology := exerciseModel.Topology{}
	for _, variable := range t.Variables {
		topology.Variables = append(
			topology.Variables,
			exerciseModel.Variable{
				Name:     variable.Name,
				Value:    variable.Value,
				Template: variable.Template,
			},
		)
	}
	deviceIDs := make(map[string]uuid.UUID, len(t.Devices))
	for di, device := range t.Devices {
		devicePath := fmt.Sprintf("%s.devices[%d]", path, di+1)
		id, err := optionalUUID(devicePath+".id", device.ID)
		if err != nil {
			return exerciseModel.Topology{}, nil, err
		}
		if id == uuid.Nil {
			id = freshID()
		}
		if device.Type != "" && !device.Type.Valid() {
			return exerciseModel.Topology{}, nil, unknownEnum(devicePath+".type", string(device.Type))
		}
		if device.Profile != "" && !device.Profile.Valid() {
			return exerciseModel.Topology{}, nil, unknownEnum(
				devicePath+".profile",
				string(device.Profile),
			)
		}
		if device.SecurityPreset != "" && !device.SecurityPreset.Valid() {
			return exerciseModel.Topology{}, nil, unknownEnum(devicePath+".security_preset", string(device.SecurityPreset))
		}
		for ii, iface := range device.Interfaces {
			if iface.IP.Type != "" && !iface.IP.Type.Valid() {
				return exerciseModel.Topology{}, nil, unknownEnum(fmt.Sprintf("%s.interfaces[%d].ip.type", devicePath, ii+1), string(iface.IP.Type))
			}
		}
		if err := knownRuntimeValues(devicePath, device); err != nil {
			return exerciseModel.Topology{}, nil, err
		}
		image := device.Image.Ref
		if strings.HasPrefix(image, exerciseModel.PendingArchiveImagePrefix) {
			return exerciseModel.Topology{}, nil, archiveInvalid(devicePath + ".image is not a valid image reference")
		}
		if device.Image.File != "" {
			if links.images == nil {
				return exerciseModel.Topology{}, nil, archiveImageFileUnsupported(device.Name)
			}
			marker, linkErr := links.image(device.Name, device.Image.File)
			if linkErr != nil {
				return exerciseModel.Topology{}, nil, linkErr
			}
			image = marker
		}
		bootstrap, bootstrapErr := device.Bootstrap.toDomain(devicePath+".bootstrap", links)
		if bootstrapErr != nil {
			return exerciseModel.Topology{}, nil, bootstrapErr
		}
		if _, seen := deviceIDs[device.Name]; seen {
			deviceIDs[device.Name] = ambiguousDevice
		} else {
			deviceIDs[device.Name] = id
		}
		domainDevice := exerciseModel.Device{
			ID:             id,
			Name:           device.Name,
			Type:           device.Type,
			Profile:        device.Profile,
			Image:          image,
			SecurityPreset: device.SecurityPreset,
			ResourcePreset: device.ResourcePreset,
			Interfaces:     device.Interfaces,
			Command:        device.Command,
			Args:           device.Args,
			System:         device.System,
			Hardware:       device.Hardware,
			VM:             device.VM,
			Bootstrap:      bootstrap,
			Access:         device.Access,
			Persistence:    device.Persistence,
			WaitReadyFile:  device.WaitReadyFile,
			SignIn:         device.SignIn,

			DHCP: device.DHCP, DHCPRanges: device.DHCPRanges, DNS: device.DNS, ReverseConnections: device.ReverseConnections,

			ConsolePorts: device.ConsolePorts, SerialPorts: device.SerialPorts, KernelLog: device.KernelLog,
		}
		domainDevice.Normalize() // the former type container is a node with the container profile
		topology.Devices = append(topology.Devices, domainDevice)
	}
	// Every name is known now: a device may wait for one written below it.
	for di, device := range t.Devices {
		for i, name := range device.StartAfter {
			other, err := resolveDevice(fmt.Sprintf("%s.devices[%d].start_after[%d]", path, di+1, i+1), name, "", deviceIDs)
			if err != nil {
				return exerciseModel.Topology{}, nil, err
			}
			topology.Devices[di].StartAfter = append(topology.Devices[di].StartAfter, other)
		}
	}
	for ci, connection := range t.Connections {
		mapped := exerciseModel.Connection{Kind: connection.Kind}
		for ei, endpoint := range connection.Endpoints {
			if endpoint.Kind != "" && !endpoint.Kind.Valid() {
				return exerciseModel.Topology{}, nil, unknownEnum(fmt.Sprintf("%s.connections[%d].endpoints[%d].kind", path, ci+1, ei+1), string(endpoint.Kind))
			}
			endpointPath := fmt.Sprintf("%s.connections[%d].endpoints[%d].device", path, ci+1, ei+1)
			id, err := resolveDevice(endpointPath, endpoint.Device, endpoint.DeviceID, deviceIDs)
			if err != nil {
				return exerciseModel.Topology{}, nil, err
			}
			mapped.Endpoints = append(mapped.Endpoints, exerciseModel.Endpoint{Kind: endpoint.Kind, DeviceID: id, Interface: endpoint.Interface})
		}
		topology.Connections = append(topology.Connections, mapped)
	}
	topology.VisualRender = exerciseModel.StoredLayout(t.VisualRender, topology.Devices)
	return topology, deviceIDs, nil
}

// toDomain maps a bootstrap block; its env keeps the secret flag of the document (a secret value is sealed later
// and only a password-protected archive may carry one).
func (b *archiveBootstrapV2) toDomain(
	path string,
	links *archiveLinks,
) (exerciseModel.Bootstrap, error) {
	if b == nil {
		return exerciseModel.Bootstrap{}, nil
	}
	if len(b.Env) > exerciseModel.MaxDeviceEnvVars {
		return exerciseModel.Bootstrap{}, archiveInvalid(
			fmt.Sprintf("%s.env has more than %d variables", path, exerciseModel.MaxDeviceEnvVars),
		)
	}
	if len(b.Files) > exerciseModel.MaxBootstrapFiles {
		return exerciseModel.Bootstrap{}, archiveInvalid(
			fmt.Sprintf("%s.files has more than %d files", path, exerciseModel.MaxBootstrapFiles),
		)
	}
	out := exerciseModel.Bootstrap{Timeout: b.Timeout, Script: b.Script, Interpreter: b.Interpreter}
	for _, v := range b.Env {
		out.Env = append(
			out.Env,
			exerciseModel.EnvVar{Name: v.Name, Value: v.Value, Secret: v.Secret},
		)
	}
	for fi, file := range b.Files {
		filePath := fmt.Sprintf("%s.files[%d]", path, fi+1)
		mapped := exerciseModel.BootstrapFile{
			Path:    file.Path,
			Content: file.Content,
			Owner:   file.Owner,
			Group:   file.Group,
			Mode:    file.Mode,
		}
		if file.Source != "" {
			ref, err := links.attachment(filePath+".source", archiveAttachmentV2{File: file.Source})
			if err != nil {
				return exerciseModel.Bootstrap{}, err
			}
			mapped.Source = &ref
		}
		out.Files = append(out.Files, mapped)
	}
	return out, nil
}
