import {R09_FEATURE_REGISTRY} from '../../platform/feature_registry';
import {domainPanel} from './domain-panel';

const R09_FEATURE_CATALOG = R09_FEATURE_REGISTRY.map((f) => ({
	id: f.featureId,
	batch: f.batch,
	name: f.name,
	endpoint: f.primaryRoute + '/drafts',
	alias: f.aliasRoute,
}));

export function renderUnifiedStudioHtml(nonce = ''): string {
	if (!/^[a-z0-9-]*$/i.test(nonce)) throw new Error('Invalid script nonce');
	const catalogJson = JSON.stringify(R09_FEATURE_CATALOG).replaceAll(
		'<',
		'\\u003c',
	);

	return [
		'<!DOCTYPE html>',
		'<html lang="en">',
		'<head>',
		'\t<meta charset="UTF-8" />',
		'\t<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
		'\t<title>Remotion Studio · Drafts</title>',
		'\t<style>',
		'\t\t:root {',
		'\t\t\tcolor-scheme: dark;',
		'\t\t\t--bg: #070b14;',
		'\t\t\t--panel: #0f1629;',
		'\t\t\t--panel-alt: #131c33;',
		'\t\t\t--border: #24304f;',
		'\t\t\t--text: #e2e8f0;',
		'\t\t\t--muted: #94a3b8;',
		'\t\t\t--accent: #38bdf8;',
		'\t\t\t--accent-strong: #0284c7;',
		'\t\t\t--ok: #22c55e;',
		'\t\t\t--danger: #ef4444;',
		'\t\t}',
		'\t\t* { box-sizing: border-box; }',
		'\t\tbody {',
		'\t\t\tmargin: 0;',
		'\t\t\tfont-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;',
		'\t\t\tbackground: var(--bg);',
		'\t\t\tcolor: var(--text);',
		'\t\t\tline-height: 1.45;',
		'\t\t}',
		'\t\theader {',
		'\t\t\tpadding: 16px 24px;',
		'\t\t\tborder-bottom: 1px solid var(--border);',
		'\t\t\tbackground: #0a1020;',
		'\t\t\tdisplay: flex;',
		'\t\t\tflex-wrap: wrap;',
		'\t\t\tgap: 12px;',
		'\t\t\talign-items: center;',
		'\t\t\tjustify-content: space-between;',
		'\t\t}',
		'\t\theader h1 { margin: 0; font-size: 18px; letter-spacing: 0.01em; }',
		'\t\t.badge { font-size: 12px; color: var(--accent); border: 1px solid var(--border); padding: 4px 10px; border-radius: 999px; }',
		'\t\t.container { max-width: 1400px; margin: 0 auto; padding: 20px; display: grid; gap: 16px; }',
		'\t\t.card { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 16px; }',
		'\t\t.card h2 { margin: 0 0 12px 0; font-size: 15px; color: #f8fafc; }',
		'\t\t.row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }',
		'\t\t.grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(380px, 1fr)); gap: 16px; }',
		'\t\tlabel { font-size: 12px; color: var(--muted); display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 160px; }',
		'\t\tinput, select, textarea {',
		'\t\t\tbackground: var(--panel-alt);',
		'\t\t\tcolor: var(--text);',
		'\t\t\tborder: 1px solid var(--border);',
		'\t\t\tborder-radius: 6px;',
		'\t\t\tpadding: 8px 10px;',
		'\t\t\tfont-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;',
		'\t\t\tfont-size: 12px;',
		'\t\t}',
		'\t\ttextarea { width: 100%; min-height: 110px; resize: vertical; }',
		'\t\tbutton {',
		'\t\t\tbackground: var(--accent-strong);',
		'\t\t\tcolor: #fff;',
		'\t\t\tborder: 1px solid transparent;',
		'\t\t\tborder-radius: 6px;',
		'\t\t\tpadding: 8px 12px;',
		'\t\t\tfont-size: 12px;',
		'\t\t\tfont-weight: 600;',
		'\t\t\tcursor: pointer;',
		'\t\t}',
		'\t\tbutton.secondary { background: var(--panel-alt); border-color: var(--border); color: var(--text); }',
		'\t\tbutton.danger { background: #7f1d1d; border-color: #991b1b; }',
		'\t\tpre {',
		'\t\t\tbackground: #060911;',
		'\t\t\tborder: 1px solid var(--border);',
		'\t\t\tborder-radius: 6px;',
		'\t\t\tpadding: 12px;',
		'\t\t\toverflow: auto;',
		'\t\t\tmax-height: 260px;',
		'\t\t\tfont-size: 12px;',
		'\t\t\tmargin: 10px 0 0 0;',
		'\t\t}',
		'\t\t.status-ok { color: var(--ok); font-size: 12px; }',
		'\t\t.status-err { color: var(--danger); font-size: 12px; }',
		'\t\t.muted { color: var(--muted); font-size: 12px; }',
		'\t</style>',
		'</head>',
		'<body>',
		'\t<header>',
		'\t\t<h1>Remotion Studio · Drafts</h1>',
		'\t\t<span class="badge">16 batches · 80 features · Draft compilation only</span>',
		'\t</header>',
		'\t<main class="container">',
		'\t\t<section class="card">',
		'\t\t\t<h2>Authentication & Feature Selection</h2>',
		'\t\t\t<div class="row">',
		'\t\t\t\t<label>API Key (x-api-key)',
		'\t\t\t\t\t<input id="apiKeyInput" type="password" placeholder="Optional x-api-key" autocomplete="off" />',
		'\t\t\t\t</label>',
		'\t\t\t\t<label>Bearer Token (Authorization: Bearer)',
		'\t\t\t\t\t<input id="bearerInput" type="password" placeholder="Optional session token" autocomplete="off" />',
		'\t\t\t\t</label>',
		'\t\t\t\t<label>Batch Filter',
		'\t\t\t\t\t<select id="batchSelect"></select>',
		'\t\t\t\t</label>',
		'\t\t\t\t<label>Feature (R09-F01..R09-F80)',
		'\t\t\t\t\t<select id="featureSelect"></select>',
		'\t\t\t\t</label>',
		'\t\t\t</div>',
		'\t\t\t<p class="muted" id="endpointHint"></p>',
		'\t\t</section>',
		domainPanel(nonce),
		'\t\t<div class="grid-2">',
		'\t\t\t<section class="card">',
		'\t\t\t\t<h2>1. Composition drafts</h2>',
		'\t\t\t\t<div class="row" style="margin-bottom:8px;">',
		'\t\t\t\t\t<label>Draft ID',
		'\t\t\t\t\t\t<input id="entityIdInput" type="text" placeholder="entity_id" />',
		'\t\t\t\t\t</label>',
		'\t\t\t\t</div>',
		'\t\t\t\t<label>JSON Payload',
		'\t\t\t\t\t<textarea id="payloadInput">{"title": "My composition", "width": 1920, "height": 1080, "fps": 30}</textarea>',
		'\t\t\t\t</label>',
		'\t\t\t\t<div class="row" style="margin-top:10px;">',
		'\t\t\t\t\t<button id="btnList">List drafts</button><button id="btnGet">Load by ID</button>',
		'\t\t\t\t\t<button id="btnCreate">Create (POST)</button>',
		'\t\t\t\t\t<button id="btnPatch" class="secondary">Patch (PATCH)</button>',
		'\t\t\t\t\t<button id="btnDelete" class="danger">Soft-Delete (DELETE)</button>',
		'\t\t\t\t</div>',
		'\t\t\t\t<pre id="entityOutput">Ready.</pre>',
		'\t\t\t</section>',
		'\t\t\t<section class="card">',
		'\t\t\t\t<h2>2. Compile source or a manifest</h2>',
		'\t\t\t\t<div class="row">',
		'\t\t\t\t\t<button id="btnExecute">Compile saved draft</button>',
		'\t\t\t\t\t<button id="btnArtifacts" class="secondary">Load Artifacts (GET /:id/artifacts)</button>',
		'\t\t\t\t</div>',
		'\t\t\t\t<pre id="artifactOutput">No artifact compiled yet.</pre>',
		'\t\t\t</section>',
		'\t\t\t<section class="card">',
		'\t\t\t\t<h2>3. Verify Cryptographic Signature</h2>',
		'\t\t\t\t<label>Version used for changes',
		'\t\t\t\t\t<input type="number" readonly id="versionInput" />',
		'\t\t\t\t</label>',
		'\t\t\t\t<div class="row" style="margin-top:10px;">',
		'\t\t\t\t\t<button id="btnVerify">Verify saved artifacts</button>',
		'\t\t\t\t</div>',
		'\t\t\t\t<pre id="verifyOutput">Ready to verify.</pre>',
		'\t\t\t</section>',
		'\t\t\t<section class="card">',
		'\t\t\t\t<h2>4. Child Execution Runs</h2>',
		'\t\t\t\t<div class="row">',
		'\t\t\t\t\t<button id="btnRuns">Load Runs (GET /:id/runs)</button>',
		'\t\t\t\t</div>',
		'\t\t\t\t<pre id="runsOutput">No runs loaded.</pre>',
		'\t\t\t</section>',
		'\t\t\t<section class="card">',
		'\t\t\t\t<h2>5. Live CloudEvents SSE Stream</h2>',
		'\t\t\t\t<div class="row">',
		'\t\t\t\t\t<button id="btnSseStart">Connect Stream</button>',
		'\t\t\t\t\t<button id="btnSseStop" class="secondary">Disconnect</button>',
		'\t\t\t\t\t<span id="sseStatus" class="muted">Disconnected</span>',
		'\t\t\t\t</div>',
		'\t\t\t\t<pre id="sseOutput">Awaiting events from /api/v2/remotion/events/stream...</pre>',
		'\t\t\t</section>',
		'\t\t\t<section class="card">',
		'\t\t\t\t<h2>6. Usage Ledger, Audit Chain & OpenAPI</h2>',
		'\t\t\t\t<div class="row">',
		'\t\t\t\t\t<button id="btnUsage">Usage (GET /usage)</button>',
		'\t\t\t\t\t<button id="btnAudit" class="secondary">Audit Verify (GET /audit/verify)</button>',
		'\t\t\t\t\t<button id="btnOpenApi" class="secondary">OpenAPI (GET /openapi.json)</button>',
		'\t\t\t\t</div>',
		'\t\t\t\t<pre id="opsOutput">Select an operation.</pre>',
		'\t\t\t</section>',
		'\t\t</div>',
		'\t</main>',
		`<script nonce="${nonce}">
(()=>{
 const features=${catalogJson};
 const el=id=>document.getElementById(id);
 const batch=el("batchSelect"), feature=el("featureSelect"), id=el("entityIdInput"), version=el("versionInput"), input=el("payloadInput");
 const active=()=>features.find(f=>f.id===feature.value);
 let retry=null,controller=null,generation=0,working=false;
 function reset(){
 generation++; retry=null; version.value=""; id.value=""; input.value=input.defaultValue;
 if(controller)controller.abort();
 for(const node of document.querySelectorAll("pre"))node.textContent="Ready.";
 el("endpointHint").textContent=active().endpoint+" · Compiles a draft. Does not submit a render job.";
 history.replaceState(null,"","#"+active().id);
 }
 function select(chosen){
 feature.replaceChildren();
 for(const f of features)if(!batch.value||String(f.batch)===batch.value)feature.add(new Option(f.id+" · "+f.name,f.id));
 if(features.some(f=>f.id===chosen))feature.value=chosen;
 reset();
 }
 batch.add(new Option("All "+features.length+" features",""));
 for(const n of new Set(features.map(f=>f.batch)))batch.add(new Option("Batch "+n,String(n)));
 batch.onchange=()=>select(null); feature.onchange=reset; id.oninput=()=>{version.value="";retry=null;};
 select(location.hash.slice(1));
 for(const key of ["apiKeyInput","bearerInput"])el(key).oninput=reset;
 function options(){
 const api=el("apiKeyInput").value.trim(), token=el("bearerInput").value.trim();
 if(api&&token)throw Error("Use only one credential.");
 const headers={};
 if(api)headers["x-api-key"]=api;
 if(token)headers.Authorization=token.startsWith("Bearer ")?token:"Bearer "+token;
 return {headers,credentials:token||api?"omit":"same-origin",redirect:"error"};
 }
 function bind(button,target,method,path,withBody=false){
 el(button).onclick=async()=>{
 const output=el(target), epoch=generation;
 if(working)return;
 working=true;
 output.setAttribute("aria-live","polite");
 output.textContent="Loading…";
 try{
 const init=options();
 init.method=method;
 if(path.includes(":id")&&!/^[0-9a-f-]{36}$/i.test(id.value.trim()))throw Error("Enter a valid draft ID.");
 const url=path.startsWith("/")?path:active().endpoint+path.replace(":id","/"+id.value.trim());
 if(withBody){init.headers["Content-Type"]="application/json";init.body=JSON.stringify(JSON.parse(input.value));}
 if(method!=="GET" && button!=="btnVerify"){
 if(path.includes(":id")){
 if(!version.value)throw Error("Load the current draft before changing it.");
 init.headers["If-Match"]=JSON.stringify(version.value);
 }
 const fingerprint=JSON.stringify([url,method,init.body,version.value]);
 if(!retry||retry.fingerprint!==fingerprint)retry={fingerprint,key:crypto.randomUUID()};
 init.headers["Idempotency-Key"]=retry.key;
 }
 const res=await fetch(url,init);
 const data=await res.json();
 if(epoch!==generation)return;
 if(res.ok){
 if(method!=="GET")retry=null;
 if(data.id){id.value=data.id;version.value=data.version;if(data.payload)input.value=JSON.stringify(data.payload,null,2);}
 if(data.action==="deleted"){id.value="";version.value="";}
 output.textContent=data.items?.length===0?"No drafts yet. Create one to begin.":JSON.stringify(data,null,2);
 }else{output.textContent=res.status+" · "+data.code+(res.status===409?" · Load the latest version before retrying.":"");}
 }catch(error){if(epoch===generation)output.textContent=error.message;}
 finally{working=false;}
 };
 }
 bind("btnList","entityOutput","GET","");
 bind("btnGet","entityOutput","GET",":id");
 bind("btnCreate","entityOutput","POST","",true);
 bind("btnPatch","entityOutput","PATCH",":id",true);
 bind("btnDelete","entityOutput","DELETE",":id");
 bind("btnExecute","artifactOutput","POST",":id/execute");
 bind("btnArtifacts","artifactOutput","GET",":id/artifacts");
 bind("btnVerify","verifyOutput","POST",":id/verify");
 bind("btnRuns","runsOutput","GET",":id/runs");
 bind("btnUsage","opsOutput","GET","/api/v2/remotion/usage");
 bind("btnAudit","opsOutput","GET","/api/v2/remotion/audit/verify");
 bind("btnOpenApi","opsOutput","GET","/api/v2/remotion/openapi.json");
 el("btnSseStop").onclick=()=>controller?.abort();
 el("btnSseStart").onclick=async()=>{
 if(controller)controller.abort();
 const current=controller=new AbortController();
 const status=el("sseStatus"),out=el("sseOutput");
 status.textContent="Connecting…";out.textContent="";
 try{
 const res=await fetch("/api/v2/remotion/events/stream",{...options(),signal:current.signal});
 if(!res.ok)throw Error("HTTP "+res.status);
 if(current.signal.aborted)return;
 status.textContent="Connected";
 for await(const block of res.body.pipeThrough(new TextDecoderStream())){
 if(current.signal.aborted)return;
 out.textContent=(out.textContent+block).slice(-16000);
 }
 status.textContent="Disconnected";
 }catch(error){if(current===controller)status.textContent=current.signal.aborted?"Disconnected":error.message;}
 };
})();
</script>`,
		'</body></html>',
	].join('\n');
}
