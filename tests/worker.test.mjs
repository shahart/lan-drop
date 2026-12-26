import test from "node:test";
import assert from "node:assert/strict";
import { InviteRateLimiter, InviteRoom, default as worker } from "../cloudflare/worker.js";

function roomHarness(){
  const store=new Map();
  const room=new InviteRoom({storage:{get:async key=>store.get(key),put:async(key,value)=>store.set(key,value),delete:async key=>store.delete(key),setAlarm:async()=>{}}});
  const call=async(path,{method="GET",body,session="",code=""}={})=>{
    const headers=new Headers();if(session)headers.set("x-room-session",session);if(code)headers.set("x-room-code",code);
    if(body!==undefined)headers.set("content-type","application/json");
    const response=await room.fetch(new Request("https://room"+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}));
    return{status:response.status,data:await response.json()};
  };
  return{call,store,room};
}

test("invite room issues scoped sessions, enforces two members, and carries signaling only",async()=>{
  const {call}=roomHarness();
  const first=await call("/create",{method:"POST",body:{code:"ABCDEFGHJKLMNPQRSTUVWXYZ234567",id:"device-one-123",name:"Desktop"}});
  assert.equal(first.status,200);assert.equal(first.data.code,"ABCDEFGHJKLMNPQRSTUVWXYZ234567");
  const second=await call("/join",{method:"POST",body:{code:first.data.code,id:"device-two-123",name:"Phone"},code:first.data.code});
  assert.equal(second.status,200);
  const duplicate=await call("/join",{method:"POST",body:{id:"device-one-123",name:"Spoof"},code:first.data.code});
  assert.equal(duplicate.status,409);
  const third=await call("/join",{method:"POST",body:{id:"device-three-12",name:"Third"},code:first.data.code});
  assert.equal(third.status,409);
  const unauthorized=await call("/api/poll?id=device-one-123");assert.equal(unauthorized.status,403);
  await call("/api/register",{method:"POST",session:first.data.session,body:{id:"device-one-123",name:"Desktop"}});
  await call("/api/register",{method:"POST",session:second.data.session,body:{id:"device-two-123",name:"Phone"}});
  const signal=await call("/api/signal",{method:"POST",session:first.data.session,body:{from:"device-one-123",to:"device-two-123",message:{type:"offer",description:{type:"offer",sdp:"test"}}}});
  assert.equal(signal.status,200);
  const poll=await call("/api/poll?id=device-two-123",{session:second.data.session});
  assert.equal(poll.data.messages.length,1);assert.equal(poll.data.messages[0].message.type,"offer");
  const oversized=await call("/api/signal",{method:"POST",session:first.data.session,body:{to:"device-two-123",message:{type:"offer",sdp:"x".repeat(65_000)}}});
  assert.equal(oversized.status,400);
});

test("invite room alarm deletes expired presence and signaling storage",async()=>{
  const {call,store,room}=roomHarness();
  await call("/create",{method:"POST",body:{code:"ABCDEFGHJKLMNPQRSTUVWXYZ23",id:"device-one-123",name:"Desktop"}});
  const saved=store.get("room");saved.createdAt=0;store.set("room",saved);
  await room.alarm();
  assert.equal(store.has("room"),false);
});

test("Worker enables hosted config and serves static assets through the binding",async()=>{
  const config=await worker.fetch(new Request("https://drop.example/cloud-config.js"),{ASSETS:{fetch:()=>new Response("asset")}});
  assert.match(await config.text(),/__LANDROP_HOSTED__ = true/);
  let staticRequested=false,assetPath="";
  const asset=await worker.fetch(new Request("https://drop.example/"),{ASSETS:{fetch:request=>{staticRequested=true;assetPath=new URL(request.url).pathname;return new Response("index")}}});
  assert.equal(await asset.text(),"index");assert.equal(staticRequested,true);assert.equal(assetPath,"/");assert.equal(asset.headers.get("cache-control"),"no-store, no-cache, must-revalidate, max-age=0");
});

test("invite creation and join attempts have separate per-IP limits",async()=>{
  const store=new Map();let alarmAt=0;
  const limiter=new InviteRateLimiter({storage:{get:async key=>store.get(key),put:async(key,value)=>store.set(key,value),delete:async key=>store.delete(key),setAlarm:async value=>{alarmAt=value;}}});
  const call=action=>limiter.fetch(new Request(`https://rate-limit/check?action=${action}`));
  for(let i=0;i<20;i++)assert.equal((await call("join")).status,204);
  assert.ok(alarmAt>Date.now());
  const blockedJoin=await call("join");
  assert.equal(blockedJoin.status,429);
  assert.ok(Number(blockedJoin.headers.get("retry-after"))>0);
  store.delete("bucket");
  for(let i=0;i<10;i++)assert.equal((await call("create")).status,204);
  assert.equal((await call("create")).status,429);
  store.set("bucket",{windowStart:0,windowMs:1,count:1});
  await limiter.alarm();
  assert.equal(store.has("bucket"),false);
});

test("Worker rate-limits room joins before looking up the room",async()=>{
  let limiterName="",roomLookup=false;
  const env={
    LIMITS:{idFromName:name=>(limiterName=name),get:()=>({fetch:async()=>new Response(JSON.stringify({error:"Too many invite attempts."}),{status:429,headers:{"retry-after":"120"}})})},
    ROOMS:{idFromName:()=>{roomLookup=true;return"room";},get:()=>({fetch:async()=>new Response("unexpected")})}
  };
  const response=await worker.fetch(new Request("https://drop.example/api/room/join",{method:"POST",headers:{"content-type":"application/json","cf-connecting-ip":"203.0.113.8"},body:JSON.stringify({code:"ABCDEFG",id:"device-one-123"})}),env);
  assert.equal(response.status,429);
  assert.equal(response.headers.get("retry-after"),"120");
  assert.equal(limiterName,"join:203.0.113.8");
  assert.equal(roomLookup,false);
});
