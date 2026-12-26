const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

function isValidIpv6(value) {
  if (!value.includes(":") || !/^[0-9a-f:]+$/i.test(value) || value.includes(":::")) return false;
  const halves = value.split("::");
  if (halves.length > 2) return false;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const groups = [...left, ...right];
  if (groups.some(group => !/^[0-9a-f]{1,4}$/i.test(group))) return false;
  return halves.length === 1 ? groups.length === 8 : groups.length < 8;
}

export function isPrivateLanAddress(address) {
  if (typeof address !== "string") return false;
  const value = address.trim().replace(/^\[|\]$/g, "").toLowerCase();

  if (IPV4_RE.test(value)) {
    const octets = value.split(".").map(Number);
    if (octets.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
    const [a, b] = octets;
    return a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254);
  }

  // Accept only IPv6 Unique Local (fc00::/7) and Link-Local (fe80::/10).
  // mDNS names and IPv4-mapped IPv6 addresses intentionally fail closed.
  if (!isValidIpv6(value)) return false;
  const first = value.startsWith("::") ? "0" : value.split(":")[0];
  const firstWord = parseInt(first, 16);
  return (firstWord & 0xfe00) === 0xfc00 || (firstWord & 0xffc0) === 0xfe80;
}

export function parseCandidateLine(line) {
  if (typeof line !== "string" || !line.startsWith("a=candidate:")) {
    throw new Error("Malformed ICE candidate line.");
  }
  const fields = line.slice(2).trim().split(/\s+/);
  if (fields.length < 8 || fields[6] !== "typ") {
    throw new Error("Malformed ICE candidate fields.");
  }
  return {
    foundation: fields[0].slice("candidate:".length),
    component: fields[1],
    transport: fields[2],
    address: fields[4],
    port: Number(fields[5]),
    type: fields[7]
  };
}

export function validateLanSdp(sdp) {
  if (typeof sdp !== "string" || !sdp.includes("v=0")) {
    throw new Error("Invalid SDP.");
  }
  const candidateLines = sdp.split(/\r?\n/).filter(line => line.startsWith("a=candidate:"));
  if (candidateLines.length === 0) {
    throw new Error("No usable ICE candidates found. This browser may hide local addresses using mDNS.");
  }
  for (const line of candidateLines) {
    const candidate = parseCandidateLine(line);
    if (candidate.type !== "host") {
      throw new Error(`Rejected non-host ICE candidate (${candidate.type}).`);
    }
    if (!isPrivateLanAddress(candidate.address)) {
      throw new Error(`Rejected non-private or hidden ICE address: ${candidate.address}.`);
    }
  }
  return { candidateCount: candidateLines.length };
}

export async function verifySelectedLanPair(peerConnection) {
  const stats = await peerConnection.getStats();
  let selectedPair = null;
  for (const report of stats.values()) {
    if (report.type === "candidate-pair" &&
        (report.selected === true || (report.nominated === true && report.state === "succeeded"))) {
      selectedPair = report;
      if (report.selected === true) break;
    }
  }
  if (!selectedPair) throw new Error("Could not verify the selected ICE candidate pair.");
  const local = stats.get(selectedPair.localCandidateId);
  const remote = stats.get(selectedPair.remoteCandidateId);
  if (!local || !remote) throw new Error("Selected ICE candidate details are unavailable.");
  for (const candidate of [local, remote]) {
    if (candidate.candidateType !== "host" || !isPrivateLanAddress(candidate.address || candidate.ip)) {
      throw new Error("Connection rejected: selected ICE path is not a verified private-LAN host path.");
    }
  }
  return true;
}
