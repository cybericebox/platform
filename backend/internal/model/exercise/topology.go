package exerciseModel

import (
	"encoding/json"
	"net"
	"net/netip"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gofrs/uuid"
)

type DeviceType string

const (
	// DeviceTypeNode is the "Node": a machine of the lab that runs as the container, microVM or VM of its Profile.
	DeviceTypeNode DeviceType = "node"
	// DeviceTypeContainer is the former type of a container device. It is only read: Device.Normalize (run by the
	// JSON decoding and by every import) turns it into a node with the container profile, and nothing writes it.
	DeviceTypeContainer       DeviceType = "container"
	DeviceTypeUnmanagedSwitch DeviceType = "unmanaged-switch"
	DeviceTypeHub             DeviceType = "hub"
	// DeviceTypeVPNGateway is a VPN entry of the lab: the participants' WireGuard clients reach the network it is connected
	// to. DeviceTypeInternetGateway is an Internet exit of the lab. Both are settings of the lab (no image, no interfaces):
	// one port, eth0, joined to a lab network by an ordinary connection.
	DeviceTypeVPNGateway      DeviceType = "vpn_gateway"
	DeviceTypeInternetGateway DeviceType = "internet_gateway"
)

func (t DeviceType) Valid() bool {
	switch t {
	case DeviceTypeNode, DeviceTypeContainer, DeviceTypeUnmanagedSwitch, DeviceTypeHub, DeviceTypeVPNGateway, DeviceTypeInternetGateway:
		return true
	}
	return false
}

// IsNode reports whether the device runs a workload (a node, or a not yet normalized former container).
func (t DeviceType) IsNode() bool { return t == DeviceTypeNode || t == DeviceTypeContainer }

// IsGateway reports whether the device is a VPN or an Internet gateway.
func (t DeviceType) IsGateway() bool {
	return t == DeviceTypeVPNGateway || t == DeviceTypeInternetGateway
}

// GatewayPort is the one port of a gateway; a connection endpoint names it as the interface.
const GatewayPort = "eth0"

// MaxLabGateways is the most gateways (VPN and Internet together) one lab may have. The rule of the task format lives
// here only; the catalog reads it from the capabilities response. Keep it at or below what the laboratory accepts
// (its VPNFeature.max_gateways).
const MaxLabGateways = 10

// NodeProfile is how a node runs: "Container", "Micro-VM" or "VM".
type NodeProfile string

const (
	NodeProfileContainer NodeProfile = "container"
	NodeProfileMicroVM   NodeProfile = "microvm"
	NodeProfileVM        NodeProfile = "vm"
)

// NodeProfiles lists every profile of the model in display order.
var NodeProfiles = []NodeProfile{NodeProfileContainer, NodeProfileMicroVM, NodeProfileVM}

func (p NodeProfile) Valid() bool {
	switch p {
	case NodeProfileContainer, NodeProfileMicroVM, NodeProfileVM:
		return true
	}
	return false
}

// IsForwarding reports whether the device forwards L2 frames (switch/hub).
// Such devices are unmanaged and sit outside the declared topology's control
// (real switches can be cabled arbitrarily), so loop/broadcast-domain shape is
// not validated here — the editor UI warns the user instead.
func (t DeviceType) IsForwarding() bool {
	return t == DeviceTypeUnmanagedSwitch || t == DeviceTypeHub
}

// IPConfigType types an interface's IP CONFIG (how it gets an address), not
// the address itself — hence the name, distinct from the interface's MAC.
type IPConfigType string

const (
	IPConfigTypeStatic IPConfigType = "static"
	// IPConfigTypeDHCP: the device image runs its OWN DHCP client (leases and
	// configures the interface). Grants the device the caps that needs.
	IPConfigTypeDHCP IPConfigType = "dhcp"
	// IPConfigTypeDHCPPreset: the image has no DHCP client, so the platform
	// leases an address and applies it for the device (no caps needed).
	IPConfigTypeDHCPPreset IPConfigType = "dhcp-preset"
	IPConfigTypeNone       IPConfigType = "none"
)

func (t IPConfigType) Valid() bool {
	switch t {
	case IPConfigTypeStatic, IPConfigTypeDHCP, IPConfigTypeDHCPPreset, IPConfigTypeNone:
		return true
	}
	return false
}

// SecurityPreset selects a named capability profile for a device container. The
// concrete Linux capabilities behind each preset are resolved by the
// infrastructure, not here — this is only the vocabulary the editor exposes.
type SecurityPreset string

const (
	SecurityPresetStandard SecurityPreset = "standard" // web, API, databases, SSH, cracking, forensics, gdb and strace
	SecurityPresetExtended SecurityPreset = "extended" // standard plus raw sockets, NET_ADMIN and /dev/net/tun
)

func (p SecurityPreset) Valid() bool {
	switch p {
	case SecurityPresetStandard, SecurityPresetExtended:
		return true
	}
	return false
}

type EndpointKind string

const (
	// EndpointDevice is the only kind: a gateway is a device too.
	EndpointDevice EndpointKind = "device"
)

