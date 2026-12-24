#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
СМАРТ-ДРОП 2026 × KISELGRAM
Школьная благотворительная ярмарка — Класс №6 (Gaming Class)
25 декабря 2026, 14:00–17:00

Запуск:  python3 app.py  (порт 6589)
"""
import base64
import io
import json
import math
import os
import random
import re
import threading
from datetime import datetime

import qrcode
from qrcode.constants import ERROR_CORRECT_M
from flask import Flask, jsonify, render_template, request
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import func, text
from sqlalchemy.exc import IntegrityError

# ============================================================
# КОНФИГУРАЦИЯ
# ============================================================
BASE_DIR = os.path.abspath(os.path.dirname(__file__))
APP_PORT = int(os.environ.get('PORT', '6589'))
QR_URL = os.environ.get('SD_QR_URL', 'http://smartdrop.kiselgram.ru/m')
CLAIM_POINT = 'Класс №6'
EVENT_DATE = '25 декабря 2026'
EVENT_TIME = '14:00–17:00'
SITE = os.environ.get('SD_SITE', 'smartdrop.kiselgram.ru')
MAIN_SITE = os.environ.get('SD_MAIN_SITE', 'kiselgram.ru')

app = Flask(__name__)
os.makedirs(app.instance_path, exist_ok=True)
app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///' + os.path.join(app.instance_path, 'school_fair_2026.db')
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
app.config['SQLALCHEMY_ENGINE_OPTIONS'] = {'connect_args': {'timeout': 20}}
app.config['JSON_AS_ASCII'] = False
app.json.ensure_ascii = False

db = SQLAlchemy(app)
game_lock = threading.Lock()


# ============================================================
# МОДЕЛИ
# ============================================================
class Player(db.Model):
    __tablename__ = 'players'
    id = db.Column(db.Integer, primary_key=True)
    pin = db.Column(db.String(4), unique=True, nullable=False, index=True)
    card_code = db.Column(db.String(16), nullable=True, index=True)
    nickname = db.Column(db.String(32), nullable=False)
    balance = db.Column(db.Integer, default=0, nullable=False)
    deposited = db.Column(db.Integer, default=0, nullable=False)
    total_bet = db.Column(db.Integer, default=0, nullable=False)
    total_won = db.Column(db.Integer, default=0, nullable=False)
    prizes_won = db.Column(db.Integer, default=0, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.now)
    last_seen = db.Column(db.DateTime, default=datetime.now)


class CandyStock(db.Model):
    __tablename__ = 'candy_stock'
    key = db.Column(db.String(32), primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    emoji = db.Column(db.String(16), default='🍬')
    details = db.Column(db.String(160), default='')
    stock = db.Column(db.Integer, default=0, nullable=False)
    initial = db.Column(db.Integer, default=0, nullable=False)


class Prize(db.Model):
    """Приз, который игрок ещё не забрал в Классе №6."""
    __tablename__ = 'prizes'
    id = db.Column(db.Integer, primary_key=True)
    player_id = db.Column(db.Integer, db.ForeignKey('players.id'), nullable=False, index=True)
    stock_key = db.Column(db.String(32), nullable=False)
    name = db.Column(db.String(120), nullable=False)
    emoji = db.Column(db.String(16), default='🍬')
    source = db.Column(db.String(24), default='slots')
    claimed = db.Column(db.Boolean, default=False, nullable=False, index=True)
    note = db.Column(db.String(160), default='')
    created_at = db.Column(db.DateTime, default=datetime.now)
    claimed_at = db.Column(db.DateTime, nullable=True)


class Win(db.Model):
    """Лог каждого сыгранного раунда."""
    __tablename__ = 'wins'
    id = db.Column(db.Integer, primary_key=True)
    player_id = db.Column(db.Integer, db.ForeignKey('players.id'), nullable=True, index=True)
    nickname = db.Column(db.String(64), default='Игрок')
    game = db.Column(db.String(24), nullable=False, index=True)
    bet = db.Column(db.Integer, default=0, nullable=False)
    tier_label = db.Column(db.String(64), default='')
    prize_key = db.Column(db.String(32), nullable=True)
    prize_name = db.Column(db.String(160), nullable=False)
    prize_title = db.Column(db.String(120), nullable=False)
    prize_emoji = db.Column(db.String(16), default='🎁')
    prize_amount = db.Column(db.Integer, default=0, nullable=False)
    rarity = db.Column(db.String(24), nullable=True)
    is_jackpot = db.Column(db.Boolean, default=False, nullable=False)
    is_fallback = db.Column(db.Boolean, default=False, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.now, index=True)


class Setting(db.Model):
    __tablename__ = 'settings'
    key = db.Column(db.String(64), primary_key=True)
    value = db.Column(db.Text, default='{}')


class RedeemedVoucher(db.Model):
    """Одноразовые Д-коды («блинчики») номиналом +5 смартиков."""
    __tablename__ = 'redeemed_vouchers'
    id = db.Column(db.Integer, primary_key=True)
    code_num = db.Column(db.Integer, unique=True, nullable=False, index=True)
    redeemed_by_pin = db.Column(db.String(4), nullable=True, index=True)
    redeemed_at = db.Column(db.DateTime, default=datetime.now, nullable=False)


class GameLog(db.Model):
    """Журнал событий: игровые раунды и бонусные начисления (ставка 0)."""
    __tablename__ = 'game_logs'
    id = db.Column(db.Integer, primary_key=True)
    player_id = db.Column(db.Integer, db.ForeignKey('players.id'), nullable=True, index=True)
    pin = db.Column(db.String(4), nullable=True, index=True)
    nickname = db.Column(db.String(64), default='Игрок', nullable=False)
    game = db.Column(db.String(24), default='bonus', nullable=False, index=True)
    bet = db.Column(db.Integer, default=0, nullable=False)
    prize_name = db.Column(db.String(200), default='', nullable=False)
    prize_title = db.Column(db.String(200), default='', nullable=False)
    prize_emoji = db.Column(db.String(16), default='🥞', nullable=False)
    prize_amount = db.Column(db.Integer, default=0, nullable=False)
    description = db.Column(db.String(255), default='', nullable=False)
    note = db.Column(db.String(255), default='', nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.now, nullable=False, index=True)


# ============================================================
# ИНВЕНТАРЬ КОНФЕТ (ТОЧНЫЕ ОСТАТКИ LENTA — 58 ШТУК)
# ============================================================
CANDY_META = {
    'barbaris': {'emoji': '🍬', 'name': 'Конфетка Барбарис', 'details': 'Карамель Барбарис', 'initial': 31},
    'mini_bar': {'emoji': '🍫', 'name': 'Мини-батончик Snickers / Mars', 'details': '7 Snickers + 7 Mars', 'initial': 14},
    'bronze_bag': {'emoji': '🥉', 'name': 'Бронзовый пакет', 'details': '5 Барбарис + Twix mini', 'initial': 8},
    'silver_bag': {'emoji': '🥈', 'name': 'Серебряный пакет', 'details': '4 Барбарис + Bounty mini', 'initial': 4},
    'golden_bag': {'emoji': '🥇', 'name': 'Золотой пакет', 'details': '4 Барбарис + Twix + Bounty', 'initial': 1},
}
CANDY_ORDER = ['barbaris', 'mini_bar', 'bronze_bag', 'silver_bag', 'golden_bag']


# ============================================================
# ТАБЛИЦЫ ПРИЗОВ (СУММА ВЕРОЯТНОСТЕЙ = 100)
# ============================================================
def P(weight, full, title, subtitle, emoji, stock_key=None, coins=0, jackpot=False, **extra):
    d = {
        'weight': weight, 'full': full, 'title': title, 'subtitle': subtitle, 'emoji': emoji,
        'stock_key': stock_key, 'coins': coins, 'jackpot': jackpot,
    }
    d.update(extra)
    return d


SLOT_TIERS = {
    10: {'label': 'База', 'prizes': [
        P(50, '🍬 Конфетка Барбарис', 'Конфетка Барбарис', 'Кисло-сладкая карамель', '🍬', 'barbaris', symbols=['🍬', '🍬', '🍬']),
        P(35, '🍫 Мини-батончик (Snickers / Mars)', 'Мини-батончик', 'Snickers / Mars', '🍫', 'mini_bar', symbols=['🍫', '🍫', '🍫']),
        P(10, '🪙 Возврат 5 смартиков', 'Возврат 5 смартиков', 'на баланс', '🪙', coins=5, symbols=['🪙', '🪙', '🪙']),
        P(5, '👑 ДЖЕКПОТ 10 смартиков!', 'ДЖЕКПОТ 10 смартиков!', 'на баланс', '👑', coins=10, jackpot=True, symbols=['💰', '💰', '💰']),
    ]},
    15: {'label': 'Бронза', 'prizes': [
        P(50, '🍫 Мини-батончик (Snickers / Mars)', 'Мини-батончик', 'Snickers / Mars', '🍫', 'mini_bar', symbols=['🍫', '🍫', '🍫']),
        P(35, '🥉 Бронзовый пакет (5 Барбарис + Twix)', 'Бронзовый пакет', '5 Барбарис + Twix', '🥉', 'bronze_bag', symbols=['🥉', '🥉', '🥉']),
        P(10, '🪙 Возврат 5 смартиков', 'Возврат 5 смартиков', 'на баланс', '🪙', coins=5, symbols=['🪙', '🪙', '🪙']),
        P(5, '👑 ДЖЕКПОТ 15 смартиков!', 'ДЖЕКПОТ 15 смартиков!', 'на баланс', '👑', coins=15, jackpot=True, symbols=['💰', '💰', '💰']),
    ]},
    25: {'label': 'Серебро', 'prizes': [
        P(50, '🥉 Бронзовый пакет (5 Барбарис + Twix)', 'Бронзовый пакет', '5 Барбарис + Twix', '🥉', 'bronze_bag', symbols=['🥉', '🥉', '🥉']),
        P(35, '🥈 Серебряный пакет (4 Барбарис + Bounty)', 'Серебряный пакет', '4 Барбарис + Bounty', '🥈', 'silver_bag', symbols=['🥈', '🥈', '🥈']),
        P(10, '🪙 Возврат 10 смартиков', 'Возврат 10 смартиков', 'на баланс', '🪙', coins=10, symbols=['🪙', '🪙', '🪙']),
        P(5, '🔥 ДЖЕКПОТ 25 смартиков!', 'ДЖЕКПОТ 25 смартиков!', 'на баланс', '🔥', coins=25, jackpot=True, symbols=['💎', '💎', '💎']),
    ]},
    50: {'label': 'Золото', 'prizes': [
        P(50, '🥈 Серебряный пакет (4 Барбарис + Bounty)', 'Серебряный пакет', '4 Барбарис + Bounty', '🥈', 'silver_bag', symbols=['🥈', '🥈', '🥈']),
        P(30, '🥇 ЗОЛОТОЙ ПАКЕТ (4 Барбарис + Twix + Bounty)', 'ЗОЛОТОЙ ПАКЕТ', '4 Барбарис + Twix + Bounty', '🥇', 'golden_bag', symbols=['🥇', '🥇', '🥇']),
        P(15, '🪙 Кэшбэк 20 смартиков', 'Кэшбэк 20 смартиков', 'на баланс', '🪙', coins=20, symbols=['💎', '💎', '💎']),
        P(5, '👑 МЕГА-ДЖЕКПОТ 50 смартиков!', 'МЕГА-ДЖЕКПОТ 50 смартиков!', 'на баланс', '👑', coins=50, jackpot=True, symbols=['7️⃣', '7️⃣', '7️⃣']),
    ]},
}

CLAW_TIERS = {
    15: {'label': 'Brawl Drop', 'prizes': [
        P(50, '🟩 РЕДКИЙ: Конфетка Барбарис', 'Конфетка Барбарис', 'Кисло-сладкая карамель', '🍬', 'barbaris', rarity='rare', rarity_label='РЕДКИЙ'),
        P(35, '🟦 СВЕРХРЕДКИЙ: Мини-батончик (Snickers / Mars)', 'Мини-батончик', 'Snickers / Mars', '🍫', 'mini_bar', rarity='superrare', rarity_label='СВЕРХРЕДКИЙ'),
        P(10, '🟪 ЭПИЧЕСКИЙ: Бронзовый пакет (5 Барбарис + Twix)', 'Бронзовый пакет', '5 Барбарис + Twix', '🥉', 'bronze_bag', rarity='epic', rarity_label='ЭПИЧЕСКИЙ'),
        P(5, '🟨 ЛЕГЕНДАРНЫЙ: +15 смартиков на баланс!', '+15 смартиков', 'на баланс', '🪙', coins=15, jackpot=True, rarity='legendary', rarity_label='ЛЕГЕНДАРНЫЙ'),
    ]},
    25: {'label': 'Mega Box Claw', 'prizes': [
        P(50, '🟪 ЭПИЧЕСКИЙ: Мини-батончик (Snickers / Mars)', 'Мини-батончик', 'Snickers / Mars', '🍫', 'mini_bar', rarity='epic', rarity_label='ЭПИЧЕСКИЙ'),
        P(35, '🟥 МИФИЧЕСКИЙ: Бронзовый пакет (5 Барбарис + Twix)', 'Бронзовый пакет', '5 Барбарис + Twix', '🥉', 'bronze_bag', rarity='mythic', rarity_label='МИФИЧЕСКИЙ'),
        P(10, '🟨 ЛЕГЕНДАРНЫЙ: Серебряный пакет (4 Барбарис + Bounty)', 'Серебряный пакет', '4 Барбарис + Bounty', '🥈', 'silver_bag', rarity='legendary', rarity_label='ЛЕГЕНДАРНЫЙ'),
        P(5, '🌈 ГИПЕРЗАРЯД: +25 смартиков на баланс!', '+25 смартиков', 'на баланс', '⚡', coins=25, jackpot=True, rarity='hypercharge', rarity_label='ГИПЕРЗАРЯД'),
    ]},
}

ROULETTE_PRIZES = [
    P(50, '🍬 Конфетка Барбарис', 'Конфетка Барбарис', 'Кисло-сладкая карамель', '🍬', 'barbaris'),
    P(35, '🍫 Мини-батончик (Snickers / Mars)', 'Мини-батончик', 'Snickers / Mars', '🍫', 'mini_bar'),
    P(10, '🪙 Возврат 5 смартиков', 'Возврат 5 смартиков', 'на баланс', '🪙', coins=5),
    P(5, '👑 ДЖЕКПОТ 25 смартиков!', 'ДЖЕКПОТ 25 смартиков!', 'на баланс', '👑', coins=25, jackpot=True),
]
ROULETTE_TIERS = {bet: {'label': f'Ставка {bet}', 'prizes': ROULETTE_PRIZES} for bet in (5, 10, 25)}

GAMES = {
    'slots': {'title': 'КИБЕР-СЛОТЫ', 'tiers': SLOT_TIERS},
    'claw': {'title': 'BRAWL ХВАТАЙКА', 'tiers': CLAW_TIERS},
    'roulette': {'title': 'КИБЕР-РУЛЕТКА', 'tiers': ROULETTE_TIERS},
}

SLOT_STRIP = ['🍬', '🍫', '🪙', '💎', '🔔', '🍋', '⭐', '7️⃣']

# 20 секторов рулетки (18° каждый): 10 барбарис, 7 мини-батончик, 2 возврат, 1 джекпот
WHEEL_SEGMENTS = [
    'mini_bar', 'barbaris', 'barbaris', 'cashback', 'barbaris',
    'mini_bar', 'barbaris', 'barbaris', 'jackpot', 'mini_bar',
    'barbaris', 'barbaris', 'mini_bar', 'barbaris', 'cashback',
    'mini_bar', 'barbaris', 'barbaris', 'mini_bar', 'barbaris',
]
WHEEL_INDEX = {k: [i for i, s in enumerate(WHEEL_SEGMENTS) if s == k] for k in ('barbaris', 'mini_bar', 'cashback', 'jackpot')}

DEFAULT_PROJECTOR = {
    'theme': 'cyberpunk',
    'mode': 'dashboard',
    'header_title': 'СМАРТ-ДРОП 2026 × KISELGRAM',
    'ticker_text': 'КЛАСС №6 • 25 ДЕКАБРЯ 2026 • 14:00–17:00 • 1 СМАРТИК = 10 ₽ • КИБЕР-СЛОТЫ • BRAWL ХВАТАЙКА • КИБЕР-РУЛЕТКА • ЗАБИРАЙ ПРИЗЫ В КЛАССЕ №6 • KISELGRAM.RU',
    'goal_target': 8000,
    'show_profit': True,
    'show_qr': True,
    'show_feed': True,
}
THEMES = ['cyberpunk', 'brawl', 'xmas_gold', 'matrix']
MODES = ['dashboard', 'leaderboard_focus', 'promo_poster', 'goal_tracker']


# ============================================================
# ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
# ============================================================
def err(message, status=400):
    return jsonify({'success': False, 'error': message}), status


def now():
    return datetime.now()


def compensation_for(bet):
    """50% от ставки, округлённые вверх до кратного 5 (минимум 5)."""
    coins = int(math.floor((bet * 0.5) / 5.0 + 0.5)) * 5
    return max(5, coins)


def normalize_pin(raw):
    digits = ''.join(ch for ch in str(raw or '') if ch.isdigit())
    return digits if len(digits) == 4 else None


def normalize_card_code(raw):
    """Приводит D-код (3×3 матрица) к каноническому виду GRID-001 … GRID-510."""
    s = re.sub(r'\s+', '', str(raw or '')).upper()
    if s.startswith('GRID-'):
        s = s[5:]
    elif s.startswith('GRID'):
        s = s[4:]
    if not s.isdigit():
        return None
    num = int(s)
    if num < 1 or num > 510:
        return None
    return f'GRID-{num:03d}'


def normalize_voucher_code(raw):
    """Д-код ваучера: D-186, 186 или отсканированный GRID-186 → число 1…510."""
    s = re.sub(r'\s+', '', str(raw or '')).upper().replace('Д', 'D')
    s = re.sub(r'^(?:GRID|D)-?', '', s)
    if not s.isdigit():
        return None
    num = int(s)
    return num if 1 <= num <= 510 else None


def parse_int(value, default=None):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def player_snapshot(player):
    prizes = (Prize.query.filter_by(player_id=player.id, claimed=False)
              .order_by(Prize.id.desc()).all())
    return {
        'id': player.id,
        'pin': player.pin,
        'card_code': player.card_code or None,
        'nickname': player.nickname,
        'balance': player.balance,
        'deposited': player.deposited,
        'total_bet': player.total_bet,
        'total_won': player.total_won,
        'prizes_won': player.prizes_won,
        'prizes': [{
            'id': p.id, 'stock_key': p.stock_key, 'name': p.name, 'emoji': p.emoji,
            'source': p.source, 'note': p.note or '',
            'time': p.created_at.strftime('%H:%M') if p.created_at else '',
            'date': p.created_at.strftime('%d.%m %H:%M') if p.created_at else '',
        } for p in prizes],
        'prizes_count': len(prizes),
    }


def stock_snapshot():
    rows = []
    for key in CANDY_ORDER:
        st = db.session.get(CandyStock, key)
        if not st:
            continue
        rows.append({
            'key': st.key, 'name': st.name, 'emoji': st.emoji, 'details': st.details or '',
            'stock': st.stock, 'initial': st.initial,
        })
    return rows


def get_projector():
    cfg = dict(DEFAULT_PROJECTOR)
    row = db.session.get(Setting, 'projector')
    if row and row.value:
        try:
            stored = json.loads(row.value)
            if isinstance(stored, dict):
                cfg.update({k: v for k, v in stored.items() if k in DEFAULT_PROJECTOR})
        except (ValueError, TypeError):
            pass
    if cfg.get('theme') not in THEMES:
        cfg['theme'] = DEFAULT_PROJECTOR['theme']
    if cfg.get('mode') not in MODES:
        cfg['mode'] = DEFAULT_PROJECTOR['mode']
    return cfg


def save_projector(cfg):
    row = db.session.get(Setting, 'projector')
    if row is None:
        row = Setting(key='projector', value='{}')
        db.session.add(row)
    row.value = json.dumps(cfg, ensure_ascii=False)


def get_hype():
    row = db.session.get(Setting, 'hype')
    data = {'counter': 0, 'label': 'ДЖЕКПОТ!', 'ts': 0}
    if row and row.value:
        try:
            stored = json.loads(row.value)
            if isinstance(stored, dict):
                data.update(stored)
        except (ValueError, TypeError):
            pass
    return data


def _qr_png_bytes(url=None):
    qr = qrcode.QRCode(version=None, error_correction=ERROR_CORRECT_M, box_size=14, border=2)
    qr.add_data(url or QR_URL)
    qr.make(fit=True)
    img = qr.make_image(fill_color='#070B14', back_color='#FFFFFF')
    raw = img.get_image() if hasattr(img, 'get_image') else img
    raw = raw.convert('RGB')
    buf = io.BytesIO()
    raw.save(buf, format='PNG')
    return buf.getvalue()


def qr_data_uri(url=None):
    return 'data:image/png;base64,' + base64.b64encode(_qr_png_bytes(url)).decode('ascii')


# ============================================================
# ИГРОВАЯ ЛОГИКА
# ============================================================
def _weighted_choice(prizes):
    total = sum(p['weight'] for p in prizes)
    r = random.uniform(0, total)
    acc = 0.0
    for p in prizes:
        acc += p['weight']
        if r <= acc:
            return p
    return prizes[-1]


def _resolve_game(player, game, bet):
    """Списывает ставку, определяет приз, обновляет склад/баланс. Вызывать под game_lock."""
    tier = GAMES[game]['tiers'][bet]
    entry = _weighted_choice(tier['prizes'])

    player.balance -= bet
    player.total_bet += bet

    stock_key = entry.get('stock_key')
    coins = entry.get('coins', 0)
    fallback = None

    if stock_key:
        st = db.session.get(CandyStock, stock_key)
        if st is not None and st.stock > 0:
            st.stock -= 1
        else:
            barb = db.session.get(CandyStock, 'barbaris')
            if stock_key != 'barbaris' and barb is not None and barb.stock > 0:
                barb.stock -= 1
                fallback = {
                    'type': 'downgrade', 'from': stock_key,
                    'from_name': CANDY_META[stock_key]['name'], 'to': 'barbaris',
                }
                stock_key = 'barbaris'
                entry = P(100, '🍬 Конфетка Барбарис (замена)', 'Конфетка Барбарис', 'замена: приз закончился',
                          '🍬', 'barbaris', symbols=['🍬', '🍬', '🍬'],
                          rarity='rare', rarity_label='ЗАМЕНА ПРИЗА')
            else:
                comp = compensation_for(bet)
                fallback = {
                    'type': 'coins', 'from': stock_key,
                    'from_name': CANDY_META[stock_key]['name'], 'to': None, 'coins': comp,
                }
                stock_key = None
                coins = comp
                entry = P(100, f'🪙 Компенсация {comp} смартиков', f'+{comp} смартиков',
                          'компенсация 50%: приз закончился', '🪙', coins=comp,
                          symbols=['🪙', '🪙', '🪙'],
                          rarity='legendary', rarity_label='КОМПЕНСАЦИЯ')

    is_jackpot = bool(entry.get('jackpot')) and fallback is None

    # Начисление смартиков
    if coins:
        player.balance += coins
        player.total_won += coins

    # Создание приза в рюкзаке
    prize_row = None
    if stock_key:
        meta = CANDY_META[stock_key]
        prize_row = Prize(
            player_id=player.id, stock_key=stock_key, name=meta['name'], emoji=meta['emoji'],
            source=game, claimed=False,
            note='замена приза' if (fallback and fallback.get('type') == 'downgrade') else '',
        )
        db.session.add(prize_row)
        player.prizes_won = (player.prizes_won or 0) + 1

    outcome = {
        'game': game, 'bet': bet, 'tier_label': tier['label'],
        'title': entry['title'], 'subtitle': entry['subtitle'], 'emoji': entry['emoji'],
        'full': entry['full'], 'coins': coins, 'stock_key': stock_key,
        'is_jackpot': is_jackpot, 'fallback': fallback,
    }

    if game == 'slots':
        outcome['symbols'] = list(entry.get('symbols') or ['🍬', '🍬', '🍬'])
    elif game == 'claw':
        outcome['rarity'] = entry.get('rarity', 'rare')
        outcome['rarity_label'] = entry.get('rarity_label', 'РЕДКИЙ')
    elif game == 'roulette':
        if stock_key == 'barbaris':
            wheel_key = 'barbaris'
        elif stock_key == 'mini_bar':
            wheel_key = 'mini_bar'
        elif is_jackpot:
            wheel_key = 'jackpot'
        else:
            wheel_key = 'cashback'
        outcome['segment'] = random.choice(WHEEL_INDEX[wheel_key])
        outcome['wheel_key'] = wheel_key

    win = Win(
        player_id=player.id, nickname=player.nickname, game=game, bet=bet,
        tier_label=tier['label'], prize_key=stock_key, prize_name=entry['full'],
        prize_title=entry['title'], prize_emoji=entry['emoji'], prize_amount=coins,
        rarity=outcome.get('rarity'), is_jackpot=is_jackpot,
        is_fallback=fallback is not None,
    )
    db.session.add(win)
    player.last_seen = now()
    return outcome


def build_stats():
    total_players = Player.query.count()
    games_played = Win.query.count()
    total_bets = db.session.query(func.coalesce(func.sum(Win.bet), 0)).scalar() or 0
    total_won_ticks = db.session.query(func.coalesce(func.sum(Win.prize_amount), 0)).scalar() or 0
    physical_prizes = Win.query.filter(Win.prize_key.isnot(None)).count()
    jackpots = Win.query.filter_by(is_jackpot=True).count()
    unclaimed = Prize.query.filter_by(claimed=False).count()
    claimed = Prize.query.filter_by(claimed=True).count()
    net_profit = int(total_bets) - int(total_won_ticks) - physical_prizes * 10

    top_rows = (Player.query.order_by(Player.deposited.desc(), Player.balance.desc(), Player.id.asc())
                .limit(10).all())
    top_players = [{
        'place': i + 1, 'nickname': p.nickname, 'pin': p.pin, 'balance': p.balance,
        'deposited': p.deposited, 'prizes_won': p.prizes_won, 'total_bet': p.total_bet,
    } for i, p in enumerate(top_rows)]

    recent_rows = Win.query.order_by(Win.id.desc()).limit(12).all()
    recent_wins = [{
        'id': w.id, 'nickname': w.nickname, 'game': w.game, 'bet': w.bet,
        'title': w.prize_title, 'name': w.prize_name, 'emoji': w.prize_emoji,
        'coins': w.prize_amount, 'is_jackpot': w.is_jackpot, 'is_fallback': w.is_fallback,
        'time': w.created_at.strftime('%H:%M'), 'rarity': w.rarity,
    } for w in recent_rows]

    return {
        'success': True,
        'timestamp': now().strftime('%H:%M:%S'),
        'main': {
            'players': total_players,
            'games': games_played,
            'total_bets': int(total_bets),
            'total_won_ticks': int(total_won_ticks),
            'physical_prizes': physical_prizes,
            'jackpots': jackpots,
            'unclaimed': unclaimed,
            'claimed': claimed,
            'net_profit': net_profit,
        },
        'top_players': top_players,
        'recent_wins': recent_wins,
        'stock': stock_snapshot(),
        'projector': get_projector(),
        'hype': get_hype(),
    }


# ============================================================
# ИНИЦИАЛИЗАЦИЯ БД
# ============================================================
def init_db():
    with app.app_context():
        db.create_all()
        changed = False
        # Миграция существующей БД: колонка card_code для D-кодов (3×3 матрица)
        cols = {row[1] for row in db.session.execute(text('PRAGMA table_info(players)'))}
        if 'card_code' not in cols:
            db.session.execute(text('ALTER TABLE players ADD COLUMN card_code VARCHAR(16)'))
            changed = True
        db.session.execute(text(
            'CREATE UNIQUE INDEX IF NOT EXISTS ix_players_card_code ON players (card_code)'
        ))
        changed = True
        for key in CANDY_ORDER:
            if db.session.get(CandyStock, key) is None:
                meta = CANDY_META[key]
                db.session.add(CandyStock(
                    key=key, name=meta['name'], emoji=meta['emoji'], details=meta['details'],
                    stock=meta['initial'], initial=meta['initial'],
                ))
                changed = True
        if changed:
            db.session.commit()


# ============================================================
# СТРАНИЦЫ
# ============================================================
@app.route('/')
def page_slots():
    return render_template('index.html', claim_point=CLAIM_POINT)


@app.route('/claw')
def page_claw():
    return render_template('claw.html', claim_point=CLAIM_POINT)


@app.route('/roulette')
def page_roulette():
    return render_template('roulette.html', claim_point=CLAIM_POINT)


@app.route('/cashier')
def page_cashier():
    return render_template('cashier.html', site=SITE, claim_point=CLAIM_POINT)


@app.route('/stats')
def page_stats():
    return render_template(
        'stats.html', qr_data_uri=qr_data_uri(), qr_url=QR_URL,
        event_date=EVENT_DATE, event_time=EVENT_TIME,
        site=SITE, main_site=MAIN_SITE, claim_point=CLAIM_POINT,
    )


@app.route('/projector-control')
def page_projector_control():
    return render_template('projector_control.html')


@app.route('/m')
def page_mobile():
    return render_template('mobile.html', claim_point=CLAIM_POINT)


@app.route('/rules')
def page_rules():
    return render_template(
        'rules.html', event_date=EVENT_DATE, event_time=EVENT_TIME,
        site=SITE, main_site=MAIN_SITE, claim_point=CLAIM_POINT,
    )


@app.route('/healthz')
def healthz():
    return jsonify({'ok': True, 'service': 'smartdrop-2026', 'time': now().isoformat()})


# ============================================================
# API: ИГРОК
# ============================================================
@app.route('/api/player/login', methods=['POST'])
def api_player_login():
    data = request.get_json(silent=True) or {}
    raw_pin = data.get('pin')
    pin = normalize_pin(raw_pin) if raw_pin not in (None, '') else None

    if pin:
        player = Player.query.filter_by(pin=pin).first()
        if not player:
            return err('PIN не найден. Обратись к кассиру в Классе №6.', 404)
    elif 'card_code' in data:
        code = normalize_card_code(data.get('card_code'))
        if not code:
            return err('Некорректный D-код карточки (нужен GRID-001…GRID-510)', 400)
        player = Player.query.filter_by(card_code=code).first()
        if not player:
            return err('D-код не привязан к игроку. Обратись к кассиру в Классе №6.', 404)
    else:
        return err('Введи PIN из 4 цифр или приложи D-код карточки', 400)

    player.last_seen = now()
    db.session.commit()
    return jsonify({'success': True, 'player': player_snapshot(player)})


@app.route('/api/player/<pin>')
def api_player_get(pin):
    pin = normalize_pin(pin)
    if not pin:
        return err('Некорректный PIN', 400)
    player = Player.query.filter_by(pin=pin).first()
    if not player:
        return err('Игрок не найден', 404)
    return jsonify({'success': True, 'player': player_snapshot(player)})


@app.route('/api/game/play', methods=['POST'])
def api_game_play():
    data = request.get_json(silent=True) or {}
    pin = normalize_pin(data.get('pin'))
    game = str(data.get('game') or '').strip().lower()
    bet = parse_int(data.get('bet'))
    if not pin:
        return err('Введи PIN заново', 400)
    if game not in GAMES:
        return err('Неизвестная игра', 400)
    if bet not in GAMES[game]['tiers']:
        return err('Недопустимая ставка для этой игры', 400)

    with game_lock:
        player = Player.query.filter_by(pin=pin).first()
        if not player:
            return err('Игрок не найден. Введи PIN заново.', 404)
        if player.balance < bet:
            return err('Недостаточно смартиков! Пополни баланс у кассира в Классе №6.', 400)
        try:
            outcome = _resolve_game(player, game, bet)
            db.session.commit()
        except Exception:
            db.session.rollback()
            app.logger.exception('game play failed')
            return err('Ошибка игры, попробуй ещё раз', 500)
        db.session.refresh(player)
        return jsonify({
            'success': True,
            'result': outcome,
            'player': player_snapshot(player),
            'stock': stock_snapshot(),
        })


# ============================================================
# API: КАССА
# ============================================================
@app.route('/api/cashier/overview')
def api_cashier_overview():
    players = Player.query.order_by(Player.id.desc()).all()
    unclaimed_total = Prize.query.filter_by(claimed=False).count()
    total_balance = db.session.query(func.coalesce(func.sum(Player.balance), 0)).scalar() or 0
    return jsonify({
        'success': True,
        'players': [player_snapshot(p) for p in players],
        'stock': stock_snapshot(),
        'summary': {
            'players': len(players),
            'unclaimed': unclaimed_total,
            'total_balance': int(total_balance),
            'games': Win.query.count(),
        },
        'timestamp': now().strftime('%H:%M:%S'),
    })


@app.route('/api/cashier/players', methods=['POST'])
def api_cashier_create_player():
    data = request.get_json(silent=True) or {}
    nickname = ' '.join(str(data.get('nickname') or '').split())[:24]
    deposit = parse_int(data.get('deposit'), 0)
    if deposit is None or deposit < 0 or deposit > 100000:
        return err('Некорректная сумма депозита', 400)
    if deposit % 5 != 0:
        return err('Сумма должна быть кратна 5 смартикам', 400)

    with game_lock:
        existing = {row[0] for row in db.session.query(Player.pin).all()}
        free = [str(n) for n in range(1000, 10000) if str(n) not in existing]
        if not free:
            return err('Свободные PIN закончились', 500)
        pin = random.choice(free)
        player = Player(
            pin=pin, nickname=nickname or f'Игрок {pin}', balance=deposit, deposited=deposit,
        )
        db.session.add(player)
        db.session.commit()
        db.session.refresh(player)
        return jsonify({'success': True, 'player': player_snapshot(player)})


@app.route('/api/cashier/players/<pin>/adjust', methods=['POST'])
def api_cashier_adjust(pin):
    pin = normalize_pin(pin)
    data = request.get_json(silent=True) or {}
    amount = parse_int(data.get('amount'))
    if not pin:
        return err('Некорректный PIN', 400)
    if amount is None or amount == 0 or amount % 5 != 0:
        return err('Сумма должна быть кратна 5 и не равна 0', 400)
    if abs(amount) > 100000:
        return err('Слишком большая сумма', 400)

    with game_lock:
        player = Player.query.filter_by(pin=pin).first()
        if not player:
            return err('Игрок не найден', 404)
        if amount < 0 and player.balance + amount < 0:
            return err('Недостаточно смартиков на балансе игрока', 400)
        player.balance += amount
        if amount > 0:
            player.deposited += amount
        db.session.commit()
        db.session.refresh(player)
        return jsonify({
            'success': True, 'player': player_snapshot(player),
            'message': f'Баланс игрока {player.nickname}: {player.balance} 🪙',
        })


@app.route('/api/cashier/players/<pin>/card', methods=['POST'])
def api_cashier_set_card(pin):
    """Привязка / снятие D-кода (3×3 матрица) у игрока."""
    pin = normalize_pin(pin)
    if not pin:
        return err('Некорректный PIN', 400)
    data = request.get_json(silent=True) or {}
    raw = data.get('card_code')
    if raw in (None, ''):
        code = None
    else:
        code = normalize_card_code(raw)
        if not code:
            return err('D-код должен быть GRID-001…GRID-510', 400)

    with game_lock:
        player = Player.query.filter_by(pin=pin).first()
        if not player:
            return err('Игрок не найден', 404)
        if code:
            other = Player.query.filter_by(card_code=code).first()
            if other and other.id != player.id:
                return err(f'D-код {code} уже привязан к игроку {other.nickname} (PIN {other.pin})', 400)
        player.card_code = code
        try:
            db.session.commit()
        except Exception:
            db.session.rollback()
            return err('Не удалось сохранить D-код: возможно, он уже занят', 400)
        db.session.refresh(player)
        message = (f'D-код {code} привязан к игроку {player.nickname}'
                   if code else f'D-код снят с игрока {player.nickname}')
        return jsonify({'success': True, 'player': player_snapshot(player), 'message': message})


@app.route('/api/voucher/redeem', methods=['POST'])
def api_voucher_redeem():
    """Активировать одноразовый Д-код ваучера: +5 смартиков на баланс игрока."""
    data = request.get_json(silent=True) or {}
    pin = normalize_pin(data.get('pin'))
    if not pin:
        return jsonify({'ok': False, 'error': 'Некорректный PIN игрока'}), 400
    code_num = normalize_voucher_code(data.get('voucher'))
    if not code_num:
        return jsonify({'ok': False, 'error': 'Некорректный Д-код. Нужен формат D-001…D-510'}), 400
    code_label = f'D-{code_num:03d}'

    with game_lock:
        player = Player.query.filter_by(pin=pin).first()
        if not player:
            return jsonify({'ok': False, 'error': 'Игрок не найден. Введи PIN заново.'}), 404
        if RedeemedVoucher.query.filter_by(code_num=code_num).first():
            return jsonify({'ok': False, 'error': 'Этот Д-код уже был использован!'}), 400

        voucher = RedeemedVoucher(code_num=code_num, redeemed_by_pin=player.pin, redeemed_at=now())
        db.session.add(voucher)
        player.balance += 5
        player.last_seen = now()
        message = f'🥞 Активирован Д-код {code_label} (+5 🪙)'
        db.session.add(GameLog(
            player_id=player.id, pin=player.pin, nickname=player.nickname,
            game='bonus', bet=0, prize_name=message, prize_title=message,
            prize_emoji='🥞', prize_amount=5, description=message, note=message,
            created_at=now(),
        ))
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            return jsonify({'ok': False, 'error': 'Этот Д-код уже был использован!'}), 400
        db.session.refresh(player)
        return jsonify({
            'ok': True,
            'success': True,
            'balance': player.balance,
            'code_num': code_num,
            'code': code_label,
            'message': message,
            'player': player_snapshot(player),
        })


@app.route('/api/cashier/players/<pin>/claim', methods=['POST'])
def api_cashier_claim(pin):
    pin = normalize_pin(pin)
    if not pin:
        return err('Некорректный PIN', 400)
    with game_lock:
        player = Player.query.filter_by(pin=pin).first()
        if not player:
            return err('Игрок не найден', 404)
        prizes = Prize.query.filter_by(player_id=player.id, claimed=False).all()
        stamp = now()
        for p in prizes:
            p.claimed = True
            p.claimed_at = stamp
        db.session.commit()
        return jsonify({
            'success': True, 'claimed': len(prizes),
            'player': player_snapshot(player),
            'message': f'Выдано призов: {len(prizes)} — {player.nickname}',
        })


@app.route('/api/cashier/stock', methods=['POST'])
def api_cashier_stock():
    data = request.get_json(silent=True) or {}
    key = str(data.get('key') or '')
    if key not in CANDY_META:
        return err('Неизвестный вид конфет', 400)
    with game_lock:
        st = db.session.get(CandyStock, key)
        if st is None:
            return err('Позиция склада не найдена', 404)
        if 'value' in data:
            value = parse_int(data.get('value'))
            if value is None or value < 0 or value > 9999:
                return err('Некорректное количество', 400)
            st.stock = value
        else:
            delta = parse_int(data.get('delta'), 0) or 0
            if delta == 0:
                return err('Некорректное изменение', 400)
            new_value = st.stock + delta
            if new_value < 0:
                return err('На складе уже 0 — уйти в минус нельзя', 400)
            if new_value > 9999:
                return err('Слишком много конфет', 400)
            st.stock = new_value
        db.session.commit()
        return jsonify({'success': True, 'stock': stock_snapshot(), 'key': key})


# ============================================================
# API: СТАТИСТИКА / ПРОЕКТОР
# ============================================================
@app.route('/api/stats/live')
def api_stats_live():
    return jsonify(build_stats())


@app.route('/api/qr')
def api_qr():
    return app.response_class(_qr_png_bytes(), mimetype='image/png', headers={'Cache-Control': 'max-age=300'})


@app.route('/api/projector/config', methods=['GET'])
def api_projector_get():
    return jsonify({'success': True, 'config': get_projector(), 'themes': THEMES, 'modes': MODES})


@app.route('/api/projector/config', methods=['POST'])
def api_projector_set():
    data = request.get_json(silent=True) or {}
    cfg = get_projector()
    if 'theme' in data:
        if data['theme'] not in THEMES:
            return err('Неизвестная тема', 400)
        cfg['theme'] = data['theme']
    if 'mode' in data:
        if data['mode'] not in MODES:
            return err('Неизвестный режим', 400)
        cfg['mode'] = data['mode']
    if 'header_title' in data:
        title = ' '.join(str(data['header_title'] or '').split())[:70]
        if not title:
            return err('Заголовок не может быть пустым', 400)
        cfg['header_title'] = title
    if 'ticker_text' in data:
        ticker = ' '.join(str(data['ticker_text'] or '').split())[:400]
        cfg['ticker_text'] = ticker
    if 'goal_target' in data:
        target = parse_int(data['goal_target'])
        if target is None or target < 50 or target > 1000000:
            return err('Цель должна быть числом от 50 до 1 000 000', 400)
        cfg['goal_target'] = target
    for flag in ('show_profit', 'show_qr', 'show_feed'):
        if flag in data:
            cfg[flag] = bool(data[flag])
    save_projector(cfg)
    db.session.commit()
    return jsonify({'success': True, 'config': cfg})


@app.route('/api/projector/hype', methods=['POST'])
def api_projector_hype():
    data = request.get_json(silent=True) or {}
    label = ' '.join(str(data.get('label') or '').split())[:40] or 'ДЖЕКПОТ!'
    row = db.session.get(Setting, 'hype')
    hype = get_hype()
    hype['counter'] = int(hype.get('counter', 0)) + 1
    hype['label'] = label
    hype['ts'] = int(datetime.now().timestamp() * 1000)
    if row is None:
        row = Setting(key='hype', value='{}')
        db.session.add(row)
    row.value = json.dumps(hype, ensure_ascii=False)
    db.session.commit()
    return jsonify({'success': True, 'hype': hype})


# ============================================================
# ЗАПУСК
# ============================================================
init_db()

if __name__ == '__main__':
    print('=' * 64)
    print('  СМАРТ-ДРОП 2026 × KISELGRAM — Класс №6, 25 декабря 2026')
    print('=' * 64)
    print(f'  Слоты:        http://0.0.0.0:{APP_PORT}/?term=win1&lite=1')
    print(f'  Brawl Claw:   http://0.0.0.0:{APP_PORT}/claw?term=win3&lite=1')
    print(f'  Рулетка:      http://0.0.0.0:{APP_PORT}/roulette?term=win4&lite=1')
    print(f'  Касса:        http://0.0.0.0:{APP_PORT}/cashier')
    print(f'  Экран /stats: http://0.0.0.0:{APP_PORT}/stats')
    print(f'  Пульт:        http://0.0.0.0:{APP_PORT}/projector-control')
    print(f'  Мобильная:    http://0.0.0.0:{APP_PORT}/m')
    app.run(host='0.0.0.0', port=APP_PORT, debug=False, threaded=True)
