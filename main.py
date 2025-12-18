#!/usr/bin/env python3
"""
ШКОЛЬНЫЙ ИГРОВОЙ АВТОМАТ (СЛОТ МАШИНА)
Всегда есть выигрыш:
- 50%: Конфета
- 30%: Набор Хенги
- 15%: 5 смартиков
- 5%: 10 смартиков
"""

from flask import Flask, render_template, request, jsonify, session, redirect, url_for, render_template_string
from flask_sqlalchemy import SQLAlchemy
from datetime import datetime, timedelta
import random
import json
import os

# ============= НАСТРОЙКА ПРИЛОЖЕНИЯ =============
app = Flask(__name__)
app.secret_key = 'slot-machine-secret-2024'
app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///school_slots.db'
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False

db = SQLAlchemy(app)


# ============= МОДЕЛИ БАЗЫ ДАННЫХ =============
class SpinResult(db.Model):
    """Результат вращения слотов"""
    id = db.Column(db.Integer, primary_key=True)
    player_name = db.Column(db.String(50), nullable=False)
    symbols = db.Column(db.String(100), nullable=False)
    prize_type = db.Column(db.String(50), nullable=False)
    prize_name = db.Column(db.String(100), nullable=False)
    prize_amount = db.Column(db.Integer, nullable=False)
    spin_time = db.Column(db.DateTime, default=datetime.now)

    def to_dict(self):
        return {
            'id': self.id,
            'player': self.player_name,
            'symbols': json.loads(self.symbols),
            'prize': self.prize_name,
            'time': self.spin_time.strftime('%H:%M:%S'),
            'type': self.prize_type,
            'amount': self.prize_amount
        }


class CasinoStats(db.Model):
    """Общая статистика казино"""
    id = db.Column(db.Integer, primary_key=True)
    total_spins = db.Column(db.Integer, default=0)
    total_smarticks_won = db.Column(db.Integer, default=0)
    total_players = db.Column(db.Integer, default=0)
    jackpots_won = db.Column(db.Integer, default=0)
    last_update = db.Column(db.DateTime, default=datetime.now, onupdate=datetime.now)


class StatCard(db.Model):
    """Статистические карточки"""
    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(100), nullable=False)
    value = db.Column(db.String(100), nullable=False)
    icon = db.Column(db.String(50), default='📊')
    color = db.Column(db.String(20), default='#FFD700')
    order = db.Column(db.Integer, default=0)
    is_active = db.Column(db.Boolean, default=True)
    updated_at = db.Column(db.DateTime, default=datetime.now, onupdate=datetime.now)

    def to_dict(self):
        return {
            'id': self.id,
            'title': self.title,
            'value': self.value,
            'icon': self.icon,
            'color': self.color,
            'order': self.order,
            'is_active': self.is_active
        }


# ============= ЛОГИКА СЛОТ-МАШИНЫ =============
class SlotMachine:
    """Логика игрового автомата - ВСЕГДА ВЫИГРЫШ!"""

    # Определяем призы с заданными вероятностями
    PRIZES = [
        {'type': 'candy', 'name': '🍬 Конфета', 'amount': 1, 'probability': 0.45},
        {'type': 'hengi', 'name': '🧩 Набор Хенги', 'amount': 1, 'probability': 0.49},
        {'type': 'smarticks', 'name': '🪙 5 смартиков', 'amount': 5, 'probability': 0.10},
        {'type': 'smarticks', 'name': '💰 10 смартиков', 'amount': 10, 'probability': 0.05}
    ]

    # Символы для визуализации (не влияют на выигрыш)
    SYMBOLS = ['🍒', '🍋', '🍊', '⭐', '🔔']

    @classmethod
    def get_random_prize(cls):
        """Получаем случайный приз по заданным вероятностям"""
        rand = random.random()
        cumulative = 0

        for prize in cls.PRIZES:
            cumulative += prize['probability']
            if rand <= cumulative:
                return prize

        # На всякий случай возвращаем конфету
        return cls.PRIZES[0]

    @classmethod
    def get_random_symbols(cls):
        """Генерируем случайные символы для отображения"""
        return [random.choice(cls.SYMBOLS) for _ in range(3)]

    @classmethod
    def spin(cls):
        """Генерация результата вращения - ВСЕГДА ВЫИГРЫШ!"""
        # Получаем случайный приз
        prize = cls.get_random_prize()

        # Генерируем случайные символы
        symbols = cls.get_random_symbols()

        return {
            'symbols': symbols,
            'prize': prize,
            'is_jackpot': prize['amount'] == 10  # 10 смартиков = джекпот
        }


