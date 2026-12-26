const CODE_ALPHABET="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_MAX_AGE=40*60*1000;
const PEER_TTL=120_000;

function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});}
async function uncachedAsset(request,env){
  const response=await env.ASSETS.fetch(request),headers=new Headers(response.headers);
  headers.set("cache-control","no-store, no-cache, must-revalidate, max-age=0");
  headers.set("pragma","no-cache");headers.set("expires","0");
  return new Response(response.body,{status:response.status,headers});
}
function randomCode(){const bytes=crypto.getRandomValues(new Uint8Array(7));return [...bytes].map(x=>CODE_ALPHABET[x%CODE_ALPHABET.length]).join("");}
function randomToken(){return [...crypto.getRandomValues(new Uint8Array(24))].map(x=>x.toString(16).padStart(2,"0")).join("");}
async function readJson(request){const text=await request.text();if(text.length>128_000)throw new Error("Request too large");return JSON.parse(text||"{}");}

const RATE_LIMITS={create:{max:10,windowMs:60*60*1000},join:{max:20,windowMs:10*60*1000}};

export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname==="/")return uncachedAsset(request,env);
    if(url.pathname==="/cloud-config.js")return new Response(`window.__LANDROP_HOSTED__ = true; window.__LANDROP_GA_ID__ = ${JSON.stringify(env.GA_MEASUREMENT_ID||"")};`,{headers:{"content-type":"text/javascript; charset=utf-8","cache-control":"no-store"}});
    if(!url.pathname.startsWith("/api/"))return uncachedAsset(request,env);
    if(request.method==="GET"&&url.pathname==="/api/health")return json({ok:true,mode:"cloudflare"});
    const rateAction=request.method==="POST"&&url.pathname==="/api/room/create"?"create":request.method==="POST"&&url.pathname==="/api/room/join"?"join":null;
    if(rateAction){
      try{
        const ip=request.headers.get("cf-connecting-ip")||"unknown";
        const limiter=env.LIMITS.get(env.LIMITS.idFromName(`${rateAction}:${ip}`));
        const result=await limiter.fetch(`https://rate-limit/check?action=${rateAction}`);
        if(!result.ok)return result.status===429?result:json({error:"Could not check invite limits. Retry shortly."},503);
      }catch{return json({error:"Could not check invite limits. Retry shortly."},503);}
    }
    try{
      const body=request.method==="POST"?await readJson(request):{};
      let code=request.headers.get("x-room-code")||String(body.code||body.roomCode||"");
      if(url.pathname==="/api/room/create"){
        for(let attempt=0;attempt<4;attempt++){
          code=randomCode();
          const stub=env.ROOMS.get(env.ROOMS.idFromName(code));
          const response=await stub.fetch("https://room/create",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...body,code})});
          if(response.status!==409)return response;
        }
        return json({error:"Could not allocate an invite. Try again."},503);
      }
      if(!/^[A-HJ-NP-Z2-9]{7}$/.test(code))return json({error:"Invalid invite code."},400);
      const stub=env.ROOMS.get(env.ROOMS.idFromName(code));
      if(url.pathname==="/api/room/join")return stub.fetch("https://room/join",{method:"POST",headers:{"content-type":"application/json","x-room-code":code},body:JSON.stringify({...body,code})});
      const session=request.headers.get("x-room-session")||String(body.session||"");
      if(!session)return json({error:"Join an invite room first."},403);
      const headers=new Headers(request.headers);headers.set("x-room-session",session);
      return stub.fetch(new Request("https://room"+url.pathname+url.search,{method:request.method,headers,body:request.method==="GET"?undefined:JSON.stringify(body)}));
    }catch(error){return json({error:error.message||"Invalid request."},400);}
  }
};

