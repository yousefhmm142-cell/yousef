import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { config, isDemo } from '../config'

export const AUTH_STORAGE_KEY = 'm2-auth'

const authFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (!new URL(url, location.href).pathname.startsWith('/auth/v1/')) return fetch(input, init)
  const controller = new AbortController()
  const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()
  const timer = window.setTimeout(abort, 10_000)
  try { return await fetch(input, { ...init, signal: controller.signal }) }
  finally { window.clearTimeout(timer); signal?.removeEventListener('abort', abort) }
}

let client: SupabaseClient | null = null

/** The Supabase client, or null in demo mode. Created on first use. */
export function getSupabase(): SupabaseClient | null {
  if (isDemo) return null
  client ??= createClient(config.supabaseUrl!, config.supabaseAnonKey!, {
    global: { fetch: authFetch },
    auth: { persistSession: true, autoRefreshToken: true, storageKey: AUTH_STORAGE_KEY },
  })
  return client
}
