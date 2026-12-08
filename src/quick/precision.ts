/** Dedicated editor clocks round once, so 59.9999 never displays as :60. */
export function formatEditTime(seconds: number): string {
  const ms = Math.round(Math.max(0, Number.isFinite(seconds) ? seconds : 0) * 1000)
  return [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
    .map((v) => String(v).padStart(2, '0')).join(':') + '.' + String(ms % 1000).padStart(3, '0')
}

export function parseEditTime(raw: string): number | null {
  const input = raw.trim()
  if (/^\d+(?:\.\d{1,3})?$/.test(input)) {
    const seconds = Number(input)
    return Number.isFinite(seconds) ? seconds : null
  }
  const parts = /^(\d+):([0-5]?\d)(?:\.(\d{1,3}))?$/.exec(input)
  if (!parts) return null
  const seconds = Number(parts[1]) * 60 + Number(parts[2]) + Number((parts[3] || '').padEnd(3, '0')) / 1000
  return Number.isFinite(seconds) ? seconds : null
}

export function fadeEnvelope(time: number, start: number, end: number, fadeIn: number, fadeOut: number) {
  return Math.max(0, Math.min(1, fadeIn > 0 ? (time - start) / fadeIn : 1, fadeOut > 0 ? (end - time) / fadeOut : 1))
}
