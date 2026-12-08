# College Baseball Predictor — TODO

*Updated: 2026-07-15 (offseason — 2026 season ended June; next season starts Feb 2027)*

## Offseason Priorities (pre-2027 season)

### P0 — Broken pipelines that must work by Feb 2027
- [ ] **d1baseball.com blocks plain-HTTP scraping (403 since 2026-06-03).**
  `d1b_team_sync.py` / `verify_team_schedule.py` (via `fetch_d1bb_schedule`) fail for
  all 306 teams daily — schedule sync was dead for the final month of the 2026 season.
  Browser-like headers do NOT bypass it (Cloudflare-level). Fix: route through the
  OpenClaw browser (like `d1b_live_check.py`) or another schedule source (ESPN/NCAA).
- [x] ~~Decide offseason cron policy~~ — DONE 2026-07-15: all 28 project cron jobs
  disabled (`#OFFSEASON# ` prefix in crontab; snapshot at
  `cron/crontab.pre-offseason-2026-07-15.bak`), `espn-fastcast` + `sidearm-poller`
  services stopped/disabled. Dashboard left running.
- [ ] **Re-enable for Feb 2027:** `crontab -l | sed 's/^#OFFSEASON# //' | crontab -`
  then `sudo systemctl enable --now espn-fastcast.service sidearm-poller.service`.
  Note: nightly DB backups + log cleanup are also paused (inside 04_nightly_eval).

### P1 — Model work (carried over, statuses verified 2026-07-15)
- [ ] **P1.5 Upset Model As-of Elo** — still uses current-Elo proxy
  (`train_upset_model.py` docstring acknowledges). Replace with as-of snapshots,
  re-run strict walk-forward OOF + trusted replay uplift.
- [ ] **P1.6 Meta calibration gaps** — isotonic/Platt infra exists and runs in cron
  (`update_model_calibration.py`), but: `model_calibration_report.py` is not in any
  cron; confidence gating is still a stub (`scripts/betting/risk.py`
  `proxy_calibration_confidence`); "strict cohort only" evaluation not enforced.
- [ ] **Cron training alignment** — `full_train.sh`/`weekly_training.sh` still call
  `train_all_models.py` (old inline trainers). Strict walk-forward trainers
  (`train_lightgbm_v2.py`, `train_xgboost_v2.py`, `train_upset_model.py`) are NOT in
  the cron path; only `train_meta_ensemble.py` is aligned.
- [ ] P1.4 leftover: add benchmark note when strict cohort is small due to coverage

### Agentic System (revisit Spring 2027 when season nears)

Long-term direction: agents at the edges, deterministic core. The models
(Elo/GBMs/meta), bet sizing, CLV math, and high-frequency polling stay as code;
agents handle judgment work that deterministic alerting misses. Motivated by 2026
failures that sat unnoticed in logs: OpenClaw scrape dead Apr–Jul, d1baseball 403s
since June, integrity guard failing nightly since Feb, silent NameError on /betting.

Build order:
1. **Nightly ops/triage agent (read-only)** — cron + Claude Agent SDK headless.
   Reads cron logs, integrity guard, coverage check; distinguishes "boring" from
   "wrong" (0 games in July fine, 0 games in April = incident); writes a morning
   report. Cheap model for routine runs, escalate on anomaly. Weekend-sized.
2. **Data-repair agent (gated writes)** — when integrity guard flags a game,
   research primary sources (WarrenNolan/ESPN/athletics sites), propose fix with
   citations, write with `status_locked=1` + provenance notes. DB backup before
   writes; integrity guard must pass after. (Proven pattern: the 2026-07-15
   manual session that fixed 5 missing scores + 4 ghost games.)
3. **Scraper-resilience agent** — invoked when scraper output goes anomalous;
   diagnoses (CLI changes, Cloudflare, layout drift), adapts or files a precise
   diagnosis. Turns "dead for 3.5 months" into "dead for one night."
4. **Pre-game context enrichment** — injuries, starter changes, weather, lineup
   news → structured features with as-of timestamps (leak-safe, feeds models/CLV).

Guardrails (non-negotiable):
- Agent NEVER sizes or places bets — risk engine stays deterministic code.
- Graduated write access: read-only first; DB writes gated by backup-first +
  integrity-guard-after; test suite + integrity guard are the verification oracle.
- Budget caps; escalation to bigger models only on real anomalies.

### P2 — Planned
- [ ] d1b_team_sync: guard against D1BB showing stale scores for future games in
  multi-game series (blocked on the 403 fix above)
