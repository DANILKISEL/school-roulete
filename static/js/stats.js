/* ============================================================
   /stats — экран проектора СМАРТ-ДРОП 2026 × KISELGRAM
   Опрос /api/stats/live каждые 1.5 с • 4 темы • 4 режима
   ============================================================ */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var esc = (window.SD && window.SD.esc) ? window.SD.esc : function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var body = document.body;
  var GAME_LABEL = { slots: 'СЛОТЫ', claw: 'ХВАТАЙКА', roulette: 'РУЛЕТКА' };

  function fmt(n) {
    n = Math.round(Number(n) || 0);
    try { return n.toLocaleString('ru-RU'); } catch (e) { return String(n); }
  }
  function setText(id, val) {
    var el = $(id);
    if (el && el.textContent !== String(val)) el.textContent = val;
  }
  var sigs = {};
  function changed(key, val) {
    var s;
    try { s = JSON.stringify(val); } catch (e) { s = String(val); }
    if (sigs[key] === s) return false;
    sigs[key] = s;
    return true;
  }

  /* ================= ЗВУК (Web Audio, без файлов) ================= */
  var soundOn = true;
  try { soundOn = localStorage.getItem('sd_sound') !== '0'; } catch (e) {}
  var audioCtx = null;
  var soundBtn = $('soundBtn');

  function renderSound() {
    if (soundBtn) soundBtn.textContent = soundOn ? '🔊 Звук: ВКЛ' : '🔇 Звук: ВЫКЛ';
  }
  function getCtx() {
    if (audioCtx) return audioCtx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { audioCtx = new AC(); } catch (e) { audioCtx = null; }
    return audioCtx;
  }
  function unlockAudio() {
    if (!soundOn) return;
    var ctx = getCtx();
    if (ctx && ctx.state === 'suspended') {
      try { ctx.resume(); } catch (e) {}
    }
  }
  function tone(ctx, freq, start, dur, type, vol) {
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(vol || 0.15, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.04);
  }
  function fanfare() {
    if (!soundOn) return;
    var ctx = getCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
    var t0 = ctx.currentTime + 0.04;
    var notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    notes.forEach(function (f, i) { tone(ctx, f, t0 + i * 0.10, 0.26, 'triangle', 0.16); });
    var chordAt = t0 + notes.length * 0.10;
    [261.63, 329.63, 392.0, 523.25].forEach(function (f) {
      tone(ctx, f, chordAt, 1.05, 'sawtooth', 0.05);
    });
    tone(ctx, 2093.0, chordAt, 0.55, 'sine', 0.08);
  }
  if (soundBtn) {
    renderSound();
    soundBtn.addEventListener('click', function () {
      soundOn = !soundOn;
      try { localStorage.setItem('sd_sound', soundOn ? '1' : '0'); } catch (e) {}
      renderSound();
      if (soundOn) unlockAudio();
    });
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (evt) {
    window.addEventListener(evt, unlockAudio, { passive: true });
  });

  /* ================= ЧАСЫ ================= */
  var MONTHS = ['ЯНВАРЯ', 'ФЕВРАЛЯ', 'МАРТА', 'АПРЕЛЯ', 'МАЯ', 'ИЮНЯ', 'ИЮЛЯ', 'АВГУСТА', 'СЕНТЯБРЯ', 'ОКТЯБРЯ', 'НОЯБРЯ', 'ДЕКАБРЯ'];
  var DAYS = ['ВОСКРЕСЕНЬЕ', 'ПОНЕДЕЛЬНИК', 'ВТОРНИК', 'СРЕДА', 'ЧЕТВЕРГ', 'ПЯТНИЦА', 'СУББОТА'];
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function tickClock() {
    var d = new Date();
    setText('stTime', p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds()));
    setText('stDate', d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ' • ' + DAYS[d.getDay()]);
  }
  tickClock();
  setInterval(tickClock, 1000);

  /* ================= ПРОЕКТОР: ТЕМА / РЕЖИМ / ТУМБЛЕРЫ ================= */
  function applyProjector(cfg) {
    cfg = cfg || {};
    if (!changed('proj', [cfg.theme, cfg.mode, cfg.header_title, cfg.ticker_text, cfg.show_profit, cfg.show_qr, cfg.show_feed])) return;
    body.dataset.theme = cfg.theme || 'cyberpunk';
    body.dataset.mode = cfg.mode || 'dashboard';

    var title = cfg.header_title || 'СМАРТ-ДРОП 2026 × KISELGRAM';
    setText('stTitle', title);
    setText('promoTitle', title);

    var ticker = cfg.ticker_text || 'КЛАСС №6 • 25 ДЕКАБРЯ 2026 • 14:00–17:00 • 1 СМАРТИК = 10 ₽ • КИБЕР-СЛОТЫ • BRAWL ХВАТАЙКА • КИБЕР-РУЛЕТКА • ЗАБИРАЙ ПРИЗЫ В КЛАССЕ №6 • KISELGRAM.RU';
    setText('tickerText', ticker);
    setText('tickerText2', ticker);

    var profitOn = cfg.show_profit !== false;
    var profitEls = document.querySelectorAll('.kpi-profit');
    for (var i = 0; i < profitEls.length; i++) profitEls[i].classList.toggle('hidden', !profitOn);
    $('kpis').classList.toggle('profit-off', !profitOn);

    var qrOn = cfg.show_qr !== false;
    body.classList.toggle('no-qr', !qrOn);
    $('modeGoal').classList.toggle('no-side', !qrOn);

    var feedOn = cfg.show_feed !== false;
    body.classList.toggle('hide-feed', !feedOn);
  }

  /* ================= KPI ================= */
  function renderKpis(m) {
    m = m || {};
    setText('kpiPlayers', fmt(m.players));
    setText('kpiBets', fmt(m.total_bets));
    setText('kpiWon', fmt(m.total_won_ticks));
    setText('kpiPrizes', fmt(m.physical_prizes));
    setText('kpiPrizesSub', 'призы • не забрано: ' + fmt(m.unclaimed));
    setText('kpiJackpots', fmt(m.jackpots));
    setText('kpiProfit', fmt(m.net_profit));
    var profit = $('kpiProfit');
    if (profit) profit.style.color = (Number(m.net_profit) < 0) ? '#F87171' : '';
  }

  /* ================= ЛИДЕРБОРД ================= */
  function lbRow(p) {
    var cls = (p.place >= 1 && p.place <= 3) ? ' r' + p.place : '';
    return '<div class="lb-row' + cls + '">' +
      '<div class="rank">' + p.place + '</div>' +
      '<div class="lb-who"><div class="lb-name">' + esc(p.nickname) + '</div>' +
      '<div class="lb-meta">баланс ' + fmt(p.balance) + ' 🪙 • призов: ' + fmt(p.prizes_won) + '</div></div>' +
      '<div class="lb-amount">' + fmt(p.deposited) + '<small>депозит 🪙</small></div>' +
      '</div>';
  }

  function renderBoard(top) {
    top = top || [];
    if (!changed('board', top)) return;

    // Дашборд: список 1–10
    var list = $('boardList');
    if (list) {
      list.innerHTML = top.length
        ? top.slice(0, 10).map(lbRow).join('')
        : '<div class="board-empty">Пока нет игроков — касса создаёт первый PIN</div>';
    }

    // Лидерборд-режим: подиум (2 место — 1 место — 3 место) + список 4–10
    var podium = $('podium');
    if (podium) {
      if (!top.length) {
        podium.innerHTML = '<div class="board-empty">Пока нет игроков — касса создаёт первый PIN</div>';
      } else {
        var byPlace = {};
        top.forEach(function (p) { if (p.place <= 3) byPlace[p.place] = p; });
        var html = '';
        [2, 1, 3].forEach(function (place) {
          var p = byPlace[place];
          if (!p) return;
          var medal = place === 1 ? '🥇' : (place === 2 ? '🥈' : '🥉');
          html += '<div class="pod pod-' + place + '">' +
            '<div class="pod-medal">' + medal + '</div>' +
            '<div class="pod-place">' + place + ' место</div>' +
            '<div class="pod-name">' + esc(p.nickname) + '</div>' +
            '<div class="pod-dep">' + fmt(p.deposited) + ' 🪙</div>' +
            '<div class="pod-sub">призов: ' + fmt(p.prizes_won) + ' • баланс: ' + fmt(p.balance) + '</div>' +
            '</div>';
        });
        podium.innerHTML = html;
      }
    }
    var big = $('boardBigList');
    if (big) {
      var rest = top.slice(3, 10);
      big.innerHTML = rest.length ? rest.map(lbRow).join('') : '';
    }
  }

  function renderBoardStats(m) {
    m = m || {};
    setText('bsBets', fmt(m.total_bets) + ' 🪙');
    setText('bsPrizes', fmt(m.physical_prizes));
    setText('bsPlayers', fmt(m.players));
    setText('bsJackpots', fmt(m.jackpots));
  }

  /* ================= ЛЕНТА ПОБЕД ================= */
  function renderFeed(wins) {
    wins = wins || [];
    if (!changed('feed', wins)) return;
    var list = $('feedList');
    if (!list) return;
    if (!wins.length) {
      list.innerHTML = '<div class="feed-empty">Пока тихо… Сделай первую ставку на / или /claw</div>';
      return;
    }
    list.innerHTML = wins.map(function (w) {
      var game = GAME_LABEL[w.game] || String(w.game || '').toUpperCase();
      var title = w.title || w.name || 'Приз';
      var cls = w.is_jackpot ? ' feed-jackpot' : '';
      return '<div class="feed-row' + cls + '">' +
        '<div class="feed-emoji">' + esc(w.emoji || '🎁') + '</div>' +
        '<div class="feed-text">' +
        '<div class="feed-name"><b>' + esc(w.nickname || 'Игрок') + '</b> • ' + esc(title) + '</div>' +
        '<div class="feed-prize">' + esc(game) + ' • ставка ' + fmt(w.bet) + ' 🪙</div>' +
        '</div>' +
        '<div class="feed-time">' + esc(w.time || '') + '</div>' +
        '</div>';
    }).join('');
  }

  /* ================= СКЛАД ================= */
  function renderStock(stock) {
    stock = stock || [];
    if (!changed('stock', stock)) return;
    var total = 0, init = 0;
    var list = $('stockList');
    if (!list) return;
    list.innerHTML = stock.map(function (s) {
      var cur = Math.max(0, Number(s.stock) || 0);
      var cap = Math.max(1, Number(s.initial) || 1);
      total += cur; init += cap;
      var pct = Math.max(0, Math.min(100, Math.round(cur / cap * 100)));
      var low = cur === 0 || (cur / cap) <= 0.2;
      return '<div class="srow">' +
        '<div class="srow-emoji">' + esc(s.emoji || '🍬') + '</div>' +
        '<div class="srow-info"><div class="srow-name">' + esc(s.name || s.key) + '</div>' +
        '<div class="srow-bar' + (low ? ' low' : '') + '"><i style="width:' + pct + '%"></i></div></div>' +
        '<div class="srow-num' + (cur === 0 ? ' zero' : '') + '">' + cur + '</div>' +
        '</div>';
    }).join('');
    setText('stockTotal', total + ' / ' + init);
  }

  /* ================= ЦЕЛЬ ================= */
  function renderGoal(data) {
    var m = data.main || {};
    var cfg = data.projector || {};
    var target = Math.max(1, Number(cfg.goal_target) || 8000);
    var bets = Math.max(0, Number(m.total_bets) || 0);
    var pctRaw = bets / target * 100;
    var pct = Math.min(100, pctRaw);
    var done = bets >= target;

    setText('goalNow', fmt(bets));
    setText('goalTarget', fmt(target));
    var fill = $('goalFill');
    if (fill) {
      var w = pct.toFixed(1) + '%';
      if (fill.style.width !== w) fill.style.width = w;
      fill.classList.toggle('reached', done);
    }
    setText('goalPct', Math.min(100, Math.floor(pctRaw)) + '%');
    setText('goalLeft', done ? 'Собрано ' + fmt(bets) + ' 🪙' : 'Осталось ' + fmt(Math.max(0, target - bets)) + ' 🪙');
    var msg = $('goalMsg');
    if (msg) {
      setText('goalMsg', done ? 'ЦЕЛЬ ДОСТИГНУТА! 🎉' : 'ВПЕРЁД К ЦЕЛИ!');
      msg.classList.toggle('done', done);
    }
    setText('goalPlayers', fmt(m.players));
    setText('goalGames', fmt(m.games));
    setText('goalPrizes', fmt(m.physical_prizes));
    setText('goalJackpots', fmt(m.jackpots));
  }

  /* ================= HYPE / JACKPOT BLAST ================= */
  var lastHype = null;
  var hypeTimer = null;
  var HYPE_EMOJI = ['🔥', '👑', '💥', '⚡', '🏆', '🎉', '💎'];
  function triggerHype(label) {
    var ov = $('hypeOverlay');
    if (!ov) return;
    setText('hypeTitle', String(label || 'ДЖЕКПОТ!').toUpperCase());
    var em = $('hypeEmoji');
    if (em) em.textContent = HYPE_EMOJI[Math.floor(Math.random() * HYPE_EMOJI.length)];
    ov.classList.add('show');
    if (hypeTimer) clearTimeout(hypeTimer);
    hypeTimer = setTimeout(function () { ov.classList.remove('show'); }, 5000);
    fanfare();
  }
  function handleHype(hype) {
    if (!hype || typeof hype.counter === 'undefined') return;
    var c = Number(hype.counter) || 0;
    if (lastHype === null) { lastHype = c; return; }
    if (c !== lastHype) {
      lastHype = c;
      triggerHype(hype.label);
    }
  }

  /* ================= ОПРОС /api/stats/live ================= */
  var polling = false;
  function setLive(ok) {
    var live = $('stLive');
    if (live) live.classList.toggle('offline', !ok);
    setText('feedPill', ok ? 'LIVE' : 'НЕТ СВЯЗИ');
  }
  function render(data) {
    applyProjector(data.projector || {});
    renderKpis(data.main || {});
    renderBoard(data.top_players || []);
    renderBoardStats(data.main || {});
    renderFeed(data.recent_wins || []);
    renderStock(data.stock || []);
    renderGoal(data);
    handleHype(data.hype);
  }
  function poll() {
    if (polling) return;
    polling = true;
    fetch('/api/stats/live', { cache: 'no-store', headers: { 'Accept': 'application/json' } })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || data.success === false) throw new Error('bad data');
        render(data);
        setLive(true);
      })
      .catch(function () { setLive(false); })
      .then(function () { polling = false; });
  }
  poll();
  setInterval(poll, 1500);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
})();
