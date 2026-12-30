import{COLORS,colorOf,hex,sw,idOf,shape,kindOf,draw,check}from'./blocks.js';
import*as claude from'./claude.js';
import*as store from'./store.js';
const $=i=>document.getElementById(i),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const B=(x,y,z,w,d,h,c,k='brick')=>({x,y,z,w,d,h,c,k});
$('demo').innerHTML=draw([B(0,0,0,8,6,1,'Green','plate'),B(2,2,1,1,2,3,'Dark Bluish Gray'),B(5,2,1,1,2,3,'Dark Bluish Gray'),B(2,2,4,4,2,3,'Red'),B(2,2,7,4,2,3,'Red'),B(1,2,10,6,2,1,'Yellow','plate'),B(3,2,11,2,2,3,'White'),B(3,2,14,2,2,1,'Blue','plate'),B(3,3,15,1,1,3,'Yellow')]);

// ---- state and storage
let parts=new Map(),builds=new Map(),found=[],sel=-1,img=null,ideas=[],plan=null,step=0,sample=false,ctl=null,seen=[];
const SAMPLE=[['Brick 2 x 4','Red',8],['Brick 2 x 4','Yellow',6],['Brick 2 x 4','Blue',5],['Brick 2 x 2','White',8],['Brick 2 x 2','Red',6],['Brick 1 x 2','Black',6],['Brick 1 x 2','Yellow',8],['Brick 1 x 1','Black',4],['Brick 1 x 4','White',6],['Plate 2 x 4','Green',5],['Plate 2 x 6','Light Bluish Gray',4],['Plate 4 x 6','Green',2],['Plate 1 x 2','Blue',8],['Plate 2 x 2','Dark Bluish Gray',6],['Tile 1 x 2','White',4],['Slope 2 x 2','Red',4]].map(([name,color,qty])=>({id:idOf(name,color),name,color,qty,part:''}));
const inv=()=>sample?SAMPLE:[...parts.values()].filter(p=>p.qty>0);
let tt;function toast(m,undo){const t=$('toast');t.textContent=m;t.hidden=false;if(undo){const b=document.createElement('button');b.textContent='Undo';b.onclick=()=>{undo();t.hidden=true};t.append(b)}clearTimeout(tt);tt=setTimeout(()=>t.hidden=true,undo?7000:3500)}
const note=m=>{$('note').textContent=m||'';$('note').hidden=!m};
const put=(kind,id,val)=>{if(!store.put(kind,id,val))note('This browser wouldn’t save that change. Storage may be full or blocked, such as in a private window. Download a backup from Settings.')};
function setPart(p){if(p.qty>0)parts.set(p.id,p);else parts.delete(p.id);put('parts',p.id,p.qty>0?{name:p.name,color:p.color,qty:p.qty,part:p.part||''}:null)}
const reload=()=>{const d=store.load();parts=d.parts;builds=d.builds};
reload();if(!store.works)note('This browser is blocking storage, so your bricks will be gone when you close the page.');
store.onOtherTab(()=>{reload();render()});
const fail=e=>({cancelled:'Stopped.',no_key:'Add your Claude API key in Settings first.',bad_key:'Claude didn’t accept that API key. Check it in Settings.',need_workspace:'Your key works across workspaces, so Claude needs to know which to use. Open Settings and fill in Workspace ID.',no_credit:'Your Claude API account is out of credit. Add some at platform.claude.com.',rate_limited:'Too many requests just now. Wait a minute and try again.',overloaded:'Claude is busy right now. Try again in a minute.',offline:'Couldn’t reach Claude. Check your internet connection.',too_long:'The answer ran too long and was cut off. Use a closer look, or a smaller size.',invalid_json:'The answer came back garbled. Try again, or use a closer look for a crowded photo.',refused:'Claude declined that one. Try a different photo or theme.',no_model:'Your API key can’t use that model. Pick another in Settings.'})[e?.code]||'Something went wrong reaching Claude. Try again.';

