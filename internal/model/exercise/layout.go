package exerciseModel

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"slices"
	"sort"

	"github.com/gofrs/uuid"
)

// The picture of a variant's schema (Topology.VisualRender) is stored the way the editor draws it: keyed by device id.
// A document writes the same picture keyed by device name (NamedLayout); the import turns names into ids and the export
// turns them back. A name the variant has no device, port or pictogram for is kept as written (the stored key is then the
// name itself), so that the editor shows it and the export writes it back.

//go:embed topology_icons.json
var topologyIconsJSON []byte

// TopologyIcons are the pictograms a node may wear on the schema (the frontends keep a copy of this list).
var TopologyIcons = func() []string {
	var icons []string
	if err := json.Unmarshal(topologyIconsJSON, &icons); err != nil {
		panic("topology_icons.json: " + err.Error())
	}
	return icons
}()

type (
	// LayoutPoint is a place (a fraction of the canvas) or a shift (canvas pixels) on the schema.
	LayoutPoint struct {
		X float64 `json:"x"`
		Y float64 `json:"y"`
	}

	// LayoutSize is the least canvas the kept places were made for, in pixels.
	LayoutSize struct {
		Width  float64 `json:"width"`
		Height float64 `json:"height"`
	}

	// NamedLayout is the picture of the schema as a document writes it: everything by device (and port) name, and
	// everything optional. A device that has no entry is placed automatically.
	NamedLayout struct {
		Icons            map[string]string                 `json:"icons,omitempty"`
		Positions        map[string]LayoutPoint            `json:"positions,omitempty"`
		LabelOffsets     map[string]LayoutPoint            `json:"label_offsets,omitempty"`
		PortLabelOffsets map[string]map[string]LayoutPoint `json:"port_label_offsets,omitempty"`
		Canvas           *LayoutSize                       `json:"canvas,omitempty"`
	}

	// storedLayout is Topology.VisualRender. PortLabelOffsets is keyed by the JSON text of [device, port].
	storedLayout struct {
		Version          int                    `json:"version"`
		Icons            map[string]string      `json:"icons,omitempty"`
		Positions        map[string]LayoutPoint `json:"positions,omitempty"`
		LabelOffsets     map[string]LayoutPoint `json:"labelOffsets,omitempty"`
		PortLabelOffsets map[string]LayoutPoint `json:"portLabelOffsets,omitempty"`
		Canvas           *LayoutSize            `json:"canvas,omitempty"`
	}
)

// layoutVersion is the version of the stored picture the editor writes.
const layoutVersion = 1

// parseLayout reads a stored picture; a part or an entry that cannot be read is left out, as the editor ignores it.
func parseLayout(raw json.RawMessage) storedLayout {
	var sections map[string]json.RawMessage
	_ = json.Unmarshal(raw, &sections)
	out := storedLayout{
		Version:          layoutVersion,
		Icons:            layoutEntries[string](sections["icons"]),
		Positions:        layoutEntries[LayoutPoint](sections["positions"]),
		LabelOffsets:     layoutEntries[LayoutPoint](sections["labelOffsets"]),
		PortLabelOffsets: layoutEntries[LayoutPoint](sections["portLabelOffsets"]),
	}
	var canvas LayoutSize
	if json.Unmarshal(sections["canvas"], &canvas) == nil && canvas.Width > 0 && canvas.Height > 0 {
		out.Canvas = &canvas
	}
	return out
}

func layoutEntries[T any](raw json.RawMessage) map[string]T {
	var entries map[string]json.RawMessage
	_ = json.Unmarshal(raw, &entries)
	out := make(map[string]T, len(entries))
	for key, entry := range entries {
		var value T
		if json.Unmarshal(entry, &value) == nil {
			out[key] = value
		}
	}
	return out
}

func (l storedLayout) raw() json.RawMessage {
	var out bytes.Buffer
	encoder := json.NewEncoder(&out)
	encoder.SetEscapeHTML(false)
	// The values are numbers and strings: encoding cannot fail.
	_ = encoder.Encode(l)
	return bytes.TrimSpace(out.Bytes())
}

func portLayoutKey(device, port string) string {
	key, _ := json.Marshal([]string{device, port})
	return string(key)
}

