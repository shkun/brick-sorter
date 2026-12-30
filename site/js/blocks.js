// Brick names, colors and shapes, the block drawings, and the check that a design can really be built.
// name: [hex, Rebrickable color id]
export const COLORS={'White':['#f4f4f2',15],'Light Bluish Gray':['#a0a5a9',71],'Dark Bluish Gray':['#6c6e68',72],'Black':['#1d1f21',0],'Red':['#c91a09',4],'Dark Red':['#720e0f',320],'Orange':['#fe8a18',25],'Bright Light Orange':['#f8bb3d',191],'Yellow':['#f2cd37',14],'Bright Light Yellow':['#fff03a',226],'Lime':['#bbe90b',27],'Bright Green':['#4b9f4a',10],'Green':['#237841',2],'Dark Green':['#184632',288],'Olive Green':['#9b9a5a',326],'Sand Green':['#a0bcac',378],'Medium Azure':['#36aebf',322],'Dark Azure':['#078bc9',321],'Bright Light Blue':['#9fc3e9',212],'Medium Blue':['#5a93db',73],'Blue':['#0055bf',1],'Dark Blue':['#0a3463',272],'Sand Blue':['#6074a1',379],'Lavender':['#e1d5ed',31],'Medium Lavender':['#ac78ba',30],'Dark Purple':['#3f3691',85],'Magenta':['#923978',26],'Dark Pink':['#c870a0',5],'Bright Pink':['#e4adc8',29],'Tan':['#e4cd9e',19],'Dark Tan':['#958a73',28],'Light Nougat':['#f6d7b3',78],'Nougat':['#d09168',92],'Medium Nougat':['#aa7d55',84],'Reddish Brown':['#582a12',70],'Dark Brown':['#352100',308],'Trans-Clear':['#e8f0f2',47],'Trans-Red':['#e0483e',36],'Trans-Orange':['#f08f1c',57],'Trans-Yellow':['#f5cd2f',46],'Trans-Green':['#84b68d',34],'Trans-Light Blue':['#aeeff0',43],'Trans-Dark Blue':['#2f5fc0',33],'Unsure':['#bdb8b0',null]};
export const colorOf=c=>Object.keys(COLORS).find(k=>k.toLowerCase()===String(c||'').trim().toLowerCase().replace('grey','gray'))||'Unsure';
export const hex=c=>(COLORS[c]||COLORS.Unsure)[0];
export const sw=c=>`<span class="sw" style="background:${hex(c)}"></span>`;
export const idOf=(n,c)=>(n+'__'+c).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,150)||'piece';
// Only plain box-shaped parts can be drawn and checked. h is in plates (a brick is 3).
export function shape(n){const m=/(\d+)\s*[x×]\s*(\d+)(?:\s*[x×]\s*(\d+)(?!\/))?/i.exec(n),k=(/^(brick|plate|tile|slope)\b/i.exec(n)||[])[1]?.toLowerCase();
 if(!m||!k||/corner|arch|hinge|wedge|bracket|invert|modif|technic|curved|clip|hole/i.test(n))return null;
 const a=+m[1],b=+m[2];if(!a||!b||a>16||b>16)return null;
 return{k,w:Math.min(a,b),l:Math.max(a,b),h:k==='plate'||k==='tile'?1:/2\/3|cheese/i.test(n)?2:3*(+m[3]||1)}}
export const kindOf=n=>{const k=(/^(brick|plate|tile|slope|technic|wheel|tire|minifig)/i.exec(n)||[])[1];return k?({brick:'Bricks',plate:'Plates',tile:'Tiles',slope:'Slopes',technic:'Technic',wheel:'Wheels and tires',tire:'Wheels and tires',minifig:'Minifigure parts'})[k.toLowerCase()]:'Special parts'};

