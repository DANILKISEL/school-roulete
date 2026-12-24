/* ============================================================
   /projector-control — логика пульта
   ============================================================ */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var DEFAULT_TEXT = {
    header_title: 'СМАРТ-ДРОП 2026 × KISELGRAM',
    ticker_text: 'КЛАСС №6 • 25 ДЕКАБРЯ 2026 • 14:00–17:00 • 1 СМАРТИК = 10 ₽ • КИБЕР-СЛОТЫ • BRAWL ХВАТАЙКА • КИБЕР-РУЛЕТКА • ЗАБИРАЙ ПРИЗЫ В КЛАССЕ №6 • KISELGRAM.RU',
    goal_target: 8000
  };

  var cfg = null;
  var pending = {};
  var saveTimer = null;
  var saving = false;
  var connTimer = null;
  var lastError = '';

  var fields = {
    header_title: $('headerTitle'),
    ticker_text: $('tickerText'),
    goal_target: $('goalTarget')
  };

  function setState(kind, text) {
    var el = $('saveState');
    if (!el) return;
    el.classList.remove('saving', 'saved', 'error');
    if (kind) el.classList.add(kind);
    el.textContent = text;
  }
  function setConn(ok) {
    var el = $('connStatus');
    if (!el) return;
    el.textContent = ok ? '● Онлайн' : '● Нет связи';
    el.className = 'pc-conn ' + (ok ? 'on' : 'off');
  }
  function updateCounters() {
    var t = fields.header_title, k = fields.ticker_text;
    if (t) $('titleCount').textContent = t.value.length + ' / 70';
    if (k) $('tickerCount').textContent = k.value.length + ' / 400';
  }

  function paintButtons() {
    if (!cfg) return;
    var themes = document.querySelectorAll('#themeOpts .pc-theme');
    for (var i = 0; i < themes.length; i++) {
      themes[i].classList.toggle('active', themes[i].dataset.theme === cfg.theme);
    }
    var modes = document.querySelectorAll('#modeOpts .pc-opt');
    for (var j = 0; j < modes.length; j++) {
      modes[j].classList.toggle('active', modes[j].dataset.mode === cfg.mode);
    }
    $('themeNow').textContent = cfg.theme;
    $('modeNow').textContent = cfg.mode;
    if ($('showProfit')) $('showProfit').checked = !!cfg.show_profit;
    if ($('showQr')) $('showQr').checked = !!cfg.show_qr;
    if ($('showFeed')) $('showFeed').checked = !!cfg.show_feed;
  }

  function paintFields(force) {
    if (!cfg) return;
    Object.keys(fields).forEach(function (key) {
      var el = fields[key];
      if (!el) return;
      if (!force && document.activeElement === el) return;
      if (pending.hasOwnProperty(key)) return;
      var val = String(cfg[key] == null ? '' : cfg[key]);
      if (el.value !== val) el.value = val;
    });
    updateCounters();
  }

  function applyConfig(next, force) {
    cfg = next;
    paintButtons();
    paintFields(force);
  }

  async function loadConfig() {
    try {
      var res = await SD.api('/api/projector/config');
      setConn(true);
      applyConfig(res.config, false);
    } catch (e) {
      setConn(false);
    }
  }

  /* ---------------- Сохранение ---------------- */
  function validatePatch(patch) {
    var out = {};
    if (patch.hasOwnProperty('theme')) out.theme = patch.theme;
    if (patch.hasOwnProperty('mode')) out.mode = patch.mode;
    if (patch.hasOwnProperty('show_profit')) out.show_profit = !!patch.show_profit;
    if (patch.hasOwnProperty('show_qr')) out.show_qr = !!patch.show_qr;
    if (patch.hasOwnProperty('show_feed')) out.show_feed = !!patch.show_feed;
    if (patch.hasOwnProperty('header_title')) {
      var t = String(patch.header_title || '').replace(/\s+/g, ' ').trim();
      if (!t) { SD.toast('Заголовок не может быть пустым', 'err'); return null; }
      out.header_title = t.slice(0, 70);
    }
    if (patch.hasOwnProperty('ticker_text')) {
      out.ticker_text = String(patch.ticker_text || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    }
    if (patch.hasOwnProperty('goal_target')) {
      var g = parseInt(patch.goal_target, 10);
      if (!isFinite(g) || g < 50 || g > 1000000) {
        SD.toast('Цель должна быть числом от 50 до 1 000 000', 'err');
        return null;
      }
      out.goal_target = g;
    }
    return out;
  }

  async function flushSave() {
    saveTimer = null;
    if (saving) { scheduleSave(0); return; }
    var raw = pending;
    pending = {};
    if (!Object.keys(raw).length) return;
    var patch = validatePatch(raw);
    if (!patch) { setState('error', 'Проверь поле'); return; }
    if (!Object.keys(patch).length) return;
    saving = true;
    setState('saving', 'Сохраняю…');
    try {
      var res = await SD.api('/api/projector/config', { method: 'POST', body: JSON.stringify(patch) });
      setConn(true);
      applyConfig(res.config, true);
      lastError = '';
      setState('saved', '✓ Сохранено ' + new Date().toLocaleTimeString('ru-RU'));
    } catch (e) {
      setState('error', 'Ошибка: не сохранено');
      if (e && e.message && e.message !== lastError) {
        lastError = e.message;
        SD.toast(e.message || 'Не удалось сохранить', 'err');
      }
      if (!e || e.status === 0) setConn(false);
    } finally {
      saving = false;
      if (Object.keys(pending).length) scheduleSave(500);
    }
  }

  function scheduleSave(delay) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, typeof delay === 'number' ? delay : 650);
    setState('saving', 'Сохраняю…');
  }

  function queue(patch) {
    Object.keys(patch).forEach(function (k) { pending[k] = patch[k]; });
    scheduleSave(650);
  }

  /* ---------------- HYPE ---------------- */
  async function sendHype() {
    var label = ($('hypeLabel').value || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'ДЖЕКПОТ!';
    var btn = $('hypeBtn');
    if (btn) btn.disabled = true;
    try {
      var res = await SD.api('/api/projector/hype', { method: 'POST', body: JSON.stringify({ label: label }) });
      setConn(true);
      SD.toast('HYPE отправлен на экран: ' + res.hype.label, 'ok', 2600);
      var flash = $('saveState');
      if (flash) {
        flash.classList.remove('saved'); flash.classList.add('saving');
        flash.textContent = '🔥 HYPE #' + res.hype.counter;
      }
    } catch (e) {
      SD.toast(e.message || 'Не удалось отправить HYPE', 'err');
      if (!e || e.status === 0) setConn(false);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------------- События ---------------- */
  // Темы и режимы — мгновенное сохранение
  document.querySelectorAll('#themeOpts .pc-theme').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var theme = btn.dataset.theme;
      if (cfg) cfg.theme = theme;
      paintButtons();
      queue({ theme: theme });
    });
  });
  document.querySelectorAll('#modeOpts .pc-opt').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var mode = btn.dataset.mode;
      if (cfg) cfg.mode = mode;
      paintButtons();
      queue({ mode: mode });
    });
  });

  // Тумблеры — мгновенное сохранение
  [['showProfit', 'show_profit'], ['showQr', 'show_qr'], ['showFeed', 'show_feed']].forEach(function (pair) {
    var el = $(pair[0]);
    if (!el) return;
    el.addEventListener('change', function () {
      var p = {}; p[pair[1]] = el.checked;
      if (cfg) cfg[pair[1]] = el.checked;
      queue(p);
    });
  });

  // Поля текста
  if (fields.header_title) {
    fields.header_title.addEventListener('input', function () {
      updateCounters();
      var v = fields.header_title.value;
      // Пустой заголовок не отправляем — ждём blur
      if (v.trim()) queue({ header_title: v });
    });
    fields.header_title.addEventListener('blur', function () {
      if (cfg && !fields.header_title.value.trim()) {
        fields.header_title.value = cfg.header_title;
        updateCounters();
        SD.toast('Пустой заголовок не сохранён — возвращён прежний', 'info');
      } else {
        queue({ header_title: fields.header_title.value });
      }
    });
  }
  if (fields.ticker_text) {
    fields.ticker_text.addEventListener('input', function () {
      updateCounters();
      queue({ ticker_text: fields.ticker_text.value });
    });
    fields.ticker_text.addEventListener('blur', function () {
      queue({ ticker_text: fields.ticker_text.value });
    });
  }
  if (fields.goal_target) {
    fields.goal_target.addEventListener('input', function () {
      var v = fields.goal_target.value.trim();
      var n = parseInt(v, 10);
      if (v !== '' && isFinite(n) && n >= 50 && n <= 1000000) queue({ goal_target: n });
    });
    fields.goal_target.addEventListener('blur', function () {
      var n = parseInt(fields.goal_target.value, 10);
      if (!isFinite(n) || n < 50 || n > 1000000) {
        if (cfg) fields.goal_target.value = cfg.goal_target;
        SD.toast('Цель должна быть числом от 50 до 1 000 000', 'err');
      } else {
        queue({ goal_target: n });
      }
    });
  }

  // Пресеты цели
  document.querySelectorAll('#goalPresets .chip-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var n = parseInt(btn.dataset.goal, 10);
      if (fields.goal_target) fields.goal_target.value = n;
      queue({ goal_target: n });
    });
  });

  // Пресеты HYPE
  document.querySelectorAll('#hypePresets .chip-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if ($('hypeLabel')) $('hypeLabel').value = btn.dataset.label || '';
      document.querySelectorAll('#hypePresets .chip-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      sendHype();
    });
  });
  if ($('hypeBtn')) $('hypeBtn').addEventListener('click', sendHype);
  if ($('hypeLabel')) {
    $('hypeLabel').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); sendHype(); }
    });
  }

  // Кнопки сохранения / сброса
  if ($('saveBtn')) {
    $('saveBtn').addEventListener('click', function () {
      Object.keys(fields).forEach(function (key) {
        if (!fields[key]) return;
        if (key === 'goal_target') {
          var n = parseInt(fields[key].value, 10);
          if (isFinite(n)) pending[key] = n;
        } else {
          pending[key] = fields[key].value;
        }
      });
      if (cfg) {
        pending.theme = cfg.theme; pending.mode = cfg.mode;
        pending.show_profit = !!cfg.show_profit; pending.show_qr = !!cfg.show_qr; pending.show_feed = !!cfg.show_feed;
      }
      flushSave();
    });
  }
  if ($('resetTextBtn')) {
    $('resetTextBtn').addEventListener('click', function () {
      if (fields.header_title) fields.header_title.value = DEFAULT_TEXT.header_title;
      if (fields.ticker_text) fields.ticker_text.value = DEFAULT_TEXT.ticker_text;
      if (fields.goal_target) fields.goal_target.value = DEFAULT_TEXT.goal_target;
      updateCounters();
      queue({
        header_title: DEFAULT_TEXT.header_title,
        ticker_text: DEFAULT_TEXT.ticker_text,
        goal_target: DEFAULT_TEXT.goal_target
      });
    });
  }

  // Ctrl+S / Cmd+S — сохранить сейчас
  document.addEventListener('keydown', function (ev) {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      if ($('saveBtn')) $('saveBtn').click();
    }
  });

  // Старт + опрос каждые 2 секунды
  loadConfig();
  setInterval(loadConfig, 2000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) loadConfig(); });
})();
