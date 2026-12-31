/**
 * serverFieldPath.ts — turns the `field` of a document error (daemon error model: public context `task`, `device`, `key`,
 * `field`; on import also `path`) into a path in the editor form, so the message can sit beside the control.
 *
 * `field` is relative to what the error names:
 *   task:    check.answer.values · check.answer.input_hint · check.state.interval ·
 *            check.state.conditions[2].port.port · check.state.conditions[0].observation · requires[1]
 *   device:  bootstrap.env[2].name · bootstrap.files[0].source · bootstrap.script · access[1].port · command · args · image ·
 *            (a gateway is a device) dhcp · dhcp_ranges · dns · reverse_connections ·
 *            start_after · console_ports · console_ports[2].command · console_ports[1].native · serial_ports[1].path · kernel_log
 *   variant: variables[1].name · defender.seat · defender.off_limits[2] · defender.credentials[1].port · opponents[1].seat
 * Only a reliably identified field gets a path; an unknown shape gives null (the error stays a form-level one).
 */

const OBSERVATION_FORM_KEY: Record<string, string> = {
  file: "File", directory: "Directory", process: "Process", port: "Port", kernel_param: "KernelParam", request: "Request", permission: "Permission", custom: "Custom",
}

/** snake_case to PascalCase: `body_contains` -> `BodyContains`. */
export const pascal = (key: string): string => key.split("_").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("")

type Segment = string | number

/** `a[2].b` -> ["a", 1, "b"]: the daemon counts list items from 1 (`hints[1]` is the first hint), the form from 0. null when the text has another shape or an index below 1. */
function segments(field: string): Segment[] | null {
  const out: Segment[] = []
  for (const part of field.split(".")) {
    const match = /^([a-z_]+)((?:\[\d+\])*)$/.exec(part)
    if (!match) return null
    out.push(match[1])
    for (const index of match[2].matchAll(/\[(\d+)\]/g)) {
      if (Number(index[1]) < 1) return null
      out.push(Number(index[1]) - 1)
    }
  }
  return out
}

/** `options[n]` and its likes: the text of that row (the left side of a pair) holds the message. */
function answerPath(list: string, index: Segment | undefined, key: Segment | undefined): Segment[] {
  const path: Segment[] = ["Check", "Answer", pascal(list)]
  if (typeof index !== "number") return path
  const row = list === "pairs" ? "Left" : list === "accept" ? undefined : "Text"
  const leaf = typeof key === "string" ? pascal(key) : row
  return leaf === undefined ? [...path, index] : [...path, index, leaf]
}

/** Path below a task (`Check.State.Conditions.2.Port.Port`), or null. */
export function taskFieldPath(field: string): Segment[] | null {
  const parts = segments(field)
  if (!parts) return null
  const [head, ...rest] = parts
  if (head === "requires") return typeof rest[0] === "number" ? ["Requires", rest[0]] : ["Requires"]
  if (head === "key" || head === "name" || head === "difficulty" || head === "description" || head === "kind") return [pascal(head)]
  // `content[N].x`, N from 1; an embed names its video on the wire and a link in the form.
  if (head === "content") {
    if (typeof rest[0] !== "number") return ["Content"]
    const key = rest[1] === undefined ? undefined : String(rest[1])
    if (key === undefined) return ["Content", rest[0]]
    // A stored file has one control: the name travels with the file.
    if (key === "file_id" || key === "file" || key === "name") return ["Content", rest[0], "FileID"]
    return ["Content", rest[0], key === "video_id" || key === "provider" || key === "id" ? "Url" : pascal(key)]
  }
  // `hints[N].text`, N from 1 on the wire
  if (head === "hints") return typeof rest[0] === "number" ? (rest[1] === "text" ? ["Hints", rest[0], "Text"] : ["Hints", rest[0]]) : ["Hints"]
  if (head !== "check") return null
  if (rest[0] === "answer") return rest.length === 1 ? ["Check", "Answer"]
    : answerPath(String(rest[1]), rest[2], rest[3])
  if (rest[0] !== "state") return null
  if (rest[1] === "conditions") {
    const index = rest[2]
    if (typeof index !== "number") return ["Check", "State", "Conditions"]
    const base: Segment[] = ["Check", "State", "Conditions", index]
    if (rest.length === 3) return base
    if (rest[3] === "device_id" || rest[3] === "timeout") return [...base, pascal(String(rest[3]))]
    if (rest[3] === "observation") return [...base, "Kind"]
    const kind = OBSERVATION_FORM_KEY[String(rest[3])]
    if (!kind) return null
    return rest[4] === undefined ? [...base, kind] : [...base, kind, pascal(String(rest[4]))]
  }
  return rest[1] === undefined ? ["Check", "State"] : ["Check", "State", pascal(String(rest[1]))]
}

