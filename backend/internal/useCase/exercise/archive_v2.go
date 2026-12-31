package exercise

import (
	"bytes"
	"encoding/json"
	"path"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
	"github.com/gofrs/uuid"
)

// weightPointer is a stored weight as the document writes it: nothing for an unset one.
func weightPointer(weight int) *int {
	if weight == 0 {
		return nil
	}
	return &weight
}

// buildV2Document writes the portable document of one task: schema first, then exercise (name, description,
// tags) and every version. Enums are written by name; variant, task, hint and device ids are written so a
// re-import is lossless; an editor description stays an object. paths maps each attached file id to the path
// it is stored at in the archive. The output is indented plain JSON without comments.
func buildV2Document(e exerciseModel.Exercise, versions []exerciseModel.ExerciseVersion, paths map[uuid.UUID]string) ([]byte, error) {
	return buildV2DocumentWithImages(e, versions, paths, nil)
}

// buildV2DocumentWithImages is buildV2Document for an export "with images": a device whose platform image has a path in
// imagePaths (by the image's digest) names that file, `image: {file: …}`.
func buildV2DocumentWithImages(e exerciseModel.Exercise, versions []exerciseModel.ExerciseVersion, paths map[uuid.UUID]string, imagePaths map[string]string) ([]byte, error) {
	return buildV2DocumentWithEdit(e, versions, paths, imagePaths, nil)
}

// editBase is the edit base of the document ("edit" key), nil for the plain export.
func editBase(e *archiveEditV2) EditBase {
	if e == nil {
		return EditBase{}
	}
	return EditBase{VersionID: uuid.FromStringOrNil(e.Version), DraftRevision: e.DraftRevision, PublishedVersionID: uuid.FromStringOrNil(e.PublishedVersion)}
}

// buildV2DocumentWithEdit is buildV2DocumentWithImages for the export an edit starts from: it records the edit base.
func buildV2DocumentWithEdit(e exerciseModel.Exercise, versions []exerciseModel.ExerciseVersion, paths map[uuid.UUID]string, imagePaths map[string]string, edit *archiveEditV2) ([]byte, error) {
	doc := archiveDocV2{Edit: edit, Exercise: archiveExerciseV2{ID: e.ID.String(), Name: e.Name, Description: e.Description, Tags: e.Tags}}
	for _, version := range versions {
		metadata := e.WithVersionMetadata(version)
		out := archiveVersionV2{Status: version.Status, AdminNote: version.AdminNote, Label: version.Label, ExpectedMinutes: version.ExpectedMinutes, Narrative: exportNarrativeV2(version.Narrative, paths), Variants: []archiveVariantV2{},
			Exercise: &archiveExerciseV2{Name: metadata.Name, Description: metadata.Description, Tags: metadata.Tags}}
		for _, variant := range version.Variants {
			if linked, ok := exportLinkedVariantV2(variant, version.Variants, paths, imagePaths); ok {
				out.Variants = append(out.Variants, linked)
				continue
			}
			out.Variants = append(out.Variants, exportVariantV2(variant, paths, imagePaths))
		}
		doc.Versions = append(doc.Versions, out)
	}
	if doc.Versions == nil {
		doc.Versions = []archiveVersionV2{}
	}
	doc.Schema = archiveSchema
	if doc.NeedsTheorySchema() {
		doc.Schema = archiveSchemaTheory
	}
	var buffer bytes.Buffer
	encoder := json.NewEncoder(&buffer)
	encoder.SetEscapeHTML(false)
	encoder.SetIndent("", "  ")
	if err := encoder.Encode(doc); err != nil {
		return nil, err
	}
	return buffer.Bytes(), nil
}

