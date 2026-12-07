import {
  DieOrder,
  EnterpriseDatabase,
  ProductionStage,
  RealtimeSyncEvent,
  TenantAccount,
  UserRole,
} from '../types/order';
import { getSupabaseClient, hasRuntimeSupabaseConfig } from './supabaseClient';

const SUPABASE_CONFIG_KEY = 'facasflow_supabase_config_v1';
export const CLIENT_INSTANCE_ID = `client_${Math.random().toString(36).slice(2, 10)}`;

export interface SupabaseRealtimeConfig {
  url: string;
  anonKey: string;
  enabled: boolean;
}

export function getSupabaseConfig(): SupabaseRealtimeConfig {
  try {
    const raw = window.localStorage.getItem(SUPABASE_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SupabaseRealtimeConfig;
      if (parsed && typeof parsed.url === 'string' && typeof parsed.anonKey === 'string') {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return { url: '', anonKey: '', enabled: false };
}

export function saveSupabaseConfig(config: SupabaseRealtimeConfig): void {
  try {
    window.localStorage.setItem(SUPABASE_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore
  }
}

let activeSupabaseChannel: any = null;
let activeSupabaseClient: any = null;
let activeBroadcastChannel: BroadcastChannel | null = null;
let activeSubscriptionCount = 0;
let supabaseChannelChain: Promise<void> = Promise.resolve();

export function getActiveRealtimeChannelCount(): number {
  return activeSubscriptionCount;
}

export function isSupabaseCloudActive(): boolean {
  return Boolean(activeSupabaseClient && activeSupabaseChannel);
}

/**
 * Call Postgres RPC mover_faca(p_id, p_etapa, p_stage_updated_at) when Supabase is connected
 * and migrations/Auth are deployed. Gracefully returns null if schema/RPC is not yet deployed
 * so Broadcast + server sync still succeeds cleanly without breaking card moves.
 */
export async function moveOrderStageViaRpc(
  orderId: string,
  targetStage: ProductionStage,
  stageUpdatedAt: string
): Promise<{ version?: number; updated_at?: string } | null> {
  if (!activeSupabaseClient) return null;
  try {
    const { data, error } = await activeSupabaseClient.rpc('mover_faca', {
      p_id: orderId,
      p_etapa: targetStage,
      p_stage_updated_at: stageUpdatedAt,
    });
    if (error) {
      const code = String(error.code || '');
      const msg = String(error.message || '').toLowerCase();
      const isMissingSetup =
        code === 'PGRST202' ||
        code === 'PGRST205' ||
        code === 'PGRST301' ||
        code === '42883' ||
        code === '42P01' ||
        msg.includes('could not find') ||
        msg.includes('does not exist') ||
        msg.includes('não encontrada') ||
        msg.includes('sem permissão') ||
        msg.includes('permission denied') ||
        msg.includes('jwt');
      if (isMissingSetup) {
        return null;
      }
      throw error;
    }
    return data || null;
  } catch (err: any) {
    const msg = String(err?.message || '').toLowerCase();
    if (
      msg.includes('could not find') ||
      msg.includes('does not exist') ||
      msg.includes('404')
    ) {
      return null;
    }
    throw err;
  }
}

/**
 * Publish a real-time update across BroadcastChannel, localStorage event, and Supabase Broadcast.
 * Does NOT write to REST API.
 */
export function publishRealtimeUpdate(params: {
  company_id: string;
  section: 'esteira' | 'entregas' | 'retornos' | 'estoque' | 'notas' | 'financeiro' | 'equipe' | 'all';
  actionLabel: string;
  actorName: string;
  actorRole: UserRole;
  order?: DieOrder;
  deletedOrderUuid?: string;
  deletedOrderId?: string;
  deletedOrderUuids?: string[];
  deletedOrderIds?: string[];
  db?: EnterpriseDatabase;
}): void {
  const event: RealtimeSyncEvent = {
    eventId: `rt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    senderInstanceId: CLIENT_INSTANCE_ID,
    company_id: params.company_id,
    section: params.section,
    actionLabel: params.actionLabel,
    actorName: params.actorName,
    actorRole: params.actorRole,
    timestamp: new Date().toISOString(),
    order: params.order,
    deletedOrderUuid: params.deletedOrderUuid,
    deletedOrderId: params.deletedOrderId,
    deletedOrderUuids: params.deletedOrderUuids,
    deletedOrderIds: params.deletedOrderIds,
    db: params.db,
  };

  // 1. Native BroadcastChannel (Instant cross-tab sync)
  try {
    if (activeBroadcastChannel) {
      activeBroadcastChannel.postMessage(event);
    } else if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(`facasflow_rt_${params.company_id}`);
      ch.postMessage(event);
      ch.close();
    }
  } catch {
    // ignore
  }

  // 2. LocalStorage Realtime Event key (triggers 'storage' event in other tabs only)
  try {
    window.localStorage.setItem(
      `facasflow_rt_event_${params.company_id}`,
      JSON.stringify(event)
    );
  } catch {
    // ignore
  }

  // 3. Supabase Broadcast (real-time event across devices)
  try {
    if (activeSupabaseChannel) {
      activeSupabaseChannel.send({
        type: 'broadcast',
        event: 'facasflow_sync',
        payload: event,
      });
    }
  } catch {
    // ignore
  }
}

/**
 * Subscribe to real-time updates for a specific `company_id`.
 * Strictly read-only listener: updates local UI state only, never writes back to DB.
 */
export function subscribeToCompanyRealtime(
  company_id: string,
  onRemoteUpdate: (event: RealtimeSyncEvent) => void,
  onConnectionStatusChange?: (status: 'connected' | 'supabase_live' | 'reconnecting') => void,
  getLocalSnapshotForPeer?: () => EnterpriseDatabase | null
): () => void {
  let isDisposed = false;
  const seenEvents = new Set<string>();
  const repliedRequesters = new Set<string>();
  let localBroadcast: BroadcastChannel | null = null;
  let localSupabaseClient: any = null;
  let localSupabaseChannel: any = null;

  activeSubscriptionCount += 1;

  const handleIncoming = (rawEvent: any) => {
    if (isDisposed || !rawEvent) return;
    if (rawEvent.senderInstanceId && rawEvent.senderInstanceId === CLIENT_INSTANCE_ID) {
      return;
    }
    if (rawEvent.company_id !== company_id) return;
    if (rawEvent.eventId) {
      if (seenEvents.has(rawEvent.eventId)) return;
      seenEvents.add(rawEvent.eventId);
      if (seenEvents.size > 200) {
        const first = seenEvents.values().next().value;
        if (first) seenEvents.delete(first);
      }
    }
    const hasDeletePayload =
      Boolean(rawEvent.deletedOrderUuid) ||
      Boolean(rawEvent.deletedOrderId) ||
      (Array.isArray(rawEvent.deletedOrderUuids) && rawEvent.deletedOrderUuids.length > 0) ||
      (Array.isArray(rawEvent.deletedOrderIds) && rawEvent.deletedOrderIds.length > 0);
    if (!rawEvent.order && !hasDeletePayload && (!rawEvent.db || !Array.isArray(rawEvent.db.orders))) {
      return;
    }

    onRemoteUpdate(rawEvent as RealtimeSyncEvent);
  };

  // 1. BroadcastChannel
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      if (activeBroadcastChannel) {
        activeBroadcastChannel.close();
      }
      localBroadcast = new BroadcastChannel(`facasflow_rt_${company_id}`);
      localBroadcast.onmessage = (msg) => {
        handleIncoming(msg.data);
      };
      activeBroadcastChannel = localBroadcast;
      onConnectionStatusChange?.('connected');
    } catch {
      // ignore
    }
  }

  // 2. StorageEvent (fires only in OTHER tabs)
  const storageHandler = (e: StorageEvent) => {
    if (!e.newValue) return;
    if (e.key === `facasflow_rt_event_${company_id}`) {
      try {
        handleIncoming(JSON.parse(e.newValue));
      } catch {
        // ignore
      }
    }
  };
  window.addEventListener('storage', storageHandler);

  // 3. Server-Sent Events (SSE) for localhost / LAN server.cjs
  let sseSource: EventSource | null = null;
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const canUseSse =
    typeof EventSource !== 'undefined' &&
    Boolean(host) &&
    !host.endsWith('github.io') &&
    (host === 'localhost' ||
      host === '127.0.0.1' ||
      /^(\d{1,3}\.){3}\d{1,3}$/.test(host) ||
      Boolean(window.location.port));
  if (canUseSse) {
    try {
      sseSource = new EventSource(
        `/api/realtime?company_id=${encodeURIComponent(company_id)}`
      );
      sseSource.onopen = () => {
        if (!isDisposed) {
          onConnectionStatusChange?.('connected');
        }
      };
      sseSource.onmessage = (evt) => {
        try {
          handleIncoming(JSON.parse(evt.data));
        } catch {
          // ignore
        }
      };
      sseSource.onerror = () => {
        sseSource?.close();
        sseSource = null;
      };
    } catch {
      // ignore
    }
  }

  // 4. Supabase Realtime Channel (ordens_servico changes + broadcast)
  supabaseChannelChain = supabaseChannelChain
    .then(async () => {
      if (isDisposed || !hasRuntimeSupabaseConfig()) return;
      try {
        const client = getSupabaseClient();
        localSupabaseClient = client;
        activeSupabaseClient = client;

        if (activeSupabaseChannel) {
          const prevChannel = activeSupabaseChannel;
          activeSupabaseChannel = null;
          try {
            await client.removeChannel(prevChannel);
          } catch {
            // ignore
          }
        }

        if (isDisposed) return;

        const channel = client
          .channel(`facasflow_company_${company_id}`, {
            config: { broadcast: { self: false } },
          })
          .on('broadcast', { event: 'facasflow_sync' }, (payload: any) => {
            if (payload?.payload) {
              handleIncoming(payload.payload);
            }
          })
          .on('broadcast', { event: 'facasflow_sync_request' }, (payload: any) => {
            if (isDisposed || !getLocalSnapshotForPeer) return;
            const req = payload?.payload;
            const requesterId = req?.requesterId;
            if (
              !requesterId ||
              requesterId === CLIENT_INSTANCE_ID ||
              req?.company_id !== company_id ||
              repliedRequesters.has(requesterId)
            ) {
              return;
            }
            repliedRequesters.add(requesterId);
            if (repliedRequesters.size > 50) {
              const first = repliedRequesters.values().next().value;
              if (first) repliedRequesters.delete(first);
            }
            const snap = getLocalSnapshotForPeer();
            if (snap && Array.isArray(snap.orders) && snap.orders.length > 0) {
              channel.send({
                type: 'broadcast',
                event: 'facasflow_sync',
                payload: {
                  eventId: `peer_sync_${CLIENT_INSTANCE_ID}_${requesterId}`,
                  senderInstanceId: CLIENT_INSTANCE_ID,
                  company_id,
                  section: 'all',
                  actionLabel: '',
                  actorName: '',
                  actorRole: 'admin',
                  timestamp: new Date().toISOString(),
                  db: snap,
                } as RealtimeSyncEvent,
              });
            }
          })
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'ordens_servico',
              filter: `empresa_id=eq.${company_id}`,
            },
            (change: any) => {
              const row = change?.new;
              const oldRow = change?.old;
              if (change?.eventType === 'DELETE' || row?.deleted_at) {
                const deletedUuid = row?.id || oldRow?.id;
                if (deletedUuid) {
                  handleIncoming({
                    eventId: `pg_order_del_${deletedUuid}_${Date.now()}`,
                    company_id,
                    section: 'esteira',
                    actionLabel: '',
                    actorName: '',
                    actorRole: 'operador',
                    timestamp: row?.deleted_at || new Date().toISOString(),
                    deletedOrderUuid: deletedUuid,
                    deletedOrderId: row?.numero_os || oldRow?.numero_os,
                  });
                }
                return;
              }
              if (row && row.id && row.etapa && !row.deleted_at) {
                const woodNum = row.wood_mm != null ? Number(row.wood_mm) : undefined;
                handleIncoming({
                  eventId: `pg_order_${row.id}_v${row.version || row.updated_at || Date.now()}`,
                  company_id,
                  section: 'esteira',
                  actionLabel: '',
                  actorName: '',
                  actorRole: 'operador',
                  timestamp: row.updated_at || new Date().toISOString(),
                  order: {
                    id: row.numero_os || row.id,
                    dbUuid: row.id,
                    company_id: row.empresa_id,
                    companyId: row.cliente_codigo_legado || row.cliente_empresa_id || '',
                    companyUuid: row.cliente_empresa_id || undefined,
                    companyName: row.cliente_nome || '',
                    companyPhone: row.cliente_telefone || '',
                    toolDescription: row.descricao_ferramenta || '',
                    bladeMeters:
                      row.blade_meters != null ? Number(row.blade_meters) : undefined,
                    woodMm:
                      woodNum === 15 || woodNum === 18 || woodNum === 22
                        ? woodNum
                        : undefined,
                    amount: Number(row.valor) || 0,
                    paymentModality: row.forma_pagamento,
                    paymentStatus: row.status_pagamento,
                    stage: row.etapa,
                    stageUpdatedAt: row.etapa_atualizada_em || '',
                    stageHistory: Array.isArray(row.historico_etapas) ? row.historico_etapas : [],
                    version: Number(row.version) || 1,
                    updatedAt: row.updated_at || new Date().toISOString(),
                    createdAt: String(row.created_at || '').slice(0, 10),
                    dueDate: String(row.data_vencimento || '').slice(0, 10),
                    paidAt: row.data_pagamento ? String(row.data_pagamento).slice(0, 10) : undefined,
                    completedAt: row.concluida_em ? String(row.concluida_em) : undefined,
                    financialNotes: row.observacao_financeira || undefined,
                  },
                });
              }
            }
          )
          .subscribe((status: string) => {
            if (status === 'SUBSCRIBED' && !isDisposed) {
              onConnectionStatusChange?.('supabase_live');
            }
          });

        localSupabaseChannel = channel;
        activeSupabaseChannel = channel;
      } catch {
        // Fallback to local BroadcastChannel / SSE
      }
    })
    .catch(() => {
      // ignore chain rejection
    });

  return () => {
    isDisposed = true;
    activeSubscriptionCount = Math.max(0, activeSubscriptionCount - 1);
    window.removeEventListener('storage', storageHandler);
    if (sseSource) {
      sseSource.close();
      sseSource = null;
    }
    if (localBroadcast) {
      localBroadcast.close();
      if (activeBroadcastChannel === localBroadcast) {
        activeBroadcastChannel = null;
      }
      localBroadcast = null;
    }
    const clientToClose = localSupabaseClient;
    const chanToClose = localSupabaseChannel;
    if (chanToClose && activeSupabaseChannel === chanToClose) {
      activeSupabaseChannel = null;
    }
    localSupabaseChannel = null;
    if (clientToClose && chanToClose) {
      supabaseChannelChain = supabaseChannelChain
        .then(async () => {
          try {
            await clientToClose.removeChannel(chanToClose);
          } catch {
            // ignore
          }
        })
        .catch(() => {
          // ignore
        });
    }
  };
}

export function broadcastEmployeeRegistryUpdate(accounts: TenantAccount[]): void {
  try {
    window.localStorage.setItem(
      'facasflow_saas_tenants_v1',
      JSON.stringify(accounts)
    );
  } catch {
    // ignore
  }
}
