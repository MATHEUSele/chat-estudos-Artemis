import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Sun, Moon, Settings, User, ShieldCheck, Check, Mic, Keyboard } from 'lucide-react';
import { toast } from 'sonner';
import { usePreferencesStore } from '../store/preferencesStore';
import { getUserInitials, MAX_DISPLAY_NAME_LENGTH } from '../lib/preferencesStorage';

const SPEECH_LANGUAGE_LABELS = {
  'pt-BR': 'Português (Brasil)',
  'en-US': 'English (US)',
  'es-ES': 'Español',
};

export default function SettingsModal() {
  const {
    activeModal,
    closeModal,
    openModal,
    theme,
    setTheme,
    settings,
    updateSettings,
    account,
    setDisplayName,
  } = usePreferencesStore();

  const savedName = account?.profile?.displayName || '';
  const [nameInput, setNameInput] = useState(savedName);

  useEffect(() => {
    if (activeModal) {
      setNameInput(savedName);
    }
  }, [activeModal, savedName]);

  useEffect(() => {
    if (!activeModal) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        closeModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeModal, closeModal]);

  if (!activeModal) return null;

  const initials = getUserInitials(nameInput || savedName);

  const handleSaveProfile = (event) => {
    event.preventDefault();
    const updated = setDisplayName(nameInput);
    setNameInput(updated);
    toast.success(updated ? `Nome salvo como "${updated}".` : 'Nome removido do perfil local.');
  };

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
        onClick={closeModal}
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.16 }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg rounded-2xl border border-artemis-border bg-[var(--artemis-bg)] text-artemis-text shadow-2xl overflow-hidden"
        >
          {/* Cabeçalho */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--artemis-border-subtle)]">
            <h2 id="settings-modal-title" className="text-lg font-semibold">
              {activeModal === 'account' ? 'Minha Conta' : 'Configurações'}
            </h2>
            <button
              type="button"
              onClick={closeModal}
              aria-label="Fechar janela"
              className="p-2 rounded-lg text-artemis-muted hover:text-artemis-text hover:bg-artemis-surface-hover transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navegação entre abas */}
          <div className="flex border-b border-[var(--artemis-border-subtle)] px-6 pt-2 gap-4 bg-[var(--artemis-sidebar)]/50">
            <button
              type="button"
              onClick={() => openModal('settings')}
              className={`flex items-center gap-2 pb-3 pt-2 text-sm font-medium border-b-2 transition-colors ${
                activeModal === 'settings'
                  ? 'border-artemis-primary text-artemis-primary'
                  : 'border-transparent text-artemis-muted hover:text-artemis-text'
              }`}
            >
              <Settings className="w-4 h-4" />
              <span>Preferências</span>
            </button>
            <button
              type="button"
              onClick={() => openModal('account')}
              className={`flex items-center gap-2 pb-3 pt-2 text-sm font-medium border-b-2 transition-colors ${
                activeModal === 'account'
                  ? 'border-artemis-primary text-artemis-primary'
                  : 'border-transparent text-artemis-muted hover:text-artemis-text'
              }`}
            >
              <User className="w-4 h-4" />
              <span>Minha Conta</span>
            </button>
          </div>

          {/* Conteúdo */}
          <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
            {activeModal === 'settings' ? (
              <>
                {/* Aparência / Tema */}
                <section className="space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-artemis-text">Aparência</h3>
                    <p className="text-xs text-artemis-muted">
                      Escolha entre o tema escuro ou claro. Sua preferência fica salva neste navegador.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setTheme('dark')}
                      aria-pressed={theme === 'dark'}
                      className={`flex items-center justify-between p-3.5 rounded-xl border text-left transition-all ${
                        theme === 'dark'
                          ? 'border-artemis-primary bg-artemis-primary/10 text-artemis-text ring-1 ring-artemis-primary/40'
                          : 'border-artemis-border bg-artemis-surface hover:bg-artemis-surface-hover text-artemis-muted'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded-lg bg-slate-900 text-indigo-400 border border-white/10">
                          <Moon className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-medium text-artemis-text">Escuro</div>
                          <div className="text-xs text-artemis-muted">Padrão Artemis</div>
                        </div>
                      </div>
                      {theme === 'dark' && <Check className="w-4 h-4 text-artemis-primary shrink-0" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => setTheme('light')}
                      aria-pressed={theme === 'light'}
                      className={`flex items-center justify-between p-3.5 rounded-xl border text-left transition-all ${
                        theme === 'light'
                          ? 'border-artemis-primary bg-artemis-primary/10 text-artemis-text ring-1 ring-artemis-primary/40'
                          : 'border-artemis-border bg-artemis-surface hover:bg-artemis-surface-hover text-artemis-muted'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded-lg bg-amber-50 text-amber-600 border border-amber-200">
                          <Sun className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-medium text-artemis-text">Claro</div>
                          <div className="text-xs text-artemis-muted">Alto contraste diurno</div>
                        </div>
                      </div>
                      {theme === 'light' && <Check className="w-4 h-4 text-artemis-primary shrink-0" />}
                    </button>
                  </div>
                </section>

                {/* Comportamento do Chat */}
                <section className="space-y-3 pt-2 border-t border-[var(--artemis-border-subtle)]">
                  <div className="flex items-center gap-2">
                    <Keyboard className="w-4 h-4 text-artemis-primary" />
                    <h3 className="text-sm font-semibold text-artemis-text">Entrada e Mensagens</h3>
                  </div>

                  <label className="flex items-center justify-between gap-4 p-3 rounded-xl border border-artemis-border bg-artemis-surface cursor-pointer">
                    <div>
                      <div className="text-sm font-medium text-artemis-text">Enviar ao pressionar Enter</div>
                      <div className="text-xs text-artemis-muted">
                        Use Shift + Enter para quebrar linha quando ativado.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.sendOnEnter)}
                      onChange={(e) => updateSettings({ sendOnEnter: e.target.checked })}
                      className="w-4 h-4 accent-indigo-500 rounded cursor-pointer"
                    />
                  </label>
                </section>

                {/* Voz e Áudio */}
                <section className="space-y-3 pt-2 border-t border-[var(--artemis-border-subtle)]">
                  <div className="flex items-center gap-2">
                    <Mic className="w-4 h-4 text-artemis-primary" />
                    <h3 className="text-sm font-semibold text-artemis-text">Áudio e Ditado por Voz</h3>
                  </div>

                  <div className="space-y-3">
                    <div className="p-3 rounded-xl border border-artemis-border bg-artemis-surface space-y-2">
                      <label htmlFor="speech-lang-select" className="block text-sm font-medium text-artemis-text">
                        Idioma do reconhecimento de voz
                      </label>
                      <select
                        id="speech-lang-select"
                        value={settings.speechLang || 'pt-BR'}
                        onChange={(e) => updateSettings({ speechLang: e.target.value })}
                        className="w-full rounded-lg border border-artemis-border bg-[var(--artemis-bg)] text-artemis-text px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-artemis-primary"
                      >
                        {Object.entries(SPEECH_LANGUAGE_LABELS).map(([code, label]) => (
                          <option key={code} value={code}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <label className="flex items-center justify-between gap-4 p-3 rounded-xl border border-artemis-border bg-artemis-surface cursor-pointer">
                      <div>
                        <div className="text-sm font-medium text-artemis-text">Enviar áudio transcrito automaticamente</div>
                        <div className="text-xs text-artemis-muted">
                          Quando desativado, o texto transcrito vai para o campo de mensagem para revisão.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(settings.autoSendVoice)}
                        onChange={(e) => updateSettings({ autoSendVoice: e.target.checked })}
                        className="w-4 h-4 accent-indigo-500 rounded cursor-pointer"
                      />
                    </label>
                  </div>
                </section>
              </>
            ) : (
              <>
                {/* Perfil Local */}
                <form onSubmit={handleSaveProfile} className="space-y-4">
                  <div className="flex items-center gap-4 p-4 rounded-xl border border-artemis-border bg-artemis-surface">
                    <div className="w-12 h-12 rounded-full bg-artemis-primary/20 text-artemis-primary flex items-center justify-center font-semibold text-base shrink-0">
                      {initials || <User className="w-6 h-6" />}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-artemis-text truncate">
                        {savedName || 'Usuário Local'}
                      </div>
                      <div className="text-xs text-artemis-muted">
                        {account?.auth?.status === 'authenticated'
                          ? `Conectado via ${account.auth.provider}`
                          : 'Perfil local salvo neste dispositivo'}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label htmlFor="account-display-name" className="block text-sm font-medium text-artemis-text">
                      Seu nome
                    </label>
                    <input
                      id="account-display-name"
                      type="text"
                      maxLength={MAX_DISPLAY_NAME_LENGTH}
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      placeholder="Como a Artemis deve chamar você?"
                      className="w-full rounded-xl border border-artemis-border bg-artemis-surface px-3.5 py-2.5 text-sm text-artemis-text placeholder:text-artemis-subtle focus:outline-none focus:ring-2 focus:ring-artemis-primary"
                    />
                    <div className="flex items-center justify-between text-xs text-artemis-muted">
                      <span>Usado na barra lateral e na identificação das suas mensagens.</span>
                      <span>{nameInput.length}/{MAX_DISPLAY_NAME_LENGTH}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    {savedName && (
                      <button
                        type="button"
                        onClick={() => {
                          setDisplayName('');
                          setNameInput('');
                          toast.success('Nome removido do perfil local.');
                        }}
                        className="px-3.5 py-2 rounded-xl text-xs font-medium border border-artemis-border text-artemis-muted hover:text-artemis-text hover:bg-artemis-surface-hover transition-colors"
                      >
                        Limpar nome
                      </button>
                    )}
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl text-sm font-medium bg-artemis-primary text-white hover:opacity-90 transition-opacity"
                    >
                      Salvar perfil
                    </button>
                  </div>
                </form>

                {/* Estrutura preparada para futura autenticação */}
                <section className="p-4 rounded-xl border border-dashed border-artemis-border bg-artemis-surface/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-medium text-artemis-text">
                      <ShieldCheck className="w-4 h-4 text-artemis-primary" />
                      <span>Autenticação e Sincronização</span>
                    </div>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-artemis-primary/15 text-artemis-primary">
                      Em breve
                    </span>
                  </div>
                  <p className="text-xs text-artemis-muted leading-relaxed">
                    Sua sessão opera em modo <strong>100% local e privado</strong>. A estrutura de conta já está
                    preparada para futura vinculação opcional com provedores externos (como Google) sem perder suas
                    preferências locais.
                  </p>
                </section>
              </>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
