import { useEffect } from 'react'

/**
 * Keeps an open page on the latest version. The server never lets index.html be
 * cached, but a phone brings a home screen app back from memory without asking
 * for it again. So ask each time the app comes back into view.
 */

const TRIED = 'updated-to'
let unsaved = 0
let waiting = false

/** The scripts and styles this page is running. Their names change with every build. */
const running = () =>
  [...document.querySelectorAll('script[src^="/assets/"], link[rel="stylesheet"][href^="/assets/"]')].map(
    (el) => el.getAttribute('src') ?? el.getAttribute('href')!,
  )

const typing = () => [...document.querySelectorAll('input')].some((input) => input.value !== '')

export async function checkForUpdate() {
  const mine = running()
  if (mine.length === 0) return // Development server.
  let latest: string
  try {
    const res = await fetch('/', { cache: 'no-store' })
    if (!res.ok) return
    latest = await res.text()
  } catch {
    return // No signal. The next look will do.
  }
  if (!latest.includes('id="root"') || mine.every((file) => latest.includes(file))) return
  if (unsaved > 0 || typing()) {
    waiting = true
    return
  }
  // Once per version, so that a page that can't update doesn't reload forever.
  if (sessionStorage.getItem(TRIED) === latest) return
  sessionStorage.setItem(TRIED, latest)
  location.reload()
}

export function watchForUpdates() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkForUpdate()
  })
  addEventListener('pageshow', (e) => {
    if (e.persisted) void checkForUpdate()
  })
}

/** Holds an update back while darts are entered but not sent. */
export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return
    unsaved++
    return () => {
      unsaved--
      if (!waiting) return
      waiting = false
      // After this render, when the finished form has gone from the page.
      setTimeout(() => void checkForUpdate())
    }
  }, [dirty])
}
