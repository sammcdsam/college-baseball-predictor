"""
Models Blueprint - Model performance page
"""

import sys
from pathlib import Path
from collections import defaultdict
from datetime import datetime, timedelta
from flask import Blueprint, redirect, render_template

# Add paths for imports
base_dir = Path(__file__).parent.parent.parent
sys.path.insert(0, str(base_dir))
sys.path.insert(0, str(base_dir / "scripts"))

from database import get_connection

from web.helpers import (FEATURED_MODELS, STRICT_PREDICTION_FILTER,
                         get_home_baseline, get_model_accuracy)

models_bp = Blueprint('models', __name__)

# Short visitor-facing descriptions (display names come from the model_name filter)
MODEL_DESCRIPTIONS = {
    'meta_ensemble': 'XGBoost stacker combining all models',
    'pitching': 'Starter + bullpen quality matchup',
    'upset': 'Contrarian signal for favorite vulnerability',
    'pear': 'External power ratings (scraped)',
    'venue': 'Park factors, elevation, dome, travel distance',
    'elo': 'Margin-adjusted win/loss history',
    'quality': 'Batting + pitching quality differentials',
    'neural': '83-feature slim neural net (v4)',
    'rest_travel': 'Fatigue, rest days, travel distance',
    'lightgbm': 'Gradient boosting on batting features',
    'xgboost': 'Gradient boosting on pitching features',
    'pythagorean': 'Run differential (RS²/RS²+RA²)',
    'poisson': 'Run-scoring rates with weather adjustment',
    'conference': 'Conference-adjusted win% (legacy)',
    'advanced': 'Team quality stats (legacy)',
    'log5': 'Bradley-Terry win% (legacy)',
    'ensemble': 'Fixed-weight average (legacy)',
    'prior': 'Preseason rankings (legacy)',
}

# Charts start at the v2 overhaul date — pre-overhaul data is noise
CHART_START_DATE = '2026-02-24'


@models_bp.route('/models/trends')
def model_trends():
    """Old trends page — merged into /models."""
    return redirect('/models', code=301)


def _featured_rolling_series():
    """7-day rolling strict accuracy for the featured models only.

    Returns (dates, {model_name: [pct or None aligned to dates]}).
    Small payload by design: 4 models x ~1 point per season day.
    """
    conn = get_connection()
    c = conn.cursor()
    placeholders = ','.join('?' * len(FEATURED_MODELS))
    c.execute(f'''
        SELECT mp.model_name, g.date,
               COUNT(*) as total,
               SUM(CASE WHEN mp.was_correct = 1 THEN 1 ELSE 0 END) as correct
        FROM model_predictions mp
        JOIN games g ON mp.game_id = g.id
        WHERE mp.was_correct IS NOT NULL
          AND mp.model_name IN ({placeholders})
          AND g.date >= ?
          AND {STRICT_PREDICTION_FILTER}
        GROUP BY mp.model_name, g.date
        ORDER BY g.date
    ''', (*FEATURED_MODELS, CHART_START_DATE))

    day_stats = defaultdict(dict)  # model -> {date: (correct, total)}
    all_dates = set()
    for row in c.fetchall():
        day_stats[row['model_name']][row['date']] = (row['correct'], row['total'])
        all_dates.add(row['date'])
    conn.close()

    dates = sorted(all_dates)
    series = {}
    for model in FEATURED_MODELS:
        days = day_stats.get(model, {})
        points = []
        for date in dates:
            if date not in days:
                points.append(None)
                continue
            cutoff = (datetime.strptime(date, '%Y-%m-%d') - timedelta(days=6)).strftime('%Y-%m-%d')
            correct = total = 0
            for d, (day_correct, day_total) in days.items():
                if cutoff <= d <= date:
                    correct += day_correct
                    total += day_total
            points.append(round(correct / total * 100, 1) if total else None)
        series[model] = points
    return dates, series