// Keep the phone awake while Claude works: a sleeping phone drops the connection.
let awake=null;async function stayAwake(on){try{if(on)awake=await navigator.wakeLock?.request('screen');else{await awake?.release();awake=null}}catch{}}

// ---- scan
function load(f){if(!f)return;const u=URL.createObjectURL(f),im=new Image();im.onload=()=>{const k=Math.min(1,4000/Math.max(im.naturalWidth,im.naturalHeight)),c=$('cv');c.width=im.naturalWidth*k;c.height=im.naturalHeight*k;c.getContext('2d').drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);img=c;found=[];sel=-1;$('start').hidden=true;$('work').hidden=false;$('prog').textContent='Choose how closely to look, then start.';showFound()};
 im.onerror=()=>note('That photo can’t be opened here. Save it as a JPEG or PNG and try again.');im.src=u}
for(const i of['cam','file'])$(i).onchange=e=>{note('');load(e.target.files[0]);e.target.value=''};
for(const t of['dragover','dragleave','drop'])$('drop').addEventListener(t,e=>{e.preventDefault();$('drop').classList.toggle('over',t==='dragover');if(t==='drop')load(e.dataTransfer.files[0])});
$('again').onclick=()=>{ctl?.abort();$('work').hidden=true;$('start').hidden=false};
const tilePrompt=(w,h)=>`This photo (${w} x ${h} pixels) shows loose LEGO-style building pieces. It may be one section of a larger photo, so some pieces may be cut off at the edges.
Identify every piece that is at least half visible. Go area by area so none is missed, and count each physical piece once. Work out sizes by counting studs. Tell bricks (tall) from plates (a third of the height) using the visible side or shadow. Allow for lighting when naming colors.
Reply with only a JSON array, one entry for each distinct part and color:
[{"name":"Brick 2 x 4","part":"3001","color":"Red","sure":true,"spots":[[412,230],[88,640]]}]
name: the common catalog name, starting with Brick, Plate, Tile, Slope, Technic, Wheel, Tire or Minifig when one applies, smaller stud dimension first.
part: the design number if you are confident, otherwise "".
color: exactly one of: ${Object.keys(COLORS).join(', ')}.
sure: false if the part type, size or color is a guess.
spots: the pixel [x,y] center of each such piece in this image. One spot per physical piece.
Ignore anything that is not a building piece. If there are none, reply [].`;
async function look(n,cx,cy,signal){const W=img.width/n,H=img.height/n,m=n>1?.12:0,X=Math.max(0,(cx-m)*W),Y=Math.max(0,(cy-m)*H),X2=Math.min(img.width,(cx+1+m)*W),Y2=Math.min(img.height,(cy+1+m)*H),w=X2-X,h=Y2-Y,k=Math.min(Math.sqrt(3.5e6/(w*h)),2500/Math.max(w,h),2);
 const c=document.createElement('canvas');c.width=Math.round(w*k);c.height=Math.round(h*k);const g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(img,X,Y,w,h,0,0,c.width,c.height);
 const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',.92)),out=await claude.json(tilePrompt(c.width,c.height),{image:blob,signal});
 // Sections overlap; a piece belongs only to the section that holds its center.
 return(Array.isArray(out)?out:[]).map(p=>({name:String(p?.name||'Unknown piece').slice(0,80),part:String(p?.part||'').replace(/[^\w-]/g,'').slice(0,20),color:colorOf(p?.color),sure:p?.sure!==false,spots:(Array.isArray(p?.spots)?p.spots:[]).filter(Array.isArray).map(([a,b])=>[(+a/k+X)/img.width,(+b/k+Y)/img.height]).filter(([a,b])=>a>=0&&b>=0&&a<=1&&b<=1&&Math.min(n-1,Math.floor(a*n))===cx&&Math.min(n-1,Math.floor(b*n))===cy)})).filter(p=>p.spots.length)}
