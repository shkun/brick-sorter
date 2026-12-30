// Everything saved lives here, in this browser. To sync between devices later,
// keep these same functions and have them talk to a server as well.
// All sites on the same github.io address share browser storage, hence the prefix.
const KEY='brick-sorter:v1';
let data={parts:{},builds:{}};
export let works=true;
const isMap=o=>o&&typeof o==='object'&&!Array.isArray(o);
function clean(d){ // accept only the fields we know, so a damaged file can't break the page
 if(!isMap(d)||!isMap(d.parts)||!isMap(d.builds))throw new Error('format');
 const parts={},builds={};
 for(const[id,p]of Object.entries(d.parts)){const qty=Math.floor(+p?.qty);if(p&&typeof p.name==='string'&&qty>0)parts[id]={name:p.name,color:String(p.color||'Unsure'),qty,part:String(p.part||'')}}
 for(const[id,b]of Object.entries(d.builds))if(b&&typeof b.title==='string'&&Array.isArray(b.bricks)&&Array.isArray(b.notes)&&b.bricks.every(k=>isMap(k)&&['x','y','z','w','d','h','s'].every(f=>Number.isInteger(k[f])&&k[f]>=0&&k[f]<=200)))builds[id]={title:b.title,bricks:b.bricks,notes:b.notes.map(String),bad:(b.bad||[]).map(String),extras:(b.extras||[]).map(String)};
 return{parts,builds}}
function read(){let t=null;try{t=localStorage.getItem(KEY)}catch{works=false}
 if(t)try{data=clean(JSON.parse(t))}catch{try{localStorage.setItem(KEY+':damaged',t)}catch{}data={parts:{},builds:{}}}else data={parts:{},builds:{}}}
function write(){try{localStorage.setItem(KEY,JSON.stringify(data));return true}catch{return false}}
const map=o=>new Map(Object.entries(o).map(([id,v])=>[id,{...v,id}]));
export function load(){read();return{parts:map(data.parts),builds:map(data.builds)}}
export function put(kind,id,val){if(val)data[kind][id]=val;else delete data[kind][id];return write()}
export const backup=()=>JSON.stringify({app:'brick-sorter',version:1,...data},null,1);
export function restore(text){const next=clean(JSON.parse(text)),old=data;data=next;if(!write()){data=old;throw new Error('storage')}}
export const onOtherTab=fn=>addEventListener('storage',e=>{if(e.key===KEY||e.key===null)fn()});
// Ask the browser not to clear this data when space runs low. It may say no.
navigator.storage?.persist?.().catch(()=>{});
