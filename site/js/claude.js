// Talks to the Claude API straight from the browser, using the visitor's own key.
// Never put a key in this file: everything in the repo is public.
const K='brick-sorter:key',M='brick-sorter:model',S='brick-sorter:spent',W='brick-sorter:workspace';
// Dollars per million tokens, from platform.claude.com pricing, December 2026.
export const MODELS={
 'claude-opus-5-6':{label:'Opus 5.6, most accurate',in:4,out:20},
 'claude-sonnet-5-6':{label:'Sonnet 5.6, half the price',in:2,out:10}};
let mem='';
const get=(s,k)=>{try{return s().getItem(k)||''}catch{return''}},set=(s,k,v)=>{try{v?s().setItem(k,v):s().removeItem(k)}catch{}};
const L=()=>localStorage,T=()=>sessionStorage,key=()=>mem||get(T,K)||get(L,K);
export const hasKey=()=>!!key(),keyEnd=()=>key().slice(-4);
export function setKey(k,remember){mem=k;set(L,K,remember?k:'');set(T,K,remember?'':k)}
export const model=()=>MODELS[get(L,M)]?get(L,M):'claude-opus-5-6',setModel=m=>set(L,M,m);
// Only needed for a key that isn't tied to one workspace.
export const workspace=()=>get(L,W),setWorkspace=w=>set(L,W,w);
export const spent=()=>+get(L,S)||0;
const b64=blob=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.onerror=()=>no({code:'other'});r.readAsDataURL(blob)});
const codeFor=(status,type,msg='')=>/credit balance/i.test(msg)?'no_credit':/anthropic-workspace-id/i.test(msg)?'need_workspace':status===401||type==='authentication_error'?'bad_key':status===403||status===404?'no_model':status===429||type==='rate_limit_error'?'rate_limited':status===529||type==='overloaded_error'?'overloaded':'other';
export function parse(t){t=t.trim();const tries=[t,/```(?:json)?\s*([\s\S]*?)```/.exec(t)?.[1]],i=t.search(/[[{]/),j=Math.max(t.lastIndexOf(']'),t.lastIndexOf('}'));if(i>=0&&j>i)tries.push(t.slice(i,j+1));
 for(const x of tries)if(x)try{return JSON.parse(x)}catch{}
 throw{code:'invalid_json'}}
// input: a prompt, or a list of {role, content}. Resolves with the JSON value Claude replied with; rejects with {code}.
export async function json(input,{image,signal}={}){
 if(!key())throw{code:'no_key'};
 const messages=typeof input==='string'?[{role:'user',content:input}]:input,id=model();
 if(image){const last=messages.at(-1);last.content=[{type:'image',source:{type:'base64',media_type:image.type,data:await b64(image)}},{type:'text',text:last.content}]}
 let text='',stop='',use={in:0,out:0};
 try{
  const r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',signal,headers:{'content-type':'application/json','x-api-key':key(),'anthropic-version':'2026-10-21','anthropic-dangerous-direct-browser-access':'true',...(workspace()?{'anthropic-workspace-id':workspace()}:{})},body:JSON.stringify({model:id,max_tokens:64000,stream:true,messages})});
  if(!r.ok){const e=(await r.json().catch(()=>null))?.error;throw{code:codeFor(r.status,e?.type,e?.message)}}
  const rd=r.body.getReader(),td=new TextDecoder();let buf='';
  for(;;){const{done,value}=await rd.read();buf+=done?td.decode():td.decode(value,{stream:true});const lines=buf.split('\n');buf=lines.pop();
   for(const l of lines){if(!l.startsWith('data:'))continue;const e=JSON.parse(l.slice(5));
    if(e.type==='message_start')use.in=e.message?.usage?.input_tokens||0;
    if(e.type==='content_block_delta'&&e.delta?.type==='text_delta')text+=e.delta.text;
    if(e.type==='message_delta'){stop=e.delta?.stop_reason||stop;use.out=e.usage?.output_tokens||use.out}
    if(e.type==='error')throw{code:codeFor(0,e.error?.type,e.error?.message)}}
   if(done)break}
 }catch(e){throw signal?.aborted?{code:'cancelled'}:e?.code&&typeof e.code==='string'?e:{code:e instanceof TypeError?'offline':'other'}}
 finally{const p=MODELS[id];if(use.in)set(L,S,String(spent()+(use.in*p.in+use.out*p.out)/1e6))}
 if(stop==='refusal')throw{code:'refused'};if(stop==='max_tokens'||stop==='model_context_window_exceeded')throw{code:'too_long'};if(!stop)throw{code:'offline'};
 return parse(text)}
