import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Notice, Sheet } from './ui.tsx'

/** The code of the game a scanned QR code leads to, if it is one of ours. */
function gameIn(text: string) {
  const url = URL.canParse(text) ? new URL(text) : null
  if (url?.origin !== location.origin) return null
  return url.pathname.match(/^\/g\/([a-z]{5})\/?$/i)?.[1]!.toUpperCase() ?? null
}

function cameraProblem(err: unknown) {
  const name = err instanceof DOMException ? err.name : ''
  if (name === 'NotAllowedError') return "Battle Darts isn't allowed to use the camera. Allow it in your phone's settings, then try again."
  if (name === 'NotFoundError') return 'There is no camera on this device.'
  return "The camera didn't open. Close this and try again."
}

/** Reads a game's QR code inside the app. The phone's own camera app would open the browser instead. */
export function Scan({ found, onClose }: { found: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [wrong, setWrong] = useState(false)
  const onFound = useEffectEvent(found)

  useEffect(() => {
    let stopped = false
    let stream: MediaStream | undefined
    let timer: ReturnType<typeof setTimeout> | undefined

    const start = async () => {
      try {
        // Safari can't read QR codes by itself, so every phone uses the same reader.
        const reader = import('jsqr')
        reader.catch(() => {}) // Reported below, after the camera has answered.
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (stopped) return stream.getTracks().forEach((t) => t.stop())
        const view = video.current!
        view.srcObject = stream
        await view.play()
        const { default: jsQR } = await reader
        const canvas = document.createElement('canvas')
        const pen = canvas.getContext('2d', { willReadFrequently: true })!

        const look = () => {
          if (stopped) return
          if (view.videoWidth > 0) {
            const scale = Math.min(1, 640 / Math.max(view.videoWidth, view.videoHeight))
            canvas.width = Math.round(view.videoWidth * scale)
            canvas.height = Math.round(view.videoHeight * scale)
            pen.drawImage(view, 0, 0, canvas.width, canvas.height)
            const { data, width, height } = pen.getImageData(0, 0, canvas.width, canvas.height)
            const qr = jsQR(data, width, height, { inversionAttempts: 'dontInvert' })
            if (qr?.data) {
              const code = gameIn(qr.data)
              if (code) return onFound(code)
              setWrong(true)
            }
          }
          timer = setTimeout(look, 150)
        }
        look()
      } catch (err) {
        if (!stopped) setProblem(cameraProblem(err))
      }
    }
    void start()
    return () => {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  return (
    <Sheet title="Scan to join a game" onClose={onClose}>
      {problem ? (
        <Notice>{problem}</Notice>
      ) : (
        <>
          <video ref={video} className="camera" muted playsInline aria-label="Camera" />
          <p className="quiet" role="status">
            {wrong ? "That isn't a Battle Darts game. Point at the QR code on the host's phone." : "Point the camera at the QR code on the host's phone."}
          </p>
        </>
      )}
    </Sheet>
  )
}