func splitPortLayoutKey(key string) (device, port string, ok bool) {
	var parts []string
	if json.Unmarshal([]byte(key), &parts) != nil || len(parts) != 2 {
		return "", "", false
	}
	return parts[0], parts[1], true
}

// layoutDevices are the devices of a variant as a picture finds them.
type layoutDevices struct {
	byID map[string]Device
	// byName holds only a name that is one device's alone.
	byName map[string]string
}

func newLayoutDevices(devices []Device) layoutDevices {
	found := layoutDevices{byID: make(map[string]Device, len(devices)), byName: make(map[string]string, len(devices))}
	count := make(map[string]int, len(devices))
	for _, device := range devices {
		found.byID[device.ID.String()] = device
		count[device.Name]++
	}
	for _, device := range devices {
		if device.Name != "" && count[device.Name] == 1 {
			found.byName[device.Name] = device.ID.String()
		}
	}
	return found
}

// stored is the stored key of a name: the id of the device of that name, else the name itself.
func (d layoutDevices) stored(name string) string {
	if id, ok := d.byName[name]; ok {
		return id
	}
	return name
}

// written is the name a stored key is written under; ok is false for an entry a document cannot carry: of a device that
// is gone, or whose name is not its own. Two devices of one name cannot be published anyway, so an export of such a
// draft leaves their places out without a warning.
func (d layoutDevices) written(key string) (string, bool) {
	if device, ok := d.byID[key]; ok {
		return device.Name, d.byName[device.Name] == key
	}
	if _, err := uuid.FromString(key); err == nil {
		return "", false
	}
	return key, true
}

// StoredLayout turns the picture of a document into the stored one (nil: the document names none).
func StoredLayout(named *NamedLayout, devices []Device) json.RawMessage {
	if named == nil {
		return nil
	}
	found := newLayoutDevices(devices)
	out := storedLayout{Version: layoutVersion, Canvas: named.Canvas}
	out.Icons = renameKeys(named.Icons, found.stored)
	out.Positions = renameKeys(named.Positions, found.stored)
	out.LabelOffsets = renameKeys(named.LabelOffsets, found.stored)
	for name, ports := range named.PortLabelOffsets {
		for port, shift := range ports {
			if out.PortLabelOffsets == nil {
				out.PortLabelOffsets = map[string]LayoutPoint{}
			}
			out.PortLabelOffsets[portLayoutKey(found.stored(name), port)] = shift
		}
	}
	return out.raw()
}

func renameKeys[T any](entries map[string]T, rename func(string) string) map[string]T {
	if len(entries) == 0 {
		return nil
	}
	out := make(map[string]T, len(entries))
	for key, value := range entries {
		out[rename(key)] = value
	}
	return out
}

// DocumentLayout turns a stored picture into the one of a document; nil when there is nothing to write.
func DocumentLayout(raw json.RawMessage, devices []Device) *NamedLayout {
	if len(raw) == 0 {
		return nil
	}
	stored, found := parseLayout(raw), newLayoutDevices(devices)
	out := NamedLayout{
		Icons:        writtenEntries(stored.Icons, found),
		Positions:    writtenEntries(stored.Positions, found),
		LabelOffsets: writtenEntries(stored.LabelOffsets, found),
		Canvas:       stored.Canvas,
	}
	for _, key := range sortedKeys(stored.PortLabelOffsets) {
		device, port, ok := splitPortLayoutKey(key)
		if !ok {
			continue
		}
		name, ok := found.written(device)
		if !ok {
			continue
		}
		if out.PortLabelOffsets == nil {
			out.PortLabelOffsets = map[string]map[string]LayoutPoint{}
		}
		if out.PortLabelOffsets[name] == nil {
			out.PortLabelOffsets[name] = map[string]LayoutPoint{}
		}
		out.PortLabelOffsets[name][port] = stored.PortLabelOffsets[key]
	}
	if len(out.Icons) == 0 && len(out.Positions) == 0 && len(out.LabelOffsets) == 0 && len(out.PortLabelOffsets) == 0 && out.Canvas == nil {
		return nil
	}
	return &out
}

