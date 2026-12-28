import { useState } from 'react'
import { campaignId } from './campaign'
import { auth, useEmulators } from './firebase'

// The Obsidian plugin opens this page with ?obsidian=<code>&vault=<name>. The GM presses the button
// and their sign-in goes straight back to Obsidian on this device. The plugin only accepts an answer
// carrying the code it just made, and the link can't lead anywhere but Obsidian.
const asked = new URLSearchParams(window.location.search)

export function ConnectObsidian() {
  const [code, setCode] = useState(asked.get('obsidian'))
  const [sent, setSent] = useState(false)
  if (!code) return null
  const vault = asked.get('vault') ?? ''
  const close = () => {
    const url = new URL(window.location.href)
    url.searchParams.delete('obsidian'); url.searchParams.delete('vault')
    window.history.replaceState(null, '', url)
    setCode(null)
  }
  const connect = () => {
    const user = auth.currentUser
    if (!user) return
    const { apiKey, projectId } = auth.app.options
    const q = Object.entries({ vault, code, token: user.refreshToken, key: apiKey ?? '', project: projectId ?? '', campaign: campaignId, ...(useEmulators && { local: '1' }) })
    window.location.href = `obsidian://campaign-console?${q.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`
    setSent(true)
  }
  return (
    <div className="gm-message" role="status">
      <span>{sent ? <>Sent. If your browser asks, let it open Obsidian.</>
        : <>Connect the Obsidian vault <b>{vault}</b> to this campaign? It will be able to read everything you can. Only do this if you just pressed Connect in Obsidian.</>}</span>{' '}
      <button className="primary" onClick={connect}>{sent ? 'Send again' : 'Connect Obsidian'}</button>{' '}
      <button onClick={close}>{sent ? 'Done' : 'Cancel'}</button>
    </div>
  )
}
