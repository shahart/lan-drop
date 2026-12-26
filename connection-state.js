/**
 * A data channel in the open state is the browser's authoritative signal that
 * channel.send() is currently permitted. RTCPeerConnection.connectionState can
 * lag behind the channel event (notably around mobile foreground/background
 * transitions), so only terminal peer states invalidate an otherwise-open
 * channel. A transient "disconnected" state is recoverable and must not hide
 * the file picker while the SCTP data channel remains open.
 */
export function isPeerTransferReady(peerConnection, dataChannel) {
  if (!peerConnection || !dataChannel || dataChannel.readyState !== "open") return false;
  const state = peerConnection.connectionState;
  return state !== "failed" && state !== "closed";
}
