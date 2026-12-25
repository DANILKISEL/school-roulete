/* ============================================================
   КАССА • КЛАСС №6 — логика дашборда
   ============================================================ */
(function () {
  'use strict';
  const $ = function (id) { return document.getElementById(id); };
  const esc = SD.esc;
  const money = SD.money;

  let players = [];
  let stock = [];
  let summary = { players: 0, unclaimed: 0, total_balance: 0, games: 0 };
  let sig = '';
  let search = '';
  let newPin = '';
  let busy = false;
  let selectedPin = null;
  let bliniMode = false;
  let bliniBusy = false;
  let bliniScanner = null;

  /* ---------------- Часы ---------------- */
  function tickClock() {
    const d = new Date();
    const p = function (n) { return n < 10 ? '0' + n : '' + n; };
    $('clock').textContent = p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  tickClock();
  setInterval(tickClock, 1000);

  /* ---------------- Загрузка ---------------- */
  async function loadOverview(force) {
    try {
      const d = await SD.api('/api/cashier/overview');
      const newSig = JSON.stringify([d.players, d.stock, d.summary]);
      if (!force && newSig === sig) return;
      sig = newSig;
      players = d.players || [];
      stock = d.stock || [];
      summary = d.summary || summary;
      if (selectedPin && !players.some(function (p) { return String(p.pin) === String(selectedPin); })) {
        selectedPin = null;
      }
      renderSummary();
      renderPlayers();
      renderStock();
      renderBliniUI();
    } catch (e) {
      if (force) $('playersList').innerHTML = '<div class="p-empty">Нет связи с сервером. Проверь, запущен ли app.py.</div>';
    }
  }

  function renderSummary() {
    $('sumChips').innerHTML =
      '<span class="chip">👥 ' + summary.players + ' игр.</span>' +
      '<span class="chip chip-green">🎁 невыдано: ' + summary.unclaimed + '</span>' +
      '<span class="chip chip-gold">🪙 на балансах: ' + money(summary.total_balance) + '</span>' +
      '<span class="chip chip-purple">🎮 игр: ' + summary.games + '</span>';
  }

  /* ---------------- Игроки ---------------- */
  function shortPrize(name) {
    return String(name || '').replace(' Snickers / Mars', '').replace('Snickers / Mars', '');
  }

  function playerCard(p) {
    const prizes = p.prizes || [];
    const prizesHtml = prizes.length
      ? prizes.map(function (pr) {
          const note = pr.note ? ' • ' + pr.note : '';
          return '<span class="pz-chip" title="' + esc(pr.name + note + ' • ждёт в Классе №6') + '">' +
            esc(pr.emoji || '🎁') + ' ' + esc(shortPrize(pr.name)) + ' <small>' + esc(pr.time || '') + '</small>' +
          '</span>';
        }).join('')
      : '<span class="p-no-prizes">Призов к выдаче нет</span>';

    return '<div class="p-card' + (String(p.pin) === String(selectedPin) ? ' selected' : '') + '" data-pin="' + esc(p.pin) + '">' +
      '<div class="p-top">' +
        '<div class="p-id">' +
          '<div class="p-ava">🎮</div>' +
          '<div>' +
            '<div class="p-name">' + esc(p.nickname) + '</div>' +
            '<div class="p-pin">PIN <b>' + esc(p.pin) + '</b> • депозит ' + money(p.deposited) + ' 🪙 • ставок на ' + money(p.total_bet) + ' 🪙</div>' +
            '<button class="p-card-btn' + (p.card_code ? ' bound' : '') + '" type="button" data-card title="D-код карточки игрока">' +
              (p.card_code ? '🎫 ' + esc(p.card_code) : '🎫 + D-код') +
            '</button>' +
          '</div>' +
        '</div>' +
        '<div class="p-bal"><span>🪙</span><span>' + money(p.balance) + '</span></div>' +
      '</div>' +
      '<div class="p-prizes">' + prizesHtml + '</div>' +
      '<div class="p-actions">' +
        '<div class="p-quick">' +
          '<button class="q-btn" type="button" data-amount="10">+10</button>' +
          '<button class="q-btn" type="button" data-amount="25">+25</button>' +
          '<button class="q-btn" type="button" data-amount="50">+50</button>' +
          '<button class="q-btn" type="button" data-amount="100">+100</button>' +
          '<button class="q-btn minus" type="button" data-amount="-10">−10</button>' +
          '<button class="q-btn minus" type="button" data-amount="-25">−25</button>' +
        '</div>' +
        '<button class="btn btn-green btn-sm p-claim" type="button" data-claim ' + (prizes.length ? '' : 'disabled') + '>✅ Выдал все призы' + (prizes.length ? ' (' + prizes.length + ')' : '') + '</button>' +
      '</div>' +
    '</div>';
  }

  function renderPlayers() {
    const q = search;
    const list = q
      ? players.filter(function (p) {
          return String(p.pin).indexOf(q) !== -1
            || String(p.nickname).toLowerCase().indexOf(q) !== -1
            || String(p.card_code || '').toLowerCase().indexOf(q) !== -1;
        })
      : players;
    const box = $('playersList');
    if (!players.length) {
      box.innerHTML = '<div class="p-empty">Игроков пока нет — создай первый PIN в панели слева 👈</div>';
      return;
    }
    if (!list.length) {
      box.innerHTML = '<div class="p-empty">Никого не нашли по запросу «' + esc(q) + '»</div>';
      return;
    }
    box.innerHTML = list.map(playerCard).join('');
  }

  async function adjust(pin, amount) {
    if (busy) return;
    busy = true;
    try {
      const d = await SD.api('/api/cashier/players/' + encodeURIComponent(pin) + '/adjust', {
        method: 'POST', body: JSON.stringify({ amount: amount }),
      });
      SD.toast((amount > 0 ? '➕ ' : '➖ ') + d.message, amount > 0 ? 'ok' : 'info');
      await loadOverview(true);
    } catch (e) {
      SD.toast(e.message, 'err');
    } finally {
      busy = false;
    }
  }

  async function claimPrizes(pin) {
    if (busy) return;
    busy = true;
    try {
      const d = await SD.api('/api/cashier/players/' + encodeURIComponent(pin) + '/claim', { method: 'POST', body: '{}' });
      SD.toast('✅ ' + d.message, 'ok');
      await loadOverview(true);
    } catch (e) {
      SD.toast(e.message, 'err');
    } finally {
      busy = false;
    }
  }

  /* ---------------- Склад ---------------- */
  function renderStock() {
    let total = 0;
    stock.forEach(function (s) { total += s.stock; });
    $('stockTotal').textContent = total + ' шт';

    $('stockList').innerHTML = stock.map(function (s) {
      const pct = s.initial > 0 ? Math.max(0, Math.min(100, Math.round((s.stock / s.initial) * 100))) : 0;
      const barCls = s.stock === 0 ? 'out' : (pct <= 25 ? 'low' : '');
      return '<div class="st-row">' +
        '<div class="st-emoji">' + esc(s.emoji) + '</div>' +
        '<div class="st-info">' +
          '<div class="st-name">' + esc(s.name) + '</div>' +
          '<div class="st-details">' + esc(s.details) + '</div>' +
          '<div class="st-bar ' + barCls + '"><i style="width:' + pct + '%"></i></div>' +
        '</div>' +
        '<div class="st-num' + (s.stock === 0 ? ' zero' : '') + '">' + s.stock + '<small>из ' + s.initial + '</small></div>' +
        '<div class="st-btns">' +
          '<button class="st-btn" type="button" data-key="' + esc(s.key) + '" data-delta="1" title="Добавить 1 шт">+</button>' +
          '<button class="st-btn" type="button" data-key="' + esc(s.key) + '" data-delta="-1" title="Убрать 1 шт">−</button>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  async function changeStock(key, delta) {
    if (busy) return;
    busy = true;
    try {
      const d = await SD.api('/api/cashier/stock', {
        method: 'POST', body: JSON.stringify({ key: key, delta: delta }),
      });
      stock = d.stock || stock;
      sig = JSON.stringify([players, stock, summary]);
      renderStock();
      const item = stock.filter(function (s) { return s.key === key; })[0];
      if (item) SD.toast((delta > 0 ? '📦 +1 ' : '📦 −1 ') + item.name + ' — теперь ' + item.stock + ' шт', 'info');
    } catch (e) {
      SD.toast(e.message, 'err');
    } finally {
      busy = false;
    }
  }

  /* ---------------- Новый игрок ---------------- */
  async function createPlayer() {
    if (busy) return;
    const nickEl = $('newNick');
    const depEl = $('newDeposit');
    const nickname = nickEl.value.trim();
    const deposit = Number(depEl.value);
    if (!isFinite(deposit) || Math.floor(deposit) !== deposit || deposit < 0 || deposit > 100000) {
      SD.toast('Депозит должен быть целым числом от 0 до 100 000', 'err');
      return;
    }
    if (deposit % 5 !== 0) {
      SD.toast('Депозит должен быть кратен 5 смартикам', 'err');
      depEl.focus();
      return;
    }
    busy = true;
    $('createBtn').disabled = true;
    try {
      const d = await SD.api('/api/cashier/players', {
        method: 'POST', body: JSON.stringify({ nickname: nickname, deposit: deposit }),
      });
      newPin = d.player.pin;
      selectedPin = d.player.pin;
      $('newPinDigits').textContent = newPin;
      $('newPinWho').textContent = d.player.nickname + ' • старт ' + d.player.balance + ' 🪙';
      $('newPinBox').classList.remove('hidden');
      nickEl.value = '';
      SD.toast('🎟 Создан игрок ' + d.player.nickname + ' — PIN ' + newPin, 'ok', 4500);
      await loadOverview(true);
    } catch (e) {
      SD.toast(e.message, 'err');
    } finally {
      busy = false;
      $('createBtn').disabled = false;
    }
  }

  /* ---------------- Блинные карты: единая GRID-XXX система (+5 🪙) ---------------- */
  function selectedPlayer() {
    if (!selectedPin) return null;
    return players.filter(function (p) { return String(p.pin) === String(selectedPin); })[0] || null;
  }

  function selectPlayer(pin) {
    if (!pin) return;
    selectedPin = String(pin);
    renderPlayers();
    renderBliniUI();
  }

  function renderBliniUI() {
    const toggle = $('bliniModeToggle');
    const note = $('bliniModeNote');
    if (toggle) toggle.checked = bliniMode;
    if (note) {
      note.innerHTML = bliniMode
        ? 'Режим выдачи блинных карт <b>ВКЛЮЧЕН</b> — сканируйте GRID-карту, зарегистрируется автоматически.'
        : 'Режим выдачи блинных карт <b>ВЫКЛЮЧЕН</b> — сканирование регистрирует карту как обычного игрока.';
    }
    const rb = $('bliniRegisterBtn');
    const sb = $('bliniScanBtn');
    const tb = $('transferBtn');
    if (rb) rb.disabled = bliniBusy;
    if (sb) sb.disabled = bliniBusy;
    if (tb) tb.disabled = bliniBusy;
  }

  function toggleBliniMode() {
    bliniMode = $('bliniModeToggle').checked;
    renderBliniUI();
    SD.toast(bliniMode ? 'Режим выдачи блинных карт включён' : 'Режим выдачи блинных карт выключен', 'info');
  }

  function setBliniBusy(b) {
    bliniBusy = !!b;
    renderBliniUI();
  }

  function setBliniMsg(text, cls) {
    const el = $('bliniMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'blini-msg' + (cls ? ' ' + cls : '');
  }

  function setBliniScanMsg(text, cls) {
    const el = $('bliniScanMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'blini-msg' + (cls ? ' ' + cls : '');
  }

  function localizeBliniScanStatus(msg) {
    const text = String(msg || '');
    if (text.indexOf('⏳') === 0) return '⏳ Включаем камеру…';
    if (text.indexOf('🔍') === 0) return '🔍 Поднеси GRID-карту к камере';
    if (text.indexOf('⚡') === 0) {
      const m = text.match(/GRID-\d+/);
      return '⚡ Распознаём GRID-код' + (m ? ' ' + m[0] : '') + '…';
    }
    return text;
  }

  function stopBliniScanner(hideBox) {
    const sc = bliniScanner;
    bliniScanner = null;
    if (sc) { try { sc.stop(); } catch (e) {} }
    if (hideBox !== false) {
      if ($('bliniScanBox')) $('bliniScanBox').classList.remove('show');
      if ($('bliniScanRetry')) $('bliniScanRetry').classList.add('hidden');
    }
  }

  function startBliniScanner() {
    if (bliniBusy) return;
    if (!window.SmartDropScanner) { SD.toast('Сканер Д-кода не загружен', 'err'); return; }
    stopBliniScanner(true);
    setBliniScanMsg('⏳ Включаем камеру…', 'info');
    $('bliniScanBox').classList.add('show');
    const scanner = new window.SmartDropScanner({
      videoElement: $('bliniScanVideo'),
      canvasElement: $('bliniScanCanvas'),
      fps: 6,
      holdFrames: 2,
      onStatus: function (msg) {
        if (bliniScanner !== scanner) return;
        setBliniScanMsg(localizeBliniScanStatus(msg), 'info');
      },
      onDetected: function (codeStr) {
        if (bliniScanner !== scanner) return;
        bliniScanner = null;
        try { scanner.stop(); } catch (e) {}
        $('bliniGridInput').value = codeStr;
        setBliniScanMsg('⚡ Распознан ' + codeStr + ' — регистрируем…', 'info');
        registerBlini(codeStr, true);
      },
      onError: function (err) {
        if (bliniScanner !== scanner) return;
        bliniScanner = null;
        const name = (err && err.name) || '';
        let text = 'Не удалось открыть камеру.';
        if (name === 'NotAllowedError' || name === 'SecurityError') text = 'Доступ к камере запрещён. Разреши камеру в браузере.';
        else if (name === 'NotFoundError' || name === 'OverconstrainedError') text = 'Камера не найдена.';
        else if (err && err.message) text = 'Ошибка камеры: ' + err.message;
        setBliniScanMsg('❌ ' + text, 'err');
        $('bliniScanRetry').classList.remove('hidden');
      },
    });
    bliniScanner = scanner;
    scanner.start();
  }

  async function registerBlini(raw, fromScan) {
    if (bliniBusy) return;
    const input = $('bliniGridInput');
    const code = String(raw !== undefined ? raw : (input && input.value) || '').trim();
    if (!code) {
      setBliniMsg('Введи GRID-код, например GRID-186', 'err');
      if (input) input.focus();
      return;
    }
    setBliniBusy(true);
    setBliniMsg('⏳ Регистрируем карту ' + code + '…', 'info');
    if (fromScan) setBliniScanMsg('⏳ Регистрируем ' + code + '…', 'info');
    try {
      const res = await fetch('/api/cashier/blini/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ card_code: code }),
      });
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!res.ok || !data || data.success === false) {
        throw new Error((data && data.error) || 'Не удалось зарегистрировать карту');
      }
      if (input) input.value = '';
      stopBliniScanner(true);
      const okMsg = data.message || 'Карта зарегистрирована (+5 🪙)';
      setBliniMsg('✅ ' + okMsg, 'ok');
      SD.toast(okMsg, 'ok', 4500);
      await loadOverview(true);
    } catch (e) {
      const errMsg = e.message || 'Не удалось зарегистрировать карту';
      setBliniMsg('❌ ' + errMsg, 'err');
      if (fromScan) {
        setBliniScanMsg('❌ ' + errMsg, 'err');
        $('bliniScanBox').classList.add('show');
        $('bliniScanRetry').classList.remove('hidden');
      } else {
        SD.toast(errMsg, 'err');
      }
    } finally {
      setBliniBusy(false);
    }
  }

  async function transferBalance() {
    if (bliniBusy) return;
    const fromInput = $('transferFromPin');
    const toInput = $('transferToPin');
    const fromPin = String((fromInput && fromInput.value) || '').trim();
    const toPin = String((toInput && toInput.value) || '').trim();
    if (!fromPin || !toPin) {
      SD.toast('Укажи оба PIN: с какой и на какую карту', 'err');
      return;
    }
    setBliniBusy(true);
    setBliniMsg('⏳ Переводим баланс с карты ' + fromPin + ' на ' + toPin + '…', 'info');
    try {
      const res = await fetch('/api/cashier/players/' + encodeURIComponent(fromPin) + '/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to_pin: toPin }),
      });
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!res.ok || !data || data.success === false) {
        throw new Error((data && data.error) || 'Не удалось перевести баланс');
      }
      fromInput.value = '';
      toInput.value = '';
      stopBliniScanner(true);
      const okMsg = data.message || 'Баланс переведён';
      setBliniMsg('✅ ' + okMsg, 'ok');
      SD.toast(okMsg, 'ok', 4500);
      await loadOverview(true);
    } catch (e) {
      const errMsg = e.message || 'Не удалось перевести баланс';
      setBliniMsg('❌ ' + errMsg, 'err');
      SD.toast(errMsg, 'err');
    } finally {
      setBliniBusy(false);
    }
  }

  /* ---------------- D-код карточки ---------------- */
  let cardPin = null;
  let cardScanner = null;
  let cardBusy = false;

  function normalizeCardInput(raw) {
    let s = String(raw || '').replace(/\s+/g, '').toUpperCase();
    if (s.indexOf('GRID-') === 0) s = s.slice(5);
    else if (s.indexOf('GRID') === 0) s = s.slice(4);
    if (!/^\d{1,3}$/.test(s)) return null;
    const n = parseInt(s, 10);
    if (n < 1 || n > 510) return null;
    return 'GRID-' + String(n).padStart(3, '0');
  }

  function cardPreviewSvg(code) {
    const m = /^GRID-(\d{3})$/.exec(code || '');
    const n = m ? parseInt(m[1], 10) : 0;
    if (!m || n < 1 || n > 510) return '';
    const bits = n.toString(2).padStart(9, '0').split('');
    let cells = '';
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const idx = r * 3 + c;
        cells += '<rect x="' + (18 + c * 28) + '" y="' + (18 + r * 28) + '" width="28" height="28" fill="' +
          (bits[idx] === '1' ? '#000' : '#fff') + '" stroke="#64748b" stroke-width="1.2"/>';
      }
    }
    return '<svg viewBox="0 0 120 120" aria-hidden="true">' +
      '<rect x="0" y="0" width="120" height="120" fill="#fff"/>' +
      '<rect x="8" y="8" width="104" height="104" fill="none" stroke="#000" stroke-width="7"/>' +
      '<polygon points="8,8 26,8 8,26" fill="#000"/>' + cells + '</svg>' +
      '<div class="card-preview-code">' + SD.esc(code) + '</div>';
  }

  function updateCardPreview() {
    const code = normalizeCardInput($('cardInput').value);
    $('cardPreview').innerHTML = code
      ? cardPreviewSvg(code)
      : '<div class="card-preview-empty">Нет D-кода<br><small>Введи GRID-001…GRID-510 или отсканируй карточку</small></div>';
  }

  function setCardScanMsg(text, cls) {
    const el = $('cardScanMsg');
    el.textContent = text || '';
    el.className = 'pin-msg ' + (cls || 'info');
  }

  function localizeCardScanStatus(msg) {
    const text = String(msg || '');
    if (text.indexOf('⏳') === 0) return '⏳ Включаем камеру…';
    if (text.indexOf('🔍') === 0) return '🔍 Поднеси карточку с D-кодом к камере';
    if (text.indexOf('⚡') === 0) {
      const m = text.match(/GRID-\d+/);
      return '⚡ Распознаём D-код' + (m ? ' ' + m[0] : '') + '…';
    }
    return text;
  }

  function setCardSaveBusy(b) {
    cardBusy = b;
    ['cardSaveBtn', 'cardClearBtn', 'cardScanBtn'].forEach(function (id) {
      const el = $(id);
      if (el) el.disabled = !!b;
    });
  }

  function stopCardScanner() {
    const sc = cardScanner;
    cardScanner = null;
    if (sc) { try { sc.stop(); } catch (e) {} }
    if ($('cardScanBox')) $('cardScanBox').classList.remove('show');
    if ($('cardScanRetry')) $('cardScanRetry').classList.add('hidden');
  }

  function startCardScanner() {
    if (!cardPin || cardBusy) return;
    if (!window.SmartDropScanner) { SD.toast('Сканер D-кода не загружен', 'err'); return; }
    stopCardScanner();
    $('cardScanBox').classList.add('show');
    setCardScanMsg('⏳ Включаем камеру…', 'info');
    const scanner = new window.SmartDropScanner({
      videoElement: $('cardScanVideo'),
      canvasElement: $('cardScanCanvas'),
      fps: 6,
      holdFrames: 2,
      onStatus: function (msg) {
        if (cardScanner !== scanner) return;
        setCardScanMsg(localizeCardScanStatus(msg), 'info');
      },
      onDetected: function (codeStr) {
        if (cardScanner !== scanner) return;
        cardScanner = null;
        $('cardInput').value = codeStr;
        updateCardPreview();
        setCardScanMsg('⚡ Распознан ' + codeStr + ' — привязываем…', 'info');
        saveCard(false, codeStr, true);
      },
      onError: function (err) {
        if (cardScanner !== scanner) return;
        cardScanner = null;
        const name = (err && err.name) || '';
        let text = 'Не удалось открыть камеру.';
        if (name === 'NotAllowedError' || name === 'SecurityError') text = 'Доступ к камере запрещён. Разреши камеру в браузере.';
        else if (name === 'NotFoundError' || name === 'OverconstrainedError') text = 'Камера не найдена.';
        else if (err && err.message) text = 'Ошибка камеры: ' + err.message;
        setCardScanMsg('❌ ' + text, 'err');
        $('cardScanRetry').classList.remove('hidden');
      },
    });
    cardScanner = scanner;
    scanner.start();
  }

  function openCardModal(pin) {
    const p = players.filter(function (x) { return String(x.pin) === String(pin); })[0];
    if (!p) return;
    cardPin = pin;
    $('cardModalWho').innerHTML = '<b>' + esc(p.nickname) + '</b> • PIN ' + esc(p.pin) +
      (p.card_code ? ' • D-код ' + esc(p.card_code) : ' • D-код не привязан');
    $('cardInput').value = p.card_code || '';
    $('cardClearBtn').classList.toggle('hidden', !p.card_code);
    updateCardPreview();
    stopCardScanner();
    setCardScanMsg('', 'info');
    setCardSaveBusy(false);
    $('cardModal').classList.add('show');
    setTimeout(function () { $('cardInput').focus(); }, 30);
  }

  function closeCardModal() {
    stopCardScanner();
    $('cardModal').classList.remove('show');
    cardPin = null;
    setCardSaveBusy(false);
  }

  async function saveCard(clear, forcedCode, fromScan) {
    if (!cardPin || cardBusy) return;
    let code = '';
    if (!clear) {
      code = normalizeCardInput(forcedCode !== undefined ? forcedCode : $('cardInput').value);
      if (!code) {
        SD.toast('D-код должен быть GRID-001…GRID-510', 'err');
        return;
      }
      $('cardInput').value = code;
      updateCardPreview();
    }
    setCardSaveBusy(true);
    try {
      const d = await SD.api('/api/cashier/players/' + encodeURIComponent(cardPin) + '/card', {
        method: 'POST', body: JSON.stringify({ card_code: code }),
      });
      SD.toast('🎫 ' + d.message, 'ok');
      closeCardModal();
      await loadOverview(true);
    } catch (e) {
      setCardSaveBusy(false);
      if (fromScan) {
        setCardScanMsg('❌ ' + e.message, 'err');
        $('cardScanRetry').classList.remove('hidden');
      } else {
        SD.toast(e.message, 'err');
      }
    }
  }

  async function copyPin() {
    if (!newPin) return;
    try {
      await navigator.clipboard.writeText(newPin);
      SD.toast('📋 PIN ' + newPin + ' скопирован', 'ok');
    } catch (e) {
      SD.toast('PIN: ' + newPin, 'info');
    }
  }

  /* ---------------- События ---------------- */
  $('playersList').addEventListener('click', function (ev) {
    const card = ev.target.closest('.p-card');
    if (!card) return;
    const pin = card.getAttribute('data-pin');
    if (ev.target.closest('[data-card]')) { selectPlayer(pin); openCardModal(pin); return; }
    const q = ev.target.closest('.q-btn');
    if (q) { selectPlayer(pin); adjust(pin, Number(q.getAttribute('data-amount'))); return; }
    const claim = ev.target.closest('[data-claim]');
    if (claim && !claim.disabled) { selectPlayer(pin); claimPrizes(pin); return; }
    selectPlayer(pin);
  });

  $('bliniModeToggle').addEventListener('change', toggleBliniMode);
  $('bliniRegisterBtn').addEventListener('click', function () { registerBlini(undefined, false); });
  $('bliniGridInput').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') { ev.preventDefault(); registerBlini(undefined, false); }
  });
  $('bliniScanBtn').addEventListener('click', startBliniScanner);
  $('bliniScanRetry').addEventListener('click', startBliniScanner);
  $('bliniScanStop').addEventListener('click', function () {
    stopBliniScanner(true);
    setBliniScanMsg('', 'info');
  });
  $('transferBtn').addEventListener('click', transferBalance);

  $('cardModalClose').addEventListener('click', closeCardModal);
  $('cardModal').addEventListener('click', function (ev) {
    if (ev.target === this) closeCardModal();
  });
  $('cardInput').addEventListener('input', updateCardPreview);
  $('cardInput').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') { ev.preventDefault(); saveCard(false); }
  });
  $('cardSaveBtn').addEventListener('click', function () { saveCard(false); });
  $('cardClearBtn').addEventListener('click', function () { saveCard(true); });
  $('cardScanBtn').addEventListener('click', startCardScanner);
  $('cardScanRetry').addEventListener('click', startCardScanner);
  $('cardScanStop').addEventListener('click', stopCardScanner);
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    if ($('bliniScanBox').classList.contains('show')) {
      stopBliniScanner(true);
      setBliniScanMsg('', 'info');
      return;
    }
    if (!$('cardModal').classList.contains('show')) return;
    if ($('cardScanBox').classList.contains('show')) stopCardScanner();
    else closeCardModal();
  });

  $('stockList').addEventListener('click', function (ev) {
    const btn = ev.target.closest('.st-btn');
    if (!btn) return;
    changeStock(btn.getAttribute('data-key'), Number(btn.getAttribute('data-delta')));
  });

  $('searchInput').addEventListener('input', function () {
    search = this.value.trim().toLowerCase();
    renderPlayers();
  });

  $('depPresets').addEventListener('click', function (ev) {
    const btn = ev.target.closest('.preset');
    if (!btn) return;
    $('newDeposit').value = btn.getAttribute('data-dep');
  });

  $('createBtn').addEventListener('click', createPlayer);
  $('copyPinBtn').addEventListener('click', copyPin);
  [$('newNick'), $('newDeposit')].forEach(function (inp) {
    inp.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); createPlayer(); }
    });
  });

  setInterval(function () { if (!document.hidden) loadOverview(false); }, 3500);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) loadOverview(false); });

  loadOverview(true);
})();
