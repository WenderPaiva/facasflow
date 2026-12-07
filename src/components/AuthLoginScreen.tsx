import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Layers,
  Loader2,
  Lock,
  Mail,
} from 'lucide-react';
import { signInWithSupabase } from '../services/supabaseDataService';
import { AuthSession } from '../types/order';

interface AuthLoginScreenProps {
  onAuthenticated: (session: AuthSession) => Promise<void> | void;
}

export const AuthLoginScreen: React.FC<AuthLoginScreenProps> = ({
  onAuthenticated,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      const res = await signInWithSupabase(normalizedEmail, password);
      if (res.error || !res.session) {
        setErrorMsg(res.error || 'Falha na autenticação.');
        return;
      }
      await onAuthenticated(res.session);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] text-slate-900 flex flex-col justify-center items-center px-4 py-8 pt-[calc(2rem+env(safe-area-inset-top))] pb-[calc(2rem+env(safe-area-inset-bottom))] relative selection:bg-indigo-500 selection:text-white">
      <div className="w-full max-w-md rounded-[32px] liquid-glass p-6 sm:p-9 shadow-2xl relative z-10 min-w-0">
        {/* Clean Brand Header */}
        <div className="flex flex-col items-center justify-center gap-2 mb-7">
          <div className="flex items-center justify-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 via-purple-500 to-sky-400 p-[1.5px] shadow-md shadow-indigo-500/25 flex items-center justify-center shrink-0">
              <div className="w-full h-full bg-white/90 rounded-[10px] flex items-center justify-center">
                <Layers className="w-5 h-5 text-indigo-600 stroke-[2.2]" />
              </div>
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 leading-none frosted-text-depth">
              Facas<span className="text-indigo-600">Flow</span>
            </h1>
          </div>
          <p className="text-xs font-semibold text-slate-600">
            Acesso Administrativo Exclusivo
          </p>
        </div>

        {errorMsg && (
          <div className="mb-5 p-3.5 rounded-2xl bg-rose-500/15 border border-rose-300/70 text-rose-800 text-xs font-semibold flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleLoginSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              E-mail
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Digite seu e-mail"
                className="liquid-glass-pill w-full min-h-[44px] pl-10 pr-4 py-3 rounded-2xl text-base text-slate-900 placeholder-slate-500 focus:ring-2 focus:ring-indigo-500/50 outline-none transition"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Senha
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="liquid-glass-pill w-full min-h-[44px] pl-10 pr-4 py-3 rounded-2xl text-base text-slate-900 placeholder-slate-500 focus:ring-2 focus:ring-indigo-500/50 outline-none transition"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full min-h-[48px] py-3.5 px-5 rounded-full font-bold text-sm bg-gradient-to-r from-indigo-600 via-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white border border-white/40 shadow-xl shadow-indigo-600/30 flex items-center justify-center gap-2 transition cursor-pointer mt-2 active:scale-95 disabled:opacity-60"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ArrowRight className="w-4 h-4" />
            )}
            <span>{isSubmitting ? 'Autenticando...' : 'Entrar no Painel'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
