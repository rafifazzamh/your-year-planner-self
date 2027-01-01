/* Ibadah (Muslim Worship) section (screen id: ibadah). One section per file: see docs/SECTION-GUIDE.md. */
(function () {
  var esc = C.esc, I = Icons.get, A = App;

  var DEFAULT_OBLIGATORY = [
    { id: 'ob-fajr', name: 'Fajr', note: '2 rakaat' },
    { id: 'ob-dhuhr', name: 'Dhuhr', note: '4 rakaat' },
    { id: 'ob-asr', name: 'Asr', note: '4 rakaat' },
    { id: 'ob-maghrib', name: 'Maghrib', note: '3 rakaat' },
    { id: 'ob-isha', name: 'Isha', note: '4 rakaat' }
  ];

  var DEFAULT_SUNNAH = [
    { id: 'su-rawatib', name: 'Rawatib', note: 'Before & after obligatory' },
    { id: 'su-dhuha', name: 'Dhuha', note: 'Morning sunnah' },
    { id: 'su-tahajjud', name: 'Tahajjud', note: 'Night prayer' },
    { id: 'su-witir', name: 'Witir', note: 'Closing night prayer' },
    { id: 'su-tarawih', name: 'Tarawih', note: 'Ramadhan night' },
    { id: 'su-dzikir', name: 'Morning & Evening Dzikir', note: 'Daily remembrance' }
  ];

  var DEFAULT_FASTING = [
    { id: 'ft-mon-thu', name: 'Monday & Thursday' },
    { id: 'ft-ayyamul', name: 'Ayyamul Bidh (13–15)' },
    { id: 'ft-syawal', name: 'Syawal (6 days)' },
    { id: 'ft-arafah', name: 'Arafah' },
    { id: 'ft-asyura', name: 'Asyura' }
  ];

  var VALID_TABS = { daily: 1, ramadhan: 1, quran: 1, preach: 1 };

  function cloneList(arr) {
    return arr.map(function (item) {
      var copy = { id: item.id, name: item.name };
      if (item.note != null) copy.note = item.note;
      return copy;
    });
  }

  function makeId(prefix) {
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }

  // ---------- offline Hijri date ----------
  function hijriDate(date) {
    var d;
    if (date instanceof Date) d = date;
    else if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) d = C.parse(date);
    else d = C.today();
    if (isNaN(d.getTime())) d = new Date();
    var opts = { day: 'numeric', month: 'long', year: 'numeric' };
    try {
      var out = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', opts).format(d);
      if (out) return out;
    } catch (e) { /* fall through */ }
    try {
      var fb = new Intl.DateTimeFormat('en-u-ca-islamic', opts).format(d);
      if (fb) return fb;
    } catch (e2) { /* fall through */ }
    return 'Hijri calendar';
  }
  A.ibadahHijri = hijriDate;

  // ---------- store state ----------
  function st() {
    var s = C.store.obj('s_ibadah');
    if (!Array.isArray(s.obligatory)) s.obligatory = cloneList(DEFAULT_OBLIGATORY);
    if (!Array.isArray(s.sunnah)) s.sunnah = cloneList(DEFAULT_SUNNAH);
    if (!Array.isArray(s.fastingTypes)) s.fastingTypes = cloneList(DEFAULT_FASTING);
    if (!s.days || typeof s.days !== 'object') s.days = {};
    if (!s.ramadhan || typeof s.ramadhan !== 'object') s.ramadhan = {};
    if (!(+s.ramadhan.year > 1300)) s.ramadhan.year = 1448;
    if (!s.ramadhan.days || typeof s.ramadhan.days !== 'object') s.ramadhan.days = {};
    if (typeof s.ramadhan.qadhaDone !== 'number' || isNaN(s.ramadhan.qadhaDone)) s.ramadhan.qadhaDone = 0;
    if (!s.quran || typeof s.quran !== 'object') s.quran = {};
    if (typeof s.quran.surah !== 'string') s.quran.surah = '';
    if (!(+s.quran.juz >= 1 && +s.quran.juz <= 30)) s.quran.juz = 1;
    if (!(+s.quran.page >= 1)) s.quran.page = 1;
    if (!(+s.quran.ayat >= 1)) s.quran.ayat = 1;
    if (!(+s.quran.dailyGoalPages >= 1)) s.quran.dailyGoalPages = 4;
    if (!s.quran.completedJuz || typeof s.quran.completedJuz !== 'object') s.quran.completedJuz = {};
    if (!Array.isArray(s.preach)) s.preach = [];
    if (!s.ui || typeof s.ui !== 'object') s.ui = {};
    if (!s.ui.date || !/^\d{4}-\d{2}-\d{2}$/.test(s.ui.date)) s.ui.date = C.todayIso();
    if (!VALID_TABS[s.ui.tab]) s.ui.tab = 'daily';
    if (typeof s.ui.search !== 'string') s.ui.search = '';
    return s;
  }

  function dayEntry(iso, create) {
    var s = st();
    var k = iso || s.ui.date || C.todayIso();
    var d = s.days[k];
    if (!d && create) {
      d = s.days[k] = { ob: {}, su: {}, fast: {}, quranPages: 0, preachDone: 0 };
    }
    if (d) {
      if (!d.ob || typeof d.ob !== 'object') d.ob = {};
      if (!d.su || typeof d.su !== 'object') d.su = {};
      if (!d.fast || typeof d.fast !== 'object') d.fast = {};
      if (typeof d.quranPages !== 'number' || isNaN(d.quranPages)) d.quranPages = 0;
      if (typeof d.preachDone !== 'number') d.preachDone = d.preachDone ? 1 : 0;
    }
    return d || { ob: {}, su: {}, fast: {}, quranPages: 0, preachDone: 0 };
  }

  // ---------- public summary API (for insights.js & today.js) ----------
  function summaryForDate(iso) {
    var s = st();
    var k = iso || C.todayIso();
    var d = dayEntry(k, false);
    var obTotal = s.obligatory.length;
    var obDone = s.obligatory.filter(function (x) { return !!d.ob[x.id]; }).length;
    var suTotal = s.sunnah.length;
    var suDone = s.sunnah.filter(function (x) { return !!d.su[x.id]; }).length;
    var fasted = s.fastingTypes.some(function (x) { return !!d.fast[x.id]; }) ||
      Object.keys(d.fast).some(function (id) { return !!d.fast[id]; });
    var hasPreachNote = s.preach.some(function (p) { return p && p.date === k; });
    return {
      obDone: obDone,
      obTotal: obTotal,
      suDone: suDone,
      suTotal: suTotal,
      fasted: fasted,
      quranPages: Math.max(0, +d.quranPages || 0),
      preachDone: (d.preachDone || hasPreachNote) ? 1 : 0
    };
  }
  A.ibadahSummaryForDate = summaryForDate;

  function quranStreak() {
    var s = st();
    var t = C.today();
    var start = (dayEntry(C.iso(t), false).quranPages > 0) ? 0 : 1;
    var n = 0;
    for (var i = start; i < 400; i++) {
      var iso = C.iso(C.addDays(t, -i));
      if (dayEntry(iso, false).quranPages > 0) n++;
      else break;
    }
    return n;
  }

  function ramadhanStats(s) {
    var fasted = 0, missed = 0;
    for (var i = 1; i <= 30; i++) {
      var v = s.ramadhan.days[String(i)] || '';
      if (v === 'fasted') fasted++;
      else if (v === 'missed') missed++;
    }
    var qDone = Math.max(0, Math.round(+s.ramadhan.qadhaDone || 0));
    var qRem = Math.max(0, missed - qDone);
    return { fasted: fasted, missed: missed, qadhaDone: qDone, qadhaRemaining: qRem };
  }

  function completedJuzCount(s) {
    var n = 0;
    for (var i = 1; i <= 30; i++) if (s.quran.completedJuz[String(i)]) n++;
    return n;
  }

  // ---------- Today dashboard widget ----------
  A.ibadahCard = function (P) {
    var s = st();
    var todayIso = C.todayIso();
    var d = dayEntry(todayIso, false);
    var sum = summaryForDate(todayIso);
    var goal = s.quran.dailyGoalPages || 4;
    var prayerBtns = s.obligatory.map(function (item) {
      var on = !!d.ob[item.id];
      return '<button class="ib-td-pill' + (on ? ' on' : '') + '" data-act="ibTodayOb" data-id="' + esc(item.id) + '" aria-pressed="' + on + '">' +
        A.check(on) + '<span>' + esc(item.name) + '</span></button>';
    }).join('');
    var body =
      '<div class="ib-td-prayers">' + (prayerBtns || '<p class="empty">No obligatory prayers configured.</p>') + '</div>' +
      '<div class="ib-td-foot">' +
        '<div class="ib-td-stat">' +
          '<span class="ib-td-badge tone-sage">' + sum.obDone + '/' + sum.obTotal + ' prayers</span>' +
          '<span class="ib-td-badge ' + (sum.fasted ? 'tone-lilac on' : '') + '">' + (sum.fasted ? 'Fasting today' : 'Not fasting') + '</span>' +
        '</div>' +
        '<div class="ib-td-quran">' +
          '<span class="ib-td-qtxt">' + I('book') + '<b>' + sum.quranPages + '</b><small>/' + goal + 'p</small></span>' +
          '<button class="ib-td-qbtn" data-act="ibTodayQuran" aria-label="Add 1 Quran page">+1 page</button>' +
        '</div>' +
      '</div>';
    return {
      id: 'ibadah',
      title: A.blush() ? 'ibadah' : 'Ibadah',
      cls: 'ib-today-card',
      span: 6,
      leaf: 'L',
      aside: '<span class="muted small">' + esc(hijriDate(C.today())) + '</span>' + (A.go ? A.go('ibadah', A.blush() ? 'open' : 'Open') : ''),
      body: body
    };
  };

  // ---------- list rendering helpers ----------
  function listMeta(kind) {
    if (kind === 'obligatory') return { key: 'obligatory', dayKey: 'ob', prefix: 'ob', title: 'Obligatory prayers', sub: 'Daily fard prayers', hasNote: true, tone: 'sage', defaults: DEFAULT_OBLIGATORY, placeholder: 'Add obligatory prayer...' };
    if (kind === 'sunnah') return { key: 'sunnah', dayKey: 'su', prefix: 'su', title: 'Sunnah prayers & dzikir', sub: 'Voluntary prayers and remembrance', hasNote: true, tone: 'lilac', defaults: DEFAULT_SUNNAH, placeholder: 'Add sunnah prayer...' };
    return { key: 'fastingTypes', dayKey: 'fast', prefix: 'ft', title: 'Sunnah fasting', sub: 'Tap any fast you observed on this date', hasNote: false, tone: 'sand', defaults: DEFAULT_FASTING, placeholder: 'Add fasting type...' };
  }

  function renderChecklistCard(kind, s, d) {
    var m = listMeta(kind);
    var items = s[m.key];
    var doneCount = items.filter(function (x) { return !!d[m.dayKey][x.id]; }).length;
    var rows = items.map(function (item) {
      var on = !!d[m.dayKey][item.id];
      return '<li class="ib-row' + (on ? ' is-done' : '') + '">' +
        '<button class="ib-chk-btn" data-act="ibToggleItem" data-kind="' + m.key + '" data-id="' + esc(item.id) + '" aria-pressed="' + on + '">' +
          A.check(on) +
          '<span class="ib-row-txt"><span class="ib-row-name">' + esc(item.name) + '</span>' +
          (item.note ? '<span class="ib-row-note">' + esc(item.note) + '</span>' : '') +
          '</span>' +
        '</button>' +
        '<div class="ib-row-acts">' +
          '<button class="ib-icon-btn" data-act="ibEditItemModal" data-kind="' + m.key + '" data-id="' + esc(item.id) + '" aria-label="Rename ' + esc(item.name) + '" title="Rename">' + I('pen') + '</button>' +
          '<button class="ib-icon-btn ib-del-btn" data-act="ibDeleteItem" data-kind="' + m.key + '" data-id="' + esc(item.id) + '" aria-label="Delete ' + esc(item.name) + '" title="Delete">' + I('close') + '</button>' +
        '</div>' +
      '</li>';
    }).join('');

    return '<section class="ib-panel tone-' + m.tone + '">' +
      '<header class="ib-panel-head">' +
        '<div><h2 class="ib-panel-title">' + m.title + '</h2><p class="ib-panel-sub">' + m.sub + '</p></div>' +
        '<div class="ib-panel-right">' +
          '<span class="ib-count-pill">' + doneCount + ' / ' + items.length + '</span>' +
          '<button class="ib-restore-btn" data-act="ibRestoreDefaults" data-kind="' + m.key + '" title="Restore missing default items">' + I('restore') + '<span>Restore defaults</span></button>' +
        '</div>' +
      '</header>' +
      (items.length
        ? '<ul class="ib-list">' + rows + '</ul>'
        : '<p class="empty ib-list-empty">No items yet. Add your own below or restore defaults.</p>') +
      '<div class="ib-add-row">' +
        '<input type="text" class="ib-add-in" data-ib-add="' + m.key + '" placeholder="' + esc(m.placeholder) + '" aria-label="' + esc(m.placeholder) + '">' +
        '<button class="btn btn-soft ib-add-btn" data-act="ibAddItem" data-kind="' + m.key + '">' + I('plus') + '<span>Add</span></button>' +
      '</div>' +
    '</section>';
  }

  function renderDailyTab(s, d) {
    return '<div class="ib-daily-grid">' +
      renderChecklistCard('obligatory', s, d) +
      renderChecklistCard('sunnah', s, d) +
      '<div class="ib-span-full">' + renderChecklistCard('fastingTypes', s, d) + '</div>' +
    '</div>';
  }

  function renderRamadhanTab(s) {
    var stR = ramadhanStats(s);
    var cells = '';
    for (var i = 1; i <= 30; i++) {
      var v = s.ramadhan.days[String(i)] || '';
      var cls = v === 'fasted' ? ' is-fasted' : v === 'missed' ? ' is-missed' : '';
      var lbl = v === 'fasted' ? 'Fasted' : v === 'missed' ? 'Missed or excused' : 'Not logged';
      var mark = v === 'fasted' ? I('check') : v === 'missed' ? '<span class="ib-ram-dot" aria-hidden="true"></span>' : '<span class="ib-ram-dash" aria-hidden="true">—</span>';
      cells += '<button class="ib-ram-cell' + cls + '" data-act="ibRamDay" data-day="' + i + '" aria-label="Ramadhan Day ' + i + ': ' + lbl + '" title="Day ' + i + ' · ' + lbl + '">' +
        '<span class="ib-ram-num">' + i + '</span>' +
        '<span class="ib-ram-mark">' + mark + '</span>' +
      '</button>';
    }
    var pct = Math.round((stR.fasted / 30) * 100);
    return '<div class="ib-ram-wrap">' +
      '<section class="ib-panel tone-lilac">' +
        '<header class="ib-panel-head">' +
          '<div>' +
            '<h2 class="ib-panel-title">Ramadhan ' + esc(s.ramadhan.year) + ' H</h2>' +
            '<p class="ib-panel-sub">Tap each day to cycle: Not yet → Fasted → Missed / Excused</p>' +
          '</div>' +
          '<div class="ib-year-nav">' +
            '<button class="ib-icon-btn" data-act="ibRamYear" data-d="-1" aria-label="Previous Hijri year">' + I('left') + '</button>' +
            '<span class="ib-year-val">' + esc(s.ramadhan.year) + ' H</span>' +
            '<button class="ib-icon-btn" data-act="ibRamYear" data-d="1" aria-label="Next Hijri year">' + I('right') + '</button>' +
          '</div>' +
        '</header>' +
        '<div class="ib-ram-kpis">' +
          '<div class="ib-kpi tone-sage"><span class="ib-kpi-lbl">Fasted</span><strong class="ib-kpi-val">' + stR.fasted + ' <small>/ 30</small></strong></div>' +
          '<div class="ib-kpi tone-pink"><span class="ib-kpi-lbl">Missed / Excused</span><strong class="ib-kpi-val">' + stR.missed + '</strong></div>' +
          '<div class="ib-kpi tone-sand"><span class="ib-kpi-lbl">Qadha remaining</span><strong class="ib-kpi-val">' + stR.qadhaRemaining + '</strong></div>' +
        '</div>' +
        '<div class="ib-bar-wrap" aria-label="Ramadhan fasting progress ' + pct + '%"><div class="ib-bar-fill" style="width:' + pct + '%"></div></div>' +
        '<div class="ib-ram-grid">' + cells + '</div>' +
        '<div class="ib-ram-legend">' +
          '<span><i class="ib-leg-sw is-empty"></i>Not yet</span>' +
          '<span><i class="ib-leg-sw is-fasted"></i>Fasted</span>' +
          '<span><i class="ib-leg-sw is-missed"></i>Missed / Excused</span>' +
        '</div>' +
        '<div class="ib-qadha-box">' +
          '<div>' +
            '<h3 class="ib-qadha-title">Qadha make-up fasts</h3>' +
            '<p class="ib-qadha-sub">' + (stR.qadhaRemaining === 0 && stR.missed > 0 ? 'All missed fasts made up. Alhamdulillah.' : 'Track each make-up fast you complete outside Ramadhan.') + '</p>' +
          '</div>' +
          '<div class="ib-qadha-ctrl">' +
            '<button class="ib-step-btn" data-act="ibQadha" data-d="-1" aria-label="Decrease Qadha completed">' + I('minus') + '</button>' +
            '<span class="ib-qadha-num"><b>' + stR.qadhaDone + '</b><small>done</small></span>' +
            '<button class="ib-step-btn" data-act="ibQadha" data-d="1" aria-label="Increase Qadha completed">' + I('plus') + '</button>' +
          '</div>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function renderQuranTab(s, d) {
    var pages = Math.max(0, +d.quranPages || 0);
    var goal = Math.max(1, +s.quran.dailyGoalPages || 4);
    var dayPct = Math.min(100, Math.round((pages / goal) * 100));
    var streak = quranStreak();
    var juzDone = completedJuzCount(s);
    var juzPct = Math.round((juzDone / 30) * 100);

    var juzCells = '';
    for (var j = 1; j <= 30; j++) {
      var on = !!s.quran.completedJuz[String(j)];
      juzCells += '<button class="ib-juz-cell' + (on ? ' on' : '') + '" data-act="ibJuzToggle" data-juz="' + j + '" aria-pressed="' + on + '" aria-label="Juz ' + j + (on ? ' completed' : '') + '">' +
        '<span>' + j + '</span>' +
      '</button>';
    }

    return '<div class="ib-quran-grid">' +
      '<section class="ib-panel tone-sage">' +
        '<header class="ib-panel-head">' +
          '<div><h2 class="ib-panel-title">Daily Quran reading</h2><p class="ib-panel-sub">Pages read on ' + esc(C.short(C.parse(s.ui.date))) + '</p></div>' +
          '<span class="ib-streak-pill">' + I('spark') + '<span>' + streak + ' day' + (streak === 1 ? '' : 's') + ' streak</span></span>' +
        '</header>' +
        '<div class="ib-q-big">' +
          '<div class="ib-q-num"><strong>' + pages + '</strong><span>of ' + goal + ' pages</span></div>' +
          '<div class="ib-q-btns">' +
            '<button class="ib-q-step" data-act="ibQuranPages" data-d="-1" aria-label="Subtract 1 page">-1</button>' +
            '<button class="ib-q-step is-main" data-act="ibQuranPages" data-d="1">+1</button>' +
            '<button class="ib-q-step is-main" data-act="ibQuranPages" data-d="4">+4</button>' +
            '<button class="ib-q-step is-main" data-act="ibQuranPages" data-d="10">+10</button>' +
          '</div>' +
        '</div>' +
        '<div class="ib-bar-wrap" aria-label="Daily Quran goal ' + dayPct + '%"><div class="ib-bar-fill" style="width:' + dayPct + '%"></div></div>' +
        '<div class="ib-q-goal-row">' +
          '<label for="ib-q-goal">Daily page goal</label>' +
          '<input id="ib-q-goal" type="number" min="1" max="604" value="' + goal + '" data-in="ibQuranGoal">' +
        '</div>' +
      '</section>' +

      '<section class="ib-panel tone-blue">' +
        '<header class="ib-panel-head">' +
          '<div><h2 class="ib-panel-title">Current bookmark</h2><p class="ib-panel-sub">Pick up right where you left off</p></div>' +
        '</header>' +
        '<div class="ib-bm-form">' +
          '<label class="ib-field"><span>Surah</span><input type="text" value="' + esc(s.quran.surah) + '" placeholder="e.g. Al-Baqarah, Al-Kahf" data-in="ibQuranField" data-field="surah"></label>' +
          '<div class="ib-bm-nums">' +
            '<label class="ib-field"><span>Juz (1–30)</span><input type="number" min="1" max="30" value="' + esc(s.quran.juz) + '" data-in="ibQuranField" data-field="juz"></label>' +
            '<label class="ib-field"><span>Page</span><input type="number" min="1" max="604" value="' + esc(s.quran.page) + '" data-in="ibQuranField" data-field="page"></label>' +
            '<label class="ib-field"><span>Ayat</span><input type="number" min="1" max="286" value="' + esc(s.quran.ayat) + '" data-in="ibQuranField" data-field="ayat"></label>' +
          '</div>' +
        '</div>' +
      '</section>' +

      '<section class="ib-panel ib-span-full tone-sand">' +
        '<header class="ib-panel-head">' +
          '<div><h2 class="ib-panel-title">30-Juz Khatam grid</h2><p class="ib-panel-sub">Tap each Juz as you complete it</p></div>' +
          '<div class="ib-panel-right">' +
            '<span class="ib-count-pill">' + juzDone + ' / 30 Juz</span>' +
            '<button class="ib-restore-btn" data-act="ibJuzReset">' + I('restore') + '<span>Reset Khatam</span></button>' +
          '</div>' +
        '</header>' +
        '<div class="ib-bar-wrap" aria-label="Khatam progress ' + juzPct + '%"><div class="ib-bar-fill" style="width:' + juzPct + '%"></div></div>' +
        '<div class="ib-juz-grid">' + juzCells + '</div>' +
      '</section>' +
    '</div>';
  }

  function renderPreachListMarkup(s) {
    var q = (s.ui.search || '').trim().toLowerCase();
    var list = s.preach.slice().sort(function (a, b) {
      return String(b.date || '').localeCompare(String(a.date || ''));
    });
    if (q) {
      list = list.filter(function (item) {
        var hay = ((item.title || '') + ' ' + (item.speaker || '') + ' ' + (item.topic || '') + ' ' + (item.notes || '')).toLowerCase();
        return hay.indexOf(q) >= 0;
      });
    }
    if (!list.length) {
      return '<div class="ib-empty-box"><p class="empty">' + (q ? 'No kajian notes match "' + esc(s.ui.search) + '".' : 'No kajian or preach notes yet. Capture your first reflection.') + '</p></div>';
    }
    return '<div class="ib-preach-list">' + list.map(function (item) {
      var niceDate = item.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? C.short(C.parse(item.date)) : (item.date || '');
      return '<article class="ib-preach-card">' +
        '<header class="ib-preach-top">' +
          '<div class="ib-preach-head-txt">' +
            '<h3 class="ib-preach-title">' + esc(item.title || 'Untitled note') + '</h3>' +
            '<div class="ib-preach-meta">' +
              (item.speaker ? '<span class="ib-meta-chip">' + esc(item.speaker) + '</span>' : '') +
              (item.topic ? '<span class="ib-meta-chip is-topic">' + esc(item.topic) + '</span>' : '') +
              (niceDate ? '<span class="ib-meta-date">' + esc(niceDate) + '</span>' : '') +
            '</div>' +
          '</div>' +
          '<div class="ib-row-acts">' +
            '<button class="ib-icon-btn" data-act="ibPreachOpen" data-id="' + esc(item.id) + '" aria-label="Edit note" title="Edit">' + I('pen') + '</button>' +
            '<button class="ib-icon-btn ib-del-btn" data-act="ibPreachDelete" data-id="' + esc(item.id) + '" aria-label="Delete note" title="Delete">' + I('trash') + '</button>' +
          '</div>' +
        '</header>' +
        (item.notes ? '<p class="ib-preach-body">' + esc(item.notes) + '</p>' : '') +
      '</article>';
    }).join('') + '</div>';
  }

  function renderPreachTab(s, d) {
    var attended = !!d.preachDone || s.preach.some(function (p) { return p && p.date === s.ui.date; });
    return '<div class="ib-preach-wrap">' +
      '<div class="ib-preach-bar">' +
        '<div class="ib-search-wrap">' +
          I('search') +
          '<input type="search" class="ib-search" value="' + esc(s.ui.search) + '" placeholder="Search title, speaker, topic, or notes..." data-live="ibPreachSearch" aria-label="Search kajian notes">' +
        '</div>' +
        '<div class="ib-preach-bar-acts">' +
          '<button class="ib-attend-pill' + (attended ? ' on' : '') + '" data-act="ibPreachTodayToggle" aria-pressed="' + attended + '">' +
            A.check(attended) + '<span>Kajian on ' + esc(C.short(C.parse(s.ui.date))) + '</span>' +
          '</button>' +
          '<button class="btn btn-soft ib-add-preach-btn" data-act="ibPreachOpen">' + I('plus') + '<span>Add note</span></button>' +
        '</div>' +
      '</div>' +
      '<div class="ib-preach-list-wrap" data-ib-preach-list>' + renderPreachListMarkup(s) + '</div>' +
    '</div>';
  }

  // ---------- main screen ----------
  A.screen('ibadah', {
    nav: 'Ibadah',
    title: 'Ibadah',
    icon: 'crescent',
    group: 'day',
    rank: 4,
    when: function () { return A.on('ibadah'); },
    render: function () {
      var s = st();
      var iso = s.ui.date;
      var activeDate = C.parse(iso);
      var d = dayEntry(iso, false);
      var sum = summaryForDate(iso);
      var goal = s.quran.dailyGoalPages || 4;
      var isToday = iso === C.todayIso();
      var hijri = hijriDate(activeDate);

      var tabs = [
        ['daily', 'Daily Worship', sum.obDone + '/' + sum.obTotal],
        ['ramadhan', 'Ramadhan', ramadhanStats(s).fasted + '/30'],
        ['quran', 'Quran', completedJuzCount(s) + '/30'],
        ['preach', 'Preach & Kajian', String(s.preach.length)]
      ].map(function (t) {
        var on = s.ui.tab === t[0];
        return '<button class="ib-tab' + (on ? ' on' : '') + '" data-act="ibTab" data-tab="' + t[0] + '" aria-pressed="' + on + '">' +
          '<span>' + t[1] + '</span><span class="ib-tab-cnt">' + t[2] + '</span></button>';
      }).join('');

      var body = s.ui.tab === 'ramadhan' ? renderRamadhanTab(s)
        : s.ui.tab === 'quran' ? renderQuranTab(s, d)
        : s.ui.tab === 'preach' ? renderPreachTab(s, d)
        : renderDailyTab(s, d);

      return '<div class="ib-shell">' +
        '<header class="ib-head">' +
          '<div class="ib-head-top">' +
            '<div>' +
              '<h1 class="ib-h1">' + (A.blush() ? 'ibadah' : 'Ibadah') + '</h1>' +
              '<p class="ib-sub">' + esc(C.nice(activeDate)) + ' <span class="ib-hijri-pill">' + I('crescent') + '<span>' + esc(hijri) + '</span></span></p>' +
            '</div>' +
            '<div class="ib-date-nav">' +
              '<button class="ib-nav-btn" data-act="ibDateNav" data-d="-1" aria-label="Previous day">' + I('left') + '</button>' +
              '<button class="ib-today-btn' + (isToday ? ' on' : '') + '" data-act="ibDateNav" data-d="0">Today</button>' +
              '<button class="ib-nav-btn" data-act="ibDateNav" data-d="1" aria-label="Next day">' + I('right') + '</button>' +
              '<input type="date" class="ib-date-pick" value="' + esc(iso) + '" data-in="ibDatePick" aria-label="Pick date">' +
            '</div>' +
          '</div>' +
          '<div class="ib-summary-strip">' +
            '<span class="ib-sum-chip tone-sage"><b>' + sum.obDone + '/' + sum.obTotal + '</b> Obligatory</span>' +
            '<span class="ib-sum-chip tone-lilac"><b>' + sum.suDone + '/' + sum.suTotal + '</b> Sunnah</span>' +
            '<span class="ib-sum-chip tone-blue"><b>' + sum.quranPages + '/' + goal + '</b> Quran pages</span>' +
            '<span class="ib-sum-chip tone-sand">' + (sum.fasted ? '<b>Fasting</b>' : 'Not fasting') + '</span>' +
          '</div>' +
          '<nav class="ib-tabs" aria-label="Ibadah sections">' + tabs + '</nav>' +
        '</header>' +
        '<div class="ib-body">' + body + '</div>' +
      '</div>';
    },
    after: function (main) {
      var inputs = main.querySelectorAll('[data-ib-add]');
      for (var i = 0; i < inputs.length; i++) {
        inputs[i].addEventListener('keydown', function (e) {
          if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            addChecklistItem(this.getAttribute('data-ib-add'), this.value);
          }
        });
      }
    }
  });

  // ---------- actions (all prefixed with ib) ----------
  A.act.ibTab = function (el) {
    var tab = el.getAttribute('data-tab');
    if (!VALID_TABS[tab]) return;
    st().ui.tab = tab;
    A.save();
    A.render();
  };

  A.act.ibDateNav = function (el) {
    var s = st();
    var delta = +el.getAttribute('data-d');
    if (delta === 0) s.ui.date = C.todayIso();
    else s.ui.date = C.iso(C.addDays(C.parse(s.ui.date), delta));
    A.save();
    A.render();
  };

  A.act.ibDatePick = function (el) {
    if (!el.value || !/^\d{4}-\d{2}-\d{2}$/.test(el.value)) return;
    st().ui.date = el.value;
    A.save();
    A.render();
  };

  A.act.ibToggleItem = function (el) {
    var kind = el.getAttribute('data-kind');
    var id = el.getAttribute('data-id');
    var m = listMeta(kind);
    var s = st();
    var d = dayEntry(s.ui.date, true);
    var next = d[m.dayKey][id] ? 0 : 1;
    if (next) d[m.dayKey][id] = 1;
    else delete d[m.dayKey][id];
    A.save();
    if (next && typeof A.sparkle === 'function') {
      var tk = el.querySelector('.tick');
      if (tk) A.sparkle(tk);
    }
    A.render();
  };

  function addChecklistItem(kind, rawName) {
    var name = String(rawName || '').trim();
    if (!name) return;
    var m = listMeta(kind);
    var s = st();
    var entry = { id: makeId(m.prefix), name: name };
    if (m.hasNote) entry.note = '';
    s[m.key].push(entry);
    A.save();
    A.render();
  }

  A.act.ibAddItem = function (el) {
    var kind = el.getAttribute('data-kind');
    var wrap = el.closest('.ib-add-row');
    var input = wrap ? wrap.querySelector('[data-ib-add="' + kind + '"]') : document.querySelector('[data-ib-add="' + kind + '"]');
    if (!input) return;
    addChecklistItem(kind, input.value);
  };

  A.act.ibEditItemModal = function (el) {
    var kind = el.getAttribute('data-kind');
    var id = el.getAttribute('data-id');
    var m = listMeta(kind);
    var s = st();
    var item = s[m.key].filter(function (x) { return x.id === id; })[0];
    if (!item) return;
    A.modal(
      '<div class="ib-modal">' +
        '<h2 class="ib-m-head">Edit item</h2>' +
        '<label class="ib-field"><span>Name</span><input type="text" id="ib-ed-name" value="' + esc(item.name) + '" data-autofocus></label>' +
        (m.hasNote ? '<label class="ib-field"><span>Note (optional)</span><input type="text" id="ib-ed-note" value="' + esc(item.note || '') + '" placeholder="e.g. 2 rakaat"></label>' : '') +
        '<div class="ib-m-actions">' +
          '<button class="btn btn-quiet" data-act="closeModal">Cancel</button>' +
          '<button class="btn btn-on" data-act="ibSaveItem" data-kind="' + esc(m.key) + '" data-id="' + esc(item.id) + '">Save</button>' +
        '</div>' +
      '</div>'
    );
  };

  A.act.ibSaveItem = function (el) {
    var kind = el.getAttribute('data-kind');
    var id = el.getAttribute('data-id');
    var m = listMeta(kind);
    var nameEl = document.getElementById('ib-ed-name');
    var noteEl = document.getElementById('ib-ed-note');
    var name = nameEl ? nameEl.value.trim() : '';
    if (!name) { A.toast('Please enter a name.'); return; }
    var s = st();
    for (var i = 0; i < s[m.key].length; i++) {
      if (s[m.key][i].id === id) {
        s[m.key][i].name = name;
        if (m.hasNote && noteEl) s[m.key][i].note = noteEl.value.trim();
        break;
      }
    }
    A.save();
    A.act.closeModal();
  };

  A.act.ibDeleteItem = function (el) {
    var kind = el.getAttribute('data-kind');
    var id = el.getAttribute('data-id');
    var m = listMeta(kind);
    var s = st();
    s[m.key] = s[m.key].filter(function (x) { return x.id !== id; });
    A.save();
    A.render();
  };

  function restoreKind(s, kind) {
    var m = listMeta(kind);
    var existing = s[m.key];
    var added = 0;
    m.defaults.forEach(function (def) {
      var has = existing.some(function (x) {
        return x.id === def.id || String(x.name || '').trim().toLowerCase() === def.name.toLowerCase();
      });
      if (!has) {
        var copy = { id: def.id, name: def.name };
        if (def.note != null) copy.note = def.note;
        existing.push(copy);
        added++;
      }
    });
    return added;
  }

  A.act.ibRestoreDefaults = function (el) {
    var kind = el ? el.getAttribute('data-kind') : 'all';
    var s = st();
    var added = 0;
    if (!kind || kind === 'all') {
      added += restoreKind(s, 'obligatory');
      added += restoreKind(s, 'sunnah');
      added += restoreKind(s, 'fastingTypes');
    } else {
      added += restoreKind(s, kind);
    }
    A.save();
    if (added > 0) A.toast('Restored ' + added + ' default item' + (added === 1 ? '' : 's') + '.');
    else A.toast('All default items are already present.');
    A.render();
  };

  // ---------- Ramadhan & Qadha ----------
  A.act.ibRamYear = function (el) {
    var s = st();
    var delta = +el.getAttribute('data-d') || 0;
    s.ramadhan.year = Math.max(1400, (+s.ramadhan.year || 1448) + delta);
    A.save();
    A.render();
  };

  A.act.ibRamDay = function (el) {
    var s = st();
    var day = String(el.getAttribute('data-day') || '');
    if (!day) return;
    var cur = s.ramadhan.days[day] || '';
    var next = cur === '' ? 'fasted' : cur === 'fasted' ? 'missed' : '';
    if (next) s.ramadhan.days[day] = next;
    else delete s.ramadhan.days[day];
    A.save();
    if (next === 'fasted' && typeof A.sparkle === 'function') A.sparkle(el);
    A.render();
  };

  A.act.ibQadha = function (el) {
    var s = st();
    var delta = +el.getAttribute('data-d') || 0;
    s.ramadhan.qadhaDone = Math.max(0, (+s.ramadhan.qadhaDone || 0) + delta);
    A.save();
    A.render();
  };

  // ---------- Quran ----------
  A.act.ibQuranPages = function (el) {
    var s = st();
    var delta = +el.getAttribute('data-d') || 0;
    var d = dayEntry(s.ui.date, true);
    var prev = d.quranPages || 0;
    d.quranPages = Math.max(0, prev + delta);
    A.save();
    if (prev < s.quran.dailyGoalPages && d.quranPages >= s.quran.dailyGoalPages && typeof A.sparkle === 'function') {
      A.sparkle(el, true);
      A.toast('Daily Quran goal reached!');
    }
    A.render();
  };

  A.act.ibQuranGoal = function (el) {
    var v = Math.max(1, Math.min(604, Math.round(+el.value || 4)));
    st().quran.dailyGoalPages = v;
    A.save();
    A.render();
  };

  A.act.ibQuranField = function (el) {
    var f = el.getAttribute('data-field');
    var s = st();
    if (f === 'surah') s.quran.surah = String(el.value || '');
    else if (f === 'juz') s.quran.juz = Math.max(1, Math.min(30, Math.round(+el.value || 1)));
    else if (f === 'page') s.quran.page = Math.max(1, Math.min(604, Math.round(+el.value || 1)));
    else if (f === 'ayat') s.quran.ayat = Math.max(1, Math.min(286, Math.round(+el.value || 1)));
    A.save();
  };

  A.act.ibJuzToggle = function (el) {
    var s = st();
    var j = String(el.getAttribute('data-juz') || '');
    if (!j) return;
    var next = s.quran.completedJuz[j] ? 0 : 1;
    if (next) s.quran.completedJuz[j] = 1;
    else delete s.quran.completedJuz[j];
    A.save();
    if (next && typeof A.sparkle === 'function') {
      var cnt = completedJuzCount(s);
      A.sparkle(el, cnt === 30);
      if (cnt === 30) A.toast('Khatam complete! Alhamdulillah.');
    }
    A.render();
  };

  A.act.ibJuzReset = function () {
    st().quran.completedJuz = {};
    A.save();
    A.toast('30-Juz Khatam grid reset.');
    A.render();
  };

  // ---------- Preach / Kajian ----------
  A.act.ibPreachSearch = function (el) {
    var s = st();
    s.ui.search = el.value || '';
    A.save();
    var wrap = document.querySelector('[data-ib-preach-list]');
    if (wrap) wrap.innerHTML = renderPreachListMarkup(s);
  };

  A.act.ibPreachTodayToggle = function () {
    var s = st();
    var d = dayEntry(s.ui.date, true);
    d.preachDone = d.preachDone ? 0 : 1;
    A.save();
    A.render();
  };

  A.act.ibPreachOpen = function (el) {
    var id = el ? el.getAttribute('data-id') : '';
    var s = st();
    var item = id ? s.preach.filter(function (x) { return x.id === id; })[0] : null;
    var isEdit = !!item;
    var defDate = item && item.date ? item.date : s.ui.date;
    A.modal(
      '<div class="ib-modal">' +
        '<h2 class="ib-m-head">' + (isEdit ? 'Edit kajian note' : 'New kajian note') + '</h2>' +
        '<label class="ib-field"><span>Title</span><input type="text" id="ib-pr-title" value="' + esc(item ? item.title : '') + '" placeholder="e.g. Tafsir Surah Al-Kahf" data-autofocus></label>' +
        '<div class="ib-m-row2">' +
          '<label class="ib-field"><span>Speaker / Ustadz</span><input type="text" id="ib-pr-speaker" value="' + esc(item ? item.speaker : '') + '" placeholder="Speaker name"></label>' +
          '<label class="ib-field"><span>Topic</span><input type="text" id="ib-pr-topic" value="' + esc(item ? item.topic : '') + '" placeholder="e.g. Fiqh, Tafsir, Akhlaq"></label>' +
        '</div>' +
        '<label class="ib-field"><span>Date</span><input type="date" id="ib-pr-date" value="' + esc(defDate) + '"></label>' +
        '<label class="ib-field"><span>Key takeaways &amp; reflections</span><textarea id="ib-pr-notes" rows="5" placeholder="Write lessons, ayat, or reminders...">' + esc(item ? item.notes : '') + '</textarea></label>' +
        '<div class="ib-m-actions">' +
          (isEdit ? '<button class="ib-m-danger" data-act="ibPreachDelete" data-id="' + esc(item.id) + '" data-from-modal="1">' + I('trash') + 'Delete</button>' : '<button class="btn btn-quiet" data-act="closeModal">Cancel</button>') +
          '<button class="btn btn-on" data-act="ibPreachSave" data-id="' + esc(isEdit ? item.id : '') + '">' + (isEdit ? 'Save changes' : 'Add note') + '</button>' +
        '</div>' +
      '</div>'
    );
  };

  A.act.ibPreachSave = function (el) {
    var id = el.getAttribute('data-id') || '';
    var titleEl = document.getElementById('ib-pr-title');
    var speakerEl = document.getElementById('ib-pr-speaker');
    var topicEl = document.getElementById('ib-pr-topic');
    var dateEl = document.getElementById('ib-pr-date');
    var notesEl = document.getElementById('ib-pr-notes');
    var title = titleEl ? titleEl.value.trim() : '';
    if (!title) { A.toast('Please enter a title.'); return; }
    var s = st();
    var date = (dateEl && dateEl.value) ? dateEl.value : s.ui.date;
    var payload = {
      id: id || makeId('pr'),
      title: title,
      speaker: speakerEl ? speakerEl.value.trim() : '',
      topic: topicEl ? topicEl.value.trim() : '',
      date: date,
      notes: notesEl ? notesEl.value.trim() : ''
    };
    if (id) {
      var replaced = false;
      for (var i = 0; i < s.preach.length; i++) {
        if (s.preach[i].id === id) { s.preach[i] = payload; replaced = true; break; }
      }
      if (!replaced) s.preach.unshift(payload);
    } else {
      s.preach.unshift(payload);
    }
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      dayEntry(date, true).preachDone = 1;
    }
    A.save();
    A.act.closeModal();
  };

  A.act.ibPreachDelete = function (el) {
    var id = el.getAttribute('data-id');
    var fromModal = el.getAttribute('data-from-modal') === '1';
    var s = st();
    s.preach = s.preach.filter(function (x) { return x.id !== id; });
    A.save();
    if (fromModal) A.act.closeModal();
    else A.render();
  };

  // ---------- Today widget quick actions ----------
  A.act.ibTodayOb = function (el) {
    var id = el.getAttribute('data-id');
    var d = dayEntry(C.todayIso(), true);
    var next = d.ob[id] ? 0 : 1;
    if (next) d.ob[id] = 1;
    else delete d.ob[id];
    A.save();
    if (next && typeof A.sparkle === 'function') {
      var tk = el.querySelector('.tick');
      if (tk) A.sparkle(tk);
    }
    A.render();
  };

  A.act.ibTodayQuran = function (el) {
    var s = st();
    var d = dayEntry(C.todayIso(), true);
    var prev = d.quranPages || 0;
    d.quranPages = prev + 1;
    A.save();
    if (prev < s.quran.dailyGoalPages && d.quranPages >= s.quran.dailyGoalPages && typeof A.sparkle === 'function') {
      A.sparkle(el, true);
      A.toast('Daily Quran goal reached!');
    }
    A.render();
  };
})();
