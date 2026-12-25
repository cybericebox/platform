package exerciseModel

import (
	"iter"
	"net/netip"

	"github.com/gofrs/uuid"
)

// What is allowed and yet worth telling the author: an import report and pkg/exercisecheck carry these, and they stop
// nothing.

// PlatformAddressRange is the range the platform gives the labs their networks from by default. An address of it written
// by hand may meet one the platform hands out. The laboratory is to report its own range later.
var PlatformAddressRange = netip.MustParsePrefix("10.128.0.0/9")

// The names of the warnings in an import report.
const (
	WarnOwnAddressInPlatformRange = "own_address_in_platform_range"
	WarnLayoutUnknownName         = "layout_unknown_name"
	WarnDHCPWithoutServer         = "dhcp_without_server"
)

// Warnings is every warning of the version: its name, and the coded failure that names its place (the variant, and the
// device, interface and field). A linked variant has its base's topology, so it is not looked at again.
func (v *ExerciseVersion) Warnings() iter.Seq2[string, error] {
	return func(yield func(string, error) bool) {
		for i, variant := range v.Variants {
			if variant.LinkedTo.Valid {
				continue
			}
			if !variant.Topology.warnings(func(name string, warning error) bool { return yield(name, InVariant(warning, i+1)) }) {
				return
			}
		}
	}
}

// warnings passes each warning of the topology to yield; false when yield wants no more.
func (t Topology) warnings(yield func(string, error) bool) bool {
	byID := make(map[uuid.UUID]Device, len(t.Devices))
	for _, device := range t.Devices {
		byID[device.ID] = device
	}
	links, vertex := t.l2Links(byID)
	for _, device := range t.Devices {
		for _, iface := range device.Interfaces {
			switch iface.IP.Type {
			case IPConfigTypeStatic:
				for _, address := range iface.IP.Addresses {
					prefix, err := netip.ParsePrefix(address)
					if err != nil || !PlatformAddressRange.Contains(prefix.Addr()) {
						continue
					}
					if !yield(WarnOwnAddressInPlatformRange, ErrWarnOwnAddressInPlatformRange.
						WithPublicContext("device", device.Name).WithPublicContext("interface", iface.Name).
						WithPublicContext("address", address).WithPublicContext("range", PlatformAddressRange.String()).Err()) {
						return false
					}
				}
			case IPConfigTypeDHCP, IPConfigTypeDHCPPreset:
				start := vertex(Endpoint{Kind: EndpointDevice, DeviceID: device.ID, Interface: iface.Name})
				// An interface with no cable is in no network yet.
				if len(links[start]) == 0 || t.hasDHCPServer(reachable(links, start), vertex) {
					continue
				}
				if !yield(WarnDHCPWithoutServer, ErrWarnDHCPWithoutServer.
					WithPublicContext("device", device.Name).WithPublicContext("interface", iface.Name).Err()) {
					return false
				}
			}
		}
	}
	for _, problem := range t.LayoutProblems() {
		warning := ErrWarnLayoutUnknownName.
			WithPublicContext("field", "visual_render."+problem.Section).
			WithPublicContext("device", problem.Device)
		if problem.Port != "" {
			warning = warning.WithPublicContext("interface", problem.Port)
		}
		if problem.Icon != "" {
			warning = warning.WithPublicContext("icon", problem.Icon)
		}
		if !yield(WarnLayoutUnknownName, warning.Err()) {
			return false
		}
	}
	return true
}

// hasDHCPServer reports whether a gateway that serves addresses is among the network's vertices.
func (t Topology) hasDHCPServer(network map[string]bool, vertex func(Endpoint) string) bool {
	for _, device := range t.Devices {
		if device.Type.IsGateway() && device.DHCP && network[vertex(Endpoint{Kind: EndpointDevice, DeviceID: device.ID, Interface: GatewayPort})] {
			return true
		}
	}
	return false
}
