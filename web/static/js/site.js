/* === Lazy-load bootstrap JS + analytics after first interaction/idle === */
var _bootstrapLoadPromise = null;
function ensureBootstrap() {
    if (window.bootstrap) return Promise.resolve(window.bootstrap);
    if (_bootstrapLoadPromise) return _bootstrapLoadPromise;

    _bootstrapLoadPromise = new Promise(function(resolve, reject) {
        var script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/js/bootstrap.bundle.min.js';
        script.defer = true;
        script.onload = function() { resolve(window.bootstrap); };
        script.onerror = function(err) {
            _bootstrapLoadPromise = null;
            reject(err || new Error('Failed to load Bootstrap JS'));
        };
        document.head.appendChild(script);
    });

    return _bootstrapLoadPromise;
}

function runWhenIdle(fn, timeoutMs) {
    if ('requestIdleCallback' in window) {
        requestIdleCallback(fn, { timeout: timeoutMs || 2000 });
    } else {
        setTimeout(fn, timeoutMs || 1200);
    }
}

function loadAnalyticsLazy() {
    if (document.getElementById('umami-analytics-script')) return;
    var script = document.createElement('script');
    script.id = 'umami-analytics-script';
    script.defer = true;
    script.src = 'https://analytics.mcdevitt.page/script.js';
    script.setAttribute('data-website-id', '0231c1a3-69c3-4570-ac7a-4f5dc7f3ab2d');
    document.head.appendChild(script);
}

runWhenIdle(loadAnalyticsLazy, 2500);

// If user interacts with any Bootstrap-powered control before bundle loads,
// load bundle on-demand and replay the click.
document.addEventListener('click', function(e) {
    var trigger = e.target.closest('[data-bs-toggle], [data-bs-dismiss], [data-bs-target], .navbar-toggler');
    if (!trigger || window.bootstrap) return;
    if (trigger.getAttribute('data-bs-lazy-loading') === '1') return;

    e.preventDefault();
    e.stopPropagation();
    trigger.setAttribute('data-bs-lazy-loading', '1');

    ensureBootstrap().then(function() {
        trigger.removeAttribute('data-bs-lazy-loading');
        setTimeout(function() { trigger.click(); }, 0);
    }).catch(function() {
        trigger.removeAttribute('data-bs-lazy-loading');
    });
}, true);

/* === Dark Mode === */
function toggleDarkMode() {
    const html = document.documentElement;
    const current = html.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    html.setAttribute('data-theme', next);
    localStorage.setItem('theme', next);
    updateIcon(next);
    // Reapply team palette for new theme
    var tc = JSON.parse(localStorage.getItem('team_colors') || '{}');
    if (tc.c1) applyTeamPalette(tc.c1, tc.c2, next);
}
function updateIcon(theme) {
    const icon = document.getElementById('darkModeIcon');
    if (icon) icon.className = theme === 'dark' ? 'bi bi-sun-fill' : 'bi bi-moon-fill';
    const label = document.getElementById('darkModeLabel');
    if (label) label.textContent = theme === 'dark' ? 'Light Mode' : 'Dark Mode';
    // Sync more menu dark toggle
    const mIcon = document.getElementById('moreMenuDarkIcon');
    if (mIcon) mIcon.className = theme === 'dark' ? 'bi bi-sun-fill' : 'bi bi-moon-fill';
    const mLabel = document.getElementById('moreMenuDarkLabel');
    if (mLabel) mLabel.textContent = theme === 'dark' ? 'Light Mode' : 'Dark Mode';
}
// Bug report
async function openBugReport() {
    try {
        await ensureBootstrap();
    } catch (e) {
        return;
    }
    new bootstrap.Modal(document.getElementById('bugReportModal')).show();
}
function submitBug() {
    const desc = document.getElementById('bugDescription').value.trim();
    if (!desc) return;
    fetch('/api/bug-report', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({description: desc, page: window.location.pathname})
    }).then(r => r.json()).then(data => {
        if (data.ok) {
            if (window.bootstrap) {
                var modalEl = document.getElementById('bugReportModal');
                var modalInst = bootstrap.Modal.getInstance(modalEl);
                if (modalInst) modalInst.hide();
            }
            document.getElementById('bugDescription').value = '';
            alert('Bug reported! (#' + data.id + ')');
        }
    });
}

// (Team toggle replaced by team picker — see openTeamPicker/selectTeam below)