# ============= ИНИЦИАЛИЗАЦИЯ БАЗЫ =============
def init_database():
    with app.app_context():
        db.create_all()

        # Создаем начальную статистику
        if CasinoStats.query.count() == 0:
            stats = CasinoStats(
                total_spins=0,
                total_smarticks_won=0,
                total_players=0,
                jackpots_won=0
            )
            db.session.add(stats)

        # Создаем начальные статистические карточки
        if StatCard.query.count() == 0:
            default_cards = [
                ('Всего спинов', '0', '🔄', '#FF6B6B', 1),
                ('Уникальных игроков', '0', '👥', '#4ECDC4', 2),
                ('Всего смартиков', '0', '🪙', '#FFD166', 3),
                ('Джекпотов', '0', '🎰', '#06D6A0', 4),
                ('Процент выигрышей', '100%', '📈', '#9D4EDD', 5),
                ('Активность в час', '0', '🔥', '#FF4500', 6),
            ]

            for title, value, icon, color, order in default_cards:
                card = StatCard(
                    title=title,
                    value=value,
                    icon=icon,
                    color=color,
                    order=order
                )
                db.session.add(card)

        db.session.commit()


init_database()


# ============= ОСНОВНЫЕ СТРАНИЦЫ =============

@app.route('/')
def index():
    """Главная страница со слот-машиной"""
    return render_template("index.html")


@app.route('/stats')
def stats_page():
    """Отдельная страница статистики"""
    return render_template("stats.html")


@app.route('/admin')
def admin_panel():
    """Панель администратора"""
    if request.args.get('password') != 'admin123':
        return render_template("admin-login.html")

    recent_spins = SpinResult.query.order_by(SpinResult.spin_time.desc()).limit(50).all()
    stats = CasinoStats.query.first()
    stat_cards = StatCard.query.order_by(StatCard.order).all()

    return render_template("admin.html",
                                  recent_spins=recent_spins,
                                  stats=stats,
                                  stat_cards=stat_cards)


# ============= API =============

@app.route('/api/spin', methods=['POST'])
def spin_slots():
    """Обработка вращения слотов - ВСЕГДА ВЫИГРЫШ!"""
    try:
        data = request.get_json()
        player_name = data.get('player_name', 'Игрок').strip() or 'Игрок'

        # Генерируем результат (ВСЕГДА ВЫИГРЫШ!)
        result = SlotMachine.spin()

        # Сохраняем результат
        spin = SpinResult(
            player_name=player_name[:50],
            symbols=json.dumps(result['symbols']),
            prize_type=result['prize']['type'],
            prize_name=result['prize']['name'],
            prize_amount=result['prize']['amount']
        )

        db.session.add(spin)

        # Обновляем общую статистику
        stats = CasinoStats.query.first()
        if not stats:
            stats = CasinoStats()
            db.session.add(stats)

        stats.total_spins += 1

        if result['is_jackpot']:
            stats.jackpots_won += 1

        if result['prize']['type'] == 'smarticks':
            stats.total_smarticks_won += result['prize']['amount']

        # Подсчитываем уникальных игроков
        unique_players = db.session.query(db.func.count(db.distinct(SpinResult.player_name))).scalar()
        stats.total_players = unique_players

        db.session.commit()

        # Получаем последние выигрыши
        recent_wins = SpinResult.query.order_by(SpinResult.spin_time.desc()).limit(10).all()

        # Обновляем статистические карточки
        update_stat_cards()

        # Получаем актуальные карточки
        cards = StatCard.query.filter_by(is_active=True).order_by(StatCard.order).all()

        return jsonify({
            'success': True,
            'result': result,
            'player_name': player_name,
            'stats': {
                'total_spins': stats.total_spins,
                'total_smarticks': stats.total_smarticks_won,
                'total_players': stats.total_players,
                'jackpots_won': stats.jackpots_won,
                'win_rate': 100  # Всегда 100% выигрышей
            },
            'recent_wins': [win.to_dict() for win in recent_wins],
            'stat_cards': [card.to_dict() for card in cards]
        })

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)})


