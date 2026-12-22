import {R09_FEATURE_REGISTRY} from '../../platform/feature_registry';
export function domainPanel(nonce: string) {
	const definitions = R09_FEATURE_REGISTRY.filter((f) => f.domain).map((f) => ({
		id: f.featureId,
		...f.domain!().ui,
	}));
	const config = Object.fromEntries(
		definitions.map(({id, description, actions, sample, credential}) => [
			id,
			{
				description,
				actions,
				sample,
				credential,
				route: R09_FEATURE_REGISTRY.find((f) => f.featureId === id)!.aliasRoute,
			},
		]),
	);
	return `<section class="card" id="domainPanel" hidden>
 <h2 id="domainName"></h2><p id="domainHelp"></p>
 <label for="domainBody">Request parameters</label><textarea id="domainBody" rows="10" spellcheck="false"></textarea>
 <label id="capLabel" hidden>Signed capability <input type="password" autocomplete="off" id="domainCap"/></label>
 <div><button id="domainCreate">Create</button> <button id="domainList">List</button> <select aria-label="Recent records" id="domainRecords"></select></div>
 <label>Record ID <input id="domainId"/></label>
 <div><button id="domainGet">Refresh</button> <button id="domainDelete">Archive</button> <button id="domainRetry" disabled>Retry</button></div>
 <div id="domainActions"></div><div id="domainPreview"></div>
 <p role="status" id="domainStatus"></p><pre id="domainOutput"></pre></section>
 <script nonce="${nonce}">
 (()=>{
 const definitions=${JSON.stringify(config).replaceAll('<', '\\u003c')};
 const $=id=>document.getElementById(id), selected=$('featureSelect'),panel=$('domainPanel'),id=$('domainId'),body=$('domainBody'),status=$('domainStatus'),output=$('domainOutput'),records=$('domainRecords'),retry=$('domainRetry'),cap=$('domainCap');
 let revision=null,request=null,sequence=0,controller=null;
 const previews={};
 ${definitions.map((d) => d.script ?? '').join('\n')}
 function reset(){
 sequence++;controller?.abort();controller=null;revision=null;request=null;retry.disabled=true;
 id.value='';cap.value='';records.replaceChildren();output.textContent='';status.textContent='';
 $('domainPreview').replaceChildren();$('domainActions').replaceChildren();
 const cfg=definitions[selected.value];panel.hidden=!cfg;if(!cfg)return;
 $('domainName').textContent=selected.selectedOptions[0].text;
 $('domainHelp').textContent=cfg.description;
 body.value=JSON.stringify(cfg.sample,null,2);$('capLabel').hidden=!cfg.credential;
 for(const [name,data] of Object.entries(cfg.actions)){
 const b=document.createElement('button');b.textContent=name;b.onclick=()=>send('PATCH',data);$('domainActions').append(b);
 }
 }
 async function send(method,data,repeat=false){
 if(controller)return;
 const epoch=sequence;
 try{
 const info=definitions[selected.value],api=$('apiKeyInput').value.trim(),token=$('bearerInput').value.trim();
 if(api&&token)throw Error('Choose one credential.');
 const headers={}; if(api)headers['x-api-key']=api;if(token)headers.Authorization=token.startsWith('Bearer ')?token:'Bearer '+token;
 if(info.credential&&method==='POST')headers['x-r09-capability']=cap.value;
 const single=method==='PATCH'||method==='DELETE'||(method==='GET'&&data==='one');
 if(single&&!/^[0-9a-f-]{36}$/i.test(id.value))throw Error('Select a record or enter its ID.');
 if(single&&method!=='GET'&&!revision)throw Error('Refresh the record before changing it.');
 const url=info.route+(single?'/'+id.value:'');
 if(method!=='GET'){
 if(single)headers['If-Match']='"'+revision+'"';
 if(method!=='DELETE')headers['Content-Type']='application/json';
 headers['Idempotency-Key']=crypto.randomUUID();
 }
 if(!repeat)request={url,method,headers,body:method==='POST'?JSON.stringify(JSON.parse(body.value)):method==='PATCH'?JSON.stringify(data):undefined};
 const current=request;
 controller=new AbortController();retry.disabled=true;panel.setAttribute('aria-busy','true');status.textContent='Loading…';
 const res=await fetch(current.url,{...current,redirect:'error',credentials:token||api?'omit':'same-origin',signal:controller.signal});
 const result=await res.json();if(epoch!==sequence)return;
 if(!res.ok){
 if(res.status===409){revision=null;request=null;throw Error(result.code+' · Refresh before retrying.')}
 if(res.status<500&&res.status!==429)request=null;
 throw Error(res.status+' · '+result.code);
 }
 request=null;
 output.textContent=JSON.stringify(result,null,2);
 if(result.items){
 records.replaceChildren(new Option('Select a record',''));
 for(const row of result.items)records.add(new Option(row.status+' · '+row.id,row.id));
 status.textContent=result.items.length?result.items.length+(result.items.length===1?' record':' records'):'No records yet.';
 }else{
 id.value=result.id;revision=result.version;
 status.textContent=result.status+' · v'+revision;
 if(result.status==='DELETED'){revision=null;id.value='';$('domainPreview').replaceChildren()}
 else if(previews[selected.value])await previews[selected.value](result,$('domainPreview'),controller.signal);
 }
 }catch(e){if(epoch===sequence){status.textContent=e.message;retry.disabled=!request}}
 finally{if(epoch===sequence){controller=null;panel.removeAttribute('aria-busy')}}
 }
 $('domainCreate').onclick=()=>send('POST');$('domainGet').onclick=()=>send('GET','one');$('domainList').onclick=()=>send('GET');$('domainDelete').onclick=()=>send('DELETE');
 retry.onclick=()=>{if(request)send(request.method,request.url.endsWith('/'+id.value)?'one':null,true)};
 records.onchange=()=>{id.value=records.value;revision=null;if(id.value)send('GET','one')};
 id.oninput=()=>{revision=null;request=null;retry.disabled=true};
 for(const key of ['apiKeyInput','bearerInput'])$(key).addEventListener('input',reset);
 selected.addEventListener('change',reset);$('batchSelect').addEventListener('change',reset);
 window.addEventListener('DOMContentLoaded',reset);
 })();
 </script>`;
}
