import { createReceiveSink, getReceiveCapability, MAX_BUFFERED_RECEIVE_BYTES, safeFilename } from "./transfer-storage.js?v=0.8.0";
import { createTransferMeter, formatBytes, formatTransferProgress } from "./transfer-metrics.js";
import { isPeerTransferReady } from "./connection-state.js";
import { createTransferDecisionWaiter } from "./transfer-protocol.js";
import { createId } from "./identity.js";
import qrcode from "./vendor/qrcode-generator.mjs";

(() => {
  "use strict";
  const BUILD_ID = "0.8.0";
  const $ = id => document.getElementById(id);
  const deviceId = createId();
  const hostedMode = window.__LANDROP_HOSTED__ === true;
  let hostedRoom = "", hostedSession = "";
  function detectBrowserDeviceName() {
    const ua = navigator.userAgent || "";
    const platform = navigator.userAgentData?.platform || navigator.platform || "";
    let browser = "Browser";
    if (/EdgA?\/|EdgiOS\//.test(ua)) browser = "Edge";
    else if (/OPR\/|Opera/.test(ua)) browser = "Opera";
    else if (/SamsungBrowser\//.test(ua)) browser = "Samsung Internet";
    else if (/Firefox\/|FxiOS\//.test(ua)) browser = "Firefox";
    else if (/CriOS\//.test(ua)) browser = "Chrome";
    else if (/Chrome\/|Chromium\//.test(ua) || navigator.userAgentData?.brands?.some(b => /Chrom(e|ium)/i.test(b.brand))) browser = "Chrome";
    else if (/Safari\//.test(ua)) browser = "Safari";

    let os = "";
    if (/Android/i.test(ua) || /Android/i.test(platform)) os = "Android";
    else if (/iPhone|iPad|iPod/i.test(ua) || /iOS/i.test(platform)) os = "iOS";
    else if (/Mac/i.test(platform) || /Macintosh/i.test(ua)) os = "macOS";
    else if (/Win/i.test(platform) || /Windows/i.test(ua)) os = "Windows";
    else if (/Linux/i.test(platform) || /Linux/i.test(ua)) os = "Linux";
    return os ? `${browser} (${os})` : browser;
  }
  function isTargetIOSVersion() {
    const match = navigator.userAgent.match(/OS (\d+)[._](\d+)[._](\d+)/);
    return !!match && match[0].replace("OS ", "").replaceAll("_", ".") === "27.3.1";
  }
  let pc = null, channel = null, remotePeer = null, pendingIncoming = null, activeOutgoing = null, lastOutgoingName = "file";
  let busySending = false, connecting = false, remoteCandidates = [], localCandidates = [], signalingReady = false;
  let disconnectTimer = null, pollTimer = null, pollInFlight = false, pollGeneration = 0, pollController = null;
  let wakeLock = null, wakeLockState = "unsupported", heartbeatTimer = null, heartbeatDeadline = 0, heartbeatMisses = 0;
  let lastVisibilityWarning = 0, notificationPrompted = false;
  const CHUNK = 48 * 1024;
  const ACK_WINDOW = 512 * 1024;
  const readyFiles = [];

  function localize(message) { return window.LAN_DROP_T ? window.LAN_DROP_T(message) : message; }
  function status(message, kind="") { $("connectionStatus").textContent = localize(message); $("connectionStatus").className = "status " + kind; }
  function transfer(message) { $("transferStatus").textContent = localize(message); }
  function requestNotificationsFromGesture() {
    if(notificationPrompted||typeof Notification!=="function"||Notification.permission!=="default")return;
    notificationPrompted=true;
    try{void Notification.requestPermission().then(permission=>{if(permission==="granted")notifyUser("Device notifications enabled.");});}catch{}
  }
  function notifyUser(message, backgroundOnly=false) {
    transfer(message);
    if(backgroundOnly&&document.visibilityState==="hidden"&&typeof Notification==="function"&&Notification.permission==="granted"){
      try{new Notification("LAN Drop",{body:message,tag:"lan-drop-transfer"});}catch{}
    }
  }
  async function api(path, options={}) {
    const headers={ "content-type":"application/json", ...(options.headers || {}) };
    if (hostedMode && hostedRoom && hostedSession) { headers["x-room-code"]=hostedRoom; headers["x-room-session"]=hostedSession; }
    const response = await fetch(path, { ...options, headers });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Server error (${response.status})`);
    return data;
  }
  function logFileEvent(event, file, to) {
    void api("/api/event", {
      method:"POST",
      body:JSON.stringify({ from:deviceId, to, event, name:file.name, size:file.size })
    }).catch(error => console.warn("Could not log transfer event:", error.message));
  }
  function logPickerEvent(event) {
    if (!remotePeer) return;
    void api("/api/event", { method:"POST", body:JSON.stringify({ from:deviceId, to:remotePeer, event }) })
      .catch(error => console.warn("Could not log picker event:", error.message));
  }
  function isTransferReady() {
    return isPeerTransferReady(pc, channel);
  }
  function updatePeer() {
    const open = isTransferReady();
    const peerState = pc?.connectionState || "none";
    const channelState = channel?.readyState || "none";
    $("peerState").textContent = open
      ? (peerState === "disconnected" ? "Connected · recovering" : "Connected")
      : (connecting ? "Connecting…" : "Not connected");
    $("peerState").style.color = open ? "#9ce8c9" : "";
    $("peerState").title = `Peer: ${peerState}; data channel: ${channelState}`;
    const canChoose = open && !busySending && !pendingIncoming && !activeOutgoing;
    $("chooseFiles").setAttribute("aria-disabled", String(!canChoose));
    $("files").disabled = !canChoose;
    $("sendReadiness").textContent = canChoose
      ? "Ready to choose files."
      : activeOutgoing?.interrupted ? "Transfer paused. Reconnect to the same device to resume."
      : busySending ? (activeOutgoing?.meter ? "Sending file to receiver." : "Waiting for receiver approval.")
      : pendingIncoming ? "Approve or reject the incoming file first."
      : (peerState === "failed" || peerState === "closed")
        ? `Connection ${peerState}; reconnect before sending.`
        : `Waiting for the data channel to open (${channelState}; peer ${peerState}).`;
  }
  function renderHostedRoom(code, session) {
    hostedRoom=code; hostedSession=session;
    const invite=new URL(location.href);
    invite.hash="room="+encodeURIComponent(code);
    $("hostedStart").classList.add("hidden");
    $("hostedJoinForm").classList.add("hidden");
    $("hostedInvite").classList.remove("hidden");
    $("roomCodeValue").textContent=code;
    $("roomInviteLink").value=invite.href;
    const qr=qrcode(0,"M"); qr.addData(invite.href); qr.make();
    $("roomQr").innerHTML=qr.createSvgTag({cellSize:5,margin:4,scalable:true});
    $("roomStatus").textContent="Room active. Share the invite with one other device.";
    if (hostedMode) { $("nearbyPanel").classList.remove("hidden"); $("peerHeading").textContent="1. Devices in this invite"; $("discoveryHint").textContent="Only devices that joined this invite room appear here. Check the device name, then select Connect."; void poll(); }
  }
  async function createHostedRoom() {
    try {
      const result=await api("/api/room/create",{method:"POST",body:JSON.stringify({id:deviceId,name:$("deviceName").value.trim()||"My device"})});
      renderHostedRoom(result.code,result.session);
    } catch(error) { $("roomStatus").textContent="Could not create room: "+error.message; $("roomStatus").className="status bad"; $("hostedInvite").classList.remove("hidden"); }
  }
  async function joinHostedRoom(code) {
    try {
      code=String(code||"").trim().toUpperCase();
      const result=await api("/api/room/join",{method:"POST",body:JSON.stringify({code,id:deviceId,name:$("deviceName").value.trim()||"My device"})});
      history.replaceState(null,"",location.pathname+location.search);
      renderHostedRoom(result.code,result.session);
    } catch(error) { $("roomStatus").textContent="Could not join room: "+error.message; $("roomStatus").className="status bad"; $("hostedInvite").classList.remove("hidden"); $("hostedStart").classList.remove("hidden"); $("hostedJoinForm").classList.remove("hidden"); }
  }
  function releasePeerConnection(connection, message) {
    if (!connection || pc !== connection) return;
    clearTimeout(disconnectTimer);
    disconnectTimer = null;
    const oldChannel = channel;
    pc = null;
    channel = null;
    remotePeer = null;
    connecting = false;
    rejectAckWaiters(new Error(message || "Connection closed."));
    if (pendingIncoming?.accepted && pendingIncoming.sink?.truncate) {
      const state = pendingIncoming;
      state.interrupted = true;
      state.writeChain = state.writeChain.then(async () => {
        await state.sink.truncate(state.lastAckBytes);
        state.writtenBytes = state.lastAckBytes;
        state.receivedBytes = state.lastAckBytes;
        state.ackScheduled = false;
        transfer(`Connection interrupted at ${formatBytes(state.lastAckBytes)}. Reconnect to resume.`);
      }).catch(error => failIncoming(state, error, false));
      void releaseWakeLock();
    } else if (pendingIncoming) void failIncoming(pendingIncoming, new Error(message || "Connection closed."), false);
    activeOutgoing?.decisionWaiter?.reject(new Error(message || "Connection closed."));
    try { if (oldChannel && oldChannel.readyState !== "closed") oldChannel.close(); } catch {}
    try { if (connection.connectionState !== "closed") connection.close(); } catch {}
    status(message || "Connection closed.", "bad");
    updatePeer();
    renderPeers();
  }
  function setupChannel(ch) {
    // Temporary diagnostics
    ch.addEventListener("open", () => {
      console.log("[WebRTC] Data channel OPEN");
    });
    ch.addEventListener("error", (event) => {
      console.error("[WebRTC] Data channel ERROR:", event);
    });
    channel = ch; ch.binaryType = "arraybuffer"; ch.bufferedAmountLowThreshold = 256 * 1024;
    ch.onopen = () => {
      connecting = false; heartbeatMisses = 0; startHeartbeat(ch);
      status("Connected. You can send files now.", "good");
      if (activeOutgoing?.interrupted) {
        activeOutgoing.resumeRequested = true;
        busySending = true;
        void acquireWakeLock();
        try { sendJSON({t:"resume-request",id:activeOutgoing.id,name:activeOutgoing.file.name,size:activeOutgoing.size}); }
        catch (error) { activeOutgoing.interrupted = true; busySending = false; transfer("Could not request resume: " + error.message); }
      } else transfer("Ready to send or receive.");
      updatePeer(); renderPeers();
    };
    ch.onclose = () => {
      if (channel !== ch) return;
      if (pc) releasePeerConnection(pc, "Connection closed.");
      else { channel = null; updatePeer(); }
    };
    ch.onerror = () => {
      if (channel === ch) {
        status("Data channel error. Try connecting again.", "bad");
        updatePeer();
      }
    };
    ch.onmessage = event => onMessage(event).catch(error => status("Message error: " + error.message, "bad"));
    updatePeer();
  }
  function startHeartbeat(ch) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(() => {
      if (channel !== ch || ch.readyState !== "open") { clearInterval(heartbeatTimer); return; }
      if(activeOutgoing?.meter&&!activeOutgoing.interrupted&&!activeOutgoing.stallNotified&&!activeOutgoing.lastProgressAt)activeOutgoing.lastProgressAt=Date.now();
      if(activeOutgoing?.meter&&!activeOutgoing.interrupted&&!activeOutgoing.stallNotified&&Date.now()-activeOutgoing.lastProgressAt>15000){activeOutgoing.stallNotified=true;notifyUser(`Transfer progress has stalled at ${formatBytes(activeOutgoing.ackedBytes)}. Checking the peer connection.`);}
      if(pendingIncoming?.accepted&&!pendingIncoming.interrupted&&!pendingIncoming.stallNotified&&!pendingIncoming.lastProgressAt)pendingIncoming.lastProgressAt=Date.now();
      if(pendingIncoming?.accepted&&!pendingIncoming.interrupted&&!pendingIncoming.stallNotified&&Date.now()-pendingIncoming.lastProgressAt>15000){pendingIncoming.stallNotified=true;notifyUser(`Receive progress has stalled at ${formatBytes(pendingIncoming.writtenBytes)}. Checking the peer connection.`);}
      if (heartbeatDeadline && Date.now() > heartbeatDeadline) {
        heartbeatMisses++; heartbeatDeadline = 0;
        if(heartbeatMisses===1)notifyUser("The peer is not responding. Checking the connection.");
        if (heartbeatMisses >= 3) { notifyUser("The peer connection stalled. Reconnect to resume the transfer."); if (pc) releasePeerConnection(pc, "Peer stopped responding. Reconnect to continue."); return; }
      }
      try { ch.send(JSON.stringify({t:"ping",at:Date.now()})); heartbeatDeadline = Date.now() + 15000; }
      catch { heartbeatDeadline = Date.now(); }
    }, 5000);
  }
  async function acquireWakeLock() {
    if(wakeLock)return;
    if(!navigator.wakeLock?.request){wakeLockState="unsupported";return;}
    if(document.visibilityState!=="visible"){wakeLockState="background";return;}
    wakeLockState="requesting";
    try{
      const lock=await navigator.wakeLock.request("screen");
      wakeLock=lock;wakeLockState="active";
      lock.addEventListener("release",()=>{if(wakeLock===lock){wakeLock=null;wakeLockState=document.visibilityState==="hidden"?"released-background":"released";}});
    }catch(error){wakeLockState=error?.name==="NotAllowedError"?"denied":"unavailable";}
  }
  async function releaseWakeLock() { const lock=wakeLock;wakeLock=null;if(lock)wakeLockState="released";try{await lock?.release();}catch{} }
  async function sendSignal(message, to=remotePeer) {
    if (!to) throw new Error("No peer selected");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      return await api("/api/signal", { method:"POST", body:JSON.stringify({ from:deviceId, to, message }), signal:controller.signal });
    } catch (error) {
      if (controller.signal.aborted) throw new Error("Signaling timed out after 10 seconds. Reconnect and try again.");
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  function newPeer(peerId, initiator=false) {
    if (pc) {
      const previous = pc;
      pc = null; channel = null;
      try { previous.close(); } catch {}
    }
    clearTimeout(disconnectTimer);
    disconnectTimer = null;
    remotePeer = peerId; remoteCandidates = []; localCandidates = []; signalingReady = false; connecting = true;
    const connection = new RTCPeerConnection({ iceServers:[    {
      urls: "stun:stun.l.google.com:19302"
    }] });
    // Temporary WebRTC diagnostics
    connection.addEventListener("iceconnectionstatechange", () => {
      console.log("[WebRTC] ICE connection:", connection.iceConnectionState);
    });

    connection.addEventListener("icegatheringstatechange", () => {
      console.log("[WebRTC] ICE gathering:", connection.iceGatheringState);
    });

    connection.addEventListener("icecandidate", (event) => {
      if (event.candidate) {
        console.log("[WebRTC] Candidate:", event.candidate.type);
      } else {
        console.log("[WebRTC] Candidate gathering complete");
      }
    });
    connection.addEventListener("connectionstatechange", () => {
      console.log("[WebRTC] Connection:", connection.connectionState);
    });
    pc = connection;
    connection.onicecandidate = event => { if (!event.candidate) return; if (signalingReady) sendSignal({ type:"candidate", candidate:event.candidate }).catch(e => status(e.message,"bad")); else localCandidates.push(event.candidate); };
    connection.onconnectionstatechange = () => {
      if (pc !== connection) return;
      if (connection.connectionState === "connected") {
        clearTimeout(disconnectTimer);
        disconnectTimer = null;
        connecting = false;
        if (channel && channel.readyState === "open") status("Connected. You can send files now.", "good");
      } else if (connection.connectionState === "disconnected") {
        status("Connection interrupted. Waiting for the network to recover…", "bad");
        clearTimeout(disconnectTimer);
        // Mobile browsers may briefly suspend networking while a system file picker is open.
        // Give ICE a chance to recover before discarding the peer session.
        disconnectTimer = setTimeout(() => {
          if (pc === connection && connection.connectionState === "disconnected") {
            releasePeerConnection(connection, "Connection interrupted. Reconnect to continue.");
          }
        }, 60_000);
      } else if (connection.connectionState === "failed" || connection.connectionState === "closed") {
        releasePeerConnection(connection, "Connection lost. Reconnect to continue.");
        return;
      }
      updatePeer();
      renderPeers();
    };
    connection.ondatachannel = event => setupChannel(event.channel);
    if (initiator) setupChannel(connection.createDataChannel("landrop", { ordered:true }));
    updatePeer();
    return connection;
  }
  async function flushCandidates() {
    if (!pc || !pc.remoteDescription) return;
    for (const candidate of remoteCandidates.splice(0)) await pc.addIceCandidate(candidate);
  }
  async function publishLocalCandidates() {
    signalingReady = true;
    for (const candidate of localCandidates.splice(0)) await sendSignal({ type:"candidate", candidate });
  }
  async function connectTo(peerId) {
    if (connecting || isTransferReady()) return;
    const peer = peers.find(p => p.id === peerId);
    if (!peer) return;
    try {
      const connection = newPeer(peerId, true);
      status("Connecting to " + peer.name + "…");
      const offer = await connection.createOffer();
      await connection.setLocalDescription(offer);
      await sendSignal({ type:"offer", description:connection.localDescription });
      await publishLocalCandidates();
    } catch (error) { connecting=false; status("Could not connect: " + error.message,"bad"); updatePeer(); }
  }
  async function handleSignal(from, message) {
    if (message.type === "offer") {
      if (isTransferReady() || connecting) {
        await api("/api/signal", { method:"POST", body:JSON.stringify({from:deviceId,to:from.id,message:{type:"busy"}}) });
        return;
      }
      try {
        const peer = newPeer(from.id, false);
        status("Connecting to " + from.name + "…");
        await peer.setRemoteDescription(message.description);
        await flushCandidates();
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        await sendSignal({ type:"answer", description:peer.localDescription }, from.id);
        await publishLocalCandidates();
      } catch (error) { connecting=false; status("Could not answer connection: " + error.message,"bad"); updatePeer(); }
    } else if (message.type === "answer" && pc && from.id === remotePeer) {
      await pc.setRemoteDescription(message.description);
      await flushCandidates();
    } else if (message.type === "candidate" && pc && from.id === remotePeer) {
      if (pc.remoteDescription) await pc.addIceCandidate(message.candidate);
      else remoteCandidates.push(message.candidate);
    } else if (message.type === "file-offer") {
      await handleFileOffer(from, message.metadata);
    } else if (message.type === "file-decision" && activeOutgoing?.id === message.id) {
      activeOutgoing.decisionWaiter.receive(message);
    } else if (message.type === "busy") {
      connecting=false; status(from.name + " is busy right now."); updatePeer();
    }
  }
  function openIncomingDialog() {
    const dialog=$("incoming");
    dialog.classList.remove("hidden");
    if(typeof dialog.showModal==="function") { if(!dialog.open)dialog.showModal(); }
    else dialog.setAttribute("open","");
  }
  function closeIncomingDialog() {
    const dialog=$("incoming");
    if(typeof dialog.close==="function"&&dialog.open)dialog.close();
    else dialog.removeAttribute("open");
    dialog.classList.add("hidden");
  }
  async function handleFileOffer(from, metadata) {
    if (!metadata || typeof metadata.id !== "string" || typeof metadata.name !== "string" ||
        !Number.isSafeInteger(metadata.size) || metadata.size < 0) return;
    logFileEvent("file-received", metadata, from.id);
    const respond = accepted => sendSignal({type:"file-decision",id:metadata.id,accepted}, from.id);
    if (from.id !== remotePeer || !isTransferReady() || pendingIncoming) {
      await respond(false);
      return;
    }
    const capability=getReceiveCapability(window);
    const canAccept=capability.mode!=="memory"||metadata.size<=MAX_BUFFERED_RECEIVE_BYTES;
    pendingIncoming={...metadata,accepted:false,sink:null,receivedBytes:0,writtenBytes:0,lastAckBytes:0,writeChain:Promise.resolve(),ackScheduled:false,failed:false,metrics:null};
    notifyUser(`Incoming transfer: ${metadata.name} (${formatBytes(metadata.size)}). Review the approval prompt before it starts.`);
    $("incomingName").textContent="Incoming: "+metadata.name;
    $("incomingInfo").textContent=`${formatBytes(metadata.size)} · ${metadata.mime||"unknown type"}`;
    $("incomingCapability").textContent=capability.description;
    $("accept").disabled=!canAccept;
    openIncomingDialog();
    transfer(canAccept?"A device wants to send you a file. Approve or reject it.":"This file is too large for the available receive mode.");
    updatePeer();
  }
  let peers = [];
  function renderPeers() {
    const list = $("peerList"); list.replaceChildren();
    const available = peers.filter(p => p.id !== remotePeer || !isTransferReady());
    $("deviceCount").textContent = `${peers.length} ${peers.length === 1 ? "device" : "devices"}`;
    if (!available.length) {
      const empty=document.createElement("p"); empty.className="hint";
      empty.textContent=isTransferReady()
        ? "Connected to another device. You can send or receive files."
        : connecting ? "Connecting to the other device..."
        : peers.length ? "No other devices are available to connect right now."
        : hostedRoom ? "Waiting for another device to join this invite."
        : "No other devices are open in LAN Drop yet. Open this page on another device.";
      list.append(empty); return;
    }
    for (const peer of available) {
      const item=document.createElement("div"); item.className="peer";
      const meta=document.createElement("div"); meta.className="peer-meta";
      const name=document.createElement("strong"); name.textContent=peer.name;
      const seen=document.createElement("span"); seen.className="peer-seen"; seen.textContent="Last seen " + formatLastSeen(peer.lastSeen);
      meta.append(name,seen);
      const actions=document.createElement("div"); actions.className="peer-actions";
      const button=document.createElement("button"); button.textContent="Connect"; button.disabled=connecting || isTransferReady(); button.addEventListener("click",()=>connectTo(peer.id));
      const remove=document.createElement("button"); remove.className="danger"; remove.textContent="Remove"; remove.title="Remove this device from the current LAN Drop session"; remove.addEventListener("click",()=>removeDevice(peer));
      actions.append(button,remove); item.append(meta,actions); list.append(item);
    }
  }
  function formatLastSeen(timestamp) {
    const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (seconds < 2) return "just now";
    if (seconds < 60) return `${seconds}s ago`;
    return `${Math.floor(seconds / 60)}m ago`;
  }
  async function removeDevice(peer) {
    if (!confirm(`Remove "${peer.name}" from this LAN Drop session? Its current page will be disconnected from discovery.`)) return;
    try {
      await api("/api/remove", {method:"POST",body:JSON.stringify({requesterId:deviceId,targetId:peer.id})});
      peers = peers.filter(p => p.id !== peer.id);
      if (remotePeer === peer.id) {
        if (pc) pc.close();
        pc = null; channel = null; remotePeer = null; connecting = false; updatePeer();
      }
      status("Device removed.");
      renderPeers();
    } catch (error) { status("Could not remove device: " + error.message,"bad"); }
  }
  async function poll() {
    if (hostedMode && !hostedSession) return;
    if (pollInFlight) return;
    pollInFlight = true;
    const generation=++pollGeneration;
    const controller=new AbortController();
    pollController=controller;
    try {
      if (!hostedMode) await api("/api/register", {method:"POST",body:JSON.stringify({id:deviceId,name:$("deviceName").value.trim() || "My device",build:BUILD_ID}),signal:controller.signal});
      const result=await api("/api/poll?id="+encodeURIComponent(deviceId),{signal:controller.signal});
      peers=result.peers; renderPeers();
      for (const entry of result.messages) await handleSignal(entry.from,entry.message);
      if (!connecting && !isTransferReady()) status("Ready. Select a device above to connect.","good");
    } catch (error) {
      if (error.name === "AbortError") return;
      if (error.message.includes("This device was removed")) {
        status("This device was removed from the session. Reload this page to rejoin.","bad");
        return;
      }
      status("Can't reach the LAN Drop server: " + error.message,"bad");
    } finally {
      if (generation !== pollGeneration) return;
      pollInFlight = false;
      pollController = null;
      clearTimeout(pollTimer);
      pollTimer = setTimeout(poll, hostedMode ? 3000 : 1200);
    }
  }
  function resumePresence() {
    if (hostedMode && !hostedSession) return;
    if (document.visibilityState === "hidden") return;
    updatePeer();
    clearTimeout(pollTimer);
    if (pollInFlight) {
      pollGeneration++;
      pollController?.abort();
      pollController = null;
      pollInFlight = false;
    }
    void poll();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && (busySending || pendingIncoming?.accepted)) {
      lastVisibilityWarning = Date.now();
      const wakeMessage=wakeLockState==="unsupported"?"Screen wake lock is not supported here.":wakeLockState==="denied"?"The browser denied the screen wake lock request.":"The browser may release the screen wake lock while this tab is in the background.";
      const message="This tab is in the background. The browser may pause the transfer; return to LAN Drop to keep it active. "+wakeMessage;
      notifyUser(message,true);
    } else if (document.visibilityState === "visible") {
      if (lastVisibilityWarning && (busySending || pendingIncoming?.accepted)) notifyUser("Tab is visible again. Checking the transfer connection.");
      void acquireWakeLock();
    }
    resumePresence();
  });
  window.addEventListener("focus", resumePresence);
  window.addEventListener("pageshow", resumePresence);
  function sendJSON(obj) { if (!isTransferReady()) throw new Error("Not connected."); channel.send(JSON.stringify(obj)); }
  function renderProgress(bytes, total, meter) {
    const progress = formatTransferProgress(bytes, total, meter);
    $("bar").style.width = progress.percent + "%";
    $("progressText").textContent = progress.text;
  }
  function rejectAckWaiters(error) {
    if (!activeOutgoing) return;
    for (const waiter of activeOutgoing.waiters.splice(0)) {
      clearTimeout(waiter.timeout);
      waiter.reject(error);
    }
  }
  function waitForAck(targetBytes, id) {
    if (!activeOutgoing || activeOutgoing.id !== id) return Promise.reject(new Error("Transfer is no longer active."));
    if (activeOutgoing.error) return Promise.reject(activeOutgoing.error);
    if (activeOutgoing.ackedBytes >= targetBytes) return Promise.resolve(activeOutgoing.ackedBytes);
    return new Promise((resolve, reject) => {
      const waiter = { targetBytes, resolve, reject, timeout: null };
      waiter.timeout = setTimeout(() => {
        if (activeOutgoing) activeOutgoing.waiters = activeOutgoing.waiters.filter(item => item !== waiter);
        reject(new Error("Receiver stopped acknowledging data. Try again."));
      }, 120000);
      activeOutgoing.waiters.push(waiter);
    });
  }
  function resolveAckWaiters(message) {
    if (!activeOutgoing || activeOutgoing.id !== message.id) return;
    activeOutgoing.ackedBytes = Math.max(activeOutgoing.ackedBytes, Math.min(activeOutgoing.size, Number(message.bytes) || 0));
    activeOutgoing.lastProgressAt=Date.now();activeOutgoing.stallNotified=false;
    renderProgress(activeOutgoing.ackedBytes, activeOutgoing.size, activeOutgoing.meter);
    const remaining = [];
    for (const waiter of activeOutgoing.waiters) {
      if (activeOutgoing.ackedBytes >= waiter.targetBytes) {
        clearTimeout(waiter.timeout);
        waiter.resolve(activeOutgoing.ackedBytes);
      } else remaining.push(waiter);
    }
    activeOutgoing.waiters = remaining;
  }
  function scheduleReceiveAck(state) {
    if (state.ackScheduled || state.failed || state.interrupted || !state.accepted) return;
    const shouldAck = state.receivedBytes - state.lastAckBytes >= ACK_WINDOW || state.receivedBytes >= state.size;
    if (!shouldAck) return;
    state.ackScheduled = true;
    const writesToAcknowledge = state.writeChain;
    writesToAcknowledge.then(async () => {
      if (pendingIncoming !== state || state.failed) return;
      if(typeof state.sink.checkpoint === "function") await state.sink.checkpoint();
      state.lastAckBytes = state.writtenBytes;
      sendJSON({ t:"ack", id:state.id, bytes:state.writtenBytes });
    }).catch(error => {
      if (state.interrupted || !isTransferReady()) { state.interrupted = true; return; }
      return failIncoming(state, error);
    }).finally(() => {
      state.ackScheduled = false;
      if (pendingIncoming === state && !state.failed && state.writtenBytes < state.size) scheduleReceiveAck(state);
    });
  }
  async function failIncoming(state, error, notify=true) {
    if (!state || state.failed || pendingIncoming !== state) return;
    state.failed = true;
    const message = error?.message || "Could not save the incoming file.";
    if (notify) {
      try { sendJSON({ t:"transfer-error", id:state.id, error:message }); } catch {}
    }
    try { await state.sink?.abort(); } catch {}
    void releaseWakeLock();
    transfer("Receive failed: " + message);
    pendingIncoming = null;
    closeIncomingDialog();
    $("accept").disabled = false;
    $("bar").style.width = "0%";
    $("progressText").textContent = "";
    updatePeer();
  }
  function waitForBuffer(expectedChannel=channel) {
    if (!isPeerTransferReady(pc, expectedChannel)) return Promise.reject(new Error("Connection closed."));
    if (expectedChannel.bufferedAmount <= 512 * 1024) return Promise.resolve();
    return new Promise((resolve,reject)=>{
      const onLow=()=>{cleanup();resolve();};
      const onClose=()=>{cleanup();reject(new Error("Connection closed."));};
      const cleanup=()=>{
        expectedChannel.removeEventListener("bufferedamountlow",onLow);
        expectedChannel.removeEventListener("close",onClose);
      };
      expectedChannel.addEventListener("bufferedamountlow",onLow);
      expectedChannel.addEventListener("close",onClose);
    });
  }
  async function continueOutgoing(state, offset, sendChannel) {
    state.interrupted = false;
    state.resumeRequested = false;
    state.error = null;
    state.ackedBytes = offset;
    state.lastProgressAt=Date.now();state.stallNotified=false;
    state.meter = state.meter || createTransferMeter(state.size);
    renderProgress(offset,state.size,state.meter);
    transfer(offset ? `Resuming ${state.file.name} from ${formatBytes(offset)}?` : `Sending ${state.file.name}?`);
    try {
      let sent = offset;
      for (let position=offset; position<state.size; position+=CHUNK) {
        if (state.error) throw state.error;
        await waitForBuffer(sendChannel);
        const chunk = await state.file.slice(position,position+CHUNK).arrayBuffer();
        if (channel !== sendChannel || !isPeerTransferReady(pc,sendChannel)) throw new Error("Connection closed.");
        sendChannel.send(chunk);
        sent += chunk.byteLength;
        if (sent-state.ackedBytes >= ACK_WINDOW) await waitForAck(Math.min(state.size,state.ackedBytes+ACK_WINDOW),state.id);
      }
      await waitForAck(state.size,state.id);
      if (channel !== sendChannel || !isPeerTransferReady(pc,sendChannel)) throw new Error("Connection closed.");
      sendChannel.send(JSON.stringify({t:"done",id:state.id}));
      transfer(`Sent ${state.file.name}. Waiting for receiver confirmation?`);
    } catch (error) {
      if (state.error && state.error !== error) error = state.error;
      if (/Connection closed|Connection lost|Peer stopped responding|Connection interrupted/i.test(error.message)) {
        state.interrupted = true;
        transfer(`Transfer paused at ${formatBytes(state.ackedBytes)}. Reconnect to the same device to resume.`);
      } else {
        transfer("Transfer failed: " + error.message);
        state.failed = true;
      }
    } finally {
      if (!state.interrupted) {
        rejectAckWaiters(new Error("Transfer finished."));
        if (activeOutgoing === state) activeOutgoing = null;
        busySending = false;
        if (!pendingIncoming?.accepted) void releaseWakeLock();
      } else busySending = false;
      updatePeer();
    }
  }
  async function sendFile(file) {
    if (busySending || pendingIncoming || activeOutgoing) {
      transfer("Another transfer is already in progress or paused. Reconnect to resume it first.");
      return;
    }
    if (!isTransferReady()) {
      transfer(`Cannot send ${file.name}: the data channel is not open. Reconnect and try again.`);
      updatePeer();
      return;
    }
    const sendChannel = channel;
    const receiverId = remotePeer;
    let decisionWaiter = null;
    const id = createId();
    lastOutgoingName=file.name;
    const metadata = {t:"file",id,name:file.name,size:file.size,mime:file.type||"application/octet-stream"};
    notifyUser(`Transfer starting: ${file.name} (${formatBytes(file.size)}). Waiting for receiver approval.`);
    try {
      busySending = true;
      await acquireWakeLock();
      updatePeer();
      logFileEvent("file-offered", file, receiverId);
      decisionWaiter = createTransferDecisionWaiter(id);
      const decisionPromise = decisionWaiter.promise;
      decisionPromise.catch(()=>{});
      activeOutgoing = {id,file,size:file.size,ackedBytes:0,waiters:[],meter:null,decisionWaiter,receiverId,interrupted:false};
      transfer("Sending the file offer to the receiver.");
      logFileEvent("file-signal-started", file, receiverId);
      try { await sendSignal({type:"file-offer",metadata},receiverId); }
      catch (error) { logFileEvent("file-signal-failed", file, receiverId); throw error; }
      logFileEvent("file-signal-sent", file, receiverId);
      transfer("Waiting for the receiver to approve " + file.name + ".");
      const accepted = await decisionPromise;
      if (!accepted) { transfer("Receiver declined " + file.name + "."); activeOutgoing=null; return; }
      activeOutgoing.decisionWaiter = null;
      await continueOutgoing(activeOutgoing,0,sendChannel);
    } catch (error) {
      decisionWaiter?.reject(error);
      if (activeOutgoing && !activeOutgoing.meter && !activeOutgoing.interrupted) activeOutgoing=null;
      transfer("Transfer failed: " + error.message);
    } finally {
      if (!activeOutgoing?.interrupted) {
        decisionWaiter?.reject(new Error("Transfer finished."));
        busySending = false;
        if (!pendingIncoming?.accepted) void releaseWakeLock();
        updatePeer();
      }
    }
  }
  async function finishIncoming(state) {
    await state.writeChain;
    if (state.failed || pendingIncoming !== state) return;
    if (state.writtenBytes !== state.size) throw new Error(`Incomplete file: received ${formatBytes(state.writtenBytes)} of ${formatBytes(state.size)}.`);
    const result=await state.sink.finish();
    if (result.mode === "memory") {
      const url=URL.createObjectURL(result.blob);
      const a=document.createElement("a");a.href=url;a.download=safeFilename(state.name);document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    } else if (result.mode === "opfs") {
      addReadyFile({file:result.file,cleanup:result.cleanup});
    }
    sendJSON({t:"received",id:state.id});
    pendingIncoming=null;
    void releaseWakeLock();
    closeIncomingDialog();
    $("accept").disabled=false;
    const completeMessage=result.mode === "direct" ? `Transfer complete: ${state.name} saved.` : `Transfer complete: ${state.name}.`;
    transfer(completeMessage);notifyUser(completeMessage);
    updatePeer();
  }
  function addReadyFile(item) {
    readyFiles.push(item);
    renderReadyFiles();
  }
  function renderReadyFiles() {
    const container=$("receivedFiles"), list=$("receivedFileList");
    list.replaceChildren();
    container.classList.toggle("hidden",readyFiles.length===0);
    for (const item of readyFiles) {
      const row=document.createElement("div");row.className="peer";
      const meta=document.createElement("div");meta.className="peer-meta";
      const name=document.createElement("strong");name.textContent=item.file.name;
      const size=document.createElement("span");size.className="peer-seen";size.textContent=formatBytes(item.file.size)+" · stored temporarily in this browser";
      meta.append(name,size);
      const actions=document.createElement("div");actions.className="peer-actions";
      const save=document.createElement("button");save.textContent="Save / Share";save.addEventListener("click",()=>saveReadyFile(item));
      actions.append(save);row.append(meta,actions);list.append(row);
    }
  }
  async function saveReadyFile(item) {
    try {
      if (navigator.share && navigator.canShare?.({files:[item.file]})) {
        await navigator.share({files:[item.file],title:item.file.name});
      } else {
        const url=URL.createObjectURL(item.file);
        const a=document.createElement("a");a.href=url;a.download=safeFilename(item.file.name);document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),120000);
      }
      await item.cleanup?.();
      const index=readyFiles.indexOf(item);if(index>=0)readyFiles.splice(index,1);
      renderReadyFiles();
      transfer("Saved/shared " + item.file.name + ".");
    } catch(error) {
      if(error.name!=="AbortError")transfer("Could not export the received file: " + error.message);
    }
  }
  async function acceptIncoming() {
    const state=pendingIncoming;if(!state)return;
    $("accept").disabled=true;
    closeIncomingDialog();
    try {
      const capability=getReceiveCapability(window);
      if(capability.mode==="memory"&&state.size>MAX_BUFFERED_RECEIVE_BYTES)throw new Error("This browser context cannot stream a file this large to disk. Open LAN Drop over HTTPS with a trusted certificate, or use localhost on the host computer, in a browser with File System Access API or OPFS support.");
      state.sink=await createReceiveSink(state,window);
      await acquireWakeLock();
      state.accepted=true;state.metrics=createTransferMeter(state.size);state.writeChain=Promise.resolve();
      await sendSignal({type:"file-decision",id:state.id,accepted:true},remotePeer);
      logFileEvent("file-accepted", state, remotePeer);
      closeIncomingDialog();
      transfer("Receiving " + state.name + "…");
      renderProgress(0,state.size,state.metrics);
    } catch(error) {
      try { await state.sink?.abort(); } catch {}
      try { await sendSignal({type:"file-decision",id:state.id,accepted:false},remotePeer); } catch {}
      if(error.name==="AbortError")transfer("Save cancelled. Transfer declined.");
      else transfer("Could not prepare the receive destination: " + error.message);
      pendingIncoming=null;closeIncomingDialog();$("accept").disabled=false;updatePeer();
    }
  }
  async function onMessage(event) {
    if(typeof event.data!=="string"){
      const state=pendingIncoming;
      if(!state||!state.accepted||state.failed||state.interrupted)return;
      const chunk=event.data instanceof ArrayBuffer?event.data:await event.data.arrayBuffer();
      state.receivedBytes+=chunk.byteLength;
      state.writeChain=state.writeChain.then(async()=>{
        await state.sink.write(chunk);
        state.writtenBytes+=chunk.byteLength;
        state.lastProgressAt=Date.now();state.stallNotified=false;
        renderProgress(state.writtenBytes,state.size,state.metrics);
      });
      state.writeChain.catch(error=>failIncoming(state,error));
      scheduleReceiveAck(state);
      return;
    }
    let m;try{m=JSON.parse(event.data);}catch{return;}
    if(m.t==="resume-request"){
      const state=pendingIncoming;
      if(!state||!state.accepted||state.id!==m.id||state.name!==m.name||state.size!==m.size||!state.sink?.truncate){
        sendJSON({t:"resume-reject",id:m.id,error:"This receiver no longer has the interrupted transfer checkpoint."});
      }else{
        await state.writeChain;
        await state.sink.truncate(state.lastAckBytes);
        state.writtenBytes=state.lastAckBytes;state.receivedBytes=state.lastAckBytes;state.interrupted=false;
        await acquireWakeLock();
        sendJSON({t:"resume-ready",id:state.id,bytes:state.lastAckBytes});
        transfer(`Resuming ${state.name} from ${formatBytes(state.lastAckBytes)}?`);
      }
    }else if(m.t==="resume-ready"&&activeOutgoing?.id===m.id&&activeOutgoing.resumeRequested){
      void continueOutgoing(activeOutgoing,Math.max(0,Math.min(activeOutgoing.size,Number(m.bytes)||0)),channel);
    }else if(m.t==="resume-reject"&&activeOutgoing?.id===m.id){
      activeOutgoing.interrupted=false;activeOutgoing.failed=true;busySending=false;
      transfer("Resume unavailable: "+(m.error||"receiver checkpoint not found."));
      activeOutgoing=null;void releaseWakeLock();updatePeer();
    }else if(m.t==="ping"){
      sendJSON({t:"pong",at:m.at});
    }else if(m.t==="pong"){
      heartbeatDeadline=0;heartbeatMisses=0;
    }else if(m.t==="ack"){
      resolveAckWaiters(m);
    }else if(m.t==="transfer-error"){
      if(activeOutgoing&&activeOutgoing.id===m.id){
        const error=new Error(m.error||"Receiver could not save the file.");
        activeOutgoing.error=error;
        rejectAckWaiters(error);transfer("Transfer failed: " + error.message);
      }
    }else if(m.t==="done"&&pendingIncoming&&m.id===pendingIncoming.id){
      const state=pendingIncoming;
      try { await finishIncoming(state); }
      catch(error) { await failIncoming(state,error); }
    }else if(m.t==="received"){transfer("Receiver confirmed receipt.");notifyUser(`Transfer complete: ${lastOutgoingName} received successfully.`);}
  }
  function resetIncoming() {
    if(pendingIncoming?.sink) void pendingIncoming.sink.abort();
    void releaseWakeLock();
    pendingIncoming=null;closeIncomingDialog();$("accept").disabled=false;
    $("bar").style.width="0%";$("progressText").textContent="";updatePeer();
  }
  $("accept").addEventListener("click",()=>requestNotificationsFromGesture());
  $("files").addEventListener("click",()=>logPickerEvent("file-picker-opened"));
  $("files").addEventListener("change",async e=>{
    const input=e.currentTarget;
    const selected=[...input.files];
    input.value="";
    if(!selected.length){logPickerEvent("file-picker-empty");return;}
    resumePresence();
    for (const file of selected) logFileEvent(isTransferReady() ? "file-selected" : "file-selection-blocked", file, remotePeer);
    if(!isTransferReady()){
      transfer("File selected, but the data channel is no longer open. Reconnect and choose the file again.");
      updatePeer();
      return;
    }
    for(const file of selected) await sendFile(file);
  });
  $("accept").addEventListener("click",()=>{void acceptIncoming();});
  $("reject").addEventListener("click",()=>{if(!pendingIncoming)return;void sendSignal({type:"file-decision",id:pendingIncoming.id,accepted:false},remotePeer).catch(error=>transfer("Could not reject file: "+error.message));transfer("Incoming file rejected.");resetIncoming();});
  $("incoming").addEventListener("cancel",event=>{event.preventDefault();if(pendingIncoming)$("reject").click();else closeIncomingDialog();});
  const drop=$("drop");["dragenter","dragover"].forEach(type=>drop.addEventListener(type,e=>{e.preventDefault();drop.style.borderColor="#70d6b2";}));["dragleave","drop"].forEach(type=>drop.addEventListener(type,e=>{e.preventDefault();drop.style.borderColor="";}));
  drop.addEventListener("drop",async e=>{if(!isTransferReady()){transfer("Connect to another device first.");return;}for(const file of e.dataTransfer.files)await sendFile(file);});
  window.addEventListener("beforeunload",()=>{navigator.sendBeacon("/api/leave",new Blob([JSON.stringify(hostedMode?{id:deviceId,roomCode:hostedRoom,session:hostedSession}:{id:deviceId})],{type:"application/json"}));if(pc)pc.close();});
  const deviceNameInput = $("deviceName");
  if (!deviceNameInput.value.trim() || deviceNameInput.value.trim() === "My device") {
    deviceNameInput.value = detectBrowserDeviceName();
  }
  if (hostedMode) {
    $("hostedPanel").classList.remove("hidden");
    $("appSubtitle").textContent="Direct file transfer; signaling via Cloudflare";
    $("aboutDescription").textContent="Files travel directly between browsers over an encrypted WebRTC DataChannel. Cloudflare hosts the app and relays invite-room signaling only; file contents are not sent to Cloudflare. Invite codes grant access to a two-device room and are not identity verification.";
    $("appFoot").textContent=/^G-[A-Z0-9]+$/.test(window.__LANDROP_GA_ID__||"")?"File contents travel directly between browsers and are not sent to Google. Keep both pages open during transfer.":"Keep both pages open during transfer. Internet access is needed for the hosted page and signaling; WebRTC file traffic travels directly when the network allows it.";
    $("connectionStatus").textContent="Create an invite or join with a code to discover the other device.";
    $("createRoom").addEventListener("click",()=>void createHostedRoom());
    $("joinRoom").addEventListener("click",()=>{ $("hostedJoinForm").classList.remove("hidden"); $("roomCodeInput").focus(); });
    $("joinRoomSubmit").addEventListener("click",()=>void joinHostedRoom($("roomCodeInput").value.trim()));
    $("roomCodeInput").addEventListener("keydown",event=>{if(event.key==="Enter")void joinHostedRoom(event.currentTarget.value.trim());});
    $("copyInvite").addEventListener("click",async()=>{try{await navigator.clipboard.writeText($("roomInviteLink").value);$("roomStatus").textContent="Invite copied.";}catch{$("roomInviteLink").select();document.execCommand("copy");$("roomStatus").textContent="Invite copied.";}});
    $("copyCode").addEventListener("click",async()=>{try{await navigator.clipboard.writeText(hostedRoom);$("roomStatus").textContent="Invite code copied.";}catch{$("roomCodeValue").focus?.();$("roomStatus").textContent="Select and copy the invite code above.";}});
    $("shareInvite").addEventListener("click",async()=>{const data={title:"LAN Drop invite",text:"Join my LAN Drop room",url:$("roomInviteLink").value};try{if(navigator.share)await navigator.share(data);else {await navigator.clipboard.writeText(data.url);$("roomStatus").textContent="Invite copied.";}}catch(error){if(error.name!=="AbortError")$("roomStatus").textContent="Could not share invite: "+error.message;}});
    $("leaveRoom").addEventListener("click",async()=>{try{await api("/api/leave",{method:"POST",body:JSON.stringify({id:deviceId})});}catch{};if(pc)releasePeerConnection(pc,"Left the invite room.");hostedRoom="";hostedSession="";peers=[];$("hostedInvite").classList.add("hidden");$("hostedStart").classList.remove("hidden");history.replaceState(null,"",location.pathname+location.search);$("connectionStatus").textContent="Create an invite or join with a code to discover the other device.";});
    const inviteCode=new URLSearchParams(location.hash.slice(1)).get("room");
    if(inviteCode) void joinHostedRoom(inviteCode); else { $("nearbyPanel").classList.add("hidden"); $("peerList").replaceChildren(); }
  } else poll();
  if("serviceWorker" in navigator){
    const appPath=new URL(".",location.href).pathname;
    void navigator.serviceWorker.getRegistrations().then(registrations=>Promise.all(registrations.filter(registration=>new URL(registration.scope).pathname===appPath&&(registration.active?.scriptURL.endsWith("/service-worker.js")||registration.waiting?.scriptURL.endsWith("/service-worker.js"))).map(registration=>registration.unregister()))).catch(()=>{});
    if("caches" in window)void caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith("lan-drop-shell-")).map(key=>caches.delete(key)))).catch(()=>{});
  }
  renderReadyFiles();updatePeer();

})();
