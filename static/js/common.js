/* ============================================================
   СМАРТ-ДРОП 2026 × KISELGRAM — общий клиент терминалов
   Топбар, PIN-клавиатура, тосты, рюкзак призов, авто-логин.
   ============================================================ */
(function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  const rawTerm = (params.get('term') || '').toLowerCase().trim();
  const lite = params.get('lite') === '1';
  if (lite) document.documentElement.classList.add('lite');

  const state = {
    pin: '',
    player: null,
    hooks: { onPlayer: null, onLogout: null, onLogin: null },
    pinBuf: '',
    pinBusy: false,
    pinOverlayOpen: false,
  };

  function termLabel() {
    if (!rawTerm) return '';
    const m = rawTerm.match(/^win[_-]?(\d+)$/);
    if (m) return 'WIN-' + m[1];
    return rawTerm.toUpperCase();
  }

  function money(n) {
    return Math.round(Number(n) || 0).toLocaleString('ru-RU');
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function safeGet(key) { try { return localStorage.getItem(key) || ''; } catch (e) { return ''; } }
  function safeSet(key, val) { try { localStorage.setItem(key, val); } catch (e) {} }
  function safeDel(key) { try { localStorage.removeItem(key); } catch (e) {} }

  /* ---------------- API ---------------- */
  async function api(url, opts) {
    opts = opts || {};
    const init = Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts);
    let res;
    try {
      res = await fetch(url, init);
    } catch (netErr) {
      const e = new Error('Нет связи с сервером. Проверь сеть.');
      e.status = 0;
      throw e;
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || !data || data.success === false) {
      const err = new Error((data && data.error) || ('Ошибка сервера (' + res.status + ')'));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  /* ---------------- Тосты ---------------- */
  function toast(msg, type, ms) {
    type = type || 'info';
    ms = ms || 3400;
    let box = document.getElementById('toasts');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toasts';
      box.className = 'toasts';
      document.body.appendChild(box);
    }
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    box.appendChild(t);
    while (box.children.length > 3) box.removeChild(box.firstChild);
    setTimeout(function () {
      t.classList.add('out');
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 260);
    }, ms);
  }

  /* ---------------- Топбар ---------------- */
  function buildTopbar(host, gameTitle) {
    const el = document.getElementById(host);
    if (!el) return;
    el.innerHTML =
      '<div class="tb-brand">' +
        '<div class="tb-logo">⚡</div>' +
        '<div>' +
          '<div class="tb-title">СМАРТ-ДРОП 2026 <span>× KISELGRAM</span></div>' +
          '<div class="tb-sub"><span class="tb-game" id="tbGame"></span><span class="tb-term" id="tbTerm"></span></div>' +
        '</div>' +
      '</div>' +
      '<div class="tb-right">' +
        '<div class="tb-player">' +
          '<div class="tb-ava">🎮</div>' +
          '<div><div class="tb-nick" id="tbNick">Гость</div><div class="tb-pin" id="tbPin">PIN — — — —</div></div>' +
        '</div>' +
        '<div class="tb-stat tb-bal" title="Баланс смартиков"><span>🪙</span><span id="tbBal">0</span></div>' +
        '<button class="tb-stat tb-prizes" id="tbPrizesBtn" type="button" title="Мои призы">🎁 Призы: <span id="tbPrizeCount">0</span></button>' +
        '<button class="btn tb-exit" id="tbExitBtn" type="button">СМЕНИТЬ ИГРОКА / ВЫЙТИ</button>' +
      '</div>';
    document.getElementById('tbGame').textContent = gameTitle || 'ИГРА';
    document.getElementById('tbTerm').textContent = termLabel();
    document.getElementById('tbPrizesBtn').addEventListener('click', openPrizes);
    document.getElementById('tbExitBtn').addEventListener('click', function () { logout(); });
  }

  function renderTopbar() {
    const p = state.player;
    const set = function (id, val) { const e = document.getElementById(id); if (e) e.textContent = val; };
    if (!p) {
      set('tbNick', 'Гость');
      set('tbPin', 'PIN — — — —');
      set('tbBal', '0');
      set('tbPrizeCount', '0');
      return;
    }
    set('tbNick', p.nickname);
    set('tbPin', 'PIN ' + p.pin);
    set('tbBal', money(p.balance));
    set('tbPrizeCount', String(p.prizes_count));
  }

  /* ---------------- PIN-оверлей ---------------- */
  let pinEls = null;

  function buildPinOverlay() {
    const root = document.createElement('div');
    root.className = 'pin-overlay';
    root.id = 'sdPinOverlay';
    root.innerHTML =
      '<div class="pin-card" id="sdPinCard">' +
        '<div class="pin-brand"><div class="tb-logo">⚡</div><div class="pin-brand-name">СМАРТ-ДРОП 2026 <span>× KISELGRAM</span></div></div>' +
        '<div class="pin-title">ВВЕДИ СВОЙ PIN</div>' +
        '<div class="pin-sub">Класс №6 • 1 смартик = 10 ₽</div>' +
        '<div class="pin-dots" id="sdPinDots">' +
          '<div class="pin-dot"></div><div class="pin-dot"></div><div class="pin-dot"></div><div class="pin-dot"></div>' +
        '</div>' +
        '<div class="pin-msg" id="sdPinMsg"></div>' +
        '<div class="pin-pad" id="sdPinPad">' +
          '<button class="pin-key" type="button" data-k="1">1</button>' +
          '<button class="pin-key" type="button" data-k="2">2</button>' +
          '<button class="pin-key" type="button" data-k="3">3</button>' +
          '<button class="pin-key" type="button" data-k="4">4</button>' +
          '<button class="pin-key" type="button" data-k="5">5</button>' +
          '<button class="pin-key" type="button" data-k="6">6</button>' +
          '<button class="pin-key" type="button" data-k="7">7</button>' +
          '<button class="pin-key" type="button" data-k="8">8</button>' +
          '<button class="pin-key" type="button" data-k="9">9</button>' +
          '<button class="pin-key fn" type="button" data-k="clear">СБРОС</button>' +
          '<button class="pin-key" type="button" data-k="0">0</button>' +
          '<button class="pin-key fn" type="button" data-k="back">⌫</button>' +
        '</div>' +
        '<div class="pin-hint">PIN из 4 цифр выдаёт кассир в <b>Классе №6</b>.<br>Можно вводить с клавиатуры и нажимать <b>Enter</b>.</div>' +
      '</div>';
    document.body.appendChild(root);

    const card = root.querySelector('#sdPinCard');
    const dots = Array.prototype.slice.call(root.querySelectorAll('.pin-dot'));
    pinEls = { root: root, card: card, dots: dots, msg: root.querySelector('#sdPinMsg') };

    root.querySelector('#sdPinPad').addEventListener('click', function (ev) {
      const btn = ev.target.closest('.pin-key');
      if (!btn || state.pinBusy) return;
      pressKey(btn.getAttribute('data-k'));
    });
  }

  function renderPinDots() {
    if (!pinEls) return;
    const val = state.pinBuf;
    pinEls.dots.forEach(function (d, i) {
      d.textContent = val[i] || '';
      d.classList.toggle('filled', i < val.length);
    });
  }

  function pinMsg(text, type) {
    if (!pinEls) return;
    pinEls.msg.textContent = text || '';
    pinEls.msg.className = 'pin-msg' + (type ? ' ' + type : '');
  }

  function pinShake() {
    if (!pinEls) return;
    pinEls.card.classList.remove('shake');
    void pinEls.card.offsetWidth;
    pinEls.card.classList.add('shake');
  }

  function showPin(msg, type) {
    if (!pinEls) return;
    state.pinOverlayOpen = true;
    pinEls.root.classList.add('show');
    state.pinBuf = '';
    renderPinDots();
    pinMsg(msg || '', type || 'info');
  }

  function hidePin() {
    if (!pinEls) return;
    state.pinOverlayOpen = false;
    pinEls.root.classList.remove('show');
    state.pinBuf = '';
    renderPinDots();
  }

  function pressKey(k) {
    if (k === 'clear') {
      state.pinBuf = '';
      renderPinDots();
      pinMsg('');
      return;
    }
    if (k === 'back') {
      state.pinBuf = state.pinBuf.slice(0, -1);
      renderPinDots();
      return;
    }
    if (k === 'enter') {
      submitPin();
      return;
    }
    if (/^[0-9]$/.test(k) && state.pinBuf.length < 4) {
      state.pinBuf += k;
      renderPinDots();
      if (state.pinBuf.length === 4) setTimeout(submitPin, 90);
    }
  }

  async function submitPin() {
    if (state.pinBusy || state.pinOverlayOpen === false) return;
    if (state.pinBuf.length < 4) {
      pinMsg('Введи все 4 цифры PIN', '');
      pinShake();
      return;
    }
    const pin = state.pinBuf;
    state.pinBusy = true;
    pinMsg('Проверяем PIN…', 'info');
    try {
      const d = await api('/api/player/login', { method: 'POST', body: JSON.stringify({ pin: pin }) });
      state.pin = pin;
      safeSet('sd_pin', pin);
      setPlayer(d.player);
      hidePin();
      if (state.hooks.onLogin) { try { state.hooks.onLogin(d.player); } catch (e) {} }
    } catch (e) {
      state.pinBuf = '';
      renderPinDots();
      pinMsg(e.message || 'PIN не найден', '');
      pinShake();
    } finally {
      state.pinBusy = false;
    }
  }

  /* ---------------- Игрок ---------------- */
  function setPlayer(p) {
    state.player = p;
    renderTopbar();
    if (state.hooks.onPlayer) { try { state.hooks.onPlayer(p); } catch (e) {} }
    const modal = document.getElementById('sdPrizeModal');
    if (modal && modal.classList.contains('show')) renderPrizeModal();
  }

  async function refresh() {
    if (!state.pin) return null;
    try {
      const d = await api('/api/player/' + encodeURIComponent(state.pin));
      setPlayer(d.player);
      return d.player;
    } catch (e) {
      if (e.status === 404) forceLogout('PIN не найден. Введи PIN заново.');
      return null;
    }
  }

  function forceLogout(msg, type) {
    const had = !!state.pin;
    state.pin = '';
    state.player = null;
    safeDel('sd_pin');
    renderTopbar();
    if (state.hooks.onLogout) { try { state.hooks.onLogout(); } catch (e) {} }
    showPin(msg || (had ? 'Введи PIN игрока' : ''), type || 'info');
  }

  function logout() {
    forceLogout('Введи PIN следующего игрока', 'info');
  }

  /* ---------------- Игра ---------------- */
  async function play(payload) {
    if (!state.pin) {
      const e = new Error('Сначала введи PIN');
      e.status = 0;
      throw e;
    }
    try {
      const d = await api('/api/game/play', {
        method: 'POST',
        body: JSON.stringify(Object.assign({ pin: state.pin }, payload)),
      });
      setPlayer(d.player);
      return d;
    } catch (e) {
      if (e.status === 404) forceLogout('Игрок не найден — введи PIN заново');
      throw e;
    }
  }

  /* ---------------- Модалка призов ---------------- */
  function buildPrizeModal() {
    const root = document.createElement('div');
    root.className = 'modal-overlay';
    root.id = 'sdPrizeModal';
    root.innerHTML =
      '<div class="modal" role="dialog" aria-modal="true">' +
        '<div class="modal-head">' +
          '<div class="modal-title">🎁 Мои призы</div>' +
          '<button class="modal-x" type="button" id="sdPrizeClose" aria-label="Закрыть">✕</button>' +
        '</div>' +
        '<div id="sdPrizeBody"></div>' +
        '<div class="modal-note">Подойди в <b>Класс №6</b>, назови кассиру свой PIN — и забери конфеты. Баланс смартиков тоже можно потратить на игры или обменять у кассира.</div>' +
      '</div>';
    document.body.appendChild(root);
    root.addEventListener('click', function (ev) {
      if (ev.target === root) closePrizes();
    });
    root.querySelector('#sdPrizeClose').addEventListener('click', closePrizes);
  }

  function renderPrizeModal() {
    const bodyEl = document.getElementById('sdPrizeBody');
    if (!bodyEl) return;
    const p = state.player;
    const prizes = (p && p.prizes) || [];
    if (!prizes.length) {
      bodyEl.innerHTML = '<div class="empty-note">Пока пусто. Выигрывай конфеты на автоматах — они появятся здесь!</div>';
      return;
    }
    bodyEl.innerHTML = '<div class="prize-list">' + prizes.map(function (pr) {
      return '<div class="prize-row">' +
        '<div class="prize-emoji">' + esc(pr.emoji || '🎁') + '</div>' +
        '<div><div class="prize-name">' + esc(pr.name) + '</div>' +
        '<div class="prize-meta">' + esc(pr.time || '') + ' • ' + esc((pr.note || 'ждёт в Классе №6')) + '</div></div>' +
      '</div>';
    }).join('') + '</div>';
  }

  function openPrizes() {
    const modal = document.getElementById('sdPrizeModal');
    if (!modal) return;
    renderPrizeModal();
    modal.classList.add('show');
    if (state.pin) refresh();
  }

  function closePrizes() {
    const modal = document.getElementById('sdPrizeModal');
    if (modal) modal.classList.remove('show');
  }

  function prizeModalOpen() {
    const modal = document.getElementById('sdPrizeModal');
    return !!(modal && modal.classList.contains('show'));
  }

  /* ---------------- Клавиатура ---------------- */
  function bindGlobals() {
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        if (prizeModalOpen()) { closePrizes(); }
        return;
      }
      if (prizeModalOpen()) return;
      if (!state.pinOverlayOpen) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (/^[0-9]$/.test(ev.key)) {
        ev.preventDefault();
        if (!state.pinBusy) pressKey(ev.key);
      } else if (ev.key === 'Backspace') {
        ev.preventDefault();
        if (!state.pinBusy) pressKey('back');
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        if (!state.pinBusy) pressKey('enter');
      } else if (ev.key === 'Delete') {
        ev.preventDefault();
        if (!state.pinBusy) pressKey('clear');
      }
    }, true);
  }

  /* ---------------- Инициализация ---------------- */
  async function init(opts) {
    opts = opts || {};
    state.hooks.onPlayer = opts.onPlayer || null;
    state.hooks.onLogout = opts.onLogout || null;
    state.hooks.onLogin = opts.onLogin || null;

    if (!document.getElementById('sdPinOverlay')) {
      buildTopbar(opts.topbarHost || 'topbar', opts.gameTitle || 'ИГРА');
      buildPrizeModal();
      buildPinOverlay();
      bindGlobals();
    } else {
      renderTopbar();
    }

    setInterval(function () {
      if (state.pin && !document.hidden && !state.pinBusy) refresh();
    }, 5000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.pin) refresh();
    });

    const saved = safeGet('sd_pin');
    if (/^[0-9]{4}$/.test(saved)) {
      state.pin = saved;
      try {
        const d = await api('/api/player/' + encodeURIComponent(saved));
        setPlayer(d.player);
        hidePin();
        return;
      } catch (e) {
        state.pin = '';
        safeDel('sd_pin');
      }
    }
    showPin('Касса в Классе №6 выдаст PIN за 10 секунд', 'info');
  }

  window.SD = {
    init: init,
    api: api,
    play: play,
    toast: toast,
    money: money,
    esc: esc,
    refresh: refresh,
    logout: logout,
    openPrizes: openPrizes,
    isLoggedIn: function () { return !!state.player; },
    modalOpen: function () { return prizeModalOpen() || state.pinOverlayOpen; },
    pinOverlayOpen: function () { return state.pinOverlayOpen; },
    player: function () { return state.player; },
    pin: function () { return state.pin; },
    term: rawTerm,
    termLabel: termLabel(),
    lite: lite,
    query: params,
  };
})();
