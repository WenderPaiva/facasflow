import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  ShieldAlert,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  Company,
  DieOrder,
  ReturnStatus,
  WarrantyReturnRecord,
} from '../types/order';
import {
  formatBRL,
  MAX_RECENT_OPERATIONAL_ITEMS,
  nowTimestampBR,
  partitionWarrantyReturns,
  RETURN_STATUS_META,
  toISODate,
} from '../utils/financeEngine';

interface WarrantyReturnsSectionProps {
  orders: DieOrder[];
  returns: WarrantyReturnRecord[];
  globalSearchQuery?: string;
  companies?: Company[];
  onAddReturn: (record: Omit<WarrantyReturnRecord, 'id'>) => Promise<boolean> | boolean;
  onUpdateReturnStatus: (id: string, nextStatus: ReturnStatus) => Promise<void> | void;
  onDeleteReturn: (returnId: string) => Promise<void> | void;
}

export const WarrantyReturnsSection: React.FC<WarrantyReturnsSectionProps> = ({
  orders,
  returns,
  globalSearchQuery,
  companies = [],
  onAddReturn,
  onUpdateReturnStatus,
  onDeleteReturn,
}) => {
  const [selectedOrderId, setSelectedOrderId] = useState(orders[0]?.id || '');
  const [reason, setReason] = useState('');
  const [technicalAction, setTechnicalAction] = useState('');
  const [adjustmentAmount, setAdjustmentAmount] = useState('0');
  const [status, setStatus] = useState<ReturnStatus>('em_analise');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [isStoredOpen, setIsStoredOpen] = useState(false);

  useEffect(() => {
    if (orders.length > 0 && !orders.some((o) => o.id === selectedOrderId)) {
      setSelectedOrderId(orders[0].id);
    }
  }, [orders, selectedOrderId]);

  const selectedOrder = orders.find((o) => o.id === selectedOrderId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !selectedOrder || !reason.trim() || !technicalAction.trim()) return;

    const val = parseFloat(adjustmentAmount.replace(',', '.')) || 0;
    setIsSubmitting(true);
    try {
      const ok = await onAddReturn({
        orderId: selectedOrder.id,
        companyName: selectedOrder.companyName,
        toolDescription: selectedOrder.toolDescription,
        reason: reason.trim(),
        technicalAction: technicalAction.trim(),
        adjustmentAmount: val,
        status,
        createdAt: `${toISODate()}`,
        updatedAt: nowTimestampBR(),
      });
      if (ok !== false) {
        setReason('');
        setTechnicalAction('');
        setAdjustmentAmount('0');
        setStatus('em_analise');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStatusChange = async (id: string, nextStatus: ReturnStatus) => {
    if (busyKey) return;
    setBusyKey(`st:${id}`);
    try {
      await onUpdateReturnStatus(id, nextStatus);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (busyKey) return;
    setBusyKey(`del:${id}`);
    try {
      await onDeleteReturn(id);
    } finally {
      setBusyKey(null);
    }
  };

  const cleanQuery = (globalSearchQuery || '').trim().toLowerCase();

  const { storedReturns, visibleRecent, visibleStored } = useMemo(() => {
    const { recentReturns, storedReturns: storedList } = partitionWarrantyReturns(
      returns,
      MAX_RECENT_OPERATIONAL_ITEMS
    );

    if (!cleanQuery) {
      return {
        storedReturns: storedList,
        visibleRecent: recentReturns,
        visibleStored: storedList,
      };
    }

    const companyCnpjById = new Map<string, string>();
    const companyCnpjByName = new Map<string, string>();
    for (const comp of companies) {
      const cnpj = (comp.cnpj || '').trim();
      if (!cnpj) continue;
      if (comp.id) companyCnpjById.set(comp.id, cnpj);
      if (comp.dbUuid) companyCnpjById.set(comp.dbUuid, cnpj);
      if (comp.corporateName) {
        companyCnpjByName.set(comp.corporateName.trim().toLowerCase(), cnpj);
      }
    }

    const cnpjByOrderId = new Map<string, string>();
    for (const ord of orders) {
      const cnpj =
        (ord.companyId && companyCnpjById.get(ord.companyId)) ||
        (ord.companyUuid && companyCnpjById.get(ord.companyUuid)) ||
        (ord.companyName &&
          companyCnpjByName.get(ord.companyName.trim().toLowerCase())) ||
        '';
      if (cnpj) {
        cnpjByOrderId.set(ord.id, cnpj);
      }
    }

    const queryDigits = cleanQuery.replace(/\D/g, '');
    const allowDigitsCnpjMatch =
      queryDigits.length > 0 && !/[a-zÀ-ÿ]/i.test(cleanQuery);

    const matchesQuery = (ret: WarrantyReturnRecord): boolean => {
      const cnpj =
        cnpjByOrderId.get(ret.orderId) ||
        companyCnpjByName.get((ret.companyName || '').trim().toLowerCase()) ||
        '';
      const cnpjDigits = cnpj.replace(/\D/g, '');
      const matchesCnpj =
        cnpj.toLowerCase().includes(cleanQuery) ||
        (allowDigitsCnpjMatch && cnpjDigits.includes(queryDigits));

      return (
        ret.orderId.toLowerCase().includes(cleanQuery) ||
        ret.companyName.toLowerCase().includes(cleanQuery) ||
        matchesCnpj ||
        ret.toolDescription.toLowerCase().includes(cleanQuery) ||
        ret.reason.toLowerCase().includes(cleanQuery) ||
        ret.technicalAction.toLowerCase().includes(cleanQuery) ||
        ret.createdAt.toLowerCase().includes(cleanQuery) ||
        ret.updatedAt.toLowerCase().includes(cleanQuery)
      );
    };

    return {
      storedReturns: storedList,
      visibleRecent: recentReturns.filter(matchesQuery),
      visibleStored: storedList.filter(matchesQuery),
    };
  }, [returns, orders, companies, cleanQuery]);

  const effectiveStoredOpen =
    isStoredOpen || (Boolean(cleanQuery) && visibleStored.length > 0);
  const totalVisibleCount = visibleRecent.length + visibleStored.length;

  const renderReturnCard = (ret: WarrantyReturnRecord) => {
    const stMeta = RETURN_STATUS_META[ret.status];
    const isRowBusy = busyKey === `st:${ret.id}` || busyKey === `del:${ret.id}`;
    return (
      <div
        key={ret.id}
        className="p-5 rounded-3xl liquid-glass-subtle space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-lg bg-indigo-500/15 border border-indigo-300/60 font-mono text-xs font-bold text-indigo-800">
                {ret.orderId}
              </span>
              <span className="text-xs font-extrabold text-slate-900">
                {ret.companyName}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border flex items-center gap-1.5 ${stMeta.badgeClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${stMeta.dotClass}`} />
                {stMeta.label}
              </span>
            </div>
            <p className="text-xs font-medium text-slate-700 mt-1">
              {ret.toolDescription}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="text-right font-mono">
              <span
                className={`text-sm font-black block ${
                  ret.adjustmentAmount === 0
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }`}
              >
                {ret.adjustmentAmount === 0
                  ? 'R$ 0,00 Garantia'
                  : `Ajuste: ${formatBRL(ret.adjustmentAmount)}`}
              </span>
              <span className="text-[10px] font-medium text-slate-600">
                Atualizado: {ret.updatedAt}
              </span>
            </div>
            <button
              type="button"
              disabled={Boolean(busyKey)}
              onClick={() => void handleDelete(ret.id)}
              className="btn-compact min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:w-8 md:h-8 rounded-full bg-white/60 hover:bg-rose-500/20 disabled:opacity-50 text-slate-500 hover:text-rose-700 border border-white/75 flex items-center justify-center transition cursor-pointer shrink-0"
              title="Excluir registro de retorno"
              aria-label="Excluir registro de retorno"
            >
              {busyKey === `del:${ret.id}` ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600" />
              ) : (
                <Trash2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-2xl bg-white/55 border border-white/75">
            <span className="text-[10px] font-extrabold uppercase text-indigo-700 block mb-0.5">
              Motivo do Retorno:
            </span>
            <p className="text-slate-800 font-medium">{ret.reason}</p>
          </div>

          <div className="p-3 rounded-2xl bg-white/55 border border-white/75">
            <span className="text-[10px] font-extrabold uppercase text-emerald-700 block mb-0.5">
              O que foi feito e ajustado:
            </span>
            <p className="text-slate-800 font-medium">{ret.technicalAction}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['em_analise', 'em_ajuste', 'liberado'] as ReturnStatus[]).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  disabled={isRowBusy}
                  onClick={() => void handleStatusChange(ret.id, st)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border disabled:opacity-60 transition cursor-pointer ${
                    ret.status === st
                      ? 'bg-gradient-to-r from-indigo-600 to-indigo-700 text-white border-white/40 shadow-sm'
                      : 'liquid-glass-pill text-slate-700'
                  }`}
                >
                  {RETURN_STATUS_META[st].label}
                </button>
              )
            )}
          </div>

          {stMeta.next && (
            <button
              type="button"
              disabled={isRowBusy}
              onClick={() => void handleStatusChange(ret.id, stMeta.next!)}
              className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white border border-white/40 shadow-sm flex items-center gap-1 transition cursor-pointer"
            >
              <span>Avançar p/ {RETURN_STATUS_META[stMeta.next].label}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  };

  const inputClass =
    'liquid-glass-pill w-full min-h-[44px] px-3.5 py-2.5 text-base rounded-2xl text-slate-900 placeholder-slate-500 focus:ring-2 focus:ring-indigo-500/50 outline-none transition';

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-extrabold text-slate-900 tracking-tight frosted-text-depth">
          Retornos e Ajustes
        </h2>
        <p className="text-xs font-medium text-slate-700">
          Controle técnico de facas que retornaram para ajuste de vinco, reparo de lâmina ou modificação solicitada pelo cliente.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Card: Register Return */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 liquid-glass rounded-[28px] p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5 pb-3 border-b border-white/60">
            <div className="w-9 h-9 rounded-2xl bg-amber-500/15 border border-amber-300/60 flex items-center justify-center text-amber-700">
              <Wrench className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Registrar Retorno / Ajuste de Faca
              </h3>
              <p className="text-[11px] font-medium text-slate-600">
                Documente o motivo, o serviço executado e eventual custo adicional
              </p>
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1.5">
              1. OS Original e Empresa Cliente
            </label>
            <select
              value={selectedOrderId}
              onChange={(e) => setSelectedOrderId(e.target.value)}
              className={inputClass}
            >
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.id} - {o.companyName} - {o.toolDescription}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1.5">
              2. Motivo do Retorno
            </label>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ex: Ajuste de vinco, Lâmina fora de esquadro, Erro de medida"
              className={inputClass}
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1.5">
              3. Descrição Técnica do Reparo
            </label>
            <textarea
              rows={3}
              required
              value={technicalAction}
              onChange={(e) => setTechnicalAction(e.target.value)}
              placeholder="Descreva a troca de lâmina, calibragem de altura, borracha ejetora ou abertura de rasgo"
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1.5">
                4. Valor do Ajuste em R$
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={adjustmentAmount}
                onChange={(e) => setAdjustmentAmount(e.target.value)}
                placeholder="0,00"
                className={`${inputClass} font-mono font-bold`}
              />
              <span className="text-[10px] font-medium text-slate-600 mt-0.5 block">
                Use R$ 0,00 para ajuste em garantia sem custo
              </span>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1.5">
                5. Status do Retorno
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ReturnStatus)}
                className={inputClass}
              >
                {Object.entries(RETURN_STATUS_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || !selectedOrder}
            className="w-full py-3 rounded-full text-xs font-bold bg-gradient-to-r from-indigo-600 via-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 disabled:opacity-60 disabled:cursor-not-allowed text-white border border-white/40 shadow-lg shadow-indigo-600/30 flex items-center justify-center gap-2 transition cursor-pointer active:scale-95"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Registrando Retorno...</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>Registrar Ocorrência de Retorno</span>
              </>
            )}
          </button>
        </form>

        {/* Right Card: Returns History */}
        <div className="lg:col-span-7 liquid-glass rounded-[28px] p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-white/60">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Facas em Retorno / Histórico de Ajustes ({totalVisibleCount})
              </h3>
              <p className="text-xs font-medium text-slate-600">
                Acompanhe o diagnóstico técnico e libere novamente para o cliente
              </p>
            </div>
            <ShieldAlert className="w-5 h-5 text-amber-600" />
          </div>

          <div className="space-y-3.5">
            {visibleRecent.length === 0 && visibleStored.length === 0 ? (
              <div className="p-10 rounded-2xl border border-dashed border-white/70 text-center text-xs font-medium text-slate-600">
                {cleanQuery
                  ? `Nenhum retorno ou ajuste encontrado para "${globalSearchQuery?.trim()}".`
                  : 'Nenhum retorno ou ajuste registrado ainda.'}
              </div>
            ) : (
              <>
                {visibleRecent.map((ret) => renderReturnCard(ret))}

                {storedReturns.length > 0 &&
                  (!cleanQuery || visibleStored.length > 0) && (
                    <div className={visibleRecent.length > 0 ? 'pt-1.5' : ''}>
                      <div className="rounded-3xl liquid-glass-subtle border border-white/75 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setIsStoredOpen((prev) => !prev)}
                          aria-expanded={effectiveStoredOpen}
                          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/40 transition cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-xl bg-slate-700/10 border border-slate-400/40 flex items-center justify-center text-slate-700 shrink-0">
                              <Archive className="w-4 h-4" />
                            </div>
                            <div>
                              <span className="text-xs font-extrabold text-slate-900 block">
                                Facas Armazenadas ({visibleStored.length})
                              </span>
                              <span className="text-[11px] font-medium text-slate-600 block">
                                Ocorrências anteriores além dos {MAX_RECENT_OPERATIONAL_ITEMS} retornos mais recentes
                              </span>
                            </div>
                          </div>
                          <span className="w-7 h-7 rounded-full bg-white/65 border border-white/80 flex items-center justify-center text-slate-700 shrink-0">
                            {effectiveStoredOpen ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </span>
                        </button>

                        {effectiveStoredOpen && (
                          <div className="p-3.5 pt-2 space-y-3.5 border-t border-white/55">
                            {visibleStored.map((ret) => renderReturnCard(ret))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