func (k EndpointKind) Valid() bool { return k == EndpointDevice }

type (
	// Topology is one variant's lab layout: devices (nodes, switches, hubs and the VPN and Internet gateways) and the
	// direct connections between their ports.
	Topology struct {
		// Variables are set once per instance and used as {{var.<name>}} in any device's bootstrap and in the
		// expectations of the conditions.
		Variables    []Variable      `json:"variables,omitempty"`
		Devices      []Device        `json:"devices"`
		Connections  []Connection    `json:"connections"`
		VisualRender json.RawMessage `json:"visual_render,omitempty"` // frontend layout, opaque
	}

	DHCPRange struct {
		Start int32 `json:"start"`
		End   int32 `json:"end"`
	}

	Device struct {
		ID   uuid.UUID  `json:"id"`
		Name string     `json:"name"` // logical lab name; DNS label
		Type DeviceType `json:"type"`
		// Profile (a node only) is how the node runs; empty counts as the container.
		Profile        NodeProfile    `json:"profile,omitempty"`
		Image          string         `json:"image,omitempty"`
		SecurityPreset SecurityPreset `json:"security_preset,omitempty"` // empty = standard
		// ResourcePreset is a platform preset id (micro, small, medium, large); when empty the device
		// carries its own custom Resources, and with neither it gets the default preset. Requests always
		// equal limits at the agent.
		ResourcePreset string           `json:"resource_preset,omitempty"`
		Resources      *DeviceResources `json:"resources,omitempty"`
		Interfaces     []Interface      `json:"interfaces,omitempty"`
		// Access lists the ways a participant reaches the device in the browser, without VPN: at most one entry per
		// kind (http, terminal, vnc, rdp). It replaces the former external and terminal keys.
		Access []Access `json:"access,omitempty"`
		// SignIn is what a learner needs to connect to the device (see sign_in.go).
		SignIn []SignIn `json:"sign_in,omitempty"`
		// Command and Args replace the entrypoint and arguments of the image (empty = the image's own).
		Command []string `json:"command,omitempty"`
		Args    []string `json:"args,omitempty"`
		// System and Hardware are reserved for the vm profile (default linux / fast).
		System   SystemKind   `json:"system,omitempty"`
		Hardware HardwareKind `json:"hardware,omitempty"`
		// VM holds the settings of a vm device.
		VM VMSettings `json:"vm,omitzero"`
		// Bootstrap is what happens to a clean device before its service starts; its Env are the variables of the
		// service process.
		Bootstrap Bootstrap `json:"bootstrap,omitzero"`
		// ImageService is what the image's own configuration says it runs (entrypoint, cmd, user, working directory). It is
		// never part of the document or the stored topology (nothing writes or reads it as JSON): the deploy fills it from
		// the image registry rows right before a lab is built, so the laboratory can be told what to run after a bootstrap.
		ImageService *ImageService `json:"-"`
		// Persistence keeps the device's writable layer across an unplanned restart; nil = off.
		Persistence *DevicePersistence `json:"persistence,omitempty"`
		// The settings of a gateway (vpn_gateway, internet_gateway); no other device has them. DHCP turns the DHCP server of
		// the gateway's network on and needs DHCPRanges; DNS (one IPv4 address, internet_gateway only) is what that server
		// advertises; ReverseConnections (vpn_gateway only) lets devices of the lab start connections to the VPN clients,
		// the participants' machines (off by default).
		DHCP               bool        `json:"dhcp,omitempty"`
		DHCPRanges         []DHCPRange `json:"dhcp_ranges,omitempty"`
		DNS                string      `json:"dns,omitempty"`
		ReverseConnections bool        `json:"reverse_connections,omitempty"`
		// WaitReadyFile makes the device Ready only once the application has created /run/ready inside the
		// container. A port published through the web proxy is checked automatically either way. Off by
		// default, so exercises saved before it keep their behaviour.
		WaitReadyFile bool `json:"wait_ready_file,omitempty"`
		// Internet is the device's reach to the public internet: "" or InternetAllow (the default) or InternetDeny. It is the
		// platform's, set for the tools device of a run; an author has no field for it (documents and the editor never carry it).
		Internet string `json:"internet,omitempty"`
		// ConsolePorts (management lines with a program) and SerialPorts (terminal lines inside the device) are the device's
		// console ports, a node only. A console cable joins one of each.
		ConsolePorts []ConsolePort `json:"console_ports,omitempty"`
		SerialPorts  []SerialPort  `json:"serial_ports,omitempty"`
		// KernelLog (a microvm node only, default off) puts the guest kernel's log on the first console port that is not
		// native, in declared order (see KernelLogPort); the device must have such a port. The laboratory needs contract 3.2.
		KernelLog bool `json:"kernel_log,omitempty"`
		// StartAfter (a node only) are the nodes the laboratory starts this one after: it waits until each of them is ready.
		StartAfter []uuid.UUID `json:"start_after,omitempty"`
	}

	// DevicePersistence is the state-persistence policy of a device, set at creation and
	// immutable. Unset fields take the platform defaults.
	DevicePersistence struct {
		Enabled bool `json:"enabled,omitempty"`
		// Debounce is a Go duration ("5s"): how long the writable layer stays quiet before a snapshot.
		Debounce string `json:"debounce,omitempty"`
	}

	Interface struct {
		Name string   `json:"name"`
		MAC  string   `json:"mac,omitempty"`
		IP   IPConfig `json:"ip"`
	}

	IPConfig struct {
		Type       IPConfigType  `json:"type"`
		Addresses  []string      `json:"addresses,omitempty"` // CIDR list, static only
		AddressRef *NetworkIPRef `json:"address_ref,omitempty"`
		Gateway    string        `json:"gateway,omitempty"`
		GatewayRef *NetworkIPRef `json:"gateway_ref,omitempty"`
		Routes     []Route       `json:"routes,omitempty"`
	}

	// NetworkIPRef is an address of a gateway's /24: the gateway device by name and the host number.
	NetworkIPRef struct {
		Gateway string `json:"gateway"`
		Host    int32  `json:"host"`
	}

	// NetworkSubnetRef is the /24 of a gateway.
	NetworkSubnetRef struct {
		Gateway string `json:"gateway"`
	}

	DeviceResources struct {
		CPURequest    string `json:"cpu_request,omitempty"`
		MemoryRequest string `json:"memory_request,omitempty"`
		CPULimit      string `json:"cpu_limit,omitempty"`
		MemoryLimit   string `json:"memory_limit,omitempty"`
	}

	Route struct {
		Dst    string            `json:"dst,omitempty"`
		DstRef *NetworkSubnetRef `json:"dst_ref,omitempty"`
		Via    string            `json:"via,omitempty"`
		ViaRef *NetworkIPRef     `json:"via_ref,omitempty"`
	}

	EnvVar struct {
		Name   string `json:"name"`
		Value  string `json:"value"` // ciphertext at rest when Secret
		Secret bool   `json:"secret"`
		// Origin (a secret only; server-side, never from or to a client or an archive) is an opaque id of where the
		// stored value came from: a fresh one for every value an author types, carried along when the value is kept,
		// inherited by a linked variant or copied. Two secrets with one origin hold the same value, so the editor can
		// group them without any value-derived hash an author could test guesses against. Empty for values stored
		// before it existed.
		Origin string `json:"origin,omitempty"`
	}

	// Connection is a network connection (Kind empty) or a console cable (Kind console); on a cable an endpoint's Interface
	// names a port.
	Connection struct {
		Kind      ConnectionKind `json:"kind,omitempty"`
		Endpoints []Endpoint     `json:"endpoints"`
	}

	Endpoint struct {
		Kind      EndpointKind `json:"kind"`
		DeviceID  uuid.UUID    `json:"device_id,omitempty"`
		Interface string       `json:"interface,omitempty"`
	}
)

