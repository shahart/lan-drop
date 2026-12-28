import test from "node:test";
import assert from "node:assert/strict";
import { InviteRateLimiter, InviteRoom, default as worker } from "../cloudflare/worker.js";

function roomHarness(){
  const store=new Map();
  const room=new InviteRoom({storage:{get:async key=>store.get(key),put:async(key,value)=>store.set(key,value),delete:async key=>store.delete(key),setAlarm:async()=>{}}});
  const call=async(path,{method="GET",body,session=""}={})=>{
    const headers=new Headers();if(session)headers.set("x-device-session",session);
    const response=await room.fetch(new Request("https://presence"+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}));
    return{status:response.status,data:await response.json()};
  };
  return{call,store,room};
}

test("IP registry issues authenticated sessions and relays signaling between discovered devices",async()=>{
  const {call}=roomHarness();
  const first=await call("/api/register",{method:"POST",body:{id:"device-one-123",name:"Desktop",build:"test"}});
  const second=await call("/api/register",{method:"POST",body:{id:"device-two-123",name:"Phone"}});
  assert.equal(first.status,200);assert.ok(first.data.session);assert.notEqual(first.data.session,second.data.session);
  assert.equal((await call("/api/poll")).status,403);
  const visible=await call("/api/poll",{session:first.data.session});
  assert.deepEqual(visible.data.peers.map(peer=>peer.id),["device-two-123"]);
  const signal=await call("/api/signal",{method:"POST",session:first.data.session,body:{to:"device-two-123",message:{type:"offer",description:{type:"offer",sdp:"test"}}}});
  assert.equal(signal.status,200);
  const received=await call("/api/poll",{session:second.data.session});
  assert.equal(received.data.messages.length,1);assert.equal(received.data.messages[0].message.type,"offer");
  assert.equal(received.data.messages[0].from.name,"Desktop");
  const oversized=await call("/api/signal",{method:"POST",session:first.data.session,body:{to:"device-two-123",message:{type:"offer",sdp:"x".repeat(65_000)}}});
  assert.equal(oversized.status,400);
});

test("registered device can update its name with its existing session",async()=>{
  const {call}=roomHarness();
  const first=await call("/api/register",{method:"POST",body:{id:"device-one-123",name:"Desktop",build:"test"}});
  const second=await call("/api/register",{method:"POST",body:{id:"device-two-123",name:"Phone"}});
  const update=await call("/api/register",{method:"POST",session:first.data.session,body:{id:"device-one-123",name:"Renamed Desktop",build:"test"}});
  assert.equal(update.status,200);
  const visible=await call("/api/poll",{session:second.data.session});
  assert.equal(visible.data.peers.find(peer=>peer.id==="device-one-123").name,"Renamed Desktop");
  const rejected=await call("/api/register",{method:"POST",session:"wrong-session",body:{id:"device-one-123",name:"Spoofed name"}});
  assert.equal(rejected.status,409);
  const stillVisible=await call("/api/poll",{session:second.data.session});
  assert.equal(stillVisible.data.peers.find(peer=>peer.id==="device-one-123").name,"Renamed Desktop");
});

test("presence expires after twenty seconds and leave unregisters the session",async()=>{
  const {call,store,room}=roomHarness();
  const first=await call("/api/register",{method:"POST",body:{id:"device-one-123",name:"Desktop"}});
  const second=await call("/api/register",{method:"POST",body:{id:"device-two-123",name:"Phone"}});
  const registry=store.get("registry");registry.devices.find(device=>device.id==="device-two-123").lastSeen=Date.now()-21_000;store.set("registry",registry);
  const poll=await call("/api/poll",{session:first.data.session});assert.equal(poll.data.peers.length,0);
  await call("/api/leave",{method:"POST",session:first.data.session});
  assert.equal((await call("/api/poll",{session:first.data.session})).status,403);
  await room.alarm();
  assert.equal(store.has("registry"),false);
});

test("different connecting IPs use separate registries",async()=>{
  const lookups=[];
  const env={ROOMS:{idFromName:name=>(lookups.push(name),name),get:id=>({fetch:async request=>new Response(JSON.stringify({id,route:new URL(request.url).pathname}),{headers:{"content-type":"application/json"}})})},LIMITS:{idFromName:name=>name,get:()=>({fetch:async()=>new Response(null,{status:204})})}};
  for(const ip of ["203.0.113.1","203.0.113.2"])await worker.fetch(new Request("https://drop.example/api/register",{method:"POST",headers:{"cf-connecting-ip":ip,"content-type":"application/json"},body:JSON.stringify({id:"device-one-123",name:"Device"})}),env);
  assert.deepEqual(lookups,["203.0.113.1","203.0.113.2"]);
});

test("Worker enables hosted config and serves static assets through the binding",async()=>{
  const config=await worker.fetch(new Request("https://drop.example/cloud-config.js"),{ASSETS:{fetch:()=>new Response("asset")}});
  assert.match(await config.text(),/__LANDROP_HOSTED__ = true/);
  let staticRequested=false,assetPath="";
  const asset=await worker.fetch(new Request("https://drop.example/"),{ASSETS:{fetch:request=>{staticRequested=true;assetPath=new URL(request.url).pathname;return new Response("index")}}});
  assert.equal(await asset.text(),"index");assert.equal(staticRequested,true);assert.equal(assetPath,"/");assert.equal(asset.headers.get("cache-control"),"no-store, no-cache, must-revalidate, max-age=0");
});

test("registration and signaling have separate per-IP rate limits",async()=>{
  const store=new Map();let alarmAt=0;
  const limiter=new InviteRateLimiter({storage:{get:async key=>store.get(key),put:async(key,value)=>store.set(key,value),delete:async key=>store.delete(key),setAlarm:async value=>{alarmAt=value;}}});
  const call=action=>limiter.fetch(new Request(`https://rate-limit/check?action=${action}`));
  for(let i=0;i<30;i++)assert.equal((await call("register")).status,204);
  assert.ok(alarmAt>Date.now());assert.equal((await call("register")).status,429);
  for(let i=0;i<120;i++)assert.equal((await call("signal")).status,204);
  assert.equal((await call("signal")).status,429);
  await limiter.alarm();
});

test("Worker rate-limits registration before routing by observed public IP",async()=>{
  let limiterName="",roomLookup=false;
  const env={LIMITS:{idFromName:name=>(limiterName=name),get:()=>({fetch:async()=>new Response(JSON.stringify({error:"Too many requests."}),{status:429,headers:{"retry-after":"120"}})})},ROOMS:{idFromName:()=>{roomLookup=true;return"registry";},get:()=>({fetch:async()=>new Response("unexpected")})}};
  const response=await worker.fetch(new Request("https://drop.example/api/register",{method:"POST",headers:{"content-type":"application/json","cf-connecting-ip":"203.0.113.8"},body:JSON.stringify({id:"device-one-123"})}),env);
  assert.equal(response.status,429);assert.equal(response.headers.get("retry-after"),"120");assert.equal(limiterName,"register:203.0.113.8");assert.equal(roomLookup,false);
});
