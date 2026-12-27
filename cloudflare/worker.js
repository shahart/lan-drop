const DEVICE_TTL=20_000;
const MESSAGE_TTL=60_000;
const MAX_QUEUE=100;
const RATE_LIMITS={register:{max:30,windowMs:60_000},signal:{max:120,windowMs:60_000}};

function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});}
async function uncachedAsset(request,env){
  const response=await env.ASSETS.fetch(request),headers=new Headers(response.headers);
  headers.set("cache-control","no-store, no-cache, must-revalidate, max-age=0");headers.set("pragma","no-cache");headers.set("expires","0");
  return new Response(response.body,{status:response.status,headers});
}
function randomToken(){return [...crypto.getRandomValues(new Uint8Array(24))].map(x=>x.toString(16).padStart(2,"0")).join("");}
async function readJson(request){const text=await request.text();if(text.length>128_000)throw new Error("Request too large");return JSON.parse(text||"{}");}

export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname==="/")return uncachedAsset(request,env);
    if(url.pathname==="/cloud-config.js")return new Response(`window.__LANDROP_HOSTED__ = true; window.__LANDROP_GA_ID__ = ${JSON.stringify(env.GA_MEASUREMENT_ID||"")};`,{headers:{"content-type":"text/javascript; charset=utf-8","cache-control":"no-store"}});
    if(!url.pathname.startsWith("/api/"))return uncachedAsset(request,env);
    if(request.method==="GET"&&url.pathname==="/api/health")return json({ok:true,mode:"cloudflare"});
    if(!["/api/register","/api/poll","/api/signal","/api/leave"].includes(url.pathname))return json({error:"Not found."},404);
    const ip=request.headers.get("cf-connecting-ip");
    if(!ip)return json({error:"Could not determine the connecting IP."},400);
    try{
      const rateAction=url.pathname==="/api/register"?"register":url.pathname==="/api/signal"?"signal":null;
      if(rateAction){
        const limiter=env.LIMITS.get(env.LIMITS.idFromName(`${rateAction}:${ip}`));
        const result=await limiter.fetch(`https://rate-limit/check?action=${rateAction}`);
        if(!result.ok)return result.status===429?result:json({error:"Could not check request limits. Retry shortly."},503);
      }
      const body=request.method==="POST"?await readJson(request):{};
      const stub=env.ROOMS.get(env.ROOMS.idFromName(ip));
      const headers=new Headers({"content-type":"application/json"});
      const session=request.headers.get("x-device-session")||String(body.session||"");
      if(session)headers.set("x-device-session",session);
      return stub.fetch(new Request(`https://presence${url.pathname}${url.search}`,{method:request.method,headers,body:request.method==="GET"?undefined:JSON.stringify(body)}));
    }catch(error){return json({error:error.message||"Invalid request."},400);}
  }
};