export class InviteRoom {
  constructor(state){this.state=state;this.queue=Promise.resolve();}
  fetch(request){const run=()=>this.route(request);const pending=this.queue.then(run,run);this.queue=pending.catch(()=>{});return pending;}
  async read(){return await this.state.storage.get("room")||null;}
  async write(room){await this.state.storage.put("room",room);}
  async route(request){
    const url=new URL(request.url),now=Date.now();
    if(url.pathname==="/create"){
      if(await this.read())return json({error:"Invite collision."},409);
      const body=await readJson(request),peer=this.newPeer(body),session=randomToken();
      await this.write({createdAt:now,peers:[{...peer,session}],removed:[],messages:{[peer.id]:[]}});
      await this.state.storage.setAlarm(now+ROOM_MAX_AGE);
      return json({code:body.code||"",session});
    }
    let room=await this.read();
    if(!room||now-room.createdAt>=ROOM_MAX_AGE)return json({error:"This invite has expired. Create a new room."},404);
    const session=request.headers.get("x-room-session")||"";
    const current=room.peers.find(peer=>peer.session===session);
    if(url.pathname==="/join"){
      const body=await readJson(request),id=String(body.id||"");
      room.peers=room.peers.filter(peer=>now-peer.lastSeen<PEER_TTL);
      if(room.peers.some(peer=>peer.id===id))return json({error:"This device already joined. Return to its open LAN Drop page."},409);
      if(room.peers.length>=2)return json({error:"This room already has two active devices."},409);
      const peer=this.newPeer(body),nextSession=randomToken();room.peers.push({...peer,session:nextSession});room.messages[peer.id]=[];await this.write(room);
      return json({code:request.headers.get("x-room-code")||"",session:nextSession});
    }
    if(!current)return json({error:"Room session is invalid or expired. Join the invite again."},403);
    if(request.method==="POST"&&url.pathname==="/api/register"){
      const body=await readJson(request);current.name=this.cleanName(body.name);current.lastSeen=now;await this.write(room);return json({ok:true});
    }
    if(request.method==="GET"&&url.pathname==="/api/poll"){
      current.lastSeen=now;const messages=(room.messages[current.id]||[]).splice(0,100);await this.write(room);
      return json({peers:room.peers.filter(peer=>peer.id!==current.id&&now-peer.lastSeen<PEER_TTL).map(({id,name,lastSeen})=>({id,name,lastSeen})),messages});
    }
    if(request.method==="POST"&&url.pathname==="/api/signal"){
      const body=await readJson(request),to=room.peers.find(peer=>peer.id===String(body.to||""));
      if(!to||now-to.lastSeen>=PEER_TTL)return json({error:"Device is no longer online."},404);
      if(!body.message||typeof body.message!=="object"||JSON.stringify(body.message).length>64_000)return json({error:"Invalid signaling message."},400);
      const inbox=room.messages[to.id]||[];if(inbox.length>=200)return json({error:"Too many pending messages."},429);
      inbox.push({from:{id:current.id,name:current.name},message:body.message});room.messages[to.id]=inbox;await this.write(room);return json({ok:true});
    }
    if(request.method==="POST"&&url.pathname==="/api/remove"){
      const body=await readJson(request),target=String(body.targetId||"");if(!room.peers.some(peer=>peer.id===target&&peer.id!==current.id))return json({error:"Device is no longer online."},404);
      room.peers=room.peers.filter(peer=>peer.id!==target);delete room.messages[target];room.removed.push(target);await this.write(room);return json({ok:true});
    }
    if(request.method==="POST"&&url.pathname==="/api/event")return json({ok:true});
    if(request.method==="POST"&&url.pathname==="/api/leave"){
      room.peers=room.peers.filter(peer=>peer.id!==current.id);delete room.messages[current.id];await this.write(room);return json({ok:true});
    }
    return json({error:"Not found."},404);
  }
  async alarm(){
    const room=await this.read();
    if(room&&Date.now()-room.createdAt>=ROOM_MAX_AGE)await this.state.storage.delete("room");
    else if(room)await this.state.storage.setAlarm(room.createdAt+ROOM_MAX_AGE);
  }
  newPeer(body){const id=String(body.id||"");if(!/^[a-zA-Z0-9-]{8,80}$/.test(id))throw new Error("Invalid device id.");return{id,name:this.cleanName(body.name),lastSeen:Date.now()};}
  cleanName(value){return String(value||"Device").trim().slice(0,40)||"Device";}
}

export class InviteRateLimiter {
  constructor(state){this.state=state;this.queue=Promise.resolve();}
  fetch(request){const run=()=>this.check(request);const pending=this.queue.then(run,run);this.queue=pending.catch(()=>{});return pending;}
  async check(request){
    const action=new URL(request.url).searchParams.get("action"),limit=RATE_LIMITS[action];
    if(!limit)return json({error:"Invalid rate-limit action."},400);
    const now=Date.now(),windowStart=Math.floor(now/limit.windowMs)*limit.windowMs,key="bucket";
    const bucket=await this.state.storage.get(key),sameWindow=bucket?.windowStart===windowStart;
    const count=sameWindow?bucket.count:0;
    if(count>=limit.max){
      const retryAfter=Math.max(1,Math.ceil((windowStart+limit.windowMs-now)/1000));
      return new Response(JSON.stringify({error:"Too many invite attempts. Wait before trying again."}),{status:429,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","retry-after":String(retryAfter)}});
    }
    await this.state.storage.put(key,{windowStart,count:count+1,windowMs:limit.windowMs});
    if(!sameWindow)await this.state.storage.setAlarm(windowStart+limit.windowMs);
    return new Response(null,{status:204});
  }
  alarm(){
    const run=async()=>{
      const bucket=await this.state.storage.get("bucket");
      if(!bucket)return;
      const expiresAt=bucket.windowStart+bucket.windowMs;
      if(Date.now()>=expiresAt)await this.state.storage.delete("bucket");
      else await this.state.storage.setAlarm(expiresAt);
    };
    const pending=this.queue.then(run,run);this.queue=pending.catch(()=>{});return pending;
  }
}
