// The drawn cover of a module nobody uploaded a picture for. The backend chooses what is on it (part ids and a seed),
// the site only draws. The catalog and the event sites must draw the same picture for the same answer, so this file,
// moduleCoverParts.ts, module-cover.css, their test and tests/module-cover-vectors.json are identical copies in both
// repositories.
import { PARTS } from "./moduleCoverParts"

/** As the API sends it: 1–3 part ids, the main one first (none: the name itself is drawn), and the seed of the module. */
export type ModuleCoverData = { Objects?: readonly string[] | null; Seed?: string | null }

/** The three pictures of one cover, chosen by its width: under 120px, under 200px, and the whole scene with the name. */
export type CoverSize = "small" | "medium" | "large"
export const VIEW_BOXES: Readonly<Record<CoverSize, string>> = { small: "-4 -3 32 30", medium: "0 0 240 136", large: "0 0 480 272" }
const LETTERS_VIEW_BOX = "44 6 392 164"

/** What stands where there is no answer (a task before its time, a hidden name): one constant drawing. */
const NEUTRAL: ModuleCoverData = { Objects: ["flag"], Seed: "" }

type Random = () => number
type Spot = { x: number; y: number }
type Spot2 = [number, number]

// FNV-1a, 32 bit.
function hash(text: string): number {
  let value = 2166136261
  for (let i = 0; i < text.length; i++) {
    value ^= text.charCodeAt(i)
    value = Math.imul(value, 16777619)
  }
  return value >>> 0
}

