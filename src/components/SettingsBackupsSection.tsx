import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  DatabaseBackup,
  Download,
  ExternalLink,
  Eye,
  FileJson,
  FileSpreadsheet,
  HardDriveDownload,
  KeyRound,
  Loader2,
  Moon,
  Package,
  Palette,
  PieChart,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Upload,
  User,
  X,
} from 'lucide-react';
import {
  AuthSession,
  BackupLogRecord,
  BackupRecord,
  BackupType,
  CompanySettingsRecord,
  EnterpriseDatabase,
} from '../types/order';
import {
  formatCnpjMask,
  formatDateTimeGoiasBR,
  formatPhoneMask,
} from '../utils/financeEngine';
import {
  downloadFinancialExport,
  downloadFullBackupJson,
  downloadStockExport,
} from '../utils/exportEngine';
import { invokeBackupEngine } from '../services/supabaseDataService';
import {
  loadPedidoEmitterProfile,
  savePedidoEmitterProfile,
} from './NotesSection';

interface SettingsBackupsSectionProps {
  session: AuthSession;
  db: EnterpriseDatabase;
  isSuperAdmin: boolean;
  empresaId: string;
  companyName: string;
  settings: CompanySettingsRecord;
  backups: BackupRecord[];
  logs: BackupLogRecord[];
  loading: boolean;
  onSaveProfile: (payload: {
    ownerName: string;
    email: string;
  }) => Promise<{ emailChangeNotice?: string } | void>;
  onChangePassword: (payload: {
    currentPassword: string;
    newPassword: string;
  }) => Promise<void>;
  onSaveCompanyIdentity: (payload: {
    nome: string;
    cnpj: string;
    telefone: string;
    endereco: string;
  }) => Promise<void>;
  onRefresh: () => Promise<void>;
  onUpdateSettings: (
    updates: Pick<
      CompanySettingsRecord,
      'retencao_diaria' | 'retencao_mensal' | 'backup_automatico'
    >
  ) => Promise<void>;
  onDismissAlert: (logId: string) => Promise<void>;
  onRestored: () => Promise<void>;
}

const BACKUP_TYPE_META: Record<
  BackupType,
  { label: string; badgeClass: string }
> = {
  automatico: {
    label: 'Automático',
    badgeClass: 'bg-indigo-500/15 text-indigo-800 border-indigo-300/60',
  },
  manual: {
    label: 'Manual',
    badgeClass: 'bg-emerald-500/15 text-emerald-800 border-emerald-300/60',
  },
  pre_restauracao: {
    label: 'Pré-Restauração',
    badgeClass: 'bg-amber-500/15 text-amber-900 border-amber-300/60',
  },
};

const TABLE_LABELS: Record<string, string> = {
  clientes_empresas: 'Clientes / Empresas',
  ordens_servico: 'Ordens de Serviço',
  entregas: 'Entregas',
  retornos: 'Retornos / Garantia',
  estoque_itens: 'Itens de Estoque',
  notas: 'Notas / Canhotos',
  nota_itens: 'Itens de Notas',
  despesas: 'Despesas',
  prestadores_servico: 'Prestadores de Serviço',
  funcionarios_folha: 'Colaboradores CLT',
  investimentos: 'Investimentos',
};

function formatBytes(bytes: number): string {
  const safe = Number(bytes) || 0;
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
}

