import { apiGet } from "@/api/client"

export type ResourceAmount = { CPUMillicores: number; MemoryBytes: number }

/**
 * The platform's device resources settings. A device is a whole number of blocks (Block is one block);
 * there is no custom size. Presets are ascending by Blocks; a device above FrameBlocks needs an approved
 * elevation, up to CeilingBlocks.
 */
export type ResourcesConfig = {
  Block: ResourceAmount
  Presets: ({ ID: string; Blocks: number } & ResourceAmount)[]
  DefaultPreset: string
  FrameBlocks: number
  CeilingBlocks: number
  Frame: ResourceAmount
  Ceiling: ResourceAmount
  /** The sizes of a virtual machine, with their own frame and ceiling (older servers do not send them: no virtual machines). */
  VM?: Pick<ResourcesConfig, "Presets" | "DefaultPreset" | "Frame" | "Ceiling" | "FrameBlocks" | "CeilingBlocks"> & {
    /** false: the platform has switched virtual machines off (the editor's own mark, from PlatformProfiles). */
    Offered?: boolean
  }
  MaxDevicesPerLab: number
  MaxInterfacesPerDevice: number
  MaxPortsPerSwitch: number
  /** The console-line limits of the laboratory (older servers do not send them: the editor uses 4, 16 and 64). */
  MaxConsolePortsPerDevice?: number
  MaxSerialPortsPerDevice?: number
  MaxConsoleCablesPerLab?: number
  /** Variants of one task differing by more than this percent trigger a warning. */
  VariantSpreadWarnPercent: number
}

/** How many of the labs in use can run an option: `none` disables it, `some` warns, `all` and `unknown` say nothing. */
export type LabSupportValue = "all" | "some" | "none" | "unknown"

/** What the laboratories can run (GET /exercises/capabilities, block LabCapabilities). Every key is always present. */
export type LabCapabilities = {
  /** false: nothing reported yet, every value is `unknown`. */
  Known: boolean
  Observations: {
    file: LabSupportValue; directory: LabSupportValue; process: LabSupportValue; port: LabSupportValue
    kernel_param: LabSupportValue; request: LabSupportValue; permission: LabSupportValue; custom: LabSupportValue
    "file.type": LabSupportValue; "file.checksum": LabSupportValue
  }
  Access: { http: LabSupportValue; terminal: LabSupportValue; vnc: LabSupportValue; rdp: LabSupportValue }
  Profiles: { container: LabSupportValue; microvm: LabSupportValue; vm: LabSupportValue }
  Bootstrap: LabSupportValue
  Checks: LabSupportValue
  VPNReverse: LabSupportValue
  /** Console ports, serial ports and console cables (older servers do not send it: nothing is said). */
  ConsoleCables?: LabSupportValue
  /** A device can be set to start after others. */
  StartOrder?: LabSupportValue
  /** The ranges the laboratories take their own networks from; absent: the standard one. */
  LabNetworks?: string[]
  /** Which profiles the platform offers at all (absent: an older server, no virtual machines). */
  PlatformProfiles?: { container: boolean; microvm: boolean; vm: boolean }
}

export type ExerciseCapabilities = {
  /** Older servers do not send it: then nothing is disabled. */
  LabCapabilities?: LabCapabilities
  Laboratories: boolean
  /** How many test labs one user may run at once (older servers: one). */
  MaxActiveTestDeploys?: number
  /** How many gateways (VPN and Internet together) one lab may have; the editor never assumes a number of its own. */
  MaxLabGateways: number
  /** The platform can keep a container's state across an unplanned restart (device Persistence). */
  DevicePersistence?: boolean
  Resources: ResourcesConfig
  /**
   * A laboratory in use serves console ports and console cables, so a test lab that uses them can start. False: the ports and
   * cables still save and publish, but a test lab with them is refused. Older servers do not send it (nothing is said).
   */
  ConsoleCablesAvailable?: boolean
  /**
   * A laboratory in use puts the guest kernel's log on a console port of a microVM device (agent contract 3.2). False: the flag
   * still saves and publishes, but a test lab with it is refused. Older servers do not send it (nothing is said).
   */
  KernelLogAvailable?: boolean
}

/** Editor-only capability: does not expose agent inventory or monitoring. */
export function getExerciseCapabilities(): Promise<ExerciseCapabilities> {
  return apiGet<ExerciseCapabilities>("/api/exercises/capabilities")
}