// Apply saved preferences (theme already set in <head> to prevent FOUC)
(function() {
    const savedTheme = localStorage.getItem('theme') || 'light';
    updateIcon(savedTheme);
    
    // Dashboard link includes team preference
    const savedTeam = localStorage.getItem('featured_team') || '';
    const dashLink = document.getElementById('dashboardLink');
    if (dashLink && savedTeam) dashLink.href = '/?team=' + savedTeam;
})();

/* === Global: convert game times from Central to user's local timezone (12h format) === */
function convertLocalTimes() {
    document.querySelectorAll('.local-time').forEach(function(el) {
        if (el.dataset.converted) return;
        var timeStr = el.getAttribute('data-time');
        var dateStr = el.getAttribute('data-date');
        if (!timeStr || timeStr === 'TBD' || timeStr === 'TBA' || timeStr === 'None' || !dateStr) return;
        try {
            var hours, minutes;
            // Try 12-hour format first: "3:00 PM"
            var match12 = timeStr.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
            // Try 24-hour format: "14:00"
            var match24 = timeStr.match(/^(\d{1,2}):(\d{2})$/);
            if (match12) {
                hours = parseInt(match12[1]);
                minutes = parseInt(match12[2]);
                var ampm = match12[3].toUpperCase();
                if (ampm === 'PM' && hours !== 12) hours += 12;
                if (ampm === 'AM' && hours === 12) hours = 0;
            } else if (match24) {
                hours = parseInt(match24[1]);
                minutes = parseInt(match24[2]);
            } else {
                return;
            }
            // Build ISO string in Central timezone (all DB times are stored in CT)
            var iso = dateStr + 'T' + String(hours).padStart(2,'0') + ':' + String(minutes).padStart(2,'0') + ':00';
            // Determine CDT vs CST based on actual date (approximate: Mar-Nov = CDT)
            var month = parseInt(dateStr.split('-')[1]);
            var offset = (month >= 3 && month <= 10) ? '-05:00' : '-06:00';
            var utcDate = new Date(iso + offset);
            // Format in user's local timezone
            var localStr = utcDate.toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit', hour12: true});
            // Append CT label if user is NOT in Central timezone
            var userOffset = -utcDate.getTimezoneOffset() / 60;
            var ctOffset = (month >= 3 && month <= 10) ? -5 : -6;
            if (Math.abs(userOffset - ctOffset) > 0.1) {
                localStr += ' (CT: ' + timeStr + ')';
            }
            el.textContent = localStr;
            el.dataset.converted = '1';
        } catch(e) {}
    });
}
document.addEventListener('DOMContentLoaded', convertLocalTimes);

// PWA: Ensure all same-origin navigations stay in the app
// Replaces onclick="window.location=..." with proper navigation
if (window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches) {
    document.addEventListener('click', function(e) {
        // Allow nested interactive controls inside cards (stars, links, inputs, details)
        var interactive = e.target.closest('a, button, input, select, textarea, label, summary, [data-no-card-nav]');
        if (interactive) return;

        // Find the closest clickable element with an onclick that sets window.location
        var el = e.target.closest('[onclick*="window.location"]');
        if (el) {
            var match = el.getAttribute('onclick').match(/window\.location\s*=\s*['"](\/[^'"]*)['"]/);
            if (match) {
                e.preventDefault();
                e.stopPropagation();
                window.location.href = match[1];
            }
        }
    }, true);
}

/* === More Menu + Service Worker === */
// Toggle more menu
function toggleMoreMenu() {
    var overlay = document.getElementById('moreOverlay');
    var menu = document.getElementById('moreMenu');
    var isOpen = menu.style.display === 'block';
    if (isOpen) {
        menu.style.display = 'none';
        overlay.style.display = 'none';
    } else {
        overlay.style.display = 'block';
        menu.style.display = 'block';
    }
}

// Favorites state (teams + games)
function _readJsonArray(key) {
    try {
        var value = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(value) ? value : [];
    } catch (e) {
        return [];
    }
}

function _writeJsonArray(key, arr) {
    localStorage.setItem(key, JSON.stringify(arr));
}

