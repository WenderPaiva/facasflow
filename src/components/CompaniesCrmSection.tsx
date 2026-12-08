import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  ChevronDown,
  Edit3,
  Layers,
  Loader2,
  MapPin,
  Phone,
  Plus,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { Company, DieOrder, PaymentModality } from '../types/order';
import {
  formatBRL,
  formatDateBR,
  PAYMENT_MODALITY_META,
  PRODUCTION_STAGES,
} from '../utils/financeEngine';

interface CompaniesCrmSectionProps {
  companies: Company[];
  orders: DieOrder[];
  selectedCompanyId: string | null;
  searchQuery?: string;
  totalCompaniesCount?: number;
  onSelectCompany: (id: string) => void;
  onAddCompany: (company: Omit<Company, 'id'>) => Promise<boolean> | boolean;
  onUpdateCompany?: (
    companyId: string,
    company: Omit<Company, 'id'>
  ) => Promise<boolean> | boolean;
  onDeleteCompany: (companyId: string) => Promise<void> | void;
  onDeleteOrder: (orderId: string) => Promise<void> | void;
  onAddDieForCompany?: (
    company: Company,
    toolDescription: string,
    amount: number,
    modality: PaymentModality
  ) => Promise<boolean> | boolean;
}

export const CompaniesCrmSection: React.FC<CompaniesCrmSectionProps> = ({
  companies,
  orders,
  selectedCompanyId,
  searchQuery = '',
  totalCompaniesCount,
  onSelectCompany,
  onAddCompany,
  onUpdateCompany,
  onDeleteCompany,
  onDeleteOrder,
}) => {
  const activeCompany =
    companies.find((c) => c.id === selectedCompanyId) || companies[0] || null;

  const hasSearchQuery = Boolean(searchQuery && searchQuery.trim().length > 0);
  const totalCount = totalCompaniesCount ?? companies.length;

  const [isCompaniesOpen, setIsCompaniesOpen] = useState(false);
  const prevHasSearchRef = useRef(false);

  useEffect(() => {
    if (hasSearchQuery && !prevHasSearchRef.current) {
      setIsCompaniesOpen(true);
    } else if (!hasSearchQuery && prevHasSearchRef.current) {
      setIsCompaniesOpen(false);
    }
    prevHasSearchRef.current = hasSearchQuery;
  }, [hasSearchQuery]);

  const [showNewCompanyForm, setShowNewCompanyForm] = useState(
    totalCount === 0 && !hasSearchQuery
  );
  const [editingCompanyId, setEditingCompanyId] = useState<string | null>(null);
  const [newCorpName, setNewCorpName] = useState('');
  const [newCnpj, setNewCnpj] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newContact, setNewContact] = useState('');
  const [newCity, setNewCity] = useState('');

  const formRef = useRef<HTMLFormElement | null>(null);

  const [isSavingCompany, setIsSavingCompany] = useState(false);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  const ordersByCompanyId = useMemo(() => {
    const map = new Map<string, DieOrder[]>();
    for (const o of orders) {
      const list = map.get(o.companyId);
      if (list) list.push(o);
      else map.set(o.companyId, [o]);
    }
    return map;
  }, [orders]);

  const resetCompanyForm = () => {
    setEditingCompanyId(null);
    setNewCorpName('');
    setNewCnpj('');
    setNewPhone('');
    setNewContact('');
    setNewCity('');
    setShowNewCompanyForm(false);
  };

  const openNewCompanyForm = () => {
    setEditingCompanyId(null);
    setNewCorpName('');
    setNewCnpj('');
    setNewPhone('');
    setNewContact('');
    setNewCity('');
    setShowNewCompanyForm((prev) => (editingCompanyId !== null ? true : !prev));
  };

  const openEditCompanyForm = (comp: Company) => {
    onSelectCompany(comp.id);
    setEditingCompanyId(comp.id);
    setNewCorpName(comp.corporateName || '');
    setNewCnpj(comp.cnpj || '');
    setNewPhone(comp.phone || '');
    setNewContact(comp.contactName || '');
    setNewCity(comp.city || '');
    setShowNewCompanyForm(true);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };

  const handleCompanySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingCompany || !newCorpName.trim()) return;
    setIsSavingCompany(true);
    try {
      if (editingCompanyId && onUpdateCompany) {
        const ok = await onUpdateCompany(editingCompanyId, {
          corporateName: newCorpName.trim(),
          cnpj: newCnpj.trim(),
          phone: newPhone.trim(),
          contactName: newContact.trim(),
          city: newCity.trim() || undefined,
        });
        if (ok !== false) {
          resetCompanyForm();
        }
      } else {
        const ok = await onAddCompany({
          corporateName: newCorpName.trim(),
          cnpj: newCnpj.trim() || '00.000.000/0001-00',
          phone: newPhone.trim() || '(11) 99999-0000',
          contactName: newContact.trim() || 'Compras / PCP',
          city: newCity.trim() || undefined,
        });
        if (ok !== false) {
          resetCompanyForm();
        }
      }
    } finally {
      setIsSavingCompany(false);
    }
  };

  const handleDeleteComp = async (companyId: string) => {
    const key = `comp:${companyId}`;
    if (deletingKey) return;
    setDeletingKey(key);
    try {
      await onDeleteCompany(companyId);
      if (editingCompanyId === companyId) {
        resetCompanyForm();
      }
    } finally {
      setDeletingKey(null);
    }
  };

  const handleDeleteOrd = async (orderId: string) => {
    const key = `ord:${orderId}`;
    if (deletingKey) return;
    setDeletingKey(key);
    try {
      await onDeleteOrder(orderId);
    } finally {
      setDeletingKey(null);
    }
  };

  const companyOrders = useMemo(
    () => (activeCompany ? ordersByCompanyId.get(activeCompany.id) || [] : []),
    [activeCompany, ordersByCompanyId]
  );
  const companyTotalValue = useMemo(
    () => companyOrders.reduce((acc, o) => acc + (o.amount || 0), 0),
    [companyOrders]
  );

  const inputClass =
    'liquid-glass-pill w-full min-h-[44px] px-3.5 py-2.5 text-base rounded-2xl text-slate-900 placeholder-slate-500 focus:ring-2 focus:ring-indigo-500/50 outline-none transition';

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 tracking-tight frosted-text-depth">
            Cadastro de Empresas
          </h2>
          <p className="text-xs font-medium text-slate-700">
            Selecione uma empresa para consultar os dados cadastrais e todo o histórico de facas associadas.
          </p>
        </div>

        <button
          type="button"
          onClick={openNewCompanyForm}
          className="liquid-glass-pill inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-bold text-slate-900 hover:text-indigo-700 transition cursor-pointer"
        >
          <Plus className="w-4 h-4 text-indigo-600" />
          <span>{showNewCompanyForm && !editingCompanyId ? 'Fechar Formulário' : 'Nova Empresa Cliente'}</span>
        </button>
      </div>

      {/* Collapsible New / Edit Company Liquid Glass Card */}
      {showNewCompanyForm && (
        <form
          ref={formRef}
          onSubmit={handleCompanySubmit}
          className="liquid-glass rounded-[28px] p-6 space-y-4 ring-2 ring-indigo-400/40"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h3 className="text-sm font-extrabold text-indigo-700">
                {editingCompanyId
                  ? 'Editar Empresa'
                  : 'Cadastrar Nova Empresa / Gráfica Cliente'}
              </h3>
              {editingCompanyId && (
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-300/60 font-mono text-[10px] font-bold text-indigo-800">
                  {editingCompanyId}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={resetCompanyForm}
              className="w-8 h-8 rounded-full bg-white/60 hover:bg-slate-200/60 text-slate-500 hover:text-slate-800 border border-white/75 flex items-center justify-center transition cursor-pointer shrink-0"
              title="Fechar formulário"
              aria-label="Fechar formulário"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <input
              type="text"
              required
              value={newCorpName}
              onChange={(e) => setNewCorpName(e.target.value)}
              placeholder="Razão Social / Nome Fantasia *"
              className={inputClass}
            />
            <input
              type="text"
              value={newCnpj}
              onChange={(e) => setNewCnpj(e.target.value)}
              placeholder="CNPJ (ex: 14.528.910/0001-42)"
              className={inputClass}
            />
            <input
              type="text"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="Telefone / WhatsApp"
              className={inputClass}
            />
            <input
              type="text"
              value={newContact}
              onChange={(e) => setNewContact(e.target.value)}
              placeholder="Responsável (Compras / PCP)"
              className={inputClass}
            />
            <input
              type="text"
              value={newCity}
              onChange={(e) => setNewCity(e.target.value)}
              placeholder="Cidade / Endereço (ex: Goiânia - GO)"
              className={inputClass}
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={resetCompanyForm}
              className="liquid-glass-pill px-4 py-2.5 rounded-full text-xs font-bold text-slate-700 hover:text-slate-900 transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSavingCompany}
              className="px-5 py-2.5 rounded-full text-xs font-bold bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 disabled:opacity-60 disabled:cursor-not-allowed text-white border border-white/40 shadow-md inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              {isSavingCompany ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <span>{editingCompanyId ? 'Salvar Alterações' : 'Salvar Empresa'}</span>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Subseção Colapsável "Empresas" + Ficha de Ferramental */}
      {totalCount === 0 && !hasSearchQuery ? (
        <div className="liquid-glass rounded-[28px] p-10 border-dashed text-center space-y-2">
          <Building2 className="w-8 h-8 text-indigo-600 mx-auto" />
          <h3 className="text-sm font-extrabold text-slate-900">
            Nenhuma empresa cadastrada ainda
          </h3>
          <p className="text-xs font-medium text-slate-600 max-w-md mx-auto">
            Utilize o formulário acima ou o botão &quot;Nova OS&quot; para cadastrar seu primeiro cliente e iniciar o controle de ferramental.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Pill / Drawer Gatilho + Accordion (inicia recolhido por padrão) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsCompaniesOpen((prev) => !prev)}
                aria-expanded={isCompaniesOpen}
                className={`min-h-[44px] md:min-h-[40px] px-4 py-2 rounded-full text-xs font-bold inline-flex items-center gap-2 transition cursor-pointer ${
                  isCompaniesOpen
                    ? 'bg-gradient-to-r from-slate-700 to-slate-800 text-white shadow-md border border-white/40'
                    : 'liquid-glass-pill text-slate-700 hover:bg-white/70'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Empresas</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                    isCompaniesOpen
                      ? 'bg-white/25 text-white'
                      : 'bg-white/65 text-slate-800 border border-white/80'
                  }`}
                >
                  {companies.length}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    isCompaniesOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            <div
              className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                isCompaniesOpen
                  ? 'grid-rows-[1fr] opacity-100'
                  : 'grid-rows-[0fr] opacity-0 pointer-events-none'
              }`}
            >
              <div className="overflow-hidden">
                <div className="pt-1 pb-1">
                  {companies.length === 0 ? (
                    <div className="liquid-glass rounded-[24px] p-6 text-center text-xs font-medium text-slate-600">
                      Nenhuma empresa encontrada para &quot;{searchQuery.trim()}&quot;.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                      {companies.map((comp) => {
                        const linked = ordersByCompanyId.get(comp.id) || [];
                        const sumVal = linked.reduce((acc, o) => acc + (o.amount || 0), 0);
                        const isSelected = activeCompany?.id === comp.id;
                        const isDeletingThis = deletingKey === `comp:${comp.id}`;

                        return (
                          <div
                            key={comp.id}
                            onClick={() => onSelectCompany(comp.id)}
                            className={`liquid-glass rounded-[26px] p-5 transition-all cursor-pointer ${
                              isSelected
                                ? 'ring-2 ring-indigo-500/70 bg-white/45'
                                : 'hover:bg-white/35'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-start gap-3">
                                <div
                                  className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border ${
                                    isSelected
                                      ? 'bg-gradient-to-br from-indigo-600 to-indigo-700 text-white border-white/40 shadow-md'
                                      : 'bg-white/65 text-indigo-600 border-white/80'
                                  }`}
                                >
                                  <Building2 className="w-5 h-5" />
                                </div>
                                <div>
                                  <h3 className="text-sm font-extrabold text-slate-900 leading-snug">
                                    {comp.corporateName}
                                  </h3>
                                  <p className="text-xs font-mono text-slate-600 mt-0.5">
                                    CNPJ: {comp.cnpj}
                                  </p>
                                  {comp.city && (
                                    <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                                      <MapPin className="w-3 h-3 text-indigo-500 shrink-0" />
                                      <span>{comp.city}</span>
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="px-3 py-1 rounded-full bg-indigo-500/15 border border-indigo-300/60 text-xs font-bold text-indigo-800">
                                  {linked.length} {linked.length === 1 ? 'faca' : 'facas'}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEditCompanyForm(comp);
                                  }}
                                  className="btn-compact min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:w-8 md:h-8 rounded-full bg-white/60 hover:bg-indigo-500/20 text-slate-600 hover:text-indigo-700 border border-white/75 flex items-center justify-center transition cursor-pointer shrink-0"
                                  title="Editar empresa"
                                  aria-label="Editar empresa"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(deletingKey)}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleDeleteComp(comp.id);
                                  }}
                                  className="btn-compact min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:w-8 md:h-8 rounded-full bg-white/60 hover:bg-rose-500/20 disabled:opacity-50 text-slate-500 hover:text-rose-700 border border-white/75 flex items-center justify-center transition cursor-pointer shrink-0"
                                  title="Excluir empresa e facas vinculadas"
                                  aria-label="Excluir empresa"
                                >
                                  {isDeletingThis ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600" />
                                  ) : (
                                    <Trash2 className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>

                            <div className="mt-4 pt-3 border-t border-white/55 flex items-center justify-between text-xs text-slate-700">
                              <div className="flex items-center gap-3">
                                <span className="flex items-center gap-1 font-medium">
                                  <Phone className="w-3.5 h-3.5 text-emerald-600" />
                                  {comp.phone}
                                </span>
                                <span className="hidden sm:flex items-center gap-1 font-medium">
                                  <UserCheck className="w-3.5 h-3.5 text-indigo-600" />
                                  {comp.contactName}
                                </span>
                              </div>
                              <span className="font-mono font-extrabold text-slate-900">
                                {formatBRL(sumVal)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* FICHA DE DETALHES DA EMPRESA */}
          {activeCompany && (
            <div className="liquid-glass rounded-[28px] p-6 space-y-6">
              {/* Company Detail Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-white/60">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">
                    Ficha de Ferramental do Cliente
                  </span>
                  <h3 className="text-xl font-extrabold text-slate-900 mt-0.5 frosted-text-depth">
                    {activeCompany.corporateName}
                  </h3>
                  <p className="text-xs font-medium text-slate-600 mt-1">
                    CNPJ: <span className="font-mono text-slate-800">{activeCompany.cnpj}</span> •
                    WhatsApp: <span className="text-slate-800">{activeCompany.phone}</span> •
                    Contato: <span className="text-slate-800">{activeCompany.contactName}</span>
                    {activeCompany.city && (
                      <>
                        {' '}• Cidade: <span className="text-slate-800">{activeCompany.city}</span>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <div className="p-3.5 rounded-2xl liquid-glass-subtle text-right">
                    <span className="text-[10px] font-bold uppercase text-slate-600 block">
                      Volume Total Cadastrado
                    </span>
                    <span className="text-xl font-black text-emerald-700 font-mono">
                      {formatBRL(companyTotalValue)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEditCompanyForm(activeCompany)}
                    className="btn-compact min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:w-10 md:h-10 rounded-2xl liquid-glass-pill text-slate-600 hover:text-indigo-700 flex items-center justify-center transition cursor-pointer shrink-0"
                    title="Editar esta empresa"
                    aria-label="Editar empresa"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(deletingKey)}
                    onClick={() => void handleDeleteComp(activeCompany.id)}
                    className="btn-compact min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:w-10 md:h-10 rounded-2xl liquid-glass-pill disabled:opacity-50 text-slate-600 hover:text-rose-700 flex items-center justify-center transition cursor-pointer shrink-0"
                    title="Excluir esta empresa"
                    aria-label="Excluir empresa"
                  >
                    {deletingKey === `comp:${activeCompany.id}` ? (
                      <Loader2 className="w-4 h-4 animate-spin text-rose-600" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {/* History List of Dies for this Company */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Histórico de Facas Associadas • {companyOrders.length}
                </h4>

                {companyOrders.length === 0 ? (
                  <div className="p-8 rounded-2xl border border-dashed border-white/70 text-center text-xs font-medium text-slate-600">
                    Nenhuma faca cadastrada para esta empresa ainda.
                  </div>
                ) : (
                  companyOrders.map((order) => {
                    const modMeta = PAYMENT_MODALITY_META[order.paymentModality];
                    const stageMeta = PRODUCTION_STAGES.find((s) => s.id === order.stage);
                    const isDeletingOrder = deletingKey === `ord:${order.id}`;
                    return (
                      <div
                        key={order.id}
                        className="p-4 rounded-2xl liquid-glass-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded-lg bg-indigo-500/15 border border-indigo-300/60 font-mono text-xs font-bold text-indigo-800">
                              {order.id}
                            </span>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${modMeta?.badgeClass}`}
                            >
                              {modMeta?.label}
                            </span>
                            <span className="text-[11px] font-semibold text-slate-700 flex items-center gap-1">
                              <Layers className="w-3 h-3 text-indigo-600" />
                              {stageMeta?.label}
                            </span>
                          </div>
                          <p className="text-sm font-extrabold text-slate-900">
                            {order.toolDescription}
                          </p>
                          <p className="text-[11px] font-medium text-slate-600">
                            Cadastrada em {formatDateBR(order.createdAt)} • Vencimento:{' '}
                            {formatDateBR(order.dueDate)}
                          </p>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <div className="text-right font-mono">
                            <span className="text-base font-black text-emerald-700 block">
                              {formatBRL(order.amount)}
                            </span>
                            <span className="text-[10px] font-medium text-slate-600">
                              Atualizado: {order.stageUpdatedAt}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={Boolean(deletingKey)}
                            onClick={() => void handleDeleteOrd(order.id)}
                            className="btn-compact w-8 h-8 rounded-full bg-white/60 hover:bg-rose-500/20 disabled:opacity-50 text-slate-500 hover:text-rose-700 border border-white/75 flex items-center justify-center transition cursor-pointer shrink-0"
                            title="Excluir esta OS / Faca"
                            aria-label="Excluir ordem de serviço"
                          >
                            {isDeletingOrder ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