// Keep this class name and namespace binding: deployed Durable Object identity is
// intentionally reused while its stored value changes from a room to a registry.
export class InviteRoom {
  constructor(state){this.state=state;this.queue=Promise.resolve();}
  fetch(request){const run=()=>this.route(request);const pending=this.queue.then(run,run);this.queue=pending.catch(()=>{});return pending;}
  async read(){return await this.state.storage.get("registry")||{devices:[],messages:{}};}
  async write(registry){await this.state.storage.put("registry",registry);}
  cleanName(value){return String(value||"Device").trim().slice(0,40)||"Device";}
  validId(id){return /^[a-zA-Z0-9-]{8,80}$/.test(id);}
  prune(registry,now){
    registry.devices=registry.devices.filter(device=>now-device.lastSeen<DEVICE_TTL);
    const active=new Set(registry.devices.map(device=>device.id));
    for(const id of Object.keys(registry.messages)){
      if(!active.has(id)){delete registry.messages[id];continue;}
      registry.messages[id]=registry.messages[id].filter(entry=>now-entry.queuedAt<MESSAGE_TTL).slice(-MAX_QUEUE);
    }
  }
  async route(request){
    const url=new URL(request.url),now=Date.now(),registry=await this.read();this.prune(registry,now);
    if(request.method==="POST"&&url.pathname==="/api/register"){
      const body=await readJson(request),id=String(body.id||"");
      if(!this.validId(id))return json({error:"Invalid device id."},400);
      let current=registry.devices.find(device=>device.id===id),session=request.headers.get("x-device-session")||"";
      if(current&&current.session!==session)return json({error:"This device ID is already active. Reload to create a new session."},409);
      if(!current){current={id,session:randomToken(),name:this.cleanName(body.name),build:String(body.build||"unknown").slice(0,80),lastSeen:now};registry.devices.push(current);registry.messages[id]=[];}
      else{current.name=this.cleanName(body.name);current.build=String(body.build||current.build||"unknown").slice(0,80);current.lastSeen=now;}
      await this.write(registry);await this.state.storage.setAlarm(now+DEVICE_TTL);
      return json({ok:true,session:current.session});
    }
    const session=request.headers.get("x-device-session")||"";
    const current=registry.devices.find(device=>device.session===session);
    if(!current)return json({error:"Device session is invalid or expired. Register again."},403);
    if(request.method==="GET"&&url.pathname==="/api/poll"){
      current.lastSeen=now;const messages=(registry.messages[current.id]||[]).splice(0,MAX_QUEUE);
      const peers=registry.devices.filter(device=>device.id!==current.id).map(({id,name,lastSeen})=>({id,name,lastSeen}));
      await this.write(registry);await this.state.storage.setAlarm(now+DEVICE_TTL);return json({peers,messages:messages.map(({from,message})=>({from,message}))});
    }
    if(request.method==="POST"&&url.pathname==="/api/signal"){
      const body=await readJson(request),to=registry.devices.find(device=>device.id===String(body.to||""));
      if(!to)return json({error:"Device is no longer online."},404);
      if(!body.message||typeof body.message!=="object"||JSON.stringify(body.message).length>64_000)return json({error:"Invalid signaling message."},400);
      const inbox=registry.messages[to.id]||[];if(inbox.length>=MAX_QUEUE)return json({error:"Too many pending messages."},429);
      inbox.push({from:{id:current.id,name:current.name},message:body.message,queuedAt:now});registry.messages[to.id]=inbox;await this.write(registry);return json({ok:true});
    }
    if(request.method==="POST"&&url.pathname==="/api/leave"){
      registry.devices=registry.devices.filter(device=>device.id!==current.id);delete registry.messages[current.id];await this.write(registry);return json({ok:true});
    }
    return json({error:"Not found."},404);
  }
  async alarm(){
    const registry=await this.read(),now=Date.now();this.prune(registry,now);await this.write(registry);
    const next=Math.min(...registry.devices.map(device=>device.lastSeen+DEVICE_TTL),Infinity);
    if(Number.isFinite(next))await this.state.storage.setAlarm(next);
    else await this.state.storage.delete("registry");
  }
}

export class InviteRateLimiter {
  constructor(state){this.state=state;this.queue=Promise.resolve();}
  fetch(request){const run=()=>this.check(request);const pending=this.queue.then(run,run);this.queue=pending.catch(()=>{});return pending;}
  async check(request){
    const action=new URL(request.url).searchParams.get("action"),limit=RATE_LIMITS[action];
    if(!limit)return json({error:"Invalid rate-limit action."},400);
    const now=Date.now(),windowStart=Math.floor(now/limit.windowMs)*limit.windowMs,key=`bucket:${action}`;
    const bucket=await this.state.storage.get(key),sameWindow=bucket?.windowStart===windowStart,count=sameWindow?bucket.count:0;
    if(count>=limit.max){const retryAfter=Math.max(1,Math.ceil((windowStart+limit.windowMs-now)/1000));return new Response(JSON.stringify({error:"Too many requests. Wait before trying again."}),{status:429,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","retry-after":String(retryAfter)}});}
    await this.state.storage.put(key,{windowStart,count:count+1,windowMs:limit.windowMs});
    if(!sameWindow)await this.state.storage.setAlarm(windowStart+limit.windowMs);
    return new Response(null,{status:204});
  }
  alarm(){
    const run=async()=>{for(const action of Object.keys(RATE_LIMITS)){const key=`bucket:${action}`,bucket=await this.state.storage.get(key);if(!bucket)continue;const expiresAt=bucket.windowStart+bucket.windowMs;if(Date.now()>=expiresAt)await this.state.storage.delete(key);else await this.state.storage.setAlarm(expiresAt);}};
    const pending=this.queue.then(run,run);this.queue=pending.catch(()=>{});return pending;
  }
}