$('scan').onclick=async()=>{const n=+$('depth').value,all=n*n;let done=0;ctl=new AbortController();const my=ctl;found=[];sel=-1;showFound();$('scan').disabled=true;$('stop').hidden=false;stayAwake(true);$('prog').textContent=`Looking at the photo. This can take a minute or more${all>1?` for each of ${all} sections`:''}.`;
 try{
  const jobs=[];for(let y=0;y<n;y++)for(let x=0;x<n;x++)jobs.push([x,y]);
  const run=async()=>{while(jobs.length){const[x,y]=jobs.shift(),got=await look(n,x,y,my.signal);for(const p of got){const id=idOf(p.name,p.color),o=found.find(f=>idOf(f.name,f.color)===id);if(o){o.spots.push(...p.spots);o.qty+=p.spots.length;o.sure=o.sure&&p.sure;o.part=o.part||p.part}else found.push({...p,qty:p.spots.length})}
   done++;$('prog').textContent=`${done} of ${all} ${all>1?'sections':'looks'} done.`;showFound()}};
  await Promise.all([run(),run()].map(p=>p.catch(e=>{my.abort();throw e})));
  const t=found.reduce((a,f)=>a+f.qty,0);$('prog').textContent=t?`${t} pieces found. Tap a piece to see where it is, and fix anything that’s wrong before you keep them.`:'No bricks found. Try a closer photo with the pieces spread out.'}
 catch(e){$('prog').textContent=fail(e)+(found.length?' The pieces below are from the sections that finished.':'')}
 $('scan').disabled=false;$('stop').hidden=true;ctl=null;stayAwake(false);showFound()};
$('stop').onclick=()=>ctl?.abort();
const stepper=(i,q,l)=>`<span class="q"><button id="${i}-m" data-d="-1" aria-label="One fewer ${esc(l)}">−</button><b>${q}</b><button id="${i}-p" data-d="1" aria-label="One more ${esc(l)}">+</button></span>`;
function hold(fn){const id=document.activeElement?.id;fn();if(id)$(id)?.focus({preventScroll:true})}
function showFound(){hold(()=>{$('keep').hidden=!found.length;$('found').innerHTML=found.map((f,i)=>`<div class="f${i===sel?' on':''}" data-i="${i}">${sw(f.color)}<button class="pick" id="f${i}">${esc(f.name)}<br><span class="small dim">${esc(f.color)}${f.part?', part '+esc(f.part):''}</span>${f.sure?'':' <span class="chk">Check this one</span>'}</button>${stepper('f'+i,f.qty,f.name)}${i===sel?`<div class="ed"><input id="en" aria-label="Part name" value="${esc(f.name)}"><select id="ec" aria-label="Color">${Object.keys(COLORS).map(c=>`<option${c===f.color?' selected':''}>${c}</option>`).join('')}</select><button id="ex">Remove</button></div>`:''}</div>`).join('')});
 $('dots').innerHTML=(sel>=0?found[sel].spots:[]).map(([x,y])=>`<i style="left:${x*100}%;top:${y*100}%;background:${hex(found[sel].color)}"></i>`).join('')}
$('found').onclick=e=>{const r=e.target.closest('.f');if(!r)return;const i=+r.dataset.i,d=e.target.closest('[data-d]');if(e.target.id==='ex'){found.splice(i,1);sel=-1}else if(d)found[i].qty=Math.max(0,found[i].qty+ +d.dataset.d);else if(e.target.closest('.pick'))sel=sel===i?-1:i;else return;showFound()};
$('found').onchange=e=>{if(sel<0)return;const f=found[sel];if(e.target.id==='en'){f.name=e.target.value.trim()||f.name;f.part=''}if(e.target.id==='ec')f.color=e.target.value;f.sure=true;showFound()};
function keep(rep){const old=new Map([...parts].map(([k,v])=>[k,{...v}]));if(rep)for(const p of old.values())setPart({...p,qty:0});
 for(const f of found){if(!f.qty)continue;const id=idOf(f.name,f.color),o=parts.get(id);setPart({id,name:f.name,color:f.color,part:o?.part||f.part,qty:(o?.qty||0)+f.qty})}
 const now=[...parts.keys()],was=found;found=[];sel=-1;sample=false;showFound();$('work').hidden=true;$('start').hidden=false;render();location.hash='bricks';
 toast('Bricks saved',()=>{for(const k of now)if(!old.has(k))setPart({...parts.get(k),id:k,qty:0});for(const p of old.values())setPart(p);found=was;$('work').hidden=false;$('start').hidden=true;showFound();render();location.hash='scan'})}
