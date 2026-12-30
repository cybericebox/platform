import { createLucideIcon } from "lucide-react"

// A letter with a gear, which lucide does not have: the cut envelope of its «mail-search» and the small gear of its
// «folder-cog» in the lower right corner, on the same grid and with the same stroke.
export const MailCog = createLucideIcon("mail-cog", [
  ["path", { d: "M22 10.5V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h8.5", key: "envelope" }],
  ["path", { d: "m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7", key: "flap" }],
  ["path", { d: "m14.305 19.53.923-.382", key: "g1" }],
  ["path", { d: "m15.228 16.852-.923-.383", key: "g2" }],
  ["path", { d: "m16.852 15.228-.383-.923", key: "g3" }],
  ["path", { d: "m16.852 20.772-.383.924", key: "g4" }],
  ["path", { d: "m19.148 15.228.383-.923", key: "g5" }],
  ["path", { d: "m19.53 21.696-.382-.924", key: "g6" }],
  ["path", { d: "m20.772 16.852.924-.383", key: "g7" }],
  ["path", { d: "m20.772 19.148.924.383", key: "g8" }],
  ["circle", { cx: "18", cy: "18", r: "3", key: "hub" }],
])
