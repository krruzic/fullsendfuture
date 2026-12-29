// Agent watch: a small page that shows the screenshots the agents are taking, newest first, as they appear.
//   node tools/agentwatch.mjs [--port=5295] [--host=127.0.0.1]      then open http://localhost:5295
// It scans each agent worktree (~/Projects/rushbattle-wt/<name>/runs, /assets and /.agent), the main tree's runs/ and
// /tmp/opencode for image files changed in the chosen time window. Read-only; no dependencies.
import { createServer } from "node:http";
import { createReadStream, promises as fs } from "node:fs";
import { homedir } from "node:os";
import { extname, join, resolve, sep } from "node:path";

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const PORT = Number(arg("port", 5295));
const HOST = arg("host", "127.0.0.1");
const HOME = homedir();
const WT = join(HOME, "Projects/rushbattle-wt");
const MAIN = join(HOME, "Projects/rushbattle");
const TMP = "/tmp/opencode";
const IMG = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const SKIP = new Set(["node_modules", ".git", "dist", "public", "ref", "bake"]);
const TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

async function walk(dir, since, depth, out, group) {
  let ents;
  try {
    ents = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  await Promise.all(
    ents.map(async (e) => {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (depth > 0 && !SKIP.has(e.name) && !e.name.startsWith(".")) await walk(p, since, depth - 1, out, group);
      } else if (IMG.has(extname(e.name).toLowerCase())) {
        try {
          const st = await fs.stat(p);
          if (st.mtimeMs >= since && st.size > 2000) out.push({ p, t: Math.round(st.mtimeMs), s: st.size, g: group });
        } catch {}
      }
    }),
  );
}

async function roots() {
  const r = [];
  try {
    for (const e of await fs.readdir(WT, { withFileTypes: true }))
      if (e.isDirectory() && e.name !== "kindling") {
        r.push({ dir: join(WT, e.name, "runs"), group: e.name, depth: 6 });
        r.push({ dir: join(WT, e.name, "assets"), group: e.name, depth: 6 });
        // (agents keep their working shots in <worktree>/.agent/<job>/…)
        r.push({ dir: join(WT, e.name, ".agent"), group: e.name, depth: 6 });
      }
  } catch {}
  r.push({ dir: join(MAIN, "runs"), group: "main tree (merged work)", depth: 5 });
  r.push({ dir: join(MAIN, ".agent"), group: "main tree (merged work)", depth: 6 });
  r.push({ dir: TMP, group: "tmp (scratch)", depth: 3 });
  return r;
}

let cache = { at: 0, hours: 0, list: [] };
async function list(hours) {
  if (Date.now() - cache.at < 4000 && cache.hours === hours) return cache.list;
  const since = Date.now() - hours * 3600e3;
  const out = [];
  await Promise.all((await roots()).map((r) => walk(r.dir, since, r.depth, out, r.group)));
  // scratch files often carry the arena or agent name: file them under the matching agent when they do
  const groups = [...new Set(out.map((o) => o.g))].filter((g) => g.startsWith("polish-"));
  for (const o of out)
    if (o.g.startsWith("tmp")) {
      const hit = groups.find((g) => o.p.toLowerCase().includes(g.replace("polish-", "")));
      if (hit) o.g = hit;
    }
  out.sort((a, b) => b.t - a.t);
  cache = { at: Date.now(), hours, list: out.slice(0, 1500) };
  return cache.list;
}

const allowed = (p) => [WT, MAIN, TMP].some((r) => p === r || p.startsWith(r + sep));

