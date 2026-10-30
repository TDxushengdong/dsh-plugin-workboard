/** Shared host utilities: logging, error text, JSON/text fetch with timeouts, bounded concurrency. */

const USER_AGENT = 'dsh-plugin-workboard (DSH plugin)'

let logger: ((line: string) => void) | null = null

export function setLogger(fn: ((line: string) => void) | null): void {
  logger = fn
}

export function log(message: string): void {
  logger?.(message)
}

export function errorText(error: unknown): string {
  if (error instanceof Error) return error.name === 'AbortError' ? 'Request timed out' : error.message
  return String(error).slice(0, 300)
}

export type HttpError = Error & { status?: number }

async function request(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, {
      ...init,
      headers: { 'user-agent': USER_AGENT, ...(init.headers ?? {}) },
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}

function httpError(status: number, body: string): HttpError {
  let detail = body.slice(0, 300)
  try {
    const parsed = JSON.parse(body) as { errorMessages?: string[]; message?: string; errors?: unknown }
    detail = parsed.errorMessages?.join('; ') || parsed.message || JSON.stringify(parsed.errors ?? parsed).slice(0, 300)
  } catch {
    /* non-JSON error body */
  }
  const error = new Error(`HTTP ${status}${detail ? `: ${detail}` : ''}`) as HttpError
  error.status = status
  return error
}

export async function fetchJson<T>(url: string, init: RequestInit = {}, timeoutMs = 30_000): Promise<T> {
  const response = await request(url, { ...init, headers: { accept: 'application/json', ...(init.headers ?? {}) } }, timeoutMs)
  const text = await response.text()
  if (!response.ok) throw httpError(response.status, text)
  return JSON.parse(text) as T
}

/** Fetch text and keep only the last `tailBytes` characters (logs can be large). */
export async function fetchTextTail(url: string, init: RequestInit = {}, tailBytes = 200_000, timeoutMs = 30_000): Promise<string> {
  const response = await request(url, init, timeoutMs)
  const text = await response.text()
  if (!response.ok) throw httpError(response.status, text)
  return text.length > tailBytes ? text.slice(-tailBytes) : text
}

/** Run `fn` over `items` with at most `limit` tasks in flight. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()))
  return results
}

/** Normalize Jira-style offsets (+0100) and return an ISO string; empty when unparsable. */
export function toIso(value: string | undefined): string {
  if (!value) return ''
  const normalized = value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
  const t = Date.parse(normalized)
  return Number.isFinite(t) ? new Date(t).toISOString() : ''
}

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g
const TIMESTAMP = /^\s*(\[?\d{4}-\d{2}-\d{2}[T ][\d:.]+Z?\]?\s*)/
const ERROR_LINE = /\b(error|errors|failed|failure|exception|fatal|panic|traceback|cannot|could not|denied|not found|timed out|exit code [1-9])\b/i
const NOISE_LINE = /^\[Pipeline\]|^\s*$|^\+ |^Finished: |^\s*at |^##\[(group|endgroup)\]/

const CONTEXT_NOISE = /^(##\[(group|endgroup)\]|Waiting \d+ seconds|Post job cleanup|\[Pipeline\]\s*(\}|\/\/))/

const clip = (line: string): string => (line.length > 300 ? `${line.slice(0, 300)}...` : line)

/**
 * Pick the most relevant error lines from a log tail. Lines explicitly marked as errors
 * (`##[error]`) are returned with a little preceding context (usually the failing command).
 */
export function extractErrorLines(text: string, max = 8): string[] {
  const raw = text.replace(ANSI, '').split(/\r?\n/).map((line) => line.replace(TIMESTAMP, '').trim())
  const marked = raw.flatMap((line, index) => (line.startsWith('##[error]') ? [index] : []))
  if (marked.length) {
    const picked: string[] = []
    for (const index of marked.slice(-2)) {
      const context: string[] = []
      for (let i = index - 1; i >= 0 && context.length < 3; i--) {
        const line = raw[i]
        if (!line || CONTEXT_NOISE.test(line) || line.startsWith('##[error]')) continue
        context.unshift(clip(line.replace(/^\[command\]/, '$ ')))
      }
      picked.push(...context, clip(raw[index].replace(/^##\[error\]/, '')))
    }
    return [...new Set(picked)].slice(-max)
  }
  const lines = raw.map((line) => line.replace(/^##\[error\]/, ''))
  const picked: string[] = []
  const seen = new Set<string>()
  for (let i = lines.length - 1; i >= 0 && picked.length < max; i--) {
    const line = lines[i]
    if (NOISE_LINE.test(line) || !ERROR_LINE.test(line) || line.length < 6) continue
    const clipped = clip(line)
    if (seen.has(clipped)) continue
    seen.add(clipped)
    picked.unshift(clipped)
  }
  return picked
}
