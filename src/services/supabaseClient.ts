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

let runtimeConfig: { url: string; key: string } | null = null;
let cachedClient: SupabaseClient | null = null;
let cachedEndpointSig = '';

export function configureRuntimeSupabase(url: string, key: string): void {
  const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
  const cleanKey = String(key || '').trim();
  if (!cleanUrl || !cleanKey || isDisallowedPrivilegedKey(cleanKey)) {
    throw new Error('Configuração Supabase inválida.');
  }
  const nextSig = `${cleanUrl}|${cleanKey}`;
  runtimeConfig = { url: cleanUrl, key: cleanKey };
  if (cachedEndpointSig !== nextSig) {
    cachedClient = null;
    cachedEndpointSig = '';
  }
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
  const { url, key } = runtimeConfig;
  const sig = `${url}|${key}`;
  if (!cachedClient || cachedEndpointSig !== sig) {
    cachedEndpointSig = sig;
    cachedClient = createClient(url, key, {
      auth: {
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