function _readJsonObject(key) {
    try {
        var value = JSON.parse(localStorage.getItem(key) || '{}');
        return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch (e) {
        return {};
    }
}

function _writeJsonObject(key, obj) {
    localStorage.setItem(key, JSON.stringify(obj || {}));
}

function getFavoriteTeams() {
    var teams = _readJsonArray('favorite_teams').filter(Boolean);
    return Array.from(new Set(teams));
}

function saveFavoriteTeams(teamIds) {
    var clean = Array.from(new Set((teamIds || []).filter(Boolean)));
    _writeJsonArray('favorite_teams', clean);
    window.dispatchEvent(new CustomEvent('dinger:favorites-teams-updated', { detail: { teamIds: clean } }));
    return clean;
}

function isFavoriteTeam(teamId) {
    if (!teamId) return false;
    return getFavoriteTeams().indexOf(teamId) !== -1;
}

function addFavoriteTeam(teamId) {
    if (!teamId) return getFavoriteTeams();
    var teams = getFavoriteTeams();
    if (teams.indexOf(teamId) === -1) teams.push(teamId);
    return saveFavoriteTeams(teams);
}

function removeFavoriteTeam(teamId) {
    var teams = getFavoriteTeams().filter(function(t) { return t !== teamId; });
    return saveFavoriteTeams(teams);
}

function toggleFavoriteTeam(teamId) {
    if (isFavoriteTeam(teamId)) {
        removeFavoriteTeam(teamId);
        return false;
    }
    addFavoriteTeam(teamId);
    return true;
}

function getFavoriteGamesMap() {
    var raw = _readJsonObject('favorite_games');
    var out = {};
    Object.keys(raw).forEach(function(k) {
        if (!k) return;
        out[k] = raw[k] || { gameId: k };
    });
    return out;
}

function getFavoriteGameExclusionsMap() {
    var raw = _readJsonObject('favorite_game_exclusions');
    var out = {};
    Object.keys(raw).forEach(function(k) {
        if (!k) return;
        out[k] = raw[k] || { gameId: k };
    });
    return out;
}

function _dispatchFavoriteGamesUpdated() {
    var explicitMap = getFavoriteGamesMap();
    var excludedMap = getFavoriteGameExclusionsMap();
    window.dispatchEvent(new CustomEvent('dinger:favorites-games-updated', {
        detail: {
            explicitGameIds: Object.keys(explicitMap),
            excludedGameIds: Object.keys(excludedMap),
        }
    }));
}

async function _syncFollowedGameAlertPreference(gameId, enabled, meta) {
    if (!gameId) return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    try {
        var reg = await navigator.serviceWorker.ready;
        var sub = await reg.pushManager.getSubscription();
        if (!sub) return;

        await fetch('/api/push/game-follow', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                subscription: sub.toJSON(),
                game_id: gameId,
                enabled: !!enabled,
                alert_type: (meta && (meta.alertType || meta.alert_type)) || 'game_update_scoring',
            }),
        });
    } catch (err) {
        // Best effort: local follows should still work even if sync fails.
        console.debug('push game-follow sync skipped', err);
    }
}

function saveFavoriteGamesMap(map) {
    _writeJsonObject('favorite_games', map || {});
    _dispatchFavoriteGamesUpdated();
}

function saveFavoriteGameExclusionsMap(map) {
    _writeJsonObject('favorite_game_exclusions', map || {});
    _dispatchFavoriteGamesUpdated();
}

function getFavoriteGameIds() {
    return Object.keys(getFavoriteGamesMap());
}

function getExcludedGameIds() {
    return Object.keys(getFavoriteGameExclusionsMap());
}

function isFavoriteGame(gameId) {
    if (!gameId) return false;
    var map = getFavoriteGamesMap();
    return !!map[gameId];
}

function isGameExcludedFromTeamFollow(gameId) {
    if (!gameId) return false;
    var map = getFavoriteGameExclusionsMap();
    return !!map[gameId];
}

function setFavoriteGame(gameId, meta) {
    if (!gameId) return;
    var map = getFavoriteGamesMap();
    var exclusions = getFavoriteGameExclusionsMap();
    delete exclusions[gameId];

    var existing = map[gameId] || {};
    map[gameId] = Object.assign(
        {
            gameId: gameId,
            savedAt: new Date().toISOString(),
            // Default followed-game alert mode from Scores/Game pages.
            alertType: existing.alertType || 'game_update_scoring',
        },
        existing,
        meta || {}
    );

    _writeJsonObject('favorite_games', map);
    _writeJsonObject('favorite_game_exclusions', exclusions);
    _dispatchFavoriteGamesUpdated();
}

function removeFavoriteGame(gameId) {
    var map = getFavoriteGamesMap();
    delete map[gameId];
    saveFavoriteGamesMap(map);
}

function setGameExcludedFromTeamFollow(gameId, excluded, meta) {
    if (!gameId) return;
    var map = getFavoriteGameExclusionsMap();
    if (excluded) {
        map[gameId] = Object.assign({ gameId: gameId, savedAt: new Date().toISOString() }, meta || {});
    } else {
        delete map[gameId];
    }
    saveFavoriteGameExclusionsMap(map);
}

