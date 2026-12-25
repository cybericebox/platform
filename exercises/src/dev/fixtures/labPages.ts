/** Canned pages of a lab for the fixture mode: a terminal that answers a few commands, the screen of a machine, a small web site. */
export type LabPageKind = "term" | "screen" | "web"

const escape = (text: string) => text.replace(/[^a-z0-9-]/gi, "")

function terminal(device: string): string {
  return `<!doctype html><meta charset="utf-8"><style>html,body{height:100%;margin:0}body{background:#101418;color:#d7e0e7;font:13px/1.5 ui-monospace,Menlo,monospace;padding:10px 12px;box-sizing:border-box;overflow:auto}b{color:#7fd49a;font-weight:600}input{all:unset;width:70%;color:#fff}pre{margin:0;white-space:pre-wrap}</style>
<pre id="out">Last login: Thu Dec 24 21:40:11 from 10.200.0.2
</pre><div><b>root@${device}</b>:~# <input id="in" autofocus autocomplete="off" spellcheck="false" aria-label="command"></div>
<script>
const out=document.getElementById("out"),input=document.getElementById("in")
const answers={help:"id  hostname  ip a  ls  uptime  clear",id:"uid=0(root) gid=0(root) groups=0(root)",hostname:"${device}",ls:"config  logs  notes.txt",uptime:" 21:42:07 up 3 min,  1 user,  load average: 0.08, 0.05, 0.01","ip a":"1: lo: <LOOPBACK,UP>\\n    inet 127.0.0.1/8\\n2: eth0: <BROADCAST,UP>\\n    inet 10.0.1.10/24"}
document.body.onclick=()=>input.focus()
input.onkeydown=(event)=>{if(event.key!=="Enter")return;const line=input.value.trim();input.value="";if(line==="clear"){out.textContent="";return}
out.textContent+="root@${device}:~# "+line+"\\n"+(line?(answers[line]??"sh: "+line+": not found")+"\\n":"");document.body.scrollTop=document.body.scrollHeight}
</script>`
}

function screen(device: string): string {
  return `<!doctype html><meta charset="utf-8"><style>html,body{height:100%;margin:0}body{background:linear-gradient(160deg,#12456f,#2a7ca8);font:13px system-ui,sans-serif;color:#fff;display:flex;flex-direction:column;overflow:hidden}main{flex:1;padding:16px;display:flex;flex-direction:column;gap:16px;align-content:flex-start;flex-wrap:wrap}i{display:block;width:44px;height:36px;margin:0 auto 4px;border:2px solid #fff;border-radius:4px}figure{margin:0;width:76px;text-align:center}footer{height:36px;background:#0b2436;display:flex;align-items:center;gap:12px;padding:0 12px}footer b{margin-left:auto;font-weight:400}</style>
<main><figure><i></i>This PC</figure><figure><i></i>Network</figure><figure><i></i>Tools</figure></main><footer><span>&#9638; ${device}</span><b>21:42</b></footer>`
}

function web(device: string): string {
  return `<!doctype html><meta charset="utf-8"><title>${device}</title><style>body{margin:0;font:15px/1.6 system-ui,sans-serif;color:#222;background:#fff}header{background:#22402f;color:#fff;padding:14px 20px;display:flex;gap:20px}main{padding:24px 20px;max-width:640px}input,button{font:inherit;padding:6px 10px}</style>
<header><b>Branch portal</b><span>News</span><span>Files</span></header><main><h1>Sign in</h1><p>The service of the branch office on ${device}.</p><form onsubmit="event.preventDefault();this.nextElementSibling.textContent='Wrong name or password'"><input placeholder="User" aria-label="User"> <input type="password" placeholder="Password" aria-label="Password"> <button>Enter</button></form><p></p></main>`
}

export function labPage(kind: LabPageKind, device: string): string {
  const name = escape(device)
  return kind === "term" ? terminal(name) : kind === "screen" ? screen(name) : web(name)
}