// exportVariantV2 writes one variant in full.
func exportVariantV2(variant exerciseModel.Variant, paths map[uuid.UUID]string, imagePaths map[string]string) archiveVariantV2 {
	refs := newDeviceRefs(variant.Topology.Devices)
	topology := archiveTopologyV2{
		VisualRender: exerciseModel.DocumentLayout(variant.Topology.VisualRender, variant.Topology.Devices),
	}
	for _, variable := range variant.Topology.Variables {
		topology.Variables = append(
			topology.Variables,
			archiveVariableV2{
				Name:     variable.Name,
				Value:    variable.Value,
				Template: variable.Template,
			},
		)
	}
	for _, device := range variant.Topology.Devices {
		exported := archiveDeviceV2{
			ID: optionalID(
				device.ID,
			),
			Name:           device.Name,
			Type:           written(device.Type, device.Type.Valid()),
			Profile:        written(device.Profile, device.Profile.Valid()),
			Image:          exportDeviceImage(device.Image, imagePaths),
			SecurityPreset: written(device.SecurityPreset, device.SecurityPreset.Valid()),
			ResourcePreset: device.ResourcePreset,
			Interfaces:     exportInterfaces(device.Interfaces),
			Command:        device.Command,
			Args:           device.Args,
			System:         written(device.System, device.System.Valid()),
			Hardware:       written(device.Hardware, device.Hardware.Valid()),
			VM:             exportVM(device.VM),
			Bootstrap: exportBootstrapV2(
				device.Bootstrap,
				paths,
			),
			Access:        exportAccess(device.Access),
			Persistence:   device.Persistence,
			WaitReadyFile: device.WaitReadyFile,
			SignIn:        device.SignIn,
			StartAfter:    refs.uniqueNames(device.StartAfter),

			DHCP: device.DHCP, DHCPRanges: device.DHCPRanges, DNS: device.DNS, ReverseConnections: device.ReverseConnections,

			ConsolePorts: device.ConsolePorts, SerialPorts: device.SerialPorts, KernelLog: device.KernelLog,
		}
		topology.Devices = append(topology.Devices, exported)
	}
	for _, connection := range variant.Topology.Connections {
		out := archiveConnectionV2{Endpoints: []archiveEndpointV2{}}
		if connection.IsConsole() {
			out.Kind = connection.Kind
		}
		for _, endpoint := range connection.Endpoints {
			mapped := archiveEndpointV2{Kind: written(endpoint.Kind, endpoint.Kind.Valid()), Interface: endpoint.Interface}
			mapped.Device, mapped.DeviceID = refs.ref(endpoint.DeviceID)
			out.Endpoints = append(out.Endpoints, mapped)
		}
		topology.Connections = append(topology.Connections, out)
	}
	result := archiveVariantV2{ID: optionalID(variant.ID), Index: variant.Index, Note: variant.Note, Weight: weightPointer(variant.Weight), Topology: topology, Opponents: exportOpponents(variant.Opponents), Defender: exportDefender(variant.Defender)}
	for _, task := range variant.Tasks {
		result.Tasks = append(result.Tasks, exportTaskV2(task, refs, paths))
	}
	return result
}

func exportBootstrapV2(b exerciseModel.Bootstrap, paths map[uuid.UUID]string) *archiveBootstrapV2 {
	if b.IsZero() {
		return nil
	}
	out := &archiveBootstrapV2{Timeout: b.Timeout, Script: b.Script, Interpreter: b.Interpreter}
	for _, v := range b.Env {
		out.Env = append(out.Env, archiveEnvVarV2{Name: v.Name, Value: v.Value, Secret: v.Secret})
	}
	for _, file := range b.Files {
		mapped := archiveBootstrapFileV2{
			Path:    file.Path,
			Content: file.Content,
			Owner:   file.Owner,
			Group:   file.Group,
			Mode:    file.Mode,
		}
		if file.Source != nil {
			mapped.Source = paths[file.Source.FileID]
		}
		out.Files = append(out.Files, mapped)
	}
	return out
}

// exportDeviceImage is the image as the document writes it: the file of its platform image when the export carries
// the image files, else the reference.
func exportDeviceImage(image string, imagePaths map[string]string) archiveImageV2 {
	if ref, ok := imageRegistryModel.ParsePlatformRef(image); ok {
		if file, shipped := imagePaths[ref.Digest]; shipped {
			return archiveImageV2{File: file}
		}
	}
	return archiveImageV2{Ref: image}
}

