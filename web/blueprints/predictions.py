"""
Predictions Blueprint - Prediction tool page
"""

from flask import Blueprint, render_template

from web.helpers import get_all_teams, get_all_conferences

predictions_bp = Blueprint('predictions', __name__)


@predictions_bp.route('/predict')
def predict():
    """Prediction tool page"""
    all_teams = get_all_teams()
    all_teams.sort(key=lambda x: x['name'])
    conferences = get_all_conferences()

    # Compact payload rendered once as a JSON blob; page JS builds both selects.
    team_options = [
        {
            'id': t['id'],
            'name': t['name'],
            'conf': t['conference'] or '',
            'rank': t['current_rank'] or ''
        }
        for t in all_teams
    ]

    return render_template('predict.html', team_options=team_options, conferences=conferences)
