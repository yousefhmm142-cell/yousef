import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { config, isDemo } from '../config'

export const AUTH_STORAGE_KEY = 'm2-auth'

// A connection that stalls (a weak line, Wi-Fi handing over to mobile data) can leave a request open for
// minutes, and everything waiting its turn behind it. Files (storage) are left alone: they take as long
// as they take. A request that brings its own limit keeps it.
const limitFor = (path: string, own: boolean) => (path.startsWith('/auth/v1/') ? 10_000 : path.startsWith('/rest/v1/') && !own ? 60_000 : 0)

const limitedFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
  const limit = limitFor(new URL(url, location.href).pathname, !!init?.signal)
  if (!limit) return fetch(input, init)
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()
  const timer = window.setTimeout(abort, limit)
  try { return await fetch(input, { ...init, signal: controller.signal }) }
  finally { window.clearTimeout(timer); signal?.removeEventListener('abort', abort) }
}

let client: SupabaseClient | null = null

/** The Supabase client, or null in demo mode. Created on first use. */
export function getSupabase(): SupabaseClient | null {
  if (isDemo) return null
  client ??= createClient(config.supabaseUrl!, config.supabaseAnonKey!, {
    global: { fetch: limitedFetch },
    auth: { persistSession: true, autoRefreshToken: true, storageKey: AUTH_STORAGE_KEY },
  })
  return client
}