func exportTaskV2(task exerciseModel.Task, refs deviceRefs, paths map[uuid.UUID]string) archiveTaskV2 {
	out := archiveTaskV2{
		ID: optionalID(
			task.ID,
		),
		Key:          task.Key,
		Name:         task.Name,
		Description:  task.Description,
		Difficulty:   written(task.Difficulty, task.Difficulty.Valid()),
		Requires:     task.Requires,
		WithPrevious: task.WithPrevious,
		Check:        exportCheckV2(task.Check, refs),
		Placeholders: task.Placeholders,
	}
	if task.IsTheory() {
		out.Kind = task.Kind
	}
	for _, block := range task.Content {
		mapped := archiveContentV2{Type: block.Type, Alt: block.Alt, Title: block.Title, Caption: block.Caption, Provider: written(block.Provider, block.Provider == exerciseModel.EmbedYouTube || block.Provider == exerciseModel.EmbedVimeo), VideoID: block.VideoID}
		if block.Poster != nil {
			mapped.Poster = paths[block.Poster.FileID]
		}
		if block.Subtitles != nil {
			mapped.Subtitles = paths[block.Subtitles.FileID]
		}
		if len(block.Doc) > 0 {
			mapped.Doc = block.Doc
		}
		if block.FileID != uuid.Nil {
			mapped.File = paths[block.FileID]
			if name := exportShownName(block.Name); name != path.Base(mapped.File) {
				mapped.Name = name
			}
		}
		out.Content = append(out.Content, mapped)
	}
	out.Attachments = exportAttachmentRefsV2(task.Attachments, paths)
	for _, hint := range task.Hints {
		out.Hints = append(out.Hints, archiveHintV2{ID: optionalID(hint.ID), Text: hint.Text, Level: written(hint.Level, hint.Level.Valid())})
	}
	return out
}