$('add').onclick=()=>keep(false);$('replace').onclick=()=>keep(true);

// ---- my bricks
function render(){const all=[...parts.values()].filter(p=>p.qty>0),t=all.reduce((a,p)=>a+p.qty,0);$('tot').textContent=t||'';$('none').hidden=!!t;$('some').hidden=!t;
 const q=$('find').value.toLowerCase().split(/[\s,]+/).filter(Boolean),hit=all.filter(p=>q.every(w=>(p.name+' '+p.color+' '+p.part).toLowerCase().includes(w))),g={},by=$('by').value;
 for(const p of hit)(g[by==='color'?p.color:kindOf(p.name)]??=[]).push(p);const n=a=>a.reduce((s,p)=>s+p.qty,0);
 $('sum').textContent=q.length?`${n(hit)} pieces match.`:`${t} pieces: ${all.length} different part and color combinations.`;
 hold(()=>$('list').innerHTML=Object.entries(g).sort((a,b)=>n(b[1])-n(a[1])).map(([k,a])=>`<div class="grp"><h3>${esc(k)} <span class="dim">${n(a)}</span></h3><div class="cols">${a.sort((x,y)=>x.name.localeCompare(y.name,undefined,{numeric:true})||x.color.localeCompare(y.color)).map(p=>`<div class="f" data-id="${esc(p.id)}">${sw(p.color)}<span>${esc(p.name)}<br><span class="small dim">${esc(p.color)}</span></span>${stepper('p-'+esc(p.id),+p.qty,p.color+' '+p.name)}</div>`).join('')}</div></div>`).join(''));
 $('from').textContent=sample?'Using a sample set of 90 bricks, not your own.':t?`Ideas will use only your ${t} saved pieces.`:'Scan and save some bricks first, or try it with a sample set.';$('think').disabled=!inv().length||!!$('bstop').dataset.on;$('demoSet').textContent=sample?'Use my bricks':'Try with sample bricks';
 $('saved').innerHTML=builds.size?'<h2>Saved builds</h2>'+[...builds.values()].map(b=>`<div data-id="${esc(b.id)}"><div class="thumb">${draw(b.bricks||[])}</div><span>${esc(b.title)}</span><button data-a="open">Open</button><button data-a="del">Delete</button></div>`).join(''):''}
$('find').oninput=$('by').onchange=render;$('toscan').onclick=()=>location.hash='scan';
$('list').onclick=e=>{const d=e.target.closest('[data-d]');if(!d)return;const p=parts.get(d.closest('.f').dataset.id);if(!p)return;const o={...p};setPart({...p,qty:p.qty+ +d.dataset.d});if(o.qty===1&&d.dataset.d==='-1')toast('Removed '+o.color+' '+o.name,()=>{setPart(o);render()});render()};
const download=(name,text,type)=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)};
$('csv').onclick=()=>{const ok=[...parts.values()].filter(p=>p.qty>0&&p.part&&COLORS[p.color]?.[1]!=null),miss=parts.size-ok.length;if(!ok.length)return toast('None of these have a part number yet, so there’s nothing to export.');
 download('bricks.csv','Part,Color,Quantity\n'+ok.map(p=>[p.part,COLORS[p.color][1],p.qty].join(',')).join('\n')+'\n','text/csv');if(miss)toast(miss+' entries without a part number or color were left out')};

