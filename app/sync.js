/* Google Cloud Sync: Google Sign-In + private Google Drive AppData multi-device sync. */
(function () {
  var CFG_KEY = 'yyp.sync.cfg';
  var META_KEY = 'yyp.sync.meta';
  var SAFETY_KEY = 'yyp.sync.safety';
  var DRIVE_FILE_NAME = 'your-year-planner-sync.json';
  var BASE_SCOPES = [
    'https://www.googleapis.com/auth/drive.appdata',
    'https://www.googleapis.com/auth/userinfo.profile',
    'https://www.googleapis.com/auth/userinfo.email'
  ];
  var CAL_SCOPE = 'https://www.googleapis.com/auth/calendar.events';

  var accessToken = null;
  var tokenExpiresAt = 0;
  var grantedScopes = '';
  var syncState = 'local'; // 'local' | 'syncing' | 'synced' | 'error'
  var gsiPromise = null;
  var pushTimer = null;
  var saveWrapped = false;
  var listenersBound = false;
  var actionsBound = false;
  var suppressAutoPush = false;
  var lastHiddenAt = 0;
  var inFlightSync = null;

  function esc(s) {
    if (window.C && C.esc) return C.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toast(msg) {
    if (window.App && typeof App.toast === 'function') App.toast(msg);
  }

  function readLS(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return (parsed && typeof parsed === 'object') ? parsed : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeLS(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { }
  }

  function loadCfg() {
    var d = readLS(CFG_KEY, null) || {};
    return {
      clientId: typeof d.clientId === 'string' ? d.clientId.trim() : '',
      includeCalendar: d.includeCalendar !== false,
      autoSync: d.autoSync !== false
    };
  }

  function saveCfg(cfg) {
    var clean = {
      clientId: typeof cfg.clientId === 'string' ? cfg.clientId.trim() : '',
      includeCalendar: cfg.includeCalendar !== false,
      autoSync: cfg.autoSync !== false
    };
    writeLS(CFG_KEY, clean);
    return clean;
  }

  function loadMeta() {
    var d = readLS(META_KEY, null) || {};
    return {
      user: (d.user && typeof d.user === 'object') ? {
        name: d.user.name || '',
        email: d.user.email || '',
        picture: d.user.picture || ''
      } : null,
      fileId: typeof d.fileId === 'string' ? d.fileId : '',
      lastSyncAt: d.lastSyncAt || null,
      lastError: typeof d.lastError === 'string' ? d.lastError : ''
    };
  }

  function saveMeta(meta) {
    writeLS(META_KEY, meta);
    return meta;
  }

  function loadSafety() {
    var d = readLS(SAFETY_KEY, null);
    if (!d || typeof d.data !== 'string' || !d.data) return null;
    return { at: d.at || '', data: d.data };
  }

  function saveSafety(jsonStr) {
    writeLS(SAFETY_KEY, { at: new Date().toISOString(), data: String(jsonStr || '') });
  }

  function isFileProtocol() {
    return typeof location !== 'undefined' && location.protocol === 'file:';
  }

  function currentOrigin() {
    if (isFileProtocol() || typeof location === 'undefined' || !location.origin || location.origin === 'null') {
      return 'http://localhost:8080';
    }
    return location.origin;
  }

  function getClientId() {
    var cfg = loadCfg();
    if (cfg.clientId) return cfg.clientId;
    try {
      if (window.C && C.store && C.store.state && C.store.state.s_schedule &&
          C.store.state.s_schedule.gcal && C.store.state.s_schedule.gcal.clientId) {
        return String(C.store.state.s_schedule.gcal.clientId).trim();
      }
    } catch (e) { }
    return '';
  }

  function saveClientId(id) {
    var clean = String(id == null ? '' : id).trim();
    var cfg = loadCfg();
    cfg.clientId = clean;
    saveCfg(cfg);
    try {
      if (window.C && C.store && C.store.state) {
        var sc = C.store.obj('s_schedule');
        if (!sc.gcal || typeof sc.gcal !== 'object') sc.gcal = { clientId: '', lastSync: null };
        sc.gcal.clientId = clean;
        var prev = suppressAutoPush;
        suppressAutoPush = true;
        try { C.store.save(); } finally { suppressAutoPush = prev; }
      }
    } catch (e) { }
    return clean;
  }

  function getToken() {
    if (!accessToken) return null;
    if (tokenExpiresAt && Date.now() >= tokenExpiresAt) {
      accessToken = null;
      tokenExpiresAt = 0;
      grantedScopes = '';
      if (syncState === 'synced') syncState = 'local';
      return null;
    }
    return accessToken;
  }

  function hasCalendarScope() {
    return !!getToken() && grantedScopes.indexOf('calendar.events') >= 0;
  }

  function getStatus() {
    var cfg = loadCfg();
    var meta = loadMeta();
    var tok = getToken();
    var signedIn = !!tok;
    var st = syncState;
    if (st !== 'syncing') {
      if (meta.lastError) st = 'error';
      else if (signedIn) st = 'synced';
      else st = 'local';
    }
    return {
      signedIn: signedIn,
      state: st,
      user: meta.user,
      lastSyncAt: meta.lastSyncAt,
      lastError: meta.lastError,
      autoSync: cfg.autoSync,
      includeCalendar: cfg.includeCalendar,
      hasSafety: !!loadSafety()
    };
  }

  function resolveConflict(localPayload, remotePayload) {
    if (!localPayload && !remotePayload) {
      return { winner: 'equal', localAt: 0, remoteAt: 0 };
    }
    var localAt = (localPayload && typeof localPayload.updatedAt === 'number' && !isNaN(localPayload.updatedAt))
      ? localPayload.updatedAt
      : (localPayload && localPayload.updatedAt ? Number(localPayload.updatedAt) || 0 : 0);
    var remoteAt = (remotePayload && typeof remotePayload.updatedAt === 'number' && !isNaN(remotePayload.updatedAt))
      ? remotePayload.updatedAt
      : (remotePayload && remotePayload.updatedAt ? Number(remotePayload.updatedAt) || 0 : 0);

    if (!remotePayload) return { winner: 'local', localAt: localAt, remoteAt: 0 };
    if (!localPayload) return { winner: 'remote', localAt: 0, remoteAt: remoteAt };
    if (remoteAt > localAt) return { winner: 'remote', localAt: localAt, remoteAt: remoteAt };
    if (localAt > remoteAt) return { winner: 'local', localAt: localAt, remoteAt: remoteAt };
    return { winner: 'equal', localAt: localAt, remoteAt: remoteAt };
  }

  function buildMultipartBody(metadata, jsonText, boundary) {
    var b = boundary || 'yyp_sync_boundary';
    var metaStr = typeof metadata === 'string' ? metadata : JSON.stringify(metadata || {});
    var dataStr = typeof jsonText === 'string' ? jsonText : JSON.stringify(jsonText || {});
    return '--' + b + '\r\n' +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      metaStr + '\r\n' +
      '--' + b + '\r\n' +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      dataStr + '\r\n' +
      '--' + b + '--';
  }

  function applyImportedState(stateObj, updatedAt) {
    if (!window.C || !C.store) return;
    var jsonStr = typeof stateObj === 'string' ? stateObj : JSON.stringify(stateObj);
    var prev = suppressAutoPush;
    suppressAutoPush = true;
    try {
      C.store.importJSON(jsonStr);
      if (updatedAt && C.store.state) {
        C.store.state._syncAt = updatedAt;
        C.store.save();
      }
    } finally {
      suppressAutoPush = prev;
    }

    var st = (C.store.state && C.store.state.settings) || {};
    var validThemes = ['meadow', 'blush', 'summit', 'pastel', 'stationery'];
    if (st.theme && validThemes.indexOf(st.theme) >= 0) {
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.setAttribute('data-theme', st.theme);
      }
      if (window.App && App.P) App.P.theme = st.theme;
    }
    if (window.App && typeof App.refreshShell === 'function') {
      try { App.refreshShell(); } catch (e) { }
    }
    rerenderApp();
  }

  function rerenderApp() {
    if (!window.App) return;
    if (typeof App.renderNotesStandalone === 'function' && !document.getElementById('main')) {
      try { App.renderNotesStandalone(); } catch (e) { }
    } else if (typeof App.render === 'function' && document.getElementById('main')) {
      try { App.render(); } catch (e) { }
    } else if (typeof App.renderNotesStandalone === 'function') {
      try { App.renderNotesStandalone(); } catch (e) { }
    }
  }

  function loadGsiScript() {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) {
      return Promise.resolve();
    }
    if (gsiPromise) return gsiPromise;
    gsiPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = function () {
        if (window.google && window.google.accounts && window.google.accounts.oauth2) resolve();
        else { gsiPromise = null; reject(new Error('Google Identity Services did not initialize.')); }
      };
      s.onerror = function () {
        gsiPromise = null;
        reject(new Error('Could not load Google Sign-In. Check your internet connection.'));
      };
      document.head.appendChild(s);
    });
    return gsiPromise;
  }

  function fetchUserInfo(tok) {
    return fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: 'Bearer ' + tok }
    }).then(function (res) {
      if (!res.ok) return null;
      return res.json();
    }).then(function (u) {
      if (!u) return null;
      return {
        name: u.name || u.given_name || '',
        email: u.email || '',
        picture: u.picture || ''
      };
    }).catch(function () { return null; });
  }

  function findRemoteFile(tok) {
    var q = encodeURIComponent("name='" + DRIVE_FILE_NAME + "' and trashed=false");
    var url = 'https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=' + q + '&fields=files(id,name,modifiedTime)';
    return fetch(url, {
      headers: { Authorization: 'Bearer ' + tok }
    }).then(function (res) {
      if (!res.ok) throw new Error('Drive list failed (' + res.status + ')');
      return res.json();
    }).then(function (data) {
      var files = (data && Array.isArray(data.files)) ? data.files : [];
      return files.length ? files[0] : null;
    });
  }

  function downloadRemoteFile(tok, fileId) {
    var url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media';
    return fetch(url, {
      headers: { Authorization: 'Bearer ' + tok }
    }).then(function (res) {
      if (!res.ok) throw new Error('Drive download failed (' + res.status + ')');
      return res.json();
    });
  }

  function uploadPayload(tok, fileId, payloadObj) {
    var boundary = 'yyp_sync_' + Date.now().toString(36);
    var isPatch = !!fileId;
    var metadata = isPatch
      ? { name: DRIVE_FILE_NAME, mimeType: 'application/json' }
      : { name: DRIVE_FILE_NAME, parents: ['appDataFolder'], mimeType: 'application/json' };
    var body = buildMultipartBody(metadata, JSON.stringify(payloadObj), boundary);
    var url = isPatch
      ? 'https://www.googleapis.com/upload/drive/v3/files/' + encodeURIComponent(fileId) + '?uploadType=multipart&fields=id,modifiedTime'
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime';
    return fetch(url, {
      method: isPatch ? 'PATCH' : 'POST',
      headers: {
        Authorization: 'Bearer ' + tok,
        'Content-Type': 'multipart/related; boundary=' + boundary
      },
      body: body
    }).then(function (res) {
      if (isPatch && res.status === 404) {
        return uploadPayload(tok, '', payloadObj);
      }
      if (!res.ok) throw new Error('Drive upload failed (' + res.status + ')');
      return res.json();
    });
  }

  function push(opts) {
    opts = opts || {};
    var tok = getToken();
    if (!tok) {
      if (!opts.quiet) toast('Sign in with Google to push changes');
      return Promise.resolve({ ok: false, reason: 'signed-out' });
    }
    var meta = loadMeta();
    syncState = 'syncing';
    meta.lastError = '';
    saveMeta(meta);
    refreshBadges();

    var state = (window.C && C.store && C.store.state) ? C.store.state : { v: 1, days: {} };
    var updatedAt = state._syncAt || Date.now();
    var payload = { v: 1, updatedAt: updatedAt, state: state };

    return uploadPayload(tok, meta.fileId, payload).then(function (res) {
      var fresh = loadMeta();
      if (res && res.id) fresh.fileId = res.id;
      fresh.lastSyncAt = new Date().toISOString();
      fresh.lastError = '';
      saveMeta(fresh);
      syncState = 'synced';
      refreshBadges();
      refreshModalIfOpen();
      if (!opts.quiet) toast('Synced to Google Drive');
      return { ok: true, action: 'pushed', fileId: fresh.fileId };
    }).catch(function (err) {
      var fresh = loadMeta();
      fresh.lastError = (err && err.message) ? err.message : 'Push failed';
      saveMeta(fresh);
      syncState = 'error';
      refreshBadges();
      refreshModalIfOpen();
      if (!opts.quiet) toast('Sync push failed: ' + fresh.lastError);
      return { ok: false, error: fresh.lastError };
    });
  }

  function syncNow(opts) {
    opts = opts || {};
    if (inFlightSync) return inFlightSync;
    var tok = getToken();
    if (!tok) {
      if (!opts.quiet) toast('Sign in with Google to sync');
      return Promise.resolve({ ok: false, reason: 'signed-out' });
    }
    if (opts.force === 'push') {
      inFlightSync = push(opts).finally(function () { inFlightSync = null; });
      return inFlightSync;
    }

    var meta = loadMeta();
    syncState = 'syncing';
    meta.lastError = '';
    saveMeta(meta);
    refreshBadges();
    refreshModalIfOpen();

    inFlightSync = findRemoteFile(tok).then(function (file) {
      if (!file || !file.id) {
        if (opts.force === 'pull') {
          var m0 = loadMeta();
          m0.lastError = '';
          saveMeta(m0);
          syncState = 'synced';
          refreshBadges();
          refreshModalIfOpen();
          if (!opts.quiet) toast('No cloud backup found on Drive yet');
          return { ok: true, action: 'none' };
        }
        return push(opts);
      }
      var m1 = loadMeta();
      m1.fileId = file.id;
      saveMeta(m1);

      return downloadRemoteFile(tok, file.id).then(function (remotePayload) {
        var localState = (window.C && C.store && C.store.state) ? C.store.state : { v: 1, days: {} };
        var localPayload = { v: 1, updatedAt: localState._syncAt || 0, state: localState };
        var decision = resolveConflict(localPayload, remotePayload);

        if (opts.force === 'pull' || decision.winner === 'remote') {
          if (remotePayload && remotePayload.state && typeof remotePayload.state === 'object' && remotePayload.state.days) {
            if (window.C && C.store && typeof C.store.exportJSON === 'function') {
              saveSafety(C.store.exportJSON());
            }
            applyImportedState(remotePayload.state, remotePayload.updatedAt || Date.now());
          }
          var m2 = loadMeta();
          m2.lastSyncAt = new Date().toISOString();
          m2.lastError = '';
          saveMeta(m2);
          syncState = 'synced';
          refreshBadges();
          refreshModalIfOpen();
          if (!opts.quiet) toast('Pulled latest planner from Google Drive');
          return { ok: true, action: 'pulled' };
        }

        if (decision.winner === 'local') {
          return push(opts);
        }

        var m3 = loadMeta();
        m3.lastSyncAt = new Date().toISOString();
        m3.lastError = '';
        saveMeta(m3);
        syncState = 'synced';
        refreshBadges();
        refreshModalIfOpen();
        if (!opts.quiet) toast('Already up to date');
        return { ok: true, action: 'equal' };
      });
    }).catch(function (err) {
      var mErr = loadMeta();
      mErr.lastError = (err && err.message) ? err.message : 'Sync failed';
      saveMeta(mErr);
      syncState = 'error';
      refreshBadges();
      refreshModalIfOpen();
      if (!opts.quiet) toast('Sync failed: ' + mErr.lastError);
      return { ok: false, error: mErr.lastError };
    }).finally(function () {
      inFlightSync = null;
    });

    return inFlightSync;
  }

  function signIn(opts) {
    opts = opts || {};
    if (isFileProtocol()) {
      toast('Run "node tools/serve.js" and open http://localhost:8080 for Google Sign-In');
      openModal();
      return Promise.resolve({ ok: false, reason: 'file-protocol' });
    }
    var clientId = getClientId();
    if (!clientId) {
      toast('Enter your Google OAuth Client ID first');
      openModal();
      setTimeout(function () {
        var inp = document.getElementById('cs-client-id');
        if (inp) inp.focus();
      }, 80);
      return Promise.resolve({ ok: false, reason: 'no-client-id' });
    }

    var cfg = loadCfg();
    var scopes = BASE_SCOPES.slice();
    if (cfg.includeCalendar) scopes.push(CAL_SCOPE);
    var scopeStr = scopes.join(' ');

    syncState = 'syncing';
    refreshBadges();
    refreshModalIfOpen();

    return loadGsiScript().then(function () {
      return new Promise(function (resolve) {
        var tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: scopeStr,
          callback: function (resp) {
            if (!resp || !resp.access_token) {
              var errMsg = (resp && (resp.error_description || resp.error)) || 'Sign-in was cancelled.';
              var mFail = loadMeta();
              mFail.lastError = errMsg;
              saveMeta(mFail);
              syncState = 'error';
              refreshBadges();
              refreshModalIfOpen();
              toast(errMsg);
              resolve({ ok: false, error: errMsg });
              return;
            }
            accessToken = resp.access_token;
            tokenExpiresAt = Date.now() + Math.max(60, (+resp.expires_in || 3600) - 60) * 1000;
            grantedScopes = resp.scope || scopeStr;

            fetchUserInfo(accessToken).then(function (user) {
              var mOk = loadMeta();
              if (user) mOk.user = user;
              mOk.lastError = '';
              saveMeta(mOk);
              refreshBadges();
              rerenderApp();
              refreshModalIfOpen();
              return syncNow({ quiet: !!opts.quiet });
            }).then(function (syncRes) {
              resolve({ ok: true, sync: syncRes });
            });
          }
        });
        tokenClient.requestAccessToken({ prompt: opts.prompt || '' });
      });
    }).catch(function (err) {
      var m = loadMeta();
      m.lastError = (err && err.message) ? err.message : 'Unable to start Google Sign-In.';
      saveMeta(m);
      syncState = 'error';
      refreshBadges();
      refreshModalIfOpen();
      toast(m.lastError);
      return { ok: false, error: m.lastError };
    });
  }

  function signOut() {
    clearTimeout(pushTimer);
    pushTimer = null;
    var tok = accessToken;
    accessToken = null;
    tokenExpiresAt = 0;
    grantedScopes = '';
    syncState = 'local';

    if (tok && window.google && window.google.accounts && window.google.accounts.oauth2 &&
        typeof window.google.accounts.oauth2.revoke === 'function') {
      try { window.google.accounts.oauth2.revoke(tok, function () { }); } catch (e) { }
    }

    var meta = loadMeta();
    meta.user = null;
    meta.lastError = '';
    saveMeta(meta);

    refreshBadges();
    rerenderApp();
    refreshModalIfOpen();
    toast('Signed out of Google Sync');
  }

  function restoreSafetyCopy() {
    var safety = loadSafety();
    if (!safety || !safety.data) {
      toast('No pre-sync safety copy available');
      return false;
    }
    try {
      applyImportedState(safety.data, Date.now());
      refreshBadges();
      refreshModalIfOpen();
      toast('Restored pre-sync safety copy');
      return true;
    } catch (e) {
      toast('Could not restore safety copy');
      return false;
    }
  }

  function scheduleDebouncedPush() {
    var cfg = loadCfg();
    if (!cfg.autoSync || !getToken()) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () {
      pushTimer = null;
      if (getToken() && loadCfg().autoSync) {
        push({ quiet: true });
      }
    }, 2500);
  }

  function formatTime(iso) {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return String(iso);
    }
  }

  function googleIconSvg() {
    return '<svg class="cs-g-ic" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/>' +
      '<path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/>' +
      '<path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/>' +
      '<path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/>' +
    '</svg>';
  }

  function avatarHtml(user) {
    if (user && user.picture) {
      return '<img class="cs-avatar" src="' + esc(user.picture) + '" alt="" referrerpolicy="no-referrer">';
    }
    var ch = ((user && (user.name || user.email)) || 'G').trim().charAt(0).toUpperCase() || 'G';
    return '<span class="cs-avatar cs-avatar-init" aria-hidden="true">' + esc(ch) + '</span>';
  }

  function stateLabel(st) {
    if (st === 'syncing') return 'Syncing…';
    if (st === 'synced') return 'Synced';
    if (st === 'error') return 'Error';
    return 'Local';
  }

  function pillHtml(compact) {
    var st = getStatus();
    var cls = 'cs-pill' + (compact ? ' is-compact' : '') + (st.signedIn ? ' is-signed' : '');
    if (!st.signedIn) {
      return '<button type="button" class="' + cls + '" data-act="csOpen" aria-label="Sign in to sync">' +
        googleIconSvg() +
        '<span class="cs-pill-txt">Sign in to sync</span>' +
      '</button>';
    }
    var label = (st.user && (st.user.name || st.user.email)) || 'Google account';
    var sLbl = stateLabel(st.state);
    return '<button type="button" class="' + cls + '" data-act="csOpen" aria-label="Google Cloud Sync: ' + esc(sLbl) + '">' +
      avatarHtml(st.user) +
      '<span class="cs-pill-info">' +
        '<span class="cs-pill-name">' + esc(label) + '</span>' +
        '<span class="cs-pill-sub"><i class="cs-dot is-' + esc(st.state) + '" aria-hidden="true"></i>' + esc(sLbl) + '</span>' +
      '</span>' +
    '</button>';
  }

  function refreshBadges() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    var nodes = document.querySelectorAll('[data-sync-pill]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var compact = el.getAttribute('data-sync-pill') === 'compact';
      el.innerHTML = pillHtml(compact);
    }
  }

  function refreshModalIfOpen() {
    if (typeof document === 'undefined') return;
    var m = document.getElementById('modal');
    if (m && m.classList.contains('open') && m.querySelector('.cs-modal')) {
      openModal();
    }
  }

  function openModal() {
    if (!window.App || typeof App.modal !== 'function') return;
    var st = getStatus();
    var clientId = getClientId();
    var safety = loadSafety();
    var isFile = isFileProtocol();
    var origin = currentOrigin();
    var busy = st.state === 'syncing';
    var blush = typeof App.blush === 'function' && App.blush();

    var fileNotice = isFile
      ? '<div class="cs-notice cs-notice-warn" role="alert">' +
          '<b>Local server required for Google Sign-In</b>' +
          '<p>You opened this planner via <code>file://</code>. Run <code>node tools/serve.js</code> and open <code>http://localhost:8080</code> (or host on HTTPS) to sign in with Google.</p>' +
        '</div>'
      : '';

    var accountBlock = st.signedIn
      ? '<div class="cs-account">' +
          '<div class="cs-account-row">' +
            avatarHtml(st.user) +
            '<div class="cs-account-meta">' +
              '<b>' + esc((st.user && st.user.name) || 'Signed in with Google') + '</b>' +
              (st.user && st.user.email ? '<span>' + esc(st.user.email) + '</span>' : '') +
              '<span class="cs-status-line"><i class="cs-dot is-' + esc(st.state) + '" aria-hidden="true"></i>' + esc(stateLabel(st.state)) + (st.lastSyncAt ? ' · ' + esc(formatTime(st.lastSyncAt)) : '') + '</span>' +
            '</div>' +
          '</div>' +
          (st.lastError ? '<p class="cs-err" role="alert">' + esc(st.lastError) + '</p>' : '') +
          '<div class="cs-act-row">' +
            '<button type="button" class="btn btn-soft" data-act="csSyncNow"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Syncing…' : 'Sync now') + '</button>' +
            '<button type="button" class="cs-btn-sec" data-act="csPull"' + (busy ? ' disabled' : '') + '>Pull from Drive</button>' +
            '<button type="button" class="cs-btn-sec" data-act="csPush"' + (busy ? ' disabled' : '') + '>Push to Drive</button>' +
            '<button type="button" class="cs-btn-quiet" data-act="csSignOut"' + (busy ? ' disabled' : '') + '>Sign out</button>' +
          '</div>' +
        '</div>'
      : '<div class="cs-account is-signed-out">' +
          '<p class="cs-intro">Sign in with Google to auto-sync your planner, tasks, schedule, and Apple Pencil notes privately via your own Google Drive AppData folder.</p>' +
          (st.lastError ? '<p class="cs-err" role="alert">' + esc(st.lastError) + '</p>' : '') +
          '<button type="button" class="btn btn-soft cs-signin-btn" data-act="csSignIn"' + (busy ? ' disabled' : '') + '>' +
            googleIconSvg() + '<span>' + (busy ? 'Signing in…' : 'Sign in with Google') + '</span>' +
          '</button>' +
        '</div>';

    var togglesBlock =
      '<div class="cs-toggles">' +
        '<label class="cs-toggle">' +
          '<input type="checkbox" data-in="csToggleAuto"' + (st.autoSync ? ' checked' : '') + '>' +
          '<span><b>Auto-sync changes</b><small>Quietly pushes edits after 2.5s and pulls updates when you return.</small></span>' +
        '</label>' +
        '<label class="cs-toggle">' +
          '<input type="checkbox" data-in="csToggleCal"' + (st.includeCalendar ? ' checked' : '') + '>' +
          '<span><b>Share sign-in with Google Calendar</b><small>Lets Schedule reuse this sign-in for two-way Calendar sync.</small></span>' +
        '</label>' +
      '</div>';

    var safetyBlock = safety
      ? '<div class="cs-safety">' +
          '<div><b>Pre-sync safety copy</b><small>Saved ' + esc(formatTime(safety.at)) + ' before pulling from Drive.</small></div>' +
          '<button type="button" class="cs-btn-sec" data-act="csRestoreSafety">Restore copy</button>' +
        '</div>'
      : '';

    var cfgBlock =
      '<div class="cs-cfg">' +
        '<label class="cs-field" for="cs-client-id">Google OAuth Client ID</label>' +
        '<div class="cs-cid-row">' +
          '<input type="text" id="cs-client-id" value="' + esc(clientId) + '" placeholder="1234567890-abc.apps.googleusercontent.com" data-enter="csSaveCfg">' +
          '<button type="button" class="cs-btn-sec" data-act="csSaveCfg">Save</button>' +
        '</div>' +
        '<details class="cs-guide">' +
          '<summary>4-step Google Cloud Console setup guide</summary>' +
          '<ol>' +
            '<li>Open <b>Google Cloud Console</b>, create or select a project, and enable <b>Google Drive API</b> and <b>Google Calendar API</b>.</li>' +
            '<li>Go to <b>APIs &amp; Services → OAuth consent screen</b>, pick External, and add your Google email as a <b>Test user</b>.</li>' +
            '<li>Go to <b>Credentials → Create Credentials → OAuth client ID</b> (Web application) and add Authorized JavaScript origin: ' +
              '<span class="cs-origin-wrap"><code id="cs-origin-code">' + esc(origin) + '</code><button type="button" class="cs-copy-btn" data-act="csCopyOrigin">Copy</button></span></li>' +
            '<li>Paste the Web Client ID above, click <b>Save</b>, then click <b>Sign in with Google</b>.</li>' +
          '</ol>' +
        '</details>' +
      '</div>';

    var html = '<div class="cs-modal">' +
      '<div class="cs-m-head">' +
        '<h2 class="cs-m-title">' + (blush ? 'google cloud sync' : 'Google Cloud Sync') + '</h2>' +
        '<span class="cs-badge is-' + esc(st.state) + '"><i class="cs-dot is-' + esc(st.state) + '" aria-hidden="true"></i>' + esc(stateLabel(st.state)) + '</span>' +
      '</div>' +
      fileNotice +
      accountBlock +
      togglesBlock +
      safetyBlock +
      cfgBlock +
    '</div>';

    App.modal(html);
  }

  function registerActions() {
    if (actionsBound || !window.App || !App.act) return;
    actionsBound = true;

    App.act.csOpen = function () { openModal(); };
    App.act.csSignIn = function () { signIn(); };
    App.act.csSignOut = function () { signOut(); };
    App.act.csSyncNow = function () { syncNow(); };
    App.act.csPull = function () { syncNow({ force: 'pull' }); };
    App.act.csPush = function () { syncNow({ force: 'push' }); };
    App.act.csSaveCfg = function () {
      var inp = document.getElementById('cs-client-id');
      var val = inp ? inp.value : '';
      saveClientId(val);
      toast(val.trim() ? 'Client ID saved' : 'Client ID cleared');
    };
    App.act.csToggleAuto = function (el) {
      var cfg = loadCfg();
      cfg.autoSync = !!(el && el.checked);
      saveCfg(cfg);
      toast(cfg.autoSync ? 'Auto-sync enabled' : 'Auto-sync paused');
    };
    App.act.csToggleCal = function (el) {
      var cfg = loadCfg();
      cfg.includeCalendar = !!(el && el.checked);
      saveCfg(cfg);
      toast(cfg.includeCalendar ? 'Calendar scope will be shared on sign-in' : 'Calendar scope excluded');
    };
    App.act.csRestoreSafety = function () { restoreSafetyCopy(); };
    App.act.csCopyOrigin = function () {
      var origin = currentOrigin();
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(origin).then(function () {
          toast('Copied ' + origin);
        }).catch(function () {
          toast('Origin: ' + origin);
        });
      } else {
        toast('Origin: ' + origin);
      }
    };
  }

  function init() {
    registerActions();

    if (!saveWrapped && window.C && C.store && typeof C.store.save === 'function') {
      saveWrapped = true;
      var origSave = C.store.save;
      C.store.save = function () {
        if (!suppressAutoPush && C.store.state) {
          C.store.state._syncAt = Date.now();
        }
        var res = origSave.apply(C.store, arguments);
        if (!suppressAutoPush) {
          scheduleDebouncedPush();
        }
        return res;
      };
    }

    if (!listenersBound && typeof document !== 'undefined' && typeof window !== 'undefined') {
      listenersBound = true;
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') {
          lastHiddenAt = Date.now();
        } else if (document.visibilityState === 'visible') {
          if (lastHiddenAt && (Date.now() - lastHiddenAt) > 30000 && getToken() && loadCfg().autoSync) {
            syncNow({ quiet: true });
          }
        }
      });
      window.addEventListener('online', function () {
        if (getToken() && loadCfg().autoSync) {
          syncNow({ quiet: true });
        }
      });
    }

    refreshBadges();
  }

  window.CloudSync = {
    init: init,
    getClientId: getClientId,
    saveClientId: saveClientId,
    getToken: getToken,
    hasCalendarScope: hasCalendarScope,
    getStatus: getStatus,
    signIn: signIn,
    signOut: signOut,
    syncNow: syncNow,
    push: push,
    resolveConflict: resolveConflict,
    buildMultipartBody: buildMultipartBody,
    restoreSafetyCopy: restoreSafetyCopy,
    pillHtml: pillHtml,
    refreshBadges: refreshBadges,
    openModal: openModal
  };

  registerActions();
})();