function toggleFavoriteGame(gameId, meta) {
    if (!gameId) return false;

    var homeTeamId = meta && (meta.homeTeamId || meta.home_team_id);
    var awayTeamId = meta && (meta.awayTeamId || meta.away_team_id);
    var viaTeam = !!(homeTeamId && isFavoriteTeam(homeTeamId)) || !!(awayTeamId && isFavoriteTeam(awayTeamId));

    var explicit = isFavoriteGame(gameId);
    var excluded = isGameExcludedFromTeamFollow(gameId);

    // If already followed (explicit or via team), toggle to unfollow.
    if (explicit || (viaTeam && !excluded)) {
        if (explicit) {
            var explicitMap = getFavoriteGamesMap();
            delete explicitMap[gameId];
            _writeJsonObject('favorite_games', explicitMap);
        }
        if (viaTeam) {
            var exclusionMap = getFavoriteGameExclusionsMap();
            exclusionMap[gameId] = Object.assign({ gameId: gameId, savedAt: new Date().toISOString() }, meta || {});
            _writeJsonObject('favorite_game_exclusions', exclusionMap);
        } else {
            var cleanupMap = getFavoriteGameExclusionsMap();
            delete cleanupMap[gameId];
            _writeJsonObject('favorite_game_exclusions', cleanupMap);
        }
        _dispatchFavoriteGamesUpdated();
        _syncFollowedGameAlertPreference(gameId, false, meta);
        return false;
    }

    // Not followed: if previously excluded from team-follow, remove exclusion.
    if (excluded) {
        setGameExcludedFromTeamFollow(gameId, false);
        var nowViaTeam = isGameFollowed(gameId, homeTeamId, awayTeamId);
        _syncFollowedGameAlertPreference(gameId, nowViaTeam, meta);
        return nowViaTeam;
    }

    // Direct explicit follow.
    setFavoriteGame(gameId, meta);
    _syncFollowedGameAlertPreference(gameId, true, meta);
    return true;
}

function isGameFollowed(gameId, homeTeamId, awayTeamId) {
    if (isFavoriteGame(gameId)) return true;
    if (isGameExcludedFromTeamFollow(gameId)) return false;
    if (!homeTeamId && !awayTeamId) return false;
    return isFavoriteTeam(homeTeamId) || isFavoriteTeam(awayTeamId);
}

window.getFavoriteTeams = getFavoriteTeams;
window.saveFavoriteTeams = saveFavoriteTeams;
window.isFavoriteTeam = isFavoriteTeam;
window.addFavoriteTeam = addFavoriteTeam;
window.removeFavoriteTeam = removeFavoriteTeam;
window.toggleFavoriteTeam = toggleFavoriteTeam;
window.getFavoriteGameIds = getFavoriteGameIds;
window.getExcludedGameIds = getExcludedGameIds;
window.getFavoriteGamesMap = getFavoriteGamesMap;
window.isFavoriteGame = isFavoriteGame;
window.isGameExcludedFromTeamFollow = isGameExcludedFromTeamFollow;
window.toggleFavoriteGame = toggleFavoriteGame;
window.isGameFollowed = isGameFollowed;

// Lightweight account sync for favorites across devices.
var _accountSyncReady = false;
var _accountBootstrapPromise = null;
var _accountSyncTimer = null;
var _accountSyncInFlight = false;
var _accountSyncQueued = false;
window.dingerAccount = null;

function _gamesKeySignature(map) {
    var keys = Object.keys(map || {}).filter(Boolean).sort();
    return keys.join('|');
}

function _mergeFavoriteGames(serverMap, localMap) {
    var merged = {};
    Object.keys(serverMap || {}).forEach(function(k) {
        if (!k) return;
        merged[k] = Object.assign({ gameId: k }, serverMap[k] || {});
    });
    Object.keys(localMap || {}).forEach(function(k) {
        if (!k) return;
        merged[k] = Object.assign({ gameId: k }, merged[k] || {}, localMap[k] || {});
    });
    return merged;
}

async function _accountFetchJson(url, options) {
    var resp = await fetch(url, Object.assign({ credentials: 'same-origin' }, options || {}));
    var data = await resp.json().catch(function() { return {}; });
    if (!resp.ok) {
        var err = new Error((data && data.error) || ('Request failed: ' + resp.status));
        err.response = data;
        throw err;
    }
    return data;
}

