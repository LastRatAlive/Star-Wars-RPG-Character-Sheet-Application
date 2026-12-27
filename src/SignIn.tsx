import { GoogleAuthProvider, signInWithCredential, signInWithPopup } from 'firebase/auth'
import { useEffect, useRef, useState } from 'react'
import { auth, google } from './firebase'
import { isInAppBrowser } from './rules/browser'

// Google's own button hands its answer straight to this page. Firebase's pop-up goes through a page
// on another address that must remember the sign-in, and iPhones can lose that. The pop-up stays as a backup.
type Gsi = {
  initialize(o: { client_id: string; callback: (r: { credential: string }) => void }): void
  renderButton(el: HTMLElement, o: Record<string, string | number>): void
}
const gsi = () => (window as { google?: { accounts?: { id?: Gsi } } }).google?.accounts?.id
const CLIENT_ID: string | undefined = import.meta.env.VITE_GOOGLE_CLIENT_ID

let loading: Promise<Gsi> | undefined
function loadGsi(): Promise<Gsi> {
  loading ??= new Promise<Gsi>((resolve, reject) => {
    const fail = () => { loading = undefined; s.remove(); reject(new Error('Google sign-in did not load')) }
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => { const id = gsi(); if (id) resolve(id); else fail() }
    s.onerror = fail
    document.head.append(s)
  })
  return loading
}

export function SignIn() {
  const box = useRef<HTMLDivElement>(null)
  const [direct, setDirect] = useState(!!CLIENT_ID)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!CLIENT_ID) return
    let live = true
    loadGsi().then((id) => {
      if (!live || !box.current) return
      id.initialize({
        client_id: CLIENT_ID,
        callback: (r) => {
          setFailed(false)
          signInWithCredential(auth, GoogleAuthProvider.credential(r.credential)).catch(() => setFailed(true))
        },
      })
      id.renderButton(box.current, { type: 'standard', theme: 'filled_black', size: 'large', text: 'signin_with', width: 240 })
    }).catch(() => { if (live) setDirect(false) })
    return () => { live = false }
  }, [])

  const popup = () => {
    setFailed(false)
    signInWithPopup(auth, google).catch((e: { code?: string }) => {
      // Closing the window or pressing twice isn't a failure.
      if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') setFailed(true)
    })
  }

  return (
    <div className="signin">
      {isInAppBrowser(navigator.userAgent) &&
        <p className="signin-note">This page is open inside another app, where Google sign-in often fails. Open it in Safari or Chrome instead.</p>}
      {direct && <div ref={box} className="signin-google" />}
      {direct
        ? <button className="signin-other" onClick={popup}>Button not working? Try the other way</button>
        : <button className="primary" onClick={popup}>Sign in with Google</button>}
      {failed && <p className="signin-note" role="alert">Sign-in didn't finish. Copy this page's address into Safari or Chrome, not a private tab, and try again.</p>}
    </div>
  )
}
