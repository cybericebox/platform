package stub

import (
	"context"
	"time"

	labclient "github.com/cybericebox/laboratory/pkg/agent/client"
	labpb "github.com/cybericebox/laboratory/pkg/agent/protobuf"
)

const (
	gib = int64(1) << 30
	mib = int64(1) << 20

	clusterCPU    = int64(64000)
	clusterMemory = 256 * gib
)

func (s *Stub) featuresProto() *labpb.FeaturesResponse {
	sizing := &labpb.PodSizing{BaseCpuMillicores: 100, BaseMemoryBytes: 128 * mib, PerUnitCpuMillicores: 2, PerUnitMemoryBytes: mib, MaxUnits: 1000}
	size := &labpb.PodSize{CpuMillicores: 100, MemoryBytes: 128 * mib}
	on := true
	return &labpb.FeaturesResponse{
		Tenant: Tenant, ContractVersion: labclient.ContractVersion,
		StatePersistence: &labpb.StatePersistenceFeature{Available: true, DefaultDebounceMs: 5000, WriteQuotaBytes: gib, MaxFileSizeBytes: 256 * mib, RegistryQuotaBytes: 10 * gib, MaxEntries: 100000, VmWriteQuotaBytes: 4 * gib, VmMaxFileSizeBytes: gib},
		ImageCache:       &labpb.ImageCacheFeature{},
		Scheduler:        &labpb.SchedulerFeature{Enabled: true, MaxPods: 5000, NodeTimeoutSeconds: 300},
		Endpoints:        &labpb.EndpointsFeature{LabsDomain: s.opts.LabsDomain, VpnEndpoint: "vpn.stub.localhost:51820"},
		Certificate:      &labpb.CertificateFeature{NotAfterUnix: time.Now().Add(certTTL).Unix(), IssuedTtlSeconds: int64(certTTL.Seconds())},
		Proxy:            &labpb.ProxyFeature{GrantMaxTtlSeconds: 86400},
		Limits: &labpb.LimitsFeature{
			Device: &labpb.DeviceLimits{MaxCpuMillicores: 8000, MaxMemoryBytes: 16 * gib, DefaultCpuMillicores: 100, DefaultMemoryBytes: 128 * mib},
			Lab:    &labpb.LabLimits{MaxDevices: 64},
			Tenant: &labpb.TenantLimits{MaxLabs: 2000},
			Group:  &labpb.GroupLimits{MaxLabs: 200, MaxCpuMillicores: clusterCPU, MaxMemoryBytes: clusterMemory},
		},
		DeviceProfiles:    []string{"container", "microvm", "vm"},
		GroupPods:         &labpb.GroupPodsFeature{Vpn: sizing, Gateway: sizing, DefaultVpn: size, DefaultGateway: size},
		GroupLimits:       &labpb.GroupLimitsFeature{MaxUsers: 1000, MaxLabs: 200, DefaultUsers: 10, DefaultLabs: 10},
		Constants:         &labpb.DeviceConstants{MaxInterfacesPerContainer: 8, MaxPortsPerSwitchOrHub: 48, HardMaxDevicesPerLab: 128, MaxConsolePorts: 8, MaxSerialPorts: 8},
		TenantQuota:       &labpb.TenantQuotaFeature{},
		Lifecycle:         &labpb.LifecycleFeature{PerLabStop: true, RequiredSnapshot: true, ConfirmedRuntime: true, RetainedRestart: true, FullGroupStop: true},
		Reservations:      &labpb.ReservationsFeature{EndingNoticeSeconds: 900},
		Checks:            &labpb.ChecksFeature{Enabled: true, MaxChecksPerLab: 64, MaxPartsPerCheck: 8, MaxTimeLimitSeconds: 600, MaxScheduleSeconds: 86400, MaxDetailBytes: 2048, Observations: []string{"file", "custom", "directory", "process", "port", "kernel_param", "request", "permission", "file.type", "file.checksum"}},
		Bootstrap:         &labpb.BootstrapFeature{MaxScriptBytes: 64 << 10, MaxFiles: 32, MaxFileBytes: 256 << 10, MaxTotalBytes: 512 << 10, MaxTimeLimitSeconds: 3600, MaxAttempts: 3},
		Vpn:               &labpb.VPNFeature{ReverseConnections: true, MaxGateways: 4, Enabled: &on},
		Access:            &labpb.AccessFeature{Http: true, Terminal: true, Vnc: true},
		Activity:          &labpb.ActivityFeature{Enabled: true, MaxEvents: 1000, RingMinutes: 60, ConsoleMaxLifetimeS: 3600, DeviceTouch: true},
		Internet:          &labpb.InternetFeature{Enabled: true},
		AllowedRegistries: &labpb.AllowedRegistriesFeature{Any: true},
		ConsoleCables:     &labpb.ConsoleCablesFeature{Enabled: true, MaxCablesPerLab: 64, MaxBytesPerSecond: 65536, KernelLog: true},
		LabBaseNetwork:    "10.128.0.0/9",
		StartOrder:        &labpb.StartOrderFeature{Enabled: true, MaxDependencies: 8},
	}
}

// capacityProto is the tenant view of the capacity; the caller holds the lock.
func (s *Stub) capacityProto() *labpb.CapacityResponse {
	var cpu, memory int64
	for _, l := range s.labs {
		if l.ready && !l.stopped() {
			amount := l.requests()
			cpu, memory = cpu+amount.GetCpuMillicores(), memory+amount.GetMemoryBytes()
		}
	}
	free, freeMemory := clusterCPU-cpu, clusterMemory-memory
	if s.scenario == ScenarioNoResources {
		free, freeMemory = 0, 0
	}
	profiles := make([]*labpb.NodeProfileCapacity, 0, 3)
	for _, name := range []string{"container", "microvm", "vm"} {
		profiles = append(profiles, &labpb.NodeProfileCapacity{Profile: name, AvailableNow: true})
	}
	return &labpb.CapacityResponse{
		Tenant: Tenant, CpuReservedMillicores: cpu, MemoryReservedBytes: memory, UsageAvailable: true, CpuUsedMillicores: cpu / 3, MemoryUsedBytes: memory / 2,
		CpuFreeMillicores: free, MemoryFreeBytes: freeMemory, GroupOverheadCpuMillicores: 200, GroupOverheadMemoryBytes: 256 * mib,
		HasMaxDevice: true, MaxDeviceCpuMillicores: 8000, MaxDeviceMemoryBytes: 16 * gib,
		HasCurrent: true, CurrentCpuMillicores: clusterCPU, CurrentMemoryBytes: clusterMemory, NodeProfiles: profiles,
	}
}

func (s *Stub) GetFeatures(context.Context, *labpb.Empty) (*labpb.FeaturesResponse, error) {
	return s.featuresProto(), nil
}

func (s *Stub) GetCapacity(context.Context, *labpb.Empty) (*labpb.CapacityResponse, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.advance(time.Now())
	return s.capacityProto(), nil
}

func (s *Stub) ListMaintenanceWindows(context.Context, *labpb.ListMaintenanceWindowsRequest) (*labpb.MaintenanceWindowList, error) {
	return &labpb.MaintenanceWindowList{}, nil
}
