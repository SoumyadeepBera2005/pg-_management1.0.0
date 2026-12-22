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
          frame.contentWindow.UPKEEP_REQUEST_NOTIFICATION_PERMISSION = () => {
            if (!('Notification' in window)) return Promise.resolve('unsupported');
            return Notification.requestPermission();
          };
          const style = doc.createElement('style');
          style.textContent = '#communityNameField{display:none}.bs-done:disabled{background:#e7e3da!important;color:#777!important;cursor:not-allowed;opacity:.75;box-shadow:none}.bsw .bs-card>.bs-row{width:100%}.bsw .bs-line>span:first-child{color:#526174;font-weight:650}.bsw .bs-line>span.member-name-value{color:#183c59;font-weight:800}.bsw .bs-line>b,.bsw .bs-line>span:last-child{color:#183c59;font-weight:750}.bsw .bs-line b.current-turn{color:#c43c35!important}.bsw .save-row button[data-upkeep-edit-bill],.bsw .save-row button[data-upkeep-edit-task],.bsw button[data-rule-edit]{background:#eaf5ff!important;border-color:#acd8ee!important;color:#08658b!important;font-weight:800}.bsw .save-row button[data-upkeep-delete-bill],.bsw .save-row button[data-upkeep-delete-task],.bsw button[data-rule-delete]{background:#fff0ee!important;border-color:#efc2bd!important;color:#b43d35!important;font-weight:800}.rule-number{color:#b75d0c}.upkeep-breadcrumbs{display:flex;align-items:center;gap:7px;min-width:0;margin:0 auto 14px;padding:3px 0;overflow-x:auto;white-space:nowrap;scrollbar-width:none;color:#718091;font-size:13px}.upkeep-breadcrumbs::-webkit-scrollbar{display:none}.upkeep-breadcrumbs button{flex:0 0 auto;border:0;background:transparent;padding:4px 0;color:#11668a;font-size:13px;font-weight:700}.upkeep-breadcrumbs button[aria-current="page"]{color:#27394b;font-weight:800}.home-enquiry-title{margin-top:30px!important}.home-enquiry-grid{margin-bottom:30px!important}.home-topbar{background:transparent!important}.home-topbar .menu-trigger,.home-topbar .top-icon{background:transparent!important;border-color:transparent!important;box-shadow:none!important}.home-topbar .hamburger span{background:#fff!important}.home-topbar .notification-trigger{font-size:32px!important}.home-topbar #locationButton .pin{width:30px!important;height:30px!important}.sidebar{width:min(310px,80vw)!important}.chat-unread{background:#22c55e!important;border-color:#fff!important}.meal-system-page .bs-tabs{position:static;grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch}.meal-system-page .meal-options-meal-tabs{grid-template-columns:repeat(3,minmax(0,1fr))}.meal-system-page .meal-options-meal-tabs button:first-child{grid-column:auto}.meal-system-page .bs-tabs button{height:auto;min-height:48px;padding:8px 5px;white-space:normal;overflow-wrap:anywhere;word-break:normal;line-height:1.2;text-align:center;font-size:12px}.meal-system-page .meal-section-tabs button{min-height:44px}.meal-system-page .meal-history-member{display:block;margin:2px 0 10px;color:#173b58;font-size:16px}.meal-system-page .meal-history-slot{margin:8px 0;padding:8px 12px;border:1px solid #efe2cb;border-radius:12px;background:#fffaf2}.meal-system-page .meal-history-slot>.bs-line{padding:5px 0}.meal-system-page .bazaar-actions{display:flex;align-items:center;gap:12px;margin-top:10px}.meal-system-page .bazaar-actions button{margin:0}.meal-system-page .bazaar-actions [data-bazaar-edit-list]{flex:0 0 auto;width:auto;min-width:66px;padding:8px 16px}.meal-system-page .bazaar-actions [data-bazaar-complete]{flex:1;min-width:0}@media(max-width:600px){.upkeep-breadcrumbs{gap:3px;overflow:hidden;font-size:10px}.upkeep-breadcrumbs button{min-width:0;flex:0 1 auto;overflow:hidden;text-overflow:ellipsis;font-size:10px}.upkeep-breadcrumbs span{flex:0 0 auto}}@media(max-width:650px){#floatingChat{position:fixed!important;z-index:35!important}#chatWindow{position:fixed!important;inset:0!important;width:100vw!important;height:100dvh!important;max-height:none!important;border:0!important;border-radius:0!important;right:auto!important;bottom:auto!important}#chatDragHandle{padding-top:max(14px,env(safe-area-inset-top))!important}}';
          doc.head.append(style);
          const script = doc.createElement('script');
          script.id = 'upkeep-flow-overrides';
          script.src = '/upkeep-flow-overrides.js?v=20261222-meal-history-group-cards-v21';
          doc.body.append(script);
        }}
      />
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
