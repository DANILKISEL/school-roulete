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
      renderSummary();
      renderPlayers();
      renderStock();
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

    return '<div class="p-card" data-pin="' + esc(p.pin) + '">' +
      '<div class="p-top">' +
        '<div class="p-id">' +
          '<div class="p-ava">🎮</div>' +
          '<div>' +
            '<div class="p-name">' + esc(p.nickname) + '</div>' +
            '<div class="p-pin">PIN <b>' + esc(p.pin) + '</b> • депозит ' + money(p.deposited) + ' 🪙 • ставок на ' + money(p.total_bet) + ' 🪙</div>' +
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
          return String(p.pin).indexOf(q) !== -1 || String(p.nickname).toLowerCase().indexOf(q) !== -1;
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
    const q = ev.target.closest('.q-btn');
    if (q) { adjust(pin, Number(q.getAttribute('data-amount'))); return; }
    const claim = ev.target.closest('[data-claim]');
    if (claim && !claim.disabled) { claimPrizes(pin); }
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
