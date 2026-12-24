// gives the game its multiplayer, saves and player IDs from our own server
(()=>{const rnd=()=>[...crypto.getRandomValues(new Uint8Array(12))].map(b=>b.toString(36)).join('').slice(0,20);
let uid,key;try{uid=localStorage.getItem('nw-uid');key=localStorage.getItem('nw-key')}catch(e){}
if(!uid||!key){uid='u'+rnd();key=rnd()+rnd();try{localStorage.setItem('nw-uid',uid);localStorage.setItem('nw-key',key)}catch(e){}}
let ws,ready,next=1,current=null,peers=[];const waiting={},subs={};
const raw=m=>new Promise((res,rej)=>{const id=next++;waiting[id]={res,rej};ws.send(JSON.stringify({...m,id}))});
function connect(){ready=new Promise(done=>{ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host);
 ws.onopen=async()=>{try{await raw({op:'hello',uid,key});Object.keys(subs).forEach(path=>ws.send(JSON.stringify({op:'sub',path})));if(current)await raw({op:'join',room:current});done()}catch(e){}};
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.peers){peers=m.peers;return}if(m.sub){(subs[m.sub]||[]).forEach(f=>f(m.value));return}
  const w=waiting[m.id];if(w){delete waiting[m.id];m.error?w.rej(Error('refused')):w.res(m.value)}};
 ws.onclose=()=>{peers=[];for(const id in waiting){waiting[id].rej(Error('offline'));delete waiting[id]}setTimeout(()=>{const old=done;connect();ready.then(old)},2000)}})}
connect();
const call=async m=>{await ready;return raw(m)};
const listen=(path,f)=>{(subs[path]||=[]).push(f);ready.then(()=>ws.send(JSON.stringify({op:'sub',path})))};
const snap=v=>({exists:v!=null,data:()=>v});
const db={doc:path=>({get:async()=>snap(await call({op:'get',path})),set:value=>call({op:'set',path,value}),onSnapshot:f=>listen(path,v=>f(snap(v)))}),
 collection:path=>({onSnapshot:f=>listen(path,list=>f({docs:(list||[]).map(p=>({id:p.id,data:()=>p}))}))})};
const room={join:async name=>{await call({op:'join',room:name});current=name;return{peers:()=>peers,presence:value=>call({op:'presence',value}),leave:async()=>{current=null;peers=[];await call({op:'leave'})}}}};
window.claude={use:async n=>n==='db'?db:n==='room'?room:n==='user'?{id:async()=>uid,isOwner:async()=>false}:null}})();
