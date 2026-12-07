import { supabase } from '../supabaseClient'

// Signs a person out after 30 minutes with no touch, click, key press or scroll.
// A one-minute warning appears first. Helps on shared classroom computers.
const IDLE_LIMIT_MS = 30 * 60 * 1000
const WARN_BEFORE_MS = 60 * 1000

let lastActivity = Date.now()
let signedIn = false
let warningEl: HTMLDivElement | null = null

function showWarning(show: boolean) {
  if (typeof document === 'undefined') return
  if (show && !warningEl) {
    warningEl = document.createElement('div')
    warningEl.textContent = 'You will be signed out in 1 minute because of inactivity. Tap anywhere to stay signed in.'
    warningEl.style.cssText = 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:#7c2d12;color:#fff;padding:12px 18px;border-radius:12px;font:600 14px system-ui,sans-serif;z-index:99999;box-shadow:0 6px 24px #0006'
    document.body.appendChild(warningEl)
  } else if (!show && warningEl) {
    warningEl.remove()
    warningEl = null
  }
}

function markActive() {
  lastActivity = Date.now()
  showWarning(false)
}

if (typeof window !== 'undefined') {
  ;['mousedown', 'mousemove', 'keydown', 'touchstart', 'scroll', 'click'].forEach(evt =>
    window.addEventListener(evt, markActive, { passive: true })
  )

  supabase.auth.onAuthStateChange((_event, session) => {
    signedIn = Boolean(session)
    if (signedIn) markActive()
    else showWarning(false)
  })

  window.setInterval(async () => {
    if (!signedIn) return
    const idle = Date.now() - lastActivity
    if (idle >= IDLE_LIMIT_MS) {
      showWarning(false)
      signedIn = false
      try { await supabase.auth.signOut() } catch { /* ignore */ }
      window.location.reload()
    } else if (idle >= IDLE_LIMIT_MS - WARN_BEFORE_MS) {
      showWarning(true)
    }
  }, 15000)
}
