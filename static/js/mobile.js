/* ============================================================
   /m — мобильный автомат СМАРТ-ДРОП 2026
   PIN-автологин (localStorage sd_pin) • слоты • хватайка • рюкзак
   ============================================================ */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var APP = {
    pin: '', player: null, tab: 'slots', betSlots: 10, betClaw: 15,
    busyGame: null, loginBusy: false, bagSig: '', toastTimer: null,
    scanOpen: false, scanner: null, voucherBusy: false
  };
  var loginPin = '';
  var SRC_NAME = { slots: 'Слоты', claw: 'Хватайка', roulette: 'Рулетка' };

  function money(n) {
    n = Math.round(Number(n) || 0);
    try { return n.toLocaleString('ru-RU'); } catch (e) { return String(n); }
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function setText(id, val) {
    var el = $(id);
    if (el && el.textContent !== String(val)) el.textContent = val;
  }
  function getSavedPin() {
    try { return localStorage.getItem('sd_pin') || ''; } catch (e) { return ''; }
  }
  function savePin(p) {
    try { if (p) localStorage.setItem('sd_pin', p); else localStorage.removeItem('sd_pin'); } catch (e) {}
  }
  function toast(msg, type) {
    var t = $('mToast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'm-toast show ' + (type || '');
    if (APP.toastTimer) clearTimeout(APP.toastTimer);
    APP.toastTimer = setTimeout(function () { t.className = 'm-toast ' + (type || ''); }, 2600);
  }

  async function api(url, opts) {
    opts = opts || {};
    var init = Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts);
    var res;
    try {
      res = await fetch(url, init);
    } catch (netErr) {
      var ne = new Error('Нет связи с сервером. Проверь интернет.');
      ne.status = 0;
      throw ne;
    }
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || !data || data.success === false) {
      var err = new Error((data && data.error) || ('Ошибка сервера (' + res.status + ')'));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  /* ================= ВХОД ПО PIN ================= */
  function renderDots() {
    var dots = document.querySelectorAll('#mDots .m-dot');
    for (var i = 0; i < dots.length; i++) dots[i].classList.toggle('on', i < loginPin.length);
  }
  function setLoginMsg(text, cls) {
    var el = $('mLoginMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'm-msg ' + (cls || '');
  }
  function shakeDots() {
    var d = $('mDots');
    if (!d) return;
    d.classList.remove('shake');
    void d.offsetWidth;
    d.classList.add('shake');
  }
  function padPress(k) {
    if (APP.loginBusy || APP.scanOpen) return;
    if (k === 'back') { loginPin = loginPin.slice(0, -1); renderDots(); setLoginMsg(''); return; }
    if (k === 'clear') { loginPin = ''; renderDots(); setLoginMsg(''); return; }
    if (!/^\d$/.test(String(k)) || loginPin.length >= 4) return;
    loginPin += String(k);
    renderDots();
    setLoginMsg('');
    if (loginPin.length === 4) submitLogin();
  }

  async function submitLogin() {
    if (APP.loginBusy) return;
    APP.loginBusy = true;
    setLoginMsg('Проверяю PIN…', '');
    var entered = loginPin;
    try {
      var res = await api('/api/player/login', { method: 'POST', body: JSON.stringify({ pin: entered }) });
      APP.loginBusy = false;
      enterApp(res.player, true);
    } catch (e) {
      APP.loginBusy = false;
      setLoginMsg(e.message || 'PIN не найден', 'err');
      shakeDots();
      loginPin = '';
      renderDots();
    }
  }

  /* ================= D-код (3×3 матрица) ================= */
  function mSetScanMsg(text, cls) {
    var el = $('mScanMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'm-msg ' + (cls || '');
  }

  function mLocalizeScanStatus(msg) {
    var text = String(msg || '');
    if (text.indexOf('⏳') === 0) return '⏳ Включаем камеру…';
    if (text.indexOf('🔍') === 0) return '🔍 Поднеси карточку с D-кодом к камере';
    if (text.indexOf('⚡') === 0) {
      var m = text.match(/GRID-\d+/);
      return '⚡ Распознаём D-код' + (m ? ' ' + m[0] : '') + '…';
    }
    return text;
  }

  function mStopScanner() {
    var sc = APP.scanner;
    APP.scanner = null;
    if (sc) { try { sc.stop(); } catch (e) {} }
  }

  function closeScan() {
    APP.scanOpen = false;
    mStopScanner();
    var login = $('mLogin');
    if (login) login.classList.remove('scanning');
    if ($('mScanRetry')) $('mScanRetry').classList.add('hidden');
    mSetScanMsg('', '');
  }

  function scanError(err) {
    APP.scanner = null;
    var name = (err && err.name) || '';
    var text = 'Не удалось открыть камеру. Разреши доступ или введи PIN.';
    if (name === 'NotAllowedError' || name === 'SecurityError') text = 'Доступ к камере запрещён. Разреши камеру в браузере или введи PIN.';
    else if (name === 'NotFoundError' || name === 'OverconstrainedError') text = 'Камера не найдена. Введи PIN вручную.';
    else if (err && err.message) text = 'Не удалось открыть камеру: ' + err.message;
    mSetScanMsg('❌ ' + text, 'err');
    if ($('mScanRetry')) $('mScanRetry').classList.remove('hidden');
  }

  function startScan() {
    if (!APP.scanOpen || APP.loginBusy || $('mLogin').classList.contains('hidden')) return;
    if (!window.SmartDropScanner) { mSetScanMsg('❌ Сканер D-кода не загружен', 'err'); return; }
    mStopScanner();
    if ($('mScanRetry')) $('mScanRetry').classList.add('hidden');
    mSetScanMsg('⏳ Включаем камеру…', '');
    var scanner = new window.SmartDropScanner({
      videoElement: $('mScanVideo'),
      canvasElement: $('mScanCanvas'),
      fps: 6,
      holdFrames: 2,
      onStatus: function (msg) {
        if (APP.scanner !== scanner || APP.loginBusy) return;
        mSetScanMsg(mLocalizeScanStatus(msg), '');
      },
      onDetected: function (codeStr) {
        if (APP.scanner !== scanner) return;
        submitCardCode(codeStr);
      },
      onError: function (err) {
        if (APP.scanner !== scanner) return;
        scanError(err);
      }
    });
    APP.scanner = scanner;
    scanner.start();
  }

  function openScan() {
    if (APP.loginBusy || $('mLogin').classList.contains('hidden')) return;
    APP.scanOpen = true;
    loginPin = '';
    renderDots();
    setLoginMsg('', '');
    $('mLogin').classList.add('scanning');
    startScan();
  }

  async function submitCardCode(code) {
    if (APP.loginBusy || !APP.scanOpen) return;
    APP.loginBusy = true;
    APP.scanner = null;
    mSetScanMsg('⚡ D-код ' + code + ' — проверяем…', '');
    try {
      var res = await api('/api/player/login', { method: 'POST', body: JSON.stringify({ card_code: code }) });
      APP.loginBusy = false;
      enterApp(res.player, true);
    } catch (e) {
      APP.loginBusy = false;
      if (APP.scanOpen) {
        mSetScanMsg('❌ ' + (e.message || 'Не удалось войти по D-коду'), 'err');
        if ($('mScanRetry')) $('mScanRetry').classList.remove('hidden');
      }
    }
  }

  function enterApp(player, remember) {
    APP.loginBusy = false;
    closeScan();
    APP.player = player;
    APP.pin = String(player.pin || loginPin);
    if (remember) savePin(APP.pin);
    loginPin = '';
    renderDots();
    setLoginMsg('');
    APP.bagSig = '';
    $('mLogin').classList.add('hidden');
    $('mApp').classList.remove('hidden');
    render();
    switchTab(APP.tab);
  }

  function showLogin(msg, cls) {
    closeScan();
    APP.player = null;
    APP.pin = '';
    APP.bagSig = '';
    APP.busyGame = null;
    APP.voucherBusy = false;
    savePin('');
    $('mApp').classList.add('hidden');
    $('mLogin').classList.remove('hidden');
    loginPin = '';
    renderDots();
    setLoginMsg(msg || '', cls || '');
    updateHeader();
  }

  /* ================= Д-код ваучера ================= */
  function setVoucherMsg(text, cls) {
    var el = $('mVoucherMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'm-voucher-msg' + (cls ? ' ' + cls : '');
  }

  async function redeemVoucher() {
    if (APP.voucherBusy) return;
    if (!APP.player || !APP.pin) {
      toast('Сначала войди по PIN или D-коду', 'err');
      return;
    }
    var input = $('mVoucherInput');
    var btn = $('mVoucherBtn');
    var raw = String((input && input.value) || '').trim();
    if (!raw) {
      setVoucherMsg('Введи Д-код, например D-186', 'err');
      if (input) input.focus();
      return;
    }
    APP.voucherBusy = true;
    if (btn) { btn.disabled = true; btn.textContent = 'Активируем…'; }
    setVoucherMsg('⏳ Проверяем Д-код…', '');
    try {
      var res = await fetch('/api/voucher/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: APP.pin, voucher: raw })
      });
      var data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!res.ok || !data || data.ok === false) {
        throw new Error((data && data.error) || 'Не удалось активировать Д-код');
      }
      if (data.player) {
        APP.player = data.player;
        render();
      }
      if (input) input.value = '';
      var msg = 'Д-код активирован! +5 🪙 • баланс ' + money(data.balance) + ' 🪙';
      setVoucherMsg('✅ ' + msg, 'ok');
      toast('🥞 ' + msg, 'ok');
    } catch (e) {
      setVoucherMsg('❌ ' + (e.message || 'Не удалось активировать Д-код'), 'err');
      toast('🥞 ' + (e.message || 'Не удалось активировать Д-код'), 'err');
    } finally {
      APP.voucherBusy = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Активировать +5 🪙'; }
    }
  }

  async function autoLogin() {
    var saved = getSavedPin();
    if (!saved || !/^\d{4}$/.test(saved)) {
      $('mLogin').classList.remove('hidden');
      return;
    }
    setLoginMsg('Вхожу по сохранённому PIN…', '');
    try {
      var res = await api('/api/player/' + encodeURIComponent(saved));
      enterApp(res.player, false);
    } catch (e) {
      if (e.status === 404) {
        savePin('');
        showLogin('Сохранённый PIN не найден. Введи PIN заново.', 'err');
      } else {
        showLogin(e.message || 'Нет связи с сервером', 'err');
      }
    }
  }

  /* ================= ОТРИСОВКА ================= */
  function updateHeader() {
    var p = APP.player;
    var nick = $('mNick'), bal = $('mBal'), badge = $('bagBadge');
    if (!nick || !bal) return;
    if (p) {
      nick.innerHTML = esc(p.nickname) + '<small>PIN ' + esc(p.pin) + '</small>';
      bal.textContent = '🪙 ' + money(p.balance);
      var cnt = (p.prizes && p.prizes.length) || 0;
      if (badge) {
        badge.textContent = String(cnt);
        badge.classList.toggle('show', cnt > 0);
      }
    } else {
      nick.textContent = 'Гость';
      bal.textContent = '🪙 0';
      if (badge) badge.classList.remove('show');
    }
  }

  function renderButtons() {
    var p = APP.player;
    if (!p) return;
    var sb = $('slotPlay'), cb = $('clawPlay');
    if (sb) {
      var busyS = APP.busyGame === 'slots', anyS = !!APP.busyGame, lowS = p.balance < APP.betSlots;
      sb.disabled = anyS || lowS;
      sb.textContent = busyS ? 'КРУТИМ…' : (anyS ? 'ПОДОЖДИ…' : (lowS ? 'НЕ ХВАТАЕТ ' + APP.betSlots + ' 🪙' : 'КРУТИТЬ ЗА ' + APP.betSlots + ' 🪙'));
    }
    if (cb) {
      var busyC = APP.busyGame === 'claw', anyC = !!APP.busyGame, lowC = p.balance < APP.betClaw;
      cb.disabled = anyC || lowC;
      cb.textContent = busyC ? 'ХВАТАЕМ…' : (anyC ? 'ПОДОЖДИ…' : (lowC ? 'НЕ ХВАТАЕТ ' + APP.betClaw + ' 🪙' : 'ХВАТАЙ ЗА ' + APP.betClaw + ' 🪙'));
    }
  }

  function renderBag(p) {
    var prizes = p.prizes || [];
    var sig = JSON.stringify([p.balance, p.deposited, p.total_bet, p.prizes_won, p.total_won,
      prizes.map(function (x) { return [x.id, x.name, x.note, x.time]; })]);
    if (sig === APP.bagSig) return;
    APP.bagSig = sig;

    setText('bagBalance', money(p.balance));
    setText('bagDeposited', money(p.deposited));
    setText('bagBets', money(p.total_bet));
    setText('bagPrizesWon', money(p.prizes_won));
    setText('bagCount', prizes.length ? 'Не забрано: ' + prizes.length : 'Пусто');

    var list = $('bagList');
    if (!list) return;
    if (!prizes.length) {
      list.innerHTML = '<div class="m-empty">🎒 Рюкзак пуст.<br>Крути слоты или хватай капсулу в Brawl Хватайке!</div>';
      return;
    }
    list.innerHTML = prizes.map(function (pr) {
      var meta = esc(SRC_NAME[pr.source] || 'Игра') + ' • ' + esc(pr.time || '') +
        (pr.note ? ' • ' + esc(pr.note) : '') + ' • <b>забери в Классе №6</b>';
      return '<div class="m-prize">' +
        '<div class="m-prize-emoji">' + esc(pr.emoji || '🎁') + '</div>' +
        '<div class="m-prize-info">' +
        '<div class="m-prize-name">' + esc(pr.name || 'Приз') + '</div>' +
        '<div class="m-prize-meta">' + meta + '</div>' +
        '</div></div>';
    }).join('');
  }

  function render() {
    updateHeader();
    if (APP.player) renderBag(APP.player);
    renderButtons();
  }

  /* ================= ВКЛАДКИ ================= */
  function switchTab(tab) {
    APP.tab = tab;
    var panes = document.querySelectorAll('.m-tabpane');
    for (var i = 0; i < panes.length; i++) panes[i].classList.toggle('active', panes[i].id === 'tab-' + tab);
    var tabs = document.querySelectorAll('.m-tab');
    for (var j = 0; j < tabs.length; j++) tabs[j].classList.toggle('active', tabs[j].dataset.tab === tab);
    try { window.scrollTo(0, 0); } catch (e) {}
  }

  /* ================= ИГРА ================= */
  function fallbackText(r) {
    if (!r || !r.fallback) return '';
    var f = r.fallback;
    var from = f.from_name || 'Приз';
    if (f.type === 'downgrade') return from + ' закончился — заменили на «' + (r.title || 'Конфетка Барбарис') + '»';
    if (f.type === 'coins') return from + ' закончился — компенсация ' + money(f.coins || r.coins) + ' 🪙';
    return '';
  }

  function renderSlotsResult(r) {
    var box = $('slotResult');
    if (!box) return;
    box.className = 'm-result has' + (r.is_jackpot ? ' jackpot' : '');
    var syms = (r.symbols && r.symbols.length === 3) ? r.symbols : ['🍬', '🍬', '🍬'];
    var html = '<div class="m-slots">' + syms.map(function (s, i) {
      return '<div class="m-reel pop" style="animation-delay:' + (i * 70) + 'ms">' + esc(s) + '</div>';
    }).join('') + '</div>' +
      '<div class="m-result-title">' + esc(r.title || 'Приз') + '</div>' +
      '<div class="m-result-sub">' + esc(r.subtitle || '') + '</div>';
    if (r.coins > 0) html += '<div class="m-result-coins">+' + money(r.coins) + ' 🪙 на баланс</div>';
    var warn = fallbackText(r);
    if (warn) html += '<div class="m-result-warn">⚠ ' + esc(warn) + '</div>';
    box.innerHTML = html;
  }

  function renderClawResult(r) {
    var box = $('clawResult');
    if (!box) return;
    var rar = r.rarity || 'rare';
    var lbl = r.rarity_label || 'РЕДКИЙ';
    box.className = 'm-result has' + ((r.is_jackpot || rar === 'hypercharge') ? ' jackpot' : '');
    var html = '<div class="m-rarity ' + esc(rar) + '">' + esc(lbl) + '</div>' +
      '<div class="m-result-emoji">' + esc(r.emoji || '🎁') + '</div>' +
      '<div class="m-result-title">' + esc(r.title || 'Приз') + '</div>' +
      '<div class="m-result-sub">' + esc(r.subtitle || '') + '</div>';
    if (r.coins > 0) html += '<div class="m-result-coins">+' + money(r.coins) + ' 🪙 на баланс</div>';
    var warn = fallbackText(r);
    if (warn) html += '<div class="m-result-warn">⚠ ' + esc(warn) + '</div>';
    box.innerHTML = html;
  }

  async function playGame(game) {
    var p = APP.player;
    if (!p || APP.busyGame) return;
    var bet = game === 'slots' ? APP.betSlots : APP.betClaw;
    if (p.balance < bet) {
      toast('Недостаточно смартиков! Пополни баланс у кассира в Классе №6.', 'err');
      return;
    }
    APP.busyGame = game;
    renderButtons();
    try {
      var res = await api('/api/game/play', {
        method: 'POST',
        body: JSON.stringify({ pin: APP.pin, game: game, bet: bet })
      });
      APP.player = res.player;
      APP.busyGame = null;
      render();
      if (game === 'slots') renderSlotsResult(res.result);
      else renderClawResult(res.result);
      if (res.result && res.result.is_jackpot) toast('👑 ДЖЕКПОТ! +' + money(res.result.coins) + ' 🪙 на баланс!', 'ok');
      else if (res.result && res.result.fallback) toast('⚠ Приз закончился — сработала замена', '');
    } catch (e) {
      if (e.status === 404) {
        showLogin('PIN не найден. Введи PIN заново.', 'err');
        return;
      }
      toast(e.message || 'Ошибка игры, попробуй ещё раз', 'err');
    } finally {
      APP.busyGame = null;
      renderButtons();
    }
  }

  /* ================= ОПРОС ИГРОКА ================= */
  async function pollPlayer() {
    if (!APP.pin || !APP.player) return;
    try {
      var res = await api('/api/player/' + encodeURIComponent(APP.pin));
      if (APP.player && APP.pin) {
        APP.player = res.player;
        render();
      }
    } catch (e) {
      if (e.status === 404) showLogin('PIN не найден. Введи PIN заново.', 'err');
    }
  }

  /* ================= СОБЫТИЯ ================= */
  if ($('mPad')) {
    $('mPad').addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-k]');
      if (btn) padPress(btn.dataset.k);
    });
  }

  if ($('mScanBtn')) $('mScanBtn').addEventListener('click', openScan);
  if ($('mScanBack')) $('mScanBack').addEventListener('click', closeScan);
  if ($('mScanRetry')) $('mScanRetry').addEventListener('click', startScan);

  document.addEventListener('keydown', function (ev) {
    if ($('mLogin').classList.contains('hidden')) return;
    if (APP.scanOpen) {
      if (ev.key === 'Escape') { ev.preventDefault(); closeScan(); }
      return;
    }
    if (ev.key >= '0' && ev.key <= '9' && ev.key.length === 1) { ev.preventDefault(); padPress(ev.key); }
    else if (ev.key === 'Backspace') { ev.preventDefault(); padPress('back'); }
    else if (ev.key === 'Escape') { padPress('clear'); }
  });

  // Ставки слотов
  if ($('slotTiers')) {
    $('slotTiers').addEventListener('click', function (ev) {
      var btn = ev.target.closest('.m-tier');
      if (!btn) return;
      APP.betSlots = parseInt(btn.dataset.bet, 10) || 10;
      var all = $('slotTiers').querySelectorAll('.m-tier');
      for (var i = 0; i < all.length; i++) all[i].classList.toggle('active', all[i] === btn);
      renderButtons();
    });
  }
  // Ставки хватайки
  if ($('clawTiers')) {
    $('clawTiers').addEventListener('click', function (ev) {
      var btn = ev.target.closest('.m-tier');
      if (!btn) return;
      APP.betClaw = parseInt(btn.dataset.bet, 10) || 15;
      var all = $('clawTiers').querySelectorAll('.m-tier');
      for (var i = 0; i < all.length; i++) all[i].classList.toggle('active', all[i] === btn);
      renderButtons();
    });
  }

  if ($('slotPlay')) $('slotPlay').addEventListener('click', function () { playGame('slots'); });
  if ($('clawPlay')) $('clawPlay').addEventListener('click', function () { playGame('claw'); });

  if ($('mVoucherBtn')) $('mVoucherBtn').addEventListener('click', redeemVoucher);
  if ($('mVoucherInput')) {
    $('mVoucherInput').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); redeemVoucher(); }
    });
  }

  if ($('mTabs')) {
    $('mTabs').addEventListener('click', function (ev) {
      var btn = ev.target.closest('.m-tab');
      if (btn) switchTab(btn.dataset.tab);
    });
  }

  if ($('logoutBtn')) {
    $('logoutBtn').addEventListener('click', function () {
      showLogin('Ты вышел из аккаунта. Введи PIN, чтобы продолжить.', '');
      toast('Вы вышли из аккаунта', 'ok');
    });
  }

  // Старт
  updateHeader();
  renderDots();
  autoLogin();
  setInterval(pollPlayer, 4000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) pollPlayer();
    if (APP.scanOpen && !$('mLogin').classList.contains('hidden')) {
      if (document.hidden) mStopScanner();
      else startScan();
    }
  });
})();
