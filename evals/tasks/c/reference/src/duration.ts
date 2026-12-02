export function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${pad(minutes)}m ${pad(seconds)}s`;
  if (minutes === 0) return `${seconds}s`;
  return `${minutes}m ${pad(seconds)}s`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}
