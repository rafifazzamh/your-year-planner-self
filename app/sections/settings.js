/* Settings and backup (screen id: settings), plus the first-run welcome.
   Saved: theme in the store's "settings.theme" (read by main.js at start); this section's own bits in "s_settings"
   ({ lastBackup }); the welcome flag in localStorage "yyp.welcomed"; a safety copy before a reset or restore in "yyp.undo". */
(function () {
  var esc = C.esc, I = Icons.get, A = App;
  var UNDO = 'yyp.undo', WELCOMED = 'yyp.welcomed';
  function own() { return C.store.obj('s_settings'); }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { } return null; }
  function theme() { return (A.P && A.P.theme) || 'meadow'; }
  function niceDate(iso) { if (!iso) return ''; var d = C.parse(iso.slice(0, 10)), n = C.diffDays(d, C.today()); return n === 0 ? 'today' : n === 1 ? 'yesterday' : n < 7 ? n + ' days ago' : C.short(d) + (d.getFullYear() !== C.today().getFullYear() ? ' ' + d.getFullYear() : ''); }
  function niceSyncTime(v) {
    if (!v) return 'Not synced yet';
    var d = new Date(v);
    if (isNaN(d.getTime())) return '';
    var diff = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
    if (diff < 45) return 'Just now';
    if (diff < 3600) return Math.round(diff / 60) + ' min ago';
    var hm = d.toLocaleTimeString ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    return niceDate(C.iso(d)) + (hm ? ' at ' + hm : '');
  }
  function renderSyncCard() {
    if (!window.CloudSync || typeof CloudSync.getStatus !== 'function') return null;
    var st = CloudSync.getStatus() || {};
    var gSvg = '<svg class="st-g-ic" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>';
    if (!st.signedIn) {
      return {
        title: A.T('Multi-device sync'), span: 12, leaf: 'L', cls: 'st-sync',
        aside: '<span class="st-sync-badge st-sync-local"><i aria-hidden="true"></i>Local only</span>',
        body: '<div class="st-sync-in"><p class="st-sync-lead">Sign in with Google to auto-sync your planner, tasks, schedule, and Apple Pencil notes privately through your own Google Drive across Mac, iPad, and iPhone.</p>' +
          '<div class="btn-row st-sync-btns"><button class="btn btn-soft st-main" data-act="csSignIn">' + gSvg + 'Sign in with Google</button>' +
          '<button class="btn btn-soft st-quiet" data-act="csOpen">' + I('sliders') + 'Setup / Settings</button></div></div>'
      };
    }
    var u = st.user || {}, name = u.name || u.email || 'Google account', email = u.email || '';
    var init = esc((name || '?').charAt(0).toUpperCase());
    var av = u.picture
      ? '<img class="st-sync-av" src="' + esc(u.picture) + '" alt="" referrerpolicy="no-referrer">'
      : '<span class="st-sync-av st-sync-av-init" aria-hidden="true">' + init + '</span>';
    var state = st.state || 'synced';
    var badgeTxt = state === 'syncing' ? 'Syncing…' : state === 'error' ? 'Error' : state === 'synced' ? 'Synced' : 'Local';
    var meta = st.lastError && state === 'error'
      ? '<span class="st-sync-err">' + esc(st.lastError) + '</span>'
      : '<span>' + I('clock') + 'Last sync: ' + esc(niceSyncTime(st.lastSyncAt)) + '</span>';
    return {
      title: A.T('Multi-device sync'), span: 12, leaf: 'L', cls: 'st-sync',
      aside: '<span class="st-sync-badge st-sync-' + esc(state) + '"><i aria-hidden="true"></i>' + badgeTxt + '</span>',
      body: '<div class="st-sync-signed"><div class="st-sync-who">' + av +
        '<div class="st-sync-id"><b>' + esc(name) + '</b>' + (email && email !== name ? '<small>' + esc(email) + '</small>' : '') +
        '<div class="st-sync-meta">' + meta + '</div></div></div>' +
        '<div class="btn-row st-sync-btns"><button class="btn btn-soft st-main" data-act="csSyncNow">' + I('restore') + 'Sync now</button>' +
        '<button class="btn btn-soft st-quiet" data-act="csOpen">' + I('sliders') + 'Sync settings</button>' +
        (st.hasSafety ? '<button class="btn btn-soft st-quiet" data-act="csRestoreSafety">' + I('undo') + 'Undo last sync</button>' : '') +
        '<button class="btn btn-quiet st-sync-out" data-act="csSignOut">Sign out</button></div></div>'
    };
  }

  // ---------- live previews of the three themes ----------
  var PREVIEW = {
    meadow: '<svg viewBox="0 0 320 200" aria-hidden="true"><rect width="320" height="200" fill="#F1F3EC"/><rect width="70" height="200" fill="#F7F8F3"/><text x="12" y="26" font-family="Fraunces, Georgia, serif" font-size="17" fill="#2C3A31">2027</text>' +
      [44, 58, 72, 86, 100, 114].map(function (y, i) { return '<rect x="12" y="' + y + '" width="' + (36 + (i * 7) % 14) + '" height="5" rx="2.5" fill="' + (i ? '#D5DBD3' : '#FFFFFF') + '"/>'; }).join('') +
      '<defs><linearGradient id="pvm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#A8CBEA"/><stop offset="1" stop-color="#DCEBF3"/></linearGradient></defs>' +
      '<rect x="80" y="10" width="230" height="92" rx="12" fill="url(#pvm)"/><circle cx="282" cy="30" r="11" fill="#FBEFB4"/><path d="M80 78 q50 -22 110 -6 t120 -8 V90 a12 12 0 0 1 -12 12 H92 a12 12 0 0 1 -12 -12z" fill="#9DC69A"/><path d="M80 86 q60 -14 120 0 t110 -2 V90 a12 12 0 0 1 -12 12 H92 a12 12 0 0 1 -12 -12z" fill="#78B06E"/>' +
      '<path d="M228 64 l9 -8 9 8 v10 h-18z" fill="#FFF"/><path d="M226 64 l11 -10 11 10" fill="none" stroke="#D9675A" stroke-width="3"/><text x="94" y="40" font-family="Fraunces, Georgia, serif" font-size="16" fill="#26352B">Good morning</text>' +
      '<rect x="80" y="110" width="150" height="80" rx="12" fill="#FFF"/><rect x="238" y="110" width="72" height="80" rx="12" fill="#E1ECF7"/>' +
      [0, 1, 2].map(function (i) { return '<rect x="' + (90 + i * 46) + '" y="124" width="40" height="28" rx="8" fill="' + ['#E1EDDD', '#ECE6F7', '#F9E2E7'][i] + '"/><circle cx="' + (118 + i * 46) + '" cy="146" r="4" fill="' + ['#9CCB8C', '#B9A3E6', '#F29EB2'][i] + '"/>'; }).join('') +
      '<rect x="252" y="122" width="16" height="50" rx="3" fill="none" stroke="#A3B9C8" stroke-width="2"/><rect x="254" y="144" width="12" height="26" fill="#74B3DD"/></svg>',
    blush: '<svg viewBox="0 0 320 200" aria-hidden="true"><defs><pattern id="pvb" width="20" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="#F2C4CC"/><rect x="10" width="10" height="10" fill="#FBE8EB"/></pattern></defs><rect width="320" height="200" fill="url(#pvb)"/>' +
      '<rect x="10" y="12" width="58" height="176" rx="3" fill="#FFFCF8"/><text x="16" y="34" font-family="Allura, cursive" font-size="20" fill="#5E1A2C">2027</text>' + [50, 64, 78, 92, 106].map(function (y, i) { return '<rect x="18" y="' + y + '" width="' + (30 + i * 3) + '" height="3" rx="1.5" fill="' + (i ? '#EFD9DE' : '#F2CBD4') + '"/>'; }).join('') +
      '<rect x="78" y="10" width="112" height="180" rx="4" fill="#FFFCF8"/><rect x="196" y="10" width="116" height="180" rx="4" fill="#FFFCF8"/>' +
      [30, 46, 62, 78, 94, 110, 126, 142, 158, 174].map(function (y) { return '<path d="M80 ' + y + ' h108 M198 ' + y + ' h112" stroke="rgba(176,92,112,.14)"/>'; }).join('') +
      [18, 34, 50, 66, 82, 98, 114, 130, 146, 162, 178].map(function (y) { return '<circle cx="193" cy="' + y + '" r="3" fill="#FFF" stroke="#B9A3A8" stroke-width="1.2"/>'; }).join('') +
      '<text x="88" y="52" font-family="Allura, cursive" font-size="30" fill="#5E1A2C">your</text><text x="96" y="86" font-family="Allura, cursive" font-size="34" fill="#5E1A2C">2027</text>' +
      '<g transform="rotate(-6 130 140)"><rect x="96" y="112" width="58" height="54" fill="#FFF" stroke="#EADCDC"/><rect x="101" y="117" width="48" height="36" fill="#F6C9B8"/><path d="M101 145 h48 v8 h-48z" fill="#8FC1D9"/></g><rect x="120" y="108" width="26" height="8" fill="#F2CBD4" opacity=".9" transform="rotate(-8 133 112)"/>' +
      '<text x="208" y="36" font-family="Allura, cursive" font-size="22" fill="#5E1A2C">habits</text>' + [52, 70, 88].map(function (y, i) { return '<rect x="208" y="' + (y - 8) + '" width="10" height="10" fill="none" stroke="#5E1A2C"/>' + (i < 2 ? '<path d="M209 ' + (y - 3) + ' l3 3 6 -7" fill="none" stroke="#5E1A2C" stroke-width="1.5"/>' : '') + '<rect x="224" y="' + (y - 5) + '" width="' + (50 - i * 8) + '" height="4" rx="2" fill="#E7C3CC"/>'; }).join('') +
      '<text x="208" y="122" font-family="Allura, cursive" font-size="22" fill="#5E1A2C">drink water</text><rect x="210" y="132" width="16" height="34" rx="2" fill="none" stroke="#8E4459" stroke-width="1.5"/><rect x="212" y="148" width="12" height="16" fill="#D98A9E"/><rect x="236" y="146" width="44" height="14" rx="2" fill="#6E1F35"/></svg>',
    summit: '<svg viewBox="0 0 320 200" aria-hidden="true"><rect width="320" height="200" fill="#18222D"/><rect width="70" height="200" fill="#1B2631"/><text x="12" y="26" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="17" fill="#EDE5D6">2027</text>' +
      [44, 58, 72, 86, 100, 114].map(function (y, i) { return '<rect x="12" y="' + y + '" width="' + (36 + (i * 7) % 14) + '" height="5" rx="2.5" fill="' + (i ? '#2E3B48' : '#E07A3F') + '"/>'; }).join('') +
      '<defs><linearGradient id="pvs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6E97C2"/><stop offset="1" stop-color="#B7CCE0"/></linearGradient></defs>' +
      '<rect x="80" y="10" width="230" height="92" rx="10" fill="url(#pvs)"/><circle cx="292" cy="26" r="8" fill="#FBF3D9"/><path d="M80 80 L130 44 L160 62 L210 26 L250 54 L280 38 L310 58 V92 a10 10 0 0 1 -10 10 H90 a10 10 0 0 1 -10 -10z" fill="#5D7491"/><path d="M205 30 l5 -4 5 4 -5 3z M276 41 l4 -3 4 3z" fill="#FFF"/>' +
      '<path d="M80 88 L100 74 L110 82 L130 70 L150 84 L170 72 L190 86 L220 74 L250 86 L280 76 L310 86 V92 a10 10 0 0 1 -10 10 H90 a10 10 0 0 1 -10 -10z" fill="#2F5446"/><path d="M210 26 v-12 l8 3 -8 3" fill="#E07A3F" stroke="#E07A3F"/>' +
      '<path d="M190 70 q8 -14 14 -30" stroke="#F6CF62" stroke-dasharray="2 3" fill="none"/><text x="94" y="40" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="15" fill="#FFF">Good morning</text>' +
      '<rect x="80" y="110" width="150" height="80" rx="10" fill="#212E3B" stroke="rgba(237,229,214,.1)"/><rect x="238" y="110" width="72" height="80" rx="10" fill="#EDE4D1"/>' +
      [0, 1, 2].map(function (i) { return '<rect x="' + (90 + i * 46) + '" y="124" width="40" height="28" rx="6" fill="' + ['#22392F', '#2B2D44', '#3A2A23'][i] + '"/><rect x="' + (114 + i * 46) + '" y="136" width="6" height="11" rx="2" fill="' + (i < 2 ? '#F6CF62' : '#55626C') + '"/>'; }).join('') +
      '<path d="M246 130 h50 M246 142 h40 M246 154 h46" stroke="#1F2A36" stroke-width="3" stroke-linecap="round" opacity=".5"/><circle cx="250" cy="174" r="6" fill="#E07A3F"/></svg>',
    pastel: '<svg viewBox="0 0 320 200" aria-hidden="true"><rect width="320" height="200" fill="#FDF9F4"/>' +
      '<circle cx="110" cy="30" r="70" fill="#FCE4EC" opacity=".55"/><circle cx="275" cy="165" r="75" fill="#EFE6FB" opacity=".6"/><circle cx="250" cy="24" r="55" fill="#E2EFFB" opacity=".55"/>' +
      '<rect width="70" height="200" fill="#FFFDFB" opacity=".92"/><text x="12" y="26" font-family="Fraunces, Georgia, serif" font-size="17" fill="#3E3342">2027</text>' +
      [44, 58, 72, 86, 100, 114].map(function (y, i) { return '<rect x="12" y="' + y + '" width="' + (36 + (i * 7) % 14) + '" height="5" rx="2.5" fill="' + (i ? '#E7DCE6' : '#FCE3EC') + '"/>'; }).join('') +
      '<defs><linearGradient id="pvp" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FCE4EC"/><stop offset="0.52" stop-color="#EFE7FB"/><stop offset="1" stop-color="#E2EFFB"/></linearGradient></defs>' +
      '<rect x="80" y="10" width="230" height="92" rx="16" fill="url(#pvp)"/><circle cx="280" cy="30" r="12" fill="#FBF1D2"/>' +
      '<path d="M80 80 q50 -20 110 -6 t120 -6 V86 a16 16 0 0 1 -16 16 H96 a16 16 0 0 1 -16 -16z" fill="#E2F1DF"/>' +
      '<circle cx="222" cy="70" r="9" fill="#FFF" opacity=".88"/><circle cx="234" cy="68" r="11" fill="#FFF" opacity=".9"/><circle cx="247" cy="71" r="8" fill="#FFF" opacity=".88"/>' +
      '<text x="94" y="40" font-family="Fraunces, Georgia, serif" font-size="16" fill="#3E3342">Good morning</text>' +
      '<rect x="80" y="110" width="150" height="80" rx="16" fill="#FFFFFF" opacity=".92"/><rect x="238" y="110" width="72" height="80" rx="16" fill="#E2EFFB"/>' +
      [0, 1, 2].map(function (i) { return '<rect x="' + (90 + i * 46) + '" y="124" width="40" height="28" rx="10" fill="' + ['#FCE3EC', '#EFE7FB', '#E2F1DF'][i] + '"/><circle cx="' + (118 + i * 46) + '" cy="146" r="4.5" fill="' + ['#D16B8F', '#8A6EC7', '#629A6D'][i] + '"/>'; }).join('') +
      '<rect x="254" y="122" width="16" height="50" rx="4" fill="none" stroke="#99B9D9" stroke-width="2"/><rect x="256" y="144" width="12" height="26" rx="2" fill="#8BBCEB"/></svg>',
    stationery: '<svg viewBox="0 0 320 200" aria-hidden="true"><defs><pattern id="pvst" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="24" height="24" fill="#FDF5EE"/><rect width="12" height="12" fill="#FAE6EC" opacity=".75"/><rect x="12" y="12" width="12" height="12" fill="#FBF2D8" opacity=".75"/></pattern><pattern id="pvdot" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="6" cy="6" r=".8" fill="#C9B2BC" opacity=".5"/></pattern></defs><rect width="320" height="200" fill="url(#pvst)"/>' +
      '<rect x="8" y="10" width="60" height="180" rx="8" fill="#FFFDF8" stroke="#E8D6DD"/><text x="16" y="32" font-family="Fraunces, Georgia, serif" font-size="16" fill="#4A3B42">2027</text>' +
      [48, 62, 76, 90, 104].map(function (y, i) { return '<rect x="16" y="' + y + '" width="' + (34 + (i * 5) % 10) + '" height="5" rx="2.5" fill="' + (i ? '#ECE0E4' : '#FCE3EC') + '"/>'; }).join('') +
      '<rect x="78" y="10" width="232" height="180" rx="12" fill="#FFFDF8" stroke="#E8D6DD"/><rect x="78" y="10" width="232" height="180" rx="12" fill="url(#pvdot)"/>' +
      '<rect x="172" y="5" width="44" height="10" rx="2" fill="#E2F1DF" opacity=".9" transform="rotate(-2 194 10)"/>' +
      '<text x="94" y="42" font-family="Fraunces, Georgia, serif" font-size="17" fill="#4A3B42">Good morning</text>' +
      '<rect x="94" y="52" width="84" height="6" rx="3" fill="#FCE3EC"/>' +
      [74, 96, 118].map(function (y, i) { return '<circle cx="102" cy="' + y + '" r="6" fill="' + (i < 2 ? '#D16B8F' : 'none') + '" stroke="#D16B8F" stroke-width="1.4"/><rect x="116" y="' + (y - 3) + '" width="' + (76 - i * 12) + '" height="6" rx="3" fill="' + ['#EFE7FB', '#FDE7DB', '#E2F1DF'][i] + '"/>'; }).join('') +
      '<rect x="218" y="56" width="76" height="84" rx="10" fill="#FBF1D2" opacity=".75" stroke="#EADBC0"/><path d="M230 78 h52 M230 92 h42 M230 106 h48" stroke="#B5873B" stroke-width="2.5" stroke-linecap="round" opacity=".55"/>' +
      '<rect x="94" y="146" width="200" height="30" rx="9" fill="#E2EFFB" opacity=".8"/><circle cx="112" cy="161" r="6" fill="#5F8EC2" opacity=".7"/><rect x="126" y="158" width="96" height="6" rx="3" fill="#5F8EC2" opacity=".35"/></svg>'
  };
  var THEMES = [
    ['meadow', 'Meadow', 'Soft and illustrated. A little world whose sky follows the time of day.'],
    ['blush', 'Blush', 'A paper notebook on pink striped fabric, written in burgundy ink.'],
    ['summit', 'Summit', 'Mountains, navy and pine, like an outdoor field journal.'],
    ['pastel', 'Pastel Cloud', 'Warm buttercream, strawberry milk, lavender and soft matcha. Calm and cute.'],
    ['stationery', 'Pastel Diary', 'Warm cream stationery paper on a soft pastel gingham desk, written in cocoa ink.']
  ];

  // little drawing for the backup card, one per theme
  function backupArt() {
    var t = theme();
    if (t === 'blush') return '<svg viewBox="0 0 140 110" class="st-art" aria-hidden="true"><path d="M14 30 h112 v66 h-112z" fill="#FFF6F6" stroke="#B9A3A8"/><path d="M14 30 l56 40 56 -40" fill="none" stroke="#B9A3A8"/><path d="M14 96 l42 -32 M126 96 l-42 -32" stroke="#E7C3CC"/><circle cx="70" cy="70" r="14" fill="#8E2F4C"/><path d="M63 70 c4 -6 10 -6 14 0 c-4 6 -10 6 -14 0z" fill="none" stroke="#E7A1B3" stroke-width="1.4"/><path d="M96 20 c4 -10 16 -10 18 2" fill="none" stroke="#6B8A5E"/><circle cx="114" cy="22" r="4" fill="#E7A1B3"/></svg>';
    if (t === 'summit') return '<svg viewBox="0 0 140 110" class="st-art" aria-hidden="true"><path d="M8 100 L46 50 L64 70 L92 30 L132 100z" fill="#2F5446"/><path d="M86 38 l6 -8 6 8z" fill="#EDE5D6"/><rect x="36" y="62" width="60" height="40" rx="6" fill="#B0893F"/><rect x="36" y="62" width="60" height="12" rx="4" fill="#8A6A2F"/><rect x="60" y="70" width="12" height="10" rx="2" fill="#EDE5D6"/><path d="M40 86 h52 M40 94 h52" stroke="#8A6A2F"/><circle cx="114" cy="22" r="8" fill="#F6CF62" opacity=".85"/></svg>';
    return '<svg viewBox="0 0 140 110" class="st-art" aria-hidden="true"><ellipse cx="70" cy="102" rx="54" ry="6" fill="rgba(46,70,52,.1)"/><path d="M38 40 h64 v52 a10 10 0 0 1 -10 10 h-44 a10 10 0 0 1 -10 -10z" fill="#E1ECF7" stroke="#A3B9BC" stroke-width="2"/><rect x="34" y="30" width="72" height="12" rx="4" fill="#CFAE86"/>' +
      '<circle cx="58" cy="70" r="7" fill="#F29EB2"/><circle cx="76" cy="80" r="6" fill="#F2C46A"/><circle cx="84" cy="62" r="6" fill="#B9A3E6"/><circle cx="64" cy="88" r="5" fill="#9CCB8C"/><circle cx="52" cy="84" r="4" fill="#8DB8E6"/><path d="M110 92 c0 -16 6 -24 14 -28 c-2 10 -6 18 -14 28z" fill="#8DBF86"/></svg>';
  }
  function stats() {
    var s = C.store.state || {}, days = s.days || {}, n = 0, ticks = 0, pages = 0, seen = {};
    // stored days, plus (in the demo) the days that are filled in as they are read
    var keys = Object.keys(days), y = A.P.year, d0 = C.parse(y + '-01-01'), t = C.today();
    for (var i = 0; i < 366; i++) { var x = C.addDays(d0, i); if (x > t || x.getFullYear() !== y) break; keys.push(C.iso(x)); }
    keys.forEach(function (k) { if (seen[k]) return; seen[k] = 1; var d = C.store.day(k) || {}, any = false; if (d.h) { var c = Object.keys(d.h).filter(function (h) { return d.h[h]; }).length; ticks += c; if (c) any = true; } if (d.j && String(d.j).trim()) { pages++; any = true; } if (d.mood || d.water || (d.top3 && d.top3.length) || d.grat) any = true; if (any) n++; });
    var L = s.s_learning || {}, B = s.s_library || {}, N = s.s_notes || {}, SC = s.s_schedule || {}, TK = s.s_tasks || {}, TM = s.s_timer || {}, IB = s.s_ibadah || {};
    var noteCount = (N.notes || []).filter(function (x) { return x && !x.deletedAt; }).length;
    var schedCount = Array.isArray(SC.items) ? SC.items.length : 0;
    var taskCount = Array.isArray(TK.items) ? TK.items.length : 0;
    var focusCount = Array.isArray(TM.log) ? TM.log.length : 0;
    var preachN = Array.isArray(IB.preach) ? IB.preach.length : 0;
    return [[n, n === 1 ? 'day with something in it' : 'days with something in them'], [ticks, ticks === 1 ? 'habit tick' : 'habit ticks'], [pages, pages === 1 ? 'journal page' : 'journal pages'], [noteCount, noteCount === 1 ? 'note' : 'notes'], [taskCount, taskCount === 1 ? 'task' : 'tasks'], [schedCount, schedCount === 1 ? 'scheduled event' : 'scheduled events'], [focusCount, focusCount === 1 ? 'focus session' : 'focus sessions'], [preachN, preachN === 1 ? 'kajian note' : 'kajian notes'], [(B.books || []).length, 'books on your shelf'], [(L.log || []).length, 'practice sessions']].filter(function (x, i) { return x[0] || i < 2; });
  }

  // ---------- sidebar & dashboard customization helpers ----------
  function getNavPrefs() {
    if (A.navPrefs) return A.navPrefs();
    var all = A.visible().filter(function (id) { return id !== 'settings' && A.screens[id] && A.screens[id].group !== 'none'; });
    var raw = (C.store.obj('settings').nav) || {};
    var hidden = {};
    if (raw.hidden && typeof raw.hidden === 'object') {
      Object.keys(raw.hidden).forEach(function (k) { if (raw.hidden[k] && k !== 'today' && k !== 'settings') hidden[k] = true; });
    }
    var def = ['today', 'tasks', 'schedule', 'notes', 'habits'];
    var src = Array.isArray(raw.pinned) ? raw.pinned : def;
    var seen = {}, pinned = [];
    src.forEach(function (id) { if (!seen[id] && all.indexOf(id) >= 0 && !hidden[id]) { seen[id] = 1; pinned.push(id); } });
    return { pinned: pinned, hidden: hidden, all: all };
  }
  function getDashPrefs(P) {
    if (A.dashPrefs) return A.dashPrefs(P);
    return { order: [], hidden: {}, items: [] };
  }
  function ensureNav() {
    var st = C.store.obj('settings');
    if (!st.nav || typeof st.nav !== 'object' || !Array.isArray(st.nav.pinned)) {
      var cur = getNavPrefs();
      st.nav = { pinned: cur.pinned.slice(), hidden: Object.assign({}, cur.hidden) };
    }
    if (!st.nav.hidden || typeof st.nav.hidden !== 'object') st.nav.hidden = {};
    return st.nav;
  }
  function ensureDash() {
    var st = C.store.obj('settings');
    if (!st.dashboard || typeof st.dashboard !== 'object') {
      var cur = getDashPrefs(A.P);
      st.dashboard = { order: cur.order.slice(), hidden: Object.assign({}, cur.hidden), spans: Object.assign({}, cur.spans || {}) };
    }
    if (!Array.isArray(st.dashboard.order)) st.dashboard.order = getDashPrefs(A.P).order.slice();
    if (!st.dashboard.hidden || typeof st.dashboard.hidden !== 'object') st.dashboard.hidden = {};
    if (!st.dashboard.spans || typeof st.dashboard.spans !== 'object') st.dashboard.spans = {};
    return st.dashboard;
  }
  function renderNavCard() {
    var prefs = getNavPrefs(), pinned = prefs.pinned, hidden = prefs.hidden || {};
    var others = prefs.all.filter(function (id) { return pinned.indexOf(id) < 0; });
    function row(id, idx, isPinned) {
      var sc = A.screens[id]; if (!sc) return '';
      var label = sc.nav || id, isToday = id === 'today', isHidden = !isToday && !!hidden[id];
      var ordBtns = isPinned
        ? '<button class="st-ord" data-act="stNavMove" data-id="' + esc(id) + '" data-dir="-1" aria-label="Move ' + esc(label) + ' up"' + (idx === 0 ? ' disabled' : '') + '>&#8593;</button>' +
          '<button class="st-ord" data-act="stNavMove" data-id="' + esc(id) + '" data-dir="1" aria-label="Move ' + esc(label) + ' down"' + (idx === pinned.length - 1 ? ' disabled' : '') + '>&#8595;</button>'
        : '';
      var pinBtn = '<button class="st-pin' + (isPinned ? ' on' : '') + '" data-act="stNavPin" data-id="' + esc(id) + '" aria-pressed="' + isPinned + '" aria-label="' + (isPinned ? 'Unpin ' : 'Pin ') + esc(label) + ' from Priority" title="' + (isPinned ? 'Unpin from Priority' : 'Pin to Priority') + '">' + I('star') + '</button>';
      var visCtrl = isToday
        ? '<span class="st-lock">Always visible</span>'
        : '<button class="st-sw" role="switch" aria-checked="' + (!isHidden) + '" data-act="stNavVis" data-id="' + esc(id) + '" aria-label="Show ' + esc(label) + ' in sidebar"><span class="st-sw-track" aria-hidden="true"></span></button>';
      return '<li class="st-row' + (isHidden ? ' is-hidden' : '') + '"><span class="st-row-main">' + I(sc.icon) + '<span class="st-row-text"><b>' + esc(label) + '</b></span></span><span class="st-row-ctrls">' + ordBtns + pinBtn + visCtrl + '</span></li>';
    }
    var pinnedHtml = pinned.length
      ? '<ul class="st-list">' + pinned.map(function (id, i) { return row(id, i, true); }).join('') + '</ul>'
      : '<p class="muted small st-empty-hint">No priority menus pinned. Tap a star below to pin one to the top.</p>';
    var othersHtml = others.length
      ? '<p class="st-sec-h">Other menus</p><ul class="st-list">' + others.map(function (id, i) { return row(id, i, false); }).join('') + '</ul>'
      : '';
    return '<p class="st-sec-h st-sec-first">Priority (top of sidebar)</p>' + pinnedHtml + othersHtml;
  }
  function renderDashCard(P) {
    var dp = getDashPrefs(P), hidden = dp.hidden || {}, byId = {};
    (A.DASHBOARD_CARDS || []).forEach(function (c) { byId[c.id] = c; });
    if (Array.isArray(dp.items)) dp.items.forEach(function (c) { if (c && c.id) byId[c.id] = c; });
    var order = Array.isArray(dp.order) ? dp.order : (Array.isArray(dp.items) ? dp.items.map(function (c) { return c.id; }) : []);
    if (!order.length) return '<p class="muted small st-empty-hint">No dashboard cards available.</p>';
    return '<ul class="st-list">' + order.map(function (id, i) {
      var item = byId[id] || { id: id, label: id, desc: '' };
      var isHidden = !!hidden[id];
      return '<li class="st-row' + (isHidden ? ' is-hidden' : '') + '"><span class="st-row-main"><span class="st-row-text"><b>' + esc(item.label) + '</b>' + (item.desc ? '<small>' + esc(item.desc) + '</small>' : '') + '</span></span>' +
        '<span class="st-row-ctrls">' +
          '<button class="st-ord" data-act="stDashMove" data-id="' + esc(id) + '" data-dir="-1" aria-label="Move ' + esc(item.label) + ' up"' + (i === 0 ? ' disabled' : '') + '>&#8593;</button>' +
          '<button class="st-ord" data-act="stDashMove" data-id="' + esc(id) + '" data-dir="1" aria-label="Move ' + esc(item.label) + ' down"' + (i === order.length - 1 ? ' disabled' : '') + '>&#8595;</button>' +
          '<button class="st-sw" role="switch" aria-checked="' + (!isHidden) + '" data-act="stDashVis" data-id="' + esc(id) + '" aria-label="Show ' + esc(item.label) + ' on Today"><span class="st-sw-track" aria-hidden="true"></span></button>' +
        '</span></li>';
    }).join('') + '</ul>';
  }

  // ---------- render ----------
  A.screen('settings', { nav: 'Settings', title: 'Settings and backup', icon: 'sliders', group: 'none', render: function (P) {
    var t = theme(), o = own(), undo = ls(UNDO);
    var picks = THEMES.map(function (x) {
      var on = t === x[0];
      return '<button class="st-pick st-' + x[0] + (on ? ' on' : '') + '" role="radio" aria-checked="' + on + '" data-act="stTheme" data-t="' + x[0] + '"><span class="st-prev">' + PREVIEW[x[0]] + '</span>' +
        '<span class="st-pick-t"><b>' + x[1] + '</b>' + (on ? '<em>' + I('check') + 'In use</em>' : '<em class="try">Try it</em>') + '</span><small>' + x[2] + '</small></button>';
    }).join('');
    var probs = (A.problems || []).length ? '<div class="note warn"><b>my-planner.js needs a fix:</b><ul>' + A.problems.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul><p>Ask Claude: "fix my planner file".</p></div>' : '';
    var st = stats();
    var cards = [
      { title: A.T('How it looks'), span: 12, leaf: 'L', cls: 'st-look', aside: '<span class="muted small">Changes straight away. Your writing stays put.</span>', body: '<div class="st-picks" role="radiogroup" aria-label="Theme">' + picks + '</div>' + probs },
      { title: A.T('Left sidebar menus'), sub: 'Pin your priority menus to the top of the left sidebar, reorder them, or hide ones you don\'t need.', span: 6, leaf: 'L', id: 'st-customize', cls: 'st-custom st-nav-card',
        aside: '<button class="btn btn-quiet st-reset-btn" data-act="stNavReset">' + I('restore') + 'Reset sidebar</button>',
        body: renderNavCard() },
      { title: A.T('Today dashboard'), sub: 'Choose which cards show on Today and move your top priorities to the front.', span: 6, leaf: 'R', cls: 'st-custom st-dash-card',
        aside: '<button class="btn btn-quiet st-reset-btn" data-act="stDashReset">' + I('restore') + 'Reset dashboard</button>',
        body: renderDashCard(P) }];
    var syncCard = renderSyncCard();
    if (syncCard) cards.push(syncCard);
    cards.push(
      { title: A.T('Your backup'), span: 7, leaf: 'R', cls: 'st-backup', body:
        '<div class="st-bk-in">' + backupArt() + '<div><p class="st-bk-lead">Everything you tick and write lives in this browser, on this computer. Nothing is sent anywhere.</p>' +
        '<ul class="st-stats">' + st.map(function (x) { return '<li><b>' + x[0] + '</b> ' + x[1] + '</li>'; }).join('') + '</ul>' +
        '<p class="st-last">' + I('clock') + (o.lastBackup ? 'Last backup ' + niceDate(o.lastBackup) + '.' : 'No backup yet. It takes a second.') + '</p></div></div>' +
        '<div class="btn-row st-bk-btns"><button class="btn btn-soft st-main" data-act="stExport">' + I('download') + 'Download backup</button>' +
        '<button class="btn btn-soft st-quiet" data-act="stPick">' + I('upload') + 'Restore a backup</button><input type="file" id="st-file" accept=".json,application/json" data-in="stImport" hidden></div>' +
        '<p class="muted small">Tip: download one now and then, or to move your planner to another computer.</p>' },
      { title: A.T('Start fresh'), span: 5, leaf: 'R', cls: 'st-fresh', body:
        '<p>Clears your ticks, writing and lists in this browser, so you can begin again.</p><p class="muted small">Your plan itself (goals, habits, theme) stays, because it lives in my-planner.js.</p>' +
        '<button class="btn st-danger" data-act="stResetOpen">' + I('close') + 'Clear my tracking...</button>' +
        (undo ? '<div class="st-undo"><p class="small">A safety copy from ' + esc(niceDate(JSON.parse(undo).at)) + ' is kept.</p><button class="btn btn-soft" data-act="stUndo">' + I('left') + 'Bring it back</button></div>' : '') },
      { title: A.T(P.demo ? 'This is the demo' : 'Made for ' + P.name), span: 12, leaf: 'L', cls: 'st-help', body:
        '<div class="st-help-in"><div><p>' + (P.demo ? 'You are looking at Maya\'s demo planner. To make your own, open Claude Code in this folder and say <b>"make my planner"</b>.' : 'To change anything, open Claude Code in this folder and just ask. A few ideas:') + '</p>' +
        '<div class="st-asks">' + ['add a habit: stretch for 5 minutes', 'switch to Summit', 'add mum\'s birthday on 14 March', 'add a trip to Rome in May', 'make it more purple'].map(function (q) { return '<button class="st-ask" data-act="stCopy" data-q="' + esc(q) + '" aria-label="Copy: ' + esc(q) + '">"' + esc(q) + '"' + I('pen') + '</button>'; }).join('') + '</div>' +
        '<p class="muted small">Tap one to copy it.</p></div>' +
        '<div class="st-help-r"><button class="btn btn-soft" data-act="stWelcome">' + I('spark') + 'Show the welcome again</button><p class="muted small">Private by design. No account, no tracking, no uploads.</p></div></div>' });
    return A.page({ title: A.T('Settings and backup'), sub: P.demo ? 'Make it look how you like, and keep a copy of everything safe.' : 'Your planner, made for ' + esc(P.name) + '. Make it look how you like, and keep a copy safe.', cards: cards });
  } });

  // ---------- sidebar & dashboard customization actions ----------
  A.act.stNavPin = function (el) {
    var id = el.getAttribute('data-id'); if (!id) return;
    var nav = ensureNav(), idx = nav.pinned.indexOf(id);
    if (idx >= 0) nav.pinned.splice(idx, 1);
    else { nav.pinned.push(id); delete nav.hidden[id]; }
    A.save(); if (A.refreshShell) A.refreshShell(); A.render();
  };
  A.act.stNavMove = function (el) {
    var id = el.getAttribute('data-id'), dir = parseInt(el.getAttribute('data-dir'), 10);
    if (!id || !dir) return;
    var nav = ensureNav(), pinned = getNavPrefs().pinned.slice();
    var idx = pinned.indexOf(id), to = idx + dir;
    if (idx < 0 || to < 0 || to >= pinned.length) return;
    var tmp = pinned[to]; pinned[to] = pinned[idx]; pinned[idx] = tmp;
    nav.pinned = pinned;
    A.save(); if (A.refreshShell) A.refreshShell(); A.render();
  };
  A.act.stNavVis = function (el) {
    var id = el.getAttribute('data-id');
    if (!id || id === 'today' || id === 'settings') return;
    var nav = ensureNav();
    if (nav.hidden[id]) delete nav.hidden[id];
    else {
      nav.hidden[id] = true;
      var idx = nav.pinned.indexOf(id);
      if (idx >= 0) nav.pinned.splice(idx, 1);
    }
    A.save(); if (A.refreshShell) A.refreshShell(); A.render();
  };
  A.act.stNavReset = function () {
    var st = C.store.obj('settings');
    delete st.nav;
    A.save(); if (A.refreshShell) A.refreshShell(); A.render();
    A.toast('Sidebar menus reset to default');
  };
  A.act.stDashMove = function (el) {
    var id = el.getAttribute('data-id'), dir = parseInt(el.getAttribute('data-dir'), 10);
    if (!id || !dir) return;
    var dash = ensureDash(), order = getDashPrefs(A.P).order.slice();
    var idx = order.indexOf(id), to = idx + dir;
    if (idx < 0 || to < 0 || to >= order.length) return;
    var tmp = order[to]; order[to] = order[idx]; order[idx] = tmp;
    dash.order = order;
    A.save(); A.render();
  };
  A.act.stDashVis = function (el) {
    var id = el.getAttribute('data-id'); if (!id) return;
    var dash = ensureDash();
    if (dash.hidden[id]) delete dash.hidden[id];
    else dash.hidden[id] = true;
    A.save(); A.render();
  };
  A.act.stDashReset = function () {
    var st = C.store.obj('settings');
    delete st.dashboard;
    A.save(); A.render();
    A.toast('Today dashboard reset to default');
  };

  // ---------- theme ----------
  A.act.stTheme = function (el) {
    var t = el.getAttribute('data-t'); if (t === theme()) return;
    C.store.obj('settings').theme = t; A.save();
    try { var u = new URL(location.href); if (u.searchParams.has('theme')) { u.searchParams.delete('theme'); history.replaceState(null, '', u.toString()); } } catch (e) { }
    var root = document.documentElement, reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    function swap() { A.P.theme = t; root.setAttribute('data-theme', t); A.render(); var b = document.querySelector('.st-pick.on'); if (b) { b.focus({ preventScroll: true }); A.sparkle(b, true); } A.toast({ meadow: 'Meadow it is. Fresh air.', blush: 'Blush it is. Pen at the ready.', summit: 'Summit it is. Onwards and upwards.', pastel: 'Pastel Cloud it is. Soft and dreamy.', stationery: 'Pastel Diary it is. Fresh stationery ready.' }[t]); }
    if (reduce) { swap(); return; }
    root.classList.add('st-anim', 'st-fading'); setTimeout(function () { swap(); setTimeout(function () { root.classList.remove('st-fading'); setTimeout(function () { root.classList.remove('st-anim'); }, 260); }, 30); }, 220);
  };
  // the old act name, in case anything still uses it
  A.act.theme = A.act.stTheme;

  // ---------- backup ----------
  A.act.stExport = function () {
    own().lastBackup = C.todayIso(); A.save();
    var b = new Blob([C.store.exportJSON()], { type: 'application/json' }), a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = 'planner-backup-' + C.todayIso() + '.json'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    A.render(); A.toast('Backup saved to your Downloads folder');
  };
  A.act.export = A.act.stExport;
  A.act.stPick = function () { var f = document.getElementById('st-file'); if (f) f.click(); };
  function safety() { ls(UNDO, JSON.stringify({ at: C.todayIso(), data: C.store.exportJSON() })); }
  A.act.stImport = function (el) {
    var f = el.files[0]; if (!f) return; var r = new FileReader();
    r.onload = function () {
      var o; try { o = JSON.parse(r.result); if (!o || typeof o !== 'object' || !o.days) throw 0; } catch (e) { A.modal('<h2 class="ct">That file is not a backup</h2><p>It should be a file called something like <b>planner-backup-2027-03-01.json</b>, made with "Download backup". Nothing has changed.</p><button class="btn btn-soft" data-act="closeModal">OK</button>'); el.value = ''; return; }
      var days = Object.keys(o.days).filter(function (k) { return o.days[k] && Object.keys(o.days[k]).length; }).sort();
      var importNotes = Array.isArray((o.s_notes || {}).notes) ? o.s_notes.notes.filter(function (x) { return x && !x.deletedAt; }).length : 0;
      var importTasks = Array.isArray((o.s_tasks || {}).items) ? o.s_tasks.items.length : 0;
      var importSched = Array.isArray((o.s_schedule || {}).items) ? o.s_schedule.items.length : 0;
      A._stPending = r.result; el.value = '';
      A.modal('<h2 class="ct">' + A.T('Restore this backup?') + '</h2><div class="st-restore"><p><b>' + esc(f.name) + '</b></p><ul class="st-stats">' +
        '<li><b>' + days.length + '</b> days of notes and ticks</li>' + (days.length ? '<li>from <b>' + C.short(C.parse(days[0])) + '</b> to <b>' + C.short(C.parse(days[days.length - 1])) + '</b></li>' : '') +
        (Array.isArray((o.s_notes || {}).notes) ? '<li><b>' + importNotes + '</b> ' + (importNotes === 1 ? 'note' : 'notes') + '</li>' : '') +
        (importTasks > 0 ? '<li><b>' + importTasks + '</b> ' + (importTasks === 1 ? 'task' : 'tasks') + '</li>' : '') +
        (importSched > 0 ? '<li><b>' + importSched + '</b> ' + (importSched === 1 ? 'scheduled event' : 'scheduled events') + '</li>' : '') +
        ((o.s_library || {}).books ? '<li><b>' + o.s_library.books.length + '</b> books</li>' : '') + '</ul>' +
        '<p class="muted">This replaces what is in this browser now. A safety copy of the current version is kept, so you can bring it back from Settings.</p>' +
        '<div class="btn-row"><button class="btn btn-soft st-main" data-act="stRestore">' + I('upload') + 'Yes, restore it</button><button class="btn btn-quiet" data-act="closeModal">Keep what I have</button></div></div>');
    };
    r.readAsText(f);
  };
  A.act.import = A.act.stImport;
  A.act.stRestore = function () {
    if (!A._stPending) return; safety();
    try { C.store.importJSON(A._stPending); A._stPending = null; if (A.refreshShell) A.refreshShell(); A.act.closeModal(); A.toast('Backup restored. Welcome back.'); } catch (e) { A.toast(e.message); }
  };

  // ---------- reset ----------
  A.act.stResetOpen = function () {
    A.modal('<h2 class="ct">' + A.T('Clear your tracking?') + '</h2><div class="st-reset">' +
      '<div class="st-warn">' + I('spark') + '<p>This removes every tick, journal page, list and note in this browser. Your plan (goals, habits, theme) stays.</p></div>' +
      '<p>If you might want any of it later, download a backup first.</p><button class="btn btn-soft" data-act="stExport">' + I('download') + 'Download a backup first</button>' +
      '<label class="st-check"><input type="checkbox" id="st-sure" data-in="stSure"><span>I understand. Clear it.</span></label>' +
      '<div class="btn-row"><button class="btn st-danger" id="st-go" data-act="stReset" disabled>Clear my tracking</button><button class="btn btn-quiet" data-act="closeModal">Never mind</button></div></div>');
  };
  A.act.stSure = function (el) { document.getElementById('st-go').disabled = !el.checked; };
  A.act.stReset = function (el) {
    if (el.disabled) return;
    var keep = (C.store.state.settings || {}).theme; safety();
    C.store.reset(); if (keep) C.store.obj('settings').theme = keep; C.store.save();
    A.act.closeModal(); A.toast('All clear. A fresh start.');
  };
  A.act.reset = A.act.stResetOpen;
  A.act.stUndo = function () {
    var u = ls(UNDO); if (!u) return;
    try { var o = JSON.parse(u); C.store.importJSON(o.data); ls(UNDO, null); if (A.refreshShell) A.refreshShell(); A.render(); A.toast('Brought back from ' + niceDate(o.at)); } catch (e) { A.toast('Could not bring that copy back'); }
  };
  A.act.stCopy = function (el) {
    var q = el.getAttribute('data-q');
    function done() { el.classList.add('copied'); A.toast('Copied. Paste it into Claude Code.'); setTimeout(function () { el.classList.remove('copied'); }, 1400); }
    try { navigator.clipboard.writeText(q).then(done, function () { A.toast('Say to Claude: "' + q + '"'); }); } catch (e) { A.toast('Say to Claude: "' + q + '"'); }
  };

  // ---------- first-run welcome ----------
  var STEPS = [
    ['Tap to tick', 'Your day lives on Today. Tick habits, pour a glass of water, jot a line. Everything saves by itself.',
      '<svg viewBox="0 0 120 90" aria-hidden="true"><rect x="14" y="14" width="92" height="62" rx="12" fill="var(--t-sage)"/><circle cx="38" cy="45" r="13" fill="var(--a-sage)" class="wl-pop"/><path d="M32 45 l5 5 9 -10" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" class="wl-tick"/><rect x="58" y="38" width="36" height="6" rx="3" fill="var(--a-sage)" opacity=".5"/><rect x="58" y="50" width="24" height="5" rx="2.5" fill="var(--a-sage)" opacity=".3"/></svg>'],
    ['It is all yours', 'Nothing leaves this computer. Download a backup now and then from Settings, and you can move it anywhere.',
      '<svg viewBox="0 0 120 90" aria-hidden="true"><rect x="30" y="34" width="60" height="44" rx="10" fill="var(--t-lilac)"/><path d="M44 34 v-8 a16 16 0 0 1 32 0 v8" fill="none" stroke="var(--a-lilac)" stroke-width="5" stroke-linecap="round"/><circle cx="60" cy="54" r="6" fill="var(--a-lilac)"/><rect x="58" y="56" width="4" height="12" rx="2" fill="var(--a-lilac)"/></svg>'],
    ['Change anything by asking', 'Open Claude Code in this folder and say what you want: "add a habit", "switch to Summit", "add a trip in May".',
      '<svg viewBox="0 0 120 90" aria-hidden="true"><rect x="12" y="18" width="70" height="34" rx="14" fill="var(--t-peach)"/><path d="M26 52 l-4 12 14 -12" fill="var(--t-peach)"/><rect x="24" y="30" width="40" height="5" rx="2.5" fill="var(--a-peach)" opacity=".6"/><rect x="24" y="40" width="26" height="4" rx="2" fill="var(--a-peach)" opacity=".4"/><path d="M92 30 c.6 4.4 2.1 5.9 6.5 6.5 -4.4.6-5.9 2.1-6.5 6.5 -.6-4.4-2.1-5.9-6.5-6.5 4.4-.6 5.9-2.1 6.5-6.5z" fill="var(--a-peach)" class="wl-spark"/><path d="M100 54 c.4 2.8 1.3 3.7 4 4 -2.7.4-3.6 1.3-4 4 -.4-2.7-1.3-3.6-4-4 2.7-.3 3.6-1.2 4-4z" fill="var(--a-sand)" class="wl-spark"/></svg>']
  ];
  function welcome() {
    if (document.getElementById('wl')) return;
    var P = A.P, w = document.createElement('div');
    w.id = 'wl'; w.className = 'wl'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true'); w.setAttribute('aria-labelledby', 'wl-t');
    w.innerHTML = '<div class="wl-card"><p class="wl-hi">' + (P.demo ? 'Welcome' : 'Hello, ' + esc(P.name)) + '</p><h2 id="wl-t" class="wl-t">' + A.T('Your ' + P.year + ' planner is ready') + '</h2>' +
      '<p class="wl-sub">Three things to know, then it is all yours.</p><ol class="wl-steps">' + STEPS.map(function (s, i) { return '<li style="--i:' + i + '"><span class="wl-art">' + s[2] + '</span><span class="wl-n">' + (i + 1) + '</span><b>' + s[0] + '</b><p>' + s[1] + '</p></li>'; }).join('') + '</ol>' +
      '<div class="wl-foot"><button class="btn btn-soft wl-go" data-wl="go">' + I('check') + 'Let\'s begin</button><button class="btn btn-quiet" data-wl="settings">Settings and backup</button></div></div>';
    document.body.appendChild(w);
    requestAnimationFrame(function () { w.classList.add('open'); });
    var go = w.querySelector('.wl-go'); setTimeout(function () { go.focus({ preventScroll: true }); }, 80);
    function close(where) {
      ls(WELCOMED, C.todayIso()); w.classList.remove('open'); document.removeEventListener('keydown', key, true);
      setTimeout(function () { w.remove(); }, 320);
      if (where === 'settings') location.hash = '#/settings';
    }
    function key(e) {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      if (e.key === 'Tab') { var f = w.querySelectorAll('button'), a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
    }
    document.addEventListener('keydown', key, true);
    w.addEventListener('click', function (e) { var b = e.target.closest('[data-wl]'); if (b) close(b.getAttribute('data-wl')); else if (e.target === w) close(); });
  }
  A.showWelcome = welcome;
  A.act.stWelcome = function () { welcome(); };
  // show it once on a person's own new planner (never on the demo unless ?welcome is in the address)
  var start = A.start;
  A.start = function () {
    start.apply(this, arguments);
    var q = C.query.has('welcome');
    if (q || (!A.P.demo && !ls(WELCOMED))) setTimeout(welcome, q ? 50 : 500);
  };
})();