// ---- build ideas
const invText=()=>inv().map(p=>{const s=shape(p.name);return`${p.id} | ${p.name} | ${p.color} | have ${p.qty} | ${s?`${s.k}, w${s.w} l${s.l} h${s.h}`:'special'}`}).join('\n');
function working(m){$('bprog').textContent=m;const on=!!ctl;stayAwake(on);$('bstop').hidden=!on;$('bstop').dataset.on=on?1:'';$('think').disabled=on||!inv().length;document.querySelectorAll('#ideas button').forEach(b=>b.disabled=on)}
$('bstop').onclick=()=>ctl?.abort();
$('demoSet').onclick=()=>{sample=!sample;ideas=[];showIdeas();render()};
$('think').onclick=async()=>{ctl=new AbortController();working('Designing four models from your bricks. This can take a few minutes.');plan=null;showPlan();
 try{const r=await claude.json(`You design small custom models from building bricks someone already owns. Design 4 different, recognizable models using ONLY this inventory (id | name | color | quantity | shape). They are alternatives, so each may use the whole inventory:\n${invText()}\n\nBuilder: ${$('who').value}. Size: ${$('size').value} pieces each. Theme: ${$('theme').value.trim()||'anything fun, varied'}.${seen.length?' Do not repeat: '+seen.slice(-12).join(', ')+'.':''}\nPick original generic subjects, not characters or models from films, games or sold sets. Choose subjects that suit the shapes and colors available. The person picks one from a picture of the finished model, so give each a clear outline and telling details.\n\n${RULES}\nWrite each piece as ["inventory id",x,y,z,turn] with turn 0 or 1. Build from the bottom up in 3 to 12 short steps.\nReply with only JSON: [{"title":"...","pitch":"one sentence on what it is and what makes it fun","level":"Easy|Medium|Tricky","steps":[{"note":"short friendly instruction","bricks":[["inventory id",0,0,0,0]]}],"extras":[{"id":"inventory id","where":"..."}]}]`,{signal:ctl.signal});
  ideas=(Array.isArray(r)?r:[]).slice(0,6).map(i=>({title:String(i?.title||'Model').slice(0,80),pitch:String(i?.pitch||''),level:String(i?.level||''),steps:tidy(i?.steps),extras:Array.isArray(i?.extras)?i.extras:[]})).filter(i=>i.steps.length);seen.push(...ideas.map(i=>i.title));ctl=null;working(ideas.length?'':'No ideas came back. Try another theme.')}
 catch(e){ctl=null;working(fail(e))}showIdeas()};
