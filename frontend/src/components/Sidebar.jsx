import React from 'react';
import { useChatStore } from '../store/chatStore';
import { usePreferencesStore } from '../store/preferencesStore';
import { getUserInitials } from '../lib/preferencesStorage';
import { MessageSquare, Plus, Settings, User, Sun, Moon } from 'lucide-react';

export default function Sidebar({ isOpen, toggleSidebar }) {
  const {
    sessions: recentChats,
    activeSessionId,
    newSession,
    openSession,
    isThinking,
    isLoadingSession,
    sessionError,
    initialize,
  } = useChatStore();
  const { theme, toggleTheme, openModal, account } = usePreferencesStore();

  const busy = isThinking || isLoadingSession;
  const displayName = account?.profile?.displayName || '';
  const initials = getUserInitials(displayName);

  const handleOpenSettings = () => {
    openModal('settings');
    if (isOpen) toggleSidebar();
  };

  const handleOpenAccount = () => {
    openModal('account');
    if (isOpen) toggleSidebar();
  };

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-20 w-64 bg-[var(--artemis-sidebar)] border-r border-[var(--artemis-border-subtle)] transform transition-transform duration-300 flex flex-col ${
        isOpen ? 'translate-x-0' : '-translate-x-full'
      } md:relative md:translate-x-0`}
    >
      {/* Botão Novo Chat */}
      <div className="p-4">
        <button
          type="button"
          onClick={newSession}
          disabled={busy}
          className="disabled:opacity-50 w-full flex items-center gap-2 px-4 py-3 bg-artemis-surface hover:bg-artemis-surface-hover rounded-lg text-sm text-artemis-text transition-colors border border-artemis-border group shadow-xs"
        >
          <Plus className="w-4 h-4 text-artemis-muted group-hover:text-artemis-text transition-colors" />
          <span className="font-medium">Novo Chat</span>
        </button>
      </div>

      {/* Histórico Recente */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div>
          <h3 className="text-xs font-semibold text-artemis-subtle uppercase tracking-wider mb-3 px-2">
            Conversas
          </h3>
          {sessionError && (
            <div role="alert" className="text-sm text-red-500 dark:text-red-300 mb-3 px-2">
              {sessionError}
              <button
                type="button"
                onClick={() => (activeSessionId ? openSession(activeSessionId) : initialize())}
                disabled={busy}
                className="block underline mt-2"
              >
                Tentar novamente
              </button>
            </div>
          )}
          {isLoadingSession && <p className="text-sm text-artemis-muted px-2">Carregando...</p>}
          <div className="space-y-1">
            {recentChats.map((chat) => (
              <button
                type="button"
                onClick={() => {
                  openSession(chat.id);
                  if (isOpen) toggleSidebar();
                }}
                disabled={busy}
                aria-current={chat.id === activeSessionId ? 'page' : undefined}
                key={chat.id}
                className="disabled:opacity-50 aria-[current=page]:bg-[var(--artemis-surface-active)] aria-[current=page]:text-artemis-text aria-[current=page]:font-medium w-full flex items-center gap-3 px-2.5 py-2 text-sm text-artemis-muted hover:text-artemis-text hover:bg-artemis-surface-hover rounded-md transition-colors text-left truncate"
              >
                <MessageSquare className="w-4 h-4 shrink-0 opacity-75" />
                <span className="truncate">{chat.title}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Rodapé (Tema / Configurações / Conta) */}
      <div className="p-4 border-t border-[var(--artemis-border-subtle)] space-y-1.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleOpenSettings}
            className="flex-1 flex items-center gap-3 px-2.5 py-2 text-sm text-artemis-muted hover:text-artemis-text hover:bg-artemis-surface-hover rounded-md transition-colors text-left"
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>Configurações</span>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
            aria-label={theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
            className="p-2 text-artemis-muted hover:text-artemis-text hover:bg-artemis-surface-hover rounded-md transition-colors border border-transparent hover:border-artemis-border"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <button
          type="button"
          onClick={handleOpenAccount}
          className="w-full flex items-center gap-3 px-2.5 py-2 text-sm text-artemis-muted hover:text-artemis-text hover:bg-artemis-surface-hover rounded-md transition-colors text-left"
        >
          <div className="w-6 h-6 rounded-full bg-artemis-primary/20 flex items-center justify-center text-artemis-primary text-[11px] font-semibold shrink-0">
            {initials || <User className="w-3.5 h-3.5" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium text-artemis-text">
              {displayName || 'Minha Conta'}
            </div>
            {displayName && (
              <div className="text-[11px] text-artemis-subtle truncate">Perfil local</div>
            )}
          </div>
        </button>
      </div>
    </aside>
  );
}
