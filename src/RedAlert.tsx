import { useEffect, useState } from 'react'
import * as act from './actions'

// Red alert turns every open console red. The Captain and the GM can switch it.
export function useRedAlert(on: boolean) {
  useEffect(() => {
    document.documentElement.classList.toggle('red-alert', on)
    return () => document.documentElement.classList.remove('red-alert')
  }, [on])
}

export function RedAlertSwitch({ on }: { on: boolean }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const flip = () => {
    setBusy(true); setError('')
    act.setRedAlert(!on).catch((e) => setError(e.message ?? String(e))).finally(() => setBusy(false))
  }
  return (
    <div className="alert-switch">
      <button role="switch" aria-checked={on} aria-label="Red alert" disabled={busy} onClick={flip}><i /></button>
      <span><b>Red alert</b><small className="muted">{on ? 'Every console is red. Switch off to stand down.' : 'Turns every console red and sounds the klaxon in Discord.'}</small></span>
      {error && <p className="bad-text">{error}</p>}
    </div>
  )
}
