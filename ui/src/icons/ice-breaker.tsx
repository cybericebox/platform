import { createLucideIcon } from "lucide-react"

// «Криголам», the first solve: an ice cube with one small drop under it (owner, 2026-12-27). Lucide has no such mark;
// drawn on its grid and with its stroke.
export const IceBreaker = createLucideIcon("ice-breaker", [
  ["path", { d: "M12 1.5 19 5v7.5L12 16l-7-3.5V5Z", key: "cube" }],
  ["path", { d: "m5 5 7 3.5L19 5", key: "top" }],
  ["path", { d: "M12 8.5V16", key: "edge" }],
  ["path", { d: "M12 18.5c1.1 1.200 1.700 2 1.700 2.700a1.700 1.700 0 0 1-3.400 0c0-.700.6-1.500 1.700-2.700Z", key: "drop" }],
])
