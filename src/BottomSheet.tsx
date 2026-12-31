import { useEffect, useRef, type ReactNode } from 'react'

// A panel that slides up from the bottom of a phone screen. Closes with its button, the back
// area, or Escape. (Closing a file window also sends a cancel, which isn't for the panel.) The browser's own dialog keeps focus inside it.
// Whoever opened it may refuse to close, to ask first. Pressing Escape twice shuts the dialog
// anyway, so if it's still wanted it opens again.
export function BottomSheet({ title, onClose, footer, wide, children }: { title: string; wide?: boolean; onClose: () => void; footer?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => d?.close() }, [])
  return (
    <dialog ref={ref} className={wide ? 'sheet-up wide' : 'sheet-up'} aria-label={title} onCancel={(e) => { if (e.target !== e.currentTarget) return; e.preventDefault(); onClose() }} onClose={(e) => { const d = e.currentTarget; if (e.target === d && d.isConnected && !d.open) d.showModal() }} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sheet-up-in">
        <div className="sheet-up-head"><h2>{title}</h2><button onClick={onClose}>Close</button></div>
        <div className="sheet-up-body">{children}</div>
        {footer && <div className="sheet-up-foot">{footer}</div>}
      </div>
    </dialog>
  )
}
