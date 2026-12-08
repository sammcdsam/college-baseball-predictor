"""
Dashboard Blueprint - Main dashboard page
"""

from datetime import datetime, timedelta
from flask import Blueprint, render_template, request, current_app

from web.helpers import (
    get_todays_games, get_value_picks,
    get_featured_team_info, get_model_accuracy_summary,
    get_model_accuracy, get_recent_results,
    get_games_for_date_with_predictions,
    get_home_baseline, FEATURED_MODELS
)
from web.services.game_quality import compute_gqi, gqi_label, gqi_color

dashboard_bp = Blueprint('dashboard', __name__)


def get_season_recap():
    """Season summary shown on the dashboard during the offseason.

    Returns None during the season (a final game within the last 14 days).
    """
    try:
        from database import get_connection
        conn = get_connection()
        row = conn.execute(
            "SELECT MIN(date) AS first_date, MAX(date) AS last_date, COUNT(*) AS games "
            "FROM games WHERE status = 'final'"
        ).fetchone()
        if not row or not row['last_date']:
            return None
        last_game = datetime.strptime(row['last_date'], '%Y-%m-%d')
        if (datetime.now() - last_game).days < 14:
            conn.close()
            return None
        top_teams = [dict(r) for r in conn.execute(
            "SELECT t.id, t.name, e.rating FROM elo_ratings e "
            "JOIN teams t ON t.id = e.team_id "
            "ORDER BY e.rating DESC LIMIT 5"
        ).fetchall()]
        n_teams = conn.execute("SELECT COUNT(*) FROM teams").fetchone()[0]
        conn.close()
        season_year = row['last_date'][:4]
        return {
            'season_year': season_year,
            'next_season_year': str(int(season_year) + 1),
            'games': row['games'],
            'teams': n_teams,
            'first_date': datetime.strptime(row['first_date'], '%Y-%m-%d').strftime('%B %-d'),
            'last_date': last_game.strftime('%B %-d'),
            'top_teams': top_teams,
        }
    except Exception:
        return None


@dashboard_bp.route('/')
def dashboard():
    """Main dashboard page"""
    featured_team = request.args.get('team', 'mississippi-state')
    cache = current_app.cache
    cache_key = f'dashboard:{featured_team}'
    cached = cache.get(cache_key)
    if cached:
        return cached

    todays_games = get_todays_games()

    # Compute GQI for each game
    for game in todays_games:
        home_elo = game.get('home_elo') or 1500
        away_elo = game.get('away_elo') or 1500
        game['gqi'] = compute_gqi(home_elo, away_elo, game.get('home_rank'), game.get('away_rank'))
        game['gqi_label'] = gqi_label(game['gqi'])
        game['gqi_color'] = gqi_color(game['gqi'])

    value_picks = get_value_picks(5)
    featured = get_featured_team_info(featured_team)
    accuracy = get_model_accuracy_summary()

    # Model snapshot - featured top-cluster models only, strict accuracy
    all_accuracy = get_model_accuracy()
    featured_models = sorted(
        [
            {
                'name': name,
                'accuracy': all_accuracy[name]['strict_all_time_accuracy'],
                'predictions': all_accuracy[name]['strict_all_time_predictions'],
            }
            for name in FEATURED_MODELS
            if all_accuracy.get(name, {}).get('strict_all_time_accuracy') is not None
        ],
        key=lambda m: m['accuracy'], reverse=True
    )

    # Recent results (last 3 days)
    recent_results = get_recent_results(days_back=3)

    # Tomorrow's games preview
    tomorrow_str = (datetime.now() + timedelta(days=1)).strftime('%Y-%m-%d')
    tomorrow_games, _, _ = get_games_for_date_with_predictions(tomorrow_str)
    # Only show scheduled games for tomorrow
    tomorrow_games = [g for g in tomorrow_games if g['status'] == 'scheduled'][:10]

    # Offseason: replace empty live-game/bet cards with a season recap
    season_recap = None
    if not todays_games and not tomorrow_games:
        season_recap = get_season_recap()

    # Broadcast info for featured team's current/next game
    featured_broadcasts = []
    try:
        from database import get_connection
        conn_bc = get_connection()
        today_str = datetime.now().strftime('%Y-%m-%d')
        bc_rows = conn_bc.execute("""
            SELECT gb.broadcast_type, gb.provider, gb.url
            FROM game_broadcasts gb
            JOIN games g ON gb.game_id = g.id
            WHERE gb.team_id = ?
            AND g.date = ?
            ORDER BY CASE gb.broadcast_type
                WHEN 'tv' THEN 1 WHEN 'streaming' THEN 2 WHEN 'radio' THEN 3 ELSE 4 END
        """, (featured_team, today_str)).fetchall()
        featured_broadcasts = [dict(r) for r in bc_rows]
        conn_bc.close()
    except Exception:
        pass

    result = render_template('dashboard.html',
                          todays_games=todays_games,
                          value_picks=value_picks,
                          featured=featured,
                          accuracy=accuracy,
                          featured_models=featured_models,
                          models_tracked=len(all_accuracy),
                          home_baseline=get_home_baseline(),
                          recent_results=recent_results,
                          tomorrow_games=tomorrow_games,
                          tomorrow_date=tomorrow_str,
                          featured_broadcasts=featured_broadcasts,
                          season_recap=season_recap,
                          today=datetime.now().strftime('%B %d, %Y'))
    cache.set(cache_key, result, timeout=600)
    return result
