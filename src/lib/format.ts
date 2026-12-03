export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, '0')
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`
  return `${m}:${ss}`
}

/** Seconds to the deadline on the server's clock; the browser clock only measures elapsed time. */
export function secondsLeft(
  deadline: string,
  serverNow: string,
  clientNowAtFetch: number,
  clientNow: number,
): number {
  const remainingMs = Date.parse(deadline) - Date.parse(serverNow) - (clientNow - clientNowAtFetch)
  return Math.max(0, Math.ceil(remainingMs / 1000))
}