const tidy=st=>(Array.isArray(st)?st:[]).map(s=>({note:String(s?.note||''),bricks:(Array.isArray(s?.bricks)?s.bricks:[]).map(b=>Array.isArray(b)?{id:b[0],x:b[1],y:b[2],z:b[3],turn:!!b[4]}:b)}));
function showIdeas(){$('think').textContent=ideas.length?'Suggest others':'Suggest builds';$('ideas').innerHTML=ideas.map((i,n)=>{const c=check(i.steps,inv());return`<div class="idea"><button class="look" data-n="${n}" aria-label="Show me how to build ${esc(i.title)}">${draw(c.bs)||'No picture for this one'}</button><h3>${esc(i.title)}</h3><p>${esc(i.pitch)}</p><p class="small dim">${esc(i.level)}, ${c.bs.length} pieces. ${c.bad.length?'Rough picture: the design needs a fix first, which takes a few minutes.':'Checked and ready to build.'}</p><button class="go" data-n="${n}">Show me how</button></div>`}).join('')}
const RULES=`Coordinates: x and y are whole studs from 0 to 15, z is height in PLATES (a brick is h3, a plate or tile h1). x,y,z is the lowest corner of the piece. With "turn":false the piece covers w studs along x and l along y; with "turn":true it covers l along x and w along y. The viewer looks from the high-x, high-y corner, so face the model toward +y.
Rules, checked by a program: no two pieces may overlap in space. Never use more of an id than the quantity owned. Every piece must sit at z 0 or join, stud to underside, a piece already placed: one's top height equals the other's z and their footprints share at least one stud. Nothing attaches on top of a tile or slope. The finished model must hold together as one, so overlap joints between pieces. Use only ids whose shape is brick, plate, tile or slope. Special parts may go in "extras" with where to put them.`;
$('ideas').onclick=async e=>{const n=e.target.closest('[data-n]')?.dataset.n;if(n==null||ctl)return;const i=ideas[n];let r={steps:i.steps,extras:i.extras},c=check(i.steps,inv());
 if(c.bad.length){ctl=new AbortController();const base=`Design a buildable model: "${i.title}". ${i.pitch}\nBuilder: ${$('who').value}. Size: ${$('size').value} pieces.\nInventory (id | name | color | quantity | shape):\n${invText()}\n\n${RULES}\nMake it clearly recognizable from the front. Build from the bottom up in 3 to 14 short steps.\nReply with only JSON: {"steps":[{"note":"short friendly instruction","bricks":[{"id":"inventory id","x":0,"y":0,"z":0,"turn":false}]}],"extras":[{"id":"inventory id","where":"..."}]}`;
  try{for(let k=0;k<2&&c.bad.length;k++){working(`Fixing ${c.bad.length} problem${c.bad.length>1?'s':''} in \u201c${i.title}\u201d so it can really be built. This can take a few minutes.`);
    const x=await claude.json([{role:'user',content:base},{role:'assistant',content:JSON.stringify(r)},{role:'user',content:'The checking program found these problems:\n- '+c.bad.slice(0,40).join('\n- ')+'\nFix them all while keeping the look of the model, re-check every piece against the rules, and reply with the complete corrected JSON only.'}],{signal:ctl.signal}),r2={steps:tidy(x?.steps),extras:Array.isArray(x?.extras)?x.extras:[]},c2=check(r2.steps,inv());if(c2.bs.length&&(!c.bs.length||c2.bad.length<=c.bad.length)){r=r2;c=c2}}
   ctl=null;working('')}
  catch(e){ctl=null;working(fail(e));return}
  if(!c.bs.length)return working(fail({code:'invalid_json'}));i.steps=r.steps;i.extras=r.extras;showIdeas()}
 const kept=[...new Set(c.bs.map(b=>b.s))].sort((a,b)=>a-b);
 plan={title:i.title,notes:kept.map(k=>r.steps[k].note),bricks:c.bs.map(b=>({...b,s:kept.indexOf(b.s)})),bad:c.bad,extras:r.extras.map(x=>{const p=inv().find(p=>p.id===x?.id);return p?`${p.color} ${p.name}: ${x.where||''}`:''}).filter(Boolean)};step=0;showPlan();$('plan').scrollIntoView({block:'start'})};
