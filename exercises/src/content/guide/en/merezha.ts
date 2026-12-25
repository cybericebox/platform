// Long-form guide content (English): how the network of a laboratory works.
import { c, note, pre, stages, table, terms, ul } from "./_h"

export const html = `
<p>This page explains how the network of a laboratory is built and who can reach whom. The fields of the editor are described on “<a href="/guide/infrastruktura/">Infrastructure</a>” and “<a href="/guide/prystroi/">Device setup</a>”.</p>
<h2 id="model">The perimeter and the deeper networks</h2>
${terms([
  ["Perimeter", "The network of the VPN gateway. The participant enters it from their own computer. It is only its own /24."],
  ["Deeper networks", "Everything you build behind the perimeter: your own subnets, switches, routers, as many networks as you like. The participant gets there only through a device of the perimeter."],
])}
${pre(`participant ══VPN══ [vpn-1] ──── [switch] ──┬── web.eth0          perimeter: the /24 of the gateway
                                           └── jump.eth0
                                    jump.eth1 ──┬── db.eth0     inner network
                                                └── files.eth0  (your own addresses)`)}
<p><strong>Why a route of your own does not help.</strong> A participant can add a route on their computer, but the inner network is not in the range of the VPN file, and the VPN server forwards only into the gateway networks of their own labs. The ways deeper are a proxy or a tunnel on the perimeter device, or a workstation with a console inside: <a href="/guide/pryklady/#pivot">example</a>.</p>
<p>A network is devices connected by cables directly or through switches and hubs. A network without a gateway is an ordinary inner network.</p>
<h2 id="addresses">Addresses of the perimeter</h2>
<p>You cannot choose the /24 of a gateway: the laboratory assigns it at every start. Only the host numbers are known in advance.</p>
${table(["Address", "Whose it is"], [
  [c(".1"), "The gateway itself."],
  [`${c(".2")} – ${c(".254")}`, "Devices: by number (address_ref) or from DHCP."],
  [c(".255"), "Broadcast."],
])}
<p>To show an address to the participant, put a subnet, address or link placeholder into the task description: the value appears after the start.</p>
<h2 id="ip">How an interface gets its address</h2>
${table(["Mode", "What happens", "When to use it"], [
  [`${c("static")} with ${c("address_ref")}`, "An address of the named gateway’s /24 with your host number. The laboratory sets it before the service starts.", "A server in the perimeter whose address has a fixed number."],
  [`${c("static")} with ${c("addresses")}`, "Your address as written, exactly one per interface.", "Inner networks without a gateway."],
  [c("dhcp-preset"), "The laboratory takes the address from the gateway’s DHCP and sets it. The routes come with it.", "An image without its own DHCP client."],
  [c("dhcp"), "The DHCP client of the image itself takes the address.", "When the image has a client and that is part of the idea."],
  [c("none"), "The interface exists, without an address.", "The participant configures the network."],
])}
${note("warn", `<strong>DHCP exists only on a gateway network with DHCP on.</strong> Use ${c("dhcp")} and ${c("dhcp-preset")} only there: on another network the device gets no address. The import report only <a href="/guide/arkhiv/#stages">warns</a> about it.`)}
${ul([
  "Gateway subnets and participant addresses come from 10.128.0.0/9: this is the standard of the laboratory.",
  "For your own (literal) addresses use the other private ranges: 10.0.0.0 – 10.127.255.255, 172.16.0.0/12, 192.168.0.0/16.",
  "An own address inside 10.128.0.0/9 is allowed but may overlap a gateway or participant network: the import report warns about it.",
  "Whoever changes this standard in their laboratory has to change the documentation and the modules to match.",
  "The VPN file covers the whole standard range 10.128.0.0/9, so it never has to be downloaded again, but the VPN server lets a participant only into the gateway networks of their own labs. An inner network with its own addresses is not in that range, so the participant never reaches it directly: only through a device that stands in both networks.",
  "Do not give a host number inside the DHCP range of the same gateway: DHCP may give it to someone else.",
  "Two different networks of one device must not overlap in addresses.",
])}
<h2 id="switches">Switches and hubs</h2>
${terms([
  ["Switch", "Unmanaged. Learns where each device is and sends a frame only there."],
  ["Hub", "Sends every frame to all ports: the traffic of neighbours shows in a capture tool (needs the “Extended” capability set)."],
  ["Cable", "Two interfaces joined directly are a network of their own too."],
])}
<p>Inside one network this is plain layer 2: devices see each other’s broadcasts. The ports of a switch or hub are GigabitEthernet0/1 – 0/48.</p>
<p><strong>A VPN gateway has one port.</strong> Two devices of the perimeter are joined through a switch: <code>vpn-1 ── sw1 ── web, jump</code>; a file example is on the “<a href="/guide/infrastruktura/">Infrastructure</a>” page.</p>
<h2 id="routes">Routes and routers</h2>
${ul([
  `The laboratory adds the route back to the participant to every static interface on the network of a VPN gateway. You write nothing by hand.`,
  `Give a default gateway (${c("gateway_ref")} to a gateway, host number 1) to one interface of a device only, when it needs the Internet.`,
  `Routes (${c("routes")}) lead to other networks: where to and through whom. A route is needed on both sides.`,
])}
<p>A router is a device with interfaces in two or more networks that forwards packets between them.</p>
${pre(`on 10.10.0.10:  routes: [{dst: 10.20.0.0/24, via: 10.10.0.1}]
on 10.20.0.10:  routes: [{dst: 10.10.0.0/24, via: 10.20.0.1}]     router: 10.10.0.1 and 10.20.0.1`)}
<h3>Several routers</h3>
${pre(`vpn-1 ── sw1 ──┬── desk .10          perimeter
               └── router1 .20 ── 10.10.0.0/24 ── router2 ── 10.20.0.0/24 ── server`)}
${ul([
  "Every device on the way needs a route in both directions: there and back.",
  `<code>via</code> is the literal address of the next hop, on inner networks; <code>via_ref</code> is a next hop in a gateway network by host number, because the full address is not known beforehand; <code>dst_ref</code> is the whole gateway subnet as a destination.`,
  "Far routers and servers need a route back to the perimeter. They need no route to the participant: the participant never reaches deeper directly, the perimeter device takes the answer.",
])}
${note("warn", `<strong>Reachability by routes is judged by nothing.</strong> Not by the import, not by the publication, not by the document check: a wrong via or a forgotten return route passes and shows up only in a test laboratory. A complete example: <a href="/guide/pryklady/#three-networks">three networks</a>.`)}
${note("note", `<strong>A container as a router.</strong> In the standard laboratory a container device forwards packets between its networks; it cannot switch that on or off itself. With a microVM and other setups check in a test laboratory. NAT and filtering rules need the “Extended” capability set.`)}
<h2 id="names">How devices find each other</h2>
<p>There are no device names on the network and no substitution that writes an address into the settings of a device. The gateway subnet is different every time.</p>
${terms([
  ["A service must know its neighbour", "Join both with an inner network without a gateway with your own addresses (a second interface if the first is in the perimeter) and write the address into an environment variable or a file."],
  ["You need names", "Put your own DNS server into the laboratory as part of the scenario and set the devices to ask it. Keep it in an inner network: queries that go through the Internet gateway are answered by the gateway itself. <a href=\"/guide/pryklady/#own-dns\">Example</a>."],
])}
<p>A complete example: the web server in the perimeter, the database in an inner network. The web server knows the database by the address 10.10.10.20, the same at every start.</p>
${pre(`topology:
  devices:
    - {name: vpn-1, type: vpn_gateway}
    - name: web
      type: node
      image: nginx:1.27
      access: [{kind: http, port: 80, protocol: http}]
      interfaces:
        - {name: eth0, ip: {type: static, address_ref: {gateway: vpn-1, host: 10}}}
        - {name: eth1, ip: {type: static, addresses: [10.10.10.10/24]}}
      bootstrap:
        env: [{name: DB_HOST, value: 10.10.10.20}]
    - name: db
      type: node
      image: postgres:17
      interfaces:
        - {name: eth0, ip: {type: static, addresses: [10.10.10.20/24]}}
      bootstrap:
        env: [{name: POSTGRES_PASSWORD, value: "{{task.db_flag}}"}]
  connections:
    - endpoints: [{kind: device, device: vpn-1, interface: eth0}, {kind: device, device: web, interface: eth0}]
    - endpoints: [{kind: device, device: web, interface: eth1}, {kind: device, device: db, interface: eth0}]`)}
<p>The participant opens the web server by its link or by the perimeter address with host number 10. The database is not seen directly: it is not in the perimeter and has no access entry. The flag of the database differs for every team and appears in it at the start.</p>
<h2 id="reach">Who reaches whom</h2>
${table(["From → to", "Possible", "On what condition"], [
  ["Participant → perimeter", "Yes: any port, TCP, UDP, ping.", "VPN. The server lets a participant only into the gateway networks of their own labs."],
  ["Participant → deeper network", "Not directly.", "Only through a perimeter device: the participant gets control of it by solving its task, or it has a proxy or a tunnel that is part of the module."],
  ["Device → device on one network", "Yes.", "A cable or a switch."],
  ["Device → another network", "Only through a go-between.", "A router and routes on both sides."],
  ["Device → participant", "By default no: replies only.", "“Allow reverse connections” on the VPN gateway. Only a perimeter device reaches the participant; it sees the participant’s VPN address."],
  ["Device → Internet", "In part (see below).", "An Internet gateway on the device’s network and a default gateway or DHCP."],
  ["Browser → web page of a device", "Yes, without VPN.", "“Web” access on the device."],
  ["Browser → console or screen", "Yes, without the laboratory network.", "The matching access on the device."],
  ["Internet or another team → laboratory", "No.", "Never."],
])}
<h2 id="web">Web access and console</h2>
<p>A device with “Web” access gets one more network interface, ${c("eda")}: the platform brings browser requests and takes the replies through it.</p>
${ul([
  "It does not change the routes of the laboratory: the default gateway stays yours.",
  "The device cannot open a connection of its own through it.",
  `A participant with a console in the device sees this interface. The names ${c("eda")}, ${c("accessport")} and ${c("lo")} are not allowed for your interfaces.`,
  "The browser console and the screen of a virtual machine do not use the laboratory network.",
])}
<h2 id="internet">Internet gateway</h2>
${ul([
  "Only HTTP (80) and HTTPS (443) to public names pass: the gateway resolves the name itself. A request to a bare IP address is refused.",
  "Any DNS query (port 53) is answered by the gateway itself, with public IPv4 addresses only.",
  "Ping passes at a low rate. Every other protocol is dropped.",
  "Private and service addresses are unreachable. A connection lives up to 10 minutes; the speed is limited.",
  "The gateway accepts packets from the addresses of its own subnet only: a network behind a router reaches the Internet only with NAT on the router.",
])}
<h2 id="start">Order of a start</h2>
${stages([
  ["Networks", "Gateways get their subnets, references to them become addresses, cables are connected."],
  ["Addresses", "The device gets its static and dhcp-preset addresses and routes."],
  ["Initialization", "Files, then the script."],
  ["Service", "The command of the image or yours starts."],
  ["Readiness", "The web access port answers, the /run/ready file if you set it."],
])}
<p>By default the order in which different devices start is not guaranteed. If one device needs others, set “Start after” on it: it starts when the chosen ones are ready.</p>
${terms([
  ["What “ready” means", "A container and a microVM: their readiness conditions hold, and without conditions they are ready once started. A virtual machine: the machine itself runs; the guest and the service inside may still be booting: a container that needs its service waits for it itself."],
  ["When the order holds", "Only at the start of the whole laboratory. A restart, reset or crash of one device waits for nothing, so a service still has to retry."],
  ["Failure", "If a chosen device does not start, the dependent one is not started and says because of which; in a chain the first cause is named. If that one becomes ready after all, the dependent starts."],
  ["Switching off by hand", "A dependent that still waits says at once because of which device it did not start (the same if the laboratory was started with that device off). Once it is switched on and ready, the dependent starts. The ones already started are not touched."],
  ["Resources", "A waiting device is already placed and holds its processors and memory. Its start time counts from the moment it is let go."],
])}
<h2 id="restart">Restart, reset, saved state</h2>
${table(["What happened", "Files", "The rest"], [
  ["Restart of a device without saved state", "From the image again.", "Initialization runs once more."],
  ["Restart with “Save state”", "Changes of the file system are kept, except /tmp, /var/tmp, /run.", "Memory, processes, routes and rules changed by hand are not kept. Initialization does not repeat. The MAC is the same, so the DHCP address is too."],
  ["Reset of a device", "From the image again.", "Initialization runs once more."],
])}
<p>A device gets its environment variables every time. Whether saved state is available depends on the platform.</p>
`
export const lead = "The perimeter and inner networks, addresses, routes and who reaches whom."