// exportCheckV2 writes the check of a task; a task with no check at all (an unfinished draft) writes none.
func exportCheckV2(check exerciseModel.Check, refs deviceRefs) *archiveCheckV2 {
	out := &archiveCheckV2{}
	if a := check.Answer; a != nil {
		answer := &archiveAnswerV2{
			Type:      written(a.Type, a.Type.Valid()),
			Values:    a.Values,
			InputHint: a.InputHint,
		}
		// A flag has no comparison settings: a document that names them is refused.
		if a.Type != exerciseModel.AnswerTypeFlag {
			answer.Trim = a.Trim
			if a.IgnoreCase {
				answer.IgnoreCase = &a.IgnoreCase
			}
		}
		exportChoices(*a, answer)
		out.Answer = answer
	}
	if s := check.State; s != nil {
		state := &archiveStateV2{
			Mode:     written(s.Mode, s.Mode.Valid()),
			Interval: archiveInterval(s.Interval),
			Manual:   s.Manual,
		}
		for _, c := range s.Conditions {
			name, rawID := refs.ref(c.DeviceID)
			condition := archiveConditionV2{Device: name, DeviceID: rawID, Timeout: c.Timeout}
			if f := c.File; f != nil {
				condition.File = &archiveFileCheckV2{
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
				condition.Custom = &archiveCustomCheckV2{
					Run:            o.Run,
					Interpreter:    o.Interpreter,
					User:           o.User,
					OutputContains: o.OutputContains,
					OutputMatches:  o.OutputMatches,
				}
			}
			state.Conditions = append(state.Conditions, condition)
		}
		out.State = state
	}
	if out.Answer == nil && out.State == nil {
		return nil
	}
	return out
}

// written is a named value as a document may write it: nothing for one the import would not read. Only a draft saved
// past the editor can hold such a value.
func written[T ~string](value T, known bool) T {
	if !known {
		return ""
	}
	return value
}

// exportInterfaces writes the interfaces with only the address types a document knows.
func exportInterfaces(interfaces []exerciseModel.Interface) []exerciseModel.Interface {
	out := slices.Clone(interfaces)
	for i := range out {
		out[i].IP.Type = written(out[i].IP.Type, out[i].IP.Type.Valid())
	}
	return out
}

func exportOpponents(opponents []exerciseModel.Opponent) []exerciseModel.Opponent {
	out := exerciseModel.CopyOpponents(opponents)
	for i := range out {
		out[i].Role = written(out[i].Role, out[i].Role.Valid())
		if out[i].Goal == nil {
			out[i].Goal = []string{} // the schema asks for a list
		}
	}
	return out
}

func exportDefender(defender *exerciseModel.Defender) *exerciseModel.Defender {
	out := exerciseModel.CopyDefender(defender)
	if out != nil {
		out.Topology = written(out.Topology, out.Topology == exerciseModel.DefenderTopologyFull || out.Topology == exerciseModel.DefenderTopologyOperates || out.Topology == exerciseModel.DefenderTopologyNone)
	}
	return out
}

func exportVM(vm exerciseModel.VMSettings) exerciseModel.VMSettings {
	vm.Firmware = written(vm.Firmware, vm.Firmware == "" || vm.Firmware == exerciseModel.VMFirmwareBIOS || vm.Firmware == exerciseModel.VMFirmwareUEFI)
	return vm
}

func exportAccess(access []exerciseModel.Access) []exerciseModel.Access {
	out := slices.Clone(access)
	for i := range out {
		switch out[i].Kind {
		case exerciseModel.AccessHTTP, exerciseModel.AccessTerminal, exerciseModel.AccessVNC, exerciseModel.AccessRDP:
		default:
			out[i].Kind = ""
		}
	}
	return out
}

// exportAttachmentRefsV2 writes attachments as links to their archive paths; the shown name only when it is
// not the file's own name.
func exportAttachmentRefsV2(attachments []exerciseModel.AttachmentRef, paths map[uuid.UUID]string) []archiveAttachmentV2 {
	var out []archiveAttachmentV2
	for _, attachment := range attachments {
		file := paths[attachment.FileID]
		mapped := archiveAttachmentV2{File: file}
		if name := exportShownName(attachment.Name); name != path.Base(file) {
			mapped.Name = name
		}
		out = append(out, mapped)
	}
	return out
}

// exportShownName keeps a shown name the import accepts as it is; "" stays "" (the file name is shown); any
// other name is made safe with exportName.
func exportShownName(name string) string {
	if name == "" || (!strings.ContainsAny(name, "/\\") && !strings.ContainsFunc(name, unicode.IsControl) &&
		utf8.RuneCountInString(name) <= maxAttachmentNameRunes) {
		return name
	}
	return exportName(name)
}

func optionalID(id uuid.UUID) string {
	if id == uuid.Nil {
		return ""
	}
	return id.String()
}

// deviceRefs names the devices of one variant for references: by name when the name is the device's alone,
// by id as well when another device shares it or the device is not in the variant.
type deviceRefs struct {
	names  map[uuid.UUID]string
	counts map[string]int
}

func newDeviceRefs(devices []exerciseModel.Device) deviceRefs {
	refs := deviceRefs{names: make(map[uuid.UUID]string, len(devices)), counts: make(map[string]int, len(devices))}
	for _, device := range devices {
		refs.names[device.ID] = device.Name
		refs.counts[device.Name]++
	}
	return refs
}

// uniqueNames is the names of the devices that a name alone finds: a removed device, or one of two of one name, cannot be
// written (such a draft cannot be published anyway).
func (r deviceRefs) uniqueNames(ids []uuid.UUID) []string {
	var out []string
	for _, id := range ids {
		if name, rawID := r.ref(id); name != "" && rawID == "" {
			out = append(out, name)
		}
	}
	return out
}

// ref returns the name and, when the name alone does not find the device, the id; nil is neither.
func (r deviceRefs) ref(id uuid.UUID) (name, rawID string) {
	if id == uuid.Nil {
		return "", ""
	}
	name, known := r.names[id]
	if known && name != "" && r.counts[name] == 1 {
		return name, ""
	}
	return name, id.String()
}
