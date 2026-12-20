import React, { useState, useEffect } from 'react';
import { useChatStore } from './store/chatStore';
import { usePreferencesStore } from './store/preferencesStore';
import Sidebar from './components/Sidebar';
import ChatView from './components/ChatView';
import SettingsModal from './components/SettingsModal';
import { Toaster } from 'sonner';
import { Menu } from 'lucide-react';

function App() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const initialize = useChatStore((state) => state.initialize);
  const theme = usePreferencesStore((state) => state.theme);
  const hydratePreferences = usePreferencesStore((state) => state.hydratePreferences);

  useEffect(() => {
    hydratePreferences();
    initialize();
  }, [hydratePreferences, initialize]);

  return (
    <div className="flex h-screen overflow-hidden bg-artemis-dark text-artemis-text transition-colors duration-200">
      <Toaster theme={theme} position="top-center" richColors />

      {/* Mobile Sidebar Overlay */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-10 md:hidden"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      <Sidebar
        isOpen={isSidebarOpen}
        toggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
      />

      <div className="flex-1 flex flex-col min-w-0 relative h-full">
        {/* Mobile Header (Hamburger Menu) */}
        <div className="md:hidden absolute top-3 left-4 z-20">
          <button
            type="button"
            onClick={() => setIsSidebarOpen(true)}
            aria-label="Abrir menu lateral"
            className="p-2 bg-artemis-panel backdrop-blur-md rounded-md text-artemis-text border border-artemis-border shadow-xs"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>

        <ChatView />
      </div>

      <SettingsModal />
    </div>
  );
}

export default App;