async function refreshAccountStateFromServer() {
    if (!_accountSyncReady) return null;

    var data = await _accountFetchJson('/api/account/state', { method: 'GET' });
    if (!data || !data.ok) return data;

    window.dingerAccount = data.account || window.dingerAccount;

    var localTeams = getFavoriteTeams();
    var serverTeams = Array.isArray(data.teams) ? data.teams.filter(Boolean) : [];
    var mergedTeams = Array.from(new Set(localTeams.concat(serverTeams)));

    var localGames = getFavoriteGamesMap();
    var serverGames = (data.games && typeof data.games === 'object' && !Array.isArray(data.games)) ? data.games : {};
    var mergedGames = _mergeFavoriteGames(serverGames, localGames);

    var teamSigBefore = Array.from(new Set(localTeams)).sort().join('|');
    var teamSigAfter = Array.from(new Set(mergedTeams)).sort().join('|');
    if (teamSigBefore !== teamSigAfter) {
        _writeJsonArray('favorite_teams', mergedTeams);
        window.dispatchEvent(new CustomEvent('dinger:favorites-teams-updated', { detail: { teamIds: mergedTeams } }));
    }

    var gameSigBefore = _gamesKeySignature(localGames);
    var gameSigAfter = _gamesKeySignature(mergedGames);
    if (gameSigBefore !== gameSigAfter) {
        _writeJsonObject('favorite_games', mergedGames);
        _dispatchFavoriteGamesUpdated();
    }

    // Merge game exclusions (unfollowed games from team-follows)
    var localExclusions = getFavoriteGameExclusionsMap();
    var serverExclusions = Array.isArray(data.exclusions) ? data.exclusions : [];
    var mergedExclusionMap = Object.assign({}, localExclusions);
    serverExclusions.forEach(function(gid) {
        if (gid && !mergedExclusionMap[gid]) {
            mergedExclusionMap[gid] = { gameId: gid, savedAt: new Date().toISOString() };
        }
    });
    var exclSigBefore = Object.keys(localExclusions).filter(Boolean).sort().join('|');
    var exclSigAfter = Object.keys(mergedExclusionMap).filter(Boolean).sort().join('|');
    if (exclSigBefore !== exclSigAfter) {
        _writeJsonObject('favorite_game_exclusions', mergedExclusionMap);
        _dispatchFavoriteGamesUpdated();
    }

    return data;
}

async function syncAccountFavoritesNow() {
    if (!_accountSyncReady) return;
    if (_accountSyncInFlight) {
        _accountSyncQueued = true;
        return;
    }

    _accountSyncInFlight = true;
    try {
        await _accountFetchJson('/api/account/favorites', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                teams: getFavoriteTeams(),
                games: getFavoriteGamesMap(),
                exclusions: getExcludedGameIds(),
            }),
        });
    } catch (err) {
        console.debug('account favorites sync skipped', err);
    } finally {
        _accountSyncInFlight = false;
        if (_accountSyncQueued) {
            _accountSyncQueued = false;
            scheduleAccountFavoritesSync();
        }
    }
}

function scheduleAccountFavoritesSync() {
    if (!_accountSyncReady) return;
    if (_accountSyncTimer) clearTimeout(_accountSyncTimer);
    _accountSyncTimer = setTimeout(function() {
        syncAccountFavoritesNow();
    }, 600);
}

async function bootstrapAccountSync() {
    if (_accountBootstrapPromise) return _accountBootstrapPromise;
    _accountBootstrapPromise = (async function() {
        try {
            var data = await _accountFetchJson('/api/account/bootstrap', { method: 'POST' });
            _accountSyncReady = !!(data && data.ok);
            window.dingerAccount = data.account || null;
            if (_accountSyncReady) {
                await refreshAccountStateFromServer();
                scheduleAccountFavoritesSync();
            }
        } catch (err) {
            _accountSyncReady = false;
            console.debug('account bootstrap unavailable', err);
        }
    })();
    return _accountBootstrapPromise;
}

window.dingerAccountBootstrap = bootstrapAccountSync;
window.dingerAccountRefreshState = refreshAccountStateFromServer;
window.dingerAccountSyncNow = syncAccountFavoritesNow;

window.addEventListener('dinger:favorites-teams-updated', scheduleAccountFavoritesSync);
window.addEventListener('dinger:favorites-games-updated', scheduleAccountFavoritesSync);
document.addEventListener('DOMContentLoaded', function() {
    bootstrapAccountSync();
});

// Update bottom nav dashboard link with team preference
(function() {
    var team = localStorage.getItem('featured_team') || 'mississippi-state';
    var link = document.getElementById('bottomDashLink');
    if (link) link.href = '/?team=' + team;
})();

// Register Service Worker (PWA)
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(function() {});

    // Listen for game-removal messages from the service worker (final score cleanup)
    navigator.serviceWorker.addEventListener('message', function(event) {
        if (event.data && event.data.type === 'dinger:remove-game') {
            var gameId = event.data.gameId;
            if (!gameId) return;
            _removeFinishedGame(gameId);
        }
    });
}