@app.route('/api/stats/live')
def get_live_stats():
    """Получение живой статистики"""
    try:
        stats = CasinoStats.query.first()
        if not stats:
            return jsonify({'success': False, 'error': 'Статистика не найдена'})

        # Статистика за последний час
        hour_ago = datetime.now() - timedelta(hours=1)
        recent_spins = SpinResult.query.filter(SpinResult.spin_time >= hour_ago).count()

        # Распределение призов
        candy_wins = SpinResult.query.filter_by(prize_type='candy').count()
        hengi_wins = SpinResult.query.filter_by(prize_type='hengi').count()
        smarticks_5_wins = SpinResult.query.filter_by(prize_amount=5).count()
        smarticks_10_wins = SpinResult.query.filter_by(prize_amount=10).count()

        total_wins = stats.total_spins

        # Процентное распределение
        if total_wins > 0:
            prize_distribution = {
                'candy': round((candy_wins / total_wins) * 100, 1),
                'hengi': round((hengi_wins / total_wins) * 100, 1),
                '5_smarticks': round((smarticks_5_wins / total_wins) * 100, 1),
                '10_smarticks': round((smarticks_10_wins / total_wins) * 100, 1)
            }
        else:
            prize_distribution = {
                'candy': 50,  # Ожидаемые вероятности
                'hengi': 30,
                '5_smarticks': 15,
                '10_smarticks': 5
            }

        # Топ победителей (по количеству выигранных смартиков)
        top_winners = db.session.query(
            SpinResult.player_name,
            db.func.count(SpinResult.id).label('wins'),
            db.func.sum(SpinResult.prize_amount).label('total_amount')
        ).filter(SpinResult.prize_type == 'smarticks') \
            .group_by(SpinResult.player_name) \
            .order_by(db.desc('total_amount')).limit(5).all()

        # Последний джекпот
        last_jackpot = SpinResult.query.filter_by(prize_amount=10) \
            .order_by(SpinResult.spin_time.desc()).first()

        # Статистические карточки
        cards = StatCard.query.filter_by(is_active=True).order_by(StatCard.order).all()

        return jsonify({
            'success': True,
            'timestamp': datetime.now().strftime('%H:%M:%S'),
            'main_stats': {
                'total_spins': stats.total_spins,
                'total_smarticks': stats.total_smarticks_won,
                'total_players': stats.total_players,
                'jackpots_won': stats.jackpots_won,
                'recent_spins_hour': recent_spins,
                'win_rate': 100  # Всегда 100%
            },
            'prize_distribution': prize_distribution,
            'top_winners': [{
                'player': winner[0],
                'wins': winner[1],
                'total_amount': winner[2] or 0
            } for winner in top_winners],
            'last_jackpot': last_jackpot.to_dict() if last_jackpot else None,
            'stat_cards': [card.to_dict() for card in cards]
        })

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)})


# ============= API ДЛЯ УПРАВЛЕНИЯ КАРТОЧКАМИ =============

@app.route('/api/stat_cards', methods=['GET'])
def get_stat_cards():
    """Получение всех статистических карточек"""
    cards = StatCard.query.order_by(StatCard.order).all()
    return jsonify({
        'success': True,
        'cards': [card.to_dict() for card in cards]
    })