function showPlan(){$('plan').hidden=!plan;if(!plan)return;const N=plan.notes.length,last=step===N,bs=plan.bricks.filter(b=>b.s<=step),from=last?0:bs.filter(b=>b.s<step).length,now=last?plan.bricks:bs.slice(from),g={};
 $('pic').innerHTML=draw(bs,from);$('pt').textContent=plan.title;$('ps').textContent=last?`Finished, ${plan.bricks.length} pieces`:`Step ${step+1} of ${N}`;$('pn').textContent=last?(plan.extras.length?'Finishing touches: '+plan.extras.join('; '):'All done.'):plan.notes[step];
 for(const b of now)(g[b.c+'|'+b.n]??={b,q:0}).q++;$('pl').innerHTML=Object.values(g).map(({b,q})=>`<li>${sw(b.c)}<b>${q}×</b> ${esc(b.c)} ${esc(b.n)}</li>`).join('');$('prev').disabled=!step;$('next').disabled=last;$('next').textContent=step===N-1?'See it finished':'Next step';$('savep').hidden=!!plan.id;
 const sl=plan.bricks.some(b=>b.k==='slope')?'<p class="dim">Slopes are drawn as plain blocks without studs.</p>':'';
 $('warn').innerHTML=(plan.bad.length?`<b class="chk">Check before you build</b><ul>${plan.bad.slice(0,8).map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:'<p class="dim">Checked: you have every piece, nothing overlaps and it all connects. Balance and sturdiness aren’t checked.</p>')+sl}
$('prev').onclick=()=>{step=Math.max(0,step-1);showPlan()};$('next').onclick=()=>{step=Math.min(plan.notes.length,step+1);showPlan()};$('closep').onclick=()=>{plan=null;showPlan()};
$('savep').onclick=()=>{const id='b'+Date.now().toString(36);plan={...plan,id};builds.set(id,plan);const{id:_,...v}=plan;put('builds',id,v);render();showPlan();toast('Build saved')};
$('saved').onclick=e=>{const a=e.target.dataset.a;if(!a)return;const id=e.target.closest('[data-id]').dataset.id,b=builds.get(id);if(a==='open'){plan=b;step=0;showPlan();$('plan').scrollIntoView()}else{builds.delete(id);put('builds',id,null);if(plan?.id===id){plan=null;showPlan()}render();toast('Deleted '+b.title,()=>{builds.set(id,b);const{id:_,...v}=b;put('builds',id,v);render()})}};

// ---- navigation
function go(){const v=['scan','bricks','build','settings'].includes(location.hash.slice(1))?location.hash.slice(1):'scan';for(const s of['scan','bricks','build','settings'])$('v-'+s).hidden=s!==v;document.querySelectorAll('nav a').forEach(a=>a.hash==='#'+v?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));settings();render()}
addEventListener('hashchange',go);

// ---- settings
function settings(){const k=claude.hasKey();$('kstate').textContent=k?`A key is saved, ending in ${claude.keyEnd()}.`:'No key saved yet.';$('kdel').hidden=!k;$('model').value=claude.model();if(document.activeElement!==$('ws'))$('ws').value=claude.workspace();const u=claude.spent();$('cost').textContent=u?`About $${u<.01?'0.01':u.toFixed(2)} used in this browser so far, estimated from list prices. Your API account shows the exact amount.`:'An estimate of what you’ve spent will show here.'}
$('model').innerHTML=Object.entries(claude.MODELS).map(([id,m])=>`<option value="${id}">${esc(m.label)}</option>`).join('');
$('model').onchange=e=>claude.setModel(e.target.value);
$('kform').onsubmit=e=>{e.preventDefault();const k=$('key').value.trim();if(!/^sk-ant-\S{10,}$/.test(k))return toast('That doesn’t look like a Claude API key. It starts with sk-ant-');claude.setKey(k,$('kkeep').checked);$('key').value='';settings();toast('Key saved')};
$('ws').onchange=e=>{const w=e.target.value.trim();if(w&&!/^wrkspc_\w+$/.test(w))return toast('A workspace ID starts with wrkspc_');claude.setWorkspace(w);toast(w?'Workspace ID saved':'Workspace ID removed')};
$('kdel').onclick=()=>{claude.setKey('');settings();toast('Key removed')};
$('backup').onclick=()=>download('brick-sorter-backup.json',store.backup(),'application/json');
$('restore').onclick=()=>$('rfile').click();
$('rfile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;const before=store.backup();try{store.restore(await f.text())}catch(x){return toast(x?.message==='storage'?'This browser wouldn’t save the backup.':'That file isn’t a Brick sorter backup.')}reload();render();toast('Backup restored in place of what was here',()=>{store.restore(before);reload();render()})};
addEventListener('beforeunload',e=>{if(ctl&&!ctl.signal.aborted&&($('stop').hidden===false||$('bstop').hidden===false))e.preventDefault()});
go();
