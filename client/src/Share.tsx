import QRCode from 'qrcode'
import { useMemo } from 'react'

/** Opens WhatsApp or the mail app with the message and link filled in. The sender picks who gets it. */
export function SendButtons({ subject, text, url }: { subject: string; text: string; url: string }) {
  const message = encodeURIComponent(`${text}\r\n\r\n${url}`)
  return (
    <div className="side-by-side">
      <a className="button" href={`https://wa.me/?text=${message.replaceAll('%0D', '')}`} target="_blank" rel="noreferrer">
        WhatsApp
      </a>
      <a className="button" href={`mailto:?subject=${encodeURIComponent(subject)}&body=${message}`}>
        E-mail
      </a>
    </div>
  )
}

export function QR({ url, label }: { url: string; label: string }) {
  const { size, path } = useMemo(() => {
    const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' })
    let d = ''
    for (let y = 0; y < modules.size; y++)
      for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`
    return { size: modules.size, path: d }
  }, [url])
  return (
    <svg className="qr" viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label={label}>
      <path d={path} />
    </svg>
  )
}