// Remove a finished game from localStorage favorites + exclusions
function _removeFinishedGame(gameId) {
    var gamesMap = getFavoriteGamesMap();
    if (gamesMap[gameId]) {
        delete gamesMap[gameId];
        _writeJsonObject('favorite_games', gamesMap);
        _dispatchFavoriteGamesUpdated();
    }

    // Also clean from exclusions if present
    var exclMap = getFavoriteGameExclusionsMap();
    if (exclMap[gameId]) {
        delete exclMap[gameId];
        _writeJsonObject('favorite_game_exclusions', exclMap);
    }
}

// On page load, clean up any followed games that have already gone final
function _cleanupFinishedGames() {
    var gamesMap = getFavoriteGamesMap();
    var gameIds = Object.keys(gamesMap).filter(Boolean);
    if (!gameIds.length) return;

    // Batch check game statuses
    fetch('/api/games/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game_ids: gameIds }),
    })
    .then(function(resp) { return resp.json(); })
    .then(function(data) {
        if (!data || !data.statuses) return;
        var changed = false;
        Object.keys(data.statuses).forEach(function(gid) {
            if (data.statuses[gid] === 'final' && gamesMap[gid]) {
                delete gamesMap[gid];
                changed = true;
            }
        });
        if (changed) {
            _writeJsonObject('favorite_games', gamesMap);
            _dispatchFavoriteGamesUpdated();
            // Also sync to account
            scheduleAccountFavoritesSync();
        }
    })
    .catch(function() {}); // Non-fatal
}

document.addEventListener('DOMContentLoaded', function() {
    // Delay cleanup so it doesn't block page render
    setTimeout(_cleanupFinishedGames, 3000);
});

// Pin bottom nav to visual viewport (handles Chrome URL bar resize smoothly)
(function() {
    var nav = document.getElementById('bottomNav');
    if (!nav || !window.visualViewport) return;
    
    var ticking = false;
    function updateNav() {
        ticking = false;
        var vv = window.visualViewport;
        // Offset = difference between layout viewport and visual viewport
        var offset = window.innerHeight - (vv.height + vv.offsetTop);
        if (Math.abs(offset) > 1) {
            nav.style.transform = 'translateY(' + (-offset) + 'px)';
        } else {
            nav.style.transform = '';
        }
    }
    
    function onResize() {
        if (!ticking) {
            ticking = true;
            requestAnimationFrame(updateNav);
        }
    }
    
    window.visualViewport.addEventListener('resize', onResize);
    window.visualViewport.addEventListener('scroll', onResize);
})();

// Haptic feedback on mobile nav taps
document.querySelectorAll('.bottom-nav-item, .more-menu-item, .more-menu-btn').forEach(function(el) {
    el.addEventListener('click', function() {
        if (navigator.vibrate) navigator.vibrate(10);
    });
});

// Loading bar on internal navigation
(function() {
    var bar = document.getElementById('loadingBar');
    if (!bar) return;
    document.addEventListener('click', function(e) {
        var link = e.target.closest('a[href]');
        if (link && link.href && link.href.startsWith(window.location.origin) && !link.target && !link.href.includes('#')) {
            bar.style.width = '0';
            bar.offsetHeight;
            bar.classList.add('active');
        }
    });
})();

// Team Picker
var _teamCache = null;
async function openTeamPicker() {
    try {
        await ensureBootstrap();
    } catch (e) {
        return;
    }

    var modal = new bootstrap.Modal(document.getElementById('teamPickerModal'));
    modal.show();
    var input = document.getElementById('teamSearchInput');
    input.value = '';
    setTimeout(function() { input.focus(); }, 300);

    if (_teamCache) {
        renderTeamResults(_teamCache, '');
    } else {
        fetch('/api/teams-compact')
            .then(function(r) { return r.json(); })
            .then(function(teams) {
                _teamCache = teams;
                renderTeamResults(teams, '');
            });
    }

    input.oninput = function() {
        if (_teamCache) renderTeamResults(_teamCache, input.value.toLowerCase());
    };
}

