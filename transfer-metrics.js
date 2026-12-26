export function formatBytes(value) {
  if (!Number.isFinite(value)) return "—";
  if (value < 1024) return `${Math.max(0, Math.round(value))} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let amount = value / 1024;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit++;
  }
  return `${amount.toFixed(amount >= 10 ? 1 : 2)} ${units[unit]}`;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  if (seconds < 1) return "<1s";
  const total = Math.ceil(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  if (hours) return `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

export function createTransferMeter(totalBytes, startedAt = performance.now()) {
  return { totalBytes, startedAt };
}

export function formatTransferProgress(bytes, totalBytes, meter, now = performance.now()) {
  const total = Math.max(0, Number(totalBytes) || 0);
  const current = Math.max(0, Math.min(total, Number(bytes) || 0));
  const elapsedSeconds = Math.max(0.001, (now - meter.startedAt) / 1000);
  const speed = current / elapsedSeconds;
  const remaining = Math.max(0, total - current);
  const eta = speed > 0 ? remaining / speed : Infinity;
  const percent = total ? Math.min(100, current / total * 100) : 100;
  const speedLabel = speed > 0 ? `${formatBytes(speed)}/s` : "calculating speed…";
  const etaLabel = Number.isFinite(eta) ? `ETA ${formatDuration(eta)}` : "ETA —";
  return {
    percent,
    text: `${formatBytes(current)} / ${formatBytes(total)} · ${percent.toFixed(0)}% · ${speedLabel} · ${etaLabel}`
  };
}