const PAGE = `<!doctype html><meta charset=utf8><title>agent watch</title><meta name=viewport content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:dark}*{box-sizing:border-box}
body{margin:0;background:#0a0b0f;color:#f2efe8;font:14px/1.4 system-ui,sans-serif}
header{position:sticky;top:0;z-index:5;background:#0a0b0fee;border-bottom:1px solid #2a2f3a;padding:10px 14px;display:flex;gap:10px;flex-wrap:wrap;align-items:center}
h1{font-size:15px;margin:0 8px 0 0;letter-spacing:.08em;text-transform:uppercase;color:#ff5b14}
button,select{background:#161b27;color:inherit;border:1px solid #2a2f3a;padding:5px 10px;font:inherit;cursor:pointer}
button.on{background:#f2efe8;color:#0a0b0f;border-color:#f2efe8}
button small{opacity:.6;margin-left:4px}
#st{margin-left:auto;opacity:.6;font-size:12px}
main{padding:12px 14px}
h2{font-size:13px;letter-spacing:.1em;text-transform:uppercase;margin:18px 0 8px;display:flex;gap:10px;align-items:baseline}
h2 span{opacity:.55;font-weight:400;letter-spacing:0;text-transform:none}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--w,300px),1fr));gap:8px}
figure{margin:0;background:#161b27;border:1px solid #2a2f3a;cursor:zoom-in;overflow:hidden}
figure.new{border-color:#ff5b14}
figure img{display:block;width:100%;aspect-ratio:16/9;object-fit:contain;background:#000}
figcaption{padding:4px 7px;font-size:11px;display:flex;justify-content:space-between;gap:8px;white-space:nowrap}
figcaption b{font-weight:400;overflow:hidden;text-overflow:ellipsis;direction:rtl;opacity:.75}
figcaption i{font-style:normal;color:#ff9a66}
#lb{position:fixed;inset:0;background:#000e;z-index:9;display:none;flex-direction:column}
#lb.on{display:flex}#lb img{flex:1;min-height:0;object-fit:contain;cursor:zoom-out}
#lb p{margin:0;padding:8px 14px;font-size:12px;display:flex;gap:14px}#lb p span{opacity:.6}
</style>
<header><h1>Agent watch</h1><div id=tabs></div>
<select id=hrs><option value=1>last hour<option value=3 selected>last 3 hours<option value=12>last 12 hours<option value=48>last 2 days</select>
<select id=size><option value=220>small<option value=300 selected>medium<option value=460>large<option value=900>huge</select>
<label><input type=checkbox id=bygroup checked> group by agent</label><span id=st></span></header>
<main id=m></main><div id=lb><img><p><b></b><span></span><span>← → to step, Esc to close</span></p></div>
<script>
let data=[],sel='all',seen=new Set(),first=true,cur=-1,shown=[];
const $=s=>document.querySelector(s),ago=t=>{const s=(Date.now()-t)/1e3;return s<90?Math.round(s)+'s ago':s<5400?Math.round(s/60)+'m ago':(s/3600).toFixed(1)+'h ago'};
const short=p=>p.replace(/^.*rushbattle-wt\\/[^/]+\\//,'').replace(/^.*Projects\\/rushbattle\\//,'').replace('/tmp/opencode/','tmp/');
const url=o=>'/img?p='+encodeURIComponent(o.p)+'&t='+o.t;
async function load(){
  try{const r=await fetch('/api/list?hours='+$('#hrs').value);data=await r.json();$('#st').textContent=data.length+' images · updated '+new Date().toLocaleTimeString()}catch{$('#st').textContent='server not answering';return}
  render();first=false}
function render(){
  const groups={};for(const o of data)(groups[o.g]??=[]).push(o);
  const names=Object.keys(groups).sort((a,b)=>groups[b][0].t-groups[a][0].t);
  $('#tabs').innerHTML=['all',...names].map(n=>'<button class="'+(n===sel?'on':'')+'" data-n="'+n+'">'+n.replace('polish-','')+(n==='all'?'':'<small>'+groups[n].length+'</small>')+'</button>').join(' ');
  const fig=o=>{const k=o.p+o.t,nw=!first&&!seen.has(k);seen.add(k);const i=shown.push(o)-1;return '<figure class="'+(nw?'new':'')+'" data-i="'+i+'"><img loading=lazy src="'+url(o)+'"><figcaption><b>'+short(o.p)+'</b><i>'+ago(o.t)+'</i></figcaption></figure>'};
  shown=[];let h='';
  if(sel==='all'&&$('#bygroup').checked)for(const n of names){const g=groups[n];h+='<h2>'+n+'<span>'+g.length+' images · latest '+ago(g[0].t)+'</span></h2><div class=g>'+g.slice(0,12).map(fig).join('')+'</div>'}
  else{const g=sel==='all'?data:(groups[sel]||[]);h='<div class=g>'+g.slice(0,400).map(fig).join('')+'</div>'}
  $('#m').innerHTML=h||'<p>No images in this window yet.</p>';document.documentElement.style.setProperty('--w',$('#size').value+'px')}
function open(i){if(i<0||i>=shown.length)return;cur=i;const o=shown[i];$('#lb img').src=url(o);$('#lb b').textContent=o.g+' · '+short(o.p);$('#lb span').textContent=ago(o.t)+' · '+Math.round(o.s/1024)+' KB';$('#lb').classList.add('on')}
$('#tabs').onclick=e=>{const b=e.target.closest('button');if(b){sel=b.dataset.n;render()}};
$('#m').onclick=e=>{const f=e.target.closest('figure');if(f)open(+f.dataset.i)};
$('#lb').onclick=()=>$('#lb').classList.remove('on');
onkeydown=e=>{if(!$('#lb').classList.contains('on'))return;if(e.key==='Escape')$('#lb').classList.remove('on');if(e.key==='ArrowRight')open(cur+1);if(e.key==='ArrowLeft')open(cur-1)};
$('#hrs').onchange=load;$('#size').onchange=render;$('#bygroup').onchange=render;
load();setInterval(()=>{if(!$('#lb').classList.contains('on'))load()},8000);
</script>`;

createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PAGE);
  if (u.pathname === "/api/list") {
    const hours = Math.min(96, Math.max(0.25, Number(u.searchParams.get("hours")) || 3));
    return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(await list(hours)));
  }
  if (u.pathname === "/img") {
    const p = resolve(u.searchParams.get("p") || "");
    const type = TYPES[extname(p).toLowerCase()];
    if (!type || !allowed(p)) return res.writeHead(403).end();
    res.writeHead(200, { "content-type": type, "cache-control": "max-age=3600" });
    return createReadStream(p)
      .on("error", () => res.end())
      .pipe(res);
  }
  res.writeHead(404).end();
}).listen(PORT, HOST, () => console.log(`agent watch: http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`));
