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
          style.textContent = '#communityNameField{display:none}.bs-done:disabled{background:#e7e3da!important;color:#777!important;cursor:not-allowed;opacity:.75;box-shadow:none}';
          doc.head.append(style);
          const script = doc.createElement('script');
          script.id = 'upkeep-flow-overrides';
          script.src = '/upkeep-flow-overrides.js?v=20261222-home-responsibilities';
          doc.body.append(script);
        }}
      />
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