- [ ] Ghost-game defense: HST timezone shift created a phantom DH game
  (3/29 CSF@Hawaii gm2); suspended-game completions create phantom gm2s
  (3/8 Maine@Dayton). Consider a guard in DH creation, plus wrong-date dupes
  (3/7 Grambling@SELA gm2 duplicated the 3/8 game).
- [ ] NCAA stat expansion validation for historical depth and missing season coverage
- [ ] Early-season Bayesian dampening review for run models
- [ ] Revisit totals OVER bias handling with updated calibration + CLV feedback loop
- [ ] Add CLV trend card/summary automation (daily)
- [ ] Add strategy-level reporting (EV bets vs confident bets vs parlays)

### Verified DONE (was listed open in the 03-05 TODO)
- [x] P1.4 coverage guardrail — `coverage_check.py --fix` runs in `05_morning_pipeline.sh`
- [x] SIDEARM poller date guard — `sidearm_poller.py` compares feed date vs game_id date
- [x] Kelly sizing with calibrated probabilities — `scripts/betting/risk.py` +
  `BET_RISK_USE_CALIBRATION = True`

---

## Completed (Recent)

### 2026-07-15 (offseason button-up)
- [x] Fixed /standings 500: new conference-record sort negated `win_pct`, which is a
  display string (`.583`) — added numeric `win_pct_num` for the sort key
- [x] Disabled all scraping/nightly crons + live poller services for offseason
  (see P0 section for re-enable steps)
- [x] Fixed silent `NameError` in `web/services/betting_page.py` — risk-engine preview
  on /betting had been erroring since the analyze_games removal (missing
  `get_connection` import, swallowed by try/except)
- [x] Fixed OpenClaw CLI regression (since 2026-04-02): parent options
  (`--browser-profile`, `--json`, `--timeout`) must precede the subcommand in
  openclaw >= 2026.4 — fixed in `d1b_live_check.py`, `d1b_pregame_discovery.py`,
  `finalize_games.py`, `statbroadcast_season_scrape.py`; also pass `--timeout` through
- [x] Added `DISPLAY`/`XAUTHORITY` drop-in to `openclaw-gateway.service` so Chrome can
  start after reboots; D1B browser scrape verified working end-to-end again
- [x] Schema drift: added `status_locked` + live columns (`inning_text`, hits/errors,
  `linescore_json`, `situation_json`) to `database.py` games schema + migration
- [x] Test suite green: 703→711 passing, 0 failing. Rewrote betting service-layer
  tests for the tracked-bets implementation; updated SB poller test for game_start
  notifications; live-network tests now opt-in via `pytest -m integration` (pytest.ini)
- [x] Data integrity: researched + fixed 5 final games with NULL scores (incl. the
  Fresno@UNM 18-18 tie, a postponed TCU game wrongly marked final w/ winner) and the
  Queens/FGCU wrong-host series; cancelled 4 ghost games. `integrity_guard.py` passes
  for the first time since 2026-02-28. Fixed rows are `status_locked=1`.
- [x] Backup rotation bug: mixed filename formats defeated lexicographic sort (a
  Feb 23 backup was never rotated out) — now rotates by mtime
- [x] Log hygiene: new `scripts/cleanup_logs.py` in nightly cron — prunes dated cron
  logs >45 days, caps append-only logs (espn_live.log was 33 MB / 660k lines)

### 2026-03-05
- [x] **P0-1** Prediction provenance + leak guard
  - `prediction_source`, `prediction_context`
  - backfill/late-row exclusions in training cohort
- [x] **P0-2** Meta as-of feature hygiene
  - removed leak-prone context features from meta
  - moved to 15-feature leak-safe schema
- [x] **P0-3** Canonical benchmark script + artifact
  - `scripts/evaluate_meta_stack.py`
- [x] **P1.1** Strict walk-forward retraining
  - `train_lightgbm_v2.py`, `train_xgboost_v2.py`, `train_upset_model.py`
- [x] **P1.2** Meta retrain + benchmark diff workflow
- [x] **P1.3** Trusted replay uplift harness
  - `scripts/replay_uplift_benchmark.py`
- [x] CLV tracking implementation
  - line history, closing capture, tracker summary

### 2026-03-04
- [x] Added new base models to active stack: `venue`, `rest_travel`, `upset`
- [x] Specialized feature builders:
  - LightGBM batting-focused
  - XGBoost pitching-focused
- [x] Updated models dashboard and betting agreement counts
- [x] Parlay strategy tightened; default kept at 4 legs with 3-leg fallback

### Prior
- [x] Schedule gateway single-write-path and core cron pipeline cleanup
- [x] Model pages/trend updates and general testing hardening