// MaxDeviceNameLen: a web-exposed device is served at <device>-<code>.<domain>,
// and <device>-<code> must be one DNS label (<=63 chars): device + "-" + the
// random base36 code of at most 4 chars, so at most 63-1-4 = 58. We keep 35 for
// a round, predictable limit.
// Keep in sync with laboratory internal/names.MaxDeviceNameLen.
const MaxDeviceNameLen = 35

var dnsLabelRe = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]*[a-z0-9])?$`)

// gatewayFailures checks the gateway devices one by one and their number: DHCP needs ranges, DNS is one IPv4 address of an
// Internet gateway, reverse connections belong to a VPN gateway, and a gateway carries nothing of a node. Gateway settings
// on any other device are refused.
func (t Topology) gatewayFailures(f *failures) {
	gateways := 0
	for _, d := range t.Devices {
		if d.Type.IsGateway() {
			gateways++
			if gateways == MaxLabGateways+1 {
				f.add(ErrGatewayLimit.WithPublicContext("device", d.Name).
					WithPublicContext("field", "devices").
					WithPublicContext("limit", MaxLabGateways).
					Err())
			}
		}
		f.add(gatewayFailure(d))
	}
}

// gatewayFailure is what is wrong with the gateway settings of one device.
func gatewayFailure(d Device) error {
	if !d.Type.IsGateway() {
		if d.DHCP || len(d.DHCPRanges) > 0 || d.DNS != "" || d.ReverseConnections {
			return ErrDeviceTypeInvalid.WithPublicContext("device", d.Name).Err()
		}
		return nil
	}
	if d.Profile != "" || d.Image != "" || len(d.Interfaces) > 0 || len(d.Access) > 0 || len(d.Command) > 0 ||
		len(d.Args) > 0 || d.System != "" || d.Hardware != "" || d.SecurityPreset != "" || d.ResourcePreset != "" ||
		d.Resources != nil || d.Persistence != nil || d.WaitReadyFile || !d.Bootstrap.IsZero() {
		return ErrGatewayDeviceInvalid.WithPublicContext("device", d.Name).Err()
	}
	if !validDNSLabelName(d.Name) {
		return ErrDeviceNameInvalid.WithPublicContext("device", d.Name).Err()
	}
	if d.DHCP && len(d.DHCPRanges) == 0 || !validDHCPRanges(d.DHCPRanges) {
		return ErrNetworkDHCPInvalid.WithPublicContext("device", d.Name).Err()
	}
	if d.DNS != "" && (d.Type != DeviceTypeInternetGateway || !validIPv4(d.DNS)) {
		return ErrNetworkDHCPInvalid.WithPublicContext("device", d.Name).Err()
	}
	if d.ReverseConnections && d.Type != DeviceTypeVPNGateway {
		return ErrVPNOptionInvalid.WithPublicContext("device", d.Name).
			WithPublicContext("field", "reverse_connections").
			Err()
	}
	return nil
}

// validDNSLabelName reports whether a gateway name is a DNS label of the length of a device name.
func validDNSLabelName(name string) bool {
	return dnsLabelRe.MatchString(name) && len(name) <= MaxDeviceNameLen
}

// validateStructure checks per-item shape only (types, names, endpoint arity).
// Cross-item graph rules (uniqueness, resolution, port occupancy) run at
// publish time — validateGraph, Task 4.
func (t Topology) validateStructure() error {
	return firstFailure(t.structureFailures)
}

func (t Topology) structureFailures(f *failures) {
	t.gatewayFailures(f)
	usedAddressRefs := make(map[NetworkIPRef]bool)
	for _, d := range t.Devices {
		if d.Type.IsGateway() && gatewayFailure(d) != nil {
			continue // reported: what it carries is refused as a whole
		}
		if err := deviceShapeFailure(d); err != nil {
			f.add(err)
			continue
		}
		for _, iface := range d.Interfaces {
			f.add(t.interfaceFailure(d, iface, usedAddressRefs))
		}
		f.add(validateDeviceRuntime(d))
	}
	for _, c := range t.Connections {
		f.add(connectionShapeFailure(c))
	}
	t.consoleLineFailures(f)
}

// deviceShapeFailure is what is wrong with the device itself, its interfaces and runtime keys aside.
func deviceShapeFailure(d Device) error {
	if d.Type.IsNode() {
		if !dnsLabelRe.MatchString(d.Name) {
			return ErrDeviceNameInvalid.WithPublicContext("device", d.Name).Err()
		}
		if len(d.Name) > MaxDeviceNameLen {
			return ErrDeviceNameTooLong.WithPublicContext("device", d.Name).Err()
		}
	}
	if d.Type.IsForwarding() && strings.TrimSpace(d.Name) == "" {
		return ErrDeviceDisplayNameInvalid.WithPublicContext("device", d.Name).Err()
	}
	if d.Internet != "" && (d.Internet != InternetAllow && d.Internet != InternetDeny || d.Type.IsForwarding()) {
		return ErrDeviceTypeInvalid.WithPublicContext("device", d.Name).Err()
	}
	if !d.Type.Valid() ||
		(d.Type.IsForwarding() && (len(d.Interfaces) > 0 || d.Image != "" || len(d.Access) > 0 || d.WaitReadyFile || d.SecurityPreset != "" || d.Resources != nil || d.ResourcePreset != "")) {
		return ErrDeviceTypeInvalid.WithPublicContext("device", d.Name).Err()
	}
	if err := validateDevicePorts(d); err != nil {
		return err
	}
	if err := signInShapeFailure(d); err != nil {
		return err
	}
	if d.Profile != "" && (!d.Type.IsNode() || !d.Profile.Valid()) {
		return ErrNodeProfileInvalid.WithPublicContext("device", d.Name).
			WithPublicContext("profile", string(d.Profile)).
			Err()
	}
	if d.Persistence != nil && d.Persistence.Enabled && d.EffectiveProfile() != "" && d.EffectiveProfile() != NodeProfileContainer {
		return ErrNodeProfilePersistence.WithPublicContext("device", d.Name).
			WithPublicContext("profile", string(d.Profile)).
			WithPublicContext("field", "persistence").
			Err()
	}
	if reason := invalidPersistence(d); reason != "" {
		return ErrDevicePersistenceInvalid.WithPublicContext("device", d.Name).
			WithPublicContext("field", "persistence").
			WithContext("reason", reason).
			Err()
	}
	if d.Resources != nil {
		return ErrDeviceCustomResources.WithPublicContext("device", d.Name).Err()
	}
	if d.SecurityPreset != "" && !d.SecurityPreset.Valid() {
		return ErrDeviceSecurityPresetInvalid.WithPublicContext("device", d.Name).Err()
	}
	return nil
}

// interfaceFailure is what is wrong with one interface of a device; used collects the address references taken.
func (t Topology) interfaceFailure(d Device, iface Interface, used map[NetworkIPRef]bool) error {
	if field, reason := t.addressReferencesInvalid(iface.IP, used); reason != "" {
		return ErrDeviceAddressRefInvalid.WithPublicContext("device", d.Name).WithPublicContext("interface", iface.Name).
			WithPublicContext("field", field).
			WithContext("reason", reason).
			Err()
	}
	if iface.IP.Type == IPConfigTypeStatic && iface.IP.AddressRef == nil && len(iface.IP.Addresses) != 1 {
		return ErrDeviceStaticAddressCountInvalid.WithPublicContext("device", d.Name).WithPublicContext("interface", iface.Name).Err()
	}
	if routesInvalid(iface.IP) {
		return ErrDeviceRouteInvalid.WithPublicContext("device", d.Name).WithPublicContext("interface", iface.Name).Err()
	}
	failure := ErrDeviceInterfaceInvalid.WithPublicContext("device", d.Name).WithPublicContext("interface", iface.Name)
	if !validInterfaceName(iface.Name) {
		return failure.WithPublicContext("field", "name").Err()
	}
	if !validMAC(iface.MAC) {
		return failure.WithPublicContext("field", "mac").Err()
	}
	if interfaceInvalid(iface) {
		return failure.Err()
	}
	return nil
}

func connectionShapeFailure(c Connection) error {
	if len(c.Endpoints) != 2 {
		return ErrConnectionArityInvalid.Err()
	}
	for _, ep := range c.Endpoints {
		if !ep.Kind.Valid() || ep.DeviceID == uuid.Nil {
			return ErrConnectionEndpointsInvalid.Err()
		}
	}
	return nil
}

// validateGraph enforces the cross-item publish rules (spec §8/§9): unique
// names, endpoint resolution and port occupancy. L2 shape
// (loops, broadcast-domain separation) is not validated here: unmanaged
// switches/hubs can be cabled to real hardware outside the declared topology,
// so a static check would be meaningless — the editor UI warns instead.
func (t Topology) validateGraph() error {
	return firstFailure(t.graphFailures)
}

type portKey struct {
	dev   uuid.UUID
	iface string
}

func (t Topology) graphFailures(f *failures) {
	// 1. Unique device names + index by id.
	byID := make(map[uuid.UUID]Device, len(t.Devices))
	names := make(map[string]bool, len(t.Devices))
	for _, d := range t.Devices {
		if names[d.Name] {
			f.add(ErrDeviceNameDuplicate.WithPublicContext("device", d.Name).Err())
		}
		names[d.Name] = true
		byID[d.ID] = d
	}

	// usedPorts is the number of the connection that has each port.
	t.startOrderFailures(f, byID)

	usedPorts := make(map[portKey]int)
	// joined stays true while every network connection resolves: what a broken one should have joined is unknown.
	joined := true
	for ci, c := range t.Connections {
		if len(c.Endpoints) != 2 {
			joined = false
		}
		if c.IsConsole() {
			continue // consoleCableFailures
		}
		if err := networkConnectionFailure(ci, c, byID, usedPorts); err != nil {
			joined = false
			f.add(err)
		}
	}
	t.consoleCableFailures(f, byID)
	t.gatewayNetworkFailures(f, byID)
	if joined {
		t.addressRefReachabilityFailures(f, byID)
	}
}

// networkConnectionFailure resolves the ends of the network connection at that position and takes their ports.
func networkConnectionFailure(ci int, c Connection, byID map[uuid.UUID]Device, usedPorts map[portKey]int) error {
	for _, ep := range c.Endpoints {
		switch ep.Kind {
		case EndpointDevice:
			d, ok := byID[ep.DeviceID]
			if !ok {
				return ErrEndpointUnresolved.WithPublicContext("connection", ci+1).Err()
			}
			if d.Type.IsForwarding() {
				if !validForwardingPort(ep.Interface) {
					return ErrForwardingPortInvalid.WithPublicContext("device", d.Name).WithPublicContext("interface", ep.Interface).Err()
				}
			} else if d.Type.IsGateway() {
				if ep.Interface != GatewayPort {
					return ErrEndpointUnresolved.WithPublicContext("connection", ci+1).
						WithPublicContext("device", d.Name).
						WithPublicContext("interface", ep.Interface).
						Err()
				}
			} else if !hasInterface(d, ep.Interface) {
				return ErrEndpointUnresolved.WithPublicContext("connection", ci+1).
					WithPublicContext("device", d.Name).
					WithPublicContext("interface", ep.Interface).
					Err()
			}
			key := portKey{dev: d.ID, iface: ep.Interface}
			if other := usedPorts[key]; other != 0 {
				return ErrPortInUse.WithPublicContext("device", d.Name).WithPublicContext("interface", ep.Interface).
					WithPublicContext("connection", ci+1).
					WithPublicContext("other_connection", other).
					Err()
			}
			usedPorts[key] = ci + 1
		}
	}
	return nil
}

// l2Links is the graph of L2 vertices: each node (or gateway) interface is its own vertex, a switch or hub has one shared
// vertex for all ports, since either forwards between them. A console cable is not part of it: it never joins networks.
func (t Topology) l2Links(byID map[uuid.UUID]Device) (links map[string][]string, vertex func(Endpoint) string) {
	vertex = func(ep Endpoint) string {
		key := "device:" + ep.DeviceID.String()
		if !byID[ep.DeviceID].Type.IsForwarding() {
			key += ":" + ep.Interface
		}
		return key
	}
	links = make(map[string][]string)
	for _, connection := range t.Connections {
		if connection.IsConsole() || len(connection.Endpoints) != 2 {
			continue // a console cable is not L2; a connection of the wrong arity is refused by the structure rules
		}
		left := vertex(connection.Endpoints[0])
		right := vertex(connection.Endpoints[1])
		links[left] = append(links[left], right)
		links[right] = append(links[right], left)
	}
	return links, vertex
}

// reachable is every vertex joined to start through links.
func reachable(links map[string][]string, start string) map[string]bool {
	seen := map[string]bool{start: true}
	queue := []string{start}
	for len(queue) > 0 {
		current := queue[0]
		queue = queue[1:]
		for _, adjacent := range links[current] {
			if !seen[adjacent] {
				seen[adjacent] = true
				queue = append(queue, adjacent)
			}
		}
	}
	return seen
}

// gatewayNetworkFailures refuses two gateways in one network (one broadcast domain: joined directly or through switches
// and hubs).
func (t Topology) gatewayNetworkFailures(f *failures, byID map[uuid.UUID]Device) {
	links, vertex := t.l2Links(byID)
	var gateways []Device
	for _, d := range t.Devices {
		if d.Type.IsGateway() {
			gateways = append(gateways, d)
		}
	}
	for i, g := range gateways {
		seen := reachable(links, vertex(Endpoint{Kind: EndpointDevice, DeviceID: g.ID, Interface: GatewayPort}))
		for _, other := range gateways[i+1:] {
			if seen[vertex(Endpoint{Kind: EndpointDevice, DeviceID: other.ID, Interface: GatewayPort})] {
				f.add(ErrGatewayOneNetwork.WithPublicContext("device", other.Name).
					WithPublicContext("other_device", g.Name).
					Err())
			}
		}
	}
}

// Each address reference must be connected to the gateway it names.
func (t Topology) addressRefReachabilityFailures(f *failures, byID map[uuid.UUID]Device) {
	links, vertex := t.l2Links(byID)
	for _, device := range t.Devices {
		for _, iface := range device.Interfaces {
			if iface.IP.AddressRef == nil {
				continue
			}
			gateway, ok := t.gatewayNamed(iface.IP.AddressRef.Gateway)
			if !ok {
				continue // checked by the structure rules
			}
			start := vertex(Endpoint{Kind: EndpointDevice, DeviceID: device.ID, Interface: iface.Name})
			goal := vertex(Endpoint{Kind: EndpointDevice, DeviceID: gateway.ID, Interface: GatewayPort})
			if !reachable(links, start)[goal] {
				f.add(ErrDeviceAddressRefUnreachable.WithPublicContext("device", device.Name).WithPublicContext("interface", iface.Name).WithPublicContext("gateway", gateway.Name).Err())
			}
		}
	}
}

func validForwardingPort(name string) bool {
	const prefix = "GigabitEthernet0/"
	if !strings.HasPrefix(name, prefix) {
		return false
	}
	number, parseErr := strconv.Atoi(strings.TrimPrefix(name, prefix))
	return parseErr == nil && number >= 1 && number <= 48 && name == prefix+strconv.Itoa(number)
}

func hasInterface(d Device, name string) bool {
	for _, iface := range d.Interfaces {
		if iface.Name == name {
			return true
		}
	}
	return false
}

// The interface name and hardware address the laboratory accepts (netattach in the laboratory repository).
var interfaceNameRe = regexp.MustCompile(`^[a-z][a-z0-9-]{0,14}$`)

// reservedInterfaces belong to the platform (eda, and accessport, its former name) or to the kernel.
var reservedInterfaces = map[string]bool{"lo": true, "eda": true, "accessport": true}

// groupLegMACPrefix is the first byte of the addresses of the laboratory's own gateway and VPN legs.
const groupLegMACPrefix = 0x0a

func validInterfaceName(name string) bool {
	return interfaceNameRe.MatchString(name) && !reservedInterfaces[name]
}

// validMAC: empty, or a unicast 6-byte address that is not all zeros and not in the range of the legs.
func validMAC(value string) bool {
	if value == "" {
		return true
	}
	mac, err := net.ParseMAC(value)
	return err == nil && len(mac) == 6 && mac[0]&1 == 0 && mac[0] != groupLegMACPrefix && mac.String() != "00:00:00:00:00:00"
}

// interfaceInvalid reports whether the addressing of an interface violates any of its rules (its name and hardware
// address are judged apart, see validInterfaceName and validMAC):
//   - IP.Type must be one of static/dhcp/dhcp-preset/none.
//   - static requires exactly one Addresses entry, a valid CIDR;
//     non-static must have no Addresses.
//   - Gateway optional; when set, must parse as an IP and is only allowed
//     when IP.Type is static.
func interfaceInvalid(iface Interface) bool {
	if !iface.IP.Type.Valid() {
		return true
	}
	isStatic := iface.IP.Type == IPConfigTypeStatic
	if isStatic && iface.IP.AddressRef == nil && len(iface.IP.Addresses) != 1 {
		return true
	}
	if !isStatic && len(iface.IP.Addresses) > 0 {
		return true
	}
	for _, addr := range iface.IP.Addresses {
		if _, err := netip.ParsePrefix(addr); err != nil {
			return true
		}
	}
	if iface.IP.Gateway != "" {
		if !isStatic {
			return true
		}
		if _, err := netip.ParseAddr(iface.IP.Gateway); err != nil {
			return true
		}
	}
	return false
}

// addressReferencesInvalid validates the typed address choices. Literal-only
// configurations keep their existing error classification and behavior. It names the field that is wrong and why ("" when nothing is).
func (t Topology) addressReferencesInvalid(ip IPConfig, used map[NetworkIPRef]bool) (field, reason string) {
	hasRef := ip.AddressRef != nil || ip.GatewayRef != nil
	for _, route := range ip.Routes {
		hasRef = hasRef || route.DstRef != nil || route.ViaRef != nil
	}
	if !hasRef {
		return "", ""
	}
	if ip.Type != IPConfigTypeStatic {
		return "ip.type", "references require static mode"
	}
	if ip.AddressRef != nil {
		if len(ip.Addresses) != 0 || !t.networkIPRefValid(*ip.AddressRef, 2) {
			return "ip.address_ref", "invalid interface address reference"
		}
		if used[*ip.AddressRef] {
			return "ip.address_ref", "duplicate interface address reference"
		}
		used[*ip.AddressRef] = true
	}
	if ip.GatewayRef != nil {
		if ip.Gateway != "" || !t.networkIPRefValid(*ip.GatewayRef, 1) {
			return "ip.gateway_ref", "invalid gateway reference"
		}
		if len(ip.Addresses) == 1 {
			address, err := netip.ParsePrefix(ip.Addresses[0])
			if err == nil && !address.Addr().Is4() {
				return "ip.gateway_ref", "gateway reference requires an IPv4 interface"
			}
		}
	}
	if ip.AddressRef != nil && ip.Gateway != "" {
		gateway, err := netip.ParseAddr(ip.Gateway)
		if err == nil && !gateway.Is4() {
			return "ip.gateway", "IPv4 address reference cannot use an IPv6 gateway"
		}
	}
	for _, route := range ip.Routes {
		if route.DstRef != nil {
			if route.Dst != "" || !t.gatewayRefValid(route.DstRef.Gateway) {
				return "ip.routes", "invalid route destination reference"
			}
		}
		if route.ViaRef != nil {
			if route.Via != "" || !t.networkIPRefValid(*route.ViaRef, 1) {
				return "ip.routes", "invalid route next-hop reference"
			}
		}
		if route.DstRef != nil && route.Via == "" && route.ViaRef == nil ||
			route.ViaRef != nil && route.Dst == "" && route.DstRef == nil {
			return "ip.routes", "route requires a destination and next hop"
		}
		if route.DstRef != nil && route.Via != "" {
			via, err := netip.ParseAddr(route.Via)
			if err != nil || !via.Is4() {
				return "ip.routes", "route destination and next hop must use IPv4"
			}
		}
		if route.ViaRef != nil && route.Dst != "" {
			dst, err := netip.ParsePrefix(route.Dst)
			if err != nil || !dst.Addr().Is4() {
				return "ip.routes", "route destination and next hop must use IPv4"
			}
		}
	}
	return "", ""
}

// HasLab reports whether the topology runs a lab: it has a device other than a gateway. Gateways alone are settings of a
// lab that does not exist.
func (t Topology) HasLab() bool {
	for _, d := range t.Devices {
		if !d.Type.IsGateway() {
			return true
		}
	}
	return false
}

// HasGateway reports whether the topology has a gateway of that type (DeviceTypeVPNGateway or DeviceTypeInternetGateway).
func (t Topology) HasGateway(kind DeviceType) bool {
	for _, d := range t.Devices {
		if d.Type == kind {
			return true
		}
	}
	return false
}

// gatewayNamed finds the gateway device of that name.
func (t Topology) gatewayNamed(name string) (Device, bool) {
	for _, d := range t.Devices {
		if d.Type.IsGateway() && d.Name == name {
			return d, true
		}
	}
	return Device{}, false
}

func (t Topology) gatewayRefValid(gateway string) bool {
	_, ok := t.gatewayNamed(gateway)
	return ok
}

func (t Topology) networkIPRefValid(ref NetworkIPRef, minimum int32) bool {
	return ref.Host >= minimum && ref.Host <= 254 && t.gatewayRefValid(ref.Gateway)
}

func validDHCPRanges(ranges []DHCPRange) bool {
	used := make(map[int32]bool)
	for _, r := range ranges {
		if r.Start < 2 || r.End > 254 || r.Start > r.End {
			return false
		}
		for host := r.Start; host <= r.End; host++ {
			if used[host] {
				return false
			}
			used[host] = true
		}
	}
	return true
}

func validIPv4(value string) bool {
	parsed, err := netip.ParseAddr(value)
	return err == nil && parsed.Is4()
}

func routesInvalid(ip IPConfig) bool {
	if ip.Type != IPConfigTypeStatic {
		return len(ip.Routes) > 0
	}
	for _, route := range ip.Routes {
		if route.DstRef != nil || route.ViaRef != nil {
			continue // typed references are validated by addressReferencesInvalid
		}
		dst, dstErr := netip.ParsePrefix(route.Dst)
		via, viaErr := netip.ParseAddr(route.Via)
		if dstErr != nil || viaErr != nil || dst.Addr().Is4() != via.Is4() {
			return true
		}
	}
	return false
}

// maxPersistenceDebounce bounds how long a device's writable layer may stay quiet before a snapshot.
const maxPersistenceDebounce = 24 * time.Hour

// invalidPersistence names what is wrong with a device's state persistence, or "" when it is fine.
// Persistence needs a container (a switch or hub has no state); the debounce is a Go duration.
func invalidPersistence(d Device) string {
	if d.Persistence == nil {
		return ""
	}
	if !d.Type.IsNode() {
		return "device_type"
	}
	if d.Persistence.Debounce != "" {
		debounce, err := time.ParseDuration(d.Persistence.Debounce)
		if err != nil || debounce < time.Second || debounce > maxPersistenceDebounce {
			return "debounce"
		}
	}
	return ""
}

// EffectiveProfile is the profile a node runs as: an unset profile is the container. "" for a switch or a hub.
func (d Device) EffectiveProfile() NodeProfile {
	if !d.Type.IsNode() {
		return ""
	}
	if d.Profile == "" {
		return NodeProfileContainer
	}
	return d.Profile
}

// IsNode reports whether the device is a node (it runs a workload, whatever its profile).
func (d Device) IsNode() bool { return d.Type.IsNode() }

// Normalize rewrites the former container type as a node with the container profile and gives a node without a
// profile the container profile. Idempotent.
func (d *Device) Normalize() {
	if d.Type == DeviceTypeContainer {
		d.Type = DeviceTypeNode
		if d.Profile == "" {
			d.Profile = NodeProfileContainer
		}
	}
	if d.Type == DeviceTypeNode && d.Profile == "" {
		d.Profile = NodeProfileContainer
	}
	// The screen is the virtual machine's own, not a port of the guest: a port once stored for it is dropped.
	for i, a := range d.Access {
		if a.Kind == AccessVNC && a.Port != 0 {
			d.Access = slices.Clone(d.Access)
			d.Access[i].Port = 0
		}
	}
}

// UnmarshalJSON reads a device and normalizes it, so stored data and archives in the former form (type container)
// load as nodes.
func (d *Device) UnmarshalJSON(data []byte) error {
	type plain Device
	var decoded plain
	if err := json.Unmarshal(data, &decoded); err != nil {
		return err
	}
	*d = Device(decoded)
	d.Normalize()
	return nil
}

// NodeProfilesUsed lists the profiles of the nodes of the variants, in the order of NodeProfiles.
func NodeProfilesUsed(variants []Variant) []NodeProfile {
	seen := make(map[NodeProfile]bool, len(NodeProfiles))
	for _, variant := range variants {
		for _, device := range variant.Topology.Devices {
			if profile := device.EffectiveProfile(); profile != "" {
				seen[profile] = true
			}
		}
	}
	var out []NodeProfile
	for _, profile := range NodeProfiles {
		if seen[profile] {
			out = append(out, profile)
		}
	}
	return out
}

// NodeProfileSet is a set of node profiles, small and comparable (a field of the placement need).
type NodeProfileSet uint8

func profileBit(profile NodeProfile) NodeProfileSet {
	for i, known := range NodeProfiles {
		if known == profile {
			return 1 << i
		}
	}
	return 0
}

// Add returns the set with the profile.
func (s NodeProfileSet) Add(profile NodeProfile) NodeProfileSet { return s | profileBit(profile) }

// Union returns the profiles of both sets.
func (s NodeProfileSet) Union(o NodeProfileSet) NodeProfileSet { return s | o }

// Has reports whether the profile is in the set.
func (s NodeProfileSet) Has(profile NodeProfile) bool {
	return profile != "" && s&profileBit(profile) != 0
}

// List is the profiles of the set in the order of NodeProfiles.
func (s NodeProfileSet) List() []NodeProfile {
	var out []NodeProfile
	for _, profile := range NodeProfiles {
		if s.Has(profile) {
			out = append(out, profile)
		}
	}
	return out
}

// NodeProfileSetOf is the profiles the nodes of the variants run as.
func NodeProfileSetOf(variants []Variant) NodeProfileSet {
	var set NodeProfileSet
	for _, profile := range NodeProfilesUsed(variants) {
		set = set.Add(profile)
	}
	return set
}