@models_bp.route('/models')
def models():
    """Model performance page"""
    accuracy = get_model_accuracy()
    baseline = get_home_baseline()

    # Strict (pregame, non-backfill) accuracy is the only honest number here —
    # raw all-time accuracy is inflated by leaked backfill rows.
    def strict_row(name):
        acc = accuracy.get(name) or {}
        pct = acc.get('strict_all_time_accuracy')
        if pct is None:
            return None
        return {
            'name': name,
            'description': MODEL_DESCRIPTIONS.get(name, ''),
            'pct': round(pct * 100, 1),
            'games': acc.get('strict_all_time_predictions') or 0,
        }

    # Featured top cluster — statistically tied, keep fixed order (no ranking)
    featured = [row for row in (strict_row(n) for n in FEATURED_MODELS) if row]

    # Full list for the collapsed section; omit models lacking strict data
    all_models = sorted(
        (row for row in (strict_row(n) for n in accuracy) if row),
        key=lambda r: (-r['pct'], -r['games'])
    )

    chart_dates, rolling_series = _featured_rolling_series()

    # Totals (O/U) accuracy
    conn = get_connection()
    c = conn.cursor()
    try:
        c.execute('''
            SELECT
                COUNT(*) as total,
                SUM(CASE WHEN was_correct = 1 THEN 1 ELSE 0 END) as correct,
                SUM(CASE WHEN was_correct = 0 THEN 1 ELSE 0 END) as incorrect
            FROM totals_predictions
            WHERE was_correct IS NOT NULL
            AND prediction IS NOT NULL AND prediction != ''
            AND model_name = 'runs_ensemble'
        ''')
        totals_overall = dict(c.fetchone())

        # By type
        c.execute('''
            SELECT
                prediction,
                COUNT(*) as total,
                SUM(CASE WHEN was_correct = 1 THEN 1 ELSE 0 END) as correct
            FROM totals_predictions
            WHERE was_correct IS NOT NULL
            AND prediction IS NOT NULL AND prediction != '' AND prediction != 'N/A'
            AND model_name = 'runs_ensemble'
            GROUP BY prediction
        ''')
        totals_by_type = [dict(row) for row in c.fetchall()]

        # By edge bucket
        c.execute('''
            SELECT
                CASE
                    WHEN edge_pct >= 30 THEN '30%+'
                    WHEN edge_pct >= 20 THEN '20-30%'
                    WHEN edge_pct >= 10 THEN '10-20%'
                    ELSE '<10%'
                END as edge_bucket,
                COUNT(*) as total,
                SUM(CASE WHEN was_correct = 1 THEN 1 ELSE 0 END) as correct
            FROM totals_predictions
            WHERE was_correct IS NOT NULL
            AND prediction IS NOT NULL AND prediction != '' AND prediction != 'N/A'
            AND model_name = 'runs_ensemble'
            GROUP BY edge_bucket
            ORDER BY MIN(edge_pct) DESC
        ''')
        totals_by_edge = [dict(row) for row in c.fetchall()]

        # No-line games: MAE stats for games without a betting line
        c.execute('''
            SELECT
                COUNT(*) as total,
                ROUND(AVG(ABS(projected_total - actual_total)), 2) as mae,
                ROUND(AVG(projected_total), 1) as avg_projected,
                ROUND(AVG(actual_total), 1) as avg_actual
            FROM totals_predictions
            WHERE actual_total IS NOT NULL
            AND (prediction = 'N/A' OR over_under_line IS NULL)
            AND model_name = 'runs_ensemble'
        ''')
        totals_no_line = dict(c.fetchone())

        # Sample totals predictions (2026 season)
        c.execute('''
            SELECT g.date, tp.prediction, tp.over_under_line, tp.projected_total,
                   tp.edge_pct, tp.actual_total, tp.was_correct,
                   ht.name as home_name, at.name as away_name
            FROM totals_predictions tp
            JOIN games g ON tp.game_id = g.id
            JOIN teams ht ON g.home_team_id = ht.id
            JOIN teams at ON g.away_team_id = at.id
            WHERE tp.actual_total IS NOT NULL AND tp.model_name = 'runs_ensemble'
            AND tp.prediction IS NOT NULL AND tp.prediction != ''
            AND tp.over_under_line IS NOT NULL
            ORDER BY tp.predicted_at DESC
            LIMIT 10
        ''')
        recent_totals = [dict(row) for row in c.fetchall()]
    except Exception:
        totals_overall = {'total': 0, 'correct': 0, 'incorrect': 0}
        totals_by_type = []
        totals_by_edge = []
        totals_no_line = {'total': 0, 'mae': 0, 'avg_projected': 0, 'avg_actual': 0}
        recent_totals = []
    conn.close()

    # Meta-ensemble feature importance
    meta_feature_importance = {}
    meta_training_size = 0
    try:
        from models.meta_ensemble import MetaEnsemble
        _meta = MetaEnsemble()
        meta_feature_importance = _meta.get_feature_importance()
        if meta_feature_importance:
            meta_feature_importance = dict(sorted(meta_feature_importance.items(), key=lambda x: -x[1]))
        # Get actual training data size
        try:
            rows, _ = _meta._extract_training_data()
            meta_training_size = len(rows)
        except Exception:
            pass
    except Exception:
        pass

    meta_strict = accuracy.get('meta_ensemble') or {}

    return render_template('models.html',
                          featured=featured,
                          baseline=baseline,
                          all_models=all_models,
                          chart_dates=chart_dates,
                          rolling_series=rolling_series,
                          totals_overall=totals_overall,
                          totals_by_type=totals_by_type,
                          totals_by_edge=totals_by_edge,
                          totals_no_line=totals_no_line,
                          recent_totals=recent_totals,
                          meta_feature_importance=meta_feature_importance,
                          meta_training_size=meta_training_size,
                          meta_strict=meta_strict)