/** Path below a device (`Bootstrap.Env.2.Name`, `Access.1.Port`), or null. */
export function deviceFieldPath(field: string): Segment[] | null {
  const parts = segments(field)
  if (!parts) return null
  const [head, ...rest] = parts
  if (head === "bootstrap") {
    if (rest.length === 0) return ["Bootstrap"]
    const [group, index, key] = rest
    if ((group === "env" || group === "files") && typeof index === "number") {
      const list = group === "env" ? "Env" : "Files"
      return key === undefined ? ["Bootstrap", list, index] : ["Bootstrap", list, index, pascal(String(key))]
    }
    return ["Bootstrap", pascal(String(group))]
  }
  if (head === "sign_in") {
    const [index, key] = rest
    if (typeof index !== "number") return ["SignIn"]
    return key === undefined ? ["SignIn", index] : ["SignIn", index, pascal(String(key))]
  }
  if (head === "access") {
    const [index, key] = rest
    if (typeof index !== "number") return ["Access"]
    return key === undefined ? ["Access", index] : ["Access", index, pascal(String(key))]
  }
  if (["command", "args", "image", "name", "system", "hardware", "profile", "persistence"].includes(String(head))) return [pascal(String(head))]
  if (head === "console_ports" || head === "serial_ports") {
    const list = head === "console_ports" ? "ConsolePorts" : "SerialPorts"
    const [index, key, sub] = rest
    if (typeof index !== "number") return [list]
    if (key === undefined) return [list, index]
    // The native line is the mode of the port in the form; its port is the TCP port field.
    if (key === "native") return [list, index, sub === "port" ? "Port" : "Mode"]
    if (key === "name" || key === "command" || key === "user" || key === "path") return [list, index, pascal(String(key))]
    return null
  }
  if (head === "kernel_log") return ["KernelLog"]
  if (head === "start_after") return ["StartAfter"]
  if (head === "dhcp") return ["DHCP"]
  if (head === "dhcp_ranges") return ["DHCPRanges"]
  if (head === "dns") return ["DNS"]
  if (head === "reverse_connections") return ["ReverseConnections"]
  return null
}

/** Path below a variant (`Topology.Variables.1.Name`), or null. */
export function variantFieldPath(field: string): Segment[] | null {
  const parts = segments(field)
  if (!parts) return null
  const [head, ...rest] = parts
  if (head === "variables") {
    const [index, key] = rest
    if (typeof index !== "number") return ["Topology", "Variables"]
    return key === undefined ? ["Topology", "Variables", index] : ["Topology", "Variables", index, pascal(String(key))]
  }
  if (head === "defender") {
    const [key, index, sub] = rest
    if (key === "seat") return ["Defender", "Seat"]
    if (key === "topology") return ["Defender", "Topology"]
    // The off-limits list is one control (a menu of devices).
    if (key === "off_limits") return ["Defender", "OffLimits"]
    if (key === "credentials") {
      if (typeof index !== "number") return ["Defender", "Credentials"]
      // A credential as a whole (a repeated device, port and user) sits at its user, where the form puts that error too.
      if (sub === undefined) return ["Defender", "Credentials", index, "User"]
      return sub === "device" || sub === "port" || sub === "user" || sub === "value" ? ["Defender", "Credentials", index, pascal(String(sub))] : null
    }
    return null
  }
  if (head === "opponents") {
    const [index, key] = rest
    // Only the seat of an opponent has a control; any other field of it is an error of the opponents as a whole.
    return typeof index === "number" && key === "seat" ? ["Opponents", index, "Seat"] : ["Opponents"]
  }
  return null
}

/** Daemon error 23522 (ErrGatewayLimit): more gateways in the lab than the platform allows. */
export const ERR_GATEWAY_LIMIT = 23522

/**
 * Daemon error 23202 (ErrNameHasSeparator): a device name or a variable name has ':'. `field` is "device" (the name of `device`)
 * or "env[M].name" (variable M of `device`, counted from 1; the context also has `name`).
 */
export const ERR_NAME_SEPARATOR = 23202

/** Daemon error 23105 (ErrNodeProfilePersistence): persistence asked on a microvm/vm profile. */
export const ERR_NODE_PROFILE_PERSISTENCE = 23105

/**
 * Path below a device for an error with a code. Most codes use `field` as is (deviceFieldPath); 23105 names
 * `persistence`, but that switch does not exist for the profile, so the error sits at the “Launch profile” field.
 */
export function deviceErrorPath(code: number, field: string): Segment[] | null {
  if (code === ERR_NODE_PROFILE_PERSISTENCE) return ["Profile"]
  // 23522 (ErrGatewayLimit): `device` is the first gateway over the limit, so the error sits at its name.
  if (code === ERR_GATEWAY_LIMIT) return ["Name"]
  // 23202: field "device" is the name of the device itself, "env[M].name" is a variable of its environment (`bootstrap.` is left out on the wire).
  if (code === ERR_NAME_SEPARATOR) return field === "device" ? ["Name"] : deviceFieldPath(`bootstrap.${field}`)
  return deviceFieldPath(field)
}
