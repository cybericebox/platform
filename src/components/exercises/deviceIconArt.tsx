import type { ReactNode } from "react"
import type { TopologyIconKey } from "@/lib/topologyIcons"

/**
 * The device pictograms, drawn on a shared 24-unit grid with a 1.5 stroke in the text colour, so both themes work.
 * Network devices follow the customary symbols (router, switch, layer 3 switch, hub).
 */
export const DEVICE_ART: Record<TopologyIconKey, ReactNode> = {
  router: <><circle cx="12" cy="12" r="10"/><path d="M3.8 12h5.7M7.5 10l2 2-2 2M20.2 12h-5.7M16.5 10l-2 2 2 2M12 9.5V4M10 6l2-2 2 2M12 14.5V20M10 18l2 2 2-2"/></>,
  switch: <><rect x="2" y="2" width="20" height="20" rx="2.5"/><path d="M9 6.3h9.5M16.5 4.5l2 1.8-2 1.8M15 10.1H5.5M7.5 8.3l-2 1.8 2 1.8M9 13.9h9.5M16.5 12.1l2 1.8-2 1.8M15 17.7H5.5M7.5 15.9l-2 1.8 2 1.8"/></>,
  "switch-l3": <><rect x="1.5" y="1.5" width="21" height="21" rx="2.5"/><circle cx="12" cy="12" r="2.8"/><path d="M12 9.2V4M10.5 5.5 12 4l1.5 1.5M12 14.8V20M10.5 18.5 12 20l1.5-1.5M9.2 12H4M5.5 10.5 4 12l1.5 1.5M14.8 12H20M18.5 10.5 20 12l-1.5 1.5M10 10 5.5 5.5M5.5 7.5v-2h2M14 10l4.5-4.5M16.5 5.5h2v2M10 14l-4.5 4.5M5.5 16.5v2h2M14 14l4.5 4.5M16.5 18.5h2v-2"/></>,
  hub: <><rect x="2" y="4.5" width="20" height="15" rx="2"/><path d="M5.5 10h13M8.3 7.4 5.5 10l2.8 2.6M15.7 7.4 18.5 10l-2.8 2.6"/><circle fill="currentColor" stroke="none" cx="7" cy="16" r="1"/><circle fill="currentColor" stroke="none" cx="10.3" cy="16" r="1"/><circle fill="currentColor" stroke="none" cx="13.7" cy="16" r="1"/><circle fill="currentColor" stroke="none" cx="17" cy="16" r="1"/></>,
  wifi: <><path d="M5 8.500a10 10 0 0 1 14 0M8 11.800a5.500 5.500 0 0 1 8 0"/><rect x="4" y="16" width="16" height="5" rx="1.5"/><circle fill="currentColor" stroke="none" cx="12" cy="14.3" r="1.2"/><circle fill="currentColor" stroke="none" cx="7" cy="18.5" r="0.9"/></>,
  proxy: <><rect x="9.5" y="4" width="5" height="16" rx="1.5"/><path d="M2 12h5.5M5.5 9.5 8 12l-2.5 2.5M16.5 12H22M19.5 9.5 22 12l-2.5 2.5"/></>,
  internet: <><path d="M7 18.5a4.500 4.500 0 0 1-.600-8.960 6 6 0 0 1 11.500-.900A4.800 4.800 0 0 1 17 18.500Z"/></>,
  host: <><rect x="5" y="2.5" width="14" height="19" rx="1.5"/><path d="M5 9h14M5 15.5h14"/><circle fill="currentColor" stroke="none" cx="8.5" cy="5.8" r="1"/><circle fill="currentColor" stroke="none" cx="8.5" cy="12.2" r="1"/><circle fill="currentColor" stroke="none" cx="8.5" cy="18.5" r="1"/></>,
  vm: <><rect x="2" y="2" width="20" height="20" rx="3" strokeDasharray="3.2 2.6"/><rect x="6" y="6.5" width="12" height="8.5" rx="1"/><path d="M9 18h6M12 15v3"/></>,
  web: <><rect x="2.5" y="3.5" width="19" height="17" rx="2"/><path d="M2.5 8.500h19M10 11.500l-3 3 3 3M14 11.500l3 3-3 3"/><circle fill="currentColor" stroke="none" cx="5.5" cy="6" r="0.8"/><circle fill="currentColor" stroke="none" cx="8.3" cy="6" r="0.8"/></>,
  mail: <><rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M3 6.500l9 7 9-7"/></>,
  dns: <><rect x="1" y="5" width="22" height="14" rx="2"/><path d="M4.500 8.500v7h.800c1.800 0 2.700-1.400 2.700-3.500s-.9-3.500-2.700-3.500ZM10 15.500v-7l3.500 7v-7M20 9.400c-.3-.6-.9-.9-1.600-.9-1 0-1.800.6-1.800 1.600 0 2.200 3.500 1.400 3.500 3.700 0 1-.8 1.700-1.800 1.700-.8 0-1.500-.4-1.800-1"/></>,
  database: <><ellipse cx="12" cy="5.500" rx="8" ry="3"/><path d="M4 5.500v13c0 1.700 3.600 3 8 3s8-1.300 8-3v-13M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3"/></>,
  files: <><path d="M3 19V6a1.500 1.500 0 0 1 1.500-1.500H9l2.500 3h8A1.500 1.500 0 0 1 21 9v10a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 19ZM3 11h18"/></>,
  dc: <><rect x="2.5" y="4" width="19" height="16" rx="2"/><circle cx="8.5" cy="10" r="2.5"/><path d="M5 16.500a3.500 3.500 0 0 1 7 0M14.500 9.500h4M14.500 13h4"/></>,
  workstation: <><rect x="2.5" y="3.5" width="19" height="13" rx="1.5"/><path d="M12 16.5v4M7.5 20.5h9"/></>,
  laptop: <><path d="M5 15.500V6a1.500 1.500 0 0 1 1.500-1.500h11A1.500 1.500 0 0 1 19 6v9.500M4 15.500h16l2 2.800a.8.8 0 0 1-.700 1.200H2.700a.8.8 0 0 1-.700-1.200Z"/></>,
  phone: <><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.500 18.500h3"/></>,
  printer: <><path d="M7 8V3h10v5M7 17H4.500A1.500 1.500 0 0 1 3 15.500v-6A1.500 1.500 0 0 1 4.500 8h15A1.500 1.500 0 0 1 21 9.500v6a1.500 1.500 0 0 1-1.500 1.500H17"/><rect x="7" y="13.5" width="10" height="7.5" rx="0.5"/></>,
  firewall: <><rect x="2.5" y="4" width="19" height="16" rx="1.5"/><path d="M2.5 9.3h19M2.5 14.7h19M9 4v5.3M15.5 4v5.3M12 9.3v5.4M9 14.7V20M15.5 14.7V20"/></>,
  vpn: <><path d="M12 2.5 20 5.5v5.5c0 5-3.2 8.3-8 10.5-4.8-2.2-8-5.500-8-10.500V5.500Z"/><rect x="8.8" y="11" width="6.4" height="5" rx="1"/><path d="M10 11V9.500a2 2 0 0 1 4 0V11"/></>,
  ids: <><path d="M2 12s3.600-6.500 10-6.500S22 12 22 12s-3.600 6.500-10 6.500S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><circle fill="currentColor" stroke="none" cx="12" cy="12" r="1"/></>,
  ips: <><path d="M12 2 20.500 5.500v5.500c0 5.200-3.400 8.700-8.500 11-5.100-2.300-8.500-5.800-8.500-11V5.500ZM6 11.500s2.200-3.800 6-3.800 6 3.800 6 3.800-2.200 3.800-6 3.800-6-3.800-6-3.800Z"/><circle fill="currentColor" stroke="none" cx="12" cy="11.5" r="1.6"/></>,
  siem: <><rect x="2" y="3" width="16" height="5" rx="1.5"/><path d="M11 10H3.500A1.500 1.500 0 0 0 2 11.500v2A1.500 1.500 0 0 0 3.500 15H10M11 17H3.500A1.500 1.500 0 0 0 2 18.500v1A1.500 1.500 0 0 0 3.500 21H11"/><circle cx="16" cy="15" r="4.5"/><path d="M19.300 18.300 22.500 21.500"/><circle fill="currentColor" stroke="none" cx="5" cy="5.5" r="1"/></>,
  attacker: <><path d="M4 15.500V5a1.500 1.500 0 0 1 1.500-1.500h11A1.500 1.500 0 0 1 18 5v3M4 15.500h5.500M2 18.800h8.500"/><circle cx="16.5" cy="15" r="4.5"/><path d="M16.500 8.500v4M16.500 17.500v4M10 15h4M19 15h4"/></>,
  camera: <><path d="M4 4.500h16M5.500 4.500v3a6.500 8 0 0 0 13 0v-3M12 15.500V18M8 20.500h8"/><circle cx="12" cy="9.5" r="2.5"/></>,
  plc: <><path d="M1 12h2M21 12h2"/><rect x="3" y="4" width="10" height="16" rx="1"/><rect x="13" y="4" width="4" height="16" rx="0.8"/><rect x="17" y="4" width="4" height="16" rx="0.8"/><rect x="5.5" y="7" width="5" height="4" rx="0.5"/><circle fill="currentColor" stroke="none" cx="6.5" cy="15.5" r="1"/><circle fill="currentColor" stroke="none" cx="9.5" cy="15.5" r="1"/><circle fill="currentColor" stroke="none" cx="15" cy="8" r="1"/><circle fill="currentColor" stroke="none" cx="19" cy="8" r="1"/><circle fill="currentColor" stroke="none" cx="15" cy="16" r="1"/><circle fill="currentColor" stroke="none" cx="19" cy="16" r="1"/></>,
}
