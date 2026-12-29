(() => {
  const $ = id => document.getElementById(id);
  const ICON_EDIT = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="blue" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"/></svg>';
  const ICON_DELETE = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="red" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>';
  const confirmPopup = message => new Promise(resolve => {
    const existing = $('upkeepConfirmOverlay');
    if (existing) existing.remove();
    const overlay = document.createElement('div');
    overlay.id = 'upkeepConfirmOverlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:200;background:rgba(15,23,42,.48);display:flex;align-items:center;justify-content:center;padding:20px';
    overlay.innerHTML = `<div role="dialog" aria-modal="true" style="width:100%;max-width:340px;background:#fff;border-radius:18px;padding:20px;box-shadow:0 16px 40px rgba(15,23,42,.24);text-align:center"><div style="font-size:16px;font-weight:800;color:#183c59;margin-bottom:18px;line-height:1.45">${escapeHtml(String(message || 'Are you sure?'))}</div><div style="display:flex;gap:10px;justify-content:center"><button type="button" data-confirm-cancel style="flex:1;height:42px;border:1px solid #d7dee6;border-radius:11px;background:#fff;color:#475569;font-size:14px;font-weight:700;cursor:pointer">Cancel</button><button type="button" data-confirm-ok style="flex:1;height:42px;border:0;border-radius:11px;background:#f28a22;color:#fff;font-size:14px;font-weight:800;cursor:pointer">OK</button></div></div>`;
    const finish = ok => {
      overlay.remove();
      resolve(ok);
    };
    overlay.addEventListener('click', event => {
      if (event.target === overlay || event.target.closest('[data-confirm-cancel]')) finish(false);
      else if (event.target.closest('[data-confirm-ok]')) finish(true);
    });
    document.body.appendChild(overlay);
  });
  const apiBase = String(window.UPKEEP_API_BASE || '').replace(/\/+$/, '');
  const apiUrl = path => {
    const localHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
    if (!apiBase && !localHost) {
      throw new Error('Backend URL is missing. Set VITE_API_URL in Vercel and redeploy the frontend.');
    }
    return `${apiBase}${path}`;
  };
  const readApiJson = async response => {
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      throw new Error(`Backend API returned a non-JSON response (HTTP ${response.status}). Check VITE_API_URL in Vercel and confirm the Render service is running.`);
    }
    return response.json();
  };
  const dbKey = 'upkeep_app_community_v3';
  let memberRefreshTimer = null;
  let editingBillId = null;
  let editingBillName = '';
  let editingBillAmount = '';
  let editingBillType = 'sh';
  let editingBillMembers = [];
  let expandedBillId = null;
  let expandedHistoryBillId = null;
  let editingTaskId = null;
  let editingTaskName = '';
  let editingTaskMembers = [];
  let expandedTaskId = null;
  let expandedTaskHistoryId = null;
  let taskLifecycleSyncBusy = false;
  let syncedBillData = null;
  let syncedTaskData = null;
  let volatileDb = null;
  const communityNameInput = $('communityName');
  const nameField = communityNameInput.closest('.field');
  nameField.id = 'communityNameField';
  const typeLabel = $('communityLabel');
  const readDb = () => {
    if (volatileDb) return volatileDb;
    try { return JSON.parse(localStorage.getItem(dbKey) || '{"communities":[]}'); }
    catch { return { communities: [] }; }
  };
  const writeDb = db => {
    volatileDb = db;
    const compact = {
      communities: (db.communities || []).map(community => ({
        key: community.key,
        type: community.type,
        name: community.name,
        token: community.token,
        admin: community.admin ? { name: community.admin.name, phone: community.admin.phone } : null,
        createdAt: community.createdAt,
        location: community.location || '',
        owner: {
          name: community.owner?.name || '',
          phone: community.owner?.phone || '',
          whatsapp: community.owner?.whatsapp || '',
          email: community.owner?.email || '',
          address: community.owner?.address || '',
        },
        members: (community.members || []).map(member => {
          const profile = member.profile || {};
          return {
            name: member.name,
            phone: member.phone,
            role: member.role,
            joinedAt: member.joinedAt,
            profile: {
              contact: profile.contact || member.phone || '',
              whatsapp: profile.whatsapp || '',
              age: profile.age || '',
              gender: profile.gender || '',
              dob: profile.dob || '',
              email: profile.email || '',
              address: profile.address || '',
            },
          };
        }),
      })),
    };
    const value = JSON.stringify(compact);
    try {
      localStorage.setItem(dbKey, value);
      return true;
    } catch (error) {
      if (error?.name !== 'QuotaExceededError' && error?.code !== 22) {
        console.warn('Could not save local community cache:', error);
        return false;
      }
      // Bill/task data is fetched from the server and is safe to rebuild.
      for (let index = localStorage.length - 1; index >= 0; index -= 1) {
        const key = localStorage.key(index);
        if (key?.startsWith('upkeep_bills_') || key?.startsWith('upkeep_tasks_')) localStorage.removeItem(key);
      }
      try {
        localStorage.setItem(dbKey, value);
        return true;
      } catch (retryError) {
        console.warn('Local storage is full; the current session will use memory cache:', retryError);
        return false;
      }
    }
  };
  // Route the original design's profile and owner saves through the compact,
  // quota-safe storage layer too.
  dbRead = readDb;
  dbWrite = writeDb;
  const keyFor = (type, name) => `${type}::${name.trim().toLowerCase()}`;
  const roomType = () => selectedType === 'MESS' ? 'Mess' : 'PG';
  ['upkeep_api_session_v1', 'upkeep_session_resume_v1'].forEach(key => {
    if (!localStorage.getItem(key)) {
      const legacyValue = sessionStorage.getItem(key);
      if (legacyValue) localStorage.setItem(key, legacyValue);
    }
  });
  const apiToken = () => localStorage.getItem('upkeep_api_session_v1');
  const apiHeaders = () => ({ Authorization: `Bearer ${apiToken()}`, 'Content-Type': 'application/json' });
  const communityKey = () => keyFor(selectedType, currentCommunity);
  const communityMembers = () => readDb().communities.find(item => item.key === communityKey())?.members || [];
  const phoneForName = (name, members) => members.find(member => member.name === name)?.phone || '';

  function writeBillsToStorage(data) {
    if (!data) return;
    try { localStorage.setItem(`upkeep_bills_${communityKey()}`, JSON.stringify(data)); } catch { /* ignore */ }
  }
  function writeTasksToStorage(data) {
    if (!data) return;
    try { localStorage.setItem(`upkeep_tasks_${communityKey()}`, JSON.stringify(data)); } catch { /* ignore */ }
  }
  function applyBillsState(state) {
    const members = communityMembers();
    const namesByPhone = Object.fromEntries(members.map(member => [member.phone, member.name]));
    const bills = (state.bills || []).map(bill => {
      // Use the server's bill_shares list for both bill types. Individual bills
      // also have one payment record per included member; don't infer membership.
      const memberNames = bill.sh || [];
      const memberPhones = memberNames.map(name => phoneForName(name, members)).filter(Boolean);
      const currentName = bill.turn || (memberNames.length ? memberNames[0] : '');
      const paid = {};
      Object.entries(bill.paidShares || {}).forEach(([name, at]) => {
        const phone = phoneForName(name, members);
        if (phone) paid[phone] = at;
      });
      return {
        id: String(bill.id), name: bill.t, total: Number(bill.a),
        type: bill.type === 'sh' ? 'shared' : 'individual', members: memberPhones,
        names: namesByPhone, turn: Math.max(0, memberNames.indexOf(currentName)),
        paid, last: bill.last || null, by: bill.by || 'Member', at: Number(bill.d || Date.now()), round: 0,
      };
    });
    const individualHistory = (state.billPayments || []).filter(item => item.type === 'ind').map(item => ({
      id: String(item.id), name: item.t, type: item.type, amount: Number(item.a),
      who: item.by || 'Member', at: Number(item.ts || Date.now()),
    }));
    const sharedGroups = new Map();
    const billsById = new Map((state.bills || []).map(bill => [String(bill.id), bill]));
    (state.billPayments || []).filter(item => item.type === 'sh' && item.billId != null).forEach(item => {
      const billId = String(item.billId);
      const cycleNo = Number(item.cycleNo || 0);
      const key = `${billId}:${cycleNo}`;
      const bill = billsById.get(billId);
      const memberNames = bill?.sh?.length ? bill.sh : (item.who || []);
      const memberPhones = memberNames.map(name => phoneForName(name, members)).filter(Boolean);
      let group = sharedGroups.get(key);
      if (!group) {
        group = {
          id: `shared-${billId}-${cycleNo}`, billId, cycleNo, historyKind: 'shared-bill',
          name: item.t, total: Number(bill?.a || (Number(item.a) * Math.max(1, memberPhones.length))),
          members: memberPhones, names: namesByPhone, paid: {}, at: Number(item.ts || Date.now()),
        };
        sharedGroups.set(key, group);
      }
      (item.who || [item.by]).forEach(name => {
        const phone = phoneForName(name, members);
        if (phone) group.paid[phone] = Number(item.ts || Date.now());
      });
      group.at = Math.max(group.at, Number(item.ts || Date.now()));
    });
    const history = [...individualHistory, ...sharedGroups.values()].sort((a, b) => a.at - b.at);
    const storageKey = `upkeep_bills_${communityKey()}`;
    const nextValue = JSON.stringify({ bills, history });
    const previousValue = syncedBillData ? JSON.stringify(syncedBillData) : localStorage.getItem(storageKey);
    const changed = previousValue !== nextValue;
    syncedBillData = { bills, history };
    if (changed) {
      try { localStorage.setItem(storageKey, nextValue); } catch { /* synced memory state remains usable */ }
    }
    return changed;
  }

  function applyTasksState(state) {
    const members = communityMembers();
    const storageKey = `upkeep_tasks_${communityKey()}`;
    let previousTasks = [];
    try { previousTasks = (syncedTaskData || JSON.parse(localStorage.getItem(storageKey) || '{"tasks":[]}')).tasks || []; }
    catch { previousTasks = []; }
    const previousById = new Map(previousTasks.map(task => [String(task.id), task]));
    const namesByPhone = Object.fromEntries(members.map(member => [member.phone, member.name]));
    const tasks = (state.chores || []).map(task => {
      const sequenceNames = task.sh?.length ? task.sh : [task.turn].filter(Boolean);
      const sequence = sequenceNames.map(name => phoneForName(name, members)).filter(Boolean);
      const current = task.turn || sequenceNames[0];
      return {
        id: String(task.id), name: task.n, seq: sequence, names: namesByPhone,
        type: task.type, createdBy: task.createdByMemberId, createdByName: task.createdByName || previousById.get(String(task.id))?.createdByName || '',
        handoverStatus: task.handoverStatus || null,
        handoverBy: phoneForName(task.handoverByName, members), handoverTo: phoneForName(task.handoverToName, members),
        handoverByName: task.handoverByName || '', handoverToName: task.handoverToName || '',
        done: Object.fromEntries(Object.entries(task.done || {}).map(([name, at]) => [phoneForName(name, members), at]).filter(([phone]) => phone)),
        turn: Math.max(0, sequenceNames.indexOf(current)), to: null,
        by: 'Community', at: previousById.get(String(task.id))?.at || Date.now(), last: task.last || null,
      };
    });
    const history = (state.choreHistory || []).map(item => ({
      id: String(item.id), name: item.c, who: item.who?.join(', ') || 'Member', for: '', at: Number(item.t || Date.now()),
    }));
    const nextValue = JSON.stringify({ tasks, history });
    const previousValue = syncedTaskData ? JSON.stringify(syncedTaskData) : localStorage.getItem(storageKey);
    const changed = previousValue !== nextValue;
    syncedTaskData = { tasks, history };
    if (changed) {
      try { localStorage.setItem(storageKey, nextValue); } catch { /* synced memory state remains usable */ }
    }
    return changed;
  }

  let visibleMealHandoverSignature = '';
  let mealHandoverRefreshBusy = false;
  let mealMutationInFlight = 0;
  let mealFlowEpoch = 0;
  async function refreshVisibleMealHandover() {
    const isVisible = () => $('contentPage')?.style.display !== 'none' && $('homePage')?.style.display === 'none';
    const heading = isVisible() ? $('contentPage')?.querySelector('h1')?.textContent : '';
    if (mealHandoverRefreshBusy || mealMutationInFlight > 0 || !apiToken() || !['My Delegation', 'My Undertaking'].includes(heading)) return;
    mealHandoverRefreshBusy = true;
    const startEpoch = mealFlowEpoch;
    try {
      const flow = await mealApi('/flow');
      if (!isVisible() || startEpoch !== mealFlowEpoch || mealMutationInFlight > 0) return;
      mealFlow = flow;
      mealLoadedAt = Date.now();
      const signature = JSON.stringify([flow.phase, flow.ownerId, flow.handoverById, flow.handoverToId]);
      if (visibleMealHandoverSignature && signature !== visibleMealHandoverSignature) {
        visibleMealHandoverSignature = signature;
        renderHandoverTasks(heading === 'My Delegation' ? 'delegation' : 'undertaking', flow);
      } else if (!visibleMealHandoverSignature) {
        visibleMealHandoverSignature = signature;
      }
    } catch (error) {
      console.warn('Could not refresh Bazaar handover:', error);
    } finally {
      mealHandoverRefreshBusy = false;
    }
  }
  function renderHandoverTasks(page, initialMealFlow = null) {
    const isDelegation = page === 'delegation';
    const tasks = (syncedTaskData?.tasks || []).filter(task => isDelegation
      ? task.handoverStatus === 'draft' && task.handoverBy === currentUser.phone
      : task.handoverStatus === 'pending' && task.handoverTo === currentUser.phone);
    const cards = tasks.map(task => {
      const members = task.seq || [];
      const nameFor = phone => task.names?.[phone] || 'Member';
      const suggested = task.handoverTo || members[(Number(task.turn) + 1) % Math.max(1, members.length)];
      const details = isDelegation
        ? `<div class="bs-line"><span>Delegate member</span></div><select class="bs-select" data-upkeep-delegate-member="${attr(task.id)}">${members.filter(phone => phone !== currentUser.phone).map(phone => `<option value="${attr(nameFor(phone))}" ${phone === suggested ? 'selected' : ''}>${escapeHtml(nameFor(phone))}${phone === suggested ? ' &#183; Next turn' : ''}</option>`).join('')}</select><button class="bs-done" data-upkeep-delegate-done="${attr(task.id)}">Delegate Done</button>`
        : `<div class="bs-line"><span>Delegated by</span><b>${escapeHtml(task.handoverByName || 'Member')}</b></div><button class="bs-done" data-upkeep-accept-task="${attr(task.id)}">Accept</button>`;
      const sub = isDelegation ? `Choose who takes over &#183; Suggested: ${escapeHtml(nameFor(suggested))}` : 'This task was handed over to you';
      return `<article class="bs-card"><div class="bs-row"><span><b>${escapeHtml(task.name)}</b><small>${sub}</small></span></div><div class="bs-more">${details}</div></article>`;
    }).join('');
    const title = isDelegation ? 'My Delegation' : 'My Undertaking';
    const empty = isDelegation ? 'You have no tasks waiting to be handed over.' : 'You have no task handovers to accept.';
    pageShell(title, isDelegation ? 'Choose a member for the next turn and hand over the task.' : 'Accept a handed over task to make it your turn.',
      `<div class="bs">${cards || `<div class="bs-card"><div class="empty-note">${empty}</div></div>`}</div>`);
    $('contentPage').classList.add('bsw');
    const useCachedFlow = initialMealFlow || mealFlow;
    if (!initialMealFlow && mealFlow && mealMutationInFlight === 0) {
      const startEpoch = mealFlowEpoch;
      mealApi('/flow').then(fresh => {
        if (startEpoch !== mealFlowEpoch || mealMutationInFlight > 0) return;
        mealFlow = fresh;
        mealLoadedAt = Date.now();
        const visible = $('contentPage')?.style.display !== 'none' && $('homePage')?.style.display === 'none';
        if (visible && $('contentPage')?.querySelector('h1')?.textContent === (isDelegation ? 'My Delegation' : 'My Undertaking')) {
          const sig = JSON.stringify([fresh.phase, fresh.ownerId, fresh.handoverById, fresh.handoverToId]);
          if (sig !== visibleMealHandoverSignature) renderHandoverTasks(page, fresh);
        }
      }).catch(() => {});
    }
    (useCachedFlow ? Promise.resolve(useCachedFlow) : mealApi('/flow')).then(flow => {
      mealFlow = flow;
      mealLoadedAt = Date.now();
      if (!mealDayState) mealApi(`/?date=${mealDateKey()}`).then(r => { mealDayState = r.mealDay; }).catch(() => {});
      const me = Number(flow.members.find(member => member.name === currentUser.name)?.id || 0);
      const assigned = flow.phase === 'bazaar' && Number(flow.ownerId) === me && Number(flow.handoverById) === me;
      const waiting = flow.phase === 'bazaar' && Number(flow.handoverToId) === me;
      const panel = $('contentPage').querySelector('.bs');
      if (!panel || $('contentPage').querySelector('h1')?.textContent !== (isDelegation ? 'My Delegation' : 'My Undertaking')) return;
      visibleMealHandoverSignature = JSON.stringify([flow.phase, flow.ownerId, flow.handoverById, flow.handoverToId]);
      panel.querySelector('[data-bazaar-handover-card]')?.remove();
      if (isDelegation ? !assigned : !waiting) return;
      panel.querySelector('.empty-note')?.closest('.bs-card')?.remove();
      if (isDelegation) {
        const ownerIndex = flow.sequence.findIndex(member => Number(member.id) === me);
        const nextMember = flow.sequence[(ownerIndex + 1) % Math.max(1, flow.sequence.length)];
        if (flow.handoverToId) {
          const handedTo = flow.members.find(member => Number(member.id) === Number(flow.handoverToId));
          panel.insertAdjacentHTML('beforeend', `<article class="bs-card" data-bazaar-handover-card><div class="bs-more"><b>Today's Bazaar</b><p>Delegated to ${escapeHtml(handedTo?.name || 'Member')}. Waiting for acceptance.</p></div></article>`);
          return;
        }
        const options = flow.members.filter(member => Number(member.id) !== me).map(member => `<option value="${member.id}" ${Number(member.id) === Number(nextMember?.id) ? 'selected' : ''}>${escapeHtml(member.name)}${Number(member.id) === Number(nextMember?.id) ? ' (Next turn)' : ''}</option>`).join('');
        panel.insertAdjacentHTML('beforeend', `<article class="bs-card" data-bazaar-handover-card><div class="bs-more"><b>Today's Bazaar</b><p>Choose who will take over your Bazaar.</p><label for="bazaarDelegateChoice">Delegate Member</label><select id="bazaarDelegateChoice" class="bs-select">${options}</select><button class="bs-done" id="sendBazaarDelegation">Delegate Done</button></div></article>`);
        $('sendBazaarDelegation').onclick = () => {
          const targetId = Number($('bazaarDelegateChoice').value);
          const target = flow.members.find(member => Number(member.id) === targetId);
          if (!target) return;
          const prevTo = flow.handoverToId;
          flow.handoverToId = target.id;
          if (mealFlow) mealFlow.handoverToId = target.id;
          mealLoadedAt = Date.now();
          mealFlowEpoch++;
          toast('Bazaar sent to My Undertaking.');
          renderHandoverTasks('delegation', flow);
          mealMutationInFlight++;
          mealApi('/flow/handover', { method: 'POST', body: JSON.stringify({ memberId: target.id, memberName: target.name }) })
            .catch(error => {
              flow.handoverToId = prevTo;
              if (mealFlow) mealFlow.handoverToId = prevTo;
              invalidateMealCache();
              toast(error.message);
              renderHandoverTasks('delegation');
            })
            .finally(() => { mealMutationInFlight = Math.max(0, mealMutationInFlight - 1); });
        };
      } else {
        const from = flow.members.find(member => Number(member.id) === Number(flow.handoverById));
        panel.insertAdjacentHTML('beforeend', `<article class="bs-card" data-bazaar-handover-card><div class="bs-more"><b>Today's Bazaar</b><p>Handed over by ${escapeHtml(from?.name || 'Member')}</p><button class="bs-done" id="acceptBazaarDelegation">Accept</button></div></article>`);
        $('acceptBazaarDelegation').onclick = () => {
          const prev = { ownerId: flow.ownerId, handoverById: flow.handoverById, handoverToId: flow.handoverToId };
          flow.ownerId = me;
          flow.handoverById = null;
          flow.handoverToId = null;
          if (mealFlow) Object.assign(mealFlow, { ownerId: me, handoverById: null, handoverToId: null });
          mealLoadedAt = Date.now();
          mealFlowEpoch++;
          toast('Bazaar accepted. It is now your turn.');
          renderMealPage('your-bazaar');
          mealMutationInFlight++;
          mealApi('/flow/accept', { method: 'POST' }).catch(error => {
            Object.assign(flow, prev);
            if (mealFlow) Object.assign(mealFlow, prev);
            invalidateMealCache();
            toast(error.message);
          }).finally(() => { mealMutationInFlight = Math.max(0, mealMutationInFlight - 1); });
        };
      }
    }).catch(error => console.warn('Could not load Bazaar handover:', error));
  }

  let forcingSessionLogout = false;
  function forceSessionLogout(reason = 'You have been removed from this PG / Mess by Admin.') {
    if (forcingSessionLogout || !apiToken()) return;
    forcingSessionLogout = true;
    localStorage.removeItem('upkeep_session_resume_v1');
    localStorage.removeItem('upkeep_api_session_v1');
    currentUser = null;
    currentCommunity = '';
    document.documentElement.classList.remove('chat-open');
    if ($('chatWindow')) $('chatWindow').style.display = 'none';
    if ($('appScreen')) $('appScreen').style.display = 'none';
    if ($('floatingChat')) $('floatingChat').style.display = 'none';
    document.querySelectorAll('.overlay.open').forEach(el => el.classList.remove('open'));
    $('upkeepConfirmOverlay')?.remove();
    closeDrawer();
    if (typeof showScreen === 'function') showScreen('startScreen');
    if ($('communityName')) $('communityName').value = '';
    toast(reason);
    setTimeout(() => { forcingSessionLogout = false; }, 1000);
  }

  let billMutationInFlight = 0;
  let taskMutationInFlight = 0;
  let billSyncEpoch = 0;
  let taskSyncEpoch = 0;
  let billMutationQueue = Promise.resolve();
  let taskMutationQueue = Promise.resolve();
  const resolvedBillIds = new Map();
  const resolvedTaskIds = new Map();

  async function syncSharedManagement() {
    if (!apiToken() || !currentUser || !currentCommunity) return;
    const startBillEpoch = billSyncEpoch;
    const startTaskEpoch = taskSyncEpoch;
    const headers = { Authorization: `Bearer ${apiToken()}` };
    const [billResponse, taskResponse, memberResponse] = await Promise.all([
      fetch(apiUrl('/api/bills'), { headers }),
      fetch(apiUrl('/api/chores'), { headers }),
      fetch(apiUrl('/api/members'), { headers }),
    ]);
    if (selectedType === 'MESS' && mealMutationInFlight === 0) {
      const startEpoch = mealFlowEpoch;
      mealApi('/flow').then(flow => {
        if (startEpoch !== mealFlowEpoch || mealMutationInFlight > 0) return;
        const prevSig = mealFlow ? JSON.stringify([mealFlow.phase, mealFlow.ownerId, mealFlow.handoverById, mealFlow.handoverToId]) : '';
        const nextSig = JSON.stringify([flow.phase, flow.ownerId, flow.handoverById, flow.handoverToId]);
        mealFlow = flow;
        mealLoadedAt = Date.now();
        if (!mealDayState) mealApi(`/?date=${mealDateKey()}`).then(r => { mealDayState = r.mealDay; }).catch(() => {});
        if (prevSig && prevSig !== nextSig) {
          const visible = $('contentPage')?.style.display !== 'none' && $('homePage')?.style.display === 'none';
          const h = visible ? $('contentPage')?.querySelector('h1')?.textContent : '';
          if (h === 'My Delegation') renderHandoverTasks('delegation', flow);
          else if (h === 'My Undertaking') renderHandoverTasks('undertaking', flow);
        }
      }).catch(() => {});
    }
    if (billResponse.status === 401 || taskResponse.status === 401 || memberResponse.status === 401) {
      forceSessionLogout();
      return;
    }
    if (!billResponse.ok || !taskResponse.ok) return;
    const [billState, taskState, memberList] = await Promise.all([
      billResponse.json(),
      taskResponse.json(),
      memberResponse.ok ? memberResponse.json() : Promise.resolve(null),
    ]);
    const billsChanged = (billMutationInFlight === 0 && startBillEpoch === billSyncEpoch) ? applyBillsState(billState) : false;
    const tasksChanged = (taskMutationInFlight === 0 && startTaskEpoch === taskSyncEpoch) ? applyTasksState(taskState) : false;
    let membersChanged = false;
    if (Array.isArray(memberList)) {
      const db = readDb();
      const community = db.communities.find(item => item.key === keyFor(selectedType, currentCommunity));
      if (community) {
        const nextMembers = memberList.map(member => ({
          id: member.id,
          name: member.name,
          phone: member.contact || '',
          role: typeof member.isAdmin === 'boolean' ? (member.isAdmin ? 'Admin' : 'Member') : (member.name === community.admin?.name ? 'Admin' : 'Member'),
          profile: { contact: member.contact || '', whatsapp: member.wa || '', email: member.email || '', address: member.address || '' },
        }));
        const stillMember = nextMembers.some(m =>
          (currentUser?.phone && m.phone === currentUser.phone) ||
          (currentUser?.name && m.name === currentUser.name)
        );
        if (currentUser && nextMembers.length > 0 && !stillMember) {
          forceSessionLogout();
          return;
        }
        const nextAdmin = nextMembers.find(m => m.role === 'Admin');
        const adminChanged = nextAdmin && (community.admin?.name !== nextAdmin.name || community.admin?.phone !== nextAdmin.phone);
        if (adminChanged) {
          community.admin = { name: nextAdmin.name, phone: nextAdmin.phone };
          if (currentUser && (currentUser.phone === nextAdmin.phone || currentUser.name === nextAdmin.name)) {
            currentUser.role = 'Admin';
            if ($('adminBadge')) $('adminBadge').style.display = 'inline-block';
          } else if (currentUser && currentUser.role === 'Admin') {
            currentUser.role = 'Member';
            if ($('adminBadge')) $('adminBadge').style.display = 'none';
          }
        }
        if (adminChanged || JSON.stringify(community.members.map(m => [m.id, m.name, m.phone, m.role])) !== JSON.stringify(nextMembers.map(m => [m.id, m.name, m.phone, m.role]))) {
          community.members = nextMembers;
          writeDb(db);
          membersChanged = true;
        }
      }
    }
    const workspace = $('contentPage');
    const isWorkspaceVisible = workspace?.style.display !== 'none' && $('homePage')?.style.display === 'none';
    const heading = isWorkspaceVisible ? workspace.querySelector('h1')?.textContent : '';
    if (membersChanged && !isWorkspaceVisible && $('homePage')?.style.display !== 'none') {
      renderHome();
    }
    if (billsChanged && heading === 'Your Bills') renderFeaturePage('bills');
    if (billsChanged && heading === 'Bills History') renderSharedList('bills', 'history');
    if (tasksChanged && heading === 'Your Task') renderFeaturePage('mytasks');
    if (tasksChanged && heading === 'Task Manage' && workspace?.querySelector('[data-upkeep-task-tab="all"].on')) {
      renderSharedList('mytasks', 'all');
    }
    if (tasksChanged && heading === 'Tasks History' && workspace?.querySelector('[data-upkeep-task-tab="history"].on')) {
      renderSharedList('mytasks', 'history');
    }
    if (tasksChanged && heading === 'My Delegation') renderHandoverTasks('delegation');
    if (tasksChanged && heading === 'My Undertaking') renderHandoverTasks('undertaking');
    if (billsChanged && heading === 'Bill Sharing' && workspace?.querySelector('[data-tab="all"].on')) {
      workspace.querySelector('[data-tab="all"]')?.click();
    }
    if (tasksChanged && heading === 'Task Manage' && workspace?.querySelector('[data-tab="all"].on')) {
      workspace.querySelector('[data-tab="all"]')?.click();
    }
  }

  async function syncVisibleTaskPage() {
    if (taskLifecycleSyncBusy || taskMutationInFlight > 0 || !apiToken() || !currentUser || $('homePage')?.style.display !== 'none') return;
    const workspace = $('contentPage');
    const heading = workspace?.querySelector('h1')?.textContent;
    const isTaskPage = ['Your Task', 'Task Manage', 'Tasks History', 'My Delegation', 'My Undertaking'].includes(heading);
    if (!isTaskPage) return;
    taskLifecycleSyncBusy = true;
    const startTaskEpoch = taskSyncEpoch;
    try {
      const response = await fetch(apiUrl('/api/chores'), { headers: { Authorization: `Bearer ${apiToken()}` } });
      const state = await response.json();
      if ($('homePage')?.style.display !== 'none' || $('contentPage')?.style.display === 'none') return;
      if (!response.ok || taskMutationInFlight > 0 || startTaskEpoch !== taskSyncEpoch || !applyTasksState(state)) return;
      if (heading === 'Your Task') renderSharedList('mytasks');
      else if (heading === 'My Delegation') renderHandoverTasks('delegation');
      else if (heading === 'My Undertaking') renderHandoverTasks('undertaking');
      else if (heading === 'Task Manage' && workspace.querySelector('[data-upkeep-task-tab="all"].on')) renderSharedList('mytasks', 'all');
      else if (heading === 'Tasks History' && workspace.querySelector('[data-upkeep-task-tab="history"].on')) renderSharedList('mytasks', 'history');
    } catch (error) {
      console.warn('Could not refresh the visible task page:', error);
    } finally {
      taskLifecycleSyncBusy = false;
    }
  }

  let reportRefreshBusy = false;
  async function refreshVisibleReportPage() {
    const isVisible = () => $('contentPage')?.style.display !== 'none' && $('homePage')?.style.display === 'none';
    if (reportRefreshBusy || reportTab !== 'mine' || !apiToken() || !isVisible() || $('contentPage')?.querySelector('h1')?.textContent !== 'Report') return;
    reportRefreshBusy = true;
    const previous = JSON.stringify(reportsOnMe);
    try {
      await loadReportsOnMe();
      if (isVisible() && previous !== JSON.stringify(reportsOnMe) && reportTab === 'mine') renderReportPage('mine');
    } catch (error) {
      console.warn('Could not refresh reports on this member:', error);
    } finally {
      reportRefreshBusy = false;
    }
  }
  let rulesRefreshBusy = false;
  async function refreshVisibleRulesPage() {
    if (rulesRefreshBusy || !apiToken() || rulesPageTab !== 'view' || $('contentPage')?.querySelector('h1')?.textContent !== 'Rule Inform') return;
    rulesRefreshBusy = true;
    try {
      await loadRulesPageItems();
      // Refresh the cached list without changing or re-rendering another
      // member's current screen. The page loads fresh rules when opened again.
    } catch (error) {
      console.warn('Could not refresh community rules:', error);
    } finally {
      rulesRefreshBusy = false;
    }
  }

  async function resolveRemoteBillId(localId) {
    const storageKey = `upkeep_bills_${communityKey()}`;
    let localBill = syncedBillData?.bills?.find(bill => String(bill.id) === String(localId)) || null;
    try {
      localBill ||= (JSON.parse(localStorage.getItem(storageKey) || '{}').bills || [])
        .find(bill => String(bill.id) === String(localId));
    } catch { /* browser storage may be full or contain older data */ }
    const response = await fetch(apiUrl('/api/bills'), { headers: { Authorization: `Bearer ${apiToken()}` } });
    const state = await response.json();
    if (!response.ok) throw new Error(state.error || 'Could not load bills from the server.');
    const remoteBills = state.bills || [];
    let remote = remoteBills.find(bill => String(bill.id) === String(localId));
    if (!remote && localBill) {
      const candidates = remoteBills.filter(bill =>
        String(bill.t).trim().toLowerCase() === String(localBill.name).trim().toLowerCase() &&
        Math.abs(Number(bill.a) - Number(localBill.total)) < 0.005 &&
        (bill.type === 'sh' ? 'shared' : 'individual') === localBill.type
      );
      if (candidates.length === 1) remote = candidates[0];
      else if (candidates.length > 1) {
        remote = candidates.slice().sort((a, b) =>
          Math.abs(Number(a.d) - Number(localBill.at)) - Math.abs(Number(b.d) - Number(localBill.at))
        )[0];
      }
    }
    applyBillsState(state);
    if (!remote) throw new Error('This bill is no longer on the server. The bill list has been refreshed.');
    return String(remote.id);
  }

  let billHistoryReturnView = 'mine';
  let billAddReturnView = null;
  function hiddenHistoryStorageKey() {
    return `upkeep_hidden_history_${communityKey()}_${currentUser?.phone || ''}`;
  }
  function getHiddenHistory() {
    try {
      const parsed = JSON.parse(localStorage.getItem(hiddenHistoryStorageKey()) || '{}');
      return {
        bill: Array.isArray(parsed.bill) ? parsed.bill : [],
        task: Array.isArray(parsed.task) ? parsed.task : [],
        meal: Array.isArray(parsed.meal) ? parsed.meal : [],
        bazaar: Array.isArray(parsed.bazaar) ? parsed.bazaar : [],
        report: Array.isArray(parsed.report) ? parsed.report : [],
      };
    } catch {
      return { bill: [], task: [], meal: [], bazaar: [], report: [] };
    }
  }
  function hideHistoryItems(type, keys) {
    const data = getHiddenHistory();
    const next = new Set(data[type] || []);
    (Array.isArray(keys) ? keys : [keys]).filter(Boolean).forEach(k => next.add(String(k)));
    data[type] = [...next];
    localStorage.setItem(hiddenHistoryStorageKey(), JSON.stringify(data));
  }
  function renderSharedList(page, view = 'mine') {
    const isBills = page === 'bills';
    const allBillsView = isBills && view === 'all';
    const historyView = isBills && view === 'history';
    const allTasksView = !isBills && view === 'all';
    const taskHistoryView = !isBills && view === 'history';
    const storageKey = isBills ? `upkeep_bills_${communityKey()}` : `upkeep_tasks_${communityKey()}`;
    let data = isBills ? syncedBillData : syncedTaskData;
    if (!data) {
      try { data = JSON.parse(localStorage.getItem(storageKey) || '{}'); } catch { data = {}; }
    }
    const hidden = getHiddenHistory();
    const billHistKey = item => item.historyKind === 'shared-bill' ? `shared:${item.id}` : `payment:${item.id}`;
    const taskHistKey = item => `task:${item.id || item.at}`;
    const entries = isBills
      ? historyView ? (() => {
          return (data.history || []).filter(item => !hidden.bill.includes(billHistKey(item))).slice().sort((a, b) => a.at - b.at);
        })()
        : allBillsView ? (data.bills || [])
          : (data.bills || []).filter(bill => (bill.members || []).includes(currentUser.phone) &&
            (bill.type === 'individual'
              ? bill.members[bill.turn] === currentUser.phone
              : !bill.paid?.[currentUser.phone]))
      : taskHistoryView ? (data.history || []).filter(item => !hidden.task.includes(taskHistKey(item)))
        : allTasksView ? data.tasks || []
          : (data.tasks || []).filter(task => !task.handoverStatus && task.seq?.length && task.seq[Number(task.turn) || 0] === currentUser.phone);
    const list = entries.slice().reverse().map(item => {
      if (isBills) {
        if (historyView) {
          if (item.historyKind === 'shared-bill') {
            const paidMembers = (item.members || []).filter(phone => item.paid?.[phone]);
            const historyKey = `shared:${item.id}`;
            const expanded = expandedHistoryBillId === historyKey;
            const details = (item.members || []).map(phone => {
              const paidAt = item.paid?.[phone];
              const time = paidAt ? new Date(Number(paidAt)).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
              return `<div class="bs-line"><span>${escapeHtml(item.names?.[phone] || 'Member')}</span><b class="${paidAt ? 'bill-paid-status' : 'bill-pending-status'}">${paidAt ? `${String.fromCharCode(9989)} ${time}` : 'Pending'}</b></div>`;
            }).join('');
            const dateAdded = new Date(item.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
            const fullDetails = `<div class="bs-line"><span>Bill type</span><b>Shared</b></div><div class="bs-line"><span>Total amount</span><b>\u20b9${Number(item.total).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</b></div><div class="bs-line"><span>Added by</span><b>${escapeHtml(item.by || 'Member')}</b></div><div class="bs-line"><span>Added on</span><b>${dateAdded}</b></div>${details}<div class="save-row"><button type="button" class="secondary" aria-label="Delete" style="color:red;border-color:#f1c8c5;background:#fff5f4;padding:0 12px;display:inline-grid;place-items:center" data-clear-history="bill" data-clear-key="${attr(billHistKey(item))}">${ICON_DELETE}</button></div>`;
            return `<div class="bs-card"><button class="bs-row" style="position:relative;padding-right:38px" data-upkeep-toggle-history-bill="${attr(String(item.id))}" aria-expanded="${expanded}" aria-controls="history-bill-detail-${attr(String(item.id))}"><span><b>${escapeHtml(item.name)}</b></span><span class="bs-amt">\u20b9${Number(item.total).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span><b class="meal-history-chevron" style="position:absolute;top:10px;right:14px">${expanded ? '-' : '+'}</b></button>${expanded ? `<div class="bs-more" id="history-bill-detail-${attr(String(item.id))}">${fullDetails}</div>` : ''}</div>`;
          }
          const time = new Date(item.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
          const historyKey = `payment:${item.id}`;
          const expanded = expandedHistoryBillId === historyKey;
          const typeName = item.type === 'ind' ? 'Individual' : 'Shared';
          const details = `<div class="bs-line"><span>Bill type</span><b>${typeName}</b></div><div class="bs-line"><span>Amount paid</span><b>\u20b9${Number(item.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b></div><div class="bs-line"><span>Paid by</span><b>${escapeHtml(item.who)}</b></div><div class="bs-line"><span>Paid on</span><b>${time}</b></div><div class="save-row"><button type="button" class="secondary" aria-label="Delete" style="color:red;border-color:#f1c8c5;background:#fff5f4;padding:0 12px;display:inline-grid;place-items:center" data-clear-history="bill" data-clear-key="${attr(billHistKey(item))}">${ICON_DELETE}</button></div>`;
          return `<div class="bs-card"><button class="bs-row" style="position:relative;padding-right:38px" data-upkeep-toggle-history-payment="${attr(String(item.id))}" aria-expanded="${expanded}" aria-controls="history-payment-detail-${attr(String(item.id))}"><span><b>${escapeHtml(item.name)}</b><small>${typeName} bill \u00b7 Paid by ${escapeHtml(item.who)}</small></span><span class="bs-amt">\u20b9${Number(item.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span><b class="meal-history-chevron" style="position:absolute;top:10px;right:14px">${expanded ? '-' : '+'}</b></button>${expanded ? `<div class="bs-more" id="history-payment-detail-${attr(String(item.id))}">${details}</div>` : ''}</div>`;
        }
        const billMembers = item.members || [];
        const paidMembers = billMembers.filter(phone => item.paid?.[phone]);
        const unpaidMembers = billMembers.filter(phone => !item.paid?.[phone]);
        const currentPhone = billMembers[item.turn] || billMembers[0];
        const nextPhone = billMembers.length ? billMembers[(item.turn + 1) % billMembers.length] : '';
        const due = item.type === 'individual' ? currentPhone === currentUser.phone
          : billMembers.includes(currentUser.phone) && !item.paid?.[currentUser.phone];
        const complete = unpaidMembers.length === 0;
        const amount = item.type === 'shared' && !allBillsView ? Number(item.total) / Math.max(1, billMembers.length) : Number(item.total);
        const names = phones => phones.filter(Boolean).map(phone => escapeHtml(item.names?.[phone] || 'Member')).join(', ') || 'None';
        const locked = paidMembers.length > 0 || Boolean(item.last?.t);
        const editing = String(editingBillId) === String(item.id);
        const dateAdded = new Date(item.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        const individualDetails = `<div class="bs-line"><span>Bill type</span><b>Individual</b></div><div class="bs-line"><span>Total amount</span><b>\u20b9${Number(item.total).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</b></div><div class="bs-line"><span>Added by</span><b>${escapeHtml(item.by || 'Community')}</b></div><div class="bs-line"><span>Added on</span><b>${dateAdded}</b></div>${billMembers.map((phone, index) => `<div class="bs-line"><span class="member-name-value">${index + 1}. ${escapeHtml(item.names?.[phone] || 'Member')}</span><b class="${phone === currentPhone ? 'current-turn' : ''}">${phone === currentPhone ? 'Current turn' : ''}</b></div>`).join('')}${item.last?.t ? `<div class="bs-line"><span>Last paid</span><b>${escapeHtml(item.last.by)} \u00b7 ${new Date(item.last.t).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</b></div>` : ''}`;
        const sharedDetails = `<div class="bs-line"><span>Bill type</span><b>Shared</b></div><div class="bs-line"><span>Total amount</span><b>\u20b9${Number(item.total).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</b></div><div class="bs-line"><span>Added by</span><b>${escapeHtml(item.by || 'Community')}</b></div><div class="bs-line"><span>Added on</span><b>${dateAdded}</b></div><div class="bs-line"><span>Paid by</span><b>${names(paidMembers)}</b></div><div class="bs-line"><span>Not paid</span><b>${names(unpaidMembers)}</b></div>`;
        const status = allBillsView
          ? item.type === 'individual' ? `Current turn: ${escapeHtml(item.names?.[currentPhone] || 'Member')}` : `Shared, ${paidMembers.length} of ${billMembers.length} paid`
          : item.type === 'individual'
            ? due ? 'Individual \u00b7 your turn to pay' : `Individual \u00b7 current turn: ${item.names?.[currentPhone] || 'Member'}`
            : `Shared \u00b7 ${complete ? 'Completed' : item.paid?.[currentUser.phone] ? 'You paid' : due ? 'Payment due' : 'Waiting for your payment'}`;
        const canRebill = currentUser.role === 'Admin' && allBillsView && item.type === 'shared' && complete;
        const expanded = allBillsView && String(expandedBillId) === String(item.id);
        const summary = allBillsView
          ? `<button class="bs-row" style="position:relative;padding-right:38px" data-upkeep-toggle-bill="${attr(String(item.id))}" aria-expanded="${expanded}" aria-controls="bill-detail-${attr(String(item.id))}"><span><b>${escapeHtml(item.name)}</b><small>${status}</small></span><span class="bs-amt">\u20b9${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span><b class="meal-history-chevron" style="position:absolute;top:10px;right:14px">${expanded ? '-' : '+'}</b></button>`
          : `<div class="bs-row"><span><b>${escapeHtml(item.name)}</b><small>${status}</small></span><span class="bs-amt">\u20b9${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>`;
        const details = item.type === 'individual' ? individualDetails : sharedDetails;
        const billEditorMembers = communityMembers().map(member => {
          const order = editingBillMembers.indexOf(member.phone);
          return `<button type="button" class="${order >= 0 ? 'on' : ''}" data-upkeep-edit-bill-member="${attr(member.phone)}">${order >= 0 ? (editingBillType === 'sh' ? '✓ ' : `${order + 1}. `) : ''}${escapeHtml(member.name)}</button>`;
        }).join('');
        const billCreatorActions = String(item.by || '').toLowerCase() === String(currentUser.name || '').toLowerCase() && allBillsView
          ? `<div class="save-row"><button class="secondary" aria-label="Edit" style="padding:0 12px;display:inline-grid;place-items:center" data-upkeep-edit-bill="${attr(String(item.id))}" ${locked ? 'disabled title="Locked after first payment"' : ''}>${ICON_EDIT}</button><button class="secondary" aria-label="Delete" style="padding:0 12px;display:inline-grid;place-items:center" data-upkeep-delete-bill="${attr(String(item.id))}" ${locked ? 'disabled title="Locked after first payment"' : ''}>${ICON_DELETE}</button></div>`
          : '';
        return `<div class="bs-card">${summary}${allBillsView && expanded ? `<div class="bs-more" id="bill-detail-${attr(String(item.id))}">${details}${billCreatorActions}${editing ? `<div class="card"><div class="field"><label>Bill name</label><input id="editBillName" maxlength="160" value="${attr(editingBillName)}"></div><div class="field"><label>Total amount</label><input id="editBillAmount" type="number" min="0.01" step="0.01" value="${attr(editingBillAmount)}"></div><div class="field"><label>Bill type</label><select id="editBillType"><option value="sh" ${editingBillType === 'sh' ? 'selected' : ''}>Shared</option><option value="ind" ${editingBillType === 'ind' ? 'selected' : ''}>Individual</option></select></div><label>${editingBillType === 'sh' ? 'Who shares this bill?' : 'Payment sequence: tap members in order'}</label><div class="bs-chips">${billEditorMembers}</div><div class="save-row"><button class="secondary" data-upkeep-cancel-edit>Cancel</button><button class="save-btn" data-upkeep-save-edit="${attr(String(item.id))}">Save</button></div></div>` : ''}</div>` : ''}${due && !allBillsView ? `<button class="bs-done" data-upkeep-pay-bill="${attr(String(item.id))}">Payment Done</button>` : ''}${canRebill ? `<button class="bs-done bs-alt" data-upkeep-rebill-bill="${attr(String(item.id))}">Rebill</button>` : ''}</div>`;
      }
      if (taskHistoryView) {
        const time = new Date(item.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        const expanded = String(expandedTaskHistoryId) === String(item.id || item.at);
        const taskId = attr(String(item.id || item.at));
        return `<div class="bs-card"><button class="bs-row" style="position:relative;padding-right:38px" data-upkeep-toggle-task-history="${taskId}" aria-expanded="${expanded}" aria-controls="task-history-detail-${taskId}"><span><b>${escapeHtml(item.name)}</b><small>Work completed by ${escapeHtml(item.who || 'Member')}</small></span><b class="meal-history-chevron" style="position:absolute;top:10px;right:14px">${expanded ? '-' : '+'}</b></button>${expanded ? `<div class="bs-more" id="task-history-detail-${taskId}"><div class="bs-line"><span>Completed by</span><b>${escapeHtml(item.who || 'Member')}</b></div><div class="bs-line"><span>Completed on</span><b>${time}</b></div>${item.for ? `<div class="bs-line"><span>For</span><b>${escapeHtml(item.for)}</b></div>` : ''}<div class="save-row"><button type="button" class="secondary" aria-label="Delete" style="color:red;border-color:#f1c8c5;background:#fff5f4;padding:0 12px;display:inline-grid;place-items:center" data-clear-history="task" data-clear-key="${attr(taskHistKey(item))}">${ICON_DELETE}</button></div></div>` : ''}</div>`;
      }
      const currentPhone = item.seq[item.turn] || item.seq[0];
      const nextPhone = item.seq.length ? item.seq[(item.turn + 1) % item.seq.length] : '';
      const currentName = item.names?.[currentPhone] || '\u2014';
      const nextName = item.names?.[nextPhone] || currentName;
      const due = currentPhone === currentUser.phone;
      const status = item.handoverStatus === 'pending'
        ? `Current turn: ${escapeHtml(currentName)} \u00b7 Next turn: ${escapeHtml(nextName)} \u00b7 handed over to ${escapeHtml(item.handoverToName || 'member')}`
        : item.handoverStatus === 'draft'
          ? `Current turn: ${escapeHtml(currentName)} \u00b7 Next turn: ${escapeHtml(nextName)} \u00b7 handover in progress`
          : allTasksView
            ? `Current turn: ${escapeHtml(currentName)}`
            : due
              ? `Current turn: You \u00b7 Next turn: ${escapeHtml(nextName)}`
              : `Current turn: ${escapeHtml(currentName)} \u00b7 Next turn: ${escapeHtml(nextName)}`;
      if (allTasksView) {
        const started = Boolean(item.last?.t || item.handoverStatus || Object.values(item.done || {}).some(Boolean));
        const editing = String(editingTaskId) === String(item.id);
        const taskDetails = `<div class="bs-more"><div class="bs-line"><span>Added by</span><b>${escapeHtml(item.createdByName || 'Member')}</b></div><div class="bs-line"><span>Status</span><b>${started ? 'Started' : 'Not started'}</b></div>${item.seq.map((phone, index) => `<div class="bs-line"><span class="member-name-value">${index + 1}. ${escapeHtml(item.names?.[phone] || 'Member')}</span><b class="${phone === currentPhone ? 'current-turn' : ''}">${phone === currentPhone ? 'Current turn' : ''}</b></div>`).join('')}${item.last?.t ? `<div class="bs-line"><span>Last completed</span><b>${escapeHtml(item.last.by || 'Member')} \u00b7 ${new Date(item.last.t).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</b></div>` : ''}</div>`;
        const expanded = String(expandedTaskId) === String(item.id);
        const editorMembers = communityMembers().map(member => {
          const order = editingTaskMembers.indexOf(member.phone);
          return `<button type="button" class="${order >= 0 ? 'on' : ''}" data-upkeep-edit-task-member="${attr(member.phone)}">${order >= 0 ? `${order + 1}. ` : ''}${escapeHtml(member.name)}</button>`;
        }).join('');
        const editor = editing ? `<div class="card"><div class="field"><label for="editTaskName">Task name</label><input id="editTaskName" maxlength="160" value="${attr(editingTaskName)}"></div><label>Who will do it? Tap members in turn order</label><div class="bs-chips">${editorMembers}</div><div class="save-row"><button class="secondary" data-upkeep-cancel-task-edit>Cancel</button><button class="save-btn" data-upkeep-save-task="${attr(String(item.id))}">Save</button></div></div>` : '';
        const isTaskCreator = item.createdByName === currentUser.name;
        return `<div class="bs-card"><button class="bs-row" style="position:relative;padding-right:38px" data-upkeep-toggle-task="${attr(String(item.id))}" aria-expanded="${expanded}" aria-controls="task-detail-${attr(String(item.id))}"><span><b>${escapeHtml(item.name)}</b><small>${status}</small></span><b class="meal-history-chevron" style="position:absolute;top:10px;right:14px">${expanded ? '-' : '+'}</b></button>${expanded ? `<div id="task-detail-${attr(String(item.id))}">${taskDetails}${isTaskCreator ? `<div class="save-row" style="padding:0 16px 12px"><button class="secondary" aria-label="Edit" style="padding:0 12px;display:inline-grid;place-items:center" data-upkeep-edit-task="${attr(String(item.id))}" ${started ? 'disabled title="Locked after work starts"' : ''}>${ICON_EDIT}</button><button class="secondary" aria-label="Delete" style="padding:0 12px;display:inline-grid;place-items:center" data-upkeep-delete-task="${attr(String(item.id))}">${ICON_DELETE}</button></div>` : ''}${editor}</div>` : ''}</div>`;
      }
      return `<div class="bs-card"><div class="bs-row"><span><b>${escapeHtml(item.name)}</b><small>${status}</small></span></div><button class="bs-done" data-upkeep-complete-task="${attr(String(item.id))}" ${due && !item.handoverStatus ? '' : 'disabled'}>Work Complete</button>${due && !item.handoverStatus && item.seq.length > 1 ? `<button class="bs-done bs-alt" data-upkeep-task-handover="${attr(String(item.id))}">Work Handover</button>` : ''}</div>`;
    }).join('');
    const workspace = $('contentPage');
    $('homePage').style.display = 'none';
    workspace.style.display = 'block';
    workspace.classList.add('bsw');
    $('bottomBar').classList.add('visible');
    const title = historyView ? 'Bills History' : allBillsView ? 'Bill Sharing' : taskHistoryView ? 'Tasks History' : allTasksView ? 'Task Manage' : isBills ? 'Your Bills' : 'Your Task';
    const tabs = isBills && (allBillsView || historyView)
      ? `<div class="bs-tabs"><button data-upkeep-add-bill>Add Bill</button><button data-tab="all" class="${allBillsView ? 'on' : ''}">All Bills</button><button data-tab="history" class="${historyView ? 'on' : ''}">Bills History</button></div>`
      : !isBills && (allTasksView || taskHistoryView)
        ? `<div class="bs-tabs"><button data-upkeep-add-task>Add Task</button><button data-upkeep-task-tab="all" class="${allTasksView ? 'on' : ''}">All Tasks</button><button data-upkeep-task-tab="history" class="${taskHistoryView ? 'on' : ''}">Tasks History</button></div>` : '';
    const empty = historyView ? 'Paid bill history will appear here with dates.'
      : taskHistoryView ? 'Completed tasks will appear here.'
      : isBills ? allBillsView ? 'No bills have been added yet.' : 'No bills in this PG / Mess yet.'
        : 'No tasks have been added yet.';
    const clearAllBtn = (historyView || taskHistoryView) && entries.length
      ? `<div class="save-row" style="margin:0 0 10px"><button type="button" style="border:0;background:transparent;color:#0787a9;font-weight:750;font-size:13px;padding:4px 2px;height:auto" data-clear-all-history="${historyView ? 'bill' : 'task'}">Clear History</button></div>`
      : '';
    workspace.innerHTML = `<div class="bs"><div class="bs-bar"><button class="bs-back" id="sharedListBack">\u2190</button><h1>${title}</h1></div>${tabs}${clearAllBtn}${list || `<div class="empty-note">${empty}</div>`}</div>`;
    $('sharedListBack').onclick = () => historyView ? renderSharedList('bills', billHistoryReturnView) : goHome();
    workspace.querySelector('[data-clear-all-history]')?.addEventListener('click', async buttonEvent => {
      const button = buttonEvent.currentTarget;
      const type = button.dataset.clearAllHistory;
      if (!(await confirmPopup('Are you sure?'))) return;
      const keys = entries.map(item => type === 'bill' ? billHistKey(item) : taskHistKey(item));
      hideHistoryItems(type, keys);
      renderSharedList(page, view);
      toast('History cleared.');
    });
    workspace.querySelectorAll('[data-clear-history]').forEach(btn => btn.addEventListener('click', async event => {
      event.stopPropagation();
      const targetBtn = event.currentTarget;
      if (!(await confirmPopup('Are you sure?'))) return;
      hideHistoryItems(targetBtn.dataset.clearHistory, targetBtn.dataset.clearKey);
      renderSharedList(page, view);
      toast('Removed from your history.');
    }));
    workspace.querySelectorAll('[data-upkeep-toggle-history-bill], [data-upkeep-toggle-history-payment]').forEach(button => button.addEventListener('click', () => {
      const billId = button.dataset.upkeepToggleHistoryBill;
      const paymentId = button.dataset.upkeepToggleHistoryPayment;
      const historyKey = billId ? `shared:${billId}` : `payment:${paymentId}`;
      expandedHistoryBillId = expandedHistoryBillId === historyKey ? null : historyKey;
      renderSharedList('bills', 'history');
    }));
    workspace.querySelectorAll('[data-upkeep-toggle-task]').forEach(button => button.addEventListener('click', () => {
      const taskId = button.dataset.upkeepToggleTask;
      expandedTaskId = String(expandedTaskId) === String(taskId) ? null : taskId;
      renderSharedList('mytasks', 'all');
    }));
    workspace.querySelectorAll('[data-upkeep-toggle-task-history]').forEach(button => button.addEventListener('click', () => {
      const taskId = button.dataset.upkeepToggleTaskHistory;
      expandedTaskHistoryId = String(expandedTaskHistoryId) === String(taskId) ? null : taskId;
      renderSharedList('mytasks', 'history');
    }));
    workspace.querySelector('[data-upkeep-add-task]')?.addEventListener('click', () => {
      activePageRoute = 'tasks';
      openTaskAddForm();
    });
    workspace.querySelectorAll('[data-upkeep-task-tab]').forEach(button => button.addEventListener('click', () => {
      renderSharedList('mytasks', button.dataset.upkeepTaskTab);
    }));
  }

  const previousFeatureRenderer = renderFeaturePage;
  const originalOpenPage = openPage;
  const originalGoHome = goHome;
  const previousHomeRenderer = renderHome;
  renderHome = function (...args) {
    const result = previousHomeRenderer.apply(this, args);
    const home = $('homePage');
    const headings = home.querySelectorAll('.home-section-title');
    if (headings[0]) headings[0].textContent = 'Your Responsibilities';
    if (headings[1]) headings[1].textContent = 'Work Handover';
    const handoverGrid = home.querySelector('.home-secondary-grid');
    const reportCard = handoverGrid?.querySelector('[data-home-page="report"]');
    reportCard?.remove();
    const delegation = handoverGrid?.querySelector('[data-home-page="delegation"] span:last-child');
    const undertaking = handoverGrid?.querySelector('[data-home-page="undertaking"] span:last-child');
    if (delegation) delegation.textContent = 'My Delegation';
    if (undertaking) undertaking.textContent = 'My Undertaking';
    if (handoverGrid && !home.querySelector('.home-enquiry-grid')) {
      handoverGrid.insertAdjacentHTML('afterend', `<h2 class="home-section-title home-enquiry-title">Enquiry</h2><div class="home-secondary-grid home-enquiry-grid"><button class="secondary-action home-responsibility-card" data-home-page="note"><span class="quick-icon">&#128221;</span><span>Note</span></button><button class="secondary-action home-responsibility-card" data-home-page="report"><span class="quick-icon">&#128202;</span><span>Report</span></button></div>`);
      home.querySelectorAll('[data-home-page="note"], [data-home-page="report"]').forEach(button => {
        button.addEventListener('click', () => openPage(button.dataset.homePage));
      });
    }
    home.querySelectorAll('.quick-action, .secondary-action').forEach(card => card.classList.add('home-responsibility-card'));
    home.querySelector('.app-home-footer')?.remove();
    home.querySelector('.hero-location')?.remove();
    $('locationButton')?.remove();
    $('bottomBar')?.querySelectorAll('.bottom-item').forEach(x => x.classList.toggle('active', x.dataset.bottomPage === 'home'));
    syncDrawerRoomToken();
    return result;
  };
  if (!$('upkeepBottomHomeStyle')) {
    const style = document.createElement('style');
    style.id = 'upkeepBottomHomeStyle';
    style.textContent = `.bottom-item[data-bottom-page="home"] .bottom-icon{background:#fff0dc;color:#bd5f08}@media(max-width:600px){.bottom-bar{padding:7px 4px calc(7px + env(safe-area-inset-bottom))}.bottom-item{font-size:9.5px;padding:4px 2px}}`;
    document.head.appendChild(style);
  }
  renderBottomBar = function () {
    const items = [['home', 'Home', '🏠'], ['bill', 'Bill Sharing', '💸'], ['tasks', 'Task Manage', '🧹'], ['rules', 'Rule Inform', '⚖️']];
    if (selectedType === 'MESS') items.splice(3, 0, ['meal', 'Meal System', '🍽️']);
    $('bottomBar').innerHTML = items.map(([id, label, ico]) => `<button class="bottom-item" data-bottom-page="${id}"><span class="bottom-icon">${ico}</span><span>${label}</span></button>`).join('');
    $('bottomBar').classList.add('visible');
    $('bottomBar').querySelectorAll('[data-bottom-page]').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.bottomPage === 'home') {
        activePageRoute = null;
        pageBackStack.length = 0;
        breadcrumbs = [{ label: 'Home', route: 'home' }];
        originalGoHome();
      } else {
        openPage(b.dataset.bottomPage);
      }
    }));
  };
  const pageBackStack = [];
  let activePageRoute = null;

  function openTaskAddForm() {
    previousFeatureRenderer('tasks');
    const workspace = $('contentPage');
    workspace.querySelector('[data-tab="all"]')?.addEventListener('click', event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      renderSharedList('mytasks', 'all');
    }, { capture: true });
    workspace.querySelector('[data-tab="history"]')?.addEventListener('click', event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      renderSharedList('mytasks', 'history');
    }, { capture: true });
  }

  function goToPreviousPage() {
    const previous = pageBackStack.pop();
    activePageRoute = previous?.page || null;
    if (activePageRoute) renderFeaturePage(activePageRoute);
    else originalGoHome();
  }

  let reportTab = 'add';
  let reportDraft = { targetPhones: [], subject: '', reason: '' };
  let reportsOnMe = [];
  let reportsLoaded = false;
  let reportsRequest = null;
  let roomNotes = [];
  let roomNoteLoaded = false;
  let roomNoteRequest = null;
  let editingRoomNoteId = null;
  let expandedRoomNoteId = null;
  let showAddNoteForm = false;
  let noteDraft = { title: '', content: '' };
  let rulesPageTab = 'add';
  let rulesPageItems = [];
  let editingRuleId = null;
  let expandedRuleId = null;
  let rulesPageLoaded = false;
  let rulesPageRequest = null;
  async function loadRulesPageItems() {
    if (rulesPageRequest) return rulesPageRequest;
    rulesPageRequest = (async () => {
      const response = await fetch(apiUrl('/api/rules'), { headers: { Authorization: `Bearer ${apiToken()}` } });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load rules.');
      rulesPageItems = result.rules || [];
      rulesPageLoaded = true;
    })().finally(() => { rulesPageRequest = null; });
    return rulesPageRequest;
  }
  function renderRulesPage(tab = (currentUser.role === 'Admin' ? 'add' : 'view')) {
    const isAdmin = currentUser.role === 'Admin';
    rulesPageTab = isAdmin ? tab : 'view';
    const list = rulesPageItems.map((rule, index) => {
      const editing = String(editingRuleId) === String(rule.id);
      const expanded = editing || String(expandedRuleId) === String(rule.id);
      if (editing) {
        return `<article class="bs-card"><div class="bs-more" style="border:0;padding:14px 16px;overflow-wrap:anywhere"><div class="field"><label for="editRuleTitle">Rule title</label><input id="editRuleTitle" maxlength="160" value="${attr(rule.title || '')}"></div><div class="field"><label for="editRuleDetails">Rule details</label><textarea id="editRuleDetails" maxlength="5000">${escapeHtml(rule.details || '')}</textarea></div><div class="save-row"><button type="button" class="secondary" data-rule-cancel>Cancel</button><button type="button" class="save-btn" data-rule-save="${attr(String(rule.id))}">Save</button></div></div></article>`;
      }
      return `<article class="bs-card"><button type="button" class="bs-row" data-rule-toggle="${attr(String(rule.id))}" aria-expanded="${expanded}"><span><b><span class="rule-number">${index + 1}.</span> ${escapeHtml(rule.title || 'Rule')}</b></span><b class="meal-history-chevron">${expanded ? '-' : '+'}</b></button>${expanded ? `<div class="bs-more" style="overflow-wrap:anywhere"><p style="white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0">${escapeHtml(rule.details || '')}</p>${isAdmin ? `<div class="save-row"><button type="button" class="secondary" aria-label="Edit" style="padding:0 12px;display:inline-grid;place-items:center" data-rule-edit="${attr(String(rule.id))}">${ICON_EDIT}</button><button type="button" class="secondary" aria-label="Delete" style="padding:0 12px;display:inline-grid;place-items:center" data-rule-delete="${attr(String(rule.id))}">${ICON_DELETE}</button></div>` : ''}</div>` : ''}</article>`;
    }).join('');
    const body = rulesPageTab === 'add' && isAdmin
      ? `<div class="field"><label for="ruleTitle">Rule title</label><input id="ruleTitle" maxlength="160"></div><div class="field"><label for="ruleDetails">Rule details</label><textarea id="ruleDetails" maxlength="5000"></textarea></div><button class="primary" id="submitRule">Add rule</button>`
      : rulesPageLoaded ? list || '<div class="empty-note">No rules added yet.</div>' : '<div class="empty-note">Loading rules...</div>';
    const tabs = isAdmin
      ? `<div class="bs-tabs" style="grid-template-columns:1fr 1fr"><button type="button" data-rule-tab="add" class="${rulesPageTab === 'add' ? 'on' : ''}">Add Rule</button><button type="button" data-rule-tab="view" class="${rulesPageTab === 'view' ? 'on' : ''}">View Rules</button></div>`
      : '<div class="bs-tabs" style="grid-template-columns:1fr"><button type="button" class="on">View Rules</button></div>';
    pageShell('Rule Inform', '', `<div class="bs">${tabs}${body}</div>`);
    $('contentPage').classList.add('bsw');
    $('contentPage').querySelectorAll('[data-rule-tab]').forEach(button => button.addEventListener('click', () => renderRulesPage(button.dataset.ruleTab)));
    $('contentPage').querySelectorAll('[data-rule-toggle]').forEach(button => button.addEventListener('click', () => {
      const id = button.dataset.ruleToggle;
      expandedRuleId = String(expandedRuleId) === String(id) ? null : id;
      renderRulesPage('view');
    }));
    $('contentPage').querySelectorAll('[data-rule-edit]').forEach(button => button.addEventListener('click', () => {
      editingRuleId = button.dataset.ruleEdit;
      renderRulesPage('view');
    }));
    $('contentPage').querySelector('[data-rule-cancel]')?.addEventListener('click', () => {
      editingRuleId = null;
      renderRulesPage('view');
    });
    $('contentPage').querySelectorAll('[data-rule-save]').forEach(button => button.addEventListener('click', async () => {
      const title = $('editRuleTitle')?.value.trim() || '';
      const details = $('editRuleDetails')?.value.trim() || '';
      if (!title) return toast('Enter the rule title.');
      if (!details) return toast('Enter the rule details.');
      button.disabled = true;
      try {
        const response = await fetch(apiUrl(`/api/rules/${encodeURIComponent(button.dataset.ruleSave)}`), {
          method: 'PATCH', headers: apiHeaders(), body: JSON.stringify({ title, details }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not update this rule.');
        editingRuleId = null;
        rulesPageLoaded = false;
        await loadRulesPageItems();
        renderRulesPage('view');
        toast('Rule updated.');
      } catch (error) {
        toast(error.message);
        button.disabled = false;
      }
    }));
    $('contentPage').querySelectorAll('[data-rule-delete]').forEach(button => button.addEventListener('click', async () => {
      if (!(await confirmPopup('Are you sure?'))) return;
      button.disabled = true;
      try {
        const response = await fetch(apiUrl(`/api/rules/${encodeURIComponent(button.dataset.ruleDelete)}`), {
          method: 'DELETE', headers: apiHeaders(),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not delete this rule.');
        rulesPageLoaded = false;
        await loadRulesPageItems();
        renderRulesPage('view');
        toast('Rule deleted.');
      } catch (error) {
        toast(error.message);
        button.disabled = false;
      }
    }));
    $('submitRule')?.addEventListener('click', async buttonEvent => {
      const button = buttonEvent.currentTarget;
      const title = $('ruleTitle')?.value.trim() || '';
      const details = $('ruleDetails')?.value.trim() || '';
      if (!title) return toast('Enter the rule title.');
      if (!details) return toast('Enter the rule details.');
      button.disabled = true;
      button.textContent = 'Adding...';
      try {
        const response = await fetch(apiUrl('/api/rules'), {
          method: 'POST', headers: apiHeaders(), body: JSON.stringify({ title, details }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not add this rule.');
        editingRuleId = null;
        rulesPageLoaded = false;
        await loadRulesPageItems();
        renderRulesPage('view');
        toast('Rule added.');
      } catch (error) {
        toast(error.message);
        button.disabled = false;
        button.textContent = 'Add rule';
      }
    });
    if (rulesPageTab === 'view' && !rulesPageLoaded) {
      loadRulesPageItems().then(() => {
        const visible = $('contentPage')?.style.display !== 'none' && $('homePage')?.style.display === 'none';
        if (visible && rulesPageTab === 'view' && $('contentPage')?.querySelector('h1')?.textContent === 'Rule Inform') renderRulesPage('view');
      }).catch(error => toast(error.message));
    }
  }
  async function loadReportsOnMe() {
    if (reportsRequest) return reportsRequest;
    reportsRequest = (async () => {
      const response = await fetch(apiUrl('/api/reports'), { headers: { Authorization: `Bearer ${apiToken()}` } });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load reports.');
      reportsOnMe = result.reportsOnMe || [];
      reportsLoaded = true;
    })().finally(() => { reportsRequest = null; });
    return reportsRequest;
  }
  let expandedReportId = null;
  function renderReportPage(tab = 'add') {
    reportTab = tab;
    const members = communityMembers().filter(member => member.phone !== currentUser.phone);
    const hiddenReports = new Set(getHiddenHistory().report || []);
    const visibleReports = reportsOnMe.filter(report => !hiddenReports.has(String(report.id)));
    const reportCards = visibleReports.map(report => {
      const expanded = String(expandedReportId) === String(report.id);
      const isOutgoing = report.direction === 'outgoing';
      const arrow = isOutgoing
        ? '<span style="display:inline-block;transform:rotate(-25deg);color:#087fa5;font-weight:900;font-size:15px;line-height:1;flex:0 0 auto" title="Sent by you">&#8593;</span>'
        : '<span style="display:inline-block;transform:rotate(-25deg);color:#c43c35;font-weight:900;font-size:15px;line-height:1;flex:0 0 auto" title="Reported to you">&#8595;</span>';
      const metaText = isOutgoing
        ? `Reported to ${escapeHtml(report.reportedName || '')}`
        : `Reported by ${escapeHtml(report.reporterName || '')}`;
      const date = new Date(Number(report.createdAt)).toLocaleString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      });
      return `<article class="bs-card"><button type="button" class="bs-row" data-report-toggle="${attr(String(report.id))}" aria-expanded="${expanded}"><span style="display:inline-flex;align-items:center;gap:8px;min-width:0">${arrow}<b style="min-width:0">${escapeHtml(report.subject)}</b></span><b class="meal-history-chevron">${expanded ? '-' : '+'}</b></button>${expanded ? `<div class="bs-more" style="overflow-wrap:anywhere"><p style="white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0">${escapeHtml(report.reason)}</p><small>${metaText}<br>${date}</small><div class="save-row" style="margin-top:8px"><button type="button" class="secondary" data-clear-report="${attr(String(report.id))}" aria-label="Delete" style="padding:0 12px;display:inline-grid;place-items:center">${ICON_DELETE}</button></div></div>` : ''}</article>`;
    }).join('');
    const clearReportsBtn = (reportTab === 'mine' && reportsLoaded && visibleReports.length)
      ? '<div class="save-row" style="margin:0 0 10px"><button type="button" style="border:0;background:transparent;color:#0787a9;font-weight:750;font-size:13px;padding:4px 2px;height:auto" data-clear-all-reports>Clear All</button></div>'
      : '';
    const memberChips = members.map(member => `<button type="button" data-report-member="${attr(member.phone)}" class="${reportDraft.targetPhones.includes(member.phone) ? 'on' : ''}">${escapeHtml(member.name)}</button>`).join('');
    const body = reportTab === 'mine'
      ? reportsLoaded ? `${clearReportsBtn}${reportCards || '<div class="empty-note">No reports yet.</div>'}` : '<div class="empty-note">Loading reports...</div>'
      : `<label>Who do you want to report?</label><div class="bs-chips">${memberChips || '<small>No other members have joined yet.</small>'}</div><div class="field"><label for="reportSubject">Subject</label><input id="reportSubject" maxlength="160" value="${attr(reportDraft.subject)}"></div><div class="field"><label for="reportReason">Reason</label><textarea id="reportReason" maxlength="2000">${escapeHtml(reportDraft.reason)}</textarea></div><button class="primary" id="submitMemberReport" ${members.length ? '' : 'disabled'}>Submit report</button>`;
    pageShell('Report', '', `<div class="bs"><div class="bs-tabs" style="grid-template-columns:1fr 1fr"><button type="button" data-report-tab="mine" class="${reportTab === 'mine' ? 'on' : ''}">Reports on me</button><button type="button" data-report-tab="add" class="${reportTab === 'add' ? 'on' : ''}">Report a member</button></div>${body}</div>`);
    $('contentPage').classList.add('bsw');
    $('contentPage').querySelector('[data-clear-all-reports]')?.addEventListener('click', async () => {
      if (!(await confirmPopup('Are you sure?'))) return;
      hideHistoryItems('report', visibleReports.map(item => String(item.id)));
      expandedReportId = null;
      renderReportPage('mine');
      toast('All reports cleared.');
    });
    $('contentPage').querySelectorAll('[data-clear-report]').forEach(btn => btn.addEventListener('click', async event => {
      event.stopPropagation();
      const reportId = btn.dataset.clearReport;
      if (!reportId || !(await confirmPopup('Are you sure?'))) return;
      hideHistoryItems('report', reportId);
      if (String(expandedReportId) === String(reportId)) expandedReportId = null;
      renderReportPage('mine');
      toast('Report removed.');
    }));
    $('contentPage').querySelectorAll('[data-report-tab]').forEach(button => button.addEventListener('click', () => {
      renderReportPage(button.dataset.reportTab);
    }));
    $('contentPage').querySelectorAll('[data-report-toggle]').forEach(button => button.addEventListener('click', () => {
      const id = button.dataset.reportToggle;
      expandedReportId = String(expandedReportId) === String(id) ? null : id;
      renderReportPage('mine');
    }));
    $('contentPage').querySelectorAll('[data-report-member]').forEach(button => button.addEventListener('click', () => {
      const phone = button.dataset.reportMember;
      if (reportDraft.targetPhones.includes(phone)) {
        reportDraft.targetPhones = reportDraft.targetPhones.filter(item => item !== phone);
      } else {
        reportDraft.targetPhones = [...reportDraft.targetPhones, phone];
      }
      renderReportPage('add');
    }));
    const subjectInput = $('reportSubject');
    const reasonInput = $('reportReason');
    if (subjectInput) subjectInput.oninput = () => { reportDraft.subject = subjectInput.value; };
    if (reasonInput) reasonInput.oninput = () => { reportDraft.reason = reasonInput.value; };
    $('submitMemberReport')?.addEventListener('click', async buttonEvent => {
      const button = buttonEvent.currentTarget;
      const targets = communityMembers().filter(member => reportDraft.targetPhones.includes(member.phone));
      reportDraft.subject = subjectInput?.value.trim() || '';
      reportDraft.reason = reasonInput?.value.trim() || '';
      if (!targets.length) return toast('Select at least one member.');
      if (!reportDraft.subject) return toast('Enter the subject.');
      if (!reportDraft.reason) return toast('Enter the reason.');
      button.disabled = true;
      button.textContent = 'Submitting...';
      try {
        const response = await fetch(apiUrl('/api/reports'), {
          method: 'POST', headers: apiHeaders(),
          body: JSON.stringify({ reportedMemberNames: targets.map(t => t.name), subject: reportDraft.subject, reason: reportDraft.reason }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not submit this report.');
        reportDraft = { targetPhones: [], subject: '', reason: '' };
        reportsLoaded = false;
        renderReportPage('add');
        toast('Report submitted.');
      } catch (error) {
        toast(error.message);
        button.disabled = false;
        button.textContent = 'Submit report';
      }
    });
    if (reportTab === 'mine' && !reportsLoaded) {
      loadReportsOnMe().then(() => {
        if (reportTab === 'mine' && $('contentPage')?.querySelector('h1')?.textContent === 'Report') renderReportPage('mine');
      }).catch(error => {
        reportsLoaded = true;
        reportsOnMe = [];
        toast(error.message);
        if (reportTab === 'mine') renderReportPage('mine');
      });
    }
  }

  async function loadRoomNote() {
    if (roomNoteRequest) return roomNoteRequest;
    roomNoteRequest = (async () => {
      const response = await fetch(apiUrl('/api/notes'), { headers: { Authorization: `Bearer ${apiToken()}` } });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load notes.');
      roomNotes = Array.isArray(result.notes) ? result.notes : (result.note ? [result.note] : []);
      roomNoteLoaded = true;
    })().finally(() => { roomNoteRequest = null; });
    return roomNoteRequest;
  }

  function renderNotePage() {
    $('navList')?.querySelector('[data-page="note"]')?.remove();
    const hasNotes = roomNoteLoaded && roomNotes.length > 0;
    const showCreateForm = roomNoteLoaded && !editingRoomNoteId && (!hasNotes || showAddNoteForm);
    const topActionHtml = (!editingRoomNoteId && hasNotes && !showAddNoteForm)
      ? '<div style="display:flex;justify-content:flex-end;margin-bottom:12px"><button type="button" id="openAddNoteFormBtn" aria-label="Add Note" style="width:42px;height:42px;border:0;border-radius:12px;background:#f28a22;color:#fff;font-size:24px;font-weight:800;line-height:1;display:inline-grid;place-items:center;cursor:pointer;box-shadow:0 4px 12px rgba(242,138,34,.28)">+</button></div>'
      : '';
    const formCard = editingRoomNoteId
      ? `<div class="card"><h3 class="card-title">Edit Note</h3><div class="field"><label for="roomNoteTitle">Title (optional)</label><input id="roomNoteTitle" maxlength="160" value="${attr(noteDraft.title)}"></div><div class="field"><label for="roomNoteContent">Note</label><textarea id="roomNoteContent" maxlength="5000" rows="4">${escapeHtml(noteDraft.content)}</textarea></div><div class="save-row"><button type="button" class="secondary" id="cancelRoomNoteEdit">Cancel</button><button type="button" class="save-btn" id="saveEditedRoomNote">Save</button></div></div>`
      : showCreateForm
        ? `<div class="card"><h3 class="card-title">Add Important Note</h3><div class="field"><label for="roomNoteTitle">Title (optional)</label><input id="roomNoteTitle" maxlength="160" placeholder="e.g. Important PG Note" value="${attr(noteDraft.title)}"></div><div class="field"><label for="roomNoteContent">Note</label><textarea id="roomNoteContent" maxlength="5000" rows="4" placeholder="Write important notes for everyone...">${escapeHtml(noteDraft.content)}</textarea></div>${hasNotes ? `<div class="save-row"><button type="button" class="secondary" id="cancelAddNoteForm">Cancel</button><button type="button" class="save-btn" id="saveNewRoomNote">Add Note</button></div>` : '<button class="primary" id="saveNewRoomNote">Add Note</button>'}</div>`
        : '';
    let listHtml = '<div class="empty-note">Loading notes...</div>';
    if (roomNoteLoaded) {
      listHtml = roomNotes.map((note, index) => {
        const expanded = String(expandedRoomNoteId) === String(note.id);
        const heading = note.title || note.content.split(/\r?\n/)[0].slice(0, 60) || 'Important Note';
        const updatedAt = note.updatedAt
          ? new Date(Number(note.updatedAt)).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
          : '';
        return `<article class="bs-card"><button type="button" class="bs-row" data-note-toggle="${attr(String(note.id))}" aria-expanded="${expanded}"><span><b><span class="rule-number">${index + 1}.</span> ${escapeHtml(heading)}</b></span><b class="meal-history-chevron">${expanded ? '-' : '+'}</b></button>${expanded ? `<div class="bs-more" style="overflow-wrap:anywhere"><p style="white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0;font-size:15px;line-height:1.5;color:#1e293b">${escapeHtml(note.content)}</p><small style="color:#64748b;display:block">Added by ${escapeHtml(note.createdByName || 'Member')}${note.updatedByName ? ` · Last edited by ${escapeHtml(note.updatedByName)}` : ''}${updatedAt ? `<br>${updatedAt}` : ''}</small><div class="save-row" style="margin-top:10px"><button type="button" class="secondary" data-edit-room-note="${attr(String(note.id))}" aria-label="Edit Note" style="padding:0 12px;display:inline-grid;place-items:center">${ICON_EDIT}</button><button type="button" class="secondary" data-delete-room-note="${attr(String(note.id))}" aria-label="Delete Note" style="padding:0 12px;display:inline-grid;place-items:center">${ICON_DELETE}</button></div></div>` : ''}</article>`;
      }).join('') || '<div class="empty-note">No notes added yet.</div>';
    }
    pageShell('Note', 'Shared important notes for all members.', `<div class="bs">${topActionHtml}${formCard}${listHtml}</div>`);
    $('contentPage').classList.add('bsw');
    $('openAddNoteFormBtn')?.addEventListener('click', () => {
      showAddNoteForm = true;
      noteDraft = { title: '', content: '' };
      renderNotePage();
    });
    $('cancelAddNoteForm')?.addEventListener('click', () => {
      showAddNoteForm = false;
      noteDraft = { title: '', content: '' };
      renderNotePage();
    });
    const titleInput = $('roomNoteTitle');
    const contentInput = $('roomNoteContent');
    if (titleInput) titleInput.oninput = () => { noteDraft.title = titleInput.value; };
    if (contentInput) contentInput.oninput = () => { noteDraft.content = contentInput.value; };
    $('contentPage').querySelectorAll('[data-note-toggle]').forEach(btn => btn.addEventListener('click', () => {
      const id = btn.dataset.noteToggle;
      expandedRoomNoteId = String(expandedRoomNoteId) === String(id) ? null : id;
      renderNotePage();
    }));
    $('contentPage').querySelectorAll('[data-edit-room-note]').forEach(btn => btn.addEventListener('click', () => {
      const target = roomNotes.find(item => String(item.id) === String(btn.dataset.editRoomNote));
      if (!target) return;
      noteDraft = { title: target.title || '', content: target.content || '' };
      editingRoomNoteId = String(target.id);
      renderNotePage();
    }));
    $('contentPage').querySelectorAll('[data-delete-room-note]').forEach(btn => btn.addEventListener('click', async buttonEvent => {
      const button = buttonEvent.currentTarget;
      const noteId = button.dataset.deleteRoomNote;
      if (!noteId || !(await confirmPopup('Are you sure?'))) return;
      button.disabled = true;
      try {
        const response = await fetch(apiUrl(`/api/notes/${encodeURIComponent(noteId)}`), { method: 'DELETE', headers: apiHeaders() });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not delete note.');
        roomNotes = Array.isArray(result.notes) ? result.notes : roomNotes.filter(item => String(item.id) !== String(noteId));
        roomNoteLoaded = true;
        if (String(editingRoomNoteId) === String(noteId)) {
          editingRoomNoteId = null;
          noteDraft = { title: '', content: '' };
        }
        renderNotePage();
        toast('Note deleted.');
      } catch (error) {
        toast(error.message);
        button.disabled = false;
      }
    }));
    $('cancelRoomNoteEdit')?.addEventListener('click', () => {
      editingRoomNoteId = null;
      noteDraft = { title: '', content: '' };
      renderNotePage();
    });
    $('saveNewRoomNote')?.addEventListener('click', async buttonEvent => {
      const button = buttonEvent.currentTarget;
      const title = titleInput?.value.trim() || '';
      const content = contentInput?.value.trim() || '';
      if (!content) return toast('Enter a note.');
      button.disabled = true;
      button.textContent = 'Saving...';
      try {
        const response = await fetch(apiUrl('/api/notes'), {
          method: 'POST', headers: apiHeaders(),
          body: JSON.stringify({ title, content }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not add note.');
        roomNotes = Array.isArray(result.notes) ? result.notes : (result.note ? [result.note, ...roomNotes] : roomNotes);
        roomNoteLoaded = true;
        editingRoomNoteId = null;
        showAddNoteForm = false;
        noteDraft = { title: '', content: '' };
        renderNotePage();
        toast('Note added.');
      } catch (error) {
        toast(error.message);
        button.disabled = false;
        button.textContent = 'Add Note';
      }
    });
    $('saveEditedRoomNote')?.addEventListener('click', async buttonEvent => {
      if (!editingRoomNoteId) return;
      const button = buttonEvent.currentTarget;
      const title = titleInput?.value.trim() || '';
      const content = contentInput?.value.trim() || '';
      if (!content) return toast('Enter a note.');
      button.disabled = true;
      button.textContent = 'Saving...';
      try {
        const response = await fetch(apiUrl(`/api/notes/${encodeURIComponent(editingRoomNoteId)}`), {
          method: 'PUT', headers: apiHeaders(),
          body: JSON.stringify({ title, content }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not update note.');
        roomNotes = Array.isArray(result.notes) ? result.notes : roomNotes;
        roomNoteLoaded = true;
        editingRoomNoteId = null;
        noteDraft = { title: '', content: '' };
        renderNotePage();
        toast('Note updated.');
      } catch (error) {
        toast(error.message);
        button.disabled = false;
        button.textContent = 'Save';
      }
    });
    if (!roomNoteLoaded) {
      loadRoomNote().then(() => {
        if ($('contentPage')?.querySelector('.page-heading')?.textContent === 'Note') renderNotePage();
      }).catch(error => {
        roomNoteLoaded = true;
        toast(error.message);
        renderNotePage();
      });
    }
  }
  $('navList')?.querySelector('[data-page="note"]')?.remove();

  function syncSidebarLabels() {
    const labelPrefix = selectedType === 'MESS' ? 'Mess' : 'PG';
    const membersBtn = $('navList')?.querySelector('[data-page="members"]');
    if (membersBtn) {
      const icon = membersBtn.querySelector('.nav-icon')?.outerHTML || '<span class="nav-icon">👥</span>';
      membersBtn.innerHTML = `${icon}${labelPrefix} Members`;
    }
    const ownerBtn = $('navList')?.querySelector('[data-page="owner"]');
    if (ownerBtn) {
      const icon = ownerBtn.querySelector('.nav-icon')?.outerHTML || '<span class="nav-icon">🏠</span>';
      ownerBtn.innerHTML = `${icon}${labelPrefix} Owner Details`;
    }
  }

  const ICON_COPY = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
  function syncDrawerRoomToken() {
    syncSidebarLabels();
    const userCard = $('sidebar')?.querySelector('.user-card');
    if (!userCard) return;
    const token = readDb().communities.find(item => item.key === communityKey())?.token || '';
    let row = $('drawerRoomTokenRow');
    if (!token) {
      if (row) row.style.display = 'none';
      return;
    }
    if (!row) {
      row = document.createElement('div');
      row.id = 'drawerRoomTokenRow';
      row.style.cssText = 'display:flex;align-items:center;gap:6px;margin-top:8px;font-size:12px;color:#6c5334';
      row.innerHTML = `<span>Room Token: <strong id="drawerRoomTokenValue" style="color:#183c59;letter-spacing:.3px"></strong></span><button type="button" id="copyRoomTokenBtn" aria-label="Copy room token" title="Copy room token" style="border:1px solid #ead4b7;background:#fff;color:#a65308;width:24px;height:24px;border-radius:7px;display:inline-grid;place-items:center;padding:0;cursor:pointer;flex:0 0 auto">${ICON_COPY}</button>`;
      userCard.appendChild(row);
      $('copyRoomTokenBtn')?.addEventListener('click', async () => {
        const value = $('drawerRoomTokenValue')?.textContent.trim() || '';
        if (!value) return;
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(value);
          } else {
            const ta = document.createElement('textarea');
            ta.value = value;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
          }
          toast('Room token copied!');
        } catch {
          toast('Could not copy room token');
        }
      });
    }
    row.style.display = 'flex';
    const valEl = $('drawerRoomTokenValue');
    if (valEl) valEl.textContent = token;
  }
  $('menuButton')?.addEventListener('click', syncDrawerRoomToken);
  syncDrawerRoomToken();

  const originalSaveCommunityLocation = typeof saveCommunityLocation === 'function' ? saveCommunityLocation : null;
  saveCommunityLocation = function (value) {
    if (originalSaveCommunityLocation) originalSaveCommunityLocation(value);
    const trimmed = String(value || '').trim();
    const db = readDb();
    const community = db.communities.find(item => item.key === communityKey());
    if (community) {
      community.location = trimmed;
      writeDb(db);
    }
    if (apiToken()) {
      fetch(apiUrl('/api/rooms/current/address'), {
        method: 'PATCH',
        headers: apiHeaders(),
        body: JSON.stringify({ address: trimmed }),
      })
        .then(res => res.json().then(data => ({ ok: res.ok, data })))
        .then(({ ok, data }) => {
          if (!ok) throw new Error(data?.error || 'Could not save location.');
          if (community && data?.room?.address !== undefined) {
            community.location = data.room.address || '';
            writeDb(db);
          }
          if ($('homePage')?.style.display !== 'none') renderHome();
        })
        .catch(error => toast(error.message || 'Could not save location.'));
    }
  };

  function getAccurateGpsPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Location is not supported here. Enter the address manually.'));
        return;
      }
      let bestPos = null;
      let settled = false;
      let watchId = null;
      const finish = (pos, err) => {
        if (settled) return;
        settled = true;
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        clearTimeout(waitTimer);
        if (pos) resolve(pos);
        else reject(err || new Error('Could not get your location.'));
      };
      const waitTimer = setTimeout(() => {
        if (bestPos) finish(bestPos);
        else {
          navigator.geolocation.getCurrentPosition(
            pos => finish(pos),
            err => finish(null, err),
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
          );
        }
      }, 8000);
      watchId = navigator.geolocation.watchPosition(
        pos => {
          const acc = pos.coords?.accuracy || Infinity;
          if (!bestPos || acc < (bestPos.coords?.accuracy || Infinity)) {
            bestPos = pos;
          }
          if (acc <= 30) {
            finish(bestPos);
          }
        },
        err => {
          if (bestPos) finish(bestPos);
          else if (err?.code === 1) finish(null, err);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
      );
    });
  }

  function formatOsmParts(data, pProps = {}) {
    const addr = data?.address || {};
    const extra = data?.extratags || {};
    const road = addr.house_number && addr.road
      ? `${addr.house_number} ${addr.road}`
      : (addr.road || addr.pedestrian || addr.footway || addr.path || addr.residential || pProps.street || '');
    const placeName = (data?.name && data.name !== road && data.name !== addr.town && data.name !== addr.city)
      ? data.name
      : (pProps.name && pProps.name !== road ? pProps.name : '');
    const para = addr.neighbourhood || addr.quarter || addr.hamlet || addr.locality || addr.suburb || pProps.district || pProps.locality || '';
    const wardRaw = extra['addr:ward'] || addr.city_block || '';
    const ward = wardRaw && !/ward/i.test(wardRaw) ? `Ward ${wardRaw}` : wardRaw;
    const town = addr.village || addr.town || addr.city || pProps.city || pProps.town || '';
    const district = addr.state_district || addr.county || pProps.county || '';
    const state = addr.state || pProps.state || '';
    const postcode = addr.postcode || pProps.postcode || '';
    const country = addr.country || pProps.country || '';
    const rawParts = [placeName, road, para, ward, town, district, state, postcode, country]
      .map(s => String(s || '').trim())
      .filter(Boolean);
    const uniqueParts = [];
    for (const part of rawParts) {
      if (!uniqueParts.some(existing => existing.toLowerCase() === part.toLowerCase())) {
        uniqueParts.push(part);
      }
    }
    return uniqueParts.length >= 2 ? uniqueParts.join(', ') : (data?.display_name || '');
  }

  $('fetchLocation')?.addEventListener('click', async event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    const say = text => { if ($('locationStatus')) $('locationStatus').textContent = text; };
    const fetchBtn = $('fetchLocation');
    if (fetchBtn) fetchBtn.disabled = true;
    say('Finding your exact GPS location...');
    try {
      const pos = await getAccurateGpsPosition();
      const { latitude: lat, longitude: lon, accuracy } = pos.coords;
      let value = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
      let found = false;
      if (apiToken()) {
        try {
          const res = await fetch(apiUrl(`/api/rooms/reverse-geocode?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`), {
            headers: { Authorization: `Bearer ${apiToken()}` },
          });
          if (res.ok) {
            const data = await res.json();
            if (data?.address || data?.displayName) {
              value = data.address || data.displayName;
              found = true;
            }
          }
        } catch { /* fallback to direct OSM */ }
      }
      if (!found) {
        try {
          const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=18&addressdetails=1&extratags=1&namedetails=1&accept-language=en`;
          const photonUrl = `https://photon.komoot.io/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&lang=en`;
          const [nomRes, photonRes] = await Promise.allSettled([fetch(nomUrl), fetch(photonUrl)]);
          const nomData = nomRes.status === 'fulfilled' && nomRes.value.ok ? await nomRes.value.json() : null;
          const photonData = photonRes.status === 'fulfilled' && photonRes.value.ok ? await photonRes.value.json() : null;
          const pProps = photonData?.features?.[0]?.properties || {};
          const formatted = formatOsmParts(nomData, pProps);
          if (formatted) {
            value = formatted;
            found = true;
          }
        } catch { /* keep coordinate fallback */ }
      }
      saveCommunityLocation(value);
      if ($('manualLocation')) $('manualLocation').value = value;
      if ($('savedLocation')) $('savedLocation').textContent = `Saved location: ${value}`;
      const accNote = Number.isFinite(accuracy) && accuracy > 150 ? ` (~${Math.round(accuracy)}m GPS accuracy — turn on precise GPS outdoors for exact PIN)` : '';
      say(found ? `Current address saved.${accNote}` : 'Address not found, so coordinates were saved. You can type the address.');
    } catch (error) {
      say(error?.code === 1
        ? 'Location permission denied. Allow location permission or enter the address manually.'
        : (error?.message || 'Could not get your location. Allow permission or enter the address manually.'));
    } finally {
      if (fetchBtn) fetchBtn.disabled = false;
    }
  }, true);

  openPage = function (page) {
    if (activePageRoute !== page) pageBackStack.push({ page: activePageRoute });
    activePageRoute = page;
    return originalOpenPage(page);
  };
  goHome = goToPreviousPage;

  let mealView = 'home';
  let mealFlow = null;
  let mealSequenceDraft = null;
  let mealSequenceEditing = false;
  let mealDayState = null;
  let mealLoadedAt = 0;
  let mealLoadPromise = null;
  let mealItemDraft = null;
  let mealItemEditId = null;
  let mealSlotChoice = 'Lunch';
  let bazaarListEditing = false;
  let bazaarEditingItemId = null;
  let expandedMealHistoryKey = null;
  let expandedBazaarHistoryId = null;
  const mealApi = async (path, options = {}) => {
    const response = await fetch(apiUrl(`/api/meals${path}`), { ...options, headers: { ...apiHeaders(), ...(options.headers || {}) } });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Meal system request failed.');
    return result;
  };
  const mealDateKey = () => new Date().toLocaleDateString('en-CA');
  const mealDateTime = value => new Date(Number(value)).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  async function loadMealFlow() {
    if (mealFlow && mealDayState && Date.now() - mealLoadedAt < 60000) return;
    if (!mealLoadPromise) mealLoadPromise = Promise.all([
      mealApi('/flow'), mealApi(`/?date=${mealDateKey()}`),
    ]).then(([flowResult, dayResult]) => {
      mealFlow = flowResult;
      if (!Array.isArray(mealSequenceDraft) || !mealSequenceDraft.length) {
        const savedSequence = Array.isArray(mealFlow.sequence) ? mealFlow.sequence : [];
        mealSequenceDraft = (savedSequence.length ? savedSequence : mealFlow.members).map(member => ({ ...member }));
      }
      mealDayState = dayResult.mealDay;
      mealLoadedAt = Date.now();
    }).finally(() => { mealLoadPromise = null; });
    return mealLoadPromise;
  }
  const invalidateMealCache = () => { mealLoadedAt = 0; };
  async function renderMealPage(view = mealView) {
    mealView = view;
    if (!mealFlow) {
      pageShell(mealView === 'your-bazaar' ? 'Your Bazaar' : 'Meal System', '', `<div class="bs"><div class="empty-note">Loading ${mealView === 'your-bazaar' ? 'Your Bazaar' : 'Meal System'}...</div></div>`);
      $('contentPage').classList.add('bsw');
      try { await loadMealFlow(); } catch (error) { toast(error.message); return; }
    } else if (Date.now() - mealLoadedAt >= 60000 && !mealLoadPromise) {
      loadMealFlow().then(() => {
        const visible = $('contentPage')?.style.display !== 'none' && $('homePage')?.style.display === 'none';
        if (visible && $('contentPage')?.querySelector('.meal-system-page')) renderMealPage(mealView);
      }).catch(error => console.warn('Could not refresh Meal System:', error));
    }
    if (!Array.isArray(mealSequenceDraft) || !mealSequenceDraft.length) {
      const savedSequence = Array.isArray(mealFlow.sequence) ? mealFlow.sequence : [];
      mealSequenceDraft = (savedSequence.length ? savedSequence : mealFlow.members).map(member => ({ ...member }));
    }
    const me = Number(mealFlow.members.find(member => member.name === currentUser.name)?.id || 0);
    const savedSequence = mealFlow.sequence?.length ? mealFlow.sequence : mealSequenceDraft;
    const savedTurn = savedSequence[Number(mealFlow.turnIndex) % Math.max(1, savedSequence.length)];
    const currentTurn = mealSequenceDraft.find(member => Number(member.id) === Number(savedTurn?.id)) || mealSequenceDraft[0] || mealFlow.members[0];
    const ownerId = Number(mealFlow.ownerId || 0);
    const pendingForMe = Number(mealFlow.handoverToId || 0) === me;
    // Keep a delegated Bazaar in My Delegation until the recipient accepts it.
    // Like task handovers, the sender must not retain active Done/Handover actions.
    const myBazaar = mealFlow.phase === 'bazaar' && ownerId === me && !mealFlow.handoverById && !mealFlow.handoverToId;
    const hiddenMeal = getHiddenHistory();
    const visibleMealHistory = (mealFlow.mealHistory || []).filter(item => !hiddenMeal.meal.includes(`meal:${item.id || item.createdAt}`));
    const visibleBazaarHistory = (mealFlow.bazaarHistory || []).filter(item => !hiddenMeal.bazaar.includes(`bazaar:${item.id}`));
    const mealsByDate = new Map();
    visibleMealHistory.forEach(item => {
      const date = new Date(Number(item.createdAt)).toLocaleDateString('en-CA');
      if (!mealsByDate.has(date)) mealsByDate.set(date, new Map());
      const dayMembers = mealsByDate.get(date);
      if (!dayMembers.has(item.memberName)) dayMembers.set(item.memberName, []);
      dayMembers.get(item.memberName).push(item);
    });
    const historyRows = mealView === 'meal-history'
      ? [...mealsByDate.entries()].map(([date, dayMembers]) => `<article class="bs-card meal-history-day"><div class="bs-more"><b class="meal-history-date">${new Date(`${date}T12:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</b>${[...dayMembers.entries()].map(([memberName, meals]) => {
        const key = `${date}|${memberName}`;
        const expanded = expandedMealHistoryKey === key;
        const lunchPreview = meals.find(item => item.slot === 'Lunch')?.menu;
        const dinnerPreview = meals.find(item => item.slot === 'Dinner')?.menu;
        const preview = [lunchPreview && `Lunch: ${lunchPreview}`, dinnerPreview && `Dinner: ${dinnerPreview}`].filter(Boolean).join(' · ') || 'Meal details';
        return `<div class="meal-history-person"><button class="meal-history-summary" data-meal-history-person="${attr(key)}" aria-expanded="${expanded}"><span><b>${escapeHtml(memberName)}</b><small>${escapeHtml(preview)}</small></span><b class="meal-history-chevron">${expanded ? '-' : '+'}</b></button>${expanded ? ['Lunch', 'Dinner'].map(slot => {
          const slotMeals = meals.filter(item => item.slot === slot).sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
          if (!slotMeals.length) return '';
          return `<div class="meal-history-slot"><b>${slot}</b>${slotMeals.map(item => `<div class="meal-history-entry"><div class="bs-line"><span>Date and time</span><b>${mealDateTime(item.createdAt)}</b></div><div class="bs-line"><span>Members</span><b>${Number(item.count)}</b></div><div class="bs-line"><span>Menu</span><b>${escapeHtml(item.menu)}</b></div><div class="bs-line meal-history-next"><span>Next meal by</span><b>${escapeHtml(item.nextMemberName || '—')}</b></div><div class="save-row"><button type="button" class="secondary" aria-label="Delete" style="color:red;border-color:#f1c8c5;background:#fff5f4;padding:0 12px;display:inline-grid;place-items:center" data-clear-meal-history="${attr(`meal:${item.id || item.createdAt}`)}">${ICON_DELETE}</button></div></div>`).join('')}</div>`;
        }).join('') : ''}</div>`;
      }).join('')}</div></article>`).join('')
      : visibleBazaarHistory.map(item => {
        const expanded = String(expandedBazaarHistoryId) === String(item.id);
        const preview = item.items?.[0] ? `${item.items[0].name}, ${Number(item.items[0].amount)} ${item.items[0].unit}` : 'Bazaar details';
        return `<article class="bs-card bazaar-history-card"><button class="bazaar-history-summary" data-bazaar-history-id="${attr(String(item.id))}" aria-expanded="${expanded}"><span><b>${escapeHtml(item.memberName)}${item.for ? ` (for ${escapeHtml(item.for)})` : ''}</b><small>${mealDateTime(item.completedAt)} · ${escapeHtml(preview)}</small></span><b class="meal-history-chevron">${expanded ? '-' : '+'}</b></button>${expanded ? `<div class="bs-more">${item.items.map(row => `<div class="bs-line"><span>${escapeHtml(row.name)}, ${Number(row.amount)} ${escapeHtml(row.unit)}</span><b>${String.fromCharCode(8377)}${Number(row.price).toFixed(2)}</b></div>`).join('')}<div class="bs-line bazaar-history-total"><b>Total amount</b><b>${String.fromCharCode(8377)}${Number(item.total).toFixed(2)}</b></div><div class="bs-line bazaar-history-next"><b>Next bazaar</b><b>${escapeHtml(item.nextMemberName || '—')}</b></div><div class="save-row"><button type="button" class="secondary" aria-label="Delete" style="color:red;border-color:#f1c8c5;background:#fff5f4;padding:0 12px;display:inline-grid;place-items:center" data-clear-bazaar-history="${attr(`bazaar:${item.id}`)}">${ICON_DELETE}</button></div></div>` : ''}</article>`;
      }).join('');
    const todayItems = mealDayState?.bazaar?.items || [];
    const total = todayItems.reduce((sum, item) => sum + Number(item.price || 0), 0);
    const editingBazaarItem = todayItems.find(item => String(item.id) === String(bazaarEditingItemId));
    const memberNames = new Map(mealFlow.members.map(member => [Number(member.id), member.name]));
    const canAddMeal = mealFlow.phase === 'meal' && Number(currentTurn?.id) === me;
    const sectionTabs = `<div class="bs-tabs meal-section-tabs"><button data-meal-view="meal" class="${mealView.startsWith('meal') ? 'on' : ''}">Meal</button><button data-meal-view="bazaar" class="${mealView.startsWith('bazaar') || mealView === 'your-bazaar' ? 'on' : ''}">Bazaar</button></div>`;
    const mealTabs = `<div class="bs-tabs meal-options-tabs meal-options-meal-tabs"><button data-meal-view="meal" class="${mealView === 'meal' ? 'on' : ''}">Meal System Sequence</button><button data-meal-view="meal-add" class="${mealView === 'meal-add' ? 'on' : ''}">Add Today Meal</button><button data-meal-view="meal-history" class="${mealView === 'meal-history' ? 'on' : ''}">Meal History</button></div>`;
    const bazaarTabs = `<div class="bs-tabs meal-options-tabs"><button data-meal-view="bazaar-add" class="${mealView === 'bazaar-add' || mealView === 'bazaar' ? 'on' : ''}">Add Today Bazaar List</button><button data-meal-view="bazaar-history" class="${mealView === 'bazaar-history' ? 'on' : ''}">Bazaar History</button></div>`;
    const orderedMembers = mealSequenceDraft?.length ? mealSequenceDraft : (mealFlow.sequence?.length ? mealFlow.sequence : mealFlow.members);
    const activeTurnId = mealFlow.handoverToId || (mealFlow.phase === 'bazaar' ? ownerId : currentTurn?.id);
    const activeTurnPos = mealSequenceEditing ? 0 : Math.max(0, orderedMembers.findIndex(m => Number(m.id) === Number(activeTurnId)));
    const nextPos = orderedMembers.length > 1 ? (activeTurnPos + 1) % orderedMembers.length : -1;
    const sequenceRows = `<div class="bs-card"><div class="bs-more"><b>Meal and Bazaar sequence</b>${orderedMembers.map((member, index) => {
      const isTurn = mealSequenceEditing ? index === 0 : Number(member.id) === Number(activeTurnId);
      const status = isTurn ? (!mealSequenceEditing && mealFlow.handoverToId ? 'Waiting to accept' : !mealSequenceEditing && mealFlow.phase === 'bazaar' ? '' : 'Add meal now')
        : (index === nextPos ? 'Next' : '');
      return `<div class="bs-line"><span>${index + 1}. ${escapeHtml(member.name)}</span><b>${status}</b></div>`;
    }).join('')}</div></div>${mealSequenceEditing ? `<label>Tap members in order to update the sequence</label><div class="bs-chips">${mealFlow.members.map(member => {
      const index = orderedMembers.findIndex(item => Number(item.id) === Number(member.id));
      return `<button type="button" data-seq-member="${attr(String(member.id))}" class="${index >= 0 ? 'on' : ''}">${index >= 0 ? `${index + 1}. ` : ''}${escapeHtml(member.name)}</button>`;
    }).join('')}</div>` : ''}<div class="save-row sequence-actions"><button type="button" class="secondary" data-meal-edit-sequence>${mealSequenceEditing ? 'Cancel' : 'Edit'}</button><button type="button" class="save-btn" data-meal-save-sequence ${mealSequenceEditing ? '' : 'disabled'}>Save sequence</button></div>`;
    const mealSlotOptions = ['Lunch', 'Dinner'].filter(slot => !(mealFlow.mealSlots || []).includes(slot));
    const mealStatus = `<div class="bs-card"><div class="bs-more">${['Lunch', 'Dinner'].map(slot => `<div class="bs-line"><span>${slot}</span><b>${(mealFlow.mealSlots || []).includes(slot) ? 'Added' : 'Not added'}</b></div>`).join('')}</div></div>`;
    const bazaarList = myBazaar
      ? `<p>Today Your Bazaar</p>
        <div class="field"><label>Item name</label><input id="bazaarName" value="${attr(editingBazaarItem?.name || '')}"></div>
        <div class="form-grid"><div class="field"><label>Quantity</label><input id="bazaarAmount" type="number" min="0.01" step="any" value="${attr(String(editingBazaarItem?.amount ?? ''))}"></div>
        <div class="field"><label>Unit</label><select id="bazaarUnit">${['kg', 'gm', 'litre', 'pcs'].map(unit => `<option ${editingBazaarItem?.unit === unit ? 'selected' : ''}>${unit}</option>`).join('')}</select></div></div>
        <div class="field"><label>Price</label><input id="bazaarPrice" type="number" min="0" step="0.01" value="${attr(String(editingBazaarItem?.price ?? ''))}"></div>
        <button class="primary" data-bazaar-add>${editingBazaarItem ? 'Update item' : 'Add item'}</button>
        ${todayItems.length ? `<div class="bs-card"><div class="bs-more">${todayItems.map(item => `<div class="bs-line"><span>${escapeHtml(item.name)}, ${Number(item.amount)} ${escapeHtml(item.unit)}</span><span>${String.fromCharCode(8377)}${Number(item.price).toFixed(2)} ${bazaarListEditing ? `<button class="secondary" aria-label="Edit" style="padding:0 10px;display:inline-grid;place-items:center" data-bazaar-edit="${attr(String(item.id))}">${ICON_EDIT}</button> <button class="secondary" aria-label="Delete" style="padding:0 10px;display:inline-grid;place-items:center" data-bazaar-delete="${attr(String(item.id))}">${ICON_DELETE}</button>` : ''}</span></div>`).join('')}<div class="bs-line"><b>Total amount</b><b>${String.fromCharCode(8377)}${total.toFixed(2)}</b></div><div class="bazaar-actions"><button class="secondary" aria-label="Edit" style="display:inline-grid;place-items:center" data-bazaar-edit-list>${bazaarListEditing ? 'Finish editing' : ICON_EDIT}</button><button class="bs-done" data-bazaar-complete>Complete</button></div></div></div>` : '<div class="empty-note">No items added yet.</div>'}`
      : `<div class="empty-note">${pendingForMe ? 'Accept this Bazaar handover from My Undertaking first.' : !mealFlow.sequence.length ? 'Save the Meal System Sequence first.' : mealFlow.phase === 'meal' ? `${escapeHtml(currentTurn?.name || 'The assigned member')} has to add Lunch and Dinner first.` : `Today is ${escapeHtml(memberNames.get(ownerId) || 'another member')}'s Bazaar.`}</div>`;
    const content = mealView === 'meal'
      ? `${sectionTabs}${mealTabs}${sequenceRows}`
      : mealView === 'meal-add'
        ? `${sectionTabs}${mealTabs}<p>Meal turn: <b>${escapeHtml(currentTurn?.name || 'No member assigned')}</b>. Add Lunch and Dinner before the Bazaar turn starts.</p>${mealStatus}${canAddMeal && mealSlotOptions.length ? `<div class="field"><label>Lunch or Dinner</label><select id="mealSlot"><option value="">Select</option>${mealSlotOptions.map(slot => `<option>${slot}</option>`).join('')}</select></div><div class="field"><label>Number of members for Lunch or Dinner</label><input id="mealCount" type="number" min="1" step="1"></div><div class="field"><label>Lunch or Dinner menu</label><textarea id="mealMenu" maxlength="120"></textarea></div><button class="primary" data-meal-submit>Submit</button>` : mealFlow.phase === 'bazaar' ? `<div class="empty-note">Lunch and Dinner are added. Today Your Bazaar is assigned to ${escapeHtml(memberNames.get(ownerId) || currentUser.name)}.</div>` : '<div class="empty-note">Meal form opens when it is your turn.</div>'}`
        : mealView === 'meal-history' ? `${sectionTabs}${mealTabs}<p>Next member to add a meal and do the Bazaar: <b>${escapeHtml(currentTurn?.name || 'No member assigned')}</b></p>${visibleMealHistory.length ? '<div class="save-row" style="margin:0 0 10px"><button type="button" style="border:0;background:transparent;color:#0787a9;font-weight:750;font-size:13px;padding:4px 2px;height:auto" data-clear-all-meal-history>Clear History</button></div>' : ''}${historyRows || '<div class="empty-note">No meal history yet.</div>'}`
          : mealView === 'bazaar' ? `${sectionTabs}${bazaarTabs}${mealFlow.phase === 'bazaar' ? `<p>Today Your Bazaar: <b>${escapeHtml(memberNames.get(ownerId) || 'Assigned member')}</b></p>${myBazaar ? '<button class="bs-done" data-meal-view="bazaar-add">Bazaar Done</button>' : ''}${pendingForMe ? '<button class="bs-done" data-meal-accept>Accept Bazaar Handover</button>' : ''}` : `<p>Next meal and Bazaar turn: <b>${escapeHtml(currentTurn?.name || 'No member assigned')}</b></p>`}`
            : mealView === 'bazaar-add' ? `${sectionTabs}${bazaarTabs}${bazaarList}`
            : mealView === 'bazaar-history' ? `${sectionTabs}${bazaarTabs}${visibleBazaarHistory.length ? '<div class="save-row" style="margin:0 0 10px"><button type="button" style="border:0;background:transparent;color:#0787a9;font-weight:750;font-size:13px;padding:4px 2px;height:auto" data-clear-all-bazaar-history>Clear History</button></div>' : ''}${historyRows || '<div class="empty-note">No bazaar history yet.</div>'}`
              : mealView === 'your-bazaar' ? `<h2>Today Your Bazaar</h2>${myBazaar ? `<div class="bs-card"><div class="bs-more"><b>Today Your Bazaar</b><p>Your turn</p><button class="bs-done" data-meal-view="bazaar-add">Bazaar Done</button><button class="bs-done bs-alt" data-bazaar-handover>Bazaar Handover</button></div></div>` : `<div class="empty-note">${pendingForMe ? 'Accept the Bazaar handover in My Undertaking.' : 'It is not your Bazaar turn.'}</div>`}` : '';
    pageShell(mealView === 'your-bazaar' ? 'Your Bazaar' : 'Meal System', '', `<div class="bs">${content}</div>`);
    $('contentPage').classList.add('bsw');
    $('contentPage').querySelector('.bs')?.classList.add('meal-system-page');
    $('contentPage').querySelectorAll('[data-meal-view]').forEach(button => button.addEventListener('click', () => renderMealPage(button.dataset.mealView === 'bazaar' ? 'bazaar-add' : button.dataset.mealView)));
    $('contentPage').querySelectorAll('[data-meal-history-person]').forEach(button => button.addEventListener('click', () => {
      const key = button.dataset.mealHistoryPerson;
      expandedMealHistoryKey = expandedMealHistoryKey === key ? null : key;
      renderMealPage('meal-history');
    }));
    $('contentPage').querySelectorAll('[data-bazaar-history-id]').forEach(button => button.addEventListener('click', () => {
      const id = button.dataset.bazaarHistoryId;
      expandedBazaarHistoryId = String(expandedBazaarHistoryId) === String(id) ? null : id;
      renderMealPage('bazaar-history');
    }));
    $('contentPage').querySelector('[data-clear-all-meal-history]')?.addEventListener('click', () => {
      hideHistoryItems('meal', visibleMealHistory.map(item => `meal:${item.id || item.createdAt}`));
      renderMealPage('meal-history');
      toast('Meal history cleared.');
    });
    $('contentPage').querySelectorAll('[data-clear-meal-history]').forEach(button => button.addEventListener('click', event => {
      event.stopPropagation();
      hideHistoryItems('meal', button.dataset.clearMealHistory);
      renderMealPage('meal-history');
      toast('Removed from your history.');
    }));
    $('contentPage').querySelector('[data-clear-all-bazaar-history]')?.addEventListener('click', () => {
      hideHistoryItems('bazaar', visibleBazaarHistory.map(item => `bazaar:${item.id}`));
      renderMealPage('bazaar-history');
      toast('Bazaar history cleared.');
    });
    $('contentPage').querySelectorAll('[data-clear-bazaar-history]').forEach(button => button.addEventListener('click', event => {
      event.stopPropagation();
      hideHistoryItems('bazaar', button.dataset.clearBazaarHistory);
      renderMealPage('bazaar-history');
      toast('Removed from your history.');
    }));
    $('contentPage').querySelector('[data-meal-submit]')?.addEventListener('click', () => {
      const slot = $('mealSlot').value;
      const count = Number($('mealCount').value);
      const menu = $('mealMenu').value.trim();
      if (!slot || !Number.isInteger(count) || count < 1 || !menu) {
        toast('Choose Lunch or Dinner and enter at least one member and a menu.');
        return;
      }
      const prev = {
        mealSlots: [...(mealFlow.mealSlots || [])],
        phase: mealFlow.phase,
        ownerId: mealFlow.ownerId,
        mealHistory: mealFlow.mealHistory || [],
      };
      const nextSlots = [...new Set([...prev.mealSlots, slot])];
      const nextPhase = nextSlots.length >= 2 ? 'bazaar' : 'meal';
      const nextMemberName = savedSequence[(Number(mealFlow.turnIndex || 0) + 1) % Math.max(1, savedSequence.length)]?.name || '';
      mealFlow.mealSlots = nextSlots;
      mealFlow.phase = nextPhase;
      mealFlow.ownerId = nextPhase === 'bazaar' ? me : prev.ownerId;
      mealFlow.mealHistory = [{ id: `pending-${Date.now()}`, memberName: currentUser.name, slot, count, menu, nextMemberName, createdAt: Date.now() }, ...prev.mealHistory];
      mealLoadedAt = Date.now();
      if (nextPhase === 'bazaar') { toast('Lunch and Dinner added. Your Bazaar is ready.'); renderMealPage('meal-history'); }
      else { toast('Meal saved. Add the other meal slot next.'); renderMealPage('meal-add'); }
      mealApi('/flow/meal', { method: 'POST', body: JSON.stringify({ date: mealDateKey(), slot, count, menu }) })
        .catch(error => {
          mealFlow.mealSlots = prev.mealSlots;
          mealFlow.phase = prev.phase;
          mealFlow.ownerId = prev.ownerId;
          mealFlow.mealHistory = prev.mealHistory;
          invalidateMealCache();
          toast(error.message);
          renderMealPage('meal-add');
        });
    });
    $('contentPage').querySelector('[data-meal-edit-sequence]')?.addEventListener('click', () => {
      if (mealSequenceEditing) mealSequenceDraft = (mealFlow.sequence || []).map(member => ({ ...member }));
      else mealSequenceDraft = (mealFlow.sequence || []).map(member => ({ ...member }));
      mealSequenceEditing = !mealSequenceEditing;
      renderMealPage('meal');
    });
    $('contentPage').querySelector('[data-meal-save-sequence]')?.addEventListener('click', event => {
      const button = event.currentTarget;
      if (!mealSequenceEditing || button.disabled) return;
      const nextSeq = (mealSequenceDraft || mealFlow.sequence).map(member => ({ ...member }));
      if (!nextSeq.length) { toast('Choose at least one current member.'); return; }
      const prev = {
        sequence: mealFlow.sequence,
        turnIndex: mealFlow.turnIndex,
        phase: mealFlow.phase,
        mealSlots: mealFlow.mealSlots,
        ownerId: mealFlow.ownerId,
        handoverById: mealFlow.handoverById,
        handoverToId: mealFlow.handoverToId,
      };
      mealSequenceEditing = false;
      mealFlow.sequence = nextSeq;
      mealFlow.turnIndex = 0;
      mealFlow.phase = 'meal';
      mealFlow.mealSlots = [];
      mealFlow.ownerId = null;
      mealFlow.handoverById = null;
      mealFlow.handoverToId = null;
      mealSequenceDraft = nextSeq.map(member => ({ ...member }));
      mealLoadedAt = Date.now();
      toast('Meal and Bazaar sequence saved.');
      renderMealPage('meal');
      mealApi('/flow/sequence', { method: 'PUT', body: JSON.stringify({ sequence: nextSeq.map(member => Number(member.id)) }) })
        .catch(error => {
          Object.assign(mealFlow, prev);
          mealSequenceDraft = (prev.sequence || []).map(member => ({ ...member }));
          invalidateMealCache();
          toast(error.message);
          renderMealPage('meal');
        });
    });
    $('contentPage').querySelectorAll('[data-seq-member]').forEach(button => button.addEventListener('click', () => {
      if (!mealSequenceEditing) return;
      const memberId = Number(button.dataset.seqMember);
      const draft = mealSequenceDraft || mealFlow.sequence.map(member => ({ ...member }));
      const at = draft.findIndex(member => Number(member.id) === memberId);
      if (at >= 0) draft.splice(at, 1);
      else {
        const member = mealFlow.members.find(item => Number(item.id) === memberId);
        if (member) draft.push({ ...member });
      }
      mealSequenceDraft = draft;
      renderMealPage('meal');
    }));
    $('contentPage').querySelector('[data-meal-accept]')?.addEventListener('click', () => {
      const prev = { ownerId: mealFlow.ownerId, handoverById: mealFlow.handoverById, handoverToId: mealFlow.handoverToId };
      mealFlow.ownerId = me;
      mealFlow.handoverById = null;
      mealFlow.handoverToId = null;
      mealLoadedAt = Date.now();
      toast('Bazaar accepted. It is now your turn.');
      renderMealPage('your-bazaar');
      mealApi('/flow/accept', { method: 'POST' }).catch(error => {
        Object.assign(mealFlow, prev);
        invalidateMealCache();
        toast(error.message);
        renderMealPage('bazaar');
      });
    });
    $('contentPage').querySelector('[data-bazaar-add]')?.addEventListener('click', () => {
      const name = $('bazaarName').value.trim(); const amount = Number($('bazaarAmount').value); const price = Number($('bazaarPrice').value);
      const unit = $('bazaarUnit').value;
      if (!name || !(amount > 0) || Number.isNaN(price) || price < 0) {
        toast('Enter item name, quantity and price.');
        return;
      }
      const itemId = bazaarEditingItemId;
      const path = itemId ? `/${mealDateKey()}/bazaar/items/${encodeURIComponent(itemId)}` : `/${mealDateKey()}/bazaar/items`;
      const prevItems = [...(mealDayState?.bazaar?.items || [])];
      const tempId = itemId || `pending-${Date.now()}`;
      const nextItems = itemId
        ? prevItems.map(item => String(item.id) === String(itemId) ? { ...item, name, amount, price, unit } : item)
        : [...prevItems, { id: tempId, name, amount, price, unit }];
      bazaarEditingItemId = null;
      mealDayState = { ...(mealDayState || {}), bazaar: { ...(mealDayState?.bazaar || {}), items: nextItems } };
      mealLoadedAt = Date.now();
      renderMealPage('bazaar-add');
      mealApi(path, { method: itemId ? 'PATCH' : 'POST', body: JSON.stringify({ name, amount, price, unit }) })
        .then(result => {
          mealDayState = result.mealDay;
          mealLoadedAt = Date.now();
          if ($('contentPage')?.querySelector('.meal-system-page') && mealView === 'bazaar-add') renderMealPage('bazaar-add');
        })
        .catch(error => {
          mealDayState = { ...(mealDayState || {}), bazaar: { ...(mealDayState?.bazaar || {}), items: prevItems } };
          invalidateMealCache();
          toast(error.message);
          renderMealPage('bazaar-add');
        });
    });
    $('contentPage').querySelectorAll('[data-bazaar-edit]').forEach(button => button.addEventListener('click', () => {
      bazaarEditingItemId = button.dataset.bazaarEdit;
      renderMealPage('bazaar-add');
    }));
    $('contentPage').querySelectorAll('[data-bazaar-delete]').forEach(button => button.addEventListener('click', async () => {
      if (!(await confirmPopup('Are you sure?'))) return;
      const deleteId = button.dataset.bazaarDelete;
      const prevItems = [...(mealDayState?.bazaar?.items || [])];
      if (String(bazaarEditingItemId) === String(deleteId)) bazaarEditingItemId = null;
      mealDayState = { ...(mealDayState || {}), bazaar: { ...(mealDayState?.bazaar || {}), items: prevItems.filter(item => String(item.id) !== String(deleteId)) } };
      mealLoadedAt = Date.now();
      renderMealPage('bazaar-add');
      mealApi(`/${mealDateKey()}/bazaar/items/${encodeURIComponent(deleteId)}`, { method: 'DELETE' })
        .then(result => { mealDayState = result.mealDay; mealLoadedAt = Date.now(); })
        .catch(error => {
          mealDayState = { ...(mealDayState || {}), bazaar: { ...(mealDayState?.bazaar || {}), items: prevItems } };
          invalidateMealCache();
          toast(error.message);
          renderMealPage('bazaar-add');
        });
    }));
    $('contentPage').querySelector('[data-bazaar-edit-list]')?.addEventListener('click', () => {
      bazaarListEditing = !bazaarListEditing;
      renderMealPage('bazaar-add');
    });
    $('contentPage').querySelector('[data-bazaar-complete]')?.addEventListener('click', async event => {
      const button = event.currentTarget;
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = 'Completing...';
      const completedAt = Date.now();
      const pendingId = `pending-${completedAt}`;
      const previous = {
        bazaarHistory: mealFlow.bazaarHistory || [],
        turnIndex: mealFlow.turnIndex,
        phase: mealFlow.phase,
        mealSlots: mealFlow.mealSlots,
        ownerId: mealFlow.ownerId,
        handoverById: mealFlow.handoverById,
        handoverToId: mealFlow.handoverToId,
        bazaar: mealDayState.bazaar,
      };
      const savedSequence = mealFlow.sequence || [];
      const nextMemberName = savedSequence[(Number(mealFlow.turnIndex || 0) + 1) % Math.max(1, savedSequence.length)]?.name || '';
      const completedEntry = {
        id: pendingId, memberName: currentUser.name,
        items: todayItems.map(item => ({ name: item.name, category: item.category || '', amount: Number(item.amount), unit: item.unit, price: Number(item.price) })),
        total, nextMemberName,
        completedAt,
      };
      const request = mealApi('/flow/complete', { method: 'POST', body: JSON.stringify({ date: mealDateKey() }) });
      mealFlow.bazaarHistory = [completedEntry, ...previous.bazaarHistory];
      const sequenceLength = Math.max(1, (mealFlow.sequence || []).length);
      mealFlow.turnIndex = (Number(mealFlow.turnIndex || 0) + 1) % sequenceLength;
      mealFlow.phase = 'meal';
      mealFlow.mealSlots = [];
      mealFlow.ownerId = null;
      mealFlow.handoverById = null;
      mealFlow.handoverToId = null;
      mealDayState.bazaar = { ...(mealDayState.bazaar || {}), items: [], submittedBy: '', nextMember: '', submittedAt: null };
      mealLoadedAt = Date.now();
      bazaarListEditing = false;
      await renderMealPage('bazaar-history');
      request.then(result => {
        mealFlow.bazaarHistory = (mealFlow.bazaarHistory || []).map(item => String(item.id) === pendingId
          ? { ...item, id: result.id || pendingId, completedAt: Number(result.completedAt || completedAt), nextMemberName: result.next || item.nextMemberName }
          : item);
        toast(`Bazaar completed. Next turn: ${result.next}`);
      }).catch(error => {
        mealFlow.bazaarHistory = previous.bazaarHistory;
        mealFlow.turnIndex = previous.turnIndex;
        mealFlow.phase = previous.phase;
        mealFlow.mealSlots = previous.mealSlots;
        mealFlow.ownerId = previous.ownerId;
        mealFlow.handoverById = previous.handoverById;
        mealFlow.handoverToId = previous.handoverToId;
        mealDayState.bazaar = previous.bazaar;
        mealLoadedAt = 0;
        toast(error.message || 'Bazaar could not be completed. Please try again.');
        if (mealView === 'bazaar-history') renderMealPage('bazaar-add');
      });
    });
    $('contentPage').querySelector('[data-bazaar-handover]')?.addEventListener('click', () => {
      const prevBy = mealFlow.handoverById;
      const prevTo = mealFlow.handoverToId;
      mealFlow.handoverById = me;
      mealFlow.handoverToId = null;
      mealLoadedAt = Date.now();
      mealFlowEpoch++;
      activePageRoute = 'delegation';
      toast('Choose a member to receive the Bazaar.');
      renderHandoverTasks('delegation', mealFlow);
      mealMutationInFlight++;
      mealApi('/flow/handover/start', { method: 'POST' }).catch(error => {
        mealFlow.handoverById = prevBy;
        mealFlow.handoverToId = prevTo;
        invalidateMealCache();
        toast(error.message);
      }).finally(() => { mealMutationInFlight = Math.max(0, mealMutationInFlight - 1); });
    });
  }

  renderSupport = function () {
    const members = communityMembers().slice().sort((a, b) => Number(b.role === 'Admin') - Number(a.role === 'Admin'));
    const rows = members.map(member => {
      const contact = String(member.profile?.contact || member.phone || '').replace(/\D/g, '');
      const whatsapp = String(member.profile?.whatsapp || member.phone || '').replace(/\D/g, '');
      const phoneLink = contact ? `<a class="contact-link" href="tel:${attr(contact)}">Call</a>` : '';
      const whatsappLink = whatsapp ? `<a class="contact-link" href="https://wa.me/91${attr(whatsapp)}" target="_blank" rel="noopener">WhatsApp</a>` : '';
      return `<div class="member"><div class="member-info"><div class="member-name">${escapeHtml(member.name)}</div><div class="member-meta">${member.role === 'Admin' ? 'Admin' : 'Member'}${contact ? ` &#183; ${escapeHtml(contact)}` : ''}</div></div>${phoneLink}${whatsappLink}</div>`;
    }).join('');
    pageShell('Help and Support', '', `<div class="card"><h3 class="card-title">Contact numbers</h3><div class="member-list">${rows || '<div class="empty-note">No contact numbers available.</div>'}</div></div>`);
  };

  renderFeaturePage = function (page) {
    if (page === 'bill') {
      renderSharedList('bills', 'all');
      syncSharedManagement().catch(error => console.error('Could not refresh bills:', error));
      return;
    }
    if (page === 'tasks') {
      renderSharedList('mytasks', 'all');
      syncSharedManagement().catch(error => console.error('Could not refresh tasks:', error));
      return;
    }
    if (page === 'bills' || page === 'mytasks') {
      renderSharedList(page);
      syncSharedManagement().catch(error => console.error('Could not refresh bills/tasks:', error));
      return;
    }
    if (page === 'delegation' || page === 'undertaking') {
      renderHandoverTasks(page);
      syncSharedManagement().catch(error => console.error('Could not refresh task handovers:', error));
      return;
    }
    if (page === 'report') {
      reportsLoaded = false;
      reportsOnMe = [];
      reportDraft = { targetPhones: [], subject: '', reason: '' };
      renderReportPage('add');
      return;
    }
    if (page === 'note') {
      roomNoteLoaded = false;
      editingRoomNoteId = null;
      showAddNoteForm = false;
      noteDraft = { title: '', content: '' };
      renderNotePage();
      return;
    }
    if (page === 'rules') {
      rulesPageLoaded = false;
      rulesPageItems = [];
      renderRulesPage();
      return;
    }
    if (page === 'meal') {
      renderMealPage('meal');
      return;
    }
    if (page === 'bazaar') {
      renderMealPage('your-bazaar');
      return;
    }
    if (page === 'your-bazaar') {
      renderMealPage('your-bazaar');
      return;
    }
    if (page === 'tasks') {
      renderSharedList('mytasks', 'all');
      return;
    }
    return previousFeatureRenderer(page);
  };

  let breadcrumbs = [{ label: 'Home', route: 'home', state: null }];
  let breadcrumbRenderQueued = false;
  let handlingPopState = false;
  let ignorePopState = false;
  let pushedHistoryCount = 0;
  let lastPushedSignature = '';
  const hostWindow = (() => {
    try {
      return window.parent && window.parent !== window && window.parent.location?.origin === window.location.origin ? window.parent : window;
    } catch {
      return window;
    }
  })();

  function pushHostHistory(stateObj) {
    try {
      hostWindow.history.pushState(stateObj, '');
      pushedHistoryCount++;
    } catch { /* ignore */ }
  }

  function resetHistoryToHome() {
    if (!handlingPopState && pushedHistoryCount > 0) {
      const steps = pushedHistoryCount;
      pushedHistoryCount = 0;
      ignorePopState = true;
      setTimeout(() => { ignorePopState = false; }, 150);
      try { hostWindow.history.go(-steps); } catch { ignorePopState = false; }
    }
  }

  function navigateToBreadcrumbIndex(index) {
    if (index < 0 || index >= breadcrumbs.length) return;
    const target = breadcrumbs[index];
    breadcrumbs = breadcrumbs.slice(0, index + 1);
    if (target.route === 'home') {
      activePageRoute = null;
      pageBackStack.length = 0;
      lastPushedSignature = '';
      originalGoHome();
      resetHistoryToHome();
      return;
    }
    activePageRoute = target.route;
    if (target.kind === 'meal') renderMealPage(target.view === 'bazaar' ? 'bazaar-add' : target.view || 'meal');
    else if (target.kind === 'tasks') renderSharedList('mytasks', target.view);
    else if (target.kind === 'shared') renderSharedList(target.route === 'bill' ? 'bills' : target.route, target.view);
    else if (target.kind === 'rules') renderRulesPage(target.view);
    else if (target.kind === 'report') renderReportPage(target.view);
    else if (target.route === 'your-bazaar') renderMealPage('your-bazaar');
    else openPage(target.route);
  }

  $('chatBubble')?.addEventListener('click', () => {
    if ($('chatWindow') && $('chatWindow').style.display !== 'none') {
      pushHostHistory({ upkeepChat: true });
    }
  });

  hostWindow.addEventListener('popstate', () => {
    if (ignorePopState) {
      ignorePopState = false;
      return;
    }
    if (pushedHistoryCount > 0) pushedHistoryCount--;
    if ($('appScreen')?.style.display === 'none') return;
    const openOverlay = document.querySelector('.overlay.open');
    if (openOverlay) {
      openOverlay.classList.remove('open');
      if (pushedHistoryCount === 0 && $('contentPage')?.style.display !== 'none') {
        handlingPopState = true;
        navigateToBreadcrumbIndex(0);
        setTimeout(() => { handlingPopState = false; }, 0);
      }
      return;
    }
    if ($('sidebar')?.classList.contains('open')) {
      closeDrawer();
      if (pushedHistoryCount === 0 && $('contentPage')?.style.display !== 'none') {
        handlingPopState = true;
        navigateToBreadcrumbIndex(0);
        setTimeout(() => { handlingPopState = false; }, 0);
      }
      return;
    }
    if ($('chatWindow') && $('chatWindow').style.display !== 'none') {
      $('chatWindow').style.display = 'none';
      document.documentElement.classList.remove('chat-open');
      if ($('contentPage')?.style.display !== 'none' && pushedHistoryCount === 0) {
        handlingPopState = true;
        navigateToBreadcrumbIndex(0);
        setTimeout(() => { handlingPopState = false; }, 0);
      }
      return;
    }
    const contentVisible = $('contentPage')?.style.display !== 'none' && $('homePage')?.style.display === 'none';
    if (contentVisible) {
      handlingPopState = true;
      let targetIndex = pushedHistoryCount === 0 ? 0 : Math.max(0, breadcrumbs.length - 2);
      const target = breadcrumbs[targetIndex];
      const current = breadcrumbs[breadcrumbs.length - 1];
      if (targetIndex > 0 && target && !target.kind && target.route === current?.route) {
        const isDefaultTab =
          (current.kind === 'shared' && (current.view === 'all' || current.view === 'mine')) ||
          (current.kind === 'tasks' && current.view === 'all') ||
          (current.kind === 'report' && current.view === 'add') ||
          (current.kind === 'rules' && current.view === (currentUser?.role === 'Admin' ? 'add' : 'view'));
        if (isDefaultTab) targetIndex = 0;
      }
      navigateToBreadcrumbIndex(targetIndex);
      setTimeout(() => { handlingPopState = false; }, 0);
    }
  });
  function visiblePageTitle() {
    return $('contentPage')?.querySelector('.bs-bar h1')?.textContent.trim()
      || $('contentPage')?.querySelector('.page-heading')?.textContent.trim() || '';
  }
  function activePageView() {
    const mealTab = $('contentPage')?.querySelector('.meal-options-tabs .on');
    const mealSection = $('contentPage')?.querySelector('.meal-section-tabs .on');
    if (mealTab) return {
      label: mealTab.textContent.trim(), kind: 'meal', view: mealTab.dataset.mealView,
      parent: mealSection ? { label: mealSection.textContent.trim(), kind: 'meal', view: mealSection.dataset.mealView } : null,
    };
    if (mealSection) return { label: mealSection.textContent.trim(), kind: 'meal', view: mealSection.dataset.mealView };
    const taskTab = $('contentPage')?.querySelector('[data-upkeep-task-tab].on');
    if (taskTab) return { label: taskTab.textContent.trim(), kind: 'tasks', view: taskTab.dataset.upkeepTaskTab };
    const ruleTab = $('contentPage')?.querySelector('[data-rule-tab].on');
    if (ruleTab) return { label: ruleTab.textContent.trim(), kind: 'rules', view: ruleTab.dataset.ruleTab };
    const reportTab = $('contentPage')?.querySelector('[data-report-tab].on');
    if (reportTab) return { label: reportTab.textContent.trim(), kind: 'report', view: reportTab.dataset.reportTab };
    const billTab = $('contentPage')?.querySelector('[data-tab].on');
    if (billTab) return { label: billTab.textContent.trim(), kind: 'shared', view: billTab.dataset.tab };
    return null;
  }
  function fitBreadcrumbText(nav) {
    const children = [...nav.children];
    const buttons = children.filter(child => child.matches('button'));
    if (!buttons.length) return;
    for (let size = 13; size >= 9; size -= 0.5) {
      nav.style.fontSize = `${size}px`;
      buttons.forEach(button => { button.style.fontSize = `${size}px`; });
      const gap = Number.parseFloat(getComputedStyle(nav).columnGap) || 0;
      const required = children.reduce((width, child) => width + Math.max(child.scrollWidth, child.getBoundingClientRect().width), 0) + gap * Math.max(0, children.length - 1);
      if (required <= nav.clientWidth + 1) break;
    }
  }
  function syncBreadcrumbs() {
    const content = $('contentPage');
    if (!content || content.style.display === 'none') return;
    const rawTitle = visiblePageTitle();
    if (!rawTitle) return;
    const title = rawTitle === 'Tasks History' ? 'Task Manage' : rawTitle === 'Bills History' ? 'Bill Sharing' : rawTitle;
    const rootSections = new Set(['Bill Sharing', 'Task Manage', 'Meal System', 'Rule Inform', 'Report', 'Note', 'Help and Support', 'Your Bills', 'Your Task', 'Your Bazaar', 'My Delegation', 'My Undertaking', 'PG/Mess Members', 'PG/Mess Owner Details', 'PG Members', 'Mess Members', 'PG Owner Details', 'Mess Owner Details']);
    const savedRoot = breadcrumbs.find((crumb, index) => index > 0 && !crumb.kind);
    if (rootSections.has(title) && savedRoot && savedRoot.label !== title) breadcrumbs = [breadcrumbs[0]];
    const route = activePageRoute || currentPage || title.toLowerCase();
    let baseIndex = breadcrumbs.findIndex((crumb, index) => index > 0 && !crumb.kind && crumb.label === title);
    if (baseIndex >= 0) {
      breadcrumbs = breadcrumbs.slice(0, baseIndex + 1);
      breadcrumbs[baseIndex].route = route;
    } else {
      breadcrumbs.push({ label: title, route, state: null });
      baseIndex = breadcrumbs.length - 1;
    }
    const view = rawTitle === 'Tasks History'
      ? { label: 'Tasks History', kind: 'tasks', view: 'history' }
      : activePageView();
    if (view?.parent && view.parent.label !== title) {
      breadcrumbs = breadcrumbs.slice(0, baseIndex + 1);
      breadcrumbs.push({ label: view.parent.label, route, kind: view.parent.kind, view: view.parent.view });
      if (view.label !== view.parent.label) breadcrumbs.push({ label: view.label, route, kind: view.kind, view: view.view });
    } else if (view && view.label && view.label !== title) {
      breadcrumbs = breadcrumbs.slice(0, baseIndex + 1);
      breadcrumbs.push({ label: view.label, route, kind: view.kind, view: view.view });
    }
    content.querySelectorAll('.page-back, .bs-back, #returnHome').forEach(button => button.remove());
    const navSignature = JSON.stringify(breadcrumbs.map(crumb => [crumb.label, crumb.route, crumb.kind || '', crumb.view || '']));
    const navHtml = breadcrumbs.map((crumb, index) => `<button type="button" data-breadcrumb-index="${index}" ${index === breadcrumbs.length - 1 ? 'aria-current="page"' : ''}>${escapeHtml(crumb.label)}</button>${index < breadcrumbs.length - 1 ? '<span aria-hidden="true">&#8250;</span>' : ''}`).join('');
    let nav = content.querySelector('.upkeep-breadcrumbs');
    if (nav && nav.dataset.signature === navSignature) {
      fitBreadcrumbText(nav);
      return;
    }
    if (!nav) {
      nav = document.createElement('nav');
      nav.className = 'upkeep-breadcrumbs';
      nav.setAttribute('aria-label', 'Breadcrumb');
      content.prepend(nav);
    }
    nav.innerHTML = navHtml;
    nav.dataset.signature = navSignature;
    fitBreadcrumbText(nav);
    if (!handlingPopState && breadcrumbs.length > 1 && navSignature !== lastPushedSignature) {
      lastPushedSignature = navSignature;
      pushHostHistory({ upkeepNav: true, sig: navSignature });
    } else if (handlingPopState) {
      lastPushedSignature = breadcrumbs.length > 1 ? navSignature : '';
    }
    nav.querySelectorAll('[data-breadcrumb-index]').forEach(button => button.addEventListener('click', () => {
      const index = Number(button.dataset.breadcrumbIndex);
      if (index >= breadcrumbs.length - 1) return;
      navigateToBreadcrumbIndex(index);
    }));
  }
  const breadcrumbObserver = new MutationObserver(() => {
    if (breadcrumbRenderQueued) return;
    breadcrumbRenderQueued = true;
    queueMicrotask(() => { breadcrumbRenderQueued = false; syncBreadcrumbs(); });
  });
  breadcrumbObserver.observe($('contentPage'), { childList: true });

  document.addEventListener('click', async event => {
    const startHandover = event.target.closest('[data-upkeep-task-handover]');
    const sendHandover = event.target.closest('[data-upkeep-delegate-done]');
    const acceptHandover = event.target.closest('[data-upkeep-accept-task]');
    if (startHandover || sendHandover || acceptHandover) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (startHandover && !(await confirmPopup('Are you sure you want to handover this work?'))) return;
      const taskId = startHandover?.dataset.upkeepTaskHandover || sendHandover?.dataset.upkeepDelegateDone || acceptHandover?.dataset.upkeepAcceptTask;
      const action = startHandover ? 'handover' : sendHandover ? 'delegate' : 'accept';
      const body = sendHandover
        ? { memberName: [...document.querySelectorAll('[data-upkeep-delegate-member]')].find(select => select.dataset.upkeepDelegateMember === taskId)?.value }
        : undefined;
      if (!syncedTaskData) {
        try { syncedTaskData = JSON.parse(localStorage.getItem(`upkeep_tasks_${communityKey()}`) || 'null'); } catch { /* ignore */ }
      }
      const prevTaskSnapshot = syncedTaskData ? JSON.parse(JSON.stringify(syncedTaskData)) : null;
      const targetTask = syncedTaskData?.tasks?.find(item => String(item.id) === String(taskId));
      if (targetTask) {
        if (action === 'handover') {
          targetTask.handoverStatus = 'draft';
          targetTask.handoverBy = currentUser.phone;
          targetTask.handoverByName = currentUser.name;
          targetTask.handoverTo = '';
          targetTask.handoverToName = '';
        } else if (action === 'delegate') {
          targetTask.handoverStatus = 'pending';
          targetTask.handoverBy = currentUser.phone;
          targetTask.handoverByName = currentUser.name;
          targetTask.handoverTo = phoneForName(body?.memberName, communityMembers()) || '';
          targetTask.handoverToName = body?.memberName || '';
        } else {
          targetTask.handoverStatus = null;
          targetTask.handoverBy = '';
          targetTask.handoverByName = '';
          targetTask.handoverTo = '';
          targetTask.handoverToName = '';
          targetTask.to = currentUser.phone;
          const myIdx = (targetTask.seq || []).indexOf(currentUser.phone);
          if (myIdx >= 0) targetTask.turn = myIdx;
        }
        writeTasksToStorage(syncedTaskData);
      }
      if (action === 'accept') {
        activePageRoute = 'mytasks';
        renderSharedList('mytasks');
        toast('Task accepted. It is now your turn.');
      } else if (action === 'handover') {
        activePageRoute = 'delegation';
        renderHandoverTasks('delegation');
        toast('Choose a member to receive this task.');
      } else {
        renderHandoverTasks('delegation');
        toast('Task sent to their Undertaking.');
      }
      taskMutationInFlight++;
      taskSyncEpoch++;
      taskMutationQueue = taskMutationQueue.then(async () => {
        const realTaskId = resolvedTaskIds.get(String(taskId)) || taskId;
        const response = await fetch(apiUrl(`/api/chores/${encodeURIComponent(realTaskId)}/${action}`), {
          method: 'POST', headers: apiHeaders(), ...(body ? { body: JSON.stringify(body) } : {}),
        });
        const state = await response.json();
        if (!response.ok) throw new Error(state.error || 'Could not update this task handover.');
        taskSyncEpoch++;
        if (taskMutationInFlight <= 1) {
          const changed = applyTasksState(state);
          if (changed) {
            const heading = $('contentPage')?.querySelector('h1')?.textContent;
            if (action === 'accept' && heading === 'Your Task') renderSharedList('mytasks');
            else if ((action === 'handover' || action === 'delegate') && heading === 'My Delegation') renderHandoverTasks('delegation');
          }
        }
      }).catch(error => {
        if (prevTaskSnapshot) {
          syncedTaskData = prevTaskSnapshot;
          writeTasksToStorage(prevTaskSnapshot);
        }
        const heading = $('contentPage')?.querySelector('h1')?.textContent;
        if (heading === 'Your Task') renderSharedList('mytasks');
        else if (heading === 'My Delegation') renderHandoverTasks('delegation');
        else if (heading === 'My Undertaking') renderHandoverTasks('undertaking');
        toast(error.message);
      }).finally(() => { taskMutationInFlight = Math.max(0, taskMutationInFlight - 1); });
      return;
    }
    const editTask = event.target.closest('[data-upkeep-edit-task]');
    const deleteTask = event.target.closest('[data-upkeep-delete-task]');
    const saveTask = event.target.closest('[data-upkeep-save-task]');
    const cancelTaskEdit = event.target.closest('[data-upkeep-cancel-task-edit]');
    const editTaskMember = event.target.closest('[data-upkeep-edit-task-member]');
    if (editTask || deleteTask || saveTask || cancelTaskEdit || editTaskMember) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (editTask) {
        const task = syncedTaskData?.tasks.find(item => String(item.id) === String(editTask.dataset.upkeepEditTask));
        if (!task) return toast('Task could not be loaded. Refresh the task list.');
        editingTaskId = String(task.id);
        expandedTaskId = editingTaskId;
        editingTaskName = task.name;
        editingTaskMembers = task.seq.slice();
        renderSharedList('mytasks', 'all');
        return;
      }
      if (editTaskMember) {
        editingTaskName = $('editTaskName')?.value.trim() || editingTaskName;
        const phone = editTaskMember.dataset.upkeepEditTaskMember;
        const index = editingTaskMembers.indexOf(phone);
        if (index >= 0) editingTaskMembers.splice(index, 1);
        else editingTaskMembers.push(phone);
        renderSharedList('mytasks', 'all');
        return;
      }
      if (cancelTaskEdit) {
        editingTaskId = null;
        editingTaskName = '';
        editingTaskMembers = [];
        renderSharedList('mytasks', 'all');
        return;
      }
      try {
        const taskId = deleteTask?.dataset.upkeepDeleteTask || saveTask?.dataset.upkeepSaveTask;
        let response;
        if (deleteTask) {
          if (!(await confirmPopup('Are you sure?'))) return;
          response = await fetch(apiUrl(`/api/chores/${encodeURIComponent(taskId)}`), {
            method: 'DELETE', headers: apiHeaders(),
          });
        } else {
          const name = $('editTaskName')?.value.trim();
          const members = editingTaskMembers.map(phone => communityMembers().find(member => member.phone === phone)?.name).filter(Boolean);
          if (!name) throw new Error('Enter the task name.');
          if (!members.length) throw new Error('Select at least one member.');
          response = await fetch(apiUrl(`/api/chores/${encodeURIComponent(taskId)}`), {
            method: 'PATCH', headers: apiHeaders(), body: JSON.stringify({ name, seq: members }),
          });
        }
        const state = await response.json();
        if (!response.ok) throw new Error(state.error || 'Could not update this task.');
        applyTasksState(state);
        editingTaskId = null;
        editingTaskName = '';
        editingTaskMembers = [];
        renderSharedList('mytasks', 'all');
        toast(deleteTask ? 'Task deleted' : 'Task updated');
      } catch (error) {
        toast(error.message);
      }
      return;
    }
    const toggleBill = event.target.closest('[data-upkeep-toggle-bill]');
    if (toggleBill) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const billId = toggleBill.dataset.upkeepToggleBill;
      expandedBillId = String(expandedBillId) === String(billId) ? null : billId;
      renderSharedList('bills', 'all');
      return;
    }
    const addBill = event.target.closest('[data-upkeep-add-bill]');
    if (addBill) {
      event.preventDefault();
      event.stopImmediatePropagation();
      billAddReturnView = $('contentPage')?.querySelector('h1')?.textContent === 'Bill Sharing' ? 'all' : 'mine';
      if (activePageRoute !== 'bill') pageBackStack.push({ page: activePageRoute });
      activePageRoute = 'bill';
      editingBillId = null;
      previousFeatureRenderer('bill');
      return;
    }
    const billsManagementTab = event.target.closest('#contentPage [data-tab="all"], #contentPage [data-tab="history"]');
    if (billsManagementTab && currentUser && ['Bill Sharing', 'Bills History'].includes($('contentPage')?.querySelector('h1')?.textContent)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      billHistoryReturnView = 'all';
      renderSharedList('bills', billsManagementTab.dataset.tab);
      return;
    }
    const rebillBill = event.target.closest('[data-upkeep-rebill-bill]');
    if (rebillBill) {
      event.preventDefault();
      event.stopImmediatePropagation();
      rebillBill.disabled = true;
      rebillBill.textContent = 'Starting...';
      try {
        const billId = await resolveRemoteBillId(rebillBill.dataset.upkeepRebillBill);
        const response = await fetch(apiUrl(`/api/bills/${encodeURIComponent(billId)}/next-cycle`), {
          method: 'POST', headers: apiHeaders(),
        });
        const state = await response.json();
        if (!response.ok) throw new Error(state.error || 'Could not rebill this bill.');
        applyBillsState(state);
        renderSharedList('bills', 'all');
        toast('Shared bill sent to everyone again');
      } catch (error) {
        toast(error.message);
        rebillBill.disabled = false;
        rebillBill.textContent = 'Rebill';
      }
      return;
    }
    const editBill = event.target.closest('[data-upkeep-edit-bill]');
    const editBillMember = event.target.closest('[data-upkeep-edit-bill-member]');
    const deleteBill = event.target.closest('[data-upkeep-delete-bill]');
    const saveBill = event.target.closest('[data-upkeep-save-edit]');
    const cancelBillEdit = event.target.closest('[data-upkeep-cancel-edit]');
    if (editBill || editBillMember || deleteBill || saveBill || cancelBillEdit) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (cancelBillEdit) {
        editingBillId = null;
        editingBillMembers = [];
        renderSharedList('bills', 'all');
        return;
      }
      if (editBill) {
        const bill = (syncedBillData?.bills || []).find(b => String(b.id) === String(editBill.dataset.upkeepEditBill));
        editingBillId = editBill.dataset.upkeepEditBill;
        expandedBillId = editingBillId;
        editingBillName = bill?.name || '';
        editingBillAmount = bill ? String(bill.total) : '';
        editingBillType = bill?.type === 'individual' ? 'ind' : 'sh';
        editingBillMembers = (bill?.members || []).slice();
        renderSharedList('bills', 'all');
        return;
      }
      if (editBillMember) {
        editingBillName = $('editBillName')?.value ?? editingBillName;
        editingBillAmount = $('editBillAmount')?.value ?? editingBillAmount;
        editingBillType = $('editBillType')?.value || editingBillType;
        const phone = editBillMember.dataset.upkeepEditBillMember;
        const idx = editingBillMembers.indexOf(phone);
        if (idx >= 0) editingBillMembers.splice(idx, 1);
        else editingBillMembers.push(phone);
        renderSharedList('bills', 'all');
        return;
      }
      const localBillId = deleteBill?.dataset.upkeepDeleteBill || saveBill?.dataset.upkeepSaveEdit;
      if (deleteBill && !(await confirmPopup('Are you sure?'))) return;
      try {
        const billId = resolvedBillIds.get(String(localBillId)) || await resolveRemoteBillId(localBillId);
        let response;
        if (deleteBill) {
          response = await fetch(apiUrl(`/api/bills/${encodeURIComponent(billId)}`), { method: 'DELETE', headers: apiHeaders() });
        } else {
          const title = $('editBillName').value.trim();
          const amount = Number($('editBillAmount').value);
          const type = $('editBillType').value;
          const members = editingBillMembers.map(phone => communityMembers().find(member => member.phone === phone)?.name).filter(Boolean);
          if (!title || !(amount > 0)) throw new Error('Enter a bill name and positive amount.');
          if (!members.length) throw new Error('Select at least one member.');
          response = await fetch(apiUrl(`/api/bills/${encodeURIComponent(billId)}`), {
            method: 'PATCH', headers: apiHeaders(),
            body: JSON.stringify({ title, amount, type, seq: members, sh: members }),
          });
        }
        const state = await response.json();
        if (!response.ok) throw new Error(state.error || 'Could not update this bill.');
        editingBillId = null;
        editingBillMembers = [];
        applyBillsState(state);
        renderSharedList('bills', 'all');
      } catch (error) {
        toast(error.message);
        if (error.message.includes('no longer on the server')) {
          editingBillId = null;
          renderSharedList('bills', 'all');
        }
      }
      return;
    }
    const payBill = event.target.closest('[data-upkeep-pay-bill]');
    const completeTask = event.target.closest('[data-upkeep-complete-task]');
    if (payBill || completeTask) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const confirmed = await confirmPopup(payBill ? 'Are you sure?' : 'Are you complete your work?');
      if (!confirmed) return;
      const button = payBill || completeTask;
      const targetId = payBill ? button.dataset.upkeepPayBill : button.dataset.upkeepCompleteTask;
      const endpoint = payBill
        ? apiUrl(`/api/bills/${encodeURIComponent(targetId)}/pay`)
        : apiUrl(`/api/chores/${encodeURIComponent(targetId)}/complete`);
      if (payBill) {
        if (!syncedBillData) {
          try { syncedBillData = JSON.parse(localStorage.getItem(`upkeep_bills_${communityKey()}`) || 'null'); } catch { /* ignore */ }
        }
        const prevBillSnapshot = syncedBillData ? JSON.parse(JSON.stringify(syncedBillData)) : null;
        const targetBill = syncedBillData?.bills?.find(item => String(item.id) === String(targetId));
        if (targetBill) {
          if (targetBill.type === 'shared') {
            targetBill.paid = { ...(targetBill.paid || {}), [currentUser.phone]: true };
            const allPaid = (targetBill.members || []).every(p => targetBill.paid[p]);
            if (allPaid) {
              syncedBillData.history = [{ id: `temp-${Date.now()}`, name: targetBill.name, amount: targetBill.total, who: currentUser.name, type: 'shared', at: Date.now(), members: targetBill.members, names: targetBill.names, paid: targetBill.paid }, ...(syncedBillData.history || [])];
              syncedBillData.bills = syncedBillData.bills.filter(b => String(b.id) !== String(targetId));
            }
          } else {
            syncedBillData.history = [{ id: `temp-${Date.now()}`, name: targetBill.name, amount: targetBill.total, who: currentUser.name, type: 'individual', at: Date.now() }, ...(syncedBillData.history || [])];
            targetBill.turn = (Number(targetBill.turn || 0) + 1) % Math.max(1, (targetBill.members || []).length);
          }
          writeBillsToStorage(syncedBillData);
        }
        renderSharedList('bills');
        toast('Payment done');
        billMutationInFlight++;
        billSyncEpoch++;
        const optimisticBillSig = JSON.stringify((syncedBillData?.bills || []).map(b => [b.name, b.turn, Object.keys(b.paid || {}).filter(k => b.paid[k])]));
        billMutationQueue = billMutationQueue.then(async () => {
          const realBillId = resolvedBillIds.get(String(targetId)) || targetId;
          const response = await fetch(apiUrl(`/api/bills/${encodeURIComponent(realBillId)}/pay`), { method: 'POST', headers: apiHeaders() });
          const state = await response.json();
          if (!response.ok) throw new Error(state.error || 'Could not save this update.');
          billSyncEpoch++;
          if (billMutationInFlight <= 1) {
            applyBillsState(state);
            const serverBillSig = JSON.stringify((syncedBillData?.bills || []).map(b => [b.name, b.turn, Object.keys(b.paid || {}).filter(k => b.paid[k])]));
            if (optimisticBillSig !== serverBillSig && $('contentPage')?.querySelector('h1')?.textContent === 'Your Bills') {
              renderSharedList('bills');
            }
          }
        }).catch(error => {
          if (prevBillSnapshot) {
            syncedBillData = prevBillSnapshot;
            writeBillsToStorage(prevBillSnapshot);
          }
          if ($('contentPage')?.querySelector('h1')?.textContent === 'Your Bills') renderSharedList('bills');
          toast(error.message);
        }).finally(() => { billMutationInFlight = Math.max(0, billMutationInFlight - 1); });
      } else {
        if (!syncedTaskData) {
          try { syncedTaskData = JSON.parse(localStorage.getItem(`upkeep_tasks_${communityKey()}`) || 'null'); } catch { /* ignore */ }
        }
        const prevTaskSnapshot = syncedTaskData ? JSON.parse(JSON.stringify(syncedTaskData)) : null;
        const targetTask = syncedTaskData?.tasks?.find(item => String(item.id) === String(targetId));
        if (targetTask) {
          syncedTaskData.history = [{ id: `temp-${Date.now()}`, name: targetTask.name, who: currentUser.name, for: targetTask.to ? (targetTask.names?.[targetTask.to] || '') : '', at: Date.now() }, ...(syncedTaskData.history || [])];
          targetTask.turn = (Number(targetTask.turn || 0) + 1) % Math.max(1, (targetTask.seq || []).length);
          targetTask.to = null;
          targetTask.handoverStatus = null;
          targetTask.handoverBy = '';
          targetTask.handoverTo = '';
          targetTask.last = { by: currentUser.name, t: Date.now() };
          writeTasksToStorage(syncedTaskData);
        }
        renderSharedList('mytasks');
        toast('Work completed');
        taskMutationInFlight++;
        taskSyncEpoch++;
        const optimisticTaskSig = JSON.stringify((syncedTaskData?.tasks || []).map(t => [t.id, t.turn, t.handoverStatus, t.to]));
        taskMutationQueue = taskMutationQueue.then(async () => {
          const realTaskId = resolvedTaskIds.get(String(targetId)) || targetId;
          const response = await fetch(apiUrl(`/api/chores/${encodeURIComponent(realTaskId)}/complete`), { method: 'POST', headers: apiHeaders() });
          const state = await response.json();
          if (!response.ok) throw new Error(state.error || 'Could not save this update.');
          taskSyncEpoch++;
          if (taskMutationInFlight <= 1) {
            applyTasksState(state);
            const serverTaskSig = JSON.stringify((syncedTaskData?.tasks || []).map(t => [t.id, t.turn, t.handoverStatus, t.to]));
            if (optimisticTaskSig !== serverTaskSig && $('contentPage')?.querySelector('h1')?.textContent === 'Your Task') {
              renderSharedList('mytasks');
            }
          }
        }).catch(error => {
          if (prevTaskSnapshot) {
            syncedTaskData = prevTaskSnapshot;
            writeTasksToStorage(prevTaskSnapshot);
          }
          if ($('contentPage')?.querySelector('h1')?.textContent === 'Your Task') renderSharedList('mytasks');
          toast(error.message);
        }).finally(() => { taskMutationInFlight = Math.max(0, taskMutationInFlight - 1); });
      }
      return;
    }
    const submitBill = event.target.closest('#bsSubmit');
    const submitTask = event.target.closest('#tkSubmit');
    if (!submitBill && !submitTask) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const isBill = Boolean(submitBill);
    const billType = isBill && document.querySelector('#contentPage [data-type].active')?.dataset.type === 'shared' ? 'sh' : 'ind';
    const returnBillView = isBill ? (billAddReturnView || (activePageRoute === 'bill' ? 'all' : 'mine')) : 'mine';
    const name = $(isBill ? 'bsName' : 'tkName')?.value.trim();
    if (!name) return toast(isBill ? 'Enter the bill name' : 'Enter the task name');
    const members = communityMembers();
    let selectedButtons = [...document.querySelectorAll('#contentPage [data-m].on')];
    if (!isBill || billType === 'ind') selectedButtons = selectedButtons.slice().sort((a, b) => {
      const order = button => Number(button.textContent.trim().match(/^(\d+)\./)?.[1] || Number.MAX_SAFE_INTEGER);
      return order(a) - order(b);
    });
    const selectedPhones = selectedButtons.map(button => button.dataset.m);
    const selectedNames = selectedPhones.map(phone => members.find(member => member.phone === phone)?.name).filter(Boolean);
    if (!selectedNames.length) return toast('Select at least one member');

    const body = isBill
      ? {
          title: name,
          amount: Number($('bsTotal')?.value),
          type: billType,
          sh: selectedNames,
          seq: selectedNames,
          turn: selectedNames[0],
        }
      : { name, type: 'ind', turn: selectedNames[0], seq: selectedNames };
    if (isBill && !(body.amount > 0)) return toast('Enter the total amount');

    const namesMap = Object.fromEntries(selectedPhones.map((p, idx) => [p, selectedNames[idx]]));
    if (isBill) {
      const prevBillSnapshot = syncedBillData ? JSON.parse(JSON.stringify(syncedBillData)) : null;
      const tempBill = {
        id: `temp-${Date.now()}`,
        name: body.title,
        total: body.amount,
        type: billType === 'sh' ? 'shared' : 'individual',
        members: selectedPhones,
        names: namesMap,
        paid: Object.fromEntries(selectedPhones.map(p => [p, false])),
        turn: 0,
        createdByName: currentUser.name,
        at: Date.now(),
      };
      syncedBillData = { bills: [tempBill, ...(syncedBillData?.bills || [])], history: syncedBillData?.history || [] };
      writeBillsToStorage(syncedBillData);
      if (returnBillView === 'all') activePageRoute = 'bill';
      else {
        if (pageBackStack[pageBackStack.length - 1]?.page === 'bills') pageBackStack.pop();
        activePageRoute = 'bills';
      }
      renderSharedList('bills', returnBillView);
      billAddReturnView = null;
      toast('Bill added for the community');
      billMutationInFlight++;
      billSyncEpoch++;
      billMutationQueue = billMutationQueue.then(async () => {
        const beforeIds = new Set((syncedBillData?.bills || []).map(b => String(b.id)));
        const response = await fetch(apiUrl('/api/bills'), { method: 'POST', headers: apiHeaders(), body: JSON.stringify(body) });
        const state = await response.json();
        if (!response.ok) throw new Error(state.error || 'Could not save this item.');
        billSyncEpoch++;
        const createdBill = (state.bills || []).find(b => !beforeIds.has(String(b.id)) && b.t === body.title);
        if (createdBill) resolvedBillIds.set(String(tempBill.id), String(createdBill.id));
        if (billMutationInFlight <= 1) {
          applyBillsState(state);
          const h = $('contentPage')?.querySelector('h1')?.textContent;
          if (h === 'Bill Sharing' || h === 'Your Bills') renderSharedList('bills', returnBillView);
        }
      }).catch(error => {
        if (prevBillSnapshot) {
          syncedBillData = prevBillSnapshot;
          writeBillsToStorage(prevBillSnapshot);
        }
        const h = $('contentPage')?.querySelector('h1')?.textContent;
        if (h === 'Bill Sharing' || h === 'Your Bills') renderSharedList('bills', returnBillView);
        toast(error.message);
      }).finally(() => { billMutationInFlight = Math.max(0, billMutationInFlight - 1); });
    } else {
      const prevTaskSnapshot = syncedTaskData ? JSON.parse(JSON.stringify(syncedTaskData)) : null;
      const tempTask = {
        id: `temp-${Date.now()}`,
        name: body.name,
        seq: selectedPhones,
        names: namesMap,
        turn: 0,
        to: null,
        handoverStatus: null,
        createdByName: currentUser.name,
        last: null,
      };
      syncedTaskData = { tasks: [tempTask, ...(syncedTaskData?.tasks || [])], history: syncedTaskData?.history || [] };
      writeTasksToStorage(syncedTaskData);
      activePageRoute = 'tasks';
      editingTaskId = null;
      renderSharedList('mytasks', 'all');
      toast('Task added for the community');
      taskMutationInFlight++;
      taskSyncEpoch++;
      taskMutationQueue = taskMutationQueue.then(async () => {
        const beforeIds = new Set((syncedTaskData?.tasks || []).map(t => String(t.id)));
        const response = await fetch(apiUrl('/api/chores'), { method: 'POST', headers: apiHeaders(), body: JSON.stringify(body) });
        const state = await response.json();
        if (!response.ok) throw new Error(state.error || 'Could not save this item.');
        taskSyncEpoch++;
        const createdTask = (state.chores || []).find(t => !beforeIds.has(String(t.id)) && t.n === body.name);
        if (createdTask) resolvedTaskIds.set(String(tempTask.id), String(createdTask.id));
        if (taskMutationInFlight <= 1) {
          applyTasksState(state);
          const h = $('contentPage')?.querySelector('h1')?.textContent;
          if (h === 'Task Manage' || h === 'Your Task') renderSharedList('mytasks', h === 'Task Manage' ? 'all' : 'mine');
        }
      }).catch(error => {
        if (prevTaskSnapshot) {
          syncedTaskData = prevTaskSnapshot;
          writeTasksToStorage(prevTaskSnapshot);
        }
        const h = $('contentPage')?.querySelector('h1')?.textContent;
        if (h === 'Task Manage' || h === 'Your Task') renderSharedList('mytasks', h === 'Task Manage' ? 'all' : 'mine');
        toast(error.message);
      }).finally(() => { taskMutationInFlight = Math.max(0, taskMutationInFlight - 1); });
    }
  }, true);

  let lastNotificationMessages = null;
  async function pollNotifications() {
    const token = apiToken();
    if (!token || !currentUser) return;
    try {
      const response = await fetch(apiUrl('/api/notifications'), { headers: { Authorization: `Bearer ${token}` } });
      const result = await response.json();
      if (!response.ok) return;
      const messages = result.notifications || [];
      if (lastNotificationMessages) {
        const previous = new Set(lastNotificationMessages);
        messages.filter(message => !previous.has(message)).forEach(message => {
          notify('Community update', message);
        });
      }
      lastNotificationMessages = messages;
    } catch (error) {
      console.error('Could not refresh community notifications:', error);
    }
  }

  const requestPhoneNotificationPermission = () => window.parent !== window && typeof window.parent.UPKEEP_REQUEST_NOTIFICATION_PERMISSION === 'function'
    ? window.parent.UPKEEP_REQUEST_NOTIFICATION_PERMISSION()
    : Notification.requestPermission();
  async function enablePhoneNotifications(button, permissionPromise = null) {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      if (button) button.textContent = 'Phone notifications unavailable';
      return;
    }
    try {
      const permission = permissionPromise ? await permissionPromise : await requestPhoneNotificationPermission();
      if (permission !== 'granted') {
        if (button) button.textContent = 'Phone notifications not enabled';
        return;
      }
      const keyResponse = await fetch(apiUrl('/api/push/vapid-public-key'));
      const keyResult = await keyResponse.json();
      if (!keyResponse.ok || !keyResult.publicKey) throw new Error('Push notifications are not configured on the server.');
      const registration = await navigator.serviceWorker.register('/sw-push.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const encodedKey = keyResult.publicKey.replace(/-/g, '+').replace(/_/g, '/');
      const applicationServerKey = Uint8Array.from(atob(encodedKey.padEnd(Math.ceil(encodedKey.length / 4) * 4, '=')), char => char.charCodeAt(0));
      let subscription = await registration.pushManager.getSubscription();
      const oldKeyValue = subscription?.options?.applicationServerKey;
      const oldKey = oldKeyValue ? new Uint8Array(oldKeyValue) : null;
      if (subscription && oldKey && (oldKey.length !== applicationServerKey.length || oldKey.some((value, index) => value !== applicationServerKey[index]))) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ||= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      const response = await fetch(apiUrl('/api/push/subscribe'), {
        method: 'POST', headers: apiHeaders(), body: JSON.stringify(subscription),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not enable phone alerts.');
      if (button) button.textContent = 'Phone notifications enabled';
    } catch (error) {
      if (button) button.textContent = error.message;
      else console.error('Could not enable phone notifications:', error);
    }
  }

  const notificationSubhead = document.querySelector('#notificationOverlay .notification-subhead');
  let pushButton = null;
  if (notificationSubhead) {
    pushButton = document.createElement('button');
    pushButton.type = 'button';
    pushButton.textContent = 'Enable phone notifications';
    pushButton.addEventListener('click', () => enablePhoneNotifications(pushButton));
    notificationSubhead.append(pushButton);
  }
  let pendingNotificationPermission = null;
  setInterval(() => {
    syncSharedManagement().catch(error => console.error('Could not sync bills/tasks:', error));
    pollNotifications();
  }, 3000);
  setInterval(syncVisibleTaskPage, 2500);
  setInterval(refreshVisibleMealHandover, 2500);
  setInterval(refreshVisibleReportPage, 5000);
  setInterval(refreshVisibleRulesPage, 5000);

  // Keep the first screen to PG/Mess selection and Login. Move the name field
  // under the token input and show it only when Create Token is selected.
  const tokenLine = $('token').closest('.token-line');
  tokenLine.parentElement.insertBefore(nameField, tokenLine.nextElementSibling);
  nameField.style.display = 'none';

  const startButton = $('startLogin').cloneNode(true);
  $('startLogin').replaceWith(startButton);
  startButton.addEventListener('click', () => {
    if ('Notification' in window && Notification.permission === 'default') {
      pendingNotificationPermission = requestPhoneNotificationPermission();
    }
    currentCommunity = '';
    $('loginForm').reset();
    nameField.style.display = 'none';
    $('generatedArea').style.display = 'none';
    $('loginStatus').className = 'status';
    $('communityHeading').textContent = roomType();
    const button = $('createToken');
    button.disabled = false;
    button.textContent = 'Create Token';
    showScreen('loginScreen');
  });

  const createButton = $('createToken').cloneNode(true);
  $('createToken').replaceWith(createButton);
  createButton.addEventListener('click', async () => {
    if (nameField.style.display === 'none') {
      $('tokenError').classList.remove('show');
      $('token').classList.remove('invalid');
      typeLabel.textContent = `ENTER NAME OF ${selectedType === 'MESS' ? 'MESS' : 'PG'}`;
      $('communityError').classList.remove('show');
      communityNameInput.classList.remove('invalid');
      nameField.style.display = 'block';
      $('communityName').focus();
      return;
    }
    const name = $('communityName').value.trim();
    if (!name) {
      $('communityError').classList.add('show');
      $('communityName').classList.add('invalid');
      $('communityName').focus();
      return;
    }
    createButton.disabled = true;
    try {
      const response = await fetch(apiUrl('/api/auth/rooms'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomType: roomType(), name }),
      });
      const result = await readApiJson(response);
      if (!response.ok || !result.token) throw new Error(result.error || 'Could not create a shared token.');
      const db = readDb();
      const key = keyFor(selectedType, name);
      let community = db.communities.find(item => item.key === key);
      if (!community) {
        community = { key, type: selectedType, name, token: null, admin: null, members: [], owner: {}, createdAt: Date.now() };
        db.communities.push(community);
      }
      // Replace any earlier browser-only token with the database-backed token.
      community.token = result.token;
      writeDb(db);
      currentCommunity = name;
      $('communityHeading').textContent = `${roomType()} - ${name}`;
      $('generatedToken').value = result.token;
      $('token').value = result.token;
      $('generatedArea').style.display = 'block';
      $('tokenError').classList.remove('show');
      $('token').classList.remove('invalid');
      $('loginStatus').className = 'status';
      createButton.textContent = 'Token Created';
    } catch (error) {
      $('loginStatus').textContent = error.message;
      $('loginStatus').className = 'status show';
      createButton.disabled = false;
    }
  });

  $('loginForm').addEventListener('submit', async event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    const name = $('memberName').value.trim();
    const phone = $('phone').value.trim();
    const token = $('token').value.trim().toUpperCase();
    const badName = !name;
    const badPhone = !/^\d{10}$/.test(phone);
    const badToken = !token;
    $('nameError').classList.toggle('show', badName);
    $('phoneError').classList.toggle('show', badPhone);
    $('tokenError').classList.toggle('show', badToken);
    $('memberName').classList.toggle('invalid', badName);
    $('phone').classList.toggle('invalid', badPhone);
    $('token').classList.toggle('invalid', badToken);
    $('loginStatus').className = 'status';
    if (badName || badPhone || badToken) return;

    // Notification permission must be requested from a user action. Start it
    // directly from the Login tap, then save the push subscription after auth.
    const permissionPromise = pendingNotificationPermission || ('Notification' in window && Notification.permission === 'default'
      ? requestPhoneNotificationPermission()
      : Promise.resolve('Notification' in window ? Notification.permission : 'unsupported'));
    pendingNotificationPermission = null;

    const loginButton = $('loginForm').querySelector('button[type="submit"]');
    const originalLoginText = loginButton.textContent;
    loginButton.disabled = true;
    loginButton.textContent = 'Logging in...';
    try {
      const response = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomType: roomType(), memberName: name, contact: phone, token, isCreator: false }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not log in. Check the PG/Mess choice and shared token.');
      const room = result.state.room;
      const db = readDb();
      const key = keyFor(selectedType, room.name);
      let community = db.communities.find(item => item.key === key);
      if (!community) {
        community = { key, type: selectedType, name: room.name, token: room.token, admin: null, members: [], owner: {}, createdAt: Date.now() };
        db.communities.push(community);
      }
      community.token = room.token;
      community.location = room.address || '';
      community.owner = room.ownerDetails || community.owner || {};
      community.admin = {
        name: room.admin || name,
        phone: result.state.members.find(member => member.name === room.admin)?.contact || phone,
      };
      community.members = result.state.members.map(member => ({
        name: member.name,
        phone: member.contact || '',
        role: member.name === room.admin ? 'Admin' : 'Member',
        profile: { contact: member.contact || '', whatsapp: member.wa || '', email: member.email || '', address: member.address || '' },
      }));
      writeDb(db);
      selectedType = room.type === 'Mess' ? 'MESS' : 'PG';
      currentCommunity = room.name;
      const currentMember = community.members.find(member => member.phone === phone);
      currentUser = { name: result.memberName || currentMember?.name || name, phone, role: currentMember?.role || 'Member' };
      localStorage.setItem('upkeep_api_session_v1', result.sessionToken);
      localStorage.setItem('upkeep_session_resume_v1', JSON.stringify({ type: selectedType, community: currentCommunity, phone, name, role: currentUser.role, page: 'home' }));
      enterApp();
      permissionPromise.then(permission => {
        if (permission === 'granted') enablePhoneNotifications(pushButton).catch(() => {});
      });
    } catch (error) {
      const tokenProblem = /token|pg\/mess selection/i.test(error.message);
      $('tokenError').classList.toggle('show', tokenProblem);
      $('token').classList.toggle('invalid', tokenProblem);
      $('loginStatus').textContent = error.message;
      $('loginStatus').className = 'status show';
    } finally {
      loginButton.disabled = false;
      loginButton.textContent = originalLoginText;
    }
  }, true);

  $('logoutButton').addEventListener('click', async event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!(await confirmPopup('Are you sure?'))) return;
    const apiToken = localStorage.getItem('upkeep_api_session_v1');
    if (apiToken) {
      fetch(apiUrl('/api/auth/logout'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiToken}` },
      }).catch(error => console.error('Could not leave community:', error));
    }
    localStorage.removeItem('upkeep_session_resume_v1');
    localStorage.removeItem('upkeep_api_session_v1');
    if (currentUser?.name) notify('Member logged out', `${currentUser.name} logged out`);
    currentUser = null;
    currentCommunity = '';
    $('appScreen').style.display = 'none';
    $('floatingChat').style.display = 'none';
    showScreen('startScreen');
    $('communityName').value = '';
    closeDrawer();
  }, true);

  renderMembers = function () {
    const db = readDb();
    const key = keyFor(selectedType, currentCommunity);
    const community = db.communities.find(item => item.key === key);
    let members = community?.members || [];
    const renderMemberCards = listItems => {
      const canDeleteMembers = currentUser?.role === 'Admin';
      return listItems.length
        ? listItems.map(member => {
          const isAdmin = member.role === 'Admin';
          const deleteBtn = (canDeleteMembers && !isAdmin && member.id)
            ? `<button type="button" class="secondary" data-delete-member="${attr(String(member.id))}" aria-label="Delete member" style="height:34px;padding:0 9px;display:inline-grid;place-items:center;flex:0 0 auto">${ICON_DELETE}</button>`
            : '';
          return `<div class="member"><div class="member-avatar">${escapeHtml((member.name || 'U').charAt(0).toUpperCase())}</div><div class="member-info"><div class="member-name">${escapeHtml(member.name)}</div><div class="member-meta">${escapeHtml(member.phone || '')}</div></div><span class="member-role">${isAdmin ? 'ADMIN' : 'MEMBER'}</span>${deleteBtn}</div>`;
        }).join('')
        : '<div class="empty-note">No members have joined yet.</div>';
    };
    const applyMemberResponse = result => {
      const nextMembers = result.map(member => ({
        id: member.id,
        name: member.name,
        phone: member.contact || '',
        role: typeof member.isAdmin === 'boolean' ? (member.isAdmin ? 'Admin' : 'Member') : (member.name === community?.admin?.name ? 'Admin' : 'Member'),
        profile: { contact: member.contact || '', whatsapp: member.wa || '', email: member.email || '', address: member.address || '' },
      }));
      const nextAdmin = nextMembers.find(m => m.role === 'Admin');
      if (community) {
        if (nextAdmin) community.admin = { name: nextAdmin.name, phone: nextAdmin.phone };
        community.members = nextMembers;
        writeDb(db);
      }
      if (currentUser && nextAdmin) {
        const amIAdmin = currentUser.phone === nextAdmin.phone || currentUser.name === nextAdmin.name;
        currentUser.role = amIAdmin ? 'Admin' : 'Member';
        if ($('adminBadge')) $('adminBadge').style.display = amIAdmin ? 'inline-block' : 'none';
      }
      members = nextMembers;
      const list = $('liveMemberList');
      const count = $('liveMemberCount');
      if (count) count.textContent = String(members.length);
      if (list) list.innerHTML = renderMemberCards(members);
    };
    const memberTitle = selectedType === 'MESS' ? 'Mess Members' : 'PG Members';
    const memberTypeLabel = selectedType === 'MESS' ? 'Mess' : 'PG';
    pageShell(memberTitle, `All registered members of ${escapeHtml(currentCommunity)}.`, `
      <div class="card"><div class="card-title">Number of Members</div><div class="member-count" id="liveMemberCount">${members.length}</div><div class="page-sub" style="margin:4px 0 0">Registered accounts in this ${memberTypeLabel}</div></div>
      <div class="card"><div class="card-title">Member Details</div><div class="member-list" id="liveMemberList">${renderMemberCards(members)}</div></div>`);

    $('liveMemberList')?.addEventListener('click', async event => {
      const deleteBtn = event.target.closest('[data-delete-member]');
      if (!deleteBtn || currentUser?.role !== 'Admin') return;
      const memberId = deleteBtn.getAttribute('data-delete-member');
      if (!memberId || !(await confirmPopup('Are you sure?'))) return;
      deleteBtn.disabled = true;
      try {
        const token = localStorage.getItem('upkeep_api_session_v1');
        const response = await fetch(apiUrl(`/api/members/${encodeURIComponent(memberId)}`), {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not remove member.');
        if (Array.isArray(result.members)) {
          const refreshed = await fetch(apiUrl('/api/members'), { headers: { Authorization: `Bearer ${token}` } });
          if (refreshed.ok) applyMemberResponse(await refreshed.json());
        }
        toast('Member removed.');
      } catch (error) {
        toast(error.message || 'Could not remove member.');
        deleteBtn.disabled = false;
      }
    });

    const apiToken = localStorage.getItem('upkeep_api_session_v1');
    if (!apiToken) return;
    fetch(apiUrl('/api/members'), { headers: { Authorization: `Bearer ${apiToken}` } })
      .then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not refresh members.');
        applyMemberResponse(result);
      })
      .catch(error => console.error('Could not refresh members:', error));

    if (memberRefreshTimer) clearInterval(memberRefreshTimer);
    memberRefreshTimer = setInterval(async () => {
      const list = $('liveMemberList');
      if (!list) {
        clearInterval(memberRefreshTimer);
        memberRefreshTimer = null;
        return;
      }
      try {
        const response = await fetch(apiUrl('/api/members'), { headers: { Authorization: `Bearer ${apiToken}` } });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not refresh members.');
        applyMemberResponse(result);
      } catch (error) {
        console.error('Could not refresh members:', error);
      }
    }, 5000);
  };

  let savedSession = null;
  try { savedSession = JSON.parse(localStorage.getItem('upkeep_session_resume_v1') || 'null'); }
  catch { localStorage.removeItem('upkeep_session_resume_v1'); }
  if (savedSession?.phone && savedSession?.community) {
    let enteredFromCache = false;
    selectedType = savedSession.type === 'MESS' ? 'MESS' : 'PG';
    currentCommunity = savedSession.community;
    const cachedCommunity = readDb().communities.find(item => item.key === keyFor(selectedType, currentCommunity));
    const cachedMember = cachedCommunity?.members.find(item => item.phone === savedSession.phone);
    if (cachedMember) {
      currentUser = { name: cachedMember.name, phone: cachedMember.phone, role: cachedMember.role };
      enterApp();
      enteredFromCache = true;
      document.body.classList.remove('upkeep-booting');
      clearTimeout(window.upkeepBootFallback);
    }
    (async () => {
      selectedType = savedSession.type === 'MESS' ? 'MESS' : 'PG';
      currentCommunity = savedSession.community;
      let roomState = null;
      let shouldReauthenticate = !apiToken();
      if (apiToken()) {
        try {
          const response = await fetch(apiUrl('/api/rooms/current'), { headers: { Authorization: `Bearer ${apiToken()}` } });
          if (response.ok) roomState = await response.json();
          else if (response.status === 401) shouldReauthenticate = true;
        } catch (error) {
          console.warn('Could not restore the saved UpKeep session from the server:', error);
        }
      }
      if (!roomState?.room && shouldReauthenticate && cachedCommunity?.token) {
        try {
          const response = await fetch(apiUrl('/api/auth/login'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ roomType: savedSession.type === 'MESS' ? 'Mess' : 'PG', memberName: savedSession.name || cachedMember?.name, contact: savedSession.phone, token: cachedCommunity.token, isCreator: false }),
          });
          const result = await response.json();
          if (response.ok && result.sessionToken) {
            localStorage.setItem('upkeep_api_session_v1', result.sessionToken);
            roomState = result.state;
          } else {
            localStorage.removeItem('upkeep_api_session_v1');
            localStorage.removeItem('upkeep_session_resume_v1');
            currentUser = null;
            currentCommunity = '';
            $('appScreen').style.display = 'none';
            $('floatingChat').style.display = 'none';
            showScreen('startScreen');
            return;
          }
        } catch (error) {
          console.warn('Could not refresh the saved UpKeep session:', error);
        }
      }

      if (roomState?.room) {
        const room = roomState.room;
        selectedType = room.type === 'Mess' ? 'MESS' : 'PG';
        currentCommunity = room.name;
        const member = roomState.members.find(item => item.contact === savedSession.phone) ||
          roomState.members.find(item => item.name === savedSession.name);
        if (!member) return;
        const db = readDb();
        const key = keyFor(selectedType, currentCommunity);
        let community = db.communities.find(item => item.key === key);
        if (!community) {
          community = { key, type: selectedType, name: currentCommunity, token: room.token, admin: null, members: [], owner: {}, createdAt: Date.now() };
          db.communities.push(community);
        }
        community.token = room.token;
        community.location = room.address || '';
        community.owner = room.ownerDetails || community.owner || {};
        community.admin = { name: room.admin || '', phone: roomState.members.find(item => item.name === room.admin)?.contact || '' };
        community.members = roomState.members.map(item => ({
          name: item.name,
          phone: item.contact || '',
          role: item.name === room.admin ? 'Admin' : 'Member',
          profile: { contact: item.contact || '', whatsapp: item.wa || '', email: item.email || '', address: item.address || '' },
        }));
        writeDb(db);
        currentUser = { name: member.name, phone: member.contact || savedSession.phone, role: member.name === room.admin ? 'Admin' : 'Member' };
      } else {
        const community = readDb().communities.find(item => item.key === keyFor(selectedType, currentCommunity));
        const member = community?.members.find(item => item.phone === savedSession.phone);
        if (!member) return;
        currentUser = { name: member.name, phone: member.phone, role: member.role };
      }

      localStorage.setItem('upkeep_session_resume_v1', JSON.stringify({
        type: selectedType, community: currentCommunity, phone: currentUser.phone, name: currentUser.name, role: currentUser.role, page: 'home',
      }));
      if (!enteredFromCache) enterApp();
      else {
        $('drawerUserName').textContent = currentUser.name;
        $('adminBadge').style.display = currentUser.role === 'Admin' ? 'inline-block' : 'none';
      }
      if ('Notification' in window && Notification.permission === 'granted') {
        enablePhoneNotifications(pushButton).catch(() => {});
      }
    })().catch(error => console.error('Could not restore the UpKeep session:', error)).finally(() => {
      document.body.classList.remove('upkeep-booting');
      clearTimeout(window.upkeepBootFallback);
    });
  } else {
    document.body.classList.remove('upkeep-booting');
    clearTimeout(window.upkeepBootFallback);
  }

  // Persist community chat on the API so every signed-in room member sees the
  // same conversation, regardless of device or browser storage.
  let chatPollTimer = null;
  let typingStopTimer = null;
  let typingSentAt = 0;
  let chatLoadInProgress = false;
  let lastChatMessageId = '';
  let editingChatMessage = null;
  const selectedChatMessageIds = new Set();
  let latestChatMessages = [];
  let latestChatPayload = null;
  let chatLongPressTimer = null;
  let chatLongPressMoved = false;
  let chatLongPressTriggered = false;
  let chatLongPressStartX = 0;
  let chatLongPressStartY = 0;
  let chatSuppressClickUntil = 0;
  const CHAT_EDIT_WINDOW_MS = 60 * 60 * 1000;
  const CHAT_DELETE_WINDOW_MS = 24 * 60 * 60 * 1000;
  const CHAT_ICON_EDIT = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="blue" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"/></svg>';
  const CHAT_ICON_DELETE = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="red" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>';
  const chatBox = $('chatMessages');
  const chatForm = $('chatForm');
  const chatInput = $('chatInput');
  const chatWindow = $('chatWindow');
  const chatDragHandle = $('chatDragHandle');
  const typingIndicator = document.createElement('div');
  typingIndicator.className = 'upkeep-chat-typing';
  typingIndicator.setAttribute('aria-live', 'polite');
  const editBanner = document.createElement('div');
  editBanner.className = 'upkeep-chat-edit-bar';
  editBanner.hidden = true;
  const selectionBar = document.createElement('div');
  selectionBar.className = 'upkeep-chat-selection-bar';
  selectionBar.hidden = true;
  const deleteSheet = document.createElement('div');
  deleteSheet.className = 'upkeep-chat-delete-sheet';
  deleteSheet.hidden = true;
  if (chatDragHandle) {
    chatDragHandle.insertAdjacentElement('afterend', selectionBar);
    const closeBtn = $('closeChat');
    if (closeBtn && !$('clearChatBtn')) {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.id = 'clearChatBtn';
      clearBtn.className = 'upkeep-chat-clear-btn';
      clearBtn.textContent = 'Clear';
      clearBtn.setAttribute('aria-label', 'Clear my chat');
      closeBtn.insertAdjacentElement('beforebegin', clearBtn);
      const stopDrag = e => e.stopPropagation();
      clearBtn.addEventListener('mousedown', stopDrag);
      clearBtn.addEventListener('touchstart', stopDrag, { passive: true });
    }
  }
  chatForm.insertAdjacentElement('beforebegin', typingIndicator);
  chatForm.insertAdjacentElement('beforebegin', editBanner);
  chatWindow.appendChild(deleteSheet);
  const typingStyle = document.createElement('style');
  typingStyle.textContent = '.upkeep-chat-typing{min-height:0;padding:0 14px;background:#f7fafc;color:#16749a;font-size:12px;font-weight:650}.upkeep-chat-typing:not(:empty){padding-top:7px;padding-bottom:7px}.upkeep-chat-edit-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 14px;background:#eaf5ff;border-top:1px solid #cfe6f7;color:#0b5e85;font-size:12px;font-weight:700}.upkeep-chat-edit-bar[hidden]{display:none}.upkeep-chat-edit-bar button{border:0;background:transparent;color:#0b5e85;font-size:16px;font-weight:800;line-height:1;padding:2px 6px;cursor:pointer}.upkeep-chat-clear-btn{border:1px solid rgba(255,255,255,.3)!important;background:rgba(255,255,255,.14)!important;color:#fff!important;font-size:12px!important;font-weight:700;padding:5px 11px;border-radius:8px;margin-left:auto;margin-right:10px;cursor:pointer;line-height:1.2}.upkeep-chat-selection-bar{display:flex;align-items:center;gap:8px;padding:8px 14px;background:#eaf5ff;border-bottom:1px solid #cfe6f7;color:#0b4d6e;font-size:13px;font-weight:700}.upkeep-chat-selection-bar[hidden]{display:none}.upkeep-chat-selection-count{margin-right:auto}.upkeep-chat-sel-btn{display:inline-flex;align-items:center;gap:5px;border:1px solid #c5dff0;background:#fff;color:#183c59;font-size:12px;font-weight:700;padding:5px 10px;border-radius:8px;cursor:pointer}.upkeep-chat-sel-btn.danger{border-color:#f2c9c4;background:#fff5f4;color:#b43d35}.upkeep-chat-sel-close{border:0;background:transparent;color:#0b4d6e;font-size:20px;font-weight:800;line-height:1;padding:2px 6px;cursor:pointer}.chat-message{user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;transition:background .12s ease,outline-color .12s ease}.chat-message.is-selected{outline:2px solid #087fa5;background:#dff1fb!important}.chat-message .chat-sender{font-size:13px;font-weight:800;color:#08799b;margin-bottom:4px}.chat-message .chat-text{font-size:15px;line-height:1.45}.chat-message .chat-time{font-size:11px;color:#718096;margin-top:6px}.chat-compose input{font-size:14px}.upkeep-chat-delete-sheet{position:absolute;inset:0;z-index:20;background:rgba(15,23,42,.45);display:flex;align-items:flex-end;justify-content:center;padding:14px}.upkeep-chat-delete-sheet[hidden]{display:none}.upkeep-chat-delete-card{width:100%;max-width:360px;background:#fff;border-radius:16px;padding:14px;box-shadow:0 12px 30px rgba(15,23,42,.22);display:flex;flex-direction:column;gap:8px}.upkeep-chat-delete-title{font-size:14px;font-weight:800;color:#183c59;margin-bottom:2px;text-align:center}.upkeep-chat-delete-option{width:100%;border:1px solid #e2e8f0;background:#f8fafc;color:#183c59;font-size:14px;font-weight:700;padding:11px 12px;border-radius:11px;cursor:pointer;text-align:center}.upkeep-chat-delete-option.danger{border-color:#f2c9c4;background:#fff5f4;color:#c53030}.upkeep-chat-delete-option.cancel{background:#fff;color:#64748b}';
  document.head.append(typingStyle);

  const chatPrefsKey = () => `upkeep_chat_prefs_${communityKey()}_${currentUser?.phone || 'guest'}`;
  const getChatPrefs = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(chatPrefsKey()) || '{}');
      return {
        clearedBeforeId: Number(parsed.clearedBeforeId) || 0,
        hiddenIds: Array.isArray(parsed.hiddenIds) ? parsed.hiddenIds.map(String) : [],
      };
    } catch {
      return { clearedBeforeId: 0, hiddenIds: [] };
    }
  };
  const saveChatPrefs = prefs => {
    localStorage.setItem(chatPrefsKey(), JSON.stringify({
      clearedBeforeId: Number(prefs.clearedBeforeId) || 0,
      hiddenIds: Array.from(new Set((prefs.hiddenIds || []).map(String))),
    }));
  };

  const setEditingChatMessage = message => {
    editingChatMessage = message ? { id: String(message.id), text: String(message.text || '') } : null;
    if (!editingChatMessage) {
      editBanner.hidden = true;
      editBanner.innerHTML = '';
      return;
    }
    const preview = escapeHtml(editingChatMessage.text.slice(0, 60));
    editBanner.hidden = false;
    editBanner.innerHTML = `<span>Editing: "${preview}${editingChatMessage.text.length > 60 ? '...' : ''}"</span><button type="button" data-chat-cancel-edit aria-label="Cancel edit">&times;</button>`;
    chatInput.value = editingChatMessage.text;
    chatInput.focus();
  };
  editBanner.addEventListener('click', event => {
    if (!event.target.closest('[data-chat-cancel-edit]')) return;
    setEditingChatMessage(null);
    chatInput.value = '';
  });

  const getMessagePermissions = message => {
    if (!message || !latestChatPayload) return { mine: false, canEdit: false, canDeleteForEveryone: false };
    const mine = Number(message.memberId) === Number(latestChatPayload.currentMemberId);
    const createdAt = Number(message.createdAt || 0);
    const ageMs = createdAt > 0 ? Date.now() - createdAt : Number.POSITIVE_INFINITY;
    return {
      mine,
      canEdit: mine && ageMs <= CHAT_EDIT_WINDOW_MS,
      canDeleteForEveryone: mine && ageMs <= CHAT_DELETE_WINDOW_MS,
    };
  };

  const getSelectedChatMessages = () => latestChatMessages.filter(item => selectedChatMessageIds.has(String(item.id)));

  const updateSelectionBar = () => {
    const selectedMessages = getSelectedChatMessages();
    if (!selectedMessages.length) {
      selectedChatMessageIds.clear();
      selectionBar.hidden = true;
      selectionBar.innerHTML = '';
      return;
    }
    const singleTarget = selectedMessages.length === 1 ? selectedMessages[0] : null;
    const canEdit = singleTarget ? getMessagePermissions(singleTarget).canEdit : false;
    selectionBar.hidden = false;
    selectionBar.innerHTML = `
      <span class="upkeep-chat-selection-count">${selectedMessages.length} selected</span>
      ${canEdit ? `<button type="button" class="upkeep-chat-sel-btn" data-chat-sel-edit>${CHAT_ICON_EDIT}<span>Edit</span></button>` : ''}
      <button type="button" class="upkeep-chat-sel-btn danger" data-chat-sel-delete>${CHAT_ICON_DELETE}<span>Delete</span></button>
      <button type="button" class="upkeep-chat-sel-close" data-chat-sel-clear aria-label="Clear selection">&times;</button>
    `;
  };

  const syncSelectedBubbleClasses = () => {
    if (!chatBox) return;
    chatBox.querySelectorAll('.chat-message[data-chat-id]').forEach(bubble => {
      const id = bubble.getAttribute('data-chat-id') || '';
      bubble.classList.toggle('is-selected', selectedChatMessageIds.has(id));
    });
  };

  const clearSelectedChatMessages = () => {
    selectedChatMessageIds.clear();
    updateSelectionBar();
    syncSelectedBubbleClasses();
  };

  const toggleSelectedChatMessage = messageId => {
    const id = messageId ? String(messageId) : '';
    if (!id) return;
    if (selectedChatMessageIds.has(id)) selectedChatMessageIds.delete(id);
    else selectedChatMessageIds.add(id);
    updateSelectionBar();
    syncSelectedBubbleClasses();
  };

  const selectChatMessage = messageId => {
    const id = messageId ? String(messageId) : '';
    if (!id) return;
    selectedChatMessageIds.add(id);
    updateSelectionBar();
    syncSelectedBubbleClasses();
  };

  const closeDeleteSheet = () => {
    deleteSheet.hidden = true;
    deleteSheet.innerHTML = '';
  };

  const openDeleteSheet = messagesToDelete => {
    const list = Array.isArray(messagesToDelete) ? messagesToDelete.filter(Boolean) : [];
    if (!list.length) return;
    const allCanDeleteForEveryone = list.every(item => getMessagePermissions(item).canDeleteForEveryone);
    const idsValue = escapeHtml(list.map(item => String(item.id)).join(','));
    const title = list.length === 1 ? 'Delete message?' : `Delete ${list.length} messages?`;
    deleteSheet.hidden = false;
    deleteSheet.innerHTML = `
      <div class="upkeep-chat-delete-card" role="dialog" aria-label="Delete message options">
        <div class="upkeep-chat-delete-title">${title}</div>
        ${allCanDeleteForEveryone ? `<button type="button" class="upkeep-chat-delete-option danger" data-chat-delete-mode="everyone" data-chat-ids="${idsValue}">Delete for everyone</button>` : ''}
        <button type="button" class="upkeep-chat-delete-option" data-chat-delete-mode="me" data-chat-ids="${idsValue}">Delete for me</button>
        <button type="button" class="upkeep-chat-delete-option cancel" data-chat-delete-mode="cancel">Cancel</button>
      </div>
    `;
  };

  selectionBar.addEventListener('click', event => {
    if (event.target.closest('[data-chat-sel-clear]')) {
      clearSelectedChatMessages();
      return;
    }
    const selectedMessages = getSelectedChatMessages();
    if (!selectedMessages.length) {
      clearSelectedChatMessages();
      return;
    }
    if (event.target.closest('[data-chat-sel-edit]')) {
      if (selectedMessages.length === 1) {
        setEditingChatMessage(selectedMessages[0]);
        clearSelectedChatMessages();
      }
      return;
    }
    if (event.target.closest('[data-chat-sel-delete]')) {
      openDeleteSheet(selectedMessages);
    }
  });

  deleteSheet.addEventListener('click', async event => {
    if (event.target === deleteSheet) {
      closeDeleteSheet();
      return;
    }
    const optionBtn = event.target.closest('[data-chat-delete-mode]');
    if (!optionBtn) return;
    const mode = optionBtn.getAttribute('data-chat-delete-mode');
    const ids = String(optionBtn.getAttribute('data-chat-ids') || '').split(',').map(s => s.trim()).filter(Boolean);
    if (mode === 'cancel' || !ids.length) {
      closeDeleteSheet();
      return;
    }
    if (mode === 'me') {
      const prefs = getChatPrefs();
      prefs.hiddenIds.push(...ids);
      saveChatPrefs(prefs);
      if (editingChatMessage && ids.includes(String(editingChatMessage.id))) {
        setEditingChatMessage(null);
        chatInput.value = '';
      }
      closeDeleteSheet();
      clearSelectedChatMessages();
      toast(ids.length === 1 ? 'Message deleted for you' : `${ids.length} messages deleted for you`);
      return;
    }
    if (mode === 'everyone') {
      optionBtn.disabled = true;
      try {
        await Promise.all(ids.map(id => chatRequest(`/api/chat/${encodeURIComponent(id)}`, { method: 'DELETE' })));
        if (editingChatMessage && ids.includes(String(editingChatMessage.id))) {
          setEditingChatMessage(null);
          chatInput.value = '';
        }
        closeDeleteSheet();
        selectedChatMessageIds.clear();
        updateSelectionBar();
        await refreshSharedChat();
        toast(ids.length === 1 ? 'Message deleted for everyone' : `${ids.length} messages deleted for everyone`);
      } catch (error) {
        toast(error.message || 'Message could not be deleted');
      } finally {
        optionBtn.disabled = false;
      }
    }
  });

  $('clearChatBtn')?.addEventListener('click', async event => {
    event.stopPropagation();
    if (!(await confirmPopup('Clear all chat messages for you? Other members will still see them.'))) return;
    const rawMessages = Array.isArray(latestChatPayload?.messages) ? latestChatPayload.messages : [];
    const maxId = rawMessages.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
    const prefs = getChatPrefs();
    prefs.clearedBeforeId = Math.max(prefs.clearedBeforeId, maxId);
    saveChatPrefs(prefs);
    setEditingChatMessage(null);
    closeDeleteSheet();
    clearSelectedChatMessages();
    toast('Your chat has been cleared');
  });

  const chatRequest = async (path, options = {}) => {
    const response = await fetch(apiUrl(path), {
      ...options,
      headers: { Authorization: `Bearer ${apiToken()}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) },
    });
    const payload = await readApiJson(response);
    if (response.status === 401) {
      forceSessionLogout();
      throw new Error(payload.error || 'Session expired');
    }
    if (!response.ok) throw new Error(payload.error || 'Chat request failed');
    return payload;
  };
  const chatTime = value => {
    const date = new Date(Number(value));
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };
  const renderSharedChat = payload => {
    if (!chatBox) return;
    latestChatPayload = payload;
    const rawMessages = Array.isArray(payload.messages) ? payload.messages : [];
    const prefs = getChatPrefs();
    const hiddenSet = new Set(prefs.hiddenIds);
    const messages = rawMessages.filter(message => Number(message.id) > prefs.clearedBeforeId && !hiddenSet.has(String(message.id)));
    latestChatMessages = messages;
    const visibleIds = new Set(messages.map(item => String(item.id)));
    for (const selectedId of Array.from(selectedChatMessageIds)) {
      if (!visibleIds.has(selectedId)) selectedChatMessageIds.delete(selectedId);
    }
    updateSelectionBar();
    const newestId = rawMessages.length ? Number(rawMessages[rawMessages.length - 1].id) : 0;
    const chatReadKey = `upkeep_chat_read_${communityKey()}_${currentUser.phone}`;
    let lastReadId = Number(localStorage.getItem(chatReadKey));
    if (!Number.isFinite(lastReadId) || lastReadId < 0) {
      lastReadId = newestId;
      localStorage.setItem(chatReadKey, String(lastReadId));
    }
    if (chatWindow.style.display !== 'none') {
      lastReadId = newestId;
      localStorage.setItem(chatReadKey, String(lastReadId));
    }
    const unread = messages.some(message => Number(message.memberId) !== Number(payload.currentMemberId) && Number(message.id) > lastReadId);
    $('chatUnread').style.display = unread ? 'block' : 'none';
    $('chatBubble').setAttribute('aria-label', unread ? 'Open community chat, new message' : 'Open community chat');
    const stayAtBottom = chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight < 70;
    const safe = value => escapeHtml(String(value || ''));
    const nextHtml = messages.map(message => {
      const mine = Number(message.memberId) === Number(payload.currentMemberId);
      const reply = message.replyText ? `<div class="chat-quote"><b>${safe(message.replyName)}</b><br>${safe(message.replyText)}</div>` : '';
      return `<div class="chat-message ${mine ? 'mine' : ''}" data-chat-id="${safe(message.id)}"><div class="chat-sender">${safe(message.name)}</div>${reply}<div class="chat-text">${safe(message.text)}</div><div class="chat-time">${safe(chatTime(message.createdAt))}${mine ? ', ' + String.fromCharCode(10003) + ' Sent' : ''}</div></div>`;
    }).join('') || '<div class="chat-empty">No messages yet. Start the conversation.</div>';
    if (chatBox.dataset.lastHtml !== nextHtml) {
      chatBox.dataset.lastHtml = nextHtml;
      chatBox.innerHTML = nextHtml;
    }
    syncSelectedBubbleClasses();
    const typing = (payload.typing || []).map(item => item.name).filter(Boolean);
    typingIndicator.textContent = typing.length === 1
      ? `${typing[0]} is typing...`
      : typing.length > 1 ? `${typing.join(', ')} are typing...` : '';
    const newestMessageId = newestId ? String(newestId) : '';
    if (stayAtBottom || (newestMessageId && newestMessageId !== lastChatMessageId)) chatBox.scrollTop = chatBox.scrollHeight;
    lastChatMessageId = newestMessageId;
  };
  const startChatLongPress = (event, clientX, clientY) => {
    const bubble = event.target.closest('.chat-message[data-chat-id]');
    if (!bubble) return;
    clearTimeout(chatLongPressTimer);
    chatLongPressMoved = false;
    chatLongPressTriggered = false;
    chatLongPressStartX = clientX;
    chatLongPressStartY = clientY;
    const id = bubble.getAttribute('data-chat-id');
    chatLongPressTimer = setTimeout(() => {
      if (chatLongPressMoved || !id) return;
      chatLongPressTriggered = true;
      chatSuppressClickUntil = Date.now() + 800;
      if (navigator.vibrate) navigator.vibrate(15);
      if (selectedChatMessageIds.size > 0) toggleSelectedChatMessage(id);
      else selectChatMessage(id);
    }, 450);
  };
  const cancelChatLongPress = () => {
    clearTimeout(chatLongPressTimer);
    if (chatLongPressTriggered) {
      chatSuppressClickUntil = Date.now() + 450;
      chatLongPressTriggered = false;
    }
  };
  chatBox?.addEventListener('touchstart', event => {
    const touch = event.touches?.[0];
    if (touch) startChatLongPress(event, touch.clientX, touch.clientY);
  }, { passive: true });
  chatBox?.addEventListener('touchmove', event => {
    const touch = event.touches?.[0];
    if (!touch) return;
    if (Math.hypot(touch.clientX - chatLongPressStartX, touch.clientY - chatLongPressStartY) > 10) {
      chatLongPressMoved = true;
      cancelChatLongPress();
    }
  }, { passive: true });
  chatBox?.addEventListener('touchend', cancelChatLongPress, { passive: true });
  chatBox?.addEventListener('touchcancel', cancelChatLongPress, { passive: true });
  chatBox?.addEventListener('mousedown', event => {
    if (event.button === 0) startChatLongPress(event, event.clientX, event.clientY);
  });
  chatBox?.addEventListener('mousemove', event => {
    if (Math.hypot(event.clientX - chatLongPressStartX, event.clientY - chatLongPressStartY) > 10) {
      chatLongPressMoved = true;
      cancelChatLongPress();
    }
  });
  chatBox?.addEventListener('mouseup', cancelChatLongPress);
  chatBox?.addEventListener('mouseleave', cancelChatLongPress);
  chatBox?.addEventListener('contextmenu', event => {
    const bubble = event.target.closest('.chat-message[data-chat-id]');
    if (!bubble) return;
    event.preventDefault();
    if (chatLongPressTriggered || Date.now() < chatSuppressClickUntil) return;
    selectChatMessage(bubble.getAttribute('data-chat-id'));
  });
  chatBox?.addEventListener('click', event => {
    if (Date.now() < chatSuppressClickUntil) return;
    if (!selectedChatMessageIds.size) return;
    const bubble = event.target.closest('.chat-message[data-chat-id]');
    if (bubble) {
      toggleSelectedChatMessage(bubble.getAttribute('data-chat-id'));
    } else {
      clearSelectedChatMessages();
    }
  });
  const refreshSharedChat = async () => {
    if (!apiToken() || chatLoadInProgress) return;
    chatLoadInProgress = true;
    try {
      const payload = await chatRequest('/api/chat');
      renderSharedChat(payload);
    } catch (error) {
      console.warn('Could not refresh community chat:', error);
    } finally {
      chatLoadInProgress = false;
    }
  };
  // The original design runs a local-storage render on its live timer and
  // whenever the chat bubble opens. Route those calls through the server too,
  // or they overwrite the shared messages with an empty local conversation.
  renderChat = () => { if (apiToken()) refreshSharedChat(); };
  const sendTypingState = typing => {
    if (!apiToken()) return;
    chatRequest('/api/chat/typing', { method: 'POST', body: JSON.stringify({ typing }) }).catch(() => {});
  };
  const beginChatPolling = () => {
    if (chatPollTimer) clearInterval(chatPollTimer);
    refreshSharedChat();
    chatPollTimer = setInterval(refreshSharedChat, 1000);
  };
  chatForm.addEventListener('submit', async event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    const text = chatInput.value.trim();
    if (!text || !apiToken()) return;
    const submitButton = chatForm.querySelector('button[type="submit"]');
    if (submitButton) submitButton.disabled = true;
    try {
      if (editingChatMessage) {
        await chatRequest(`/api/chat/${encodeURIComponent(editingChatMessage.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ text }),
        });
        setEditingChatMessage(null);
        chatInput.value = '';
        toast('Message updated');
      } else {
        await chatRequest('/api/chat', {
          method: 'POST',
          body: JSON.stringify({ text, reply: window.chatReply || null }),
        });
        chatInput.value = '';
        window.chatReply = null;
        if (typeof window.showReply === 'function') window.showReply();
      }
      sendTypingState(false);
      clearTimeout(typingStopTimer);
      await refreshSharedChat();
    } catch (error) {
      toast(error.message || 'Message could not be sent');
    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  }, true);
  chatInput.addEventListener('input', () => {
    if (!chatInput.value.trim()) {
      clearTimeout(typingStopTimer);
      sendTypingState(false);
      return;
    }
    if (Date.now() - typingSentAt > 1800) {
      typingSentAt = Date.now();
      sendTypingState(true);
    }
    clearTimeout(typingStopTimer);
    typingStopTimer = setTimeout(() => sendTypingState(false), 2800);
  });
  chatInput.addEventListener('blur', () => {
    clearTimeout(typingStopTimer);
    sendTypingState(false);
  });
  const syncChatPresentation = () => {
    const isOpen = chatWindow.style.display !== 'none';
    document.documentElement.classList.toggle('chat-open', isOpen);
    if (isOpen) beginChatPolling();
  };
  $('chatBubble').addEventListener('click', syncChatPresentation);
  $('closeChat').addEventListener('click', () => document.documentElement.classList.remove('chat-open'));
  const updateTopbarScrollState = () => {
    const topbar = $('homeTopbar');
    if (!topbar) return;
    const homeVisible = $('homePage')?.style.display !== 'none';
    const hero = homeVisible ? $('homePage')?.querySelector('.home-hero') : null;
    const passedHero = !homeVisible || !hero || hero.getBoundingClientRect().bottom <= topbar.getBoundingClientRect().bottom;
    topbar.classList.toggle('is-scrolled', passedHero);
  };
  $('homePage')?.addEventListener('scroll', updateTopbarScrollState, { passive: true });
  $('contentPage')?.addEventListener('scroll', updateTopbarScrollState, { passive: true });
  window.addEventListener('scroll', updateTopbarScrollState, { passive: true });
  window.addEventListener('resize', updateTopbarScrollState, { passive: true });
  const topbarHomeObserver = new MutationObserver(updateTopbarScrollState);
  if ($('homePage')) topbarHomeObserver.observe($('homePage'), { childList: true, subtree: true });
  const topbarPageObserver = new MutationObserver(updateTopbarScrollState);
  if ($('contentPage')) topbarPageObserver.observe($('contentPage'), { attributes: true, attributeFilter: ['style'] });
  updateTopbarScrollState();
  // Mobile browsers may throttle timers after the app is backgrounded. Resume
  // the live room feed as soon as this page becomes active again.
  window.addEventListener('focus', () => { if (apiToken()) beginChatPolling(); });
  window.addEventListener('pageshow', () => { if (apiToken()) beginChatPolling(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && apiToken()) beginChatPolling();
  });
  const ownerHasDetails = owner => Boolean(owner && [owner.name, owner.phone, owner.whatsapp, owner.email, owner.address].some(value => String(value || '').trim()));
  const applyOwnerState = state => {
    if (!state?.room) return;
    const db = readDb();
    const community = db.communities.find(item => item.key === communityKey());
    if (!community) return;
    community.owner = state.room.ownerDetails || {
      name: state.room.owner || '', phone: state.room.ownerContact || '', whatsapp: '', email: '', address: '',
    };
    writeDb(db);
  };
  const baseRenderOwner = renderOwner;
  const syncOwnerHeading = () => {
    const heading = $('contentPage')?.querySelector('.page-heading');
    if (heading && /Owner Details/i.test(heading.textContent || '')) {
      heading.textContent = `${selectedType === 'MESS' ? 'Mess' : 'PG'} Owner Details`;
    }
  };
  renderOwner = function (...args) {
    const result = baseRenderOwner.apply(this, args);
    syncOwnerHeading();
    if (apiToken()) {
      fetch(apiUrl('/api/rooms/current'), { headers: apiHeaders() })
        .then(readApiJson)
        .then(state => {
          const remoteOwner = state.room?.ownerDetails;
          if (!remoteOwner) return;
          const db = readDb();
          const community = db.communities.find(item => item.key === communityKey());
          if (!community) return;
          const current = JSON.stringify(community.owner || {});
          if (current !== JSON.stringify(remoteOwner)) {
            applyOwnerState(state);
            if ($('contentPage')?.querySelector('#ownerEdit, #saveOwner')) {
              baseRenderOwner();
              syncOwnerHeading();
            }
          }
        })
        .catch(error => console.warn('Could not refresh shared owner details:', error));
    }
    return result;
  };
  document.addEventListener('click', async event => {
    const save = event.target.closest('#saveOwner');
    if (!save) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const owner = {
      name: $('oName')?.value.trim() || '',
      phone: $('oPhone')?.value.trim() || '',
      whatsapp: $('oWhatsapp')?.value.trim() || '',
      email: $('oEmail')?.value.trim() || '',
      address: $('oAddress')?.value.trim() || '',
    };
    if (!owner.name || !/^\d{10}$/.test(owner.phone) || !/^\d{10}$/.test(owner.whatsapp)) {
      toast('Enter the owner name and valid 10-digit contact and WhatsApp numbers');
      return;
    }
    const previousOwner = getCommunity().owner || {};
    save.disabled = true;
    try {
      const response = await fetch(apiUrl('/api/rooms/current/owner'), {
        method: 'PUT', headers: apiHeaders(),
        body: JSON.stringify({ ...owner, mode: ownerHasDetails(previousOwner) ? 'edit' : 'create' }),
      });
      const result = await readApiJson(response);
      if (!response.ok) {
        if (result.state) applyOwnerState(result.state);
        renderOwner();
        throw new Error(result.error || 'Owner details could not be saved.');
      }
      applyOwnerState(result.state);
      toast('Owner details saved');
      notify('Owner details updated', currentUser.name + ' saved owner details');
      renderOwner();
    } catch (error) {
      toast(error.message || 'Owner details could not be saved');
    } finally {
      save.disabled = false;
    }
  }, true);
  const prefetchMealSystem = () => {
    if (currentUser && apiToken() && selectedType === 'MESS') {
      loadMealFlow().catch(error => console.warn('Could not preload Meal System:', error));
    }
  };
  if (currentUser && apiToken()) {
    beginChatPolling();
    prefetchMealSystem();
  }
  const originalEnterAppForChat = enterApp;
  enterApp = function (...args) {
    prefetchMealSystem();
    const result = originalEnterAppForChat.apply(this, args);
    if (apiToken()) beginChatPolling();
    return result;
  };
})();
