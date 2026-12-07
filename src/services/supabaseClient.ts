import { createClient, SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseClientConfig {
  url: string;
  anonKey: string;
  enabled: boolean;
}

function isDisallowedPrivilegedKey(key: string): boolean {
  try {
    const parts = key.split('.');
    if (parts.length !== 3) return false;
    const payload = JSON.parse(
      atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))
    );
    return payload?.role === ['service', 'role'].join('_');
  } catch {
    return false;
  }
}

// Hospedagem estática (GitHub Pages): não existe backend /api/*, então a
// autenticação acontece direto no Supabase Auth usando apenas a chave
// PUBLISHABLE (pública por design; o acesso aos dados é protegido por RLS).
// NUNCA coloque a chave service_role aqui.
export const STATIC_SUPABASE_URL = 'https://apnityirmkfuuokcpbpm.supabase.co';
export const STATIC_SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_tZAalUZ5CmjuxULkFHEX-g_PIDuZMmp';
const STATIC_AUTH_STORAGE_KEY = 'facasflow_sb_auth_static_v1';

export function isStaticHosting(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  const host = String(window.location.hostname || '').toLowerCase();
  return host.endsWith('.github.io');
}

let runtimeConfig: { url: string; key: string; persist: boolean } | null = null;
let cachedClient: SupabaseClient | null = null;
let cachedEndpointSig = '';

export function configureRuntimeSupabase(
  url: string,
  key: string,
  options: { persistSession?: boolean } = {}
): void {
  const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
  const cleanKey = String(key || '').trim();
  if (!cleanUrl || !cleanKey || isDisallowedPrivilegedKey(cleanKey)) {
    throw new Error('Configuração Supabase inválida.');
  }
  const persist = Boolean(options.persistSession);
  const nextSig = `${cleanUrl}|${cleanKey}|${persist ? 'p' : 'm'}`;
  runtimeConfig = { url: cleanUrl, key: cleanKey, persist };
  if (cachedEndpointSig !== nextSig) {
    cachedClient = null;
    cachedEndpointSig = '';
  }
}

export function configureStaticSupabase(): void {
  configureRuntimeSupabase(STATIC_SUPABASE_URL, STATIC_SUPABASE_PUBLISHABLE_KEY, {
    persistSession: true,
  });
}

export function clearRuntimeSupabase(): void {
  runtimeConfig = null;
  cachedClient = null;
  cachedEndpointSig = '';
}

export function hasRuntimeSupabaseConfig(): boolean {
  return Boolean(runtimeConfig && runtimeConfig.url && runtimeConfig.key);
}

export function getSupabaseClient(): SupabaseClient {
  if (!runtimeConfig) {
    throw new Error('Sessão Supabase não inicializada.');
  }
  const { url, key, persist } = runtimeConfig;
  const sig = `${url}|${key}|${persist ? 'p' : 'm'}`;
  if (!cachedClient || cachedEndpointSig !== sig) {
    cachedEndpointSig = sig;
    cachedClient = createClient(url, key, {
      auth: persist
        ? {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: false,
            storageKey: STATIC_AUTH_STORAGE_KEY,
          }
        : {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
      realtime: {
        params: { eventsPerSecond: 20 },
      },
    });
  }
  return cachedClient;
}
