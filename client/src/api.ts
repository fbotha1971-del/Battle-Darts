import { useCallback, useEffect, useRef, useState } from 'react'
import type { Snapshot } from '../../shared/api.ts'
import { checkForUpdate } from './update.ts'
import type { Action } from '../../shared/game.ts'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function api<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'No connection. Check your signal and try again.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'Something went wrong. Try again.')
  return data as T
}

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Try again.')

export type Live = {
  snap: Snapshot | null
  missing: boolean
  connected: boolean
  reopen: () => void
}

/** Follows one game live, as a player or a spectator, and gets back in after the phone sleeps or drops signal. */
export function useGame(code: string, watch = false): Live {
  const query = watch ? '?watch' : ''
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [missing, setMissing] = useState(false)
  const [connected, setConnected] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const reopen = useCallback(() => setAttempt((n) => n + 1), [])

  useEffect(() => {
    let stopped = false
    let source: EventSource | null = null
    let dropped = false
    let retry: ReturnType<typeof setTimeout> | undefined

    const open = async () => {
      // A stream can't report "no such game", so ask for the game first.
      try {
        const first = await api<Snapshot>('GET', `/games/${code}${query}`)
        if (stopped) return
        setSnap((old) => (old && old.version > first.version ? old : first))
      } catch (err) {
        if (stopped) return
        if (err instanceof ApiError && err.status === 404) return setMissing(true)
        setConnected(false)
        retry = setTimeout(open, 2000)
        return
      }
      source = new EventSource(`/api/games/${code}/stream${query}`)
      source.onopen = () => {
        setConnected(true)
        // The server drops every phone when a new version goes live.
        if (dropped) void checkForUpdate()
        dropped = false
      }
      source.onmessage = (e) => {
        const next = JSON.parse(e.data) as Snapshot
        setSnap((old) => (old && old.version > next.version ? old : next))
      }
      source.onerror = () => {
        dropped = true
        setConnected(false)
        source?.close()
        clearTimeout(retry)
        if (!stopped) retry = setTimeout(open, 1500)
      }
    }
    void open()
    return () => {
      stopped = true
      clearTimeout(retry)
      source?.close()
    }
  }, [code, query, attempt])

  useEffect(() => {
    // Phones freeze pages in the background without closing the stream.
    const onVisible = () => document.visibilityState === 'visible' && reopen()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [reopen])

  return { snap, missing, connected, reopen }
}

/** Sends moves one at a time and keeps the last refusal to show the player. */
export function useAct(code: string, version: number) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const send = async (action: Action) => {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      await api('POST', `/games/${code}/act`, { version, action })
    } catch (err) {
      setError(messageOf(err))
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  return { send, busy, error, clear: () => setError(null) }
}

/** True once `value` has been true for a while, so a locked phone isn't "gone". */
export function useSteady(value: boolean, ms: number) {
  const [steady, setSteady] = useState(false)
  useEffect(() => {
    if (!value) return setSteady(false)
    const t = setTimeout(() => setSteady(true), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return steady && value
}

/** Keeps the screen on during a game, where the browser allows it. */
export function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null
    let stopped = false
    const request = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        lock = await navigator.wakeLock?.request('screen')
        if (stopped) void lock?.release()
      } catch {
        // Refused on low battery. The game still works.
      }
    }
    void request()
    document.addEventListener('visibilitychange', request)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', request)
      void lock?.release()
    }
  }, [])
}
