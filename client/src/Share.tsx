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
