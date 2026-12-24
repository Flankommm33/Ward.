// Night Ward server: serves the game and gifting site, runs multiplayer rooms, stores saves
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),{WebSocketServer}=require('ws');
const PORT=process.env.PORT||3000,ADMIN=process.env.ADMIN_KEY||'',FILE=path.join(process.env.DATA_DIR||__dirname,'data.json');
let db={users:{},players:{},gifts:{}};try{db=JSON.parse(fs.readFileSync(FILE))}catch(e){if(e.code!=='ENOENT')throw e}
let timer;const persist=()=>{clearTimeout(timer);timer=setTimeout(()=>{fs.writeFileSync(FILE+'.tmp',JSON.stringify(db));fs.renameSync(FILE+'.tmp',FILE)},300)};
const hash=s=>crypto.createHash('sha256').update(String(s)).digest('hex'),clients=new Set(),safeId=s=>typeof s==='string'&&/^u[a-z0-9]{8,40}$/.test(s);
const send=(c,m)=>c.readyState===1&&c.send(JSON.stringify(m));
const players=()=>Object.entries(db.players).map(([id,p])=>({id,joined:p.joined,name:p.name}));
function read(uid,p){if(p==='data/users/'+uid+'/save')return db.users[uid].save;if(p==='players/'+uid)return db.players[uid];if(p==='gifts/'+uid)return db.gifts[uid];if(p==='players')return players()}
const push=p=>clients.forEach(c=>c.subs.has(p)&&send(c,{sub:p,value:read(c.uid,p)??null}));
const room=name=>[...clients].filter(c=>c.room===name);
function roomUpdate(name){const all=room(name);all.forEach(c=>send(c,{peers:all.map(o=>({peer:o.peer,presence:o.presence,sameTab:o===c}))}))}
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://x'),reply=(code,body,type='application/json')=>{res.writeHead(code,{'content-type':type,'cache-control':'no-cache'});res.end(body)};
 if(url.pathname==='/.well-known/assetlinks.json')return reply(200,JSON.stringify(process.env.FINGERPRINT?[{relation:['delegate_permission/common.handle_all_urls'],target:{namespace:'android_app',package_name:process.env.PACKAGE||'com.nightward.game',sha256_cert_fingerprints:[process.env.FINGERPRINT]}}]:[]));
 if(url.pathname.startsWith('/api/')){
  const given=req.headers['x-admin-key']||'';
  if(ADMIN.length<8||!crypto.timingSafeEqual(Buffer.from(hash(given)),Buffer.from(hash(ADMIN))))return setTimeout(()=>reply(401,'{"error":"Wrong password"}'),1000);
  if(url.pathname==='/api/players')return reply(200,JSON.stringify(players().sort((a,b)=>a.joined-b.joined)));
  if(url.pathname==='/api/gift'&&req.method==='POST'){let body='';req.on('data',d=>{body+=d;if(body.length>2000)req.destroy()});return req.on('end',()=>{
    try{const g=JSON.parse(body);if(!db.players[g.to])return reply(404,'{"error":"No such player"}');
     const gift={id:crypto.randomUUID(),coins:Math.max(0,Math.min(100000,Math.floor(+g.coins||0))),kind:['hat','item','shirt','badge'].includes(g.kind)?g.kind:'',i:Number.isInteger(g.i)?g.i:-1};
     const list=(db.gifts[g.to]?.list||[]).slice(-200);list.push(gift);db.gifts[g.to]={list};persist();push('gifts/'+g.to);reply(200,'{"ok":true}')}catch(e){reply(400,'{"error":"Bad request"}')}})}
  return reply(404,'{}')}
 const name=url.pathname==='/'?'index.html':url.pathname==='/admin'?'admin.html':path.basename(url.pathname);
 if(!['index.html','admin.html','net.js','three.min.js','manifest.webmanifest','icon-192.png','icon-512.png'].includes(name))return reply(404,'Not found','text/plain');
 fs.readFile(path.join(__dirname,name),(err,data)=>err?reply(404,'Not found','text/plain'):reply(200,data,TYPES[path.extname(name)]||'application/octet-stream'))});
new WebSocketServer({server,maxPayload:100000}).on('connection',c=>{
 c.peer=crypto.randomBytes(8).toString('hex');c.subs=new Set();c.presence={};clients.add(c);
 c.on('message',raw=>{let m;try{m=JSON.parse(raw)}catch(e){return}
  const ok=value=>send(c,{id:m.id,value:value??null}),no=()=>send(c,{id:m.id,error:true});
  if(m.op==='hello'){if(!safeId(m.uid)||typeof m.key!=='string')return no();const u=db.users[m.uid]||={key:hash(m.key)};if(u.key!==hash(m.key))return no();c.uid=m.uid;persist();return ok(true)}
  if(!c.uid)return no();
  if(m.op==='get')return ok(read(c.uid,m.path));
  if(m.op==='set'&&m.value&&typeof m.value==='object'){
   if(m.path==='data/users/'+c.uid+'/save')db.users[c.uid].save=m.value;
   else if(m.path==='players/'+c.uid){db.players[c.uid]={joined:db.players[c.uid]?.joined||Date.now(),name:String(m.value.name||'PLAYER').slice(0,10)};push('players')}
   else return no();persist();return ok(true)}
  if(m.op==='sub'){c.subs.add(m.path);return send(c,{sub:m.path,value:read(c.uid,m.path)??null})}
  if(m.op==='join'&&/^nwm?-[a-z0-9]{3,8}$/.test(m.room)){const old=c.room;c.room=m.room;c.presence={};if(old)roomUpdate(old);ok(true);return roomUpdate(m.room)}
  if(m.op==='presence'&&c.room){c.presence=m.value||{};roomUpdate(c.room);return ok(true)}
  if(m.op==='leave'){const old=c.room;c.room=null;if(old)roomUpdate(old);return ok(true)}
  no()});
 c.on('close',()=>{clients.delete(c);if(c.room)roomUpdate(c.room)})});
server.listen(PORT,()=>console.log('Night Ward on port '+PORT+(ADMIN.length<8?' (set ADMIN_KEY, 8+ characters, to enable gifting)':'')));
