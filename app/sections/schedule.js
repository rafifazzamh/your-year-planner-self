/* Schedule (screen id: schedule) — Daily, Weekly & Monthly planner.
   One section per file: see docs/SECTION-GUIDE.md.
   State lives in C.store.obj('s_schedule') so JSON backups export and restore everything automatically. */
(function () {
  var esc = C.esc, I = Icons.get, A = App;

  var H_START = 6;   // 06:00
  var H_END = 23;    // 23:00
  var TOTAL_HOURS = H_END - H_START; // 17
  var MIN_START = H_START * 60;      // 360
  var MIN_END = H_END * 60;          // 1380
  var TOTAL_MINS = MIN_END - MIN_START; // 1020

  var CATS = [
    { id: 'work',     label: 'Work',     color: 'blue' },
    { id: 'meeting',  label: 'Meeting',  color: 'sand' },
    { id: 'deadline', label: 'Deadline', color: 'pink' },
    { id: 'health',   label: 'Health',   color: 'sage' },
    { id: 'personal', label: 'Personal', color: 'peach' },
    { id: 'rest',     label: 'Rest',     color: 'lilac' }
  ];
  var CAT_MAP = {};
  CATS.forEach(function (c) { CAT_MAP[c.id] = c; });

  var REPEATS = [
    { id: 'none',     label: 'Does not repeat' },
    { id: 'daily',    label: 'Daily' },
    { id: 'weekdays', label: 'Weekdays (Mon–Fri)' },
    { id: 'weekly',   label: 'Weekly' },
    { id: 'monthly',  label: 'Monthly' }
  ];
  var REPEAT_LABEL = {};
  REPEATS.forEach(function (r) { REPEAT_LABEL[r.id] = r.label; });

  var miniMonthState = null; // { y, m } for Day view mini-calendar browsing
  var lastScrollTop = null;
  var nowTimer = null;
  var globalBound = false;

  // Runtime Google Calendar OAuth state (loaded dynamically only when user connects)
  var gcalToken = null;
  var gcalTokenClient = null;
  var gcalTab = 'oauth'; // 'oauth' | 'ics'
  var gcalBusy = false;
  var gcalStatusMsg = '';
  var gcalScriptPromise = null;

  function getEffectiveClientId(s) {
    var local = (s && s.gcal && s.gcal.clientId) ? s.gcal.clientId.trim() : '';
    if (local) return local;
    if (window.CloudSync && typeof window.CloudSync.getClientId === 'function') {
      return String(window.CloudSync.getClientId() || '').trim();
    }
    return '';
  }

  function getActiveGcalToken() {
    if (gcalToken) return gcalToken;
    if (window.CloudSync && typeof window.CloudSync.hasCalendarScope === 'function' && window.CloudSync.hasCalendarScope() && typeof window.CloudSync.getToken === 'function') {
      return window.CloudSync.getToken() || null;
    }
    return null;
  }

  // ---------- helpers ----------
  function uid(prefix) {
    return (prefix || 'sc') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function isComposing(e) {
    return !!(e && (e.isComposing || e.keyCode === 229));
  }
  function announce(msg) {
    var live = document.getElementById('sc-live');
    if (!live) return;
    live.textContent = '';
    setTimeout(function () { if (live) live.textContent = msg; }, 20);
  }
  function pad2(n) { return C.pad(n); }

  function parseMins(hhmm) {
    if (!hhmm || typeof hhmm !== 'string') return 9 * 60;
    var p = hhmm.split(':');
    var h = parseInt(p[0], 10);
    var m = parseInt(p[1], 10);
    if (isNaN(h)) h = 9;
    if (isNaN(m)) m = 0;
    h = Math.max(0, Math.min(23, h));
    m = Math.max(0, Math.min(59, m));
    return h * 60 + m;
  }
  function minsToTime(total) {
    total = Math.max(0, Math.min(23 * 60 + 59, Math.round(total)));
    return pad2(Math.floor(total / 60)) + ':' + pad2(total % 60);
  }
  function normTime(hhmm, fallback) {
    if (typeof hhmm === 'string' && /^\d{1,2}:\d{2}$/.test(hhmm.trim())) {
      var p = hhmm.trim().split(':');
      var h = Math.max(0, Math.min(23, parseInt(p[0], 10) || 0));
      var m = Math.max(0, Math.min(59, parseInt(p[1], 10) || 0));
      return pad2(h) + ':' + pad2(m);
    }
    return fallback || '09:00';
  }
  function validIso(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  }
  function catForBlock(title, color) {
    var t = String(title || '').toLowerCase();
    if (/deadline|wrap-up|wrap up/.test(t)) return CAT_MAP.deadline;
    if (/sync|check-in|check in|meeting|standup|1:1/.test(t)) return CAT_MAP.meeting;
    if (/workout|run|walk|yoga|stretch|gym|swim|pilates|cycle/.test(t)) return CAT_MAP.health;
    if (/reset|rest|sleep|nap|break|unwind|quiet/.test(t)) return CAT_MAP.rest;
    if (/\bwork\b|deep focus|focus block|coding|study/.test(t)) return CAT_MAP.work;
    if (color === 'blue') return CAT_MAP.work;
    if (color === 'sand') return CAT_MAP.meeting;
    if (color === 'pink') return CAT_MAP.deadline;
    if (color === 'sage') return CAT_MAP.health;
    if (color === 'lilac') return CAT_MAP.rest;
    return CAT_MAP.personal;
  }

  // ---------- state & seeding ----------
  function getState(P) {
    P = P || A.P;
    var s = C.store.obj('s_schedule');
    if (!Array.isArray(s.items)) s.items = [];
    if (!s.hiddenCfg || typeof s.hiddenCfg !== 'object') s.hiddenCfg = {};
    if (!s.tasks || typeof s.tasks !== 'object') s.tasks = {};
    if (!s.ui || typeof s.ui !== 'object') s.ui = {};
    if (!s.gcal || typeof s.gcal !== 'object') s.gcal = { clientId: '', lastSync: null };
    if (typeof s.gcal.clientId !== 'string') s.gcal.clientId = '';
    if (!('lastSync' in s.gcal)) s.gcal.lastSync = null;
    if (['week', 'day', 'month'].indexOf(s.ui.view) < 0) s.ui.view = 'week';
    if (!validIso(s.ui.anchor)) s.ui.anchor = C.todayIso();
    if (s.ui.cat !== 'all' && !CAT_MAP[s.ui.cat]) s.ui.cat = 'all';

    seedFromPlanner(s, P);
    return s;
  }

  function seedFromPlanner(s, P) {
    var blocks = (P && P.week && Array.isArray(P.week.blocks)) ? P.week.blocks : [];
    var currentCfg = {};
    blocks.forEach(function (b) {
      if (!b || !b.day || !b.title) return;
      var dayKey = String(b.day).slice(0, 3).toLowerCase();
      if (C.DAYKEYS.indexOf(dayKey) < 0) return;
      var srcKey = 'cfg:' + b.day + ':' + (b.start || '') + ':' + b.title;
      currentCfg[srcKey] = 1;
    });

    var changed = false;
    var beforeLen = s.items.length;
    s.items = s.items.filter(function (it) {
      if (it && typeof it.src === 'string' && it.src.indexOf('cfg:') === 0 && !currentCfg[it.src]) {
        return false;
      }
      return true;
    });
    if (s.items.length !== beforeLen) changed = true;

    if (blocks.length) {
      var existingSrc = {};
      s.items.forEach(function (it) { if (it && it.src) existingSrc[it.src] = 1; });

      var ws = C.weekStart(C.today());
      blocks.forEach(function (b) {
        if (!b || !b.day || !b.title) return;
        var dayKey = String(b.day).slice(0, 3).toLowerCase();
        var idx = C.DAYKEYS.indexOf(dayKey);
        if (idx < 0) return;
        var srcKey = 'cfg:' + b.day + ':' + (b.start || '') + ':' + b.title;
        if (s.hiddenCfg[srcKey] || existingSrc[srcKey]) return;

        var start = normTime(b.start, '09:00');
        var end = normTime(b.end, minsToTime(parseMins(start) + 60));
        if (parseMins(end) <= parseMins(start)) end = minsToTime(parseMins(start) + 60);
        var cat = catForBlock(b.title, b.color);
        var anchorDate = C.iso(C.addDays(ws, idx));

        s.items.push({
          id: uid('sc'),
          title: String(b.title).trim(),
          date: anchorDate,
          allDay: false,
          start: start,
          end: end,
          category: cat.id,
          color: cat.color,
          repeat: 'weekly',
          notes: '',
          done: false,
          doneDates: {},
          src: srcKey
        });
        existingSrc[srcKey] = 1;
        changed = true;
      });
    }
    if (changed) C.store.save();
  }

  function isItemDoneOn(item, iso) {
    if (item.repeat && item.repeat !== 'none') {
      return !!(item.doneDates && item.doneDates[iso]);
    }
    return !!item.done;
  }
  function setItemDoneOn(item, iso, val) {
    if (item.repeat && item.repeat !== 'none') {
      if (!item.doneDates || typeof item.doneDates !== 'object') item.doneDates = {};
      if (val) item.doneDates[iso] = true;
      else delete item.doneDates[iso];
    } else {
      item.done = !!val;
    }
  }

  // ---------- recurrence & live external occurrences ----------
  function matchesDate(item, iso, dateObj) {
    if (!item || !validIso(item.date)) return false;
    var rep = item.repeat || 'none';
    if (rep === 'none') return item.date === iso;

    var startDate = C.parse(item.date);
    var isSeededWeekly = !!(item.src && item.src.indexOf('cfg:') === 0 && rep === 'weekly');
    if (!isSeededWeekly && iso < item.date) return false;

    if (rep === 'daily') return true;
    var d = dateObj || C.parse(iso);
    var dow = C.dow(d);
    if (rep === 'weekdays') return dow >= 0 && dow <= 4;
    if (rep === 'weekly') return dow === C.dow(startDate);
    if (rep === 'monthly') return d.getDate() === startDate.getDate();
    return item.date === iso;
  }

  function externalEventsForDate(iso, P) {
    var out = [];
    P = P || A.P;
    if (!P) return out;

    var mmdd = iso.slice(5);
    // 1. P.dates (yearly MM-DD or exact YYYY-MM-DD)
    (P.dates || []).forEach(function (d, idx) {
      if (!d || !d.date || !d.title) return;
      var s = String(d.date).trim();
      var hit = (/^\d{2}-\d{2}$/.test(s) && s === mmdd) || (/^\d{4}-\d{2}-\d{2}$/.test(s) && s === iso);
      if (!hit) return;
      var kind = d.kind || 'event';
      var isBday = kind === 'birthday' || kind === 'anniversary';
      var badge = kind === 'birthday' ? 'Birthday' : kind === 'anniversary' ? 'Anniversary' : 'Date';
      var srcScreen = (isBday && P.mod && P.mod.people) ? 'people' : 'year';
      out.push({
        id: 'ext:date:' + idx + ':' + iso,
        external: true,
        extKind: kind,
        extSource: srcScreen,
        extSourceLabel: srcScreen === 'people' ? 'People' : 'Year at a glance',
        title: d.title,
        date: iso,
        allDay: true,
        category: 'personal',
        color: isBday ? 'pink' : 'sand',
        badge: badge,
        notes: ''
      });
    });

    // 2. Live trips from travel.js (A.trips())
    if (typeof A.trips === 'function') {
      var trips = A.trips() || [];
      trips.forEach(function (tr, idx) {
        if (!tr) return;
        var sIso = tr.s ? C.iso(tr.s) : (validIso(tr.start) ? tr.start : '');
        if (!sIso) return;
        var eIso = tr.e ? C.iso(tr.e) : sIso;
        if (eIso < sIso) eIso = sIso;
        if (iso < sIso || iso > eIso) return;
        var sDate = C.parse(sIso), eDate = C.parse(eIso), curDate = C.parse(iso);
        var totalDays = C.diffDays(sDate, eDate) + 1;
        var dayNum = C.diffDays(sDate, curDate) + 1;
        var dayNote = (tr.plan && tr.plan[dayNum - 1]) ? String(tr.plan[dayNum - 1]) : '';
        out.push({
          id: 'ext:trip:' + (tr.key || idx) + ':' + iso,
          external: true,
          extKind: 'trip',
          extSource: 'travel',
          extSourceLabel: 'Travel',
          title: tr.place || 'Trip',
          date: iso,
          allDay: true,
          category: 'personal',
          color: 'sage',
          badge: totalDays > 1 ? 'Trip · Day ' + dayNum + '/' + totalDays : 'Trip',
          rangeText: sIso === eIso ? C.short(sDate) : C.short(sDate) + ' – ' + C.short(eDate),
          notes: dayNote
        });
      });
    }

    // 3. Milestones added from Year at a glance (C.store.arr('ty_marks'))
    var marks = C.store.arr('ty_marks') || [];
    marks.forEach(function (m, idx) {
      if (!m || m.d !== iso || !m.t) return;
      var k = m.k || 'milestone';
      var badge = k === 'birthday' ? 'Birthday' : k === 'event' ? 'Event' : 'Milestone';
      out.push({
        id: 'ext:mark:' + idx + ':' + iso,
        external: true,
        extKind: k,
        extSource: 'year',
        extSourceLabel: 'Year at a glance',
        title: m.t,
        date: iso,
        allDay: true,
        category: k === 'birthday' ? 'personal' : 'deadline',
        color: k === 'birthday' ? 'pink' : k === 'event' ? 'sand' : 'lilac',
        badge: badge,
        notes: ''
      });
    });

    return out;
  }

  function eventsForDate(iso, P, catFilter) {
    P = P || A.P;
    var s = getState(P);
    var dObj = C.parse(iso);
    var out = [];

    s.items.forEach(function (it) {
      if (!matchesDate(it, iso, dObj)) return;
      var cat = CAT_MAP[it.category] || CAT_MAP.personal;
      if (catFilter && catFilter !== 'all' && cat.id !== catFilter) return;
      out.push({
        id: it.id,
        item: it,
        external: false,
        title: it.title,
        date: iso,
        anchorDate: it.date,
        allDay: !!it.allDay,
        start: it.allDay ? '' : normTime(it.start, '09:00'),
        end: it.allDay ? '' : normTime(it.end, '10:00'),
        category: cat.id,
        color: it.color || cat.color,
        repeat: it.repeat || 'none',
        notes: it.notes || '',
        done: isItemDoneOn(it, iso)
      });
    });

    var ext = externalEventsForDate(iso, P);
    ext.forEach(function (ev) {
      if (catFilter && catFilter !== 'all' && ev.category !== catFilter) return;
      out.push(ev);
    });

    // Live work/personal task deadlines from tasks.js (App.tasksForDate)
    if (typeof A.tasksForDate === 'function') {
      var dayTasks = A.tasksForDate(iso) || [];
      dayTasks.forEach(function (tk) {
        if (!tk || tk.dueDate !== iso) return;
        var tCat = (tk.category && CAT_MAP[tk.category]) ? tk.category : 'deadline';
        if (catFilter && catFilter !== 'all' && tCat !== catFilter) return;
        var hasTime = !!(tk.dueTime && /^\d{1,2}:\d{2}$/.test(String(tk.dueTime).trim()));
        var tStart = hasTime ? normTime(tk.dueTime, '09:00') : '';
        var tEnd = hasTime ? minsToTime(Math.min(23 * 60 + 59, parseMins(tStart) + 30)) : '';
        out.push({
          id: 'task:' + tk.id,
          taskId: tk.id,
          isTask: true,
          external: false,
          title: tk.title || 'Untitled task',
          date: iso,
          allDay: !hasTime,
          start: tStart,
          end: tEnd,
          category: tCat,
          color: tk.color || 'pink',
          priority: tk.priority || 'med',
          status: tk.status || 'todo',
          done: tk.status === 'done',
          badge: 'Task',
          notes: tk.notes || ''
        });
      });
    }

    out.sort(function (a, b) {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      if (!a.allDay) {
        var am = parseMins(a.start), bm = parseMins(b.start);
        if (am !== bm) return am - bm;
        var ad = parseMins(a.end) - am, bd = parseMins(b.end) - bm;
        if (ad !== bd) return bd - ad;
      }
      return String(a.title).localeCompare(String(b.title));
    });

    return out;
  }

  // Expose live weekly data for today.js ("Your week" card)
  A.scheduleForWeek = function (wsDate, P) {
    P = P || A.P;
    var ws = wsDate instanceof Date ? wsDate : C.parse(validIso(wsDate) ? wsDate : C.todayIso());
    var result = [];
    for (var i = 0; i < 7; i++) {
      var iso = C.iso(C.addDays(ws, i));
      var evs = eventsForDate(iso, P, 'all').filter(function (ev) { return !ev.allDay && !ev.external; });
      result.push(evs.map(function (ev) {
        return {
          start: ev.start,
          end: ev.end,
          title: ev.title,
          color: ev.color,
          allDay: false,
          done: !!ev.done
        };
      }));
    }
    return result;
  };

  // ---------- Apple Calendar-style side-by-side overlap layout ----------
  function layoutTimedEvents(timedEvents) {
    if (!timedEvents.length) return [];
    var list = timedEvents.map(function (ev) {
      var rawStart = parseMins(ev.start);
      var rawEnd = parseMins(ev.end);
      if (rawEnd <= rawStart) rawEnd = rawStart + 30;
      var sMin = Math.max(MIN_START, Math.min(MIN_END - 15, rawStart));
      var eMin = Math.max(sMin + 25, Math.min(MIN_END, rawEnd));
      return {
        ev: ev,
        sMin: sMin,
        eMin: eMin,
        col: 0,
        cols: 1,
        span: 1
      };
    });

    list.sort(function (a, b) {
      return (a.sMin - b.sMin) || ((b.eMin - b.sMin) - (a.eMin - a.sMin)) || String(a.ev.title).localeCompare(String(b.ev.title));
    });

    // Sweep-line grouping into connected overlapping clusters
    var clusters = [];
    var curCluster = [];
    var clusterEnd = -1;
    list.forEach(function (node) {
      if (!curCluster.length || node.sMin < clusterEnd) {
        curCluster.push(node);
        if (node.eMin > clusterEnd) clusterEnd = node.eMin;
      } else {
        clusters.push(curCluster);
        curCluster = [node];
        clusterEnd = node.eMin;
      }
    });
    if (curCluster.length) clusters.push(curCluster);

    clusters.forEach(function (cluster) {
      var colEnds = [];
      cluster.forEach(function (node) {
        var placed = -1;
        for (var c = 0; c < colEnds.length; c++) {
          if (colEnds[c] <= node.sMin) { placed = c; break; }
        }
        if (placed < 0) {
          placed = colEnds.length;
          colEnds.push(node.eMin);
        } else {
          colEnds[placed] = node.eMin;
        }
        node.col = placed;
      });
      var totalCols = colEnds.length;
      cluster.forEach(function (node) {
        node.cols = totalCols;
        // Expand across adjacent free columns when nothing overlaps there
        var span = 1;
        for (var c = node.col + 1; c < totalCols; c++) {
          var blocked = cluster.some(function (other) {
            return other !== node && other.col === c && other.sMin < node.eMin && other.eMin > node.sMin;
          });
          if (blocked) break;
          span++;
        }
        node.span = span;
      });
    });

    return list.map(function (node) {
      var topPct = ((node.sMin - MIN_START) / TOTAL_MINS) * 100;
      var heightPct = ((node.eMin - node.sMin) / TOTAL_MINS) * 100;
      var leftPct = (node.col / node.cols) * 100;
      var widthPct = (node.span / node.cols) * 100;
      return {
        ev: node.ev,
        topPct: topPct,
        heightPct: heightPct,
        leftPct: leftPct,
        widthPct: widthPct,
        durationMin: node.eMin - node.sMin,
        cols: node.cols
      };
    });
  }

  // ---------- RFC 5545 .ics export ----------
  function icsEscape(str) {
    return String(str == null ? '' : str)
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }
  function icsFold(line) {
    if (line.length <= 75) return line;
    var out = line.slice(0, 75);
    var i = 75;
    while (i < line.length) {
      out += '\r\n ' + line.slice(i, i + 74);
      i += 74;
    }
    return out;
  }
  function icsDate(iso) {
    return String(iso).replace(/-/g, '');
  }
  function icsDateNext(iso) {
    return icsDate(C.iso(C.addDays(C.parse(iso), 1)));
  }
  function icsDateTime(iso, hhmm) {
    var t = normTime(hhmm, '09:00').replace(':', '');
    return icsDate(iso) + 'T' + t + '00';
  }
  function icsStamp() {
    var n = new Date();
    return n.getUTCFullYear() + pad2(n.getUTCMonth() + 1) + pad2(n.getUTCDate()) +
      'T' + pad2(n.getUTCHours()) + pad2(n.getUTCMinutes()) + pad2(n.getUTCSeconds()) + 'Z';
  }
  function rruleFor(rep) {
    if (rep === 'daily') return 'RRULE:FREQ=DAILY';
    if (rep === 'weekdays') return 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';
    if (rep === 'weekly') return 'RRULE:FREQ=WEEKLY';
    if (rep === 'monthly') return 'RRULE:FREQ=MONTHLY';
    return '';
  }

  function buildIcsText(P) {
    P = P || A.P || { name: 'Planner', year: C.today().getFullYear(), dates: [], week: { blocks: [] } };
    var s = getState(P);
    var stamp = icsStamp();
    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Your Year Planner//Schedule//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      icsFold('X-WR-CALNAME:' + icsEscape((P.name ? P.name + ' ' : '') + P.year + ' Schedule'))
    ];

    s.items.forEach(function (it) {
      if (!it || !validIso(it.date)) return;
      lines.push('BEGIN:VEVENT');
      lines.push(icsFold('UID:' + icsEscape(it.id) + '@your-year-planner'));
      lines.push('DTSTAMP:' + stamp);
      if (it.allDay) {
        lines.push('DTSTART;VALUE=DATE:' + icsDate(it.date));
        lines.push('DTEND;VALUE=DATE:' + icsDateNext(it.date));
      } else {
        var st = normTime(it.start, '09:00');
        var en = normTime(it.end, minsToTime(parseMins(st) + 60));
        if (parseMins(en) <= parseMins(st)) en = minsToTime(parseMins(st) + 30);
        lines.push('DTSTART:' + icsDateTime(it.date, st));
        lines.push('DTEND:' + icsDateTime(it.date, en));
      }
      lines.push(icsFold('SUMMARY:' + icsEscape(it.title)));
      if (it.notes) lines.push(icsFold('DESCRIPTION:' + icsEscape(it.notes)));
      var cat = CAT_MAP[it.category];
      if (cat) lines.push('CATEGORIES:' + icsEscape(cat.label));
      var rr = rruleFor(it.repeat);
      if (rr) lines.push(rr);
      if (it.done) lines.push('STATUS:COMPLETED');
      lines.push('END:VEVENT');
    });

    (P.dates || []).forEach(function (d, idx) {
      if (!d || !d.date || !d.title) return;
      var raw = String(d.date).trim();
      var yearly = /^\d{2}-\d{2}$/.test(raw);
      var iso = yearly ? (P.year + '-' + raw) : raw;
      if (!validIso(iso)) return;
      lines.push('BEGIN:VEVENT');
      lines.push('UID:yyp-date-' + idx + '-' + icsDate(iso) + '@your-year-planner');
      lines.push('DTSTAMP:' + stamp);
      lines.push('DTSTART;VALUE=DATE:' + icsDate(iso));
      lines.push('DTEND;VALUE=DATE:' + icsDateNext(iso));
      if (yearly) lines.push('RRULE:FREQ=YEARLY');
      lines.push(icsFold('SUMMARY:' + icsEscape(d.title)));
      lines.push('CATEGORIES:' + icsEscape(d.kind ? (d.kind[0].toUpperCase() + d.kind.slice(1)) : 'Date'));
      lines.push('END:VEVENT');
    });

    if (typeof A.trips === 'function') {
      (A.trips() || []).forEach(function (tr, idx) {
        if (!tr) return;
        var sIso = tr.s ? C.iso(tr.s) : (validIso(tr.start) ? tr.start : '');
        if (!sIso) return;
        var eIso = tr.e ? C.iso(tr.e) : sIso;
        if (eIso < sIso) eIso = sIso;
        lines.push('BEGIN:VEVENT');
        lines.push('UID:yyp-trip-' + (tr.key || idx) + '@your-year-planner');
        lines.push('DTSTAMP:' + stamp);
        lines.push('DTSTART;VALUE=DATE:' + icsDate(sIso));
        lines.push('DTEND;VALUE=DATE:' + icsDateNext(eIso));
        lines.push(icsFold('SUMMARY:' + icsEscape('Trip: ' + (tr.place || 'Travel'))));
        lines.push('CATEGORIES:Travel');
        lines.push('END:VEVENT');
      });
    }

    // Live work/personal tasks with dueDate from tasks.js
    if (typeof A.tasksAll === 'function') {
      (A.tasksAll() || []).forEach(function (tk, idx) {
        if (!tk || !validIso(tk.dueDate)) return;
        var hasTime = !!(tk.dueTime && /^\d{1,2}:\d{2}$/.test(String(tk.dueTime).trim()));
        lines.push('BEGIN:VEVENT');
        lines.push(icsFold('UID:yyp-task-' + icsEscape(tk.id || ('t' + idx)) + '@your-year-planner'));
        lines.push('DTSTAMP:' + stamp);
        if (hasTime) {
          var st = normTime(tk.dueTime, '09:00');
          var en = minsToTime(Math.min(23 * 60 + 59, parseMins(st) + 30));
          lines.push('DTSTART:' + icsDateTime(tk.dueDate, st));
          lines.push('DTEND:' + icsDateTime(tk.dueDate, en));
        } else {
          lines.push('DTSTART;VALUE=DATE:' + icsDate(tk.dueDate));
          lines.push('DTEND;VALUE=DATE:' + icsDateNext(tk.dueDate));
        }
        lines.push(icsFold('SUMMARY:' + icsEscape('[Deadline] ' + (tk.title || 'Task'))));
        if (tk.notes) lines.push(icsFold('DESCRIPTION:' + icsEscape(tk.notes)));
        var tCat = CAT_MAP[tk.category];
        lines.push('CATEGORIES:' + icsEscape(tCat ? tCat.label : 'Deadline'));
        if (tk.status === 'done') lines.push('STATUS:COMPLETED');
        lines.push('END:VEVENT');
      });
    }

    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }
  A.scheduleExportIcsText = buildIcsText;

  // ---------- 1-Click Google Calendar URL & RFC 5545 .ics Import ----------
  function eventGcalUrl(item) {
    if (!item || !validIso(item.date)) return '';
    var datesParam = '';
    if (item.allDay) {
      datesParam = icsDate(item.date) + '/' + icsDateNext(item.date);
    } else {
      var st = normTime(item.start, '09:00');
      var en = normTime(item.end, minsToTime(parseMins(st) + 60));
      if (parseMins(en) <= parseMins(st)) en = minsToTime(Math.min(23 * 60 + 59, parseMins(st) + 30));
      datesParam = icsDateTime(item.date, st) + '/' + icsDateTime(item.date, en);
    }
    var url = 'https://calendar.google.com/calendar/render?action=TEMPLATE' +
      '&text=' + encodeURIComponent(item.title || 'Event') +
      '&dates=' + encodeURIComponent(datesParam) +
      '&details=' + encodeURIComponent(item.notes || '');
    var rr = rruleFor(item.repeat);
    if (rr) url += '&recur=' + encodeURIComponent(rr);
    return url;
  }
  A.scheduleEventGcalUrl = eventGcalUrl;

  function icsUnescape(str) {
    return String(str == null ? '' : str)
      .replace(/\\n/gi, '\n')
      .replace(/\\,/g, ',')
      .replace(/\\;/g, ';')
      .replace(/\\\\/g, '\\');
  }

  function parseRruleStr(raw) {
    if (!raw) return 'none';
    var s = String(raw).toUpperCase().replace(/^RRULE:/, '');
    var parts = {};
    s.split(';').forEach(function (kv) {
      var eq = kv.indexOf('=');
      if (eq > 0) parts[kv.slice(0, eq).trim()] = kv.slice(eq + 1).trim();
    });
    var freq = parts.FREQ || '';
    if (freq === 'DAILY') return 'daily';
    if (freq === 'WEEKLY') {
      if (parts.BYDAY) {
        var days = parts.BYDAY.split(',').map(function (d) { return d.trim(); }).filter(Boolean).sort().join(',');
        if (days === 'FR,MO,TH,TU,WE') return 'weekdays';
      }
      return 'weekly';
    }
    if (freq === 'MONTHLY') return 'monthly';
    return 'none';
  }

  function parseIcsDateVal(val, params) {
    if (!val) return null;
    var v = String(val).trim();
    var isDateParam = /VALUE=DATE\b/i.test(params || '');
    var mDate = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
    if (mDate || isDateParam) {
      var md = /^(\d{4})(\d{2})(\d{2})/.exec(v);
      if (!md) return null;
      return { allDay: true, date: md[1] + '-' + md[2] + '-' + md[3], time: '' };
    }
    var mDt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(v);
    if (!mDt) return null;
    var y = +mDt[1], mo = +mDt[2], d = +mDt[3], hh = +mDt[4], mm = +mDt[5], ss = +(mDt[6] || 0);
    if (mDt[7]) {
      var dt = new Date(Date.UTC(y, mo - 1, d, hh, mm, ss));
      return { allDay: false, date: C.iso(dt), time: pad2(dt.getHours()) + ':' + pad2(dt.getMinutes()) };
    }
    return { allDay: false, date: mDt[1] + '-' + mDt[2] + '-' + mDt[3], time: mDt[4] + ':' + mDt[5] };
  }

  function importIcsText(icsText, P) {
    P = P || A.P;
    var s = getState(P);
    var unfolded = String(icsText || '').replace(/\r?\n[ \t]/g, '');
    var rawLines = unfolded.split(/\r?\n/);
    var inEv = false;
    var cur = null;
    var added = 0, updated = 0, skipped = 0;

    function commitEvent(ev) {
      if (!ev || !ev.dtstart || !ev.summary) { skipped++; return; }
      var title = icsUnescape(ev.summary).trim();
      if (!title) { skipped++; return; }
      var startParsed = parseIcsDateVal(ev.dtstart.val, ev.dtstart.params);
      if (!startParsed || !validIso(startParsed.date)) { skipped++; return; }
      var endParsed = ev.dtend ? parseIcsDateVal(ev.dtend.val, ev.dtend.params) : null;

      var allDay = startParsed.allDay;
      var date = startParsed.date;
      var start = allDay ? '' : normTime(startParsed.time, '09:00');
      var end = '';
      if (!allDay) {
        if (endParsed && !endParsed.allDay && endParsed.time) {
          end = normTime(endParsed.time, minsToTime(parseMins(start) + 60));
          if (parseMins(end) <= parseMins(start)) end = minsToTime(Math.min(23 * 60 + 59, parseMins(start) + 60));
        } else {
          end = minsToTime(Math.min(23 * 60 + 59, parseMins(start) + 60));
        }
      }
      var notes = ev.description ? icsUnescape(ev.description).trim() : '';
      var repeat = parseRruleStr(ev.rrule);
      var extUid = ev.uid ? icsUnescape(ev.uid).trim() : ('ics:' + date + ':' + start + ':' + title);
      var done = String(ev.status || '').toUpperCase() === 'COMPLETED';
      var cat = catForBlock(title, '');

      var existing = null;
      for (var i = 0; i < s.items.length; i++) {
        if (s.items[i] && s.items[i].gcalId && s.items[i].gcalId === extUid) {
          existing = s.items[i];
          break;
        }
      }
      if (existing) {
        existing.title = title;
        existing.date = date;
        existing.allDay = allDay;
        existing.start = start;
        existing.end = end;
        existing.notes = notes;
        existing.repeat = repeat;
        updated++;
      } else {
        s.items.push({
          id: uid('sc'),
          title: title,
          date: date,
          allDay: allDay,
          start: start,
          end: end,
          category: cat.id,
          color: cat.color,
          repeat: repeat,
          notes: notes,
          done: done,
          doneDates: {},
          src: null,
          gcalId: extUid
        });
        added++;
      }
    }

    for (var i = 0; i < rawLines.length; i++) {
      var line = rawLines[i];
      if (!line) continue;
      var upper = line.trim().toUpperCase();
      if (upper === 'BEGIN:VEVENT') { inEv = true; cur = {}; continue; }
      if (upper === 'END:VEVENT') { if (inEv) commitEvent(cur); inEv = false; cur = null; continue; }
      if (!inEv || !cur) continue;
      var colon = line.indexOf(':');
      if (colon < 0) continue;
      var left = line.slice(0, colon);
      var val = line.slice(colon + 1);
      var semi = left.indexOf(';');
      var prop = (semi >= 0 ? left.slice(0, semi) : left).trim().toUpperCase();
      var params = semi >= 0 ? left.slice(semi + 1) : '';
      if (prop === 'SUMMARY') cur.summary = val;
      else if (prop === 'DESCRIPTION') cur.description = val;
      else if (prop === 'UID') cur.uid = val;
      else if (prop === 'RRULE') cur.rrule = val;
      else if (prop === 'STATUS') cur.status = val;
      else if (prop === 'DTSTART') cur.dtstart = { val: val, params: params };
      else if (prop === 'DTEND') cur.dtend = { val: val, params: params };
    }

    if (added > 0 || updated > 0) C.store.save();
    return { added: added, updated: updated, skipped: skipped };
  }
  A.scheduleImportIcsText = importIcsText;

  // ---------- Google Calendar v3 API payload & merge helpers ----------
  function localTimeZone() {
    try {
      return (typeof Intl !== 'undefined' && Intl.DateTimeFormat && Intl.DateTimeFormat().resolvedOptions().timeZone) || 'UTC';
    } catch (e) {
      return 'UTC';
    }
  }

  function buildGcalPayload(item) {
    if (!item || typeof item !== 'object') return null;
    var isTask = (!validIso(item.date) && validIso(item.dueDate)) || ('dueDate' in item && !('allDay' in item));
    var date = isTask ? item.dueDate : item.date;
    if (!validIso(date)) return null;

    var allDay, startTime, endTime, summary;
    if (isTask) {
      var hasTime = !!(item.dueTime && /^\d{1,2}:\d{2}$/.test(String(item.dueTime).trim()));
      allDay = !hasTime;
      startTime = hasTime ? normTime(item.dueTime, '09:00') : '';
      endTime = hasTime ? minsToTime(Math.min(23 * 60 + 59, parseMins(startTime) + 30)) : '';
      summary = '[Deadline] ' + String(item.title || 'Task').trim();
    } else {
      allDay = !!item.allDay;
      startTime = allDay ? '' : normTime(item.start, '09:00');
      endTime = allDay ? '' : normTime(item.end, minsToTime(parseMins(startTime) + 60));
      if (!allDay && parseMins(endTime) <= parseMins(startTime)) {
        endTime = minsToTime(Math.min(23 * 60 + 59, parseMins(startTime) + 30));
      }
      summary = String(item.title || 'Event').trim();
    }

    var tz = localTimeZone();
    var payload = {
      summary: summary,
      start: allDay ? { date: date } : { dateTime: date + 'T' + startTime + ':00', timeZone: tz },
      end: allDay ? { date: C.iso(C.addDays(C.parse(date), 1)) } : { dateTime: date + 'T' + endTime + ':00', timeZone: tz }
    };
    if (item.notes) payload.description = String(item.notes);
    if (!isTask) {
      var rr = rruleFor(item.repeat);
      if (rr) payload.recurrence = [rr];
    }
    return payload;
  }
  A.scheduleBuildGcalPayload = buildGcalPayload;

  function parseGcalDateObj(obj) {
    if (!obj || typeof obj !== 'object') return null;
    if (obj.date && validIso(obj.date)) return { allDay: true, date: obj.date, time: '' };
    if (obj.dateTime) {
      var raw = String(obj.dateTime);
      var dt = new Date(raw);
      if (!isNaN(dt.getTime())) {
        return { allDay: false, date: C.iso(dt), time: pad2(dt.getHours()) + ':' + pad2(dt.getMinutes()) };
      }
      var m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(raw);
      if (m) return { allDay: false, date: m[1], time: m[2] };
    }
    return null;
  }

  function mergeGcalEvents(gcalEvents) {
    var list = Array.isArray(gcalEvents) ? gcalEvents : [];
    var s = getState(A.P);
    var added = 0, updated = 0, skipped = 0;

    list.forEach(function (ge) {
      if (!ge || ge.status === 'cancelled' || !ge.start) { skipped++; return; }
      var st = parseGcalDateObj(ge.start);
      if (!st || !validIso(st.date)) { skipped++; return; }
      var en = parseGcalDateObj(ge.end);
      var allDay = st.allDay;
      var date = st.date;
      var start = allDay ? '' : normTime(st.time, '09:00');
      var end = '';
      if (!allDay) {
        if (en && !en.allDay && en.time) {
          end = normTime(en.time, minsToTime(parseMins(start) + 60));
          if (parseMins(end) <= parseMins(start)) end = minsToTime(Math.min(23 * 60 + 59, parseMins(start) + 60));
        } else {
          end = minsToTime(Math.min(23 * 60 + 59, parseMins(start) + 60));
        }
      }
      var title = String(ge.summary || '(No title)').trim();
      var notes = String(ge.description || '').trim();
      var rruleRaw = '';
      if (Array.isArray(ge.recurrence)) {
        for (var r = 0; r < ge.recurrence.length; r++) {
          if (/^RRULE:/i.test(String(ge.recurrence[r]))) { rruleRaw = ge.recurrence[r]; break; }
        }
      }
      var repeat = parseRruleStr(rruleRaw);
      var gid = ge.id ? String(ge.id) : ('gcal:' + date + ':' + start + ':' + title);
      var cat = catForBlock(title, '');

      var existing = null;
      for (var i = 0; i < s.items.length; i++) {
        if (s.items[i] && s.items[i].gcalId && s.items[i].gcalId === gid) {
          existing = s.items[i];
          break;
        }
      }
      if (existing) {
        existing.title = title;
        existing.date = date;
        existing.allDay = allDay;
        existing.start = start;
        existing.end = end;
        existing.notes = notes;
        existing.repeat = repeat;
        updated++;
      } else {
        s.items.push({
          id: uid('sc'),
          title: title,
          date: date,
          allDay: allDay,
          start: start,
          end: end,
          category: cat.id,
          color: cat.color,
          repeat: repeat,
          notes: notes,
          done: false,
          doneDates: {},
          src: null,
          gcalId: gid
        });
        added++;
      }
    });

    s.gcal.lastSync = new Date().toISOString();
    if (added > 0 || updated > 0) C.store.save();
    return { added: added, updated: updated, skipped: skipped };
  }
  A.scheduleMergeGcalEvents = mergeGcalEvents;

  // ---------- rendering helpers ----------
  function rangeTitle(view, anchorDate) {
    if (view === 'day') {
      return C.DAYS[C.dow(anchorDate)] + ', ' + anchorDate.getDate() + ' ' + C.MONTHS[anchorDate.getMonth()] + ' ' + anchorDate.getFullYear();
    }
    if (view === 'month') {
      return C.MONTHS[anchorDate.getMonth()] + ' ' + anchorDate.getFullYear();
    }
    var ws = C.weekStart(anchorDate);
    var we = C.addDays(ws, 6);
    if (ws.getMonth() === we.getMonth()) {
      return ws.getDate() + ' – ' + we.getDate() + ' ' + C.MONTHS[ws.getMonth()] + ' ' + ws.getFullYear();
    }
    if (ws.getFullYear() === we.getFullYear()) {
      return ws.getDate() + ' ' + C.MON[ws.getMonth()] + ' – ' + we.getDate() + ' ' + C.MON[we.getMonth()] + ' ' + we.getFullYear();
    }
    return ws.getDate() + ' ' + C.MON[ws.getMonth()] + ' ' + ws.getFullYear() + ' – ' + we.getDate() + ' ' + C.MON[we.getMonth()] + ' ' + we.getFullYear();
  }

  function nowIndicatorHtml(visibleIso) {
    if (visibleIso !== C.todayIso()) return '';
    var n = new Date();
    var mins = n.getHours() * 60 + n.getMinutes();
    if (mins < MIN_START || mins > MIN_END) return '';
    var pct = ((mins - MIN_START) / TOTAL_MINS) * 100;
    return '<div class="sc-now-line" data-sc-now="1" style="top:' + pct.toFixed(3) + '%" aria-hidden="true"><span class="sc-now-dot"></span></div>';
  }

  function renderAllDayPill(ev) {
    if (ev.isTask) {
      var tCls = 'sc-allday-pill is-task tone-' + ev.color + (ev.done ? ' is-done' : '') + (ev.priority === 'high' ? ' is-high' : '');
      var prio = ev.priority === 'high' ? '<span class="sc-prio-dot" title="High priority" aria-hidden="true"></span>' : '';
      return '<div class="' + tCls + '" title="' + esc(ev.title) + '">' +
        '<button type="button" class="sc-tk-chk" data-act="scTaskItemToggle" data-task-id="' + esc(ev.taskId) + '" aria-label="Toggle task ' + esc(ev.title) + '" aria-pressed="' + !!ev.done + '">' + A.check(ev.done) + '</button>' +
        '<button type="button" class="sc-tk-body" data-act="scTaskItemEdit" data-task-id="' + esc(ev.taskId) + '">' +
          prio + '<span class="sc-pill-badge">Task</span><span class="sc-pill-t">' + esc(ev.title) + '</span>' +
        '</button>' +
      '</div>';
    }
    var cls = 'sc-allday-pill tone-' + ev.color + (ev.done ? ' is-done' : '') + (ev.external ? ' is-ext' : '');
    var act = ev.external ? 'scExtOpen' : 'scEditOpen';
    var attrs = ev.external
      ? 'data-act="' + act + '" data-ext="' + esc(ev.id) + '" data-date="' + esc(ev.date) + '"'
      : 'data-act="' + act + '" data-id="' + esc(ev.id) + '" data-date="' + esc(ev.date) + '"';
    var badge = ev.badge ? '<span class="sc-pill-badge">' + esc(ev.badge) + '</span>' : '';
    var chk = !ev.external && ev.done ? '<span class="sc-ev-chk" aria-hidden="true">' + I('check') + '</span>' : '';
    return '<button type="button" class="' + cls + '" ' + attrs + ' title="' + esc(ev.title) + '">' +
      chk + badge + '<span class="sc-pill-t">' + esc(ev.title) + '</span></button>';
  }

  function renderTimedBlock(box) {
    var ev = box.ev;
    var shortCls = box.durationMin <= 45 ? ' is-short' : '';
    var narrowCls = box.cols >= 3 ? ' is-narrow' : '';
    var style = 'top:' + box.topPct.toFixed(3) + '%;' +
      'height:' + box.heightPct.toFixed(3) + '%;' +
      'left:calc(' + box.leftPct.toFixed(3) + '% + 2px);' +
      'width:calc(' + box.widthPct.toFixed(3) + '% - 4px);';

    if (ev.isTask) {
      var tCls = 'sc-ev is-task tone-' + ev.color + shortCls + narrowCls + (ev.done ? ' is-done' : '') + (ev.priority === 'high' ? ' is-high' : '');
      return '<div class="' + tCls + '" style="' + style + '">' +
        '<div class="sc-ev-top">' +
          '<button type="button" class="sc-tk-chk" data-act="scTaskItemToggle" data-task-id="' + esc(ev.taskId) + '" aria-label="Toggle task ' + esc(ev.title) + '" aria-pressed="' + !!ev.done + '">' + A.check(ev.done) + '</button>' +
          '<button type="button" class="sc-tk-body" data-act="scTaskItemEdit" data-task-id="' + esc(ev.taskId) + '"><b class="sc-ev-t">' + esc(ev.title) + '</b></button>' +
        '</div>' +
        '<button type="button" class="sc-tk-time-btn" data-act="scTaskItemEdit" data-task-id="' + esc(ev.taskId) + '"><span class="sc-ev-time">Due ' + esc(ev.start) + '</span></button>' +
      '</div>';
    }

    var cls = 'sc-ev tone-' + ev.color + shortCls + narrowCls + (ev.done ? ' is-done' : '');
    var repTag = (ev.repeat && ev.repeat !== 'none') ? '<span class="sc-ev-rep" title="' + esc(REPEAT_LABEL[ev.repeat] || 'Repeating') + '" aria-hidden="true">↻</span>' : '';
    var chk = ev.done ? '<span class="sc-ev-chk" aria-hidden="true">' + I('check') + '</span>' : '';
    var aria = ev.title + ', ' + ev.start + ' to ' + ev.end + (ev.done ? ', completed' : '');
    return '<button type="button" class="' + cls + '" style="' + style + '" data-act="scEditOpen" data-id="' + esc(ev.id) + '" data-date="' + esc(ev.date) + '" aria-label="' + esc(aria) + '">' +
      '<span class="sc-ev-top">' + chk + '<b class="sc-ev-t">' + esc(ev.title) + '</b>' + repTag + '</span>' +
      '<span class="sc-ev-time">' + esc(ev.start) + ' – ' + esc(ev.end) + '</span>' +
      '</button>';
  }

  function renderHourGutter() {
    var rows = '';
    for (var h = H_START; h < H_END; h++) {
      rows += '<div class="sc-hour-lbl"><span>' + pad2(h) + ':00</span></div>';
    }
    return '<div class="sc-gutter" aria-hidden="true">' + rows + '</div>';
  }

  function renderDayColumnSlots(iso, dayLabel) {
    var slots = '';
    for (var h = H_START; h < H_END; h++) {
      var hh = pad2(h) + ':00';
      slots += '<button type="button" class="sc-slot" data-act="scSlotClick" data-date="' + iso + '" data-hour="' + h + '" aria-label="Add event on ' + esc(dayLabel) + ' at ' + hh + '"></button>';
    }
    return slots;
  }

  // ---------- toolbar & category bar ----------
  function renderToolbar(P, s, anchorDate) {
    var view = s.ui.view;
    var title = rangeTitle(view, anchorDate);
    var viewBtns = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']].map(function (v) {
      var on = view === v[0];
      return '<button type="button" class="sc-seg-btn' + (on ? ' on' : '') + '" data-act="scView" data-v="' + v[0] + '" aria-pressed="' + on + '">' + v[1] + '</button>';
    }).join('');

    var catPills = '<button type="button" class="sc-cat-pill' + (s.ui.cat === 'all' ? ' on' : '') + '" data-act="scCat" data-c="all" aria-pressed="' + (s.ui.cat === 'all') + '">All</button>' +
      CATS.map(function (c) {
        var on = s.ui.cat === c.id;
        return '<button type="button" class="sc-cat-pill tone-' + c.color + (on ? ' on' : '') + '" data-act="scCat" data-c="' + c.id + '" aria-pressed="' + on + '"><i class="sc-cat-dot" aria-hidden="true"></i>' + esc(c.label) + '</button>';
      }).join('');

    return '<header class="sc-head">' +
      '<div class="sc-toolbar" role="toolbar" aria-label="Schedule controls" focusgroup="toolbar wrap">' +
        '<div class="sc-tb-left">' +
          '<div class="sc-seg" role="group" aria-label="Calendar view">' + viewBtns + '</div>' +
          '<div class="sc-nav-grp" role="group" aria-label="Date navigation">' +
            '<button type="button" class="sc-tbtn sc-icon-only" data-act="scPrev" aria-label="Previous ' + view + '">' + I('left') + '</button>' +
            '<button type="button" class="sc-tbtn sc-today-btn" data-act="scToday">Today</button>' +
            '<button type="button" class="sc-tbtn sc-icon-only" data-act="scNext" aria-label="Next ' + view + '">' + I('right') + '</button>' +
          '</div>' +
        '</div>' +
        '<h1 class="sc-range-title">' + esc(title) + '</h1>' +
        '<div class="sc-tb-right">' +
          '<button type="button" class="sc-tbtn sc-gcal-btn' + (getActiveGcalToken() ? ' is-conn' : '') + '" data-act="scGcalOpen" title="Sync with Google Calendar">' + I('calendar') + '<span>Google Calendar</span></button>' +
          '<button type="button" class="sc-tbtn sc-btn sc-clear-btn" data-act="scClearAllOpen" aria-disabled="' + (s.items.length === 0 ? 'true' : 'false') + '" title="Clear all scheduled events">' + I('trash') + '<span>Clear all</span></button>' +
          '<button type="button" class="sc-tbtn sc-export-btn" data-act="scExportIcs">' + I('download') + '<span>Export .ics</span></button>' +
          '<button type="button" class="btn btn-soft sc-add-btn" data-act="scAddOpen" data-date="' + esc(s.ui.anchor) + '">' + I('plus') + '<span>Add</span></button>' +
        '</div>' +
      '</div>' +
      '<div class="sc-cats" role="group" aria-label="Filter by category">' + catPills + '</div>' +
      '<div class="sr-only" id="sc-live" role="status" aria-live="polite" aria-atomic="true"></div>' +
    '</header>';
  }

  // ---------- 1. WEEK VIEW ----------
  function renderWeekView(P, s, anchorDate) {
    var ws = C.weekStart(anchorDate);
    var todayIso = C.todayIso();
    var busyDays = (P.week && P.week.busy_days) || [];
    var days = [];

    for (var i = 0; i < 7; i++) {
      var d = C.addDays(ws, i);
      var iso = C.iso(d);
      var dk = C.DAYKEYS[i];
      var evs = eventsForDate(iso, P, s.ui.cat);
      days.push({
        date: d,
        iso: iso,
        key: dk,
        shortDay: C.DAYS[i].slice(0, 3),
        label: C.DAYS[i] + ' ' + d.getDate() + ' ' + C.MON[d.getMonth()],
        isToday: iso === todayIso,
        isBusy: busyDays.indexOf(dk) >= 0,
        allDay: evs.filter(function (e) { return e.allDay; }),
        timed: evs.filter(function (e) { return !e.allDay; })
      });
    }

    var dayHeaders = days.map(function (day) {
      return '<div class="sc-wk-dh' + (day.isToday ? ' is-today' : '') + (day.isBusy ? ' is-busy' : '') + '">' +
        '<button type="button" class="sc-wk-dh-btn" data-act="scJumpDay" data-date="' + day.iso + '" aria-label="Open ' + esc(day.label) + ' in day view">' +
          '<span class="sc-wk-dow">' + day.shortDay + '</span>' +
          '<b class="sc-wk-num">' + day.date.getDate() + '</b>' +
        '</button>' +
        (day.isBusy ? '<span class="sc-busy-dot" title="Fuller work day" aria-hidden="true"></span>' : '') +
      '</div>';
    }).join('');

    var allDayCells = days.map(function (day) {
      var pills = day.allDay.map(renderAllDayPill).join('');
      return '<div class="sc-wk-ad-cell' + (day.isToday ? ' is-today' : '') + (day.isBusy ? ' is-busy' : '') + '">' +
        pills +
        '<button type="button" class="sc-ad-plus" data-act="scAddOpen" data-date="' + day.iso + '" data-allday="1" aria-label="Add all-day event on ' + esc(day.label) + '">+</button>' +
      '</div>';
    }).join('');

    var cols = days.map(function (day) {
      var laidOut = layoutTimedEvents(day.timed);
      var blocks = laidOut.map(renderTimedBlock).join('');
      return '<div class="sc-day-col' + (day.isToday ? ' is-today' : '') + (day.isBusy ? ' is-busy' : '') + '" data-date="' + day.iso + '">' +
        '<div class="sc-slots">' + renderDayColumnSlots(day.iso, day.label) + '</div>' +
        '<div class="sc-ev-layer">' + blocks + '</div>' +
        nowIndicatorHtml(day.iso) +
      '</div>';
    }).join('');

    var weekNote = (P.week && P.week.note)
      ? '<p class="sc-week-note">' + esc(P.week.note) + '</p>'
      : '';

    return '<div class="sc-week-wrap">' +
      '<div class="sc-week-scroll">' +
        '<div class="sc-week-inner">' +
          '<div class="sc-wk-head-row"><div class="sc-gutter-head"><span>Time</span></div>' + dayHeaders + '</div>' +
          '<div class="sc-wk-ad-row"><div class="sc-gutter-ad">All day</div>' + allDayCells + '</div>' +
          '<div class="sc-timeline-scroll" id="sc-timeline-scroll">' +
            '<div class="sc-week-grid">' + renderHourGutter() + cols + '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      weekNote +
    '</div>';
  }

  // ---------- 2. DAY VIEW ----------
  function renderMiniMonth(P, s, anchorDate) {
    if (!miniMonthState) {
      miniMonthState = { y: anchorDate.getFullYear(), m: anchorDate.getMonth() };
    }
    var y = miniMonthState.y, m = miniMonthState.m;
    var first = new Date(y, m, 1);
    var startOffset = C.dow(first);
    var gridStart = C.addDays(first, -startOffset);
    var todayIso = C.todayIso();
    var selectedIso = s.ui.anchor;

    var cells = '';
    for (var i = 0; i < 42; i++) {
      var d = C.addDays(gridStart, i);
      var iso = C.iso(d);
      var inMonth = d.getMonth() === m;
      var evs = eventsForDate(iso, P, 'all');
      var hasEv = evs.length > 0;
      var cls = 'sc-mm-day' + (!inMonth ? ' is-out' : '') + (iso === todayIso ? ' is-today' : '') + (iso === selectedIso ? ' is-sel' : '') + (hasEv ? ' has-ev' : '');
      cells += '<button type="button" class="' + cls + '" data-act="scJumpDay" data-date="' + iso + '" aria-label="' + esc(C.nice(d)) + (hasEv ? ', ' + evs.length + ' events' : '') + '"' + (iso === selectedIso ? ' aria-current="date"' : '') + '>' +
        '<span>' + d.getDate() + '</span>' +
        (hasEv ? '<i class="sc-mm-dot" aria-hidden="true"></i>' : '') +
      '</button>';
    }

    return '<section class="sc-side-card sc-mini-cal" aria-label="Mini calendar">' +
      '<div class="sc-mm-head">' +
        '<button type="button" class="sc-mm-nav" data-act="scMiniPrev" aria-label="Previous month">' + I('left') + '</button>' +
        '<h2 class="sc-mm-title">' + C.MONTHS[m] + ' ' + y + '</h2>' +
        '<button type="button" class="sc-mm-nav" data-act="scMiniNext" aria-label="Next month">' + I('right') + '</button>' +
      '</div>' +
      '<div class="sc-mm-dows" aria-hidden="true"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div>' +
      '<div class="sc-mm-grid">' + cells + '</div>' +
    '</section>';
  }

  function renderDayTop3(iso) {
    var d = A.day(iso) || {};
    var list = d.top3 || [];
    var placeholders = ['The one thing that matters most', 'Something kind for future you', 'A small win'];
    var rows = '';
    for (var i = 0; i < 3; i++) {
      var it = list[i] || {};
      rows += '<li class="sc-t3-row' + (it.d ? ' done' : '') + '">' +
        '<button type="button" class="sc-t3-chk" data-act="scTop3Toggle" data-date="' + iso + '" data-i="' + i + '" aria-label="Mark priority ' + (i + 1) + ' done" aria-pressed="' + !!it.d + '">' + A.check(it.d) + '</button>' +
        '<input type="text" class="sc-t3-in" value="' + esc(it.t || '') + '" placeholder="' + placeholders[i] + '" data-in="scTop3Text" data-date="' + iso + '" data-i="' + i + '" aria-label="Top priority ' + (i + 1) + '">' +
      '</li>';
    }
    return '<section class="sc-side-card sc-top3-card">' +
      '<header class="sc-side-ch"><h2 class="sc-side-t">' + (A.blush() ? 'top 3 for this day' : 'Top 3 for this day') + '</h2></header>' +
      '<ol class="sc-t3-list">' + rows + '</ol>' +
    '</section>';
  }

  function renderDayTasks(s, iso) {
    var list = Array.isArray(s.tasks[iso]) ? s.tasks[iso] : [];
    var items = list.map(function (tk) {
      return '<li class="sc-task-row' + (tk.done ? ' done' : '') + '">' +
        '<button type="button" class="sc-task-chk" data-act="scTaskToggle" data-date="' + iso + '" data-tid="' + esc(tk.id) + '" aria-label="Toggle ' + esc(tk.text) + '" aria-pressed="' + !!tk.done + '">' + A.check(tk.done) + '</button>' +
        '<span class="sc-task-txt">' + esc(tk.text) + '</span>' +
        '<button type="button" class="sc-task-del" data-act="scTaskDel" data-date="' + iso + '" data-tid="' + esc(tk.id) + '" aria-label="Remove ' + esc(tk.text) + '">' + I('close') + '</button>' +
      '</li>';
    }).join('');

    return '<section class="sc-side-card sc-tasks-card">' +
      '<header class="sc-side-ch"><h2 class="sc-side-t">' + (A.blush() ? 'day tasks' : 'Day tasks') + '</h2>' +
        (list.length ? '<span class="sc-task-cnt">' + list.filter(function (x) { return x.done; }).length + '/' + list.length + '</span>' : '') +
      '</header>' +
      (items ? '<ul class="sc-task-list">' + items + '</ul>' : '<p class="sc-empty-sm">Quick checklist for this day.</p>') +
      '<div class="sc-task-add">' +
        '<input type="text" id="sc-task-in" class="sc-task-in" data-sc-enter="scTaskAdd" data-date="' + iso + '" placeholder="Add a task..." aria-label="Add a task for this day">' +
        '<button type="button" class="sc-task-add-btn" data-act="scTaskAdd" data-date="' + iso + '" aria-label="Add task">' + I('plus') + '</button>' +
      '</div>' +
    '</section>';
  }

  function renderDayDeadlines(iso) {
    if (typeof A.tasksForDate !== 'function') return '';
    var list = A.tasksForDate(iso) || [];
    var allLink = (A.go && A.go('tasks', A.blush() ? 'all tasks' : 'All tasks')) ||
      (A.screens && A.screens.tasks ? '<a class="go-link" href="#/tasks">' + (A.blush() ? 'all tasks' : 'All tasks') + '</a>' : '');
    var items = list.map(function (tk) {
      var done = tk.status === 'done';
      var prio = tk.priority === 'high' ? '<span class="sc-dl-prio is-high">High</span>' : '';
      var tm = tk.dueTime ? '<span class="sc-dl-time">' + esc(tk.dueTime) + '</span>' : '';
      return '<li class="sc-dl-row' + (done ? ' done' : '') + '">' +
        '<button type="button" class="sc-task-chk" data-act="scTaskItemToggle" data-task-id="' + esc(tk.id) + '" aria-label="Toggle ' + esc(tk.title) + '" aria-pressed="' + done + '">' + A.check(done) + '</button>' +
        '<button type="button" class="sc-dl-btn" data-act="scTaskItemEdit" data-task-id="' + esc(tk.id) + '">' +
          '<span class="sc-dl-title">' + esc(tk.title) + '</span>' +
          (tm || prio ? '<span class="sc-dl-meta">' + tm + prio + '</span>' : '') +
        '</button>' +
      '</li>';
    }).join('');

    return '<section class="sc-side-card sc-deadlines-card">' +
      '<header class="sc-side-ch"><h2 class="sc-side-t">' + (A.blush() ? 'deadlines due today' : 'Deadlines due today') + '</h2>' + allLink + '</header>' +
      (items ? '<ul class="sc-dl-list">' + items + '</ul>' : '<p class="sc-empty-sm">No task deadlines due on this day.</p>') +
    '</section>';
  }

  function renderDayView(P, s, anchorDate) {
    var iso = s.ui.anchor;
    var todayIso = C.todayIso();
    var isToday = iso === todayIso;
    var dk = C.DAYKEYS[C.dow(anchorDate)];
    var isBusy = ((P.week && P.week.busy_days) || []).indexOf(dk) >= 0;
    var evs = eventsForDate(iso, P, s.ui.cat);
    var allDay = evs.filter(function (e) { return e.allDay; });
    var timed = evs.filter(function (e) { return !e.allDay; });
    var laidOut = layoutTimedEvents(timed);
    var dayLabel = C.nice(anchorDate);

    var adHtml = allDay.length
      ? allDay.map(renderAllDayPill).join('')
      : '<span class="sc-ad-empty">No all-day items or deadlines</span>';

    return '<div class="sc-day-layout">' +
      '<div class="sc-day-main">' +
        '<div class="sc-day-bar">' +
          '<div class="sc-day-bar-l">' +
            (isToday ? '<span class="sc-badge-today">Today</span>' : '') +
            (isBusy ? '<span class="sc-badge-busy">Fuller work day</span>' : '') +
            '<span class="sc-day-count">' + evs.length + (evs.length === 1 ? ' item' : ' items') + '</span>' +
          '</div>' +
          '<button type="button" class="sc-link-btn" data-act="scAddOpen" data-date="' + iso + '" data-allday="1">+ All-day / deadline</button>' +
        '</div>' +
        '<div class="sc-day-ad-strip">' +
          '<span class="sc-day-ad-lbl">All day</span>' +
          '<div class="sc-day-ad-pills">' + adHtml + '</div>' +
        '</div>' +
        '<div class="sc-timeline-scroll sc-day-scroll" id="sc-timeline-scroll">' +
          '<div class="sc-day-grid">' +
            renderHourGutter() +
            '<div class="sc-day-col sc-day-col-single' + (isToday ? ' is-today' : '') + (isBusy ? ' is-busy' : '') + '" data-date="' + iso + '">' +
              '<div class="sc-slots">' + renderDayColumnSlots(iso, dayLabel) + '</div>' +
              '<div class="sc-ev-layer">' + laidOut.map(renderTimedBlock).join('') + '</div>' +
              nowIndicatorHtml(iso) +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<aside class="sc-day-side">' +
        renderMiniMonth(P, s, anchorDate) +
        renderDayTop3(iso) +
        renderDayDeadlines(iso) +
        renderDayTasks(s, iso) +
      '</aside>' +
    '</div>';
  }

  // ---------- 3. MONTH VIEW ----------
  function renderMonthView(P, s, anchorDate) {
    var y = anchorDate.getFullYear(), m = anchorDate.getMonth();
    var first = new Date(y, m, 1);
    var last = new Date(y, m + 1, 0);
    var startOffset = C.dow(first);
    var endOffset = 6 - C.dow(last);
    var totalCells = startOffset + last.getDate() + endOffset;
    var gridStart = C.addDays(first, -startOffset);
    var todayIso = C.todayIso();
    var busyDays = (P.week && P.week.busy_days) || [];

    var headers = C.DAYS.map(function (d) {
      return '<div class="sc-mo-dh">' + d.slice(0, 3) + '</div>';
    }).join('');

    var cells = '';
    for (var i = 0; i < totalCells; i++) {
      var d = C.addDays(gridStart, i);
      var iso = C.iso(d);
      var inMonth = d.getMonth() === m;
      var isToday = iso === todayIso;
      var isBusy = busyDays.indexOf(C.DAYKEYS[C.dow(d)]) >= 0;
      var evs = eventsForDate(iso, P, s.ui.cat);
      var visible = evs.slice(0, 3);
      var extra = evs.length - visible.length;

      var pills = visible.map(function (ev) {
        if (ev.isTask) {
          var tCls = 'sc-mo-pill is-task tone-' + ev.color + (ev.allDay ? ' is-allday' : '') + (ev.done ? ' is-done' : '');
          var tTime = !ev.allDay && ev.start ? '<span class="sc-mo-t">' + esc(ev.start) + '</span>' : '';
          return '<div class="' + tCls + '" title="' + esc(ev.title) + '">' +
            '<button type="button" class="sc-tk-chk sc-tk-chk-sm" data-act="scTaskItemToggle" data-task-id="' + esc(ev.taskId) + '" aria-label="Toggle task ' + esc(ev.title) + '" aria-pressed="' + !!ev.done + '">' + A.check(ev.done) + '</button>' +
            '<button type="button" class="sc-tk-body" data-act="scTaskItemEdit" data-task-id="' + esc(ev.taskId) + '">' +
              tTime + '<span class="sc-mo-lbl">' + esc(ev.title) + '</span>' +
            '</button>' +
          '</div>';
        }
        var cls = 'sc-mo-pill tone-' + ev.color + (ev.allDay ? ' is-allday' : '') + (ev.done ? ' is-done' : '');
        var act = ev.external ? 'scExtOpen' : 'scEditOpen';
        var attrs = ev.external
          ? 'data-act="' + act + '" data-ext="' + esc(ev.id) + '" data-date="' + iso + '"'
          : 'data-act="' + act + '" data-id="' + esc(ev.id) + '" data-date="' + iso + '"';
        var timePrefix = !ev.allDay && ev.start ? '<span class="sc-mo-t">' + esc(ev.start) + '</span>' : '';
        return '<button type="button" class="' + cls + '" ' + attrs + ' title="' + esc(ev.title) + '">' +
          timePrefix + '<span class="sc-mo-lbl">' + esc(ev.title) + '</span></button>';
      }).join('');

      var moreBtn = extra > 0
        ? '<button type="button" class="sc-mo-more" data-act="scJumpDay" data-date="' + iso + '">+' + extra + ' more</button>'
        : '';

      cells += '<div class="sc-mo-cell' + (!inMonth ? ' is-out' : '') + (isToday ? ' is-today' : '') + (isBusy ? ' is-busy' : '') + '" data-date="' + iso + '">' +
        '<div class="sc-mo-cell-top">' +
          '<button type="button" class="sc-mo-num" data-act="scJumpDay" data-date="' + iso + '" aria-label="Open ' + esc(C.nice(d)) + '">' + d.getDate() + '</button>' +
          '<button type="button" class="sc-mo-add" data-act="scAddOpen" data-date="' + iso + '" aria-label="Add event on ' + esc(C.nice(d)) + '">+</button>' +
        '</div>' +
        '<div class="sc-mo-events" data-act="scAddOpen" data-date="' + iso + '">' + pills + moreBtn + '</div>' +
      '</div>';
    }

    return '<div class="sc-month-wrap">' +
      '<div class="sc-mo-head">' + headers + '</div>' +
      '<div class="sc-mo-grid">' + cells + '</div>' +
    '</div>';
  }

  // ---------- modals ----------
  function openEventModal(opts) {
    opts = opts || {};
    var s = getState(A.P);
    var item = opts.id ? s.items.filter(function (x) { return x.id === opts.id; })[0] : null;
    var occDate = validIso(opts.date) ? opts.date : (item ? item.date : s.ui.anchor);
    var isEdit = !!item;

    var title = item ? item.title : '';
    var date = item ? item.date : occDate;
    var allDay = item ? !!item.allDay : !!opts.allDay;
    var start = item ? normTime(item.start, '09:00') : normTime(opts.start, '09:00');
    var end = item ? normTime(item.end, '10:00') : normTime(opts.end, minsToTime(parseMins(start) + 60));
    var category = item && CAT_MAP[item.category] ? item.category : (opts.category && CAT_MAP[opts.category] ? opts.category : 'work');
    var repeat = item && REPEAT_LABEL[item.repeat] ? item.repeat : 'none';
    var notes = item ? (item.notes || '') : '';
    var done = item ? isItemDoneOn(item, occDate) : false;

    var catButtons = CATS.map(function (c) {
      var on = c.id === category;
      return '<button type="button" class="sc-m-cat tone-' + c.color + (on ? ' on' : '') + '" data-act="scPickCat" data-c="' + c.id + '" aria-pressed="' + on + '">' +
        '<i class="sc-cat-dot" aria-hidden="true"></i>' + esc(c.label) + '</button>';
    }).join('');

    var repOpts = REPEATS.map(function (r) {
      return '<option value="' + r.id + '"' + (r.id === repeat ? ' selected' : '') + '>' + esc(r.label) + '</option>';
    }).join('');

    var html = '<div class="sc-modal" data-edit-id="' + esc(isEdit ? item.id : '') + '" data-occ-date="' + esc(occDate) + '" data-cat="' + esc(category) + '">' +
      '<h2 class="sc-m-title">' + (isEdit ? (A.blush() ? 'edit event' : 'Edit event') : (A.blush() ? 'new event' : 'New event')) + '</h2>' +
      '<div class="sc-m-form">' +
        '<label class="sc-m-field">' +
          '<span>Title</span>' +
          '<input type="text" id="sc-f-title" value="' + esc(title) + '" placeholder="Deep work, Dentist, Project deadline..." data-autofocus data-sc-enter="scSave">' +
        '</label>' +
        '<div class="sc-m-row">' +
          '<label class="sc-m-field"><span>Date</span><input type="date" id="sc-f-date" value="' + esc(date) + '"></label>' +
          '<label class="sc-m-check"><input type="checkbox" id="sc-f-allday" data-in="scToggleAllDay"' + (allDay ? ' checked' : '') + '><span>All-day / Deadline</span></label>' +
        '</div>' +
        '<div class="sc-m-row sc-m-times' + (allDay ? ' is-hidden' : '') + '" id="sc-f-times">' +
          '<label class="sc-m-field"><span>Start</span><input type="time" id="sc-f-start" value="' + esc(start) + '"' + (allDay ? ' disabled' : '') + '></label>' +
          '<label class="sc-m-field"><span>End</span><input type="time" id="sc-f-end" value="' + esc(end) + '"' + (allDay ? ' disabled' : '') + '></label>' +
        '</div>' +
        '<div class="sc-m-field">' +
          '<span>Category</span>' +
          '<div class="sc-m-cats" role="group" aria-label="Category">' + catButtons + '</div>' +
        '</div>' +
        '<label class="sc-m-field">' +
          '<span>Repeat</span>' +
          '<select id="sc-f-repeat">' + repOpts + '</select>' +
        '</label>' +
        '<label class="sc-m-field">' +
          '<span>Notes</span>' +
          '<textarea id="sc-f-notes" rows="2" placeholder="Location, prep notes, link...">' + esc(notes) + '</textarea>' +
        '</label>' +
      '</div>' +
      '<div class="sc-m-actions">' +
        '<button type="button" class="btn btn-soft sc-m-save" data-act="scSave">' + I('check') + (isEdit ? 'Save changes' : 'Add event') + '</button>' +
        (isEdit ? '<button type="button" class="btn ' + (done ? 'btn-on' : 'sc-m-done-btn') + '" data-act="scToggleDone" data-id="' + esc(item.id) + '" data-date="' + esc(occDate) + '" aria-pressed="' + done + '">' + I('check') + (done ? 'Completed' : 'Mark complete') + '</button>' : '') +
        (isEdit && eventGcalUrl(item) ? '<a class="sc-m-gcal" href="' + esc(eventGcalUrl(item)) + '" target="_blank" rel="noopener noreferrer">' + I('calendar') + 'Add to Google Calendar</a>' : '') +
        (isEdit ? '<button type="button" class="sc-m-del" data-act="scDelete" data-id="' + esc(item.id) + '">' + I('trash') + 'Delete</button>' : '') +
      '</div>' +
    '</div>';

    A.modal(html);
  }

  function openGcalModal() {
    var s = getState(A.P);
    var isFile = (typeof location !== 'undefined' && location.protocol === 'file:');
    var origin = isFile ? 'http://localhost:8080' : (typeof location !== 'undefined' ? location.origin : 'http://localhost:8080');
    var activeToken = getActiveGcalToken();
    var connected = !!activeToken;
    var viaCloudSync = !gcalToken && connected;
    var clientId = getEffectiveClientId(s);
    var lastSyncLabel = '';
    if (s.gcal && s.gcal.lastSync) {
      try { lastSyncLabel = new Date(s.gcal.lastSync).toLocaleString(); } catch (e) { lastSyncLabel = s.gcal.lastSync; }
    }

    var oauthPanel =
      '<div class="sc-gc-panel">' +
        '<div class="sc-gc-status-row">' +
          '<span class="sc-gc-badge' + (connected ? ' is-conn' : '') + '"><i aria-hidden="true"></i>' + (viaCloudSync ? 'Connected via Google Sync' : connected ? 'Connected' : 'Not connected') + '</span>' +
          (lastSyncLabel ? '<span class="sc-gc-last">Last sync: ' + esc(lastSyncLabel) + '</span>' : '') +
        '</div>' +
        (isFile ? '<p class="sc-gc-warn">You opened this planner via <code>file://</code>. Google OAuth requires a local web origin — run <code>node tools/serve.js</code> and open <code>http://localhost:8080</code>, or use Instant .ics Import/Export right now.</p>' : '') +
        '<label class="sc-m-field">' +
          '<span>Google OAuth Client ID</span>' +
          '<input type="text" id="sc-gcal-cid" value="' + esc(clientId) + '" placeholder="1234567890-abc.apps.googleusercontent.com" data-in="scGcalClientId">' +
        '</label>' +
        '<details class="sc-gc-guide">' +
          '<summary>4-step Google Cloud setup guide</summary>' +
          '<ol>' +
            '<li>Open <b>Google Cloud Console</b> and create or select a project, then enable the <b>Google Calendar API</b>.</li>' +
            '<li>Under <b>APIs &amp; Services → OAuth consent screen</b>, choose External and add your Google email as a Test user.</li>' +
            '<li>Go to <b>Credentials → Create Credentials → OAuth client ID</b> (Web application) and add Authorized JavaScript origin: <code>' + esc(origin) + '</code>.</li>' +
            '<li>Paste the Client ID above and click <b>Connect Google Calendar</b>.</li>' +
          '</ol>' +
        '</details>' +
        (gcalStatusMsg ? '<p class="sc-gc-msg" role="status">' + esc(gcalStatusMsg) + '</p>' : '') +
        '<div class="sc-gc-acts">' +
          (!connected
            ? '<button type="button" class="btn btn-soft" data-act="scGcalConnect"' + (gcalBusy ? ' disabled' : '') + '>' + I('calendar') + (gcalBusy ? 'Connecting...' : 'Connect Google Calendar') + '</button>'
            : '<button type="button" class="btn btn-soft" data-act="scGcalSyncBoth"' + (gcalBusy ? ' disabled' : '') + '>' + I('restore') + (gcalBusy ? 'Syncing...' : 'Sync both ways') + '</button>' +
              '<button type="button" class="sc-tbtn sc-export-btn" data-act="scGcalPull"' + (gcalBusy ? ' disabled' : '') + '>Pull from Google</button>' +
              '<button type="button" class="sc-tbtn sc-export-btn" data-act="scGcalPush"' + (gcalBusy ? ' disabled' : '') + '>Push to Google</button>' +
              '<button type="button" class="sc-m-del" data-act="scGcalDisconnect"' + (gcalBusy ? ' disabled' : '') + '>Disconnect</button>'
          ) +
        '</div>' +
      '</div>';

    var icsPanel =
      '<div class="sc-gc-panel">' +
        '<p class="sc-ext-src">Import any Google Calendar <code>.ics</code> export or download your Schedule + Task deadlines with zero setup.</p>' +
        '<div class="sc-gc-ics-grid">' +
          '<label class="sc-gc-drop">' +
            I('upload') +
            '<span><b>Import .ics file</b><small>Deduplicates automatically on re-import</small></span>' +
            '<input type="file" accept=".ics,text/calendar" data-in="scImportIcsFile" class="sr-only">' +
          '</label>' +
          '<button type="button" class="sc-gc-drop" data-act="scExportIcs">' +
            I('download') +
            '<span><b>Export .ics file</b><small>Includes Schedule events &amp; Task deadlines</small></span>' +
          '</button>' +
        '</div>' +
        '<p class="sc-gc-tip"><b>Tip:</b> In Google Calendar on the web, open <b>Settings → Import &amp; export</b> to upload your exported <code>.ics</code> file or download your Google calendar.</p>' +
      '</div>';

    var html = '<div class="sc-modal sc-gcal-modal">' +
      '<h2 class="sc-m-title">' + (A.blush() ? 'google calendar sync' : 'Google Calendar sync') + '</h2>' +
      '<div class="sc-gc-tabs" role="tablist" aria-label="Sync method">' +
        '<button type="button" role="tab" class="sc-seg-btn' + (gcalTab === 'oauth' ? ' on' : '') + '" aria-selected="' + (gcalTab === 'oauth') + '" data-act="scGcalTab" data-tab="oauth">Live Two-Way Sync</button>' +
        '<button type="button" role="tab" class="sc-seg-btn' + (gcalTab === 'ics' ? ' on' : '') + '" aria-selected="' + (gcalTab === 'ics') + '" data-act="scGcalTab" data-tab="ics">Instant .ics Import / Export</button>' +
      '</div>' +
      (gcalTab === 'ics' ? icsPanel : oauthPanel) +
    '</div>';

    A.modal(html);
  }

  function loadGsiScript() {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) {
      return Promise.resolve();
    }
    if (gcalScriptPromise) return gcalScriptPromise;
    gcalScriptPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = function () {
        if (window.google && window.google.accounts && window.google.accounts.oauth2) resolve();
        else reject(new Error('Google Identity Services did not initialize.'));
      };
      s.onerror = function () {
        gcalScriptPromise = null;
        reject(new Error('Could not load Google Identity Services. Check your internet connection.'));
      };
      document.head.appendChild(s);
    });
    return gcalScriptPromise;
  }

  function gcalPullFromApi() {
    var tok = getActiveGcalToken();
    if (!tok) return Promise.reject(new Error('Not signed in to Google Calendar.'));
    var P = A.P || { year: C.today().getFullYear() };
    var y = P.year || C.today().getFullYear();
    var url = 'https://www.googleapis.com/calendar/v3/calendars/primary/events' +
      '?singleEvents=false&maxResults=250' +
      '&timeMin=' + encodeURIComponent(y + '-01-01T00:00:00Z') +
      '&timeMax=' + encodeURIComponent(y + '-12-31T23:59:59Z');
    return fetch(url, {
      headers: { Authorization: 'Bearer ' + tok }
    }).then(function (res) {
      if (!res.ok) throw new Error('Google Calendar API returned ' + res.status);
      return res.json();
    }).then(function (data) {
      return mergeGcalEvents((data && data.items) || []);
    });
  }

  function gcalPushToApi() {
    var tok = getActiveGcalToken();
    if (!tok) return Promise.reject(new Error('Not signed in to Google Calendar.'));
    var s = getState(A.P);
    var list = s.items.slice();
    if (typeof A.tasksAll === 'function') {
      (A.tasksAll() || []).forEach(function (tk) {
        if (tk && validIso(tk.dueDate)) list.push(tk);
      });
    }
    var pushed = 0, failed = 0;
    var chain = Promise.resolve();
    list.forEach(function (item) {
      chain = chain.then(function () {
        var payload = buildGcalPayload(item);
        if (!payload) return;
        var hasId = !!(item.gcalId && !/^(ics:|gcal:)/.test(item.gcalId));
        var endpoint = hasId
          ? 'https://www.googleapis.com/calendar/v3/calendars/primary/events/' + encodeURIComponent(item.gcalId)
          : 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
        return fetch(endpoint, {
          method: hasId ? 'PATCH' : 'POST',
          headers: {
            Authorization: 'Bearer ' + tok,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        }).then(function (res) {
          if (!res.ok) { failed++; return null; }
          return res.json();
        }).then(function (data) {
          if (data && data.id) { item.gcalId = data.id; pushed++; }
        }).catch(function () { failed++; });
      });
    });
    return chain.then(function () {
      s.gcal.lastSync = new Date().toISOString();
      A.save();
      return { pushed: pushed, failed: failed };
    });
  }

  function openExternalModal(extId, iso) {
    var evs = externalEventsForDate(iso, A.P);
    var ev = evs.filter(function (x) { return x.id === extId; })[0];
    if (!ev) return;
    var dateNice = ev.rangeText || C.nice(C.parse(iso));
    var canJump = ev.extSource && A.screens[ev.extSource] && A.visible().indexOf(ev.extSource) >= 0;
    var html = '<div class="sc-modal sc-ext-modal">' +
      '<span class="sc-ext-badge tone-' + ev.color + '">' + esc(ev.badge || 'Event') + '</span>' +
      '<h2 class="sc-m-title">' + esc(ev.title) + '</h2>' +
      '<p class="sc-ext-date">' + esc(dateNice) + '</p>' +
      (ev.notes ? '<p class="sc-ext-notes">' + esc(ev.notes) + '</p>' : '') +
      '<p class="sc-ext-src">Synced live from <b>' + esc(ev.extSourceLabel) + '</b>.</p>' +
      '<div class="sc-m-actions">' +
        (canJump ? '<button type="button" class="btn btn-soft" data-act="scGoTo" data-screen="' + esc(ev.extSource) + '">Open ' + esc(ev.extSourceLabel) + '</button>' : '') +
        '<button type="button" class="sc-m-close-txt" data-act="closeModal">Close</button>' +
      '</div>' +
    '</div>';
    A.modal(html);
  }

  // ---------- roving tabindex fallback for Safari / non-focusgroup browsers ----------
  function initToolbarRoving(main) {
    var tb = main.querySelector('.sc-toolbar');
    if (!tb) return;
    var btns = Array.prototype.slice.call(tb.querySelectorAll('button:not([disabled])'));
    if (!btns.length) return;
    btns.forEach(function (b, idx) {
      b.setAttribute('tabindex', idx === 0 ? '0' : '-1');
    });
  }

  function bindGlobalEvents() {
    if (globalBound) return;
    globalBound = true;

    document.addEventListener('keydown', function (e) {
      // IME-safe Enter handling for schedule inputs (Day tasks & modal title)
      if (e.key === 'Enter' && !isComposing(e) && e.target && e.target.getAttribute) {
        var enterAct = e.target.getAttribute('data-sc-enter');
        if (enterAct && A.act[enterAct]) {
          e.preventDefault();
          A.act[enterAct](e.target, e);
          return;
        }
      }

      // Roving tabindex arrow-key navigation inside .sc-toolbar
      var tb = e.target && e.target.closest ? e.target.closest('.sc-toolbar') : null;
      if (!tb) return;
      var keys = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'];
      if (keys.indexOf(e.key) < 0) return;
      var btns = Array.prototype.slice.call(tb.querySelectorAll('button:not([disabled])'));
      var idx = btns.indexOf(e.target);
      if (idx < 0 || !btns.length) return;
      e.preventDefault();
      var nextIdx = idx;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIdx = (idx + 1) % btns.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIdx = (idx - 1 + btns.length) % btns.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = btns.length - 1;
      btns.forEach(function (b, i) { b.setAttribute('tabindex', i === nextIdx ? '0' : '-1'); });
      btns[nextIdx].focus();
    });
  }

  function startNowTimer() {
    clearInterval(nowTimer);
    nowTimer = setInterval(function () {
      var lines = document.querySelectorAll('#main .view-schedule [data-sc-now]');
      if (!lines.length) {
        clearInterval(nowTimer);
        nowTimer = null;
        return;
      }
      var n = new Date();
      var mins = n.getHours() * 60 + n.getMinutes();
      if (mins < MIN_START || mins > MIN_END) {
        lines.forEach(function (el) { el.style.display = 'none'; });
      } else {
        var pct = ((mins - MIN_START) / TOTAL_MINS) * 100;
        lines.forEach(function (el) {
          el.style.display = '';
          el.style.top = pct.toFixed(3) + '%';
        });
      }
    }, 60000);
  }

  function saveScrollPos() {
    var sc = document.getElementById('sc-timeline-scroll');
    if (sc) lastScrollTop = sc.scrollTop;
  }

  function restoreScrollPos(main) {
    var sc = main.querySelector('#sc-timeline-scroll');
    if (!sc) return;
    if (lastScrollTop != null) {
      sc.scrollTop = lastScrollTop;
    } else {
      // Default scroll to ~08:00 (2 hours into 06:00–23:00 grid)
      var totalH = sc.scrollHeight || 952;
      sc.scrollTop = Math.round((2 / TOTAL_HOURS) * totalH);
      lastScrollTop = sc.scrollTop;
    }
    sc.addEventListener('scroll', function () { lastScrollTop = sc.scrollTop; }, { passive: true });
  }

  // ---------- screen render & after ----------
  function renderSchedule(P) {
    var s = getState(P);
    var anchorDate = C.parse(s.ui.anchor);
    var body = '';
    if (s.ui.view === 'day') body = renderDayView(P, s, anchorDate);
    else if (s.ui.view === 'month') body = renderMonthView(P, s, anchorDate);
    else body = renderWeekView(P, s, anchorDate);

    return '<div class="sc-shell sc-view-' + s.ui.view + '">' +
      renderToolbar(P, s, anchorDate) +
      '<div class="sc-body">' + body + '</div>' +
    '</div>';
  }

  function afterSchedule(main) {
    bindGlobalEvents();
    initToolbarRoving(main);
    restoreScrollPos(main);
    startNowTimer();
  }

  // ---------- actions (ALL prefixed with sc) ----------
  A.act.scView = function (el) {
    var v = el.getAttribute('data-v');
    if (['day', 'week', 'month'].indexOf(v) < 0) return;
    saveScrollPos();
    var s = getState(A.P);
    s.ui.view = v;
    if (v === 'day') {
      var ad = C.parse(s.ui.anchor);
      miniMonthState = { y: ad.getFullYear(), m: ad.getMonth() };
    }
    A.save();
    A.render();
    announce('Switched to ' + v + ' view');
  };

  function shiftAnchor(dir) {
    saveScrollPos();
    var s = getState(A.P);
    var d = C.parse(s.ui.anchor);
    if (s.ui.view === 'day') d = C.addDays(d, dir);
    else if (s.ui.view === 'week') d = C.addDays(d, dir * 7);
    else d = new Date(d.getFullYear(), d.getMonth() + dir, 1);
    s.ui.anchor = C.iso(d);
    miniMonthState = { y: d.getFullYear(), m: d.getMonth() };
    A.save();
    A.render();
    announce('Showing ' + rangeTitle(s.ui.view, d));
  }
  A.act.scPrev = function () { shiftAnchor(-1); };
  A.act.scNext = function () { shiftAnchor(1); };

  A.act.scToday = function () {
    saveScrollPos();
    var s = getState(A.P);
    var t = C.today();
    s.ui.anchor = C.iso(t);
    miniMonthState = { y: t.getFullYear(), m: t.getMonth() };
    A.save();
    A.render();
    announce('Jumped to today, ' + rangeTitle(s.ui.view, t));
  };

  A.act.scCat = function (el) {
    var c = el.getAttribute('data-c');
    if (c !== 'all' && !CAT_MAP[c]) return;
    saveScrollPos();
    var s = getState(A.P);
    s.ui.cat = c;
    A.save();
    A.render();
    announce('Filtered schedule: ' + (c === 'all' ? 'All categories' : CAT_MAP[c].label));
  };

  A.act.scJumpDay = function (el) {
    var iso = el.getAttribute('data-date');
    if (!validIso(iso)) return;
    saveScrollPos();
    var s = getState(A.P);
    s.ui.anchor = iso;
    s.ui.view = 'day';
    var d = C.parse(iso);
    miniMonthState = { y: d.getFullYear(), m: d.getMonth() };
    A.save();
    A.render();
    announce('Opened ' + C.nice(d));
  };

  A.act.scMiniPrev = function () {
    var s = getState(A.P);
    var ad = C.parse(s.ui.anchor);
    if (!miniMonthState) miniMonthState = { y: ad.getFullYear(), m: ad.getMonth() };
    var d = new Date(miniMonthState.y, miniMonthState.m - 1, 1);
    miniMonthState = { y: d.getFullYear(), m: d.getMonth() };
    saveScrollPos();
    A.render();
  };

  A.act.scMiniNext = function () {
    var s = getState(A.P);
    var ad = C.parse(s.ui.anchor);
    if (!miniMonthState) miniMonthState = { y: ad.getFullYear(), m: ad.getMonth() };
    var d = new Date(miniMonthState.y, miniMonthState.m + 1, 1);
    miniMonthState = { y: d.getFullYear(), m: d.getMonth() };
    saveScrollPos();
    A.render();
  };

  A.act.scAddOpen = function (el, e) {
    // When clicking inside Month cell body, ignore if a pill handled it
    if (e && e.target && e.target.closest && e.target.closest('.sc-mo-pill, .sc-mo-more, .sc-mo-num, .sc-tk-chk, .sc-tk-body')) return;
    var iso = el.getAttribute('data-date') || getState(A.P).ui.anchor;
    var allDay = el.getAttribute('data-allday') === '1';
    var s = getState(A.P);
    openEventModal({
      date: iso,
      allDay: allDay,
      start: '09:00',
      end: '10:00',
      category: s.ui.cat !== 'all' ? s.ui.cat : 'work'
    });
  };

  A.act.scSlotClick = function (el) {
    var iso = el.getAttribute('data-date');
    var h = parseInt(el.getAttribute('data-hour'), 10);
    if (isNaN(h)) h = 9;
    var start = pad2(h) + ':00';
    var end = pad2(Math.min(23, h + 1)) + ':00';
    var s = getState(A.P);
    openEventModal({
      date: iso,
      allDay: false,
      start: start,
      end: end,
      category: s.ui.cat !== 'all' ? s.ui.cat : 'work'
    });
  };

  A.act.scEditOpen = function (el, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    openEventModal({
      id: el.getAttribute('data-id'),
      date: el.getAttribute('data-date')
    });
  };

  A.act.scExtOpen = function (el, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    openExternalModal(el.getAttribute('data-ext'), el.getAttribute('data-date'));
  };

  A.act.scGoTo = function (el) {
    var screen = el.getAttribute('data-screen');
    A.act.closeModal();
    if (screen) location.hash = '#/' + screen;
  };

  A.act.scToggleAllDay = function (el) {
    var times = document.getElementById('sc-f-times');
    var st = document.getElementById('sc-f-start');
    var en = document.getElementById('sc-f-end');
    var on = !!el.checked;
    if (times) times.classList.toggle('is-hidden', on);
    if (st) st.disabled = on;
    if (en) en.disabled = on;
  };

  A.act.scPickCat = function (el) {
    var wrap = el.closest('.sc-modal');
    var c = el.getAttribute('data-c');
    if (!wrap || !CAT_MAP[c]) return;
    wrap.setAttribute('data-cat', c);
    wrap.querySelectorAll('.sc-m-cat').forEach(function (b) {
      var on = b === el;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    });
  };

  A.act.scSave = function () {
    var m = document.querySelector('#modal .sc-modal');
    if (!m) return;
    var titleEl = document.getElementById('sc-f-title');
    var title = titleEl ? titleEl.value.trim() : '';
    if (!title) {
      if (titleEl) titleEl.focus();
      A.toast('Please add a title first');
      return;
    }
    var dateEl = document.getElementById('sc-f-date');
    var date = dateEl && validIso(dateEl.value) ? dateEl.value : getState(A.P).ui.anchor;
    var allDayEl = document.getElementById('sc-f-allday');
    var allDay = !!(allDayEl && allDayEl.checked);
    var stEl = document.getElementById('sc-f-start');
    var enEl = document.getElementById('sc-f-end');
    var start = allDay ? '' : normTime(stEl ? stEl.value : '09:00', '09:00');
    var end = allDay ? '' : normTime(enEl ? enEl.value : '10:00', minsToTime(parseMins(start) + 60));
    if (!allDay && parseMins(end) <= parseMins(start)) {
      end = minsToTime(Math.min(23 * 60 + 45, parseMins(start) + 30));
    }
    var catId = m.getAttribute('data-cat') || 'work';
    var cat = CAT_MAP[catId] || CAT_MAP.work;
    var repEl = document.getElementById('sc-f-repeat');
    var repeat = repEl && REPEAT_LABEL[repEl.value] ? repEl.value : 'none';
    var notesEl = document.getElementById('sc-f-notes');
    var notes = notesEl ? notesEl.value.trim() : '';

    var s = getState(A.P);
    var editId = m.getAttribute('data-edit-id');
    saveScrollPos();
    if (editId) {
      var existing = s.items.filter(function (x) { return x.id === editId; })[0];
      if (existing) {
        existing.title = title;
        existing.date = date;
        existing.allDay = allDay;
        existing.start = start;
        existing.end = end;
        existing.category = cat.id;
        existing.color = cat.color;
        existing.repeat = repeat;
        existing.notes = notes;
      }
      A.save();
      A.act.closeModal();
      A.toast('Event updated');
      announce('Updated ' + title);
    } else {
      s.items.push({
        id: uid('sc'),
        title: title,
        date: date,
        allDay: allDay,
        start: start,
        end: end,
        category: cat.id,
        color: cat.color,
        repeat: repeat,
        notes: notes,
        done: false,
        doneDates: {},
        src: null
      });
      A.save();
      A.act.closeModal();
      A.toast('Added "' + title + '"');
      announce('Added ' + title);
    }
  };

  A.act.scToggleDone = function (el) {
    var id = el.getAttribute('data-id');
    var iso = el.getAttribute('data-date');
    var s = getState(A.P);
    var it = s.items.filter(function (x) { return x.id === id; })[0];
    if (!it) return;
    var next = !isItemDoneOn(it, iso);
    setItemDoneOn(it, iso, next);
    A.save();
    el.classList.toggle('btn-on', next);
    el.classList.toggle('sc-m-done-btn', !next);
    el.setAttribute('aria-pressed', next);
    el.innerHTML = I('check') + (next ? 'Completed' : 'Mark complete');
    if (next) A.sparkle(el);
    announce(next ? 'Marked ' + it.title + ' complete' : 'Marked ' + it.title + ' incomplete');
  };

  A.act.scDelete = function (el) {
    var id = el.getAttribute('data-id');
    var s = getState(A.P);
    var idx = -1;
    for (var i = 0; i < s.items.length; i++) {
      if (s.items[i].id === id) { idx = i; break; }
    }
    if (idx < 0) return;
    var gone = s.items.splice(idx, 1)[0];
    if (gone && gone.src) s.hiddenCfg[gone.src] = 1;
    saveScrollPos();
    A.save();
    A.act.closeModal();
    A.toast('Deleted "' + gone.title + '"');
    announce('Deleted ' + gone.title);
  };

  // Day view Top 3 (synced live with days.<iso>.top3)
  A.act.scTop3Toggle = function (el) {
    var iso = el.getAttribute('data-date');
    var i = +el.getAttribute('data-i');
    var d = A.day(iso, true);
    d.top3 = d.top3 || [];
    d.top3[i] = d.top3[i] || {};
    d.top3[i].d = !d.top3[i].d;
    A.save();
    var li = el.closest('.sc-t3-row');
    if (li) li.classList.toggle('done', !!d.top3[i].d);
    el.setAttribute('aria-pressed', !!d.top3[i].d);
    var tk = el.querySelector('.tick');
    if (tk) tk.classList.toggle('on', !!d.top3[i].d);
    if (d.top3[i].d) A.sparkle(el);
  };

  A.act.scTop3Text = function (el) {
    var iso = el.getAttribute('data-date');
    var i = +el.getAttribute('data-i');
    var d = A.day(iso, true);
    d.top3 = d.top3 || [];
    d.top3[i] = d.top3[i] || {};
    d.top3[i].t = el.value;
    A.save();
  };

  // Day view Tasks checklist
  A.act.scTaskAdd = function (el) {
    var iso = el.getAttribute('data-date') || getState(A.P).ui.anchor;
    var inp = document.getElementById('sc-task-in');
    var txt = inp ? inp.value.trim() : '';
    if (!txt) { if (inp) inp.focus(); return; }
    var s = getState(A.P);
    if (!Array.isArray(s.tasks[iso])) s.tasks[iso] = [];
    s.tasks[iso].push({ id: uid('tk'), text: txt, done: false });
    saveScrollPos();
    A.save();
    A.render();
    var fresh = document.getElementById('sc-task-in');
    if (fresh) fresh.focus({ preventScroll: true });
    announce('Added task ' + txt);
  };

  A.act.scTaskToggle = function (el) {
    var iso = el.getAttribute('data-date');
    var tid = el.getAttribute('data-tid');
    var s = getState(A.P);
    var list = Array.isArray(s.tasks[iso]) ? s.tasks[iso] : [];
    var tk = list.filter(function (x) { return x.id === tid; })[0];
    if (!tk) return;
    tk.done = !tk.done;
    saveScrollPos();
    A.save();
    if (tk.done) A.sparkle(el);
    A.render();
    announce(tk.done ? 'Completed task ' + tk.text : 'Unchecked task ' + tk.text);
  };

  A.act.scTaskDel = function (el) {
    var iso = el.getAttribute('data-date');
    var tid = el.getAttribute('data-tid');
    var s = getState(A.P);
    var list = Array.isArray(s.tasks[iso]) ? s.tasks[iso] : [];
    var removed = null;
    s.tasks[iso] = list.filter(function (x) {
      if (x.id === tid) { removed = x; return false; }
      return true;
    });
    if (!s.tasks[iso].length) delete s.tasks[iso];
    saveScrollPos();
    A.save();
    A.render();
    if (removed) announce('Removed task ' + removed.text);
  };

  // Clear all scheduled events (with confirmation modal)
  A.act.scClearAllOpen = function (el) {
    if (el && el.getAttribute('aria-disabled') === 'true') return;
    var s = getState(A.P);
    if (!s.items.length) return;
    var n = s.items.length;
    var label = n === 1 ? '1 scheduled event' : n + ' scheduled events';
    var html = '<div class="sc-modal sc-clear-modal">' +
      '<h2 class="sc-m-title">Clear all scheduled events?</h2>' +
      '<p class="sc-ext-src">This will remove ' + esc(label) + ' from your schedule. Your daily tasks and planner dates stay untouched.</p>' +
      '<div class="sc-m-actions">' +
        '<button type="button" class="btn sc-m-danger" data-act="scClearAllConfirm">' + I('trash') + 'Clear all</button>' +
        '<button type="button" class="sc-m-close-txt" data-act="closeModal" data-autofocus>Cancel</button>' +
      '</div>' +
    '</div>';
    A.modal(html);
  };

  A.act.scClearAllConfirm = function () {
    var P = A.P;
    var s = getState(P);
    var blocks = (P && P.week && Array.isArray(P.week.blocks)) ? P.week.blocks : [];
    blocks.forEach(function (b) {
      if (!b || !b.day || !b.title) return;
      var srcKey = 'cfg:' + b.day + ':' + (b.start || '') + ':' + b.title;
      s.hiddenCfg[srcKey] = 1;
    });
    s.items.forEach(function (it) {
      if (it && it.src) s.hiddenCfg[it.src] = 1;
    });
    s.items = [];
    saveScrollPos();
    A.save();
    A.act.closeModal();
    A.toast('Cleared all scheduled events');
    announce('Cleared all scheduled events');
  };

  // Live task deadline actions (two-way sync with tasks.js)
  A.act.scTaskItemToggle = function (el, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    var tid = el.getAttribute('data-task-id');
    if (!tid || typeof A.taskToggle !== 'function') return;
    saveScrollPos();
    var updated = A.taskToggle(tid);
    if (updated && updated.status === 'done') A.sparkle(el);
    A.render();
    if (updated) announce((updated.status === 'done' ? 'Completed task ' : 'Reopened task ') + (updated.title || ''));
  };

  A.act.scTaskItemEdit = function (el, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    var tid = el.getAttribute('data-task-id');
    if (!tid || typeof A.taskOpenEdit !== 'function') return;
    A.taskOpenEdit(tid);
  };

  // Google Calendar sync & .ics import actions
  A.act.scGcalOpen = function () {
    gcalStatusMsg = '';
    openGcalModal();
  };

  A.act.scGcalTab = function (el) {
    var tab = el.getAttribute('data-tab');
    if (tab !== 'oauth' && tab !== 'ics') return;
    gcalTab = tab;
    openGcalModal();
  };

  A.act.scGcalClientId = function (el) {
    var s = getState(A.P);
    var cid = el.value.trim();
    s.gcal.clientId = cid;
    if (window.CloudSync && typeof window.CloudSync.saveClientId === 'function') {
      window.CloudSync.saveClientId(cid);
    }
    A.save();
  };

  A.act.scGcalConnect = function () {
    var s = getState(A.P);
    var cidEl = document.getElementById('sc-gcal-cid');
    var cid = cidEl ? cidEl.value.trim() : getEffectiveClientId(s);
    if (cidEl) {
      s.gcal.clientId = cid;
      if (window.CloudSync && typeof window.CloudSync.saveClientId === 'function') {
        window.CloudSync.saveClientId(cid);
      }
      A.save();
    }
    if (!cid) {
      if (cidEl) cidEl.focus();
      A.toast('Enter your Google OAuth Client ID first');
      return;
    }
    gcalBusy = true;
    gcalStatusMsg = 'Loading Google sign-in...';
    openGcalModal();
    loadGsiScript().then(function () {
      gcalTokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: cid,
        scope: 'https://www.googleapis.com/auth/calendar.events',
        callback: function (resp) {
          gcalBusy = false;
          if (resp && resp.access_token) {
            gcalToken = resp.access_token;
            gcalStatusMsg = 'Connected to Google Calendar.';
            A.toast('Connected to Google Calendar');
            announce('Connected to Google Calendar');
          } else {
            gcalStatusMsg = (resp && resp.error_description) || 'Sign-in was cancelled.';
          }
          openGcalModal();
        }
      });
      gcalTokenClient.requestAccessToken({ prompt: 'consent' });
    }).catch(function (err) {
      gcalBusy = false;
      gcalStatusMsg = err && err.message ? err.message : 'Unable to connect to Google Calendar.';
      openGcalModal();
    });
  };

  A.act.scGcalPull = function () {
    if (!getActiveGcalToken() || gcalBusy) return;
    gcalBusy = true;
    gcalStatusMsg = 'Pulling events from Google Calendar...';
    openGcalModal();
    gcalPullFromApi().then(function (r) {
      gcalBusy = false;
      gcalStatusMsg = 'Pulled ' + r.added + ' new, ' + r.updated + ' updated.';
      A.toast('Pulled ' + r.added + ' new, ' + r.updated + ' updated');
      announce(gcalStatusMsg);
      A.render();
      openGcalModal();
    }).catch(function (err) {
      gcalBusy = false;
      gcalStatusMsg = 'Pull failed: ' + (err && err.message ? err.message : 'Unknown error');
      openGcalModal();
    });
  };

  A.act.scGcalPush = function () {
    if (!getActiveGcalToken() || gcalBusy) return;
    gcalBusy = true;
    gcalStatusMsg = 'Pushing events and task deadlines to Google...';
    openGcalModal();
    gcalPushToApi().then(function (r) {
      gcalBusy = false;
      gcalStatusMsg = 'Pushed ' + r.pushed + ' item(s)' + (r.failed ? ' (' + r.failed + ' failed).' : '.');
      A.toast('Pushed ' + r.pushed + ' item(s) to Google');
      announce(gcalStatusMsg);
      openGcalModal();
    }).catch(function (err) {
      gcalBusy = false;
      gcalStatusMsg = 'Push failed: ' + (err && err.message ? err.message : 'Unknown error');
      openGcalModal();
    });
  };

  A.act.scGcalSyncBoth = function () {
    if (!getActiveGcalToken() || gcalBusy) return;
    gcalBusy = true;
    gcalStatusMsg = 'Syncing both ways with Google Calendar...';
    openGcalModal();
    gcalPullFromApi().then(function (pulled) {
      return gcalPushToApi().then(function (pushed) {
        gcalBusy = false;
        gcalStatusMsg = 'Synced: pulled ' + pulled.added + ' new / ' + pulled.updated + ' updated, pushed ' + pushed.pushed + '.';
        A.toast('Google Calendar sync complete');
        announce(gcalStatusMsg);
        A.render();
        openGcalModal();
      });
    }).catch(function (err) {
      gcalBusy = false;
      gcalStatusMsg = 'Sync failed: ' + (err && err.message ? err.message : 'Unknown error');
      openGcalModal();
    });
  };

  A.act.scGcalDisconnect = function () {
    var tok = gcalToken;
    gcalToken = null;
    gcalTokenClient = null;
    gcalBusy = false;
    gcalStatusMsg = 'Disconnected from Google Calendar.';
    if (tok && window.google && window.google.accounts && window.google.accounts.oauth2 && window.google.accounts.oauth2.revoke) {
      try { window.google.accounts.oauth2.revoke(tok, function () {}); } catch (e) {}
    }
    A.toast('Disconnected from Google Calendar');
    A.render();
    openGcalModal();
  };

  A.act.scImportIcsFile = function (el) {
    var file = el && el.files && el.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var res = importIcsText(String(reader.result || ''), A.P);
      var msg = 'Imported ' + res.added + ' new, ' + res.updated + ' updated' + (res.skipped ? ' (' + res.skipped + ' skipped)' : '');
      A.act.closeModal();
      A.toast(msg);
      announce(msg);
    };
    reader.readAsText(file);
  };

  // Export .ics
  A.act.scExportIcs = function () {
    var P = A.P;
    var text = buildIcsText(P);
    var fname = 'schedule-' + (P && P.year ? P.year : C.today().getFullYear()) + '.ics';
    try {
      var blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    } catch (err) {
      // Fallback for restricted environments
    }
    A.toast('Exported ' + fname);
    announce('Exported ' + fname);
  };

  // ---------- screen registration ----------
  A.screen('schedule', {
    nav: 'Schedule',
    title: 'Schedule',
    icon: 'schedule',
    group: 'day',
    rank: 2,
    when: function (P) { return !!(P && P.mod && P.mod.schedule); },
    render: renderSchedule,
    after: afterSchedule
  });
})();