// mulberry32: the same sequence in every engine.
function random(seed: string): Random {
  let a = hash(seed)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const coverName = (name: string): string => name.normalize("NFC").replace(/\s+/g, " ").trim()

// One decimal: the server and the browser then write the same markup.
const f = (n: number) => Math.round(n * 10) / 10
const line = (x1: number, y1: number, x2: number, y2: number, c: string) => '<path class="' + c + '" d="M' + f(x1) + " " + f(y1) + "L" + f(x2) + " " + f(y2) + '"/>'
const circ = (x: number, y: number, r: number, c: string) => '<circle class="' + c + '" cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(r) + '"/>'
const rect = (x: number, y: number, w: number, h: number, c: string, rx = 0) => '<rect class="' + c + '" x="' + f(x) + '" y="' + f(y) + '" width="' + f(w) + '" height="' + f(h) + '" rx="' + rx + '"/>'
const part = (id: string, x: number, y: number, size: number, c = "") => '<g class="obj ' + c + '" transform="translate(' + f(x - size / 2) + " " + f(y - size / 2) + ") scale(" + f(size / 24) + ')">' + PARTS[id] + "</g>"

/** The backgrounds of the large scene. */
const STRUCT: ReadonlyArray<(r: Random, c: Spot) => string> = [
  // network
  (r) => {const p: Spot2[] = [];for(let i=0;i<14;i++)p.push([20+(i%7)*70+r()*40,14+Math.floor(i/7)*96+r()*50]);let s='';p.forEach((a,i)=>{if(i%7<6)s+=line(...a,...p[i+1],'bk');if(i<7&&r()<.7)s+=line(...a,...p[i+7],'bk')});p.forEach(a=>s+=circ(...a,2.5,'bkd'));return s},
  // grid
  (r) => {let s='';const st=24+Math.floor(r()*3)*6;for(let x=st/2;x<480;x+=st)s+=line(x,0,x,176,'bk');for(let y=st/2;y<180;y+=st)s+=line(0,y,480,y,'bk');return s},
  // rings
  (r,c) => {let s='';for(let k=1;k<=6;k++)s+=circ(c.x,c.y,40+k*26,k%2?'bk':'bk dash');return s},
  // contour
  (r,c) => {let s='';const ph=r()*6;for(let k=1;k<7;k++){let d='';for(let q=0;q<=48;q++){const t=q/48*6.2832,R=30+k*24,w=1+.14*Math.sin(2*t+ph)+.09*Math.sin(3*t-ph);d+=(q?'L':'M')+f(c.x+Math.cos(t)*R*w*1.35)+' '+f(c.y+Math.sin(t)*R*w*.8)}s+='<path class="bk" d="'+d+'Z"/>'}return s},
  // rays
  (r,c) => {let s='';const n=20+Math.floor(r()*12),o=r();for(let i=0;i<n;i++){const t=(i+o)/n*6.2832;s+=line(c.x+Math.cos(t)*95,c.y+Math.sin(t)*95,c.x+Math.cos(t)*(130+(i%3)*45),c.y+Math.sin(t)*(130+(i%3)*45),'bk')}return s},
  // dots
  (r) => {let s='';const st=18+Math.floor(r()*3)*4;for(let x=st/2;x<480;x+=st)for(let y=st/2;y<170;y+=st)s+=circ(x,y,1.4,'bkd');return s}
]

// The name itself becomes the picture: every form reads the codes of its letters.
const codes = (t: string) => {
  const c = [...t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")].map((x) => x.codePointAt(0) as number)
  return c.length ? c : [7, 3, 11]
}

const LETTER_DRAW: ReadonlyArray<(c: number[]) => string> = [
 (c)=>{let s=rect(66,18,348,140,'o',8);for(let x=0;x<22;x++){const v=c[x%c.length]+x;for(let y=0;y<7;y++){const on=(v>>y)&1;s+=rect(78+x*15,28+y*18,7,11,on?(x===c[0]%22?'fa':'fi'):'bkd',2)}}return s},
 (c)=>{let s='';const hi=c.length%5;for(let y=0;y<5;y++)for(let x=0;x<11;x++){const v=c[(x+y*3)%c.length]*(y+1)+x;const X=80+x*30,Y=14+y*30,k=v%5;s+=rect(X,Y,24,24,y===hi&&v%3===0?'oa':'bk',3);s+=k===0?line(X+6,Y+12,X+18,Y+12,'s'):k===1?circ(X+12,Y+12,5,'s'):k===2?line(X+7,Y+17,X+17,Y+7,'s'):k===3?line(X+12,Y+6,X+12,Y+18,'s'):circ(X+12,Y+12,2,'fi')}return s},
 (c)=>{let s=line(20,88,460,88,'bk');let d='M20 88';const n=26;for(let i=0;i<n;i++){const v=c[i%c.length]+i*7,x=20+i*17,h=(v%9)*7*(v&1?1:-1);d+='H'+(x+4)+'V'+(88-h)+'H'+(x+13)+'V88'}s+='<path class="s" d="'+d+'H460"/>';const j=c[0]%20+3;s+=circ(20+j*17+8,88,26,'a');return s},
 (c)=>{let s='';let x=70;for(let i=0;x<400;i++){const v=c[i%c.length]+i*5,w=2+(v%4)*3;s+=rect(x,24,w,128,i===(c[0]%9)+4?'fa':'fi');x+=w+4+(v>>2)%3*2}return s},
 (c)=>{let s='';const n=Math.min(Math.max(c.length,8),16),st=20;const x0=240-n*st/2;for(let i=0;i<n;i++){const v=c[i%c.length]+(i>=c.length?i:0);for(let b=0;b<7;b++)s+=circ(x0+i*st+10,24+b*21,(v>>b)&1?7:2.2,(v>>b)&1?(i===c[0]%n?'fa':'fi'):'bkd')}return s},
 (c)=>{const n=Math.min(Math.max(c.length,6),11),p: Spot2[] = [];for(let i=0;i<n;i++){const v=c[i%c.length]+i*13;p.push([50+i*380/(n-1),22+(v*7)%132])}let s='<path class="s" d="M'+p.map(a=>f(a[0])+' '+f(a[1])).join('L')+'"/>';p.forEach((a,i)=>s+=circ(...a,4+c[i%c.length]%7,i===c[0]%n?'oa':'o'));return s},
 (c)=>{let s='';const cx=200+c[0]%90,cy=88;for(let k=0;k<5;k++){const R=18+k*19,v=c[k%c.length];s+=circ(cx,cy,R,'bk');const t=(v%36)/36*6.2832;s+=circ(cx+Math.cos(t)*R,cy+Math.sin(t)*R,3+v%5,k===c.length%5?'oa':'fi');const t2=t+2+(v%5)/3;s+='<path class="s" d="M'+f(cx+Math.cos(t)*R)+' '+f(cy+Math.sin(t)*R)+'A'+R+' '+R+' 0 0 1 '+f(cx+Math.cos(t2)*R)+' '+f(cy+Math.sin(t2)*R)+'"/>'}return s},
 (c)=>{let s='';let x=60,y=20,row=0;for(let i=0;row<3;i++){const v=c[i%c.length]+i*3;let w=28+(v%5)*18;if(x+w>420){w=420-x}s+=rect(x,y,w,42,v%7===0?'oa':'o',5);if(w>36)s+=line(x+10,y+16,x+w-12,y+16,v%7===0?'fbk':'s')+line(x+10,y+28,x+w*.6,y+28,v%7===0?'fbk':'bk');x+=w+8;if(x>=400){x=60+(c[row%c.length]%3)*14;y+=50;row++}}return s}
]

function largeScene(objects: readonly string[], seed: string): string {
  const r = random("scene:" + seed + "|" + objects.join())
  const structure = STRUCT[Math.floor(random("str:" + seed)() * STRUCT.length)]
  const left = r() < 0.5
  const c = { x: left ? 138 + r() * 36 : 306 + r() * 36, y: 76 + r() * 6 }
  let s = '<g class="bg">' + structure(r, c) + "</g>"
  const main = objects.length > 1 ? 118 + r() * 14 : 128 + r() * 10
  if (objects.length === 1) c.x = 240
  const dir = left ? 1 : -1
  const slots: [number, number, number][] = r() < 0.5
    ? [[c.x + dir * 140, c.y - 28, 82], [c.x + dir * 224, c.y + 34, 64]]
    : [[c.x + dir * 142, c.y + 30, 86], [c.x + dir * 222, c.y - 36, 60]]
  const others = objects.slice(1, 3)
  others.forEach((_, i) => {
    const [x, y, size] = slots[i]
    const from = i === 0 ? [c.x + dir * main * 0.46, c.y] : [slots[0][0] + dir * slots[0][2] * 0.46, slots[0][1]]
    const to = x - dir * size * 0.46
    const mid = (from[0] + to) / 2
    s += '<path class="' + (i === 0 ? "a" : "s") + ' link" d="M' + f(from[0]) + " " + f(from[1]) + "H" + f(mid) + "V" + f(y) + "H" + f(to) + '"/>'
  })
  s += part(objects[0], c.x, c.y, main, "main")
  others.forEach((id, i) => { s += part(id, ...slots[i]) })
  return s
}

function mediumScene(objects: readonly string[], seed: string): string {
  if (objects.length === 1) return part(objects[0], 120, 68, 100, "main")
  const dir = random("scene:" + seed)() < 0.5 ? 1 : -1
  const at = (x: number) => 120 + dir * (x - 120)
  return '<path class="a link" d="M' + f(at(122)) + " 68H" + f(at(148)) + '"/>' + part(objects[0], at(74), 68, 100, "main") + part(objects[1], at(182), 68, 70)
}

export type DrawnModuleCover = {
  /** The tone of the ground and of the accent (module-cover.css). */
  ground: number
  accent: number
  views: Record<CoverSize, { viewBox: string; markup: string }>
}

export function drawModuleCover(cover: ModuleCoverData | null | undefined, title: string): DrawnModuleCover {
  const { Objects, Seed } = cover ?? NEUTRAL
  const seed = Seed ?? ""
  // an id this build does not know is left out
  const objects = (Objects ?? []).filter((id) => Object.hasOwn(PARTS, id)).slice(0, 3)
  const look = hash("look:" + seed)
  const tone = { ground: look % 3, accent: (look >>> 3) % 4 }
  const view = (size: CoverSize, markup: string, viewBox: string = VIEW_BOXES[size]) => ({ viewBox, markup })
  if (!objects.length) {
    const letters = LETTER_DRAW[hash("form:" + seed) % LETTER_DRAW.length](codes(coverName(title) || seed))
    return { ...tone, views: { small: view("small", letters, LETTERS_VIEW_BOX), medium: view("medium", letters, LETTERS_VIEW_BOX), large: view("large", letters) } }
  }
  return { ...tone, views: { small: view("small", part(objects[0], 12, 12, 24, "main")), medium: view("medium", mediumScene(objects, seed)), large: view("large", largeScene(objects, seed)) } }
}
