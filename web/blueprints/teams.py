"""
Teams Blueprint - Team listing and detail pages
"""

from flask import Blueprint, render_template, current_app

from web.helpers import get_all_teams, get_team_detail
from web.services.team_percentiles import get_team_percentiles

teams_bp = Blueprint('teams', __name__)


@teams_bp.route('/teams')
def teams():
    """Teams listing page"""
    cache = current_app.cache
    cached = cache.get('teams')
    if cached:
        return cached

    all_teams = get_all_teams()
    all_teams.sort(key=lambda x: x['name'])

    # Get unique conferences
    conferences = sorted(set(t['conference'] for t in all_teams if t['conference']))

    result = render_template('teams.html',
                          teams=all_teams,
                          conferences=conferences)
    cache.set('teams', result, timeout=600)
    return result


@teams_bp.route('/team/<team_id>')
def team_detail(team_id):
    """Individual team detail page"""
    team = get_team_detail(team_id)

    if not team:
        return render_template('404.html', message="Team not found"), 404

    # Split roster into batters and pitchers
    pitcher_positions = ('P', 'RHP', 'LHP')
    def is_pitcher(p):
        pos = (p.get('position') or '')
        if pos in pitcher_positions or pos.startswith(('RHP', 'LHP')):
            return True
        # If no position set but has pitching stats, treat as pitcher
        if not pos and (p.get('innings_pitched') or 0) > 0 and (p.get('at_bats') or 0) == 0:
            return True
        return False
    pitchers = [p for p in team['roster'] if is_pitcher(p)]
    batters = [p for p in team['roster'] if not is_pitcher(p)]

    percentiles = get_team_percentiles(team_id)

    # Mark schedule opponents with no teams row (non-D1 exhibition opponents)
    # so the template renders plain text instead of a dead /team/<id> link
    try:
        from database import get_connection
        conn_ids = get_connection()
        valid_team_ids = {r['id'] for r in conn_ids.execute('SELECT id FROM teams').fetchall()}
        conn_ids.close()
    except Exception:
        valid_team_ids = None
    for game in team['schedule']:
        is_home = game['home_team_id'] == team['id']
        opponent_id = game['away_team_id'] if is_home else game['home_team_id']
        game['opponent_is_d1'] = valid_team_ids is None or opponent_id in valid_team_ids
        # Non-D1 opponents have no teams row, so the joined name is NULL
        name_key = 'away_team_name' if is_home else 'home_team_name'
        if not game.get(name_key):
            game[name_key] = (opponent_id or 'Unknown').replace('-', ' ').title()

    # Broadcast info for upcoming games
    broadcasts_by_game = {}
    try:
        from database import get_connection
        conn_bc = get_connection()
        bc_rows = conn_bc.execute("""
            SELECT gb.game_id, gb.broadcast_type, gb.provider, gb.url
            FROM game_broadcasts gb
            JOIN games g ON gb.game_id = g.id
            WHERE gb.team_id = ?
            AND g.date >= date('now', '-5 hours')
            ORDER BY g.date, CASE gb.broadcast_type
                WHEN 'tv' THEN 1 WHEN 'streaming' THEN 2 WHEN 'radio' THEN 3 ELSE 4 END
        """, (team_id,)).fetchall()
        for r in bc_rows:
            gid = r['game_id']
            if gid not in broadcasts_by_game:
                broadcasts_by_game[gid] = []
            broadcasts_by_game[gid].append(dict(r))
        conn_bc.close()
    except Exception:
        pass

    return render_template('team_detail.html',
                          team=team,
                          batters=batters,
                          pitchers=pitchers,
                          percentiles=percentiles,
                          broadcasts_by_game=broadcasts_by_game)
