import { registerSW } from 'virtual:pwa-register'

declare const __BUILD_ID__: string

const stamp = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Gaza' })

/** When this copy of the site was built, e.g. «2 نوفمبر، 11:47 ص»: it moves with every update. */
export const buildLabel = () => {
  const id = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : ''
  const d = new Date(id)
  return Number.isNaN(d.getTime()) ? 'نسخة التطوير' : stamp.format(d)
}

let registration: ServiceWorkerRegistration | undefined
let applying = false
let checking: Promise<'current' | 'updating' | 'offline' | 'pending'> | undefined

/** What the newest published copy brings, in one line (from its version.json). */
let releaseNote = ''

async function latestBuild(): Promise<string | null> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch('/version.json', { cache: 'no-store', signal: controller.signal })
    if (!res.ok) return null
    const body = (await res.json()) as { id?: string; note?: string }
    if (typeof body.id !== 'string') return null
    if (body.id !== __BUILD_ID__ && typeof body.note === 'string') showNote(body.note)
    return body.id
  } catch { return null }
  finally { window.clearTimeout(timer) }
}

function waitForInstalledWorker(reg: ServiceWorkerRegistration): Promise<ServiceWorker | null> {
  if (reg.waiting) return Promise.resolve(reg.waiting)
  // A weak connection can leave the install pending. The previous worker stays active.
  return new Promise(resolve => {
    let installing: ServiceWorker | null = null
    function finish(worker: ServiceWorker | null) {
      window.clearTimeout(timer)
      reg.removeEventListener('updatefound', observe)
      installing?.removeEventListener('statechange', check)
      resolve(worker)
    }
    function check() {
      if (reg.waiting) finish(reg.waiting)
      else if (installing?.state === 'redundant') finish(null)
    }
    function observe() {
      installing?.removeEventListener('statechange', check)
      installing = reg.installing
      installing?.addEventListener('statechange', check)
      check()
    }
    const timer = window.setTimeout(() => finish(null), 40_000)
    reg.addEventListener('updatefound', observe)
    observe()
    void reg.update().then(check).catch(() => finish(null))
  })
}

async function applyUpdate(): Promise<'updating' | 'pending'> {
  if (!registration) return 'pending'
  const worker = await waitForInstalledWorker(registration)
  if (!worker) return 'pending'
  const previous = navigator.serviceWorker.controller
  if (worker.state !== 'installed') return 'pending'
  return new Promise(resolve => {
    function finish(result: 'updating' | 'pending') {
      window.clearTimeout(timer)
      navigator.serviceWorker.removeEventListener('controllerchange', change)
      applying = false
      resolve(result)
    }
    function change() {
      const next = navigator.serviceWorker.controller
      if (next && next !== previous) {
        finish('updating')
        window.location.reload()
      }
    }
    const timer = window.setTimeout(() => finish('pending'), 10_000)
    applying = true
    navigator.serviceWorker.addEventListener('controllerchange', change)
    try { worker.postMessage({ type: 'SKIP_WAITING' }) } catch { finish('pending') }
  })
}

function showNote(note: string) {
  releaseNote = note.slice(0, 200)
  const line = document.querySelector('#m2-update-bar small')
  if (line && releaseNote) line.textContent = releaseNote
}

function offerUpdate() {
  if (applying || document.getElementById('m2-update-bar')) return
  const bar = document.createElement('div')
  bar.id = 'm2-update-bar'
  bar.setAttribute('role', 'status')
  bar.innerHTML = '<span><b>يتوفر تحديث للنظام</b><small></small></span><button type="button">تحديث الآن</button><button type="button" class="m2-ub-x" aria-label="لاحقاً">✕</button>'
  const line = bar.querySelector('small')!
  // textContent, never innerHTML: the note comes from a file on the server.
  line.textContent = releaseNote || 'حدّث لما تخلص شغلك'
  const button = bar.querySelector('button')!
  button.addEventListener('click', async () => {
    button.disabled = true
    const label = button.textContent
    button.textContent = 'جاري التحديث…'
    const result = await checkNow()
    if (result === 'current') close()
    if (result === 'offline' || result === 'pending') {
      line.textContent = result === 'offline' ? 'ما قدرنا نوصل للموقع. جرّب لما يتحسن الاتصال.' : 'التحديث ما كمل. اضغط مرة ثانية.'
      button.textContent = label
      button.disabled = false
    }
  })
  function close() {
    bar.remove()
    document.documentElement.classList.remove('has-update-bar')
  }
  bar.querySelector('.m2-ub-x')!.addEventListener('click', close)
  document.body.appendChild(bar)
  document.documentElement.classList.add('has-update-bar')
}

/**
 * Last resort when the new worker will not install (a stuck or half-installed worker): the connection is
 * proven by fetching the page itself, then the old worker and its caches go and the page loads fresh from the
 * network. Saved work lives in IndexedDB, which this does not touch.
 */
async function reloadFresh(): Promise<'updating' | 'pending'> {
  try {
    const ok = await fetch('/', { cache: 'no-store' }).then((r) => r.ok).catch(() => false)
    if (!ok) return 'pending'
    const regs = await navigator.serviceWorker.getRegistrations()
    await Promise.all(regs.map((r) => r.unregister()))
    if ('caches' in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)))
  } catch {
    return 'pending'
  }
  window.location.reload()
  return 'updating'
}

export function checkNow(): Promise<'current' | 'updating' | 'offline' | 'pending'> {
  if (checking) return checking
  checking = (async () => {
    if (!navigator.onLine) return 'offline' as const
    const latest = await latestBuild()
    if (!latest) return 'offline' as const
    if (latest === __BUILD_ID__) return 'current' as const
    const applied = await applyUpdate()
    return applied === 'pending' ? reloadFresh() : applied
  })().finally(() => { checking = undefined })
  return checking
}

export function startUpdateChecks() {
  registerSW({
    immediate: true,
    onRegisteredSW(_url, reg) { registration = reg },
    onNeedRefresh() {
      offerUpdate()
      void latestBuild()
    },
    // Only the tab whose user asked to update reloads, after its new worker takes control.
    onNeedReload() {},
  })
  const check = async () => {
    if (import.meta.env.DEV || document.hidden || !navigator.onLine || applying) return
    const latest = await latestBuild()
    if (latest && latest !== __BUILD_ID__) offerUpdate()
  }
  void check()
  document.addEventListener('visibilitychange', () => void check())
  window.addEventListener('online', () => void check())
  window.setInterval(() => void check(), 60_000)
}
