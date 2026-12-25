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
    voucherBusy: false,
    scan: { open: false, scanner: null },
    screensaver: {
      enabled: false, active: false, el: null, els: null,
      idleMs: 90000, idleTimer: null, clockTimer: null, pollTimer: null,
      fetching: false,
    },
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
        '<form class="tb-voucher" id="tbVoucherForm" autocomplete="off">' +
          '<input class="tb-voucher-input" id="tbVoucherInput" type="text" maxlength="16" placeholder="🥞 Ввести Д-КОД (например D-186)" aria-label="🥞 Ввести Д-КОД (например D-186)" title="🥞 Ввести Д-КОД (например D-186)" autocomplete="off" spellcheck="false">' +
          '<button class="tb-voucher-btn" id="tbVoucherBtn" type="submit">Активировать +5 🪙</button>' +
        '</form>' +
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
    const vForm = document.getElementById('tbVoucherForm');
    if (vForm) vForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      redeemTerminalVoucher();
    });
  }

  async function redeemTerminalVoucher() {
    if (state.voucherBusy) return;
    if (!state.pin) {
      toast('Сначала войди по PIN или D-коду', 'err');
      const vInput = document.getElementById('tbVoucherInput');
      if (vInput) vInput.focus();
      return;
    }
    const input = document.getElementById('tbVoucherInput');
    const btn = document.getElementById('tbVoucherBtn');
    const raw = String((input && input.value) || '').trim();
    if (!raw) {
      toast('Введи Д-код, например D-186', 'err');
      if (input) input.focus();
      return;
    }
    state.voucherBusy = true;
    if (btn) { btn.disabled = true; btn.textContent = 'Активируем…'; }
    try {
      const res = await fetch('/api/voucher/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: state.pin, voucher: raw }),
      });
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!res.ok || !data || data.ok === false) {
        throw new Error((data && data.error) || 'Не удалось активировать Д-код');
      }
      if (input) input.value = '';
      if (data.player) setPlayer(data.player);
      else refresh();
      toast('🥞 Д-код активирован! +5 🪙 • баланс ' + money(data.balance), 'ok', 4200);
    } catch (e) {
      toast('🥞 ' + (e.message || 'Не удалось активировать Д-код'), 'err');
    } finally {
      state.voucherBusy = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Активировать +5 🪙'; }
    }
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
        '<button class="pin-scan-btn" id="sdPinScanBtn" type="button">📷 Войти по D-коду с карточки</button>' +
        '<div class="pin-scan" id="sdPinScan">' +
          '<div class="pin-scan-frame">' +
            '<video id="sdScanVideo" muted playsinline></video>' +
            '<canvas id="sdScanCanvas" width="240" height="240"></canvas>' +
          '</div>' +
          '<div class="pin-msg info" id="sdScanMsg"></div>' +
          '<div class="pin-scan-actions">' +
            '<button class="pin-scan-retry hidden" id="sdScanRetry" type="button">🔄 Сканировать ещё раз</button>' +
            '<button class="pin-scan-back" id="sdScanBack" type="button">← Ввести PIN вручную</button>' +
          '</div>' +
        '</div>' +
        '<div class="pin-hint">PIN из 4 цифр выдаёт кассир в <b>Классе №6</b>.<br>Можно вводить с клавиатуры и нажимать <b>Enter</b>.</div>' +
      '</div>';
    document.body.appendChild(root);

    const card = root.querySelector('#sdPinCard');
    const dots = Array.prototype.slice.call(root.querySelectorAll('.pin-dot'));
    pinEls = {
      root: root, card: card, dots: dots, msg: root.querySelector('#sdPinMsg'),
      scanBtn: root.querySelector('#sdPinScanBtn'),
      scanWrap: root.querySelector('#sdPinScan'),
      scanVideo: root.querySelector('#sdScanVideo'),
      scanCanvas: root.querySelector('#sdScanCanvas'),
      scanMsg: root.querySelector('#sdScanMsg'),
      scanRetry: root.querySelector('#sdScanRetry'),
      scanBack: root.querySelector('#sdScanBack'),
    };

    root.querySelector('#sdPinPad').addEventListener('click', function (ev) {
      const btn = ev.target.closest('.pin-key');
      if (!btn || state.pinBusy) return;
      pressKey(btn.getAttribute('data-k'));
    });
    pinEls.scanBtn.addEventListener('click', openScan);
    pinEls.scanBack.addEventListener('click', closeScan);
    pinEls.scanRetry.addEventListener('click', startScan);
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
    hideScreensaver();
    closeScan();
    state.pinOverlayOpen = true;
    pinEls.root.classList.add('show');
    state.pinBuf = '';
    renderPinDots();
    pinMsg(msg || '', type || 'info');
  }

  function hidePin() {
    if (!pinEls) return;
    closeScan();
    state.pinOverlayOpen = false;
    pinEls.root.classList.remove('show');
    state.pinBuf = '';
    renderPinDots();
  }

  /* ---------------- Скринсейвер терминала ---------------- */
  function buildScreensaver() {
    const root = document.createElement('div');
    root.className = 'saver-overlay';
    root.id = 'sdSaver';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML =
      '<div class="saver-bg" aria-hidden="true">' +
        '<div class="saver-grid"></div>' +
        '<div class="saver-orb o1"></div>' +
        '<div class="saver-orb o2"></div>' +
        '<div class="saver-orb o3"></div>' +
      '</div>' +
      '<div class="saver-inner">' +
        '<header class="saver-head">' +
          '<div class="saver-brand">' +
            '<div class="saver-logo">⚡</div>' +
            '<div>' +
              '<div class="saver-name">СМАРТ-ДРОП 2026 <span>× KISELGRAM</span></div>' +
              '<div class="saver-tag">Благотворительная ярмарка • Класс №6 • 25 декабря 2026</div>' +
            '</div>' +
          '</div>' +
          '<div class="saver-clock"><b id="sdSaverClock">--:--</b><span>14:00–17:00</span></div>' +
        '</header>' +
        '<div class="saver-hero">' +
          '<div class="saver-kicker"><i></i> LIVE СТАТИСТИКА ЯРМАРКИ</div>' +
          '<h1 class="saver-title">ИГРАЙ <span>•</span> ВЫИГРЫВАЙ <span>•</span> ПОМОГАЙ</h1>' +
          '<p class="saver-sub">Слоты • Brawl Хватайка • Рулетка. 1 смартик = 10 ₽ — все призы ждут в Классе №6.</p>' +
        '</div>' +
        '<div class="saver-stats">' +
          '<div class="saver-stat s-cyan"><div class="saver-stat-ico">👥</div><div class="saver-stat-body"><b id="sdSaverPlayers">0</b><span>Игроков</span></div></div>' +
          '<div class="saver-stat s-gold"><div class="saver-stat-ico">🎮</div><div class="saver-stat-body"><b id="sdSaverGames">0</b><span>Игр сыграно</span></div></div>' +
          '<div class="saver-stat s-purple"><div class="saver-stat-ico">🎁</div><div class="saver-stat-body"><b id="sdSaverPrizes">0</b><span>Призов выиграно</span></div></div>' +
          '<div class="saver-stat s-pink"><div class="saver-stat-ico">👑</div><div class="saver-stat-body"><b id="sdSaverJackpots">0</b><span>Джекпотов</span></div></div>' +
          '<div class="saver-stat s-green"><div class="saver-stat-ico">🎒</div><div class="saver-stat-body"><b id="sdSaverUnclaimed">0</b><span>Ждут в Классе</span></div></div>' +
          '<div class="saver-stat s-orange"><div class="saver-stat-ico">🍬</div><div class="saver-stat-body"><b id="sdSaverStock">0</b><span>Конфет осталось</span></div></div>' +
        '</div>' +
        '<div class="saver-live"><span class="saver-live-dot"></span><span id="sdSaverFeed">Загружаем статистику ярмарки…</span></div>' +
        '<button class="saver-play" id="sdSaverPlay" type="button">' +
          '<span class="saver-play-ico">▶</span><span>НАЖМИ, ЧТОБЫ ИГРАТЬ</span>' +
        '</button>' +
        '<div class="saver-note">🎟 PIN выдаёт кассир в <b>Классе №6</b> • 📷 или отсканируй D-код карточки</div>' +
      '</div>';
    document.body.appendChild(root);

    const s = state.screensaver;
    s.el = root;
    s.els = {
      clock: root.querySelector('#sdSaverClock'),
      players: root.querySelector('#sdSaverPlayers'),
      games: root.querySelector('#sdSaverGames'),
      prizes: root.querySelector('#sdSaverPrizes'),
      jackpots: root.querySelector('#sdSaverJackpots'),
      unclaimed: root.querySelector('#sdSaverUnclaimed'),
      stock: root.querySelector('#sdSaverStock'),
      feed: root.querySelector('#sdSaverFeed'),
    };
    root.querySelector('#sdSaverPlay').addEventListener('click', function (ev) {
      ev.stopPropagation();
      wakeScreensaver();
    });
    root.addEventListener('click', function (ev) {
      if (ev.target.closest('button, a')) return;
      wakeScreensaver();
    });
  }

  function updateSaverClock() {
    const s = state.screensaver;
    if (!s.els || !s.els.clock) return;
    const d = new Date();
    s.els.clock.textContent =
      String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function renderSaverStats(data) {
    const s = state.screensaver;
    if (!s.els || !data) return;
    const m = data.main || {};
    const set = function (el, val) { if (el) el.textContent = val; };
    set(s.els.players, money(m.players));
    set(s.els.games, money(m.games));
    set(s.els.prizes, money(m.physical_prizes));
    set(s.els.jackpots, money(m.jackpots));
    set(s.els.unclaimed, money(m.unclaimed));

    const stock = Array.isArray(data.stock) ? data.stock : [];
    let left = 0;
    stock.forEach(function (row) { left += Math.max(0, Number(row.stock) || 0); });
    set(s.els.stock, money(left));

    const wins = Array.isArray(data.recent_wins) ? data.recent_wins : [];
    let feed = 'Сделай первый ход — статистика ярмарки обновится сразу';
    if (wins.length) {
      const w = wins[0] || {};
      feed = (w.emoji || '🎁') + ' ' + (w.nickname || 'Игрок') + ' — ' +
        (w.title || w.name || 'приз') + (w.is_jackpot ? ' • ДЖЕКПОТ!' : '') +
        (w.time ? ' • ' + w.time : '');
    }
    set(s.els.feed, feed);
  }

  async function pollSaver() {
    const s = state.screensaver;
    if (!s.active || document.hidden || s.fetching) return;
    s.fetching = true;
    try {
      const res = await fetch('/api/stats/live', {
        cache: 'no-store',
        headers: { 'Accept': 'application/json' },
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (s.active && data && data.success !== false) renderSaverStats(data);
    } catch (e) {
      /* тихо: на следующем тике попробуем снова */
    } finally {
      s.fetching = false;
    }
  }

  function startSaverTimers() {
    const s = state.screensaver;
    updateSaverClock();
    if (s.clockTimer) clearInterval(s.clockTimer);
    if (s.pollTimer) clearInterval(s.pollTimer);
    s.clockTimer = setInterval(updateSaverClock, 1000);
    s.pollTimer = setInterval(pollSaver, 4000);
    pollSaver();
  }

  function stopSaverTimers() {
    const s = state.screensaver;
    if (s.clockTimer) { clearInterval(s.clockTimer); s.clockTimer = null; }
    if (s.pollTimer) { clearInterval(s.pollTimer); s.pollTimer = null; }
  }

  function showScreensaver() {
    const s = state.screensaver;
    if (!s.enabled || !s.el) return;
    if (state.player) {
      forceLogout('Игрок ушёл от терминала — введи PIN следующего игрока', 'info');
    }
    closePrizes();
    hidePin();
    if (s.idleTimer) { clearTimeout(s.idleTimer); s.idleTimer = null; }
    s.active = true;
    s.el.classList.add('show');
    s.el.setAttribute('aria-hidden', 'false');
    startSaverTimers();
  }

  function hideScreensaver() {
    const s = state.screensaver;
    if (!s.active) return;
    s.active = false;
    if (s.el) {
      s.el.classList.remove('show');
      s.el.setAttribute('aria-hidden', 'true');
    }
    stopSaverTimers();
  }

  function scheduleSaverIdle() {
    const s = state.screensaver;
    if (!s.enabled) return;
    if (s.idleTimer) clearTimeout(s.idleTimer);
    s.idleTimer = setTimeout(function () {
      s.idleTimer = null;
      if (document.hidden || s.active || state.pinBusy) {
        scheduleSaverIdle();
        return;
      }
      showScreensaver();
    }, s.idleMs);
  }

  function wakeScreensaver() {
    const s = state.screensaver;
    if (!s.active) return;
    hideScreensaver();
    if (state.player) {
      forceLogout('Введи PIN следующего игрока', 'info');
    } else {
      showPin('Введи PIN игрока — или отсканируй D-код карточки', 'info');
    }
    scheduleSaverIdle();
  }

  function bindSaverActivity() {
    function activity() {
      if (!state.screensaver.enabled || state.screensaver.active) return;
      scheduleSaverIdle();
    }
    document.addEventListener('pointerdown', activity, true);
    document.addEventListener('keydown', activity, true);
    document.addEventListener('touchstart', activity, { capture: true, passive: true });
  }

  /* ---------------- D-код (3×3 матрица) ---------------- */
  function setScanMsg(text, type) {
    if (!pinEls) return;
    pinEls.scanMsg.textContent = text || '';
    pinEls.scanMsg.className = 'pin-msg ' + (type || 'info');
  }

  function stopScan() {
    const scanner = state.scan.scanner;
    state.scan.scanner = null;
    if (scanner) {
      try { scanner.stop(); } catch (e) {}
    }
  }

  function localizeScanStatus(msg) {
    const text = String(msg || '');
    if (text.indexOf('⏳') === 0) return '⏳ Включаем камеру…';
    if (text.indexOf('🔍') === 0) return '🔍 Поднеси карточку с D-кодом к камере';
    if (text.indexOf('⚡') === 0) {
      const m = text.match(/GRID-\d+/);
      return '⚡ Распознаём D-код' + (m ? ' ' + m[0] : '') + '…';
    }
    return text;
  }

  function scanError(err) {
    const name = (err && err.name) || '';
    let text = 'Не удалось открыть камеру. Разреши доступ или введи PIN.';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      text = 'Доступ к камере запрещён. Разреши камеру в браузере или введи PIN.';
    } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      text = 'Камера не найдена. Подключи камеру или введи PIN.';
    } else if (err && err.message) {
      text = 'Не удалось открыть камеру: ' + err.message;
    }
    state.scan.scanner = null;
    setScanMsg('❌ ' + text, 'err');
    if (pinEls) pinEls.scanRetry.classList.remove('hidden');
  }

  function openScan() {
    if (state.pinBusy || !pinEls || !state.pinOverlayOpen) return;
    state.scan.open = true;
    state.pinBuf = '';
    renderPinDots();
    pinMsg('', 'info');
    pinEls.card.classList.add('scanning');
    startScan();
  }

  function closeScan() {
    const wasOpen = state.scan.open;
    state.scan.open = false;
    stopScan();
    if (!pinEls) return;
    pinEls.card.classList.remove('scanning');
    pinEls.scanRetry.classList.add('hidden');
    setScanMsg('', 'info');
    if (wasOpen && state.pinOverlayOpen && !state.pinBusy) {
      // возвращаем подсказку для ручного ввода PIN
      pinMsg('', 'info');
    }
  }

  function startScan() {
    if (!state.scan.open || !state.pinOverlayOpen || !pinEls || state.pinBusy) return;
    if (!window.SmartDropScanner) {
      setScanMsg('❌ Сканер D-кода не загружен', 'err');
      return;
    }
    stopScan();
    pinEls.scanRetry.classList.add('hidden');
    setScanMsg('⏳ Включаем камеру…', 'info');

    const scanner = new window.SmartDropScanner({
      videoElement: pinEls.scanVideo,
      canvasElement: pinEls.scanCanvas,
      fps: 6,
      holdFrames: 2,
      onStatus: function (msg) {
        if (!state.scan.open || state.pinBusy) return;
        if (state.scan.scanner !== scanner) return;
        setScanMsg(localizeScanStatus(msg), 'info');
      },
      onDetected: function (codeStr) {
        if (state.scan.scanner !== scanner) return;
        submitCardCode(codeStr);
      },
      onError: function (err) {
        if (state.scan.scanner !== scanner) return;
        scanError(err);
      },
    });
    state.scan.scanner = scanner;
    scanner.start();
  }

  async function submitCardCode(code) {
    if (state.pinBusy || !state.scan.open) return;
    state.pinBusy = true;
    setScanMsg('⚡ D-код ' + code + ' — проверяем…', 'info');
    state.scan.scanner = null;
    try {
      const d = await api('/api/player/login', {
        method: 'POST',
        body: JSON.stringify({ card_code: code }),
      });
      const pin = d.player.pin;
      state.pin = pin;
      safeSet('sd_pin', pin);
      setPlayer(d.player);
      hidePin();
      scheduleSaverIdle();
      if (state.hooks.onLogin) { try { state.hooks.onLogin(d.player); } catch (e) {} }
    } catch (e) {
      if (state.scan.open) {
        setScanMsg('❌ ' + (e.message || 'Не удалось войти по D-коду'), 'err');
        if (pinEls) pinEls.scanRetry.classList.remove('hidden');
      }
    } finally {
      state.pinBusy = false;
    }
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
      scheduleSaverIdle();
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
        if (prizeModalOpen()) { closePrizes(); return; }
        if (state.pinOverlayOpen && state.scan.open) { ev.preventDefault(); closeScan(); }
        return;
      }
      if (prizeModalOpen()) return;
      if (!state.pinOverlayOpen) return;
      if (state.scan.open) return;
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

    const saver = state.screensaver;
    saver.enabled = !!opts.screensaver && params.get('screensaver') !== '0';
    if (saver.enabled) {
      const afkRaw = params.get('afk');
      if (afkRaw !== null && afkRaw !== '') {
        const afkSec = Number(afkRaw);
        if (isFinite(afkSec) && afkSec > 0) saver.idleMs = Math.max(1, afkSec) * 1000;
      }
      buildScreensaver();
      bindSaverActivity();
    }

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
      if (!document.hidden && saver.active) pollSaver();
      if (state.scan.open && state.pinOverlayOpen) {
        if (document.hidden) stopScan();
        else startScan();
      }
    });

    const saved = safeGet('sd_pin');
    if (/^[0-9]{4}$/.test(saved)) {
      state.pin = saved;
      try {
        const d = await api('/api/player/' + encodeURIComponent(saved));
        setPlayer(d.player);
        hidePin();
        scheduleSaverIdle();
        return;
      } catch (e) {
        state.pin = '';
        safeDel('sd_pin');
      }
    }
    if (saver.enabled) {
      scheduleSaverIdle();
    } else {
      showPin('Касса в Классе №6 выдаст PIN за 10 секунд', 'info');
    }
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
    showPin: showPin,
    showScreensaver: showScreensaver,
    hideScreensaver: hideScreensaver,
    screensaverActive: function () { return state.screensaver.active; },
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