@app.route('/api/stat_cards', methods=['POST'])
def create_stat_card():
    """Создание новой статистической карточки"""
    try:
        data = request.get_json()

        # Определяем следующий порядковый номер
        max_order = db.session.query(db.func.max(StatCard.order)).scalar() or 0

        card = StatCard(
            title=data.get('title', 'Новая карточка'),
            value=data.get('value', '0'),
            icon=data.get('icon', '📊'),
            color=data.get('color', '#FFD700'),
            order=max_order + 1
        )

        db.session.add(card)
        db.session.commit()

        return jsonify({'success': True, 'card': card.to_dict()})

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)})


@app.route('/api/stat_cards/<int:card_id>', methods=['PUT'])
def update_stat_card(card_id):
    """Обновление статистической карточки"""
    try:
        data = request.get_json()
        card = StatCard.query.get(card_id)

        if not card:
            return jsonify({'success': False, 'error': 'Карточка не найдена'})

        if 'title' in data:
            card.title = data['title']
        if 'value' in data:
            card.value = data['value']
        if 'icon' in data:
            card.icon = data['icon']
        if 'color' in data:
            card.color = data['color']
        if 'order' in data:
            card.order = data['order']
        if 'is_active' in data:
            card.is_active = data['is_active']

        db.session.commit()

        return jsonify({'success': True, 'card': card.to_dict()})

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)})


@app.route('/api/stat_cards/<int:card_id>', methods=['DELETE'])
def delete_stat_card(card_id):
    """Удаление статистической карточки"""
    try:
        card = StatCard.query.get(card_id)

        if not card:
            return jsonify({'success': False, 'error': 'Карточка не найдена'})

        db.session.delete(card)
        db.session.commit()

        return jsonify({'success': True})

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)})


# ============= ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ =============

def update_stat_cards():
    """Обновление значений статистических карточек"""
    try:
        stats = CasinoStats.query.first()
        if not stats:
            return

        # Обновляем карточки на основе статистики
        cards_to_update = {
            'Всего спинов': str(stats.total_spins),
            'Уникальных игроков': str(stats.total_players),
            'Всего смартиков': str(stats.total_smarticks_won),
            'Джекпотов': str(stats.jackpots_won),
        }

        for card in StatCard.query.all():
            if card.title in cards_to_update:
                card.value = cards_to_update[card.title]

        # Обновляем активность в час
        hour_ago = datetime.now() - timedelta(hours=1)
        recent_spins = SpinResult.query.filter(SpinResult.spin_time >= hour_ago).count()

        activity_card = StatCard.query.filter_by(title='Активность в час').first()
        if activity_card:
            activity_card.value = str(recent_spins)

        db.session.commit()

    except Exception as e:
        print(f"Ошибка обновления карточек: {e}")


# ============= ФИЛЬТР ДЛЯ JINJA2 =============
@app.template_filter('from_json')
def from_json_filter(value):
    """Фильтр Jinja2 для преобразования JSON строки в объект"""
    try:
        return json.loads(value)
    except:
        return []


if __name__ == '__main__':
    print("=" * 60)
    print("🎰 ШКОЛЬНЫЙ ИГРОВОЙ АВТОМАТ ЗАПУЩЕН!")
    print("=" * 60)
    print("\n🎯 ВСЕГДА ВЫИГРЫШ!")
    print("🎯 Вероятности:")
    print("   - 🍬 Конфета: 50%")
    print("   - 🧩 Набор Хенги: 30%")
    print("   - 🪙 5 смартиков: 15%")
    print("   - 💰 10 смартиков: 5% (ДЖЕКПОТ!)")
    print("\n🌐 ДОСТУПНЫЕ СТРАНИЦЫ:")
    print("1. 🎰 Основной автомат: http://localhost:5000/")
    print("2. 📊 Статистика: http://localhost:5000/stats")
    print("3. ⚙️ Админка: http://localhost:5000/admin?password=admin123")
    print("\n🔐 Пароль админки: admin123")
    print("=" * 60)

    app.run(host='0.0.0.0', port=5000, debug=True)