export const SettingsBackupsSection: React.FC<SettingsBackupsSectionProps> = ({
  session,
  db,
  isSuperAdmin,
  empresaId,
  companyName,
  settings,
  backups,
  logs,
  loading,
  onSaveProfile,
  onChangePassword,
  onSaveCompanyIdentity,
  onRefresh,
  onUpdateSettings,
  onDismissAlert,
  onRestored,
}) => {
  // Bloco 1: Perfil e Conta
  const [ownerName, setOwnerName] = useState(session.ownerName || '');
  const [accountEmail, setAccountEmail] = useState(session.email || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Bloco 2: Identidade da Empresa (White-label)
  const [brandName, setBrandName] = useState(session.companyName || companyName || '');
  const [brandCnpj, setBrandCnpj] = useState(
    session.companyCnpj || settings.preferencias?.brand_identity?.cnpj || ''
  );
  const [brandPhone, setBrandPhone] = useState(
    session.companyPhone || settings.preferencias?.brand_identity?.telefone || ''
  );
  const [brandAddress, setBrandAddress] = useState(
    session.companyAddress || settings.preferencias?.brand_identity?.endereco || ''
  );
  const [savingBrand, setSavingBrand] = useState(false);
  const [brandFeedback, setBrandFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Bloco 3: Exportação Manual de Dados
  const [exportFormat, setExportFormat] = useState<'csv' | 'xlsx'>('xlsx');
  const [exportingType, setExportingType] = useState<
    'stock' | 'financial' | 'json' | null
  >(null);
  const [exportFeedback, setExportFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // SuperAdmin Accordion: Backups em Nuvem
  const [cloudAccordionOpen, setCloudAccordionOpen] = useState(false);
  const [retDaily, setRetDaily] = useState<number>(settings.retencao_diaria || 30);
  const [retMonthly, setRetMonthly] = useState<number>(settings.retencao_mensal || 12);
  const [autoEnabled, setAutoEnabled] = useState<boolean>(
    settings.backup_automatico ?? true
  );
  const [savingSettings, setSavingSettings] = useState(false);

  const [creatingManual, setCreatingManual] = useState(false);
  const [actionMsg, setActionMsg] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Preview & Restore state
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<{
    backupId: string;
    integrityOk: boolean;
    expectedSha256: string;
    actualSha256: string;
    schemaVersion: number;
    backupCounts: Record<string, number>;
    currentCounts: Record<string, number>;
  } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [confirmRestoreText, setConfirmRestoreText] = useState('');
  const [restoring, setRestoring] = useState(false);

  // Import JSON state
  const [importOpen, setImportOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importSnapshot, setImportSnapshot] = useState<any>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [confirmImportText, setConfirmImportText] = useState('');
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    setOwnerName(session.ownerName || '');
    setAccountEmail(session.email || '');
  }, [session.ownerName, session.email]);

  useEffect(() => {
    setBrandName(session.companyName || companyName || '');
    setBrandCnpj(
      session.companyCnpj || settings.preferencias?.brand_identity?.cnpj || ''
    );
    setBrandPhone(
      session.companyPhone || settings.preferencias?.brand_identity?.telefone || ''
    );
    setBrandAddress(
      session.companyAddress || settings.preferencias?.brand_identity?.endereco || ''
    );
  }, [
    session.companyName,
    session.companyCnpj,
    session.companyPhone,
    session.companyAddress,
    companyName,
    settings.preferencias,
  ]);

  useEffect(() => {
    setRetDaily(settings.retencao_diaria || 30);
    setRetMonthly(settings.retencao_mensal || 12);
    setAutoEnabled(settings.backup_automatico ?? true);
  }, [settings]);

  const activeAlerts = isSuperAdmin
    ? logs.filter((l) => l.status === 'erro' && !l.alerta_dispensado)
    : [];

  const handleSaveProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileFeedback(null);
    try {
      const res = await onSaveProfile({
        ownerName: ownerName.trim(),
        email: accountEmail.trim(),
      });
      setProfileFeedback({
        type: 'ok',
        text:
          res?.emailChangeNotice ||
          'Perfil e dados da conta atualizados com sucesso.',
      });
    } catch (err: any) {
      setProfileFeedback({
        type: 'err',
        text: err?.message || 'Não foi possível atualizar o perfil.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFeedback(null);

    if (!currentPassword) {
      setPasswordFeedback({
        type: 'err',
        text: 'Informe sua senha atual.',
      });
      return;
    }
    if (newPassword.trim().length < 6) {
      setPasswordFeedback({
        type: 'err',
        text: 'A nova senha deve conter pelo menos 6 caracteres.',
      });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordFeedback({
        type: 'err',
        text: 'A confirmação da nova senha não confere.',
      });
      return;
    }

    setSavingPassword(true);
    try {
      await onChangePassword({
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordFeedback({
        type: 'ok',
        text: 'Senha alterada com sucesso.',
      });
    } catch (err: any) {
      setPasswordFeedback({
        type: 'err',
        text: err?.message || 'Não foi possível alterar a senha.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSaveBrandSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNome = brandName.trim();
    if (!cleanNome) {
      setBrandFeedback({
        type: 'err',
        text: 'Informe o nome da empresa exibido na barra lateral.',
      });
      return;
    }

    setSavingBrand(true);
    setBrandFeedback(null);
    try {
      const cleanCnpj = brandCnpj.trim();
      const cleanPhone = brandPhone.trim();
      const cleanAddress = brandAddress.trim();

      await onSaveCompanyIdentity({
        nome: cleanNome,
        cnpj: cleanCnpj,
        telefone: cleanPhone,
        endereco: cleanAddress,
      });

      const currentEmitter = loadPedidoEmitterProfile(empresaId);
      savePedidoEmitterProfile(empresaId, {
        ...currentEmitter,
        brandName: cleanNome.toUpperCase(),
        phone: cleanPhone || currentEmitter.phone,
        address: cleanAddress || currentEmitter.address,
      });

      setBrandFeedback({
        type: 'ok',
        text: 'Identidade da empresa salva e aplicada imediatamente no painel.',
      });
    } catch (err: any) {
      setBrandFeedback({
        type: 'err',
        text: err?.message || 'Erro ao salvar identidade da empresa.',
      });
    } finally {
      setSavingBrand(false);
    }
  };

  const handleExportStock = () => {
    setExportingType('stock');
    setExportFeedback(null);
    try {
      downloadStockExport(
        db.stock || [],
        db.stockMovements || [],
        exportFormat
      );
      setExportFeedback({
        type: 'ok',
        text: `Estoque exportado em .${exportFormat.toUpperCase()} com sucesso.`,
      });
    } catch (err: any) {
      setExportFeedback({
        type: 'err',
        text: err?.message || 'Falha ao exportar estoque.',
      });
    } finally {
      setExportingType(null);
    }
  };

  const handleExportFinancial = () => {
    setExportingType('financial');
    setExportFeedback(null);
    try {
      downloadFinancialExport(
        {
          orders: db.orders || [],
          despesas: db.despesas || [],
          payrollEmployees: db.payrollEmployees || [],
          serviceProviders: db.serviceProviders || [],
          investments: db.investments || [],
        },
        exportFormat
      );
      setExportFeedback({
        type: 'ok',
        text: `Financeiro exportado em .${exportFormat.toUpperCase()} com sucesso.`,
      });
    } catch (err: any) {
      setExportFeedback({
        type: 'err',
        text: err?.message || 'Falha ao exportar financeiro.',
      });
    } finally {
      setExportingType(null);
    }
  };

  const handleExportFullJson = async () => {
    setExportingType('json');
    setExportFeedback(null);
    try {
      await downloadFullBackupJson(db, {
        companyName: brandName.trim() || session.companyName,
        cnpj: brandCnpj.trim() || session.companyCnpj,
        telefone: brandPhone.trim() || session.companyPhone,
        endereco: brandAddress.trim() || session.companyAddress,
      });
      setExportFeedback({
        type: 'ok',
        text: 'Backup completo (.JSON) gerado com integridade SHA-256.',
      });
    } catch (err: any) {
      setExportFeedback({
        type: 'err',
        text: err?.message || 'Falha ao exportar backup completo.',
      });
    } finally {
      setExportingType(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setActionMsg(null);
    try {
      await onUpdateSettings({
        retencao_diaria: Math.max(1, Math.min(365, Number(retDaily) || 30)),
        retencao_mensal: Math.max(1, Math.min(120, Number(retMonthly) || 12)),
        backup_automatico: autoEnabled,
      });
      setActionMsg({
        type: 'ok',
        text: 'Política de retenção atualizada com sucesso.',
      });
    } catch (err: any) {
      setActionMsg({
        type: 'err',
        text: err?.message || 'Erro ao salvar configurações.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateManualBackup = async () => {
    setCreatingManual(true);
    setActionMsg(null);
    try {
      await invokeBackupEngine({ action: 'snapshot_company', tipo: 'manual' });
      await onRefresh();
      setActionMsg({
        type: 'ok',
        text: 'Snapshot manual gerado e gravado em bucket privado com SHA-256.',
      });
    } catch (err: any) {
      await onRefresh().catch(() => {});
      setActionMsg({
        type: 'err',
        text: err?.message || 'Falha ao gerar backup manual.',
      });
    } finally {
      setCreatingManual(false);
    }
  };

  const handleSignedDownload = async (backupId: string) => {
    setDownloadingId(backupId);
    setActionMsg(null);
    try {
      const res = await invokeBackupEngine({ action: 'signed_url', backupId });
      if (res?.signedUrl) {
        window.open(res.signedUrl, '_blank', 'noopener,noreferrer');
        setActionMsg({
          type: 'ok',
          text: 'URL assinada gerada (válida por 5 minutos).',
        });
      }
    } catch (err: any) {
      setActionMsg({
        type: 'err',
        text: err?.message || 'Não foi possível gerar a URL assinada.',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleExportCloudJson = async (backupId: string) => {
    setDownloadingId(backupId);
    setActionMsg(null);
    try {
      const res = await invokeBackupEngine({ action: 'download_json', backupId });
      if (res?.snapshot) {
        const blob = new Blob([JSON.stringify(res.snapshot, null, 2)], {
          type: 'application/json;charset=utf-8;',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `facasflow_backup_${empresaId.slice(0, 8)}_${backupId.slice(0, 8)}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
    } catch (err: any) {
      setActionMsg({
        type: 'err',
        text: err?.message || 'Erro ao exportar JSON verificado.',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleOpenPreview = async (backupId: string) => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewData(null);
    setPreviewError(null);
    setConfirmRestoreText('');
    try {
      const res = await invokeBackupEngine({ action: 'preview_backup', backupId });
      setPreviewData(res);
    } catch (err: any) {
      setPreviewError(
        err?.message || 'Falha ao carregar pré-visualização do backup.'
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!previewData || !previewData.integrityOk) return;
    setRestoring(true);
    setPreviewError(null);
    try {
      await invokeBackupEngine({
        action: 'restore_backup',
        backupId: previewData.backupId,
        confirmText: confirmRestoreText.trim().toUpperCase(),
      });
      setPreviewOpen(false);
      await onRestored();
      setActionMsg({
        type: 'ok',
        text: 'Restauração concluída em transação! Um backup pré-restauração (90 dias) foi salvo automaticamente.',
      });
    } catch (err: any) {
      setPreviewError(err?.message || 'Erro ao restaurar backup.');
    } finally {
      setRestoring(false);
    }
  };

  const handleSelectImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (
          !parsed ||
          typeof parsed !== 'object' ||
          (!parsed.tables && !parsed.orders && !parsed.ordens_servico)
        ) {
          setImportError(
            'Arquivo JSON não possui estrutura válida de backup FacasFlow.'
          );
          setImportSnapshot(null);
        } else {
          setImportSnapshot(parsed);
          setImportError(null);
        }
        setImportFileName(file.name);
        setConfirmImportText('');
        setImportOpen(true);
      } catch {
        setImportError('Não foi possível ler o JSON selecionado.');
        setImportFileName(file.name);
        setImportSnapshot(null);
        setImportOpen(true);
      }
    };
    reader.onerror = () => {
      setImportError('Erro ao ler o arquivo JSON do dispositivo.');
      setImportFileName(file.name);
      setImportSnapshot(null);
      setImportOpen(true);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleConfirmImport = async () => {
    if (!importSnapshot) return;
    setImporting(true);
    setImportError(null);
    try {
      await invokeBackupEngine({
        action: 'import_backup',
        snapshot: importSnapshot,
        confirmText: confirmImportText.trim().toUpperCase(),
      });
      setImportOpen(false);
      await onRestored();
      setActionMsg({
        type: 'ok',
        text: 'Importação JSON aplicada com sucesso após snapshot pré-restauração.',
      });
    } catch (err: any) {
      setImportError(err?.message || 'Erro ao importar JSON.');
    } finally {
      setImporting(false);
    }
  };

  const inputClass =
    'liquid-glass-pill w-full min-h-[44px] px-3.5 py-2.5 text-base rounded-2xl text-slate-900 placeholder-slate-500 focus:ring-2 focus:ring-[#4F39F6]/45 outline-none transition';

  return (
    <div className="space-y-5 min-w-0">
      {/* SuperAdmin-only Backup Failure Alerts */}
      {isSuperAdmin && activeAlerts.length > 0 && (
        <div className="rounded-[28px] bg-rose-500/15 border border-rose-500/70 p-4 sm:p-5 space-y-3 min-w-0">
          <div className="flex items-center gap-2 text-rose-900">
            <ShieldAlert className="w-5 h-5 text-rose-700 shrink-0" />
            <h3 className="text-sm font-extrabold uppercase tracking-wider">
              Alerta de Falha de Backup ({activeAlerts.length})
            </h3>
          </div>
          <div className="space-y-2">
            {activeAlerts.map((al) => (
              <div
                key={al.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white/70 rounded-2xl p-3 border border-rose-300/70 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-bold text-rose-900 block break-words">
                    {al.mensagem}
                  </span>
                  <span className="text-[11px] text-slate-600">
                    {formatDateTimeGoiasBR(al.created_at)} •{' '}
                    {BACKUP_TYPE_META[al.tipo]?.label || al.tipo}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onDismissAlert(al.id)}
                  className="liquid-glass-pill min-h-[44px] px-4 py-2 rounded-full text-xs font-bold text-slate-800 shrink-0 cursor-pointer"
                >
                  Dispensar alerta
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Grid 2x2 dos 4 Blocos Principais */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 min-w-0">
        {/* BLOCO 1: Perfil e Conta */}
        <section className="liquid-glass rounded-[28px] p-5 sm:p-6 space-y-5 min-w-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[#4F39F6]/15 border border-[#4F39F6]/30 flex items-center justify-center shrink-0">
                <User className="w-5 h-5 text-[#4F39F6]" />
              </div>
              <div className="min-w-0">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4F39F6] block">
                  Conta do Administrador
                </span>
                <h2 className="text-lg font-extrabold text-slate-900 truncate">
                  Perfil e Conta
                </h2>
              </div>
            </div>
            <span className="liquid-glass-pill px-3 py-1 rounded-full text-[11px] font-bold text-slate-700 shrink-0">
              {session.jobTitle || 'Administrador'}
            </span>
          </div>

          <form onSubmit={handleSaveProfileSubmit} className="space-y-3.5">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Nome de exibição
              </label>
              <input
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Seu nome completo"
                className={inputClass}
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                E-mail de acesso
              </label>
              <input
                type="email"
                required
                value={accountEmail}
                onChange={(e) => setAccountEmail(e.target.value)}
                placeholder="admin@empresa.com"
                className={inputClass}
              />
            </div>

            {profileFeedback && (
              <div
                className={`rounded-2xl p-3 text-xs font-bold border flex items-start gap-2 ${
                  profileFeedback.type === 'ok'
                    ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-900'
                    : 'bg-rose-500/15 border-rose-400/60 text-rose-900'
                }`}
              >
                {profileFeedback.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                )}
                <span>{profileFeedback.text}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPasswordOpen((prev) => !prev);
                  setPasswordFeedback(null);
                }}
                className="liquid-glass-pill min-h-[44px] px-4 py-2 rounded-full text-xs sm:text-sm font-bold text-slate-800 inline-flex items-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4 text-[#4F39F6]" />
                <span>Alterar Senha</span>
                {passwordOpen ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>

              <button
                type="submit"
                disabled={savingProfile}
                className="min-h-[44px] px-5 py-2 rounded-full bg-[#4F39F6] hover:bg-indigo-600 disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-md shadow-[#4F39F6]/25 inline-flex items-center gap-2 transition cursor-pointer"
              >
                {savingProfile ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>Salvar Perfil</span>
              </button>
            </div>
          </form>

          {passwordOpen && (
            <form
              onSubmit={handleChangePasswordSubmit}
              className="liquid-glass-subtle rounded-[24px] p-4 space-y-3 border border-white/75"
            >
              <div className="flex items-center gap-2 text-slate-900">
                <KeyRound className="w-4 h-4 text-[#4F39F6]" />
                <h3 className="text-xs font-extrabold uppercase tracking-wider">
                  Segurança • Atualizar Senha
                </h3>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Senha Atual
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                  className={inputClass}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Nova Senha
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Confirmar Nova Senha
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Repita a nova senha"
                    className={inputClass}
                  />
                </div>
              </div>

              {passwordFeedback && (
                <div
                  className={`rounded-2xl p-3 text-xs font-bold border flex items-start gap-2 ${
                    passwordFeedback.type === 'ok'
                      ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-900'
                      : 'bg-rose-500/15 border-rose-400/60 text-rose-900'
                  }`}
                >
                  {passwordFeedback.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                  )}
                  <span>{passwordFeedback.text}</span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="min-h-[44px] px-5 py-2 rounded-full bg-[#4F39F6] hover:bg-indigo-600 disabled:opacity-60 text-white text-xs font-bold shadow-md inline-flex items-center gap-2 transition cursor-pointer"
                >
                  {savingPassword ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>Confirmar Nova Senha</span>
                </button>
              </div>
            </form>
          )}
        </section>

        {/* BLOCO 2: Identidade da Empresa (White-label) */}
        <section className="liquid-glass rounded-[28px] p-5 sm:p-6 space-y-5 min-w-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[#4F39F6]/15 border border-[#4F39F6]/30 flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5 text-[#4F39F6]" />
              </div>
              <div className="min-w-0">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4F39F6] block">
                  White-label & Comprovantes
                </span>
                <h2 className="text-lg font-extrabold text-slate-900 truncate">
                  Identidade da Empresa
                </h2>
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveBrandSubmit} className="space-y-3.5">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Nome da Facaria (subtítulo abaixo de Facas Flow na barra lateral)
              </label>
              <input
                type="text"
                required
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Ex: QUALIFACAS"
                className={`${inputClass} font-bold`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  CNPJ (opcional)
                </label>
                <input
                  type="text"
                  value={brandCnpj}
                  onChange={(e) => setBrandCnpj(formatCnpjMask(e.target.value))}
                  placeholder="00.000.000/0000-00"
                  className={`${inputClass} font-mono`}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Telefone / WhatsApp (opcional)
                </label>
                <input
                  type="text"
                  value={brandPhone}
                  onChange={(e) => setBrandPhone(formatPhoneMask(e.target.value))}
                  placeholder="(00) 00000-0000"
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Endereço Completo (opcional • uso em comprovantes)
              </label>
              <input
                type="text"
                value={brandAddress}
                onChange={(e) => setBrandAddress(e.target.value)}
                placeholder="Av. Principal, N° 100 - Bairro - Cidade - UF"
                className={inputClass}
              />
            </div>

            {brandFeedback && (
              <div
                className={`rounded-2xl p-3 text-xs font-bold border flex items-start gap-2 ${
                  brandFeedback.type === 'ok'
                    ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-900'
                    : 'bg-rose-500/15 border-rose-400/60 text-rose-900'
                }`}
              >
                {brandFeedback.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                )}
                <span>{brandFeedback.text}</span>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingBrand}
                className="min-h-[44px] px-5 py-2 rounded-full bg-[#4F39F6] hover:bg-indigo-600 disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-md shadow-[#4F39F6]/25 inline-flex items-center gap-2 transition cursor-pointer"
              >
                {savingBrand ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>Salvar Identidade</span>
              </button>
            </div>
          </form>
        </section>

        {/* BLOCO 3: Ações Manuais (Exportação de Dados) */}
        <section className="liquid-glass rounded-[28px] p-5 sm:p-6 space-y-5 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[#4F39F6]/15 border border-[#4F39F6]/30 flex items-center justify-center shrink-0">
                <Download className="w-5 h-5 text-[#4F39F6]" />
              </div>
              <div className="min-w-0">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4F39F6] block">
                  Portabilidade & Relatórios
                </span>
                <h2 className="text-lg font-extrabold text-slate-900 truncate">
                  Ações Manuais (Exportação de Dados)
                </h2>
              </div>
            </div>

            {/* Seletor de formato .CSV / .XLSX */}
            <div
              role="group"
              aria-label="Formato de exportação"
              className="liquid-glass-pill p-1 rounded-full inline-flex items-center gap-1 shrink-0"
            >
              <button
                type="button"
                onClick={() => setExportFormat('csv')}
                className={`btn-compact min-h-[44px] md:min-h-0 px-3.5 py-1.5 rounded-full text-xs font-extrabold transition cursor-pointer ${
                  exportFormat === 'csv'
                    ? 'bg-[#4F39F6] text-white shadow-sm'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                .CSV
              </button>
              <button
                type="button"
                onClick={() => setExportFormat('xlsx')}
                className={`btn-compact min-h-[44px] md:min-h-0 px-3.5 py-1.5 rounded-full text-xs font-extrabold transition cursor-pointer ${
                  exportFormat === 'xlsx'
                    ? 'bg-[#4F39F6] text-white shadow-sm'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                .XLSX
              </button>
            </div>
          </div>

          <p className="text-xs font-medium text-slate-600">
            Exporte planilhas prontas para Excel/Sheets ou gere um backup completo local em JSON com verificação SHA-256.
          </p>

          <div className="grid grid-cols-1 gap-3">
            <button
              type="button"
              onClick={handleExportStock}
              disabled={exportingType !== null}
              className="liquid-glass-subtle hover:bg-white/80 min-h-[52px] px-4 py-3 rounded-2xl border border-white/80 flex items-center justify-between gap-3 text-left transition cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-indigo-500/15 text-[#4F39F6] flex items-center justify-center shrink-0">
                  <Package className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="text-sm font-extrabold text-slate-900 block truncate">
                    Exportar Estoque (.{exportFormat.toUpperCase()})
                  </span>
                  <span className="text-[11px] font-medium text-slate-600 block">
                    {(db.stock || []).length} itens + {(db.stockMovements || []).length} movimentações
                  </span>
                </span>
              </span>
              <FileSpreadsheet className="w-4 h-4 text-[#4F39F6] shrink-0" />
            </button>

            <button
              type="button"
              onClick={handleExportFinancial}
              disabled={exportingType !== null}
              className="liquid-glass-subtle hover:bg-white/80 min-h-[52px] px-4 py-3 rounded-2xl border border-white/80 flex items-center justify-between gap-3 text-left transition cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-700 flex items-center justify-center shrink-0">
                  <PieChart className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="text-sm font-extrabold text-slate-900 block truncate">
                    Exportar Financeiro (.{exportFormat.toUpperCase()})
                  </span>
                  <span className="text-[11px] font-medium text-slate-600 block">
                    OS, despesas, folha CLT, prestadores e investimentos
                  </span>
                </span>
              </span>
              <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
            </button>

            <button
              type="button"
              onClick={handleExportFullJson}
              disabled={exportingType !== null}
              className="min-h-[52px] px-4 py-3 rounded-2xl bg-[#4F39F6] hover:bg-indigo-600 disabled:opacity-60 text-white shadow-lg shadow-[#4F39F6]/25 flex items-center justify-between gap-3 text-left transition cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                  {exportingType === 'json' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileJson className="w-4 h-4" />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="text-sm font-extrabold block truncate">
                    Exportar Backup Completo (.JSON)
                  </span>
                  <span className="text-[11px] font-medium text-indigo-100 block">
                    Snapshot integral de todas as coleções com SHA-256
                  </span>
                </span>
              </span>
              <Download className="w-4 h-4 shrink-0" />
            </button>
          </div>

          {exportFeedback && (
            <div
              className={`rounded-2xl p-3 text-xs font-bold border flex items-start gap-2 ${
                exportFeedback.type === 'ok'
                  ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-900'
                  : 'bg-rose-500/15 border-rose-400/60 text-rose-900'
              }`}
            >
              {exportFeedback.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              )}
              <span>{exportFeedback.text}</span>
            </div>
          )}
        </section>

        {/* BLOCO 4: Aparência (Tema) */}
        <section className="liquid-glass rounded-[28px] p-5 sm:p-6 space-y-5 min-w-0 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[#4F39F6]/15 border border-[#4F39F6]/30 flex items-center justify-center shrink-0">
                <Palette className="w-5 h-5 text-[#4F39F6]" />
              </div>
              <div className="min-w-0">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4F39F6] block">
                  Personalização Visual
                </span>
                <h2 className="text-lg font-extrabold text-slate-900 truncate">
                  Aparência (Tema)
                </h2>
              </div>
            </div>

            <p className="text-xs font-medium text-slate-600">
              Escolha o esquema de cores utilizado na interface operacional Liquid Glass.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Tema Claro (Ativo) */}
              <button
                type="button"
                aria-pressed="true"
                className="liquid-glass-subtle rounded-[22px] p-4 border-2 border-[#4F39F6] bg-white/80 shadow-md shadow-[#4F39F6]/15 text-left space-y-3 cursor-default"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="w-9 h-9 rounded-xl bg-[#4F39F6] text-white flex items-center justify-center shrink-0">
                    <Sun className="w-4 h-4" />
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#4F39F6]/15 text-[#4F39F6] border border-[#4F39F6]/30 text-[11px] font-extrabold">
                    Ativo
                  </span>
                </div>
                <div>
                  <span className="text-sm font-extrabold text-slate-900 block">
                    Tema Claro (Ativo)
                  </span>
                  <span className="text-[11px] font-medium text-slate-600 block mt-0.5">
                    Liquid Glass luminoso com contraste elevado para ambiente fabril.
                  </span>
                </div>
              </button>

              {/* Tema Escuro (Desabilitado / Em breve) */}
              <button
                type="button"
                disabled
                aria-disabled="true"
                className="liquid-glass-subtle rounded-[22px] p-4 border border-slate-300/60 bg-slate-900/5 opacity-60 text-left space-y-3 cursor-not-allowed"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="w-9 h-9 rounded-xl bg-slate-800 text-slate-200 flex items-center justify-center shrink-0">
                    <Moon className="w-4 h-4" />
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-800 border border-indigo-300/60 text-[11px] font-extrabold">
                    Em breve
                  </span>
                </div>
                <div>
                  <span className="text-sm font-extrabold text-slate-800 block">
                    Tema Escuro
                  </span>
                  <span className="text-[11px] font-medium text-slate-600 block mt-0.5">
                    Modo noturno em preparação para próximas atualizações.
                  </span>
                </div>
              </button>
            </div>
          </div>

          <div className="liquid-glass-subtle rounded-2xl p-3.5 border border-white/75 text-[11px] font-medium text-slate-600">
            O tema claro padrão permanece ativo em todos os terminais conectados da empresa.
          </div>
        </section>
      </div>

      {/* Accordion Recolhível Opcional (SuperAdmin Only): Backups em Nuvem */}
      {isSuperAdmin && (
        <div className="liquid-glass rounded-[28px] overflow-hidden min-w-0">
          <button
            type="button"
            onClick={() => setCloudAccordionOpen((prev) => !prev)}
            aria-expanded={cloudAccordionOpen}
            className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-white/35 transition cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#4F39F6]/15 border border-[#4F39F6]/25 flex items-center justify-center shrink-0">
                <DatabaseBackup className="w-4 h-4 text-[#4F39F6]" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#4F39F6] block">
                  Super Admin • Infraestrutura
                </span>
                <span className="text-sm sm:text-base font-extrabold text-slate-900 block truncate">
                  Gestão Avançada de Backups em Nuvem ({backups.length})
                </span>
              </div>
            </div>
            <span className="liquid-glass-pill min-h-[36px] px-3 py-1 rounded-full text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 shrink-0">
              <span>{cloudAccordionOpen ? 'Recolher' : 'Expandir'}</span>
              {cloudAccordionOpen ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </span>
          </button>

          {cloudAccordionOpen && (
            <div className="p-4 sm:p-6 pt-2 border-t border-white/60 space-y-5 min-w-0">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-slate-900 break-words">
                    {brandName.trim() || companyName}
                  </h3>
                  <p className="text-xs font-medium text-slate-600 mt-0.5">
                    Backups isolados em bucket privado (<code className="font-mono">facasflow-backups</code>) com integridade SHA-256 e retenção configurável.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onRefresh}
                    disabled={loading}
                    className="liquid-glass-pill min-h-[44px] px-4 py-2 rounded-full text-xs sm:text-sm font-bold text-slate-800 inline-flex items-center gap-2 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`}
                    />
                    <span>Atualizar</span>
                  </button>

                  <label className="liquid-glass-pill min-h-[44px] px-4 py-2 rounded-full text-xs sm:text-sm font-bold text-slate-800 inline-flex items-center gap-2 cursor-pointer">
                    <Upload className="w-4 h-4 text-[#4F39F6]" />
                    <span>Importar JSON</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleSelectImportFile}
                      className="sr-only"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={handleCreateManualBackup}
                    disabled={creatingManual}
                    className="min-h-[44px] px-5 py-2 rounded-full bg-[#4F39F6] hover:bg-indigo-600 text-white text-xs sm:text-sm font-bold shadow-md inline-flex items-center gap-2 cursor-pointer"
                  >
                    {creatingManual ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <HardDriveDownload className="w-4 h-4" />
                    )}
                    <span>Gerar Backup Manual</span>
                  </button>
                </div>
              </div>

              {actionMsg && (
                <div
                  className={`rounded-2xl p-3.5 text-xs font-bold border flex items-start gap-2 ${
                    actionMsg.type === 'ok'
                      ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-900'
                      : 'bg-rose-500/15 border-rose-400/60 text-rose-900'
                  }`}
                >
                  {actionMsg.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                  )}
                  <span>{actionMsg.text}</span>
                </div>
              )}

              {/* Retention Policy Form */}
              <form
                onSubmit={handleSaveSettings}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-white/60 items-end"
              >
                <div className="flex items-center justify-between sm:justify-start gap-3 min-h-[44px] px-3.5 py-2 rounded-2xl bg-white/50 border border-white/75">
                  <label
                    htmlFor="chk-auto-bkp"
                    className="text-xs font-bold text-slate-800 cursor-pointer"
                  >
                    Backup automático ativo
                  </label>
                  <input
                    id="chk-auto-bkp"
                    type="checkbox"
                    checked={autoEnabled}
                    onChange={(e) => setAutoEnabled(e.target.checked)}
                    className="w-5 h-5 accent-[#4F39F6] cursor-pointer"
                  />
                </div>

                <div>
                  <label className="text-xs font-extrabold text-slate-800 block mb-1">
                    Retenção Diária (dias)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={retDaily}
                    onChange={(e) => setRetDaily(Number(e.target.value))}
                    className="liquid-glass-input w-full min-h-[44px] px-3.5 py-2 rounded-xl text-base text-slate-900"
                  />
                </div>

                <div>
                  <label className="text-xs font-extrabold text-slate-800 block mb-1">
                    Retenção Mensal (meses)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={retMonthly}
                    onChange={(e) => setRetMonthly(Number(e.target.value))}
                    className="liquid-glass-input w-full min-h-[44px] px-3.5 py-2 rounded-xl text-base text-slate-900"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingSettings}
                  className="liquid-glass-pill min-h-[44px] px-5 py-2 rounded-full text-sm font-bold text-[#4F39F6] inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {savingSettings && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Salvar Política</span>
                </button>
              </form>
              <p className="text-[11px] font-medium text-slate-600">
                Backups pré-restauração são mantidos por 90 dias. A rotina automática diária nunca apaga o backup mais recente da empresa.
              </p>

              {/* Backups List */}
              <div className="liquid-glass-subtle rounded-[24px] overflow-hidden border border-white/75 min-w-0">
                <div className="p-4 border-b border-white/60 flex items-center justify-between gap-2">
                  <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                    Snapshots em Nuvem ({backups.length})
                  </h4>
                  <span className="text-xs font-semibold text-slate-600">
                    Fuso: Goiás (UTC-3)
                  </span>
                </div>

                {backups.length === 0 ? (
                  <div className="p-6 text-center text-sm font-medium text-slate-600">
                    Nenhum backup registrado ainda. Clique em &quot;Gerar Backup Manual&quot; para criar o primeiro snapshot.
                  </div>
                ) : (
                  <>
                    {/* Mobile Cards (< 768px) */}
                    <div className="md:hidden divide-y divide-white/55">
                      {backups.map((b) => {
                        const tMeta =
                          BACKUP_TYPE_META[b.tipo] || BACKUP_TYPE_META.manual;
                        const totalRegs = Object.values(
                          b.resumo_tabelas || {}
                        ).reduce((acc, n) => acc + (Number(n) || 0), 0);

                        return (
                          <div key={b.id} className="p-4 space-y-2.5 text-xs min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${tMeta.badgeClass}`}
                              >
                                {tMeta.label}
                              </span>
                              <span className="font-mono font-bold text-slate-700">
                                {formatBytes(b.tamanho_bytes)}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              <div>
                                <span className="text-slate-500 font-semibold block">
                                  Data
                                </span>
                                <span className="font-bold text-slate-900">
                                  {formatDateTimeGoiasBR(b.created_at)}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-500 font-semibold block">
                                  Registros
                                </span>
                                <span className="font-bold text-slate-900">
                                  {totalRegs} itens
                                </span>
                              </div>
                              <div className="md:col-span-2">
                                <span className="text-slate-500 font-semibold block">
                                  SHA-256
                                </span>
                                <span className="font-mono text-[11px] text-emerald-800 font-bold break-all">
                                  {b.sha256.slice(0, 24)}...
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => handleOpenPreview(b.id)}
                                className="min-h-[44px] px-4 py-2 rounded-full bg-[#4F39F6] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Eye className="w-4 h-4" />
                                <span>Visualizar / Restaurar</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleExportCloudJson(b.id)}
                                disabled={downloadingId === b.id}
                                className="liquid-glass-pill min-h-[44px] px-3.5 py-2 rounded-full text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <FileJson className="w-4 h-4 text-[#4F39F6]" />
                                <span>JSON</span>
                              </button>

                              {b.storage_path && (
                                <button
                                  type="button"
                                  onClick={() => handleSignedDownload(b.id)}
                                  disabled={downloadingId === b.id}
                                  className="liquid-glass-pill min-h-[44px] px-3.5 py-2 rounded-full text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <ExternalLink className="w-4 h-4 text-emerald-600" />
                                  <span>URL 5m</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop Table (>= 768px) */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="text-[11px] uppercase tracking-wider text-slate-600 border-b border-white/60 bg-white/30">
                            <th className="py-3 px-4 font-extrabold whitespace-nowrap">
                              Data (Goiás)
                            </th>
                            <th className="py-3 px-4 font-extrabold whitespace-nowrap">Tipo</th>
                            <th className="py-3 px-4 font-extrabold whitespace-nowrap">Tamanho</th>
                            <th className="py-3 px-4 font-extrabold whitespace-nowrap">
                              Integridade SHA-256
                            </th>
                            <th className="py-3 px-4 text-right font-extrabold whitespace-nowrap">
                              Ações
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/45 text-xs">
                          {backups.map((b) => {
                            const tMeta =
                              BACKUP_TYPE_META[b.tipo] || BACKUP_TYPE_META.manual;
                            const totalRegs = Object.values(
                              b.resumo_tabelas || {}
                            ).reduce((acc, n) => acc + (Number(n) || 0), 0);
                            return (
                              <tr
                                key={b.id}
                                className="hover:bg-white/35 transition-colors"
                              >
                                <td className="py-3 px-3 whitespace-nowrap">
                                  <span className="font-bold text-slate-900 block">
                                    {formatDateTimeGoiasBR(b.created_at)}
                                  </span>
                                  <span className="text-[10px] text-slate-500">
                                    {totalRegs} registros • v{b.schema_version}
                                  </span>
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${tMeta.badgeClass}`}
                                  >
                                    {tMeta.label}
                                  </span>
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap font-mono font-bold text-slate-800">
                                  {formatBytes(b.tamanho_bytes)}
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap">
                                  <span
                                    title={b.sha256}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-800 border border-emerald-300/60 font-mono text-[11px] font-bold"
                                  >
                                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                                    {b.sha256.slice(0, 10)}...
                                  </span>
                                </td>
                                <td className="py-3 px-3 text-right">
                                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                                    {b.storage_path && (
                                      <button
                                        type="button"
                                        onClick={() => handleSignedDownload(b.id)}
                                        disabled={downloadingId === b.id}
                                        className="liquid-glass-pill min-h-[44px] px-2.5 py-1.5 rounded-full text-xs font-bold text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <Download className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                        <span>GZ</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleExportCloudJson(b.id)}
                                      disabled={downloadingId === b.id}
                                      className="liquid-glass-pill min-h-[44px] px-2.5 py-1.5 rounded-full text-xs font-bold text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      <FileJson className="w-3.5 h-3.5 text-[#4F39F6] shrink-0" />
                                      <span>JSON</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenPreview(b.id)}
                                      className="min-h-[44px] px-3 py-1.5 rounded-full bg-[#4F39F6] hover:bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      <Eye className="w-3.5 h-3.5 shrink-0" />
                                      <span>Visualizar / Restaurar</span>
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>

              {/* Recent Logs */}
              <div className="liquid-glass-subtle rounded-[24px] p-4 space-y-3 border border-white/75 min-w-0">
                <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                  Histórico de Execuções ({logs.length})
                </h4>
                {logs.length === 0 ? (
                  <p className="text-xs text-slate-600">Sem registros recentes.</p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {logs.slice(0, 20).map((log) => (
                      <div
                        key={log.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 px-3.5 py-2.5 rounded-2xl bg-white/50 border border-white/75 text-xs"
                      >
                        <div className="flex items-start sm:items-center gap-2 min-w-0">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 mt-1 sm:mt-0 ${
                              log.status === 'sucesso'
                                ? 'bg-emerald-600'
                                : 'bg-rose-600'
                            }`}
                          />
                          <span className="font-semibold text-slate-900 break-words">
                            {log.mensagem}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-slate-600 shrink-0">
                          {formatDateTimeGoiasBR(log.created_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Preview & Restore Modal */}
      {isSuperAdmin && previewOpen && (
        <div className="fixed inset-0 z-[60] bg-slate-900/45 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Visualizar e Restaurar Backup"
            className="liquid-glass w-full md:max-w-2xl max-h-[85dvh] md:max-h-[92dvh] rounded-t-[28px] md:rounded-[28px] flex flex-col overflow-hidden shadow-2xl border border-white/80 animate-bottom-sheet"
          >
            <div className="px-5 py-4 border-b border-white/60 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h4 className="text-base sm:text-lg font-extrabold text-slate-900">
                  Visualizar Antes de Restaurar
                </h4>
                <p className="text-xs text-slate-600">
                  Comparação entre registros no backup e o estado atual do banco.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                aria-label="Fechar pré-visualização"
                className="min-h-[44px] min-w-[44px] rounded-full liquid-glass-pill inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {previewLoading ? (
                <div className="py-10 flex flex-col items-center gap-2 text-xs font-bold text-slate-700">
                  <Loader2 className="w-6 h-6 animate-spin text-[#4F39F6]" />
                  <span>
                    Verificando integridade SHA-256 e comparando tabelas...
                  </span>
                </div>
              ) : previewError ? (
                <div className="rounded-2xl bg-rose-500/15 border border-rose-500/60 p-4 text-xs font-bold text-rose-900">
                  {previewError}
                </div>
              ) : previewData ? (
                <>
                  <div
                    className={`rounded-2xl p-4 border text-xs font-bold flex items-start gap-2.5 ${
                      previewData.integrityOk
                        ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-900'
                        : 'bg-rose-500/20 border-rose-500/70 text-rose-900'
                    }`}
                  >
                    {previewData.integrityOk ? (
                      <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-5 h-5 text-rose-700 shrink-0" />
                    )}
                    <div className="min-w-0 space-y-1">
                      <span className="block">
                        {previewData.integrityOk
                          ? `Integridade SHA-256 verificada (Schema v${previewData.schemaVersion}).`
                          : 'RESTAURAÇÃO BLOQUEADA: SHA-256 não confere com o snapshot original.'}
                      </span>
                      <span className="font-mono text-[11px] block break-all opacity-85">
                        Esperado: {previewData.expectedSha256}
                      </span>
                      {!previewData.integrityOk && (
                        <span className="font-mono text-[11px] block break-all">
                          Obtido: {previewData.actualSha256}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    {Object.keys(TABLE_LABELS).map((tbl) => {
                      const bCount = previewData.backupCounts?.[tbl] ?? 0;
                      const cCount = previewData.currentCounts?.[tbl] ?? 0;
                      const changed = bCount !== cCount;
                      return (
                        <div
                          key={tbl}
                          className={`flex items-center justify-between gap-2 min-w-0 px-3.5 py-2.5 rounded-2xl border ${
                            changed
                              ? 'bg-amber-500/10 border-amber-400/50'
                              : 'bg-white/55 border-white/75'
                          }`}
                        >
                          <span className="font-bold text-slate-800 truncate">
                            {TABLE_LABELS[tbl]}
                          </span>
                          <span className="font-mono font-extrabold text-slate-900 shrink-0">
                            Backup: {bCount} / Atual: {cCount}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {previewData.integrityOk && (
                    <div className="space-y-2 pt-2 border-t border-white/60">
                      <label className="text-xs font-extrabold text-slate-900 block">
                        Para confirmar a restauração transacional (criará backup{' '}
                        <code className="font-mono">pre_restauracao</code> antes), digite{' '}
                        <strong className="text-rose-700">RESTAURAR</strong>:
                      </label>
                      <input
                        type="text"
                        value={confirmRestoreText}
                        onChange={(e) => setConfirmRestoreText(e.target.value)}
                        placeholder="RESTAURAR"
                        className="liquid-glass-input w-full min-h-[44px] px-3.5 py-2 rounded-xl text-base font-mono uppercase text-slate-900"
                      />
                    </div>
                  )}
                </>
              ) : null}
            </div>

            <div className="px-5 py-4 border-t border-white/60 bg-white/50 flex flex-wrap items-center justify-end gap-2 shrink-0 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="liquid-glass-pill min-h-[44px] px-4 py-2 rounded-full text-sm font-bold text-slate-700 cursor-pointer"
              >
                Fechar
              </button>
              {previewData?.integrityOk && (
                <button
                  type="button"
                  disabled={
                    restoring ||
                    confirmRestoreText.trim().toUpperCase() !== 'RESTAURAR'
                  }
                  onClick={handleConfirmRestore}
                  className="min-h-[44px] px-5 py-2 rounded-full bg-rose-600 disabled:bg-rose-300 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  {restoring && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Confirmar Restauração</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Import JSON Confirmation Modal */}
      {isSuperAdmin && importOpen && (
        <div className="fixed inset-0 z-[60] bg-slate-900/45 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Importar Backup JSON"
            className="liquid-glass w-full md:max-w-lg max-h-[85dvh] md:max-h-[92dvh] overflow-y-auto rounded-t-[28px] md:rounded-[28px] p-5 space-y-4 shadow-2xl border border-white/80 pb-[calc(1.25rem+env(safe-area-inset-bottom))] animate-bottom-sheet"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-base font-extrabold text-slate-900">
                Importar Backup JSON
              </h4>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="min-h-[44px] min-w-[44px] rounded-full liquid-glass-pill inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-700 break-all">
              Arquivo: <strong>{importFileName}</strong>
            </p>

            {importError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/60 p-3 text-xs font-bold text-rose-900">
                {importError}
              </div>
            )}

            {importSnapshot && (
              <div className="space-y-2">
                <label className="text-xs font-extrabold text-slate-900 block">
                  Um snapshot <code className="font-mono">pre_restauracao</code> será criado automaticamente antes de importar. Digite{' '}
                  <strong className="text-rose-700">IMPORTAR</strong> para prosseguir:
                </label>
                <input
                  type="text"
                  value={confirmImportText}
                  onChange={(e) => setConfirmImportText(e.target.value)}
                  placeholder="IMPORTAR"
                  className="liquid-glass-input w-full min-h-[44px] px-3.5 py-2 rounded-xl text-base font-mono uppercase text-slate-900"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="liquid-glass-pill min-h-[44px] px-4 py-2 rounded-full text-sm font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              {importSnapshot && (
                <button
                  type="button"
                  disabled={
                    importing ||
                    confirmImportText.trim().toUpperCase() !== 'IMPORTAR'
                  }
                  onClick={handleConfirmImport}
                  className="min-h-[44px] px-5 py-2 rounded-full bg-[#4F39F6] disabled:bg-indigo-300 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  {importing && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Importar Agora</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
