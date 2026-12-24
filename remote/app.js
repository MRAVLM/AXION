(() => {
  'use strict';

  const STORAGE = {
    server: 'axion.remote.server',
    token: 'axion.remote.token',
    session: 'axion.remote.session',
    pace: 'axion.remote.pace',
  };
  const MAX_ACTIVITIES = 220;

  const state = {
    baseUrl: '',
    token: '',
    connected: false,
    connecting: false,
    tab: 'chat',
    sessionId: localStorage.getItem(STORAGE.session) || newSessionId(),
    pace: localStorage.getItem(STORAGE.pace) || 'Balanced',
    workspace: '',
    workspaceName: '',
    branch: '',
    messages: [],
    activities: [],
    running: false,
    localTurnRequest: null,
    pendingUi: null,
    git: null,
    diff: null,
    inspect: null,
    browser: null,
    remote: null,
    showSettings: false,
    toast: null,
    toastTimer: null,
  };

  let sse = null;
  let els = {};
  let toastEl = null;

  function newSessionId() {
    const id = 'remote-' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2, 9));
    localStorage.setItem(STORAGE.session, id);
    return id;
  }

  // ------------------------------------------------------------------ tiny DOM helper

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [key, value] of Object.entries(attrs)) {
        if (value === null || value === undefined || value === false) continue;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
        else if (key === 'dataset') Object.assign(node.dataset, value);
        else if (value === true) node.setAttribute(key, '');
        else node.setAttribute(key, String(value));
      }
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  const ICONS = {
    chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
    changes: 'M4 6h16M4 12h10M4 18h7M17 14l3 3-3 3',
    status: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 6v4l3 2',
    settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7.6 7.6 0 0 0-2-1.2L14.6 3h-4l-.4 2.7a7.6 7.6 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5a7.4 7.4 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-1a7.6 7.6 0 0 0 2 1.2l.4 2.7h4l.4-2.7a7.6 7.6 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.06-.4.1-.8.1-1.2z',
    send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z',
    stop: 'M6 6h12v12H6z',
    refresh: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
    copy: 'M8 8h11v11H8zM5 16H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v1',
    alert: 'M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
    check: 'M20 6 9 17l-5-5',
    x: 'M18 6 6 18M6 6l12 12',
    back: 'M15 18l-6-6 6-6',
  };

  function icon(name, size = 20) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name] || '');
    svg.append(path);
    return svg;
  }

  function toast(message, isError = false) {
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toast = { message, isError };
    renderToast();
    state.toastTimer = setTimeout(() => {
      state.toast = null;
      renderToast();
    }, 3200);
  }

  function renderToast() {
    if (!toastEl) {
      toastEl = el('div', { class: 'toast-root' });
      document.body.append(toastEl);
    }
    toastEl.replaceChildren();
    if (!state.toast) return;
    toastEl.append(el('div', { class: 'toast' + (state.toast.isError ? ' err' : ''), role: 'status' }, state.toast.message));
  }

  function timeShort(iso) {
    const d = new Date(iso || Date.now());
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function normalizeBase(raw) {
    let value = (raw || '').trim();
    if (!value) return '';
    if (!/^https?:\/\//i.test(value)) value = 'http://' + value;
    return value.replace(/\/+$/, '');
  }

  // ------------------------------------------------------------------ networking

  async function apiFetch(path, options = {}) {
    const url = state.baseUrl + path + (path.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(state.token);
    return fetch(url, options);
  }

  async function apiCall(method, params = {}) {
    const response = await apiFetch('/api/call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, params }),
    });
    let body = null;
    try { body = await response.json(); } catch { /* not JSON */ }
    if (response.status === 401) throw new Error('Invalid or missing remote token.');
    if (!response.ok || !body || body.ok === false) {
      const err = new Error((body && body.error && body.error.message) || `Request failed (${response.status}).`);
      err.code = body && body.error && body.error.code;
      throw err;
    }
    return body.result;
  }

  async function verifyConnection(base, token) {
    const url = base + '/api/status?token=' + encodeURIComponent(token);
    let response;
    try {
      response = await fetch(url, { cache: 'no-store' });
    } catch {
      throw new Error('Could not reach AXION. Check the address and that your phone is on the same Wi-Fi.');
    }
    if (response.status === 401) throw new Error('That token is not valid. Copy the token again from AXION → Remote.');
    if (!response.ok) throw new Error(`AXION answered with HTTP ${response.status}.`);
    return response.json();
  }

  let sseRetryTimer = null;
  function scheduleSseReconnect() {
    if (sseRetryTimer) return;
    sseRetryTimer = setTimeout(() => {
      sseRetryTimer = null;
      if (state.baseUrl && state.token) openSse();
    }, 2500);
  }
  function openSse() {
    if (sse) { sse.close(); sse = null; }
    const url = state.baseUrl + '/api/events?token=' + encodeURIComponent(state.token);
    sse = new EventSource(url);
    sse.onopen = () => { state.connected = true; updateConnectionDot(); };
    sse.onerror = () => {
      state.connected = false;
      updateConnectionDot();
      if (sse) { sse.close(); sse = null; }
      scheduleSseReconnect();
    };
    sse.onmessage = (event) => {
      try { handleEvent(JSON.parse(event.data)); }
      catch (err) { console.error('AXION remote event parse failed', err); }
    };
  }

  // ------------------------------------------------------------------ events

  function handleEvent(evt) {
    const type = evt.type;
    const payload = evt.payload || {};
    switch (type) {
      case 'turn.started': {
        state.running = true;
        if (payload.request && payload.request !== state.localTurnRequest) {
          state.messages.push({ role: 'user', content: payload.request, createdAt: payload.startedAt || new Date().toISOString() });
        }
        state.activities = [];
        updateChat();
        break;
      }
      case 'message.assistant': {
        const msg = payload.message || {};
        state.messages.push({ role: 'assistant', content: msg.content || '', createdAt: msg.createdAt || new Date().toISOString() });
        updateChat();
        break;
      }
      case 'activity.progress': {
        const activity = payload.activity;
        if (!activity) break;
        state.activities.push(activity);
        if (state.activities.length > MAX_ACTIVITIES) state.activities.splice(0, state.activities.length - MAX_ACTIVITIES);
        updateActivities();
        break;
      }
      case 'turn.completed': {
        state.running = false;
        state.pendingUi = null;
        state.localTurnRequest = null;
        const summary = payload.result && payload.result.summary;
        if (summary) state.messages.push({ role: 'system', content: summary, createdAt: new Date().toISOString() });
        updateChat();
        renderModal();
        refreshWorkspace();
        break;
      }
      case 'turn.failed':
      case 'turn.stopped': {
        state.running = false;
        state.pendingUi = null;
        state.localTurnRequest = null;
        const message = (payload.error && payload.error.message) || (type === 'turn.stopped' ? 'Stopped.' : 'The turn failed.');
        state.messages.push({ role: 'system', content: message, error: true, createdAt: new Date().toISOString() });
        updateChat();
        renderModal();
        refreshWorkspace();
        break;
      }
      case 'ui.request': {
        state.pendingUi = payload;
        renderModal();
        break;
      }
      case 'ui.cancelled': {
        state.pendingUi = null;
        renderModal();
        break;
      }
      case 'ui.resolved': {
        if (state.pendingUi && payload.id === state.pendingUi.id) {
          state.pendingUi = null;
          renderModal();
        }
        break;
      }
      default:
        break;
    }
  }

  // ------------------------------------------------------------------ connect screen

  function renderConnect(errorMessage) {
    const queryToken = new URLSearchParams(location.search).get('token');
    const defaultBase = state.baseUrl || storedServerDefault();
    const defaultToken = queryToken || localStorage.getItem(STORAGE.token) || '';
    const baseInput = el('input', { type: 'url', inputmode: 'url', autocomplete: 'url', placeholder: 'http://192.168.1.20:17890', value: defaultBase });
    const tokenInput = el('input', { type: 'password', autocomplete: 'off', placeholder: 'Paste the remote token', value: defaultToken });
    const errorBox = el('p', { class: 'error-text', role: 'alert' }, errorMessage || '');
    const submit = el('button', { class: 'btn primary block', type: 'submit' }, state.connecting ? 'Connecting…' : 'Connect');

    const form = el('form', {
      class: 'card',
      onSubmit: async (event) => {
        event.preventDefault();
        if (state.connecting) return;
        const base = normalizeBase(baseInput.value);
        const token = tokenInput.value.trim();
        if (!base) { errorBox.textContent = 'Enter the AXION Remote address shown on your desktop.'; return; }
        if (!token) { errorBox.textContent = 'Paste the remote token from AXION → Remote.'; return; }
        state.connecting = true;
        submit.disabled = true;
        submit.textContent = 'Connecting…';
        errorBox.textContent = '';
        try {
          const status = await verifyConnection(base, token);
          state.baseUrl = base;
          state.token = token;
          localStorage.setItem(STORAGE.server, base);
          localStorage.setItem(STORAGE.token, token);
          state.remote = status.remote || null;
          state.workspace = status.workspace || '';
          state.connecting = false;
          state.connected = true;
          renderShell();
          openSse();
          refreshWorkspace();
        } catch (err) {
          state.connecting = false;
          submit.disabled = false;
          submit.textContent = 'Connect';
          errorBox.textContent = err.message || String(err);
        }
      },
    },
      el('div', { class: 'field' },
        el('label', { for: 'remote-base' }, 'AXION address'),
        Object.assign(baseInput, { id: 'remote-base' }),
        el('span', { class: 'hint' }, 'Shown in AXION → Remote, for example http://192.168.1.20:17890'),
      ),
      el('div', { class: 'field' },
        el('label', { for: 'remote-token' }, 'Remote token'),
        Object.assign(tokenInput, { id: 'remote-token' }),
        el('span', { class: 'hint' }, 'The token stays on this device and is never sent anywhere else.'),
      ),
      location.protocol === 'https:'
        ? el('p', { class: 'error-text', style: 'color:var(--warn)' },
            'This hosted copy cannot reach a local AXION server from a phone browser. For live control, open the LAN address shown in AXION → Remote on your phone (same Wi-Fi).')
        : null,
      errorBox,
      el('div', { style: 'height:12px' }),
      submit,
    );

    const screen = el('main', { class: 'connect' },
      el('div', { class: 'connect-hero' },
        el('img', { src: 'icon.svg', alt: 'AXION' }),
        el('h1', {}, 'AXION REMOTE'),
        el('p', {}, 'Send commands, approve actions and watch your workspace from your phone.'),
      ),
      form,
      el('button', { class: 'link-btn', type: 'button', onClick: () => openExternalHelp() }, 'Where do I find the address and token?'),
    );
    document.getElementById('app').replaceChildren(screen);
  }

  function storedServerDefault() {
    const stored = localStorage.getItem(STORAGE.server);
    if (stored) return stored;
    if (location.protocol.startsWith('http') && !location.hostname.endsWith('github.io')) return location.origin;
    return '';
  }

  function openExternalHelp() {
    toast('Open AXION on your computer → Remote, then scan the QR code or copy the address and token.');
  }

  // ------------------------------------------------------------------ shell

  function renderShell() {
    const app = document.getElementById('app');
    const statusDot = el('span', { class: 'status-dot', title: 'Connection' });
    const wsName = el('span', { class: 'name' }, state.workspaceName || 'No workspace');
    const wsBranch = el('span', { class: 'branch' }, state.branch || 'AXION Remote');
    const settingsBtn = el('button', { class: 'btn icon ghost', type: 'button', 'aria-label': 'Connection settings', onClick: () => { state.showSettings = true; renderModal(); } }, icon('settings', 18));

    const messagesEl = el('div', { class: 'messages', id: 'messages' });
    const activitiesEl = el('div', { class: 'activities', id: 'activities' });
    const typingEl = el('div', { class: 'activities', id: 'typing', style: 'display:none' },
      el('div', { class: 'activity running' }, el('div', { class: 'activity-head' }, el('span', { class: 'activity-dot' }), el('span', { class: 'label' }, 'Working'), el('span', { class: 'typing' }, el('span'), el('span'), el('span')))));

    const composer = el('textarea', { rows: '1', placeholder: 'Ask AXION to do something…', 'aria-label': 'Message' });
    composer.addEventListener('input', () => { autoGrow(); updateComposer(); });
    composer.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        sendMessage();
      }
    });
    const sendBtn = el('button', { class: 'send', type: 'button', 'aria-label': 'Send', onClick: () => { if (state.running) stopTurn(); else sendMessage(); } }, icon('send', 20));
    const paceSelect = el('select', { 'aria-label': 'Pace', onChange: () => { state.pace = paceSelect.value; localStorage.setItem(STORAGE.pace, state.pace); } },
      ['Balanced', 'Step', 'Batch'].map((p) => el('option', { value: p, selected: p === state.pace }, p)));
    const paceRow = el('div', { class: 'pace-row' }, el('span', {}, 'Pace'), paceSelect, el('span', { style: 'margin-left:auto' }, 'Enter sends · Shift+Enter newline'));

    const chatPanel = el('section', { class: 'tab-panel' + (state.tab === 'chat' ? ' active' : ''), dataset: { tab: 'chat' } },
      messagesEl, activitiesEl, typingEl, paceRow,
      el('div', { class: 'composer' }, composer, sendBtn),
    );

    const changesPanel = el('section', { class: 'tab-panel' + (state.tab === 'changes' ? ' active' : ''), dataset: { tab: 'changes' } },
      el('div', { class: 'panel-scroll', id: 'changes-panel' }));
    const statusPanel = el('section', { class: 'tab-panel' + (state.tab === 'status' ? ' active' : ''), dataset: { tab: 'status' } },
      el('div', { class: 'panel-scroll', id: 'status-panel' }));

    const navButtons = {};
    const nav = el('nav', { class: 'nav' },
      [
        ['chat', 'Chat', 'chat'],
        ['changes', 'Changes', 'changes'],
        ['status', 'Status', 'status'],
      ].map(([id, label, iconName]) => {
        const button = el('button', { type: 'button', class: id === state.tab ? 'active' : '', onClick: () => switchTab(id) },
          icon(iconName, 21), el('span', {}, label));
        navButtons[id] = button;
        return button;
      }));

    const topbar = el('header', { class: 'topbar' },
      el('img', { src: 'icon.svg', alt: '', style: 'width:30px;height:30px;border-radius:9px' }),
      el('div', { class: 'ws' }, wsName, wsBranch),
      statusDot, settingsBtn,
    );

    const shell = el('div', { class: 'shell' }, topbar, el('main', { class: 'view' }, chatPanel, changesPanel, statusPanel), nav);
    app.replaceChildren(shell);
    if (!document.getElementById('modal-root')) document.body.append(el('div', { id: 'modal-root' }));

    els = { statusDot, wsName, wsBranch, messagesEl, activitiesEl, typingEl, composer, sendBtn, paceSelect, chatPanel, changesPanel, statusPanel, changesBody: changesPanel.firstChild, statusBody: statusPanel.firstChild, navButtons };
    updateConnectionDot();
    updateChat();
    updateComposer();
  }

  function switchTab(tab) {
    state.tab = tab;
    for (const [id, panel] of [['chat', els.chatPanel], ['changes', els.changesPanel], ['status', els.statusPanel]]) {
      panel.classList.toggle('active', id === tab);
      els.navButtons[id].classList.toggle('active', id === tab);
    }
    if (tab === 'changes') loadChanges();
    if (tab === 'status') loadStatus();
  }

  function updateConnectionDot() {
    if (!els.statusDot) return;
    els.statusDot.className = 'status-dot ' + (state.connected ? (state.running ? 'busy' : 'on') : 'off');
    els.statusDot.title = state.connected ? (state.running ? 'Working' : 'Connected') : 'Reconnecting…';
  }

  function autoGrow() {
    if (!els.composer) return;
    els.composer.style.height = 'auto';
    els.composer.style.height = Math.min(els.composer.scrollHeight, 150) + 'px';
  }

  function updateComposer() {
    if (!els.sendBtn) return;
    els.sendBtn.replaceChildren(icon(state.running ? 'stop' : 'send', 20));
    els.sendBtn.classList.toggle('stop', state.running);
    els.sendBtn.setAttribute('aria-label', state.running ? 'Stop' : 'Send');
    els.sendBtn.disabled = !state.running && !(els.composer && els.composer.value.trim().length > 0);
    updateConnectionDot();
  }

  function updateChat() {
    if (!els.messagesEl) return;
    const nearBottom = window.innerHeight + window.scrollY >= document.body.scrollHeight - 220;
    els.messagesEl.replaceChildren();
    if (state.messages.length === 0) {
      els.messagesEl.append(el('div', { class: 'empty-chat' },
        el('img', { src: 'icon.svg', alt: '' }),
        el('h2', {}, state.workspaceName ? `Connected to ${state.workspaceName}` : 'AXION Remote'),
        el('p', {}, 'Ask the agent to build, fix, test or explain something in your workspace. Approvals appear right here.'),
        el('div', { class: 'suggestions' },
          ['Explain this project', 'Run the tests', 'Fix the last error'].map((text) =>
            el('button', { type: 'button', onClick: () => { els.composer.value = text; autoGrow(); updateComposer(); els.composer.focus(); } }, text))),
      ));
    }
    for (const msg of state.messages) {
      const cls = 'msg ' + msg.role + (msg.error ? ' err' : '');
      const node = el('div', { class: cls }, msg.content);
      if (msg.role === 'assistant' && msg.createdAt) node.append(el('span', { class: 'meta' }, timeShort(msg.createdAt)));
      els.messagesEl.append(node);
    }
    updateActivities();
    if (nearBottom) window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  }

  function updateActivities() {
    if (!els.activitiesEl) return;
    const nearBottom = window.innerHeight + window.scrollY >= document.body.scrollHeight - 220;
    els.activitiesEl.replaceChildren();
    const recentActivities = state.activities.slice(-12);
    const recentIds = new Set(recentActivities.map((a) => a.id));
    const commandActivities = state.activities
      .filter((a) => a.type === 'CommandCompleted' && a.commandKind === 'RunCommand')
      .slice(-3)
      .filter((a) => !recentIds.has(a.id));
    const commandIds = new Set(commandActivities.map((a) => a.id));
    const shownActivities = commandActivities.length > 0
      ? state.activities.filter((a) => recentIds.has(a.id) || commandIds.has(a.id))
      : recentActivities;
    for (const activity of shownActivities) {
      const status = activity.status === 'failed' ? 'failed' : activity.status === 'completed' ? 'completed' : 'running';
      const isTerminal = activity.type === 'CommandCompleted' && activity.commandKind === 'RunCommand';
      const head = el('div', { class: 'activity-head' },
        el('span', { class: 'activity-dot' }),
        el('span', { class: 'label' }, activity.label || activity.type || 'Activity'),
        el('span', { class: 'detail' }, activity.detail || activity.description || ''),
      );
      if (isTerminal && typeof activity.exitCode === 'number') {
        head.append(el('span', { class: 'exit' }, 'exit ' + activity.exitCode));
      }
      const node = el('div', { class: 'activity ' + status }, head);
      if (isTerminal && activity.output && activity.output.trim().length > 0) {
        node.append(el('pre', { class: 'terminal' }, activity.output.trim().slice(0, 4000)));
      }
      els.activitiesEl.append(node);
    }
    if (els.typingEl) els.typingEl.style.display = state.running ? '' : 'none';
    if (nearBottom && state.running) window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  }

  async function sendMessage() {
    if (!els.composer || state.running) return;
    const text = els.composer.value.trim();
    if (!text) return;
    els.composer.value = '';
    autoGrow();
    state.messages.push({ role: 'user', content: text, createdAt: new Date().toISOString() });
    state.localTurnRequest = text;
    state.running = true;
    state.activities = [];
    updateChat();
    updateComposer();
    try {
      await apiCall('turn.run', { sessionId: state.sessionId, request: text, pace: state.pace });
    } catch (err) {
      if (err.code === 'AXION_BUSY') {
        state.messages.push({ role: 'system', content: 'A turn is already running. Stop it before sending another request.', error: true, createdAt: new Date().toISOString() });
      } else {
        state.messages.push({ role: 'system', content: err.message || String(err), error: true, createdAt: new Date().toISOString() });
      }
      updateChat();
    } finally {
      state.running = false;
      state.localTurnRequest = null;
      updateComposer();
      updateActivities();
    }
  }

  async function stopTurn() {
    try { await apiCall('turn.cancel', { sessionId: state.sessionId }); }
    catch (err) { toast(err.message || String(err), true); }
  }

  async function refreshWorkspace() {
    if (!state.baseUrl) return;
    try {
      const inspect = await apiCall('workspace.inspect', {});
      applyInspect(inspect);
      if (state.tab === 'changes') await loadChanges();
      if (state.tab === 'status') await loadStatus();
    } catch (err) {
      if (err.code === 'AXION_NO_WORKSPACE') {
        state.workspaceName = '';
        if (els.wsName) els.wsName.textContent = 'No workspace';
        if (els.wsBranch) els.wsBranch.textContent = 'Open a project on desktop';
      }
    }
  }

  function applyInspect(inspect) {
    state.inspect = inspect;
    if (!inspect) return;
    state.workspace = inspect.path || state.workspace;
    state.workspaceName = inspect.name || '';
    state.branch = (inspect.git && inspect.git.currentBranch) || (inspect.capabilities && inspect.capabilities.currentBranch) || '';
    if (els.wsName) els.wsName.textContent = state.workspaceName || 'Workspace';
    if (els.wsBranch) els.wsBranch.textContent = state.branch ? `⎇ ${state.branch}` : 'AXION Remote';
    if (state.messages.length === 0) updateChat();
  }

  // ------------------------------------------------------------------ changes tab

  async function loadChanges() {
    if (!els.changesBody) return;
    els.changesBody.replaceChildren(el('div', { class: 'empty-state' }, 'Loading changes…'));
    try {
      const git = await apiCall('git.status', {});
      state.git = git;
      renderChanges();
    } catch (err) {
      els.changesBody.replaceChildren(
        el('div', { class: 'panel-head' }, el('div', {}, el('h2', {}, 'Changes'), el('p', {}, 'Git status')), el('button', { class: 'btn icon sm', type: 'button', onClick: loadChanges }, icon('refresh', 16))),
        el('div', { class: 'empty-state' }, err.message || 'Could not load changes.'),
      );
    }
  }

  function renderChanges() {
    const body = els.changesBody;
    if (!body) return;
    body.replaceChildren();
    const git = state.git;
    const header = el('div', { class: 'panel-head' },
      el('div', {}, el('h2', {}, 'Changes'), el('p', {}, git && git.isRepository ? `${git.branch || 'detached'} · ${(git.changes || []).length} change${(git.changes || []).length === 1 ? '' : 's'}` : 'Git status')),
      el('button', { class: 'btn icon sm', type: 'button', 'aria-label': 'Refresh changes', onClick: loadChanges }, icon('refresh', 16)));
    body.append(header);

    if (!git || !git.isRepository) {
      body.append(el('div', { class: 'empty-state' }, (git && git.error) || 'This workspace is not a git repository.'));
      return;
    }
    const changes = git.changes || [];
    if (changes.length === 0) {
      body.append(el('div', { class: 'empty-state' }, 'Working tree is clean.'));
      return;
    }
    for (const change of changes) {
      body.append(el('button', {
        class: 'change-item',
        type: 'button',
        onClick: () => openFile(change.path),
      },
        el('span', { class: 'pill ' + (change.status || 'modified') }, change.status || 'changed'),
        el('span', { class: 'path' }, change.path),
      ));
    }

    if (state.diff) {
      const diff = state.diff;
      const card = el('div', { class: 'card' },
        el('div', { class: 'panel-head', style: 'margin-bottom:8px' },
          el('h3', { style: 'margin:0' }, diff.path),
          el('button', { class: 'btn sm ghost', type: 'button', onClick: () => { state.diff = null; renderChanges(); } }, 'Close')),
      );
      if (diff.binary) {
        card.append(el('div', { class: 'empty-state' }, 'Binary file — no text diff.'));
      } else {
        const pre = el('pre', { class: 'diff' });
        const lines = diffLines(diff.oldText || '', diff.newText || '');
        for (const line of lines) {
          pre.append(el('span', { class: line.t }, (line.t === 'add' ? '+ ' : line.t === 'del' ? '- ' : '  ') + line.s));
        }
        card.append(pre);
        if (diff.oldTruncated || diff.newTruncated) card.append(el('p', { class: 'hint', style: 'margin:8px 0 0;color:var(--faint);font-size:11.5px' }, 'Diff was truncated for large files.'));
      }
      body.append(card);
    }
  }

  async function openFile(path) {
    try {
      state.diff = await apiCall('git.file', { file: path });
      renderChanges();
      if (els.changesBody && els.changesBody.lastChild) els.changesBody.lastChild.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      toast(err.message || String(err), true);
    }
  }

  function diffLines(oldText, newText) {
    const a = oldText.length ? oldText.split('\n') : [];
    const b = newText.length ? newText.split('\n') : [];
    if (a.length * b.length > 1_200_000) {
      return [
        ...a.map((s) => ({ t: 'del', s })),
        ...b.map((s) => ({ t: 'add', s })),
      ];
    }
    const n = a.length;
    const m = b.length;
    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const out = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { out.push({ t: 'ctx', s: a[i] }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ t: 'del', s: a[i] }); i++; }
      else { out.push({ t: 'add', s: b[j] }); j++; }
    }
    while (i < n) out.push({ t: 'del', s: a[i++] });
    while (j < m) out.push({ t: 'add', s: b[j++] });
    return out;
  }

  // ------------------------------------------------------------------ status tab

  async function loadStatus() {
    if (!els.statusBody) return;
    els.statusBody.replaceChildren(el('div', { class: 'empty-state' }, 'Loading status…'));
    try {
      const [inspect, browser, remote, status] = await Promise.all([
        apiCall('workspace.inspect', {}).catch((err) => ({ error: err.message })),
        apiCall('browser.status', {}).catch((err) => ({ error: err.message })),
        apiCall('remote.status', {}).catch(() => state.remote),
        apiFetch('/api/status', { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
      ]);
      if (!inspect.error) applyInspect(inspect);
      state.browser = browser;
      state.remote = remote || state.remote;
      state.connection = status;
      renderStatus();
    } catch (err) {
      els.statusBody.replaceChildren(el('div', { class: 'empty-state' }, err.message || 'Could not load status.'));
    }
  }

  function kv(key, value) {
    return el('div', { class: 'kv' }, el('span', { class: 'k' }, key), el('span', { class: 'v' }, value === null || value === undefined || value === '' ? '—' : String(value)));
  }

  function copyRow(label, value) {
    const input = el('input', { type: 'text', readonly: true, value: value || '' });
    const button = el('button', {
      class: 'btn icon sm',
      type: 'button',
      'aria-label': `Copy ${label}`,
      onClick: async () => {
        try {
          await navigator.clipboard.writeText(value || '');
          toast(`${label} copied`);
        } catch {
          input.select();
          document.execCommand('copy');
          toast(`${label} copied`);
        }
      },
    }, icon('copy', 16));
    return el('div', {}, el('div', { class: 'field', style: 'margin-bottom:0' }, el('label', {}, label)), el('div', { class: 'copy-row' }, input, button));
  }

  function renderStatus() {
    const body = els.statusBody;
    if (!body) return;
    body.replaceChildren();
    body.append(el('div', { class: 'panel-head' },
      el('div', {}, el('h2', {}, 'Status'), el('p', {}, 'Workspace, browser and connection')),
      el('button', { class: 'btn icon sm', type: 'button', 'aria-label': 'Refresh status', onClick: loadStatus }, icon('refresh', 16))));

    const inspect = state.inspect;
    if (inspect && !inspect.error) {
      const git = inspect.git || {};
      const caps = inspect.capabilities || {};
      const session = inspect.session || {};
      body.append(el('div', { class: 'card' },
        el('h3', {}, 'Workspace'),
        kv('Name', inspect.name),
        kv('Path', inspect.path),
        kv('Branch', git.currentBranch || caps.currentBranch),
        kv('Repository', git.isRepository ? 'yes' : 'no'),
        kv('Dirty', git.isDirty ? 'yes' : 'no'),
        kv('Agent branch', caps.isAgentBranch ? 'yes' : 'no'),
        kv('Turn', session.exists ? session.turn : 0),
        kv('Backups', inspect.backups ? inspect.backups.count : 0),
      ));
      if (Array.isArray(inspect.tools) && inspect.tools.length > 0) {
        body.append(el('div', { class: 'card' },
          el('h3', {}, 'Tools'),
          el('div', { class: 'tools' }, inspect.tools.map((tool) =>
            el('span', { class: 'pill ' + (tool.state === 'Available' ? 'added' : tool.state === 'Missing' ? 'deleted' : 'modified') },
              `${tool.tool}${tool.version ? ' ' + tool.version : ''} · ${tool.state}`))),
        ));
      }
    } else if (inspect && inspect.error) {
      body.append(el('div', { class: 'card' }, el('h3', {}, 'Workspace'), el('p', { style: 'margin:0;color:var(--muted)' }, inspect.error)));
    }

    const browser = state.browser;
    if (browser && !browser.error) {
      body.append(el('div', { class: 'card' },
        el('h3', {}, 'Browser'),
        kv('Connected', browser.connected ? 'yes' : 'no'),
        kv('Owned by agent', browser.ownedByAgent ? 'yes' : 'no'),
        kv('Processes', browser.processCount),
        kv('Window mode', browser.windowMode),
        kv('Debug port', browser.debugPort),
        kv('Auto launch', browser.autoLaunchChrome ? 'yes' : 'no'),
        kv('Chrome', browser.detectedChromePath || browser.configuredChromePath || 'not found'),
      ));
    } else if (browser && browser.error) {
      body.append(el('div', { class: 'card' }, el('h3', {}, 'Browser'), el('p', { style: 'margin:0;color:var(--muted)' }, browser.error)));
    }

    const remote = state.remote || {};
    const lan = Array.isArray(remote.lanUrls) ? remote.lanUrls : [];
    body.append(el('div', { class: 'card' },
      el('h3', {}, 'Remote access'),
      kv('Listening', remote.enabled ? 'yes' : 'no'),
      kv('Port', remote.port),
      kv('Clients', remote.clients),
      copyRow('Remote token', remote.token || state.token),
      ...(lan.length ? [copyRow('LAN address', lan[0])] : []),
    ));

    body.append(el('div', { class: 'card' },
      el('h3', {}, 'Session'),
      kv('Session id', state.sessionId),
      kv('Connection', state.connected ? 'connected' : 'reconnecting'),
      el('div', { class: 'actions', style: 'display:flex;gap:8px;margin-top:12px;flex-wrap:wrap' },
        el('button', { class: 'btn sm', type: 'button', onClick: () => { state.messages = []; state.activities = []; state.sessionId = newSessionId(); updateChat(); toast('Started a new chat session'); } }, 'New chat session'),
        el('button', { class: 'btn sm', type: 'button', onClick: () => { state.showSettings = true; renderModal(); } }, 'Connection settings'),
        el('button', { class: 'btn sm danger', type: 'button', onClick: disconnect }, 'Disconnect'),
      )));
  }

  function disconnect() {
    if (sse) { sse.close(); sse = null; }
    localStorage.removeItem(STORAGE.token);
    state.token = '';
    state.connected = false;
    state.messages = [];
    state.activities = [];
    state.pendingUi = null;
    state.inspect = null;
    state.browser = null;
    state.git = null;
    state.diff = null;
    renderModal();
    renderConnect();
  }

  // ------------------------------------------------------------------ modal (approvals + settings)

  function renderModal() {
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.replaceChildren();
    if (state.pendingUi) root.append(buildUiModal(state.pendingUi));
    else if (state.showSettings) root.append(buildSettingsModal());
  }

  function modalBackdrop(content, onBackdrop) {
    return el('div', { class: 'modal-backdrop', onClick: (event) => { if (event.target === event.currentTarget && onBackdrop) onBackdrop(); } }, content);
  }

  function buildUiModal(ui) {
    const method = ui.method || '';
    const params = ui.parameters || ui.params || {};
    let modal;
    if (method === 'ui.confirm') {
      modal = el('div', { class: 'modal' },
        el('h2', {}, icon('alert', 19), params.title || 'Approval required'),
        params.details ? el('div', { class: 'details' }, params.details) : null,
        el('p', {}, 'AXION is waiting for your decision. Nothing runs until you approve.'),
        el('div', { class: 'actions' },
          el('button', { class: 'btn', type: 'button', onClick: () => respondUi({ approved: false }) }, 'Deny'),
          el('button', { class: 'btn primary', type: 'button', onClick: () => respondUi({ approved: true }) }, icon('check', 16), 'Approve'),
        ));
    } else if (method === 'ui.ask') {
      const input = el('textarea', { rows: '3', placeholder: 'Your answer…', 'aria-label': 'Answer' });
      modal = el('div', { class: 'modal' },
        el('h2', {}, 'AXION has a question'),
        el('p', {}, params.question || ''),
        el('div', { class: 'field' }, input),
        el('div', { class: 'actions' },
          el('button', { class: 'btn', type: 'button', onClick: () => respondUi('') }, 'Skip'),
          el('button', { class: 'btn primary', type: 'button', onClick: () => respondUi(input.value) }, 'Send answer'),
        ));
    } else if (method === 'ui.choice') {
      const options = Array.isArray(params.options) ? params.options : [];
      modal = el('div', { class: 'modal' },
        el('h2', {}, params.title || 'Choose an option'),
        el('div', { class: 'options' }, options.map((option) =>
          el('button', {
            class: 'btn' + (option.id === params.defaultId ? ' primary' : ''),
            type: 'button',
            onClick: () => respondUi({ selectedId: option.id, cancelled: false }),
          }, el('span', {}, option.label || option.id, option.description ? el('span', { class: 'desc' }, option.description) : null)))),
        el('div', { class: 'actions' },
          el('button', { class: 'btn ghost', type: 'button', onClick: () => respondUi({ selectedId: null, cancelled: true }) }, 'Cancel'),
        ));
    } else {
      modal = el('div', { class: 'modal' },
        el('h2', {}, 'AXION needs input'),
        el('p', {}, `Unsupported request: ${method}`),
        el('div', { class: 'actions' }, el('button', { class: 'btn', type: 'button', onClick: () => respondUi({}) }, 'Dismiss')));
    }
    return modalBackdrop(modal);
  }

  async function respondUi(result) {
    const ui = state.pendingUi;
    if (!ui) return;
    state.pendingUi = null;
    renderModal();
    try {
      const response = await apiFetch('/api/ui', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: ui.id, result }),
      });
      if (!response.ok) toast('Could not deliver the answer. It may have expired.', true);
    } catch (err) {
      toast(err.message || String(err), true);
    }
  }

  function buildSettingsModal() {
    const baseInput = el('input', { type: 'url', inputmode: 'url', value: state.baseUrl });
    const tokenInput = el('input', { type: 'password', autocomplete: 'off', value: state.token });
    const close = () => { state.showSettings = false; renderModal(); };
    const save = async () => {
      const base = normalizeBase(baseInput.value);
      const token = tokenInput.value.trim();
      if (!base || !token) { toast('Both address and token are required.', true); return; }
      try {
        await verifyConnection(base, token);
        state.baseUrl = base;
        state.token = token;
        localStorage.setItem(STORAGE.server, base);
        localStorage.setItem(STORAGE.token, token);
        state.showSettings = false;
        renderModal();
        openSse();
        refreshWorkspace();
        toast('Connection updated');
      } catch (err) {
        toast(err.message || String(err), true);
      }
    };
    return modalBackdrop(el('div', { class: 'modal' },
      el('h2', {}, 'Connection settings'),
      el('div', { class: 'field' }, el('label', {}, 'AXION address'), baseInput),
      el('div', { class: 'field' }, el('label', {}, 'Remote token'), tokenInput),
      el('div', { class: 'actions' },
        el('button', { class: 'btn ghost', type: 'button', onClick: close }, 'Cancel'),
        el('button', { class: 'btn primary', type: 'button', onClick: save }, 'Save'),
      )), close);
  }

  // ------------------------------------------------------------------ boot

  function boot() {
    const params = new URLSearchParams(location.search);
    const queryToken = params.get('token');
    if (queryToken) {
      localStorage.setItem(STORAGE.token, queryToken.trim());
      params.delete('token');
      const query = params.toString();
      history.replaceState(null, '', location.pathname + (query ? '?' + query : '') + location.hash);
    }
    state.token = localStorage.getItem(STORAGE.token) || '';
    state.baseUrl = normalizeBase(localStorage.getItem(STORAGE.server) || storedServerDefault());

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }

    renderToast();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.baseUrl && state.token && !state.connected) {
        openSse();
        refreshWorkspace();
      }
    });
    if (state.baseUrl && state.token) {
      state.connecting = true;
      renderConnect();
      verifyConnection(state.baseUrl, state.token)
        .then((status) => {
          state.connecting = false;
          state.remote = status.remote || null;
          state.workspace = status.workspace || '';
          state.connected = true;
          renderShell();
          openSse();
          refreshWorkspace();
        })
        .catch(() => {
          state.connecting = false;
          state.connected = false;
          renderConnect();
        });
    } else {
      renderConnect();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
