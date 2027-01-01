/* Weekly Insights & Life Stats (screen id: insights).
   One section per file: see docs/SECTION-GUIDE.md.
   Purely aggregates live data from existing stores (days.*, s_ibadah, s_tasks, s_timer, hlth_prefs) — zero duplicate entry. */
(function () {
  var esc = C.esc, I = Icons.get, A = App;

  var weekOffset = 0; // 0 = this week, -1 = last week, +1 = next week

  var FOCUS_CATS = [
    { id: 'work',     label: 'Work',     color: 'blue' },
    { id: 'meeting',  label: 'Meeting',  color: 'sand' },
    { id: 'deadline', label: 'Deadline', color: 'pink' },
    { id: 'health',   label: 'Health',   color: 'sage' },
    { id: 'personal', label: 'Personal', color: 'peach' },
    { id: 'rest',     label: 'Rest',     color: 'lilac' }
  ];

  // ---------- helpers ----------
  function toWeekStart(wsDate) {
    if (wsDate instanceof Date && !isNaN(wsDate.getTime())) return C.weekStart(wsDate);
    if (typeof wsDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(wsDate)) return C.weekStart(C.parse(wsDate));
    return C.weekStart(C.today());
  }

  function formatMins(mins) {
    mins = Math.max(0, Math.round(+mins || 0));
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    if (h > 0 && m > 0) return h + 'h ' + m + 'm';
    if (h > 0) return h + 'h';
    return m + 'm';
  }

  function moodLabelFor(avg) {
    if (avg == null) return 'Not logged';
    var idx = Math.max(1, Math.min(5, Math.round(avg)));
    return (A.moodWord && A.moodWord[idx]) || '';
  }

  // ---------- pure aggregation helper ----------
  A.insightsForWeek = function (wsDate, P) {
    P = P || A.P || {};
    var ws = toWeekStart(wsDate);
    var we = C.addDays(ws, 6);
    var todayIso = C.todayIso();

    var days = [];
    var weekSet = {};
    for (var i = 0; i < 7; i++) {
      var d = C.addDays(ws, i);
      var iso = C.iso(d);
      weekSet[iso] = true;
      days.push({
        date: d,
        iso: iso,
        label: C.DAYS[i].slice(0, 3),
        short: C.short(d),
        isToday: iso === todayIso
      });
    }

    // 1. Ibadah (graceful zeros if ibadah.js is not loaded)
    var hasIbadah = typeof A.ibadahSummaryForDate === 'function';
    var obDone = 0, obTotal = 0, suDone = 0, suTotal = 0, quranPages = 0, fastingDays = 0, preachCount = 0;
    var ibDaily = days.map(function (day) {
      var s = hasIbadah ? (A.ibadahSummaryForDate(day.iso) || {}) : {};
      var od = Math.max(0, +s.obDone || 0);
      var ot = Math.max(0, +s.obTotal || 0);
      var sd = Math.max(0, +s.suDone || 0);
      var st = Math.max(0, +s.suTotal || 0);
      var qp = Math.max(0, +s.quranPages || 0);
      var fa = !!s.fasted;
      var pr = Math.max(0, +s.preachDone || 0);
      obDone += od;
      obTotal += ot;
      suDone += sd;
      suTotal += st;
      quranPages += qp;
      if (fa) fastingDays++;
      preachCount += pr;
      return {
        iso: day.iso,
        label: day.label,
        obDone: od,
        obTotal: ot,
        obPct: ot > 0 ? Math.min(100, Math.round((od / ot) * 100)) : 0,
        suDone: sd,
        quranPages: qp,
        fasted: fa
      };
    });
    var obPct = obTotal > 0 ? Math.min(100, Math.round((obDone / obTotal) * 100)) : 0;

    // 2. Habits
    var habitsList = Array.isArray(P.habits) ? P.habits : [];
    var habTicks = 0;
    var habDaily = days.map(function (day) {
      var done = 0;
      habitsList.forEach(function (h) {
        if (h && A.habitDone(h, day.iso)) done++;
      });
      habTicks += done;
      var tot = habitsList.length;
      return {
        iso: day.iso,
        label: day.label,
        done: done,
        total: tot,
        pct: tot > 0 ? Math.min(100, Math.round((done / tot) * 100)) : 0
      };
    });

    var habPossible = 0;
    var habWeightedDone = 0;
    var bestStreak = 0;
    var bestStreakName = '';
    var bestStreakUnit = 'days';

    habitsList.forEach(function (h) {
      if (!h) return;
      var target = h.per === 'week' ? Math.min(7, Math.max(1, +h.times || 1)) : 7;
      var count = 0;
      days.forEach(function (day) {
        if (A.habitDone(h, day.iso)) count++;
      });
      habPossible += target;
      habWeightedDone += Math.min(count, target);

      if (typeof A.streak === 'function') {
        var st = A.streak(h);
        if (st && st.now > bestStreak) {
          bestStreak = st.now;
          bestStreakName = h.name || '';
          bestStreakUnit = st.unit || 'days';
        }
      }
    });
    var habitPct = habPossible > 0 ? Math.min(100, Math.round((habWeightedDone / habPossible) * 100)) : 0;

    // 3. Tasks
    var tasksStore = C.store.obj('s_tasks');
    var taskItems = Array.isArray(tasksStore.items) ? tasksStore.items : [];
    var tasksCompleted = 0;
    var tasksOpen = 0;
    var tasksOverdue = 0;
    var tasksDueThisWeek = 0;

    taskItems.forEach(function (t) {
      if (!t) return;
      if (t.status === 'done') {
        if (typeof t.completedAt === 'string' && weekSet[t.completedAt.slice(0, 10)]) {
          tasksCompleted++;
        }
      } else {
        tasksOpen++;
        if (typeof t.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.dueDate) && t.dueDate < todayIso) {
          tasksOverdue++;
        }
      }
      if (typeof t.dueDate === 'string' && weekSet[t.dueDate]) {
        tasksDueThisWeek++;
      }
    });

    // 4. Focus Timer
    var timerStore = C.store.obj('s_timer');
    var timerLog = Array.isArray(timerStore.log) ? timerStore.log : [];
    var focusMins = 0;
    var focusSessions = 0;
    var byCategory = { work: 0, meeting: 0, deadline: 0, health: 0, personal: 0, rest: 0 };

    timerLog.forEach(function (entry) {
      if (!entry || typeof entry.date !== 'string' || !weekSet[entry.date]) return;
      var m = Math.max(0, +entry.mins || 0);
      if (m <= 0) return;
      focusMins += m;
      focusSessions++;
      var cat = Object.prototype.hasOwnProperty.call(byCategory, entry.category) ? entry.category : 'work';
      byCategory[cat] += m;
    });

    // 5. Mood & Sleep
    var hlthPrefs = C.store.obj('hlth_prefs');
    var sleepGoal = (+hlthPrefs.sleep) || (P.mod && P.mod.health && +P.mod.health.sleep_goal) || 8;
    var moodSum = 0, moodCount = 0;
    var sleepSum = 0, sleepCount = 0;
    var moodDaily = [];
    var sleepDaily = [];

    days.forEach(function (day) {
      var dd = A.day(day.iso) || {};
      var mv = +dd.mood || 0;
      var validMood = (mv >= 1 && mv <= 5) ? mv : null;
      if (validMood !== null) {
        moodSum += validMood;
        moodCount++;
      }
      moodDaily.push({ iso: day.iso, label: day.label, value: validMood });

      var sv = +dd.sleep || 0;
      var validSleep = sv > 0 ? sv : null;
      if (validSleep !== null) {
        sleepSum += validSleep;
        sleepCount++;
      }
      sleepDaily.push({ iso: day.iso, label: day.label, value: validSleep });
    });

    var moodAvg = moodCount > 0 ? Math.round((moodSum / moodCount) * 10) / 10 : null;
    var sleepAvg = sleepCount > 0 ? Math.round((sleepSum / sleepCount) * 10) / 10 : null;
    var sleepPct = (sleepAvg !== null && sleepGoal > 0) ? Math.min(100, Math.round((sleepAvg / sleepGoal) * 100)) : 0;

    return {
      weekStart: C.iso(ws),
      weekEnd: C.iso(we),
      rangeLabel: C.short(ws) + ' \u2013 ' + C.short(we) + ' ' + we.getFullYear(),
      days: days,
      ibadah: {
        available: hasIbadah,
        obDone: obDone,
        obTotal: obTotal,
        obPct: obPct,
        suDone: suDone,
        suTotal: suTotal,
        quranPages: quranPages,
        fastingDays: fastingDays,
        preachCount: preachCount,
        daily: ibDaily
      },
      habits: {
        totalHabits: habitsList.length,
        ticks: habTicks,
        possible: habPossible,
        habitPct: habitPct,
        bestStreak: bestStreak,
        bestStreakName: bestStreakName,
        bestStreakUnit: bestStreakUnit,
        daily: habDaily
      },
      tasks: {
        completed: tasksCompleted,
        open: tasksOpen,
        overdue: tasksOverdue,
        dueThisWeek: tasksDueThisWeek
      },
      focus: {
        totalMins: focusMins,
        sessions: focusSessions,
        formatted: formatMins(focusMins),
        byCategory: byCategory
      },
      mood: {
        avg: moodAvg,
        count: moodCount,
        daily: moodDaily
      },
      sleep: {
        avg: sleepAvg,
        count: sleepCount,
        goal: sleepGoal,
        pct: sleepPct,
        daily: sleepDaily
      }
    };
  };

  // ---------- renderers ----------
  function renderWeekBar(data) {
    var isThis = weekOffset === 0;
    return '<div class="in-toolbar">' +
      '<div class="in-range">' +
        '<span class="in-range-label">' + esc(data.rangeLabel) + '</span>' +
        (isThis ? '<span class="in-badge">This week</span>' : '') +
      '</div>' +
      '<div class="in-switcher" role="group" aria-label="Switch week">' +
        '<button type="button" class="in-sw-btn" data-act="inPrev" aria-label="Previous week">' + I('left') + '<span>Prev</span></button>' +
        '<button type="button" class="in-sw-btn in-sw-now' + (isThis ? ' on' : '') + '" data-act="inThisWeek"' + (isThis ? ' aria-current="true"' : '') + '>This week</button>' +
        '<button type="button" class="in-sw-btn" data-act="inNext" aria-label="Next week"><span>Next</span>' + I('right') + '</button>' +
      '</div>' +
    '</div>';
  }

  function renderKpis(data) {
    var obSub = data.ibadah.obTotal > 0
      ? (data.ibadah.obDone + ' of ' + data.ibadah.obTotal + ' prayers')
      : (data.ibadah.available ? 'No prayers set' : 'Ibadah off');
    var habSub = data.habits.totalHabits > 0
      ? (data.habits.ticks + ' ticks' + (data.habits.bestStreak > 0 ? ' \u00b7 ' + data.habits.bestStreak + 'd streak' : ''))
      : 'No habits set';
    var taskSub = data.tasks.open + ' open' + (data.tasks.overdue > 0 ? ' \u00b7 ' + data.tasks.overdue + ' overdue' : '');
    var focusSub = data.focus.sessions === 1 ? '1 session' : (data.focus.sessions + ' sessions');
    var moodVal = data.mood.avg !== null ? data.mood.avg.toFixed(1) + '<small>/5</small>' : '\u2013';
    var moodSub = data.mood.count > 0 ? moodLabelFor(data.mood.avg) + ' (' + data.mood.count + 'd)' : 'Not logged';

    var tiles = [
      { tone: 'blue',  label: 'Obligatory prayers', val: data.ibadah.obTotal > 0 ? data.ibadah.obPct + '%' : '\u2013', sub: obSub },
      { tone: 'sage',  label: 'Habits',             val: data.habits.totalHabits > 0 ? data.habits.habitPct + '%' : '\u2013', sub: habSub },
      { tone: 'sand',  label: 'Tasks done',         val: String(data.tasks.completed), sub: taskSub },
      { tone: 'peach', label: 'Focus time',         val: data.focus.formatted, sub: focusSub },
      { tone: 'pink',  label: 'Avg mood',           val: moodVal, sub: moodSub, raw: true }
    ];

    return '<div class="in-kpis">' + tiles.map(function (t) {
      return '<div class="in-kpi tone-' + t.tone + '">' +
        '<span class="in-kpi-label">' + esc(t.label) + '</span>' +
        '<strong class="in-kpi-val">' + (t.raw ? t.val : esc(t.val)) + '</strong>' +
        '<span class="in-kpi-sub">' + esc(t.sub) + '</span>' +
      '</div>';
    }).join('') + '</div>';
  }

  function renderRhythmCard(data) {
    var hasAny = data.habits.ticks > 0 || data.ibadah.obDone > 0;
    var W = 640, H = 200;
    var padL = 34, padR = 14, padT = 18, padB = 34;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;
    var colW = plotW / 7;
    var barW = 18;
    var barGap = 6;

    var gridLines = [0, 50, 100].map(function (pct) {
      var y = (padT + plotH - (pct / 100) * plotH).toFixed(1);
      return '<line class="in-grid-line" x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '"/>' +
        '<text class="in-axis-lbl" x="' + (padL - 8) + '" y="' + (+y + 3.5).toFixed(1) + '" text-anchor="end">' + pct + '%</text>';
    }).join('');

    var groups = data.days.map(function (day, i) {
      var cx = padL + colW * i + colW / 2;
      var hDay = data.habits.daily[i];
      var ibDay = data.ibadah.daily[i];

      var hPct = hDay ? hDay.pct : 0;
      var ibPct = ibDay ? ibDay.obPct : 0;

      var hH = Math.max(hPct > 0 ? 4 : 0, (hPct / 100) * plotH);
      var ibH = Math.max(ibPct > 0 ? 4 : 0, (ibPct / 100) * plotH);

      var x1 = (cx - barW - barGap / 2).toFixed(1);
      var x2 = (cx + barGap / 2).toFixed(1);
      var y1 = (padT + plotH - hH).toFixed(1);
      var y2 = (padT + plotH - ibH).toFixed(1);
      var baseY = (padT + plotH).toFixed(1);

      var todayBg = day.isToday
        ? '<rect class="in-today-col" x="' + (cx - colW * 0.42).toFixed(1) + '" y="' + (padT - 6) + '" width="' + (colW * 0.84).toFixed(1) + '" height="' + (plotH + 12) + '" rx="10"/>'
        : '';

      return '<g class="in-day-grp' + (day.isToday ? ' is-today' : '') + '">' +
        todayBg +
        '<rect class="in-bar-track" x="' + x1 + '" y="' + padT + '" width="' + barW + '" height="' + plotH + '" rx="6"/>' +
        '<rect class="in-bar-track" x="' + x2 + '" y="' + padT + '" width="' + barW + '" height="' + plotH + '" rx="6"/>' +
        (hH > 0 ? '<rect class="in-bar in-bar-hab" x="' + x1 + '" y="' + y1 + '" width="' + barW + '" height="' + hH.toFixed(1) + '" rx="6"><title>' + esc(day.label) + ' Habits: ' + hDay.done + '/' + hDay.total + ' (' + hPct + '%)</title></rect>' : '') +
        (ibH > 0 ? '<rect class="in-bar in-bar-ib" x="' + x2 + '" y="' + y2 + '" width="' + barW + '" height="' + ibH.toFixed(1) + '" rx="6"><title>' + esc(day.label) + ' Prayers: ' + ibDay.obDone + '/' + ibDay.obTotal + ' (' + ibPct + '%)</title></rect>' : '') +
        '<text class="in-day-lbl' + (day.isToday ? ' on' : '') + '" x="' + cx.toFixed(1) + '" y="' + (+baseY + 22) + '" text-anchor="middle">' + esc(day.label) + '</text>' +
      '</g>';
    }).join('');

    var legend =
      '<div class="in-legend">' +
        '<span class="in-leg"><i class="in-dot in-dot-hab"></i>Habits</span>' +
        '<span class="in-leg"><i class="in-dot in-dot-ib"></i>Obligatory prayers</span>' +
      '</div>';

    var svg =
      '<div class="in-chart-wrap">' +
        '<svg class="in-rhythm-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="7-day rhythm comparing daily habits and obligatory prayers from Monday to Sunday">' +
          gridLines + groups +
        '</svg>' +
      '</div>';

    var emptyHint = !hasAny
      ? '<p class="in-empty-hint">Nothing logged for this week yet. Check off a habit in ' +
        (A.go('habits', 'Habits') || 'Habits') + ' or log prayers in ' +
        (A.go('ibadah', 'Ibadah') || 'Ibadah') + ' to see your rhythm.</p>'
      : '';

    return {
      title: A.blush() ? '7-day rhythm' : '7-day rhythm',
      sub: 'Daily habits alongside obligatory prayers, Monday to Sunday',
      span: 12,
      leaf: 'L',
      cls: 'in-rhythm-card',
      aside: legend,
      body: svg + emptyHint
    };
  }

  function renderFocusWorkCard(data) {
    var total = data.focus.totalMins;
    var activeCats = FOCUS_CATS.filter(function (c) { return (data.focus.byCategory[c.id] || 0) > 0; });
    var maxCatMins = activeCats.reduce(function (mx, c) { return Math.max(mx, data.focus.byCategory[c.id] || 0); }, 0);

    var catBars = '';
    if (activeCats.length) {
      catBars = '<ul class="in-cat-list">' + activeCats.map(function (c) {
        var m = data.focus.byCategory[c.id] || 0;
        var w = maxCatMins > 0 ? Math.max(6, Math.round((m / maxCatMins) * 100)) : 0;
        return '<li class="in-cat-row tone-' + c.color + '">' +
          '<span class="in-cat-name">' + esc(c.label) + '</span>' +
          '<span class="in-cat-track"><span class="in-cat-fill" style="width:' + w + '%"></span></span>' +
          '<span class="in-cat-val">' + esc(formatMins(m)) + '</span>' +
        '</li>';
      }).join('') + '</ul>';
    } else {
      catBars = '<p class="empty in-empty-sm">No focus timer sessions logged this week.</p>';
    }

    var taskPills =
      '<div class="in-task-pills">' +
        '<span class="in-pill tone-sage"><b>' + data.tasks.completed + '</b> completed</span>' +
        '<span class="in-pill tone-blue"><b>' + data.tasks.open + '</b> open</span>' +
        (data.tasks.overdue > 0
          ? '<span class="in-pill tone-pink"><b>' + data.tasks.overdue + '</b> overdue</span>'
          : '<span class="in-pill"><b>0</b> overdue</span>') +
      '</div>';

    var body =
      '<div class="in-focus-head">' +
        '<div class="in-focus-total">' +
          '<strong class="in-big">' + esc(data.focus.formatted) + '</strong>' +
          '<span class="muted">' + (data.focus.sessions === 1 ? '1 focus session' : data.focus.sessions + ' focus sessions') + '</span>' +
        '</div>' +
      '</div>' +
      catBars +
      '<div class="in-divider"></div>' +
      '<div class="in-sub-head"><span>Tasks</span>' + (A.go('tasks', 'Open tasks') || '') + '</div>' +
      taskPills;

    return {
      title: A.blush() ? 'focus & work' : 'Focus & work',
      span: 6,
      leaf: 'R',
      cls: 'in-focus-card',
      aside: A.go('tasks', 'Tasks'),
      body: body
    };
  }

  function renderMoodSleepQuranCard(data) {
    // 7-day SVG mood sparkline
    var W = 320, H = 96;
    var padL = 22, padR = 14, padT = 14, padB = 24;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;

    var yGuides = [1, 3, 5].map(function (v) {
      var y = (padT + plotH - ((v - 1) / 4) * plotH).toFixed(1);
      return '<line class="in-grid-line" x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '"/>' +
        '<text class="in-axis-lbl" x="' + (padL - 6) + '" y="' + (+y + 3).toFixed(1) + '" text-anchor="end">' + v + '</text>';
    }).join('');

    var pts = [];
    var dots = '';
    var xLabels = '';
    data.mood.daily.forEach(function (md, i) {
      var x = padL + (i / 6) * plotW;
      xLabels += '<text class="in-day-lbl' + (data.days[i].isToday ? ' on' : '') + '" x="' + x.toFixed(1) + '" y="' + (H - 4) + '" text-anchor="middle">' + esc(md.label[0]) + '</text>';
      if (md.value !== null) {
        var y = padT + plotH - ((md.value - 1) / 4) * plotH;
        pts.push([x, y]);
        dots += '<circle class="in-spark-dot in-m' + md.value + '" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="4.5"><title>' + esc(md.label) + ': ' + md.value + '/5 (' + esc(moodLabelFor(md.value)) + ')</title></circle>';
      } else {
        dots += '<circle class="in-spark-empty" cx="' + x.toFixed(1) + '" cy="' + (padT + plotH).toFixed(1) + '" r="2"/>';
      }
    });

    var pathD = pts.map(function (p, i) {
      return (i === 0 ? 'M' : 'L') + p[0].toFixed(1) + ' ' + p[1].toFixed(1);
    }).join(' ');

    var moodSection =
      '<div class="in-sub-head"><span>Mood</span><span class="muted small">' +
        (data.mood.avg !== null ? 'Avg ' + data.mood.avg.toFixed(1) + '/5 \u00b7 ' + esc(moodLabelFor(data.mood.avg)) : 'No mood logged') +
      '</span></div>' +
      '<div class="in-spark-wrap">' +
        '<svg class="in-spark-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="7-day mood sparkline from 1 to 5">' +
          yGuides +
          (pts.length >= 2 ? '<path class="in-spark-line" d="' + pathD + '"/>' : '') +
          dots + xLabels +
        '</svg>' +
      '</div>';

    // Sleep vs goal bar
    var sleepText = data.sleep.avg !== null
      ? data.sleep.avg.toFixed(1).replace(/\.0$/, '') + 'h avg'
      : 'Not logged';
    var sleepSub = 'Goal ' + data.sleep.goal + 'h' + (data.sleep.count > 0 ? ' \u00b7 ' + data.sleep.count + (data.sleep.count === 1 ? ' night' : ' nights') : '');

    var sleepSection =
      '<div class="in-sleep-box">' +
        '<div class="in-sub-head"><span>Sleep</span><span class="muted small">' + esc(sleepSub) + '</span></div>' +
        '<div class="in-sleep-row">' +
          '<strong class="in-sleep-val">' + esc(sleepText) + '</strong>' +
          '<span class="in-sleep-track"><span class="in-sleep-fill" style="width:' + data.sleep.pct + '%"></span></span>' +
          '<span class="in-sleep-pct">' + (data.sleep.avg !== null ? data.sleep.pct + '%' : '\u2013') + '</span>' +
        '</div>' +
      '</div>';

    // Quran & Fasting summary
    var ibadahSection =
      '<div class="in-divider"></div>' +
      '<div class="in-sub-head"><span>Quran &amp; ibadah</span>' + (A.go('ibadah', 'Open ibadah') || '') + '</div>' +
      '<div class="in-mini-stats">' +
        '<div class="in-mini-stat tone-sage"><b>' + data.ibadah.quranPages + '</b><span>Quran pages</span></div>' +
        '<div class="in-mini-stat tone-lilac"><b>' + data.ibadah.fastingDays + '</b><span>Fasting days</span></div>' +
        '<div class="in-mini-stat tone-sand"><b>' + data.ibadah.suDone + '</b><span>Sunnah ticks</span></div>' +
      '</div>';

    return {
      title: A.blush() ? 'mood, sleep & quran' : 'Mood, sleep & Quran',
      span: 6,
      leaf: 'R',
      cls: 'in-wellbeing-card',
      aside: A.go('ibadah', 'Ibadah'),
      body: moodSection + sleepSection + ibadahSection
    };
  }

  // ---------- Today dashboard widget ----------
  A.insightsCard = function (P) {
    var d = A.insightsForWeek(C.weekStart(C.today()), P);
    var tiles = [
      { tone: 'blue',  label: 'Prayers',    val: d.ibadah.obTotal > 0 ? d.ibadah.obPct + '%' : '\u2013' },
      { tone: 'sage',  label: 'Habits',     val: d.habits.totalHabits > 0 ? d.habits.habitPct + '%' : '\u2013' },
      { tone: 'sand',  label: 'Tasks done', val: String(d.tasks.completed) },
      { tone: 'peach', label: 'Focus time', val: d.focus.formatted }
    ];
    var body =
      '<div class="in-today-grid">' +
        tiles.map(function (t) {
          return '<div class="in-today-tile tone-' + t.tone + '">' +
            '<span class="in-today-lbl">' + esc(t.label) + '</span>' +
            '<strong class="in-today-val">' + esc(t.val) + '</strong>' +
          '</div>';
        }).join('') +
      '</div>';

    return {
      id: 'insights',
      title: A.blush() ? 'weekly insights' : 'Weekly insights',
      cls: 'in-today-card',
      span: 6,
      leaf: 'R',
      aside: A.go ? A.go('insights', 'Full report') : '',
      body: body
    };
  };

  // ---------- actions ----------
  A.act.inPrev = function () {
    weekOffset -= 1;
    A.render();
  };
  A.act.inNext = function () {
    weekOffset += 1;
    A.render();
  };
  A.act.inThisWeek = function () {
    if (weekOffset === 0) return;
    weekOffset = 0;
    A.render();
  };

  // ---------- screen registration ----------
  A.screen('insights', {
    nav: 'Insights',
    title: 'Weekly insights',
    icon: 'chart',
    group: 'reflect',
    rank: 0,
    when: function () { return A.on('insights'); },
    render: function (P) {
      var ws = C.weekStart(C.addDays(C.today(), weekOffset * 7));
      var data = A.insightsForWeek(ws, P);
      var hero = renderWeekBar(data) + renderKpis(data);
      return A.page({
        title: A.blush() ? 'weekly insights' : 'Weekly insights',
        sub: 'A quiet look at your prayers, habits, tasks, focus time, mood and sleep.',
        hero: hero,
        cards: [
          renderRhythmCard(data),
          renderFocusWorkCard(data),
          renderMoodSleepQuranCard(data)
        ]
      });
    }
  });
})();
