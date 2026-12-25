/* ============================================================
   BRAWL ХВАТАЙКА — стадии, анимации, управление
   ============================================================ */
(function () {
  'use strict';

  const S = { OFFLINE: 'offline', READY: 'ready', PULLING: 'pulling', OPEN: 'open', SPLITTING: 'splitting', REVEAL: 'reveal' };

  const $ = function (id) { return document.getElementById(id); };
  const stage = $('clawStage');
  const pile = $('pile');
  const carriage = $('clawCarriage');
  const arm = $('clawArm');
  const rod = $('clawRod');
  const clawHead = $('clawHead');
  const clawCapsule = $('clawCapsule');
  const hud = $('hud');
  const hudTip = $('hudTip');
  const cdBar = $('cdBar');
  const moveBtns = $('moveBtns');
  const grabBtn = $('grabBtn');
  const betToggle = $('betToggle');
  const openOverlay = $('openOverlay');
  const bigCapsule = $('bigCapsule');
  const revealOverlay = $('revealOverlay');
  const revealRarity = $('revealRarity');
  const revealEmoji = $('revealEmoji');
  const revealTitle = $('revealTitle');
  const revealSub = $('revealSub');
  const revealNote = $('revealNote');
  const takeBtn = $('takeBtn');
  const whiteFlash = $('whiteFlash');

  let state = S.OFFLINE;
  let bet = 15;
  let xFrac = 0.5;
  let cdRunning = false;
  let result = null;
  let timers = [];
  let dropPx = 0;

  function later(fn, ms) {
    const id = setTimeout(fn, ms);
    timers.push(id);
    return id;
  }
  function clearTimers() {
    timers.forEach(clearTimeout);
    timers = [];
  }

  /* ================= ГОРКА КАПСУЛ ================= */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function decoHtml(type) {
    if (type === 'dots') {
      return '<i class="mk mk-dot mk-dark" style="left:20%;top:16%;width:14%;height:14%"></i>' +
             '<i class="mk mk-dot mk-dark" style="left:60%;top:24%;width:11%;height:11%"></i>' +
             '<i class="mk mk-dot mk-light" style="left:28%;top:64%;width:13%;height:13%"></i>' +
             '<i class="mk mk-dot mk-light" style="left:62%;top:72%;width:9%;height:9%"></i>';
    }
    if (type === 'star') {
      return '<i class="mk mk-star mk-light" style="left:31%;top:12%;width:38%;height:38%"></i>' +
             '<i class="mk mk-dot mk-dark" style="left:14%;top:28%;width:11%;height:11%"></i>' +
             '<i class="mk mk-dot mk-dark" style="left:75%;top:34%;width:9%;height:9%"></i>' +
             '<i class="mk mk-dot mk-light" style="left:44%;top:68%;width:11%;height:11%"></i>';
    }
    // bolt
    return '<i class="mk mk-bolt mk-dark" style="left:35%;top:9%;width:30%;height:38%"></i>' +
           '<i class="mk mk-dot mk-dark" style="left:74%;top:22%;width:8%;height:8%"></i>' +
           '<i class="mk mk-star mk-light" style="left:18%;top:32%;width:16%;height:16%"></i>' +
           '<i class="mk mk-dot mk-light" style="left:62%;top:66%;width:12%;height:12%"></i>';
  }

  function buildPile() {
    const rows = [
      { n: 7,  lo: 0.25, hi: 0.75, bottom: 57,   k: 0.86, z: 1 },
      { n: 9,  lo: 0.17, hi: 0.83, bottom: 43,   k: 0.92, z: 2 },
      { n: 11, lo: 0.10, hi: 0.90, bottom: 28.5, k: 0.97, z: 3 },
      { n: 12, lo: 0.045, hi: 0.955, bottom: 14, k: 1.0,  z: 4 },
      { n: 12, lo: 0.04, hi: 0.96, bottom: 0,    k: 1.0,  z: 5 },
    ];
    const decos = ['star', 'dots', 'bolt', 'dots', 'star', 'bolt'];
    const rand = mulberry32(20261225);
    const frag = document.createDocumentFragment();
    let idx = 0;
    rows.forEach(function (row, ri) {
      for (let i = 0; i < row.n; i++) {
        const t = row.n === 1 ? 0.5 : i / (row.n - 1);
        let x = row.lo + (row.hi - row.lo) * t + (rand() - 0.5) * 0.02;
        x = Math.max(0.02, Math.min(0.98, x));
        const b = Math.max(0, row.bottom + (rand() - 0.5) * (ri === 4 ? 0 : 4));
        const k = row.k * (0.95 + rand() * 0.1);
        const el = document.createElement('div');
        el.className = 'pill-cap capsule';
        el.style.left = (x * 100).toFixed(2) + '%';
        el.style.bottom = b.toFixed(1) + '%';
        el.style.zIndex = String(row.z);
        el.style.setProperty('--k', k.toFixed(3));
        el.innerHTML = decoHtml(decos[idx % decos.length]) + '<i class="mk mk-star mk-light" style="left:30%;top:14%;width:24%;height:24%;opacity:.9"></i>';
        frag.appendChild(el);
        idx++;
      }
    });
    pile.appendChild(frag);
  }

  /* ================= ГЕОМЕТРИЯ ================= */
  function layout() {
    const H = stage.clientHeight || 600;
    const W = stage.clientWidth || 1200;
    const rodLen = Math.round(H * 0.32);
    dropPx = Math.round(H * 0.22);
    rod.style.height = rodLen + 'px';
    setX(xFrac, true);
  }

  function setX(frac, instant) {
    xFrac = Math.max(0.11, Math.min(0.89, frac));
    const W = stage.clientWidth || 1200;
    if (instant) carriage.style.transition = 'none';
    carriage.style.transform = 'translate3d(' + Math.round(xFrac * W) + 'px, 0, 0)';
    if (instant) {
      void carriage.offsetWidth;
      carriage.style.transition = '';
    }
  }

  /* ================= ТАЙМЕР / КНОПКИ ================= */
  function armCountdown() {
    cdRunning = true;
    cdBar.classList.remove('empty');
    cdBar.classList.remove('run');
    void cdBar.offsetWidth;
    cdBar.classList.add('run');
  }

  function disarmCountdown(empty) {
    cdRunning = false;
    cdBar.classList.remove('run');
    cdBar.classList.toggle('empty', !!empty);
  }

  cdBar.addEventListener('animationend', function () {
    if (state === S.READY) pull();
  });

  function updateControls() {
    const p = SD.player();
    const afford = !!(p && p.balance >= bet);
    Array.prototype.forEach.call(document.querySelectorAll('.bet-pill'), function (b) {
      b.classList.toggle('active', Number(b.getAttribute('data-bet')) === bet);
    });

    if (state !== S.READY) {
      grabBtn.disabled = true;
      if (state === S.OFFLINE) grabBtn.textContent = 'ВВЕДИ PIN';
      else if (state === S.PULLING) grabBtn.textContent = 'ХВАТАЙ…';
      else grabBtn.textContent = 'ХВАТАЙ! • ' + bet + ' 🪙';
      return;
    }
    if (!p) {
      grabBtn.disabled = true;
      grabBtn.textContent = 'ВВЕДИ PIN';
      return;
    }
    if (!afford) {
      disarmCountdown(true);
      const need = bet - p.balance;
      hudTip.textContent = 'Не хватает ' + need + ' 🪙 — пополни баланс у кассира в Классе №6';
      grabBtn.disabled = true;
      grabBtn.textContent = 'НЕ ХВАТАЕТ ' + need + ' 🪙';
      return;
    }
    grabBtn.disabled = false;
    grabBtn.textContent = 'ХВАТАЙ! • ' + bet + ' 🪙';
    hudTip.textContent = 'Двигай клешню ◀ ▶ или стрелками, затем жми зелёную кнопку!';
    if (!cdRunning) armCountdown();
  }

  function move(dir) {
    if (state !== S.READY) return;
    setX(xFrac + dir * 0.055);
  }

  /* ================= СТАДИЯ 2: ЗАХВАТ ================= */
  async function pull() {
    if (state !== S.READY || !SD.isLoggedIn()) return;
    const p = SD.player();
    if (!p || p.balance < bet) {
      SD.toast('Недостаточно смартиков — пополни у кассира в Классе №6', 'err');
      updateControls();
      return;
    }
    state = S.PULLING;
    disarmCountdown(false);
    updateControls();
    hud.classList.add('hide');
    moveBtns.classList.add('hide');

    let data;
    try {
      data = await SD.play({ game: 'claw', bet: bet });
    } catch (e) {
      SD.toast(e.message || 'Не удалось сделать хват', 'err');
      if (state === S.PULLING) {
        state = S.READY;
        hud.classList.remove('hide');
        moveBtns.classList.remove('hide');
        updateControls();
      }
      return;
    }
    if (state !== S.PULLING) return;
    result = data.result;

    // Клешня раскрывается и опускается
    clawHead.classList.remove('grab');
    clawHead.classList.add('open');
    arm.style.transitionDuration = '480ms';
    arm.style.transform = 'translateY(' + dropPx + 'px)';

    // Захват капсулы
    later(function () {
      clawHead.classList.remove('open');
      clawHead.classList.add('grab');
      clawCapsule.classList.add('show');
    }, 470);

    // Подъём
    later(function () {
      arm.style.transitionDuration = '560ms';
      arm.style.transform = 'translateY(0px)';
    }, 800);

    // Едем к центру
    later(function () { setX(0.5); }, 1270);

    // Открываем оверлей «Нажми, чтобы открыть»
    later(function () {
      if (state === S.PULLING) openStage();
    }, 1700);
  }

  /* ================= СТАДИЯ 3: ОТКРЫТИЕ ================= */
  function openStage() {
    if (!result) return;
    state = S.OPEN;
    bigCapsule.classList.remove('split', 'priming');
    openOverlay.classList.add('show');
  }

  function flashOnce() {
    whiteFlash.classList.remove('flash');
    void whiteFlash.offsetWidth;
    whiteFlash.classList.add('flash');
  }

  function openCapsule() {
    if (state !== S.OPEN) return;
    state = S.SPLITTING;
    bigCapsule.classList.add('priming');
    later(function () {
      bigCapsule.classList.remove('priming');
      bigCapsule.classList.add('split');
      flashOnce();
    }, 220);
    later(function () {
      if (state !== S.SPLITTING) return;
      openOverlay.classList.remove('show');
      showReveal();
    }, 580);
  }

  /* ================= СТАДИЯ 4: РЕДКОСТЬ И ПРИЗ ================= */
  function showReveal() {
    if (!result) return;
    state = S.REVEAL;
    const r = result;
    const rarity = r.rarity || 'rare';
    const isSuper = (rarity === 'legendary' || rarity === 'hypercharge');
    revealOverlay.className = 'reveal-overlay rarity-' + rarity + (isSuper ? ' super' : '');
    revealRarity.textContent = r.rarity_label || 'ПРИЗ';
    revealEmoji.textContent = r.emoji || '🎁';
    revealTitle.textContent = r.title || 'Приз';
    revealSub.textContent = r.subtitle || '';

    if (r.fallback) {
      revealNote.classList.remove('hidden');
      if (r.fallback.type === 'downgrade') {
        revealNote.textContent = '⚠️ «' + r.fallback.from_name + '» закончился — заменили на конфету';
      } else {
        revealNote.textContent = '⚠️ «' + r.fallback.from_name + '» закончился — начислили +' + r.fallback.coins + ' смартиков';
      }
    } else {
      revealNote.classList.add('hidden');
      revealNote.textContent = '';
    }
    void revealOverlay.offsetWidth;
    revealOverlay.classList.add('show');

    if (r.is_jackpot) {
      SD.toast('🎉 ' + r.title + ' — яркий момент!', 'ok', 2600);
    }
  }

  function finishRound() {
    if (state !== S.REVEAL) return;
    revealOverlay.classList.remove('show');
    result = null;
    clearTimers();
    state = S.READY;
    clawCapsule.classList.remove('show');
    clawHead.classList.remove('grab');
    clawHead.classList.add('open');
    arm.style.transitionDuration = '280ms';
    arm.style.transform = 'translateY(0px)';
    setX(0.5);
    hud.classList.remove('hide');
    moveBtns.classList.remove('hide');
    updateControls();
  }

  function beginReady() {
    clearTimers();
    result = null;
    state = S.READY;
    clawCapsule.classList.remove('show');
    clawHead.classList.remove('grab');
    clawHead.classList.add('open');
    arm.style.transitionDuration = '0ms';
    arm.style.transform = 'translateY(0px)';
    xFrac = 0.5;
    layout();
    hud.classList.remove('hide');
    moveBtns.classList.remove('hide');
    updateControls();
  }

  function handleLogout() {
    clearTimers();
    state = S.OFFLINE;
    cdRunning = false;
    cdBar.classList.remove('run', 'empty');
    openOverlay.classList.remove('show');
    revealOverlay.classList.remove('show');
    bigCapsule.classList.remove('split', 'priming');
    clawCapsule.classList.remove('show');
    clawHead.classList.remove('grab');
    clawHead.classList.add('open');
    arm.style.transitionDuration = '0ms';
    arm.style.transform = 'translateY(0px)';
    xFrac = 0.5;
    layout();
    hud.classList.remove('hide');
    moveBtns.classList.remove('hide');
    hudTip.textContent = 'Введи PIN, чтобы играть';
    grabBtn.disabled = true;
    grabBtn.textContent = 'ВВЕДИ PIN';
  }

  /* ================= СОБЫТИЯ ================= */
  grabBtn.addEventListener('click', function () { grabBtn.blur(); pull(); });
  takeBtn.addEventListener('click', function () { takeBtn.blur(); finishRound(); });
  openOverlay.addEventListener('click', openCapsule);
  $('moveLeft').addEventListener('click', function () { this.blur(); move(-1); });
  $('moveRight').addEventListener('click', function () { this.blur(); move(1); });

  betToggle.addEventListener('click', function (ev) {
    const btn = ev.target.closest('.bet-pill');
    if (!btn || state !== S.READY) return;
    const nb = Number(btn.getAttribute('data-bet'));
    if (nb === bet) return;
    bet = nb;
    updateControls();
  });

  document.addEventListener('keydown', function (ev) {
    if (!SD.isLoggedIn() || SD.modalOpen()) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const key = ev.key;
    if (key === 'ArrowLeft' || key === 'a' || key === 'A' || key === 'ф' || key === 'Ф') {
      ev.preventDefault();
      move(-1);
      return;
    }
    if (key === 'ArrowRight' || key === 'd' || key === 'D' || key === 'в' || key === 'В') {
      ev.preventDefault();
      move(1);
      return;
    }
    if (ev.code === 'Space' || key === ' ' || key === 'Enter') {
      ev.preventDefault();
      if (ev.repeat) return;
      if (state === S.READY) pull();
      else if (state === S.OPEN) openCapsule();
      else if (state === S.REVEAL) finishRound();
    }
  });

  window.addEventListener('resize', function () { layout(); });

  buildPile();
  layout();

  SD.init({
    topbarHost: 'topbar',
    gameTitle: 'BRAWL ХВАТАЙКА',
    screensaver: true,
    onPlayer: function (p) {
      if (state === S.OFFLINE && p) { beginReady(); return; }
      if (state === S.READY) updateControls();
    },
    onLogout: handleLogout,
  });

  updateControls();
})();
