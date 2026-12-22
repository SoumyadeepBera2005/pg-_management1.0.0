import React from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

export function App() {
  return (
    <main className="reference-app" aria-label="UpKeep application">
      <iframe
        title="UpKeep"
        src="/UpKeep_App_Design.html?v=20261222-login-name-spacing-v1"
        onLoad={event => {
          const frame = event.currentTarget;
          const doc = frame.contentDocument;
          const syncMobileViewport = () => {
            if (!doc) return;
            if (!window.matchMedia('(max-width: 760px)').matches) {
              frame.style.height = '100dvh';
              frame.style.minHeight = '100dvh';
              doc.documentElement.style.removeProperty('--upkeep-viewport-height');
              return;
            }
            const height = Math.round(window.visualViewport?.height || window.innerHeight);
            frame.style.height = `${height}px`;
            frame.style.minHeight = `${height}px`;
            doc.documentElement.style.setProperty('--upkeep-viewport-height', `${height}px`);
          };
          syncMobileViewport();
          window.addEventListener('resize', syncMobileViewport);
          window.visualViewport?.addEventListener('resize', syncMobileViewport);
          if (!doc || doc.getElementById('upkeep-flow-overrides')) return;
          frame.contentWindow.UPKEEP_API_BASE = String(import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
          frame.contentWindow.UPKEEP_REQUEST_NOTIFICATION_PERMISSION = () => {
            if (!('Notification' in window)) return Promise.resolve('unsupported');
            return Notification.requestPermission();
          };
          const style = doc.createElement('style');
          style.textContent = '#communityNameField{display:none;margin-top:14px!important;margin-bottom:20px!important}#communityNameField label{margin-bottom:10px!important}.bs-done:disabled{background:#e7e3da!important;color:#777!important;cursor:not-allowed;opacity:.75;box-shadow:none}.bsw .bs-card>.bs-row{width:100%}.bsw .bs-line>span:first-child{color:#526174;font-weight:650}.bsw .bs-line>span.member-name-value{color:#183c59;font-weight:800}.bsw .bs-line>b,.bsw .bs-line>span:last-child{color:#183c59;font-weight:750}.bsw .bs-line b.current-turn{color:#c43c35!important}.bsw .save-row button[data-upkeep-edit-bill],.bsw .save-row button[data-upkeep-edit-task],.bsw button[data-rule-edit]{background:#eaf5ff!important;border-color:#acd8ee!important;color:#08658b!important;font-weight:800}.bsw .save-row button[data-upkeep-delete-bill],.bsw .save-row button[data-upkeep-delete-task],.bsw button[data-rule-delete]{background:#fff0ee!important;border-color:#efc2bd!important;color:#b43d35!important;font-weight:800}.bill-paid-status{color:#16803c!important;font-weight:800}.bill-pending-status{color:#9b6b12!important;font-weight:800}.rule-number{color:#b75d0c}.upkeep-breadcrumbs{display:flex;align-items:center;gap:7px;min-width:0;margin:0 auto 14px;padding:3px 0;overflow-x:auto;white-space:nowrap;scrollbar-width:none;color:#718091;font-size:13px}.upkeep-breadcrumbs::-webkit-scrollbar{display:none}.upkeep-breadcrumbs button{flex:0 0 auto;border:0;background:transparent;padding:4px 0;color:#11668a;font-size:13px;font-weight:700}.upkeep-breadcrumbs button[aria-current="page"]{color:#27394b;font-weight:800}.home-enquiry-title{margin-top:30px!important}.home-enquiry-grid{margin-bottom:30px!important}.bottom-item{position:relative}.bottom-item.active::before{content:"";position:absolute;top:-7px;left:50%;transform:translateX(-50%);width:min(56px,45%);height:3px;border-radius:0 0 3px 3px;background:#f28a22}.home-topbar{background:transparent!important}.home-topbar .menu-trigger,.home-topbar .top-icon{background:transparent!important;border-color:transparent!important;box-shadow:none!important}.home-topbar .hamburger span{background:#fff!important}.home-topbar .notification-trigger{font-size:32px!important}.home-topbar #locationButton .pin{width:30px!important;height:30px!important}.sidebar{width:min(310px,80vw)!important}.chat-unread{background:#22c55e!important;border-color:#fff!important}.meal-system-page .bs-tabs{position:static;grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch}.meal-system-page .meal-options-meal-tabs{grid-template-columns:repeat(3,minmax(0,1fr))}.meal-system-page .meal-options-meal-tabs button:first-child{grid-column:auto}.meal-system-page .bs-tabs button{height:auto;min-height:48px;padding:8px 5px;white-space:normal;overflow-wrap:anywhere;word-break:normal;line-height:1.2;text-align:center;font-size:12px}.meal-system-page .meal-section-tabs button{min-height:44px}.meal-system-page .meal-history-member{display:block;margin:2px 0 10px;color:#173b58;font-size:16px}.meal-system-page .meal-history-slot{margin:8px 0;padding:8px 12px;border:1px solid #efe2cb;border-radius:12px;background:#fffaf2}.meal-system-page .meal-history-slot>.bs-line{padding:5px 0}.meal-system-page .meal-history-day>.bs-more{border-top:0;padding:10px 12px}.meal-system-page .meal-history-date{display:block;margin:2px 0 8px;color:#173b58;font-size:15px}.meal-system-page .meal-history-person{margin:7px 0;border:1px solid #eadfcf;border-radius:12px;overflow:hidden}.meal-system-page .meal-history-summary,.meal-system-page .bazaar-history-summary{width:100%;min-width:0;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:0;background:#fffaf2;color:#173b58;text-align:left}.meal-system-page .meal-history-summary>span,.meal-system-page .bazaar-history-summary>span{min-width:0;flex:1}.meal-system-page .meal-history-summary small,.meal-system-page .bazaar-history-summary small{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#687789;font-size:12px}.meal-system-page .meal-history-chevron{flex:0 0 auto;color:#173b58;font-size:18px}.meal-system-page .meal-history-slot{margin:8px;padding:8px 12px;border:1px solid #efe2cb;border-radius:12px;background:#fffaf2}.meal-system-page .meal-history-entry+.meal-history-entry{margin-top:8px;padding-top:8px;border-top:1px dashed #e7d7bd}.meal-system-page .meal-history-next,.meal-system-page .meal-history-next b,.meal-system-page .bazaar-history-total,.meal-system-page .bazaar-history-total b,.meal-system-page .bazaar-history-next,.meal-system-page .bazaar-history-next b{color:#173b58;font-weight:800}.meal-system-page .bazaar-history-card>.bs-more{padding-top:8px}.meal-system-page .bazaar-actions{display:flex;align-items:center;gap:12px;margin-top:10px}.meal-system-page .bazaar-actions button{margin:0}.meal-system-page .bazaar-actions [data-bazaar-edit-list]{flex:0 0 auto;width:auto;min-width:66px;padding:8px 16px}.meal-system-page .bazaar-actions [data-bazaar-complete]{flex:1;min-width:0}@media(max-width:600px){.upkeep-breadcrumbs{gap:3px;overflow:hidden;font-size:13px}.upkeep-breadcrumbs button{min-width:0;flex:0 1 auto;overflow:hidden;text-overflow:ellipsis;font-size:13px}.upkeep-breadcrumbs span{flex:0 0 auto}}@media(max-width:760px){#sidebar{position:fixed!important;top:0!important;bottom:0!important;height:var(--upkeep-viewport-height,100dvh)!important;max-height:var(--upkeep-viewport-height,100dvh)!important;overflow-y:auto!important;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;z-index:60!important;padding-bottom:calc(28px + env(safe-area-inset-bottom))!important}#drawerBackdrop{z-index:50!important}#appScreen.active{height:var(--upkeep-viewport-height,100dvh)!important;min-height:var(--upkeep-viewport-height,100dvh)!important;overflow:hidden}#homePage,#contentPage{flex:1;min-height:0;height:100%;max-height:var(--upkeep-viewport-height,100dvh);overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}#bottomBar{position:fixed!important;left:0!important;right:0!important;bottom:0!important;z-index:40!important;min-height:calc(70px + env(safe-area-inset-bottom))!important;padding-bottom:calc(7px + env(safe-area-inset-bottom))!important}.workspace{padding-bottom:calc(120px + env(safe-area-inset-bottom))!important}}@media(max-width:650px){#floatingChat{position:fixed!important;z-index:35!important}#chatWindow{position:fixed!important;inset:0!important;width:100vw!important;height:100dvh!important;max-height:none!important;border:0!important;border-radius:0!important;right:auto!important;bottom:auto!important}#chatDragHandle{padding-top:max(14px,env(safe-area-inset-top))!important}}@media(max-width:650px){html.chat-open #floatingChat{position:fixed!important;inset:0!important;width:100vw!important;height:var(--upkeep-viewport-height,100dvh)!important;z-index:100!important;background:#f7fafc!important}html.chat-open #chatWindow{position:fixed!important;inset:0!important;width:100vw!important;height:var(--upkeep-viewport-height,100dvh)!important;max-height:none!important;border:0!important;border-radius:0!important;right:auto!important;bottom:auto!important;padding-top:env(safe-area-inset-top)!important;box-sizing:border-box!important;z-index:101!important}html.chat-open #chatMessages{min-height:0;padding-bottom:12px!important}html.chat-open #chatForm{padding-bottom:calc(10px + env(safe-area-inset-bottom))!important}html.chat-open #chatBubble,html.chat-open #bottomBar{display:none!important}}';
          doc.head.append(style);
          const script = doc.createElement('script');
          script.id = 'upkeep-flow-overrides';
          script.src = '/upkeep-flow-overrides.js?v=20261222-bill-history-cycle-v28';
          doc.body.append(script);
        }}
      />
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
