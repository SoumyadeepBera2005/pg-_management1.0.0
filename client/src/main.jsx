import React from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

export function App() {
  return (
    <main className="reference-app" aria-label="UpKeep application">
      <iframe
        title="UpKeep"
        src="/UpKeep_App_Design.html"
        onLoad={event => {
          const frame = event.currentTarget;
          const doc = frame.contentDocument;
          if (!doc || doc.getElementById('upkeep-flow-overrides')) return;
          frame.contentWindow.UPKEEP_API_BASE = String(import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
          const style = doc.createElement('style');
          style.textContent = '#communityNameField{display:none}.bs-done:disabled{background:#e7e3da!important;color:#777!important;cursor:not-allowed;opacity:.75;box-shadow:none}.bsw .bs-card>.bs-row{width:100%}.home-enquiry-title{margin-top:30px!important}.home-enquiry-grid{margin-bottom:30px!important}.home-topbar{background:transparent!important}.home-topbar .menu-trigger,.home-topbar .top-icon{background:transparent!important;border-color:transparent!important;box-shadow:none!important}.home-topbar .hamburger span{background:#fff!important}.sidebar{width:min(310px,80vw)!important}.chat-unread{background:#22c55e!important;border-color:#fff!important}@media(max-width:650px){#floatingChat{position:fixed!important;z-index:35!important}#chatWindow{position:fixed!important;inset:0!important;width:100vw!important;height:100dvh!important;max-height:none!important;border:0!important;border-radius:0!important;right:auto!important;bottom:auto!important}#chatDragHandle{padding-top:max(14px,env(safe-area-inset-top))!important}}';
          doc.head.append(style);
          const script = doc.createElement('script');
          script.id = 'upkeep-flow-overrides';
          script.src = '/upkeep-flow-overrides.js?v=20261222-chat-unread-dot';
          doc.body.append(script);
        }}
      />
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