function renderTeamResults(teams, query) {
    var container = document.getElementById('teamPickerResults');
    var currentTeam = localStorage.getItem('featured_team') || '';

    function esc(v) {
        return String(v || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    var filtered = query
        ? teams.filter(function(t) {
            return t.name.toLowerCase().indexOf(query) !== -1 ||
                   t.id.toLowerCase().indexOf(query) !== -1 ||
                   (t.conf && t.conf.toLowerCase().indexOf(query) !== -1);
          })
        : teams;

    if (filtered.length === 0) {
        container.innerHTML = '<div class="text-center text-muted py-3">No teams found</div>';
        return;
    }

    // Group by conference
    var byConf = {};
    filtered.forEach(function(t) {
        var c = t.conf || 'Other';
        if (!byConf[c]) byConf[c] = [];
        byConf[c].push(t);
    });

    var html = '';
    var confs = Object.keys(byConf).sort();
    confs.forEach(function(conf) {
        html += '<div class="px-2 py-1 text-muted" style="font-size:0.7rem;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">' + esc(conf) + '</div>';
        byConf[conf].forEach(function(t) {
            var isActive = t.id === currentTeam;
            var safeId = String(t.id).replace(/'/g, "\\'");
            html += '<div class="d-flex align-items-center px-2 py-2 rounded team-pick-row' +
                (isActive ? ' active' : '') + '" ' +
                'onclick="selectTeam(\'' + safeId + '\',\'' + (t.c1||'') + '\',\'' + (t.c2||'') + '\')" ' +
                'style="cursor:pointer;' + (isActive ? 'background:var(--light-grey);' : '') + '">' +
                '<span style="width:12px;height:12px;border-radius:50%;background:' + (t.c1||'#777') + ';flex-shrink:0;margin-right:8px;"></span>' +
                '<span style="flex:1;font-size:0.9rem;">' + esc(t.name) + '</span>' +
                (isActive ? '<i class="bi bi-check-circle-fill ms-2" style="color:var(--maroon);"></i>' : '') +
                '</div>';
        });
    });
    container.innerHTML = html;
}

function selectTeam(teamId, c1, c2) {
    localStorage.setItem('featured_team', teamId);
    localStorage.setItem('team_colors', JSON.stringify({c1: c1, c2: c2}));

    // Apply immediately
    document.documentElement.setAttribute('data-team', teamId);
    if (c1) {
        var theme = document.documentElement.getAttribute('data-theme') || 'light';
        applyTeamPalette(c1, c2, theme);
    }
    refreshMoreMenuTeamLabel();

    // Close modal and go to dashboard with the team
    if (window.bootstrap) {
        var teamModalEl = document.getElementById('teamPickerModal');
        var teamModalInst = bootstrap.Modal.getInstance(teamModalEl);
        if (teamModalInst) teamModalInst.hide();
    }
    window.location.href = '/?team=' + teamId;
}

// Show current My Team in More menu
function refreshMoreMenuTeamLabel() {
    var featuredTeamId = localStorage.getItem('featured_team');
    var label = document.getElementById('moreMenuTeamLabel');
    if (!label) return;

    if (featuredTeamId) {
        var pretty = featuredTeamId.replace(/-/g, ' ').replace(/\b\w/g, function(c) { return c.toUpperCase(); });
        label.textContent = pretty;
    } else {
        label.textContent = 'Set My Team';
    }
}

refreshMoreMenuTeamLabel();
window.addEventListener('storage', function(e) {
    if (!e || !e.key || e.key === 'featured_team') {
        refreshMoreMenuTeamLabel();
    }
});

// First-visit team picker prompt
(function() {
    if (!localStorage.getItem('featured_team') && !localStorage.getItem('team_picker_dismissed')) {
        // Show welcome banner after a short delay
        var banner = document.createElement('div');
        banner.id = 'welcomeTeamBanner';
        banner.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);z-index:1060;' +
            'background:linear-gradient(135deg,#1e293b,#0f172a);color:white;padding:16px 20px;border-radius:16px;' +
            'box-shadow:0 8px 32px rgba(0,0,0,0.4);max-width:340px;width:90%;text-align:center;' +
            'border:1px solid rgba(255,255,255,0.1);animation:slideUp 0.3s ease-out;';
        banner.innerHTML = '<div style="font-size:1.5em;margin-bottom:6px;">⚾</div>' +
            '<div style="font-weight:700;font-size:1.05rem;margin-bottom:4px;">Welcome to Dinger!</div>' +
            '<div style="font-size:0.85rem;color:#94a3b8;margin-bottom:12px;">Set your My Team for dashboard colors and defaults. Follow teams from the Teams page.</div>' +
            '<div style="display:flex;gap:8px;justify-content:center;">' +
            '<button onclick="document.getElementById(\'welcomeTeamBanner\').remove();openTeamPicker();" ' +
            'style="background:var(--maroon);color:white;border:none;padding:8px 20px;border-radius:8px;font-weight:600;font-size:0.9rem;cursor:pointer;">Set My Team</button>' +
            '<button onclick="localStorage.setItem(\'team_picker_dismissed\',\'1\');document.getElementById(\'welcomeTeamBanner\').remove();" ' +
            'style="background:transparent;color:#94a3b8;border:1px solid rgba(255,255,255,0.2);padding:8px 14px;border-radius:8px;font-size:0.85rem;cursor:pointer;">Later</button>' +
            '</div>';
        setTimeout(function() { document.body.appendChild(banner); }, 1000);
    }
})();

// Mobile search
function toggleMobileSearch() {
    var bar = document.getElementById('mobileSearchBar');
    var input = document.getElementById('mobileSearchInput');
    if (bar.style.display === 'none') {
        bar.style.display = '';
        input.value = '';
        input.focus();
        document.getElementById('mobileSearchResults').innerHTML = '';
    } else {
        bar.style.display = 'none';
    }
}
(function() {
    var input = document.getElementById('mobileSearchInput');
    if (!input) return;
    var results = document.getElementById('mobileSearchResults');
    var debounce;
    input.addEventListener('input', function() {
        clearTimeout(debounce);
        var q = input.value.trim().toLowerCase();
        if (q.length < 2) { results.innerHTML = ''; return; }
        debounce = setTimeout(function() {
            if (!_teamCache) {
                fetch('/api/teams-compact').then(function(r){return r.json();}).then(function(teams){
                    _teamCache = teams;
                    showSearchResults(q);
                });
            } else {
                showSearchResults(q);
            }
        }, 150);
    });
    function showSearchResults(q) {
        var matches = _teamCache.filter(function(t) {
            return t.name.toLowerCase().indexOf(q) !== -1 || t.id.toLowerCase().indexOf(q) !== -1;
        }).slice(0, 8);
        if (!matches.length) { results.innerHTML = '<div class="p-2 text-muted" style="font-size:0.85rem;">No teams found</div>'; return; }
        results.innerHTML = matches.map(function(t) {
            return '<a href="/team/' + t.id + '" class="d-flex align-items-center gap-2 p-2 text-decoration-none" style="color:var(--text-primary);border-bottom:1px solid var(--border-color);">' +
                '<span style="width:10px;height:10px;border-radius:50%;background:' + (t.c1||'#777') + ';flex-shrink:0;"></span>' +
                '<span style="font-size:0.9rem;">' + t.name + '</span>' +
                '<small class="text-muted ms-auto">' + (t.conf||'') + '</small></a>';
        }).join('');
    }
})();

// Notification badge on Alerts in More menu (show dot if not subscribed)
(function() {
    if (!('Notification' in window) || Notification.permission === 'granted') return;
    var alertsLink = document.querySelector('.more-menu-item[href="/alerts"]');
    if (!alertsLink) return;
    alertsLink.style.position = 'relative';
    var dot = document.createElement('span');
    dot.style.cssText = 'position:absolute;top:4px;right:8px;width:8px;height:8px;background:#dc3545;border-radius:50%;';
    alertsLink.appendChild(dot);
})();

// Pull-to-refresh (mobile only)
(function() {
    var startY = 0, pulling = false, threshold = 80;
    var indicator = document.getElementById('ptrIndicator');
    if (!indicator) return;

    document.addEventListener('touchstart', function(e) {
        if (window.scrollY === 0 && e.touches.length === 1) {
            startY = e.touches[0].clientY;
            pulling = true;
        }
    }, { passive: true });

    document.addEventListener('touchmove', function(e) {
        if (!pulling) return;
        var dy = e.touches[0].clientY - startY;
        if (dy > 0 && dy < 150 && window.scrollY === 0) {
            var progress = Math.min(dy / threshold, 1);
            indicator.style.transform = 'translateY(' + (dy * 0.4 - 40) + 'px)';
            indicator.classList.add('pulling');
            indicator.querySelector('.ptr-spinner').style.opacity = progress;
            indicator.querySelector('.ptr-spinner').style.transform = 'rotate(' + (progress * 360) + 'deg)';
        }
    }, { passive: true });

    document.addEventListener('touchend', function() {
        if (!pulling) return;
        pulling = false;
        indicator.classList.remove('pulling');
        var currentY = parseFloat(indicator.style.transform.replace(/[^0-9.-]/g, '')) || -100;
        if (currentY > threshold * 0.4 - 40) {
            indicator.classList.add('refreshing');
            indicator.style.transform = '';
            setTimeout(function() { window.location.reload(); }, 400);
        } else {
            indicator.style.transform = 'translateY(-100%)';
        }
    }, { passive: true });
})();
