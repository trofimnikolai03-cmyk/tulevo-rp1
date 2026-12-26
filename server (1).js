// Сервер «Город RP» (TULEVO RP). Запуск: node server.js (библиотеки не нужны)
const http=require('http'),crypto=require('crypto'),fs=require('fs'),path=require('path');
const PORT=process.env.PORT||3000,MAX=32;
const DMG={fist:[20,400,3.5],deagle:[50,400,80],ak:[28,100,80],m4:[24,80,80],rpg:[220,1500,200]}; // урон, пауза мс, дальность
const players=new Map();let nextId=1;
const srv=http.createServer((req,res)=>{
 fs.readFile(path.join(__dirname,'index.html'),(err,data)=>{
  res.writeHead(200,{'content-type':(err?'text/plain':'text/html')+'; charset=utf-8'});
  res.end(err?'Сервер работает. Положи игру рядом под именем index.html':data)})});
function frame(op,data){const b=Buffer.from(data),n=b.length;let h;
 if(n<126)h=Buffer.from([128|op,n]);else if(n<65536){h=Buffer.from([128|op,126,0,0]);h.writeUInt16BE(n,2)}
 else{h=Buffer.alloc(10);h[0]=128|op;h[1]=127;h.writeBigUInt64BE(BigInt(n),2)}
 return Buffer.concat([h,b])}
const send=(p,o)=>{if(!p.sock.destroyed)p.sock.write(frame(1,JSON.stringify(o)))};
const all=(o,skip)=>{for(const p of players.values())if(p!==skip)send(p,o)};
const num=(v,a,b)=>Number.isFinite(+v)?Math.max(a,Math.min(b,+v)):0;
const pub=p=>({id:p.id,n:p.n,look:p.look});
const hp=(p,dead)=>send(p,{t:'hp',hp:Math.round(p.hp),ar:Math.round(p.ar),dead});
function look(l={}){const col=v=>/^#[0-9a-f]{6}$/i.test(v)?v:Number.isInteger(v)?v&0xffffff:0x2b4575;
 return{shirt:col(l.shirt),pants:col(l.pants),skin:col(l.skin),hair:+l.hair||0,fem:+l.fem||0}}
function onMsg(p,m){
 if(m.t=='j'){if(p.id||players.size>=MAX)return p.sock.end();p.id=nextId++;p.n=String(m.n||'').replace(/[<>]/g,'').slice(0,25)||'Игрок '+p.id;p.look=look(m.look);
  send(p,{t:'hi',id:p.id,players:[...players.values()].map(pub)});all({t:'in',p:pub(p)});players.set(p.id,p);return}
 if(!p.id)return;
 if(m.t=='s'){p.x=num(m.x,-130,130);p.z=num(m.z,-160,240);p.r=num(m.r,-1e4,1e4);p.w=DMG[m.w]?m.w:'fist';
  p.c=typeof m.c=='number'||m.c=='cop'?m.c:0}
 if(m.t=='f'&&Array.isArray(m.v)&&m.v.length==6)all({t:'f',v:m.v.map(v=>num(v,-500,500))},p);
 if(m.t=='c'){const s=String(m.m||'').trim().slice(0,120);if(s)all({t:'c',m:p.n+': '+s})}
 if(m.t=='heal'){if(m.a==1)p.ar=Math.min(100,p.ar+50);else p.hp=m.a==2?100:Math.min(100,p.hp+50);hp(p)}
 if(m.t=='h'){const q=players.get(+m.id),[d,cd,range]=DMG[p.w],now=Date.now();
  if(!q||q===p||Math.hypot(p.x-q.x,p.z-q.z)>range)return;
  // гранатомёт задевает нескольких одним взрывом, поэтому пауза считается отдельно для каждой цели
  const key=p.w=='rpg'?q.id:0;if(now-(p.last[key]||0)<cd*.8)return;p.last[key]=now;
  const a=Math.min(q.ar,d*.7);q.ar-=a;q.hp-=d-a;const dead=q.hp<=0;
  if(dead){q.hp=100;q.ar=0;q.x=0;q.z=-25;all({t:'c',m:p.n+' убил '+q.n})}
  hp(q,dead)}}
srv.on('upgrade',(req,sock)=>{const key=req.headers['sec-websocket-key'];if(!key)return sock.destroy();
 sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+
  crypto.createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');
 const p={sock,id:0,x:0,z:-25,r:0,c:0,w:'fist',hp:100,ar:0,last:{},seen:Date.now()};let buf=Buffer.alloc(0);
 sock.on('data',d=>{buf=Buffer.concat([buf,d]);p.seen=Date.now();
  while(buf.length>=2){const op=buf[0]&15;let n=buf[1]&127,o=2;
   if(n==126){if(buf.length<4)return;n=buf.readUInt16BE(2);o=4}
   if(n==127||n>8192||!(buf[1]&128))return sock.destroy();
   if(buf.length<o+4+n)return;
   const mask=buf.subarray(o,o+4),data=Buffer.from(buf.subarray(o+4,o+4+n));for(let i=0;i<n;i++)data[i]^=mask[i%4];
   buf=buf.subarray(o+4+n);
   if(op==8)return sock.end(frame(8,''));
   if(op==9)sock.write(frame(10,data));
   if(op==1){try{onMsg(p,JSON.parse(data))}catch(e){}}}});
 p.bye=()=>{clearTimeout(p.t);if(p.id&&players.delete(p.id))all({t:'out',id:p.id})};
 sock.on('close',p.bye);sock.on('end',()=>{p.bye();sock.end()});sock.on('error',()=>sock.destroy())});
setInterval(()=>{for(const p of players.values()){if(Date.now()-p.seen>30000){p.sock.destroy();continue}
 send(p,{t:'w',p:[...players.values()].filter(q=>q!==p).map(q=>[q.id,q.x,q.z,q.r,q.c])})}},100);
srv.listen(PORT,()=>console.log('Город RP: порт '+PORT));
