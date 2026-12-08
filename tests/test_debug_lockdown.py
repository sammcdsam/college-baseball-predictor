#!/usr/bin/env python3
"""Debug surface lockdown tests.

Gunicorn binds 127.0.0.1 behind Cloudflare, so remote_addr is always local.
The presence of a proxy header (X-Forwarded-For / CF-Connecting-IP / X-Real-IP)
is the signal that a request came from the internet — those requests must get
404 on debug/admin surfaces, while POST /api/bug-report stays public.
"""

import json
import sys
from pathlib import Path

import pytest

PROJECT_ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

import web.blueprints.debug as debug_module
from web.app import app

EXTERNAL_IP = '203.0.113.7'

PROXY_HEADER_CASES = [
    {'X-Forwarded-For': EXTERNAL_IP},
    {'CF-Connecting-IP': EXTERNAL_IP},
    {'X-Real-IP': EXTERNAL_IP},
]


@pytest.fixture
def client(tmp_path, monkeypatch):
    """Real app test client with JSON side-effect files redirected to tmp."""
    (tmp_path / 'data').mkdir()
    monkeypatch.setattr(debug_module, 'base_dir', tmp_path)
    app.config['TESTING'] = True
    return app.test_client()


def test_debug_page_local_request_ok(client):
    """Direct (no proxy headers) requests reach /debug."""
    r = client.get('/debug')
    assert r.status_code == 200


@pytest.mark.parametrize('headers', PROXY_HEADER_CASES,
                         ids=lambda h: next(iter(h)))
def test_debug_page_blocked_behind_proxy(client, headers):
    r = client.get('/debug', headers=headers)
    assert r.status_code == 404


def test_model_testing_local_request_ok(client):
    """Direct (no proxy headers) requests reach /debug/model-testing."""
    r = client.get('/debug/model-testing')
    assert r.status_code == 200


@pytest.mark.parametrize('headers', PROXY_HEADER_CASES,
                         ids=lambda h: next(iter(h)))
def test_model_testing_blocked_behind_proxy(client, headers):
    r = client.get('/debug/model-testing', headers=headers)
    assert r.status_code == 404


def test_debug_flag_local_request_ok(client, tmp_path):
    r = client.post('/api/debug/flag',
                    json={'team_id': 'test-team', 'flag': 'incorrect', 'note': 'n'})
    assert r.status_code == 200
    flags = json.loads((tmp_path / 'data' / 'debug_flags.json').read_text())
    assert flags['test-team']['flag'] == 'incorrect'


def test_debug_flag_blocked_behind_proxy(client, tmp_path):
    r = client.post('/api/debug/flag',
                    json={'team_id': 'test-team', 'flag': 'incorrect'},
                    headers={'X-Forwarded-For': EXTERNAL_IP})
    assert r.status_code == 404
    assert not (tmp_path / 'data' / 'debug_flags.json').exists()


def test_bug_update_blocked_behind_proxy(client, tmp_path):
    (tmp_path / 'data' / 'bug_reports.json').write_text(json.dumps([
        {'id': 1, 'description': 'x', 'page': '/', 'status': 'open',
         'submitted_at': '2026-07-21T00:00:00'}
    ]))
    r = client.patch('/api/bug-report/1', json={'status': 'closed'},
                     headers={'X-Forwarded-For': EXTERNAL_IP})
    assert r.status_code == 404
    reports = json.loads((tmp_path / 'data' / 'bug_reports.json').read_text())
    assert reports[0]['status'] == 'open'


def test_bug_update_local_request_ok(client, tmp_path):
    (tmp_path / 'data' / 'bug_reports.json').write_text(json.dumps([
        {'id': 1, 'description': 'x', 'page': '/', 'status': 'open',
         'submitted_at': '2026-07-21T00:00:00'}
    ]))
    r = client.patch('/api/bug-report/1', json={'status': 'closed'})
    assert r.status_code == 200
    reports = json.loads((tmp_path / 'data' / 'bug_reports.json').read_text())
    assert reports[0]['status'] == 'closed'


def test_bug_report_create_stays_public(client, tmp_path):
    """The mobile bug-report button posts through the proxy — must keep working."""
    r = client.post('/api/bug-report',
                    json={'description': 'broken thing', 'page': '/rankings'},
                    headers={'X-Forwarded-For': EXTERNAL_IP,
                             'CF-Connecting-IP': EXTERNAL_IP})
    assert r.status_code == 200
    assert r.get_json()['ok'] is True
    reports = json.loads((tmp_path / 'data' / 'bug_reports.json').read_text())
    assert reports[0]['description'] == 'broken thing'