// ---- block drawing
const mix=(h,t,a)=>'#'+[1,3,5].map(i=>Math.round(parseInt(h.slice(i,i+2),16)*(1-a)+t*a).toString(16).padStart(2,'0')).join('');
export function draw(bs,from=0){ // bs:[{x,y,z,w,d,h,c,k}] in studs and plates; bricks before index `from` are faded
 if(!bs.length)return'';const g=new Map(),K=(x,y,z)=>x+','+y+','+z,cells=[];
 bs.forEach((b,i)=>{for(let x=b.x;x<b.x+b.w;x++)for(let y=b.y;y<b.y+b.d;y++)for(let z=b.z;z<b.z+b.h;z++){if(!g.has(K(x,y,z))){g.set(K(x,y,z),i);cells.push([x,y,z,i])}}});
 cells.sort((a,b)=>a[0]+a[1]+a[2]-b[0]-b[1]-b[2]);
 const U=20,P=(x,y,z)=>[(x-y)*U*.866,(x+y)*U*.5-z*U*.4];let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9,o='';
 const pt=p=>{x0=Math.min(x0,p[0]);x1=Math.max(x1,p[0]);y0=Math.min(y0,p[1]);y1=Math.max(y1,p[1]);return p[0].toFixed(1)+' '+p[1].toFixed(1)};
 for(const[x,y,z,i]of cells){const b=bs[i],at=(a,c,e)=>g.get(K(a,c,e));let c=hex(b.c);if(i<from)c=mix(c,205,.62);
  const lum=parseInt(c.slice(1,3),16)*.3+parseInt(c.slice(3,5),16)*.6+parseInt(c.slice(5,7),16)*.1,ln=lum<70?'#ffffff70':'#00000070';
  const face=(q,f,e)=>{const s=q.map(pt);o+=`<path d="M${s.join('L')}Z" fill="${f}" stroke="${f}" stroke-width=".7"/>`;e.forEach((n,j)=>{if(n!==i)o+=`<path d="M${s[j]}L${s[(j+1)%4]}" stroke="${ln}" stroke-width="1.1" stroke-linecap="round"/>`})};
  if(at(x,y+1,z)===undefined)face([P(x,y+1,z),P(x+1,y+1,z),P(x+1,y+1,z+1),P(x,y+1,z+1)],mix(c,0,.17),[at(x,y,z-1),at(x+1,y,z),at(x,y,z+1),at(x-1,y,z)]);
  if(at(x+1,y,z)===undefined)face([P(x+1,y+1,z),P(x+1,y,z),P(x+1,y,z+1),P(x+1,y+1,z+1)],mix(c,0,.32),[at(x,y,z-1),at(x,y-1,z),at(x,y,z+1),at(x,y+1,z)]);
  if(at(x,y,z+1)===undefined){face([P(x,y,z+1),P(x+1,y,z+1),P(x+1,y+1,z+1),P(x,y+1,z+1)],c,[at(x,y-1,z),at(x+1,y,z),at(x,y+1,z),at(x-1,y,z)]);
   if(b.k!=='tile'&&b.k!=='slope'){const[a,e]=P(x+.5,y+.5,z+1);pt([a,e-9]);o+=`<path d="M${a-7.2} ${e}v-4a7.2 4.2 0 0 1 14.4 0v4a7.2 4.2 0 0 1-14.4 0" fill="${mix(c,0,.2)}"/><ellipse cx="${a}" cy="${e-4}" rx="7.2" ry="4.2" fill="${mix(c,255,.14)}" stroke="${ln}" stroke-width=".7"/>`}}
 }
 return`<svg viewBox="${x0-6} ${y0-6} ${x1-x0+12} ${y1-y0+12}" role="img" aria-label="Drawing of the model">${o}</svg>`}

// Returns {bs: placed bricks, bad: problems in plain words}.
export function check(steps,inventory){const own=Object.fromEntries(inventory.map(p=>[p.id,p])),used={},out=[],bs=[],bad=[],grid=new Map();
 (Array.isArray(steps)?steps:[]).forEach((st,si)=>{for(const r of Array.isArray(st?.bricks)?st.bricks:[]){const p=own[r?.id],s=p&&shape(p.name),v=[r?.x,r?.y,r?.z].map(Number);if(!s||v.some(n=>!Number.isInteger(n)||n<0||n>60)){bad.push(`Step ${si+1}: "${String(r?.id).slice(0,60)}" is not a usable piece or has a bad position`);continue}
   const b={x:v[0],y:v[1],z:v[2],w:r.turn?s.l:s.w,d:r.turn?s.w:s.l,h:s.h,c:p.color,k:s.k,n:p.name,id:p.id,s:si},lab=`${p.color} ${p.name} in step ${si+1}`;used[p.id]=(used[p.id]||0)+1;let hit=false;
   for(let x=b.x;x<b.x+b.w;x++)for(let y=b.y;y<b.y+b.d;y++)for(let z=b.z;z<b.z+b.h;z++){const k=x+','+y+','+z;if(grid.has(k))hit=true;else grid.set(k,1)}
   if(hit)bad.push(`${lab} (${b.x},${b.y},${b.z}) overlaps another piece`);
   const smooth=k=>k==='tile'||k==='slope';b.t=bs.map((o,i)=>i).filter(i=>{const o=bs[i];return((o.z+o.h===b.z&&!smooth(o.k))||(b.z+b.h===o.z&&!smooth(b.k)))&&b.x<o.x+o.w&&o.x<b.x+b.w&&b.y<o.y+o.d&&o.y<b.y+b.d});
   if(b.z>0&&!b.t.length)bad.push(`${lab} (${b.x},${b.y},${b.z}) isn’t attached to anything already placed`);bs.push(b)}});
 for(const k in used)if(used[k]>own[k].qty)bad.push(`Needs ${used[k]} of ${own[k].color} ${own[k].name}; you have ${own[k].qty}`);
 const root=bs.map((_,i)=>i),f=i=>root[i]===i?i:root[i]=f(root[i]);bs.forEach((b,i)=>b.t.forEach(j=>root[f(i)]=f(j)));const sec=new Set(bs.map((_,i)=>f(i))).size;if(sec>1)bad.push(`The model is in ${sec} separate sections that aren’t joined`);
 if(!bs.length)bad.push('No usable pieces were placed');bs.forEach(b=>delete b.t);return{bs,bad}}