// writtenEntries writes the entries of one part by name. The entry of a device wins over a kept one of the same name.
func writtenEntries[T any](entries map[string]T, found layoutDevices) map[string]T {
	var out map[string]T
	for _, key := range sortedKeys(entries) {
		name, ok := found.written(key)
		if !ok {
			continue
		}
		if out == nil {
			out = map[string]T{}
		}
		if _, taken := out[name]; taken && found.byID[key].ID == uuid.Nil {
			continue
		}
		out[name] = entries[key]
	}
	return out
}

func sortedKeys[T any](entries map[string]T) []string {
	keys := make([]string, 0, len(entries))
	for key := range entries {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

// CarryLayout is the stored picture for a topology that came without one: the entries of the devices it still has, and
// the kept names.
func CarryLayout(raw json.RawMessage, devices []Device) json.RawMessage {
	if len(raw) == 0 {
		return nil
	}
	stored, found := parseLayout(raw), newLayoutDevices(devices)
	present := func(key string) bool {
		_, has := found.byID[key]
		if _, err := uuid.FromString(key); err == nil {
			return has
		}
		return true
	}
	drop := func(key string) bool { return !present(key) }
	deleteEntries(stored.Icons, drop)
	deleteEntries(stored.Positions, drop)
	deleteEntries(stored.LabelOffsets, drop)
	deleteEntries(stored.PortLabelOffsets, func(key string) bool {
		device, _, ok := splitPortLayoutKey(key)
		return !ok || !present(device)
	})
	return stored.raw()
}

func deleteEntries[T any](entries map[string]T, drop func(string) bool) {
	for key := range entries {
		if drop(key) {
			delete(entries, key)
		}
	}
}

// LayoutProblem is one entry of the picture that names nothing the variant has.
type LayoutProblem struct {
	// Section is the key of the document: icons, positions, label_offsets or port_label_offsets.
	Section string
	// Device is the name written (for an unknown pictogram, the device that wears it).
	Device string
	// Port and Icon are set when it is the port or the pictogram that is unknown.
	Port string
	Icon string
}

// LayoutProblems lists the entries of the topology's picture that name no device, port or pictogram, in a fixed order.
// An entry left by a device that was removed is not one: it is not written anywhere.
func (t Topology) LayoutProblems() []LayoutProblem {
	if len(t.VisualRender) == 0 {
		return nil
	}
	stored, found := parseLayout(t.VisualRender), newLayoutDevices(t.Devices)
	var out []LayoutProblem
	// unknown reports a key that is no device's; a name the variant has was stored as its id.
	unknown := func(section, key string) bool {
		if _, ok := found.byID[key]; ok {
			return false
		}
		if _, err := uuid.FromString(key); err != nil {
			out = append(out, LayoutProblem{Section: section, Device: key})
		}
		return true
	}
	for _, key := range sortedKeys(stored.Icons) {
		if unknown("icons", key) {
			continue
		}
		device, icon := found.byID[key], stored.Icons[key]
		if !device.Type.IsNode() || !slices.Contains(TopologyIcons, icon) {
			out = append(out, LayoutProblem{Section: "icons", Device: device.Name, Icon: icon})
		}
	}
	for _, key := range sortedKeys(stored.Positions) {
		unknown("positions", key)
	}
	for _, key := range sortedKeys(stored.LabelOffsets) {
		unknown("label_offsets", key)
	}
	for _, key := range sortedKeys(stored.PortLabelOffsets) {
		id, port, ok := splitPortLayoutKey(key)
		if !ok || unknown("port_label_offsets", id) {
			continue
		}
		if device := found.byID[id]; !deviceHasPort(device, port) {
			out = append(out, LayoutProblem{Section: "port_label_offsets", Device: device.Name, Port: port})
		}
	}
	return out
}

func deviceHasPort(d Device, port string) bool {
	switch {
	case d.Type.IsForwarding():
		return validForwardingPort(port)
	case d.Type.IsGateway():
		return port == GatewayPort
	}
	return hasInterface(d, port) ||
		slices.ContainsFunc(d.ConsolePorts, func(p ConsolePort) bool { return p.Name == port }) ||
		slices.ContainsFunc(d.SerialPorts, func(p SerialPort) bool { return p.Name == port })
}
