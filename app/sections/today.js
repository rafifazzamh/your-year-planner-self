/* Today (the overview page) (screen id: today). One section per file: see docs/SECTION-GUIDE.md. */
(function () {
  var esc = C.esc, I = Icons.get, A = App;
  var FLOWER = A.FLOWER, moodPicker = A.moodPicker, promptCard = A.promptCard;

  // =====================================================================
  // TODAY
  // =====================================================================
  function heroFlowers(P, freshId) {
    return P.habits.map(function (h) { return { color: FLOWER[h.color], done: A.habitDone(h, C.todayIso()), fresh: h.id === freshId }; });
  }
  function yearLine(P) {
    var ys = A.yearStatus();
    if (ys.before) return ys.days + (ys.days === 1 ? ' day' : ' days') + ' until ' + P.year;
    if (ys.after) return P.year + ' is complete';
    return 'Day ' + ys.n + ' of ' + ys.total;
  }
  function lampList(P, freshId) {
    return P.habits.map(function (h) { return { done: A.habitDone(h, C.todayIso()), fresh: h.id === freshId }; });
  }
  function meadowHero(P) {
    var t = C.today(), ph = C.phase(), summit = P.theme === 'summit';
    return '<div class="hero phase-' + ph + '">' + (summit ? ArtS.hero({ phase: ph, lamps: lampList(P), compact: window.innerWidth < 640 }) : Art.meadow({ phase: ph, flowers: heroFlowers(P), compact: window.innerWidth < 640 })) +
      '<div class="hero-text"><p class="hero-date">' + C.nice(t) + '</p>' +
      '<h1 class="hero-greet">' + C.greeting() + ', ' + esc(P.name) + '</h1>' +
      '<div class="hero-meta"><span class="pill">' + yearLine(P) + '</span>' + (P.word ? '<span class="pill pill-soft">Your word: ' + esc(P.word) + '</span>' : '') + '<button class="pill pill-cust' + (A._tdEdit ? ' on' : '') + '" data-act="tdCustomize" aria-pressed="' + (!!A._tdEdit) + '">' + I(A._tdEdit ? 'check' : 'sliders') + '<span>' + (A._tdEdit ? 'Done customizing' : 'Customize') + '</span></button></div></div></div>';
  }
  function blushHero(P) {
    var t = C.today(), ph = C.phase(), v = P.vision.slice(0, 3);
    var pics = v.map(function (x, i) {
      return '<figure class="snap snap-' + i + '">' + (x.image ? '<img src="' + esc(x.image) + '" alt="">' : Art.scene(x.art)) + '<span class="tape"></span></figure>';
    }).join('');
    return '<div class="bhero"><div class="bhero-top">' + Art.inkSun(ph === 'night') + '<p class="bhero-date">' + C.nice(t).toLowerCase() + '</p><button class="bhero-cust' + (A._tdEdit ? ' on' : '') + '" data-act="tdCustomize" aria-pressed="' + (!!A._tdEdit) + '">' + I(A._tdEdit ? 'check' : 'sliders') + '<span>' + (A._tdEdit ? 'done customizing' : 'customize') + '</span></button></div>' +
      '<h1 class="bhero-title">your ' + P.year + '</h1>' +
      '<p class="bhero-greet">' + C.greeting().toLowerCase() + ', ' + esc(P.name) + '</p>' +
      '<p class="bhero-line">' + yearLine(P).toLowerCase() + (P.word ? ', and your word is <em>' + esc(P.word) + '</em>' : '') + '</p>' +
      '<div class="collage">' + pics + Art.inkSprig() + '</div></div>';
  }
  function top3(P) {
    var d = A.day(null) || {}, list = d.top3 || [];
    var rows = '';
    for (var i = 0; i < 3; i++) {
      var it = list[i] || {};
      rows += '<li class="t3' + (it.d ? ' done' : '') + '"><button class="t3-check" data-act="top3" data-i="' + i + '" aria-label="Mark done">' + A.check(it.d) + '</button>' +
        '<input class="t3-in" value="' + esc(it.t || '') + '" placeholder="' + ['The one thing that matters most', 'Something kind for future you', 'A small win'][i] + '" data-in="top3text" data-i="' + i + '" aria-label="Priority ' + (i + 1) + '"></li>';
    }
    return '<ol class="t3-list">' + rows + '</ol>';
  }
  A.act.top3 = function (el) {
    var d = A.day(null, true), i = +el.getAttribute('data-i'); d.top3 = d.top3 || [];
    d.top3[i] = d.top3[i] || {}; d.top3[i].d = !d.top3[i].d; A.save();
    var li = el.closest('.t3'); li.classList.toggle('done', d.top3[i].d); el.querySelector('.tick').classList.toggle('on', d.top3[i].d);
    if (d.top3[i].d) A.sparkle(el);
  };
  A.act.top3text = function (el) {
    var d = A.day(null, true), i = +el.getAttribute('data-i'); d.top3 = d.top3 || [];
    d.top3[i] = d.top3[i] || {}; d.top3[i].t = el.value; A.save();
  };

  function habitTile(h) {
    var done = A.habitDone(h, C.todayIso());
    var wc = h.per === 'week' ? A.weekCount(h) : 0;
    var sub = h.per === 'week' ? (wc > h.times ? wc + ' times this week' : wc + ' of ' + h.times + ' this week') : (done ? 'Done today' : (h.times > 1 ? h.times + ' times a day' : 'Tap when done'));
    return '<button class="habit tone-' + h.color + (done ? ' done' : '') + '" data-act="habit" data-id="' + h.id + '" aria-pressed="' + done + '">' +
      '<span class="h-ic">' + I(h.icon) + '</span><span class="h-txt"><span class="h-name">' + esc(h.name) + '</span><span class="h-sub">' + sub + '</span></span>' +
      '<span class="h-flower">' + (A.P.theme === 'summit' ? ArtS.tileLantern() : Art.tileFlower(FLOWER[h.color])) + '</span>' + A.check(done) + '</button>';
  }
  A.act.habit = function (el) {
    var P = A.P, h = P.habits.filter(function (x) { return x.id === el.getAttribute('data-id'); })[0];
    var d = A.day(null, true); d.h = d.h || {}; d.h[h.id] = d.h[h.id] ? 0 : 1; A.save();
    var tmp = document.createElement('div'); tmp.innerHTML = habitTile(h); var n = tmp.firstChild;
    el.replaceWith(n);
    if (d.h[h.id]) { n.classList.add('just'); A.sparkle(n.querySelector('.tick')); }
    var hf = document.querySelector('.hero-flowers');
    if (hf) hf.innerHTML = Art.heroFlowers(heroFlowers(P, d.h[h.id] ? h.id : null));
    var hl = document.querySelector('.lamps');
    if (hl) hl.innerHTML = ArtS.lamps(lampList(P, d.h[h.id] ? h.id : null));
    var g = document.querySelector('.garden-count'); if (g) g.textContent = gardenCount(P);
  };
  function gardenCount(P) {
    var n = P.habits.filter(function (h) { return A.habitDone(h, C.todayIso()); }).length;
    return n + ' of ' + P.habits.length + (A.blush() ? ' done' : P.theme === 'summit' ? ' lanterns lit today' : ' flowers planted today');
  }

  function waterCard(P) {
    var g = P.mod.water.glasses, n = (A.day(null) || {}).water || 0;
    return { title: A.blush() ? 'drink water' : 'Drink water', tone: 'blue', cls: 'water', span: 4, leaf: 'R', body:
      '<div class="water-row"><div class="glass-wrap" style="--level-y:' + levelY(n, g) + 'px">' + Art.glass() + '<span class="stream"></span></div>' +
      '<div class="water-info"><p class="big-num"><span class="water-n">' + n + '</span> <span class="of">of ' + g + '</span></p><p class="muted">glasses today</p>' +
      '<div class="btn-row"><button class="btn btn-soft" data-act="pour">' + I('drop') + 'Pour a glass</button><button class="icon-btn" data-act="unpour" aria-label="Remove a glass">' + I('minus') + '</button></div></div></div>' +
      '<div class="pips">' + pips(n, g) + '</div>' };
  }
  function pips(n, g) { var o = ''; for (var i = 0; i < g; i++) o += '<i class="' + (i < n ? 'on' : '') + '"></i>'; return o; }
  function levelY(n, g) { return (144 - Math.min(1, n / g) * 126).toFixed(1); }
  function setWater(n) {
    var P = A.P, d = A.day(null, true); d.water = Math.max(0, Math.min(P.mod.water.glasses + 4, n)); A.save();
    var w = document.querySelector('.glass-wrap'); if (w) w.style.setProperty('--level-y', levelY(d.water, P.mod.water.glasses) + 'px');
    var t = document.querySelector('.water-n'); if (t) t.textContent = d.water;
    var pp = document.querySelector('.pips'); if (pp) pp.innerHTML = pips(d.water, P.mod.water.glasses);
    return d.water;
  }
  A.act.pour = function (el) {
    var w = document.querySelector('.glass-wrap'); w.classList.remove('pouring'); void w.offsetWidth; w.classList.add('pouring');
    setTimeout(function () { var n = setWater(((A.day(null) || {}).water || 0) + 1); if (n === A.P.mod.water.glasses) { A.sparkle(w, true); A.toast('All ' + n + ' glasses. Lovely.'); } }, 380);
  };
  A.act.unpour = function () { setWater(((A.day(null) || {}).water || 0) - 1); };

  function comingUp(P) {
    var t = C.today(), items = [];
    P.dates.forEach(function (d) {
      var nd = C.nextDate(d.date, t), n = C.diffDays(t, nd);
      if (n >= 0 && n <= 60) items.push({ n: n, d: nd, title: d.title, kind: d.kind || 'event' });
    });
    if (A.P.mod.travel) (A.trips ? A.trips() : []).forEach(function (tr) {
      if (!tr.start) return; var nd = C.parse(tr.start), n = C.diffDays(t, nd);
      if (n >= 0 && n <= 120) items.push({ n: n, d: nd, title: tr.place, kind: 'trip' });
    });
    if ((!P || !P.mod || P.mod.tasks) && typeof A.tasksUpcoming === 'function') {
      (A.tasksUpcoming(C.todayIso(), 60) || []).forEach(function (tk) {
        if (!tk || !tk.dueDate) return;
        var nd = C.parse(tk.dueDate), n = C.diffDays(t, nd);
        items.push({ n: n, d: nd, title: tk.title + (tk.dueTime ? ' (' + tk.dueTime + ')' : ''), kind: 'deadline' });
      });
    }
    var ys = A.yearStatus(); if (ys.before) items.push({ n: ys.days, d: C.parse(P.year + '-01-01'), title: 'Your ' + P.year + ' begins', kind: 'year' });
    items.sort(function (a, b) { return a.n - b.n; });
    if (!items.length) return A.empty('Nothing in the next two months. Birthdays and trips show up here.');
    return '<ul class="soon">' + items.slice(0, 4).map(function (x) {
      var when = x.n < 0 ? ((-x.n) + 'd overdue') : C.inDays(x.n);
      return '<li class="soon-' + x.kind + '"><span class="leafcal"><b>' + x.d.getDate() + '</b><i>' + C.MON[x.d.getMonth()] + '</i></span><span class="soon-t">' + esc(x.title) + '<small>' + when + '</small></span></li>';
    }).join('') + '</ul>';
  }
  A.comingUp = comingUp;

  function headed(P) {
    if (!P.goals.length) return A.empty('Your goals will appear here.');
    return '<div class="headed">' + P.goals.map(function (g) {
      var pr = A.goalProgress(g), nx = A.nextMilestone(g);
      return '<a class="hd tone-' + g.color + '" href="#/goals"><span class="hd-ring">' + C.ring(pr.pct, 58) + '<b>' + Math.round(pr.pct * 100) + '%</b></span>' +
        '<span class="hd-t">' + esc(g.title) + (nx ? '<small>Next: ' + esc(nx.text) + '</small>' : '<small>Every milestone done</small>') + '</span></a>';
    }).join('') + '</div>';
  }

  function weekView(P) {
    var ws = C.weekStart(C.today()), cols = '', t = C.todayIso();
    var H0 = 7, H1 = 22;
    var live = typeof A.scheduleForWeek === 'function' ? A.scheduleForWeek(ws, P) : null;
    function mins(s) { var p = String(s || '0:0').split(':'); return (+p[0]) + (+p[1] || 0) / 60; }
    for (var i = 0; i < 7; i++) {
      var d = C.addDays(ws, i), k = C.DAYKEYS[i], busy = P.week.busy_days.indexOf(k) >= 0;
      var dayBlocks = (live && Array.isArray(live[i]))
        ? live[i].filter(function (b) { return b && !b.allDay && b.start; })
        : P.week.blocks.filter(function (b) { return String(b.day).slice(0, 3).toLowerCase() === k; });
      var blocks = dayBlocks.map(function (b) {
        var a = Math.max(H0, mins(b.start)), z = Math.min(H1, mins(b.end || b.start) || a + 1);
        return '<span class="blk tone-' + (b.color || 'sage') + (z - a < 1.6 ? ' short' : '') + (b.done ? ' done' : '') + '" style="top:' + ((a - H0) / (H1 - H0) * 100).toFixed(1) + '%;height:' + (Math.max(.6, z - a) / (H1 - H0) * 100).toFixed(1) + '%"><b>' + esc(b.title) + '</b><i>' + esc(b.start || '') + '</i></span>';
      }).join('');
      cols += '<div class="wk-col' + (C.iso(d) === t ? ' is-today' : '') + (busy ? ' busy' : '') + '"><p class="wk-h"><span>' + C.DAYS[i].slice(0, 3) + '</span><b>' + d.getDate() + '</b></p><div class="wk-body">' + blocks + '</div></div>';
    }
    return '<div class="week">' + cols + '</div>' + (P.week.note ? '<p class="muted wk-note">' + esc(P.week.note) + '</p>' : '');
  }

  // overall habit consistency heatmap; weeks = number of columns
  function heat(P, weeks, habit) {
    var end = C.today(), start = C.addDays(C.weekStart(end), -7 * (weeks - 1)), cells = '';
    for (var w = 0; w < weeks; w++) for (var i = 0; i < 7; i++) {
      var d = C.addDays(start, w * 7 + i), lvl = 0;
      if (d <= end) {
        var hs = habit ? [habit] : P.habits.filter(function (h) { return h.per === 'day'; });
        if (!hs.length) hs = P.habits;
        var n = hs.filter(function (h) { return A.habitDone(h, C.iso(d)); }).length, f = hs.length ? n / hs.length : 0;
        lvl = f === 0 ? 0 : f < .34 ? 1 : f < .67 ? 2 : f < 1 ? 3 : 4;
      } else lvl = -1;
      cells += '<i class="hc l' + lvl + '" title="' + C.short(d) + '"></i>';
    }
    return '<div class="heat" style="--weeks:' + weeks + '">' + cells + '</div>';
  }
  A.heat = heat;

  function breathe() {
    return '<button class="breathe" data-act="breathe" aria-label="Start a breathing exercise"><span class="b-ring"></span><span class="b-ring b2"></span><span class="b-core"></span>' +
      '<span class="b-txt b-idle">Tap to breathe</span><span class="b-txt b-in">Breathe in</span><span class="b-txt b-out">Breathe out</span></button>';
  }
  A.act.breathe = function (el) { el.classList.toggle('on'); };

  function go(id, label) { return A.go ? A.go(id, A.blush() ? label.toLowerCase() : label) : ''; }

  // ---------- new dashboard cards: Tasks & Recent notes ----------
  var PRIO_RANK = { high: 0, med: 1, low: 2 };
  var PRIO_LABEL = { high: 'High', med: 'Med', low: 'Low' };
  function tasksCardBody() {
    var t = C.today(), todayIso = C.todayIso(), list = [], seen = {};
    if (typeof A.tasksUpcoming === 'function') {
      (A.tasksUpcoming(todayIso, 60) || []).forEach(function (tk) {
        if (tk && tk.status !== 'done' && !seen[tk.id]) { seen[tk.id] = 1; list.push(tk); }
      });
    }
    if (list.length < 5 && typeof A.tasksAll === 'function') {
      var extra = (A.tasksAll() || []).filter(function (tk) { return tk && tk.status !== 'done' && !seen[tk.id]; });
      extra.sort(function (a, b) {
        var da = a.dueDate || '9999-99-99', db = b.dueDate || '9999-99-99';
        if (da !== db) return da < db ? -1 : 1;
        return (PRIO_RANK[a.priority] != null ? PRIO_RANK[a.priority] : 1) - (PRIO_RANK[b.priority] != null ? PRIO_RANK[b.priority] : 1);
      });
      extra.forEach(function (tk) { if (list.length < 5) list.push(tk); });
    }
    list = list.slice(0, 5);
    if (!list.length) {
      return '<div class="td-empty"><p class="empty">All clear for now. No open tasks waiting.</p><a class="btn btn-soft td-empty-btn" href="#/tasks">' + I('plus') + 'Add a task</a></div>';
    }
    return '<ul class="td-tasks">' + list.map(function (tk) {
      var duePill = '';
      if (tk.dueDate) {
        var dd = C.diffDays(t, C.parse(tk.dueDate));
        var dcls = dd < 0 ? ' overdue' : dd === 0 ? ' is-today' : '';
        var dtxt = dd < 0 ? ((-dd) + 'd overdue') : dd === 0 ? ('Today' + (tk.dueTime ? ' ' + tk.dueTime : '')) : dd === 1 ? ('Tomorrow' + (tk.dueTime ? ' ' + tk.dueTime : '')) : (C.short(C.parse(tk.dueDate)) + (tk.dueTime ? ' ' + tk.dueTime : ''));
        duePill = '<span class="td-pill' + dcls + '">' + esc(dtxt) + '</span>';
      }
      var prio = tk.priority || 'med';
      var prioPill = '<span class="td-prio p-' + esc(prio) + '">' + (PRIO_LABEL[prio] || 'Med') + '</span>';
      return '<li class="td-tk tone-' + esc(tk.color || 'blue') + (tk.status === 'done' ? ' done' : '') + '">' +
        '<button class="td-tk-check" data-act="tdTaskToggle" data-id="' + esc(tk.id) + '" aria-label="Mark ' + esc(tk.title) + ' done">' + A.check(tk.status === 'done') + '</button>' +
        '<button class="td-tk-main" data-act="tdTaskOpen" data-id="' + esc(tk.id) + '"><span class="td-tk-t">' + esc(tk.title) + '</span><span class="td-tk-meta">' + duePill + prioPill + '</span></button></li>';
    }).join('') + '</ul>';
  }
  A.act.tdTaskToggle = function (el) {
    var id = el.getAttribute('data-id');
    if (typeof A.taskToggle === 'function') {
      var updated = A.taskToggle(id);
      if (updated && updated.status === 'done') A.sparkle(el);
    } else {
      var st = C.store.obj('s_tasks'), items = st.items || [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].id === id) {
          items[i].status = items[i].status === 'done' ? 'todo' : 'done';
          items[i].completedAt = items[i].status === 'done' ? Date.now() : null;
          A.save();
          if (items[i].status === 'done') A.sparkle(el);
          break;
        }
      }
    }
    A.render();
  };
  A.act.tdTaskOpen = function (el) {
    var id = el.getAttribute('data-id');
    if (typeof A.taskOpenEdit === 'function') A.taskOpenEdit(id);
    else location.hash = '#/tasks';
  };

  function notePlain(html) {
    return String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
  }
  function noteSnippet(n) {
    var blocks = Array.isArray(n.blocks) ? n.blocks : [];
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      if (!b) continue;
      if ((b.type === 'text' || b.type === 'heading') && b.html) {
        var txt = notePlain(b.html);
        if (txt) return txt;
      }
      if (b.type === 'checklist' && Array.isArray(b.items)) {
        for (var j = 0; j < b.items.length; j++) {
          if (b.items[j] && b.items[j].text) return b.items[j].text;
        }
      }
    }
    return '';
  }
  function noteHasSketch(n) {
    if (n.mode === 'paper' && Array.isArray(n.paperStrokes) && n.paperStrokes.length) return true;
    var blocks = Array.isArray(n.blocks) ? n.blocks : [];
    return blocks.some(function (b) { return b && b.type === 'sketch' && Array.isArray(b.strokes) && b.strokes.length; });
  }
  function noteWhen(ts) {
    if (!ts) return '';
    var d = new Date(ts), dd = C.diffDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), C.today());
    return dd === 0 ? 'Today' : dd === 1 ? 'Yesterday' : C.short(d);
  }
  function notesCardBody() {
    var st = C.store.obj('s_notes');
    var list = (Array.isArray(st.notes) ? st.notes : []).filter(function (n) { return n && !n.deletedAt; });
    list.sort(function (a, b) { return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0); });
    list = list.slice(0, 3);
    if (!list.length) {
      return '<div class="td-empty"><p class="empty">No notes yet. Jot an idea or sketch with Apple Pencil.</p><a class="btn btn-soft td-empty-btn" href="#/notes">' + I('notes') + 'Open notes</a></div>';
    }
    return '<ul class="td-notes">' + list.map(function (n) {
      var snip = noteSnippet(n), sk = noteHasSketch(n), when = noteWhen(n.updatedAt || n.createdAt);
      return '<li><button class="td-nt" data-act="tdNoteOpen" data-id="' + esc(n.id) + '">' +
        '<span class="td-nt-top"><b class="td-nt-t">' + esc(n.title || 'Untitled note') + '</b>' + (when ? '<span class="td-nt-when">' + esc(when) + '</span>' : '') + '</span>' +
        '<span class="td-nt-sub">' + (sk ? '<span class="td-nt-sk">' + I('sketch') + 'Sketch</span>' : '') + '<span class="td-nt-snip">' + esc(snip || (sk ? 'Handwritten note' : 'Empty note')) + '</span></span>' +
        '</button></li>';
    }).join('') + '</ul>';
  }
  A.act.tdNoteOpen = function (el) {
    var id = el.getAttribute('data-id');
    var st = C.store.obj('s_notes');
    st.ui = st.ui || {};
    st.ui.view = 'all';
    st.ui.activeId = id;
    A.save();
    location.hash = '#/notes';
  };
  A.act.tdCustomize = function () {
    A._tdEdit = !A._tdEdit;
    A.render();
  };
  A.act.tdSidebarSettings = function () {
    A._tdEdit = false;
    location.hash = '#/settings';
    setTimeout(function () {
      var el = document.getElementById('st-customize');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  // ---------- customizable Today dashboard registry ----------
  A.DASHBOARD_CARDS = [
    { id: 'tasks', label: 'Tasks & deadlines', desc: 'Open tasks and upcoming deadlines', available: function (P) { return !!(P.mod && P.mod.tasks); } },
    { id: 'timer', label: 'Focus timer', desc: 'Stopwatch & countdown that logs time to Schedule', available: function () { return typeof A.focusTimerCard === 'function'; } },
    { id: 'habits', label: 'Habit garden', desc: 'Daily and weekly habit tiles', available: function (P) { return !!(P.habits && P.habits.length); } },
    { id: 'ibadah', label: 'Ibadah', desc: 'Daily prayers, Quran & fasting', available: function (P) { return !!(P.mod && P.mod.ibadah) && typeof A.ibadahCard === 'function'; } },
    { id: 'week', label: 'Your week', desc: 'Weekly schedule overview', available: function () { return true; } },
    { id: 'top3', label: 'Top three for today', desc: 'Your three main priorities today', available: function () { return true; } },
    { id: 'notes', label: 'Recent notes', desc: 'Latest notes and sketches', available: function (P) { return !!(P.mod && P.mod.notes); } },
    { id: 'water', label: 'Drink water', desc: 'Daily glass counter', available: function (P) { return !!(P.mod && P.mod.water); } },
    { id: 'mood', label: 'How do you feel?', desc: 'Quick daily mood check-in', available: function (P) { return !!(P.mod && P.mod.mood); } },
    { id: 'soon', label: 'Coming up', desc: 'Upcoming deadlines, dates and trips', available: function () { return true; } },
    { id: 'journal', label: 'Today\'s page', desc: 'Daily writing prompt', available: function (P) { return !!(P.mod && P.mod.journal); } },
    { id: 'gratitude', label: 'Gratitude & breathe', desc: 'Daily gratitude or breathing pause', available: function () { return true; } },
    { id: 'goals', label: 'Where you\'re headed', desc: 'Progress on your yearly goals', available: function (P) { return !!(P.goals && P.goals.length); } },
    { id: 'insights', label: 'Weekly insights', desc: 'Your week in habits, prayers, tasks & focus', available: function (P) { return !!(P.mod && P.mod.insights) && typeof A.insightsCard === 'function'; } },
    { id: 'consistency', label: 'Consistency', desc: '26-week habit heatmap', available: function (P) { return !!(P.habits && P.habits.length); } }
  ];
  A.dashPrefs = function (P) {
    P = P || A.P || {};
    var avail = A.DASHBOARD_CARDS.filter(function (c) { return !c.available || c.available(P); });
    var availMap = {};
    avail.forEach(function (c) { availMap[c.id] = c; });
    var st = C.store.obj('settings');
    var dash = (st && st.dashboard && typeof st.dashboard === 'object') ? st.dashboard : null;
    var cleanHidden = {};
    if (dash && dash.hidden && typeof dash.hidden === 'object') {
      Object.keys(dash.hidden).forEach(function (id) {
        if (dash.hidden[id] && availMap[id]) cleanHidden[id] = true;
      });
    }
    var cleanSpans = {};
    if (dash && dash.spans && typeof dash.spans === 'object') {
      Object.keys(dash.spans).forEach(function (id) {
        var v = +dash.spans[id];
        if (availMap[id] && (v === 6 || v === 12)) cleanSpans[id] = v;
      });
    }
    var order = [], seen = {};
    if (dash && Array.isArray(dash.order)) {
      dash.order.forEach(function (id) {
        if (availMap[id] && !seen[id]) { seen[id] = true; order.push(id); }
      });
    }
    avail.forEach(function (c) {
      if (!seen[c.id]) { seen[c.id] = true; order.push(c.id); }
    });
    var items = order.map(function (id) { return availMap[id]; });
    return { order: order, hidden: cleanHidden, spans: cleanSpans, items: items };
  };

  function ensureDash(P) {
    var prefs = A.dashPrefs(P || A.P);
    var st = C.store.obj('settings');
    var hiddenCopy = {}, spansCopy = {};
    Object.keys(prefs.hidden).forEach(function (k) { hiddenCopy[k] = true; });
    Object.keys(prefs.spans).forEach(function (k) { spansCopy[k] = prefs.spans[k]; });
    st.dashboard = { order: prefs.order.slice(), hidden: hiddenCopy, spans: spansCopy };
    return st.dashboard;
  }
  function defaultSpan(id) {
    return { tasks: 6, timer: 6, habits: 12, ibadah: 6, week: 12, top3: 6, notes: 6, water: 4, mood: 4, soon: 4, journal: 7, gratitude: 5, goals: 12, insights: 6, consistency: 12 }[id] || 6;
  }
  A.tdReorderCard = function (fromId, toId) {
    if (!fromId || !toId || fromId === toId) return;
    var d = ensureDash(A.P);
    var fi = d.order.indexOf(fromId), ti = d.order.indexOf(toId);
    if (fi < 0 || ti < 0) return;
    d.order.splice(fi, 1);
    d.order.splice(ti, 0, fromId);
    A.save();
    A.render();
  };
  A.act.tdCardMove = function (el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var id = el.getAttribute('data-id'), dir = +el.getAttribute('data-dir');
    var d = ensureDash(A.P);
    var vis = d.order.filter(function (x) { return !d.hidden[x]; });
    var vi = vis.indexOf(id), target = vis[vi + dir];
    if (vi < 0 || !target) return;
    var fi = d.order.indexOf(id), ti = d.order.indexOf(target);
    d.order[fi] = target;
    d.order[ti] = id;
    A.save();
    A.render();
  };
  A.act.tdCardSpan = function (el) {
    var id = el.getAttribute('data-id');
    var d = ensureDash(A.P);
    var cur = d.spans[id] || defaultSpan(id);
    d.spans[id] = cur >= 12 ? 6 : 12;
    A.save();
    A.render();
  };
  A.act.tdCardHide = function (el) {
    var id = el.getAttribute('data-id');
    var d = ensureDash(A.P);
    d.hidden[id] = true;
    A.save();
    A.render();
  };
  A.act.tdCardShow = function (el) {
    var id = el.getAttribute('data-id');
    var d = ensureDash(A.P);
    delete d.hidden[id];
    A.save();
    A.render();
  };
  A.act.tdDashReset = function () {
    var st = C.store.obj('settings');
    delete st.dashboard;
    A.save();
    A.render();
    A.toast('Home layout reset');
  };

  function editBanner(P, prefs) {
    var hiddenItems = prefs.items.filter(function (c) { return prefs.hidden[c.id]; });
    var tray = hiddenItems.length
      ? '<div class="td-hidden-tray"><span class="td-hidden-lbl">Hidden widgets:</span>' + hiddenItems.map(function (c) {
        return '<button class="td-add-pill" data-act="tdCardShow" data-id="' + esc(c.id) + '">' + I('plus') + '<span>' + esc(c.label) + '</span></button>';
      }).join('') + '</div>'
      : '';
    return '<div class="td-edit-banner" role="region" aria-label="Customize home layout">' +
      '<div class="td-eb-top"><div class="td-eb-txt"><b>Edit home</b><span>Arrange your home widgets — drag to reorder, resize width, or hide.</span></div>' +
      '<div class="td-eb-acts"><button class="btn btn-quiet td-eb-btn" data-act="tdDashReset">Reset layout</button>' +
      '<button class="btn btn-quiet td-eb-btn" data-act="tdSidebarSettings">' + I('sliders') + 'Sidebar settings</button>' +
      '<button class="btn btn-soft td-eb-btn" data-act="tdCustomize">' + I('check') + 'Done</button></div></div>' +
      tray + '</div>';
  }
  function cardEditBar(id, span, idx, total) {
    var isFull = span >= 12;
    var first = idx === 0, last = idx === total - 1;
    return '<div class="td-ed-bar" data-card-id="' + esc(id) + '" draggable="true">' +
      '<span class="td-ed-drag" title="Drag to reorder" aria-hidden="true">&#8942;&#8942;</span>' +
      '<div class="td-ed-btns">' +
      '<button class="td-ed-btn" data-act="tdCardMove" data-id="' + esc(id) + '" data-dir="-1" aria-label="Move earlier" aria-disabled="' + first + '"' + (first ? ' disabled' : '') + '>&#8592;</button>' +
      '<button class="td-ed-btn" data-act="tdCardMove" data-id="' + esc(id) + '" data-dir="1" aria-label="Move later" aria-disabled="' + last + '"' + (last ? ' disabled' : '') + '>&#8594;</button>' +
      '<button class="td-ed-btn td-ed-w" data-act="tdCardSpan" data-id="' + esc(id) + '" aria-label="Toggle width between half and full">' + (isFull ? 'Full' : 'Half') + '</button>' +
      '<button class="td-ed-btn td-ed-hide" data-act="tdCardHide" data-id="' + esc(id) + '" aria-label="Hide widget">Hide</button>' +
      '</div></div>';
  }

  function buildDashCard(id, P, blush) {
    if (id === 'tasks') return { title: blush ? 'tasks & deadlines' : 'Tasks & deadlines', cls: 'td-tasks-card', span: 6, leaf: 'L', aside: go('tasks', 'All tasks'), body: tasksCardBody() };
    if (id === 'timer' && typeof A.focusTimerCard === 'function') return Object.assign({}, A.focusTimerCard(P));
    if (id === 'habits') return { title: blush ? 'habits' : P.theme === 'summit' ? 'Trail lanterns' : 'Habit garden', cls: 'garden', span: 12, leaf: 'R', aside: '<span class="garden-count muted">' + gardenCount(P) + '</span>' + go('habits', 'All habits'), body: '<div class="habits">' + P.habits.map(habitTile).join('') + '</div>' };
    if (id === 'ibadah' && typeof A.ibadahCard === 'function') return Object.assign({}, A.ibadahCard(P));
    if (id === 'week') return { title: blush ? 'this week' : 'Your week', cls: 'week-card', span: 12, leaf: 'L', aside: go('schedule', 'Open schedule'), body: weekView(P) };
    if (id === 'top3') return { title: blush ? 'the daily view' : 'Top three for today', cls: 'top3', span: 6, leaf: 'L', body: top3(P) };
    if (id === 'notes') return { title: blush ? 'recent notes' : 'Recent notes', cls: 'td-notes-card', span: 6, leaf: 'R', aside: go('notes', 'All notes'), body: notesCardBody() };
    if (id === 'water') { var wc = waterCard(P); wc.aside = go('health', 'Health'); return wc; }
    if (id === 'mood') return { title: blush ? 'how do you feel?' : 'How do you feel?', tone: blush ? '' : 'pink', cls: 'moodcard', span: 4, leaf: 'L', body: moodPicker(null) };
    if (id === 'soon') return { title: blush ? 'coming up' : 'Coming up', cls: 'soon-card', tone: blush ? '' : 'sand', span: 4, leaf: 'R', aside: go('tasks', 'Tasks') || go('people', 'People') || go('year', 'Your year'), body: comingUp(P) };
    if (id === 'journal') { var pc = promptCard(P, 7); pc.aside = (pc.aside || '') + go('journal', 'Journal'); return pc; }
    if (id === 'gratitude') {
      if (P.mod.gratitude && A.gratitudeCard) return Object.assign({}, A.gratitudeCard(P, 5));
      return { title: blush ? 'breathe' : 'Breathe', cls: 'breathe-card', tone: blush ? '' : 'lilac', span: 5, leaf: 'R', body: breathe() };
    }
    if (id === 'goals') return { title: blush ? 'where you\'re headed' : 'Where you\'re headed', cls: 'headed-card', span: 12, leaf: 'R', aside: go('goals', 'All goals'), body: headed(P) };
    if (id === 'insights' && typeof A.insightsCard === 'function') return Object.assign({}, A.insightsCard(P));
    if (id === 'consistency') return { title: blush ? 'consistency' : 'Consistency', sub: 'The last 26 weeks of your daily habits', cls: 'consistency', span: 12, leaf: 'L', aside: go('year', 'Your year'), body: heat(P, 26) };
    return null;
  }

  A.screen('today', { nav: 'Today', title: 'Today', icon: 'sun', group: 'day', render: function (P) {
    var cards = [];
    var blush = A.blush(), ys0 = A.yearStatus();
    if (ys0.before) {
      var steps = [];
      if (P.mod.look_back) steps.push(['lookback', 'Look back at ' + (P.year - 1)]);
      if (P.mod.life_wheel && P.areas.length >= 3) steps.push(['wheel', 'Rate your life wheel']);
      steps.push(['goals', 'Read through your goals']);
      if (P.vision.length) steps.push(['vision', 'Look at your vision board']);
      cards.push({ title: blush ? 'before ' + P.year + ' begins' : 'Before ' + P.year + ' begins', cls: 'starter', span: 12, leaf: 'L', body: '<ol class="steps">' + steps.map(function (x) { return '<li><a href="#/' + x[0] + '">' + x[1] + '</a></li>'; }).join('') + '</ol>' });
    }
    var prefs = A.dashPrefs(P);
    var visIds = prefs.order.filter(function (id) { return !prefs.hidden[id]; });
    visIds.forEach(function (id, idx) {
      var c = buildDashCard(id, P, blush);
      if (!c) return;
      if (prefs.spans[id]) c.span = prefs.spans[id];
      if (A._tdEdit) {
        c.cls = (c.cls ? c.cls + ' ' : '') + 'td-editable';
        c.body = cardEditBar(id, c.span || 6, idx, visIds.length) + c.body;
      }
      cards.push(c);
    });
    var heroHtml = (blush ? blushHero(P) : meadowHero(P)) + (A._tdEdit ? editBanner(P, prefs) : '');
    return A.page({ hero: heroHtml, cards: cards });
  }, after: function (main) {
    var view = main && main.querySelector ? main.querySelector('.view-today') : null;
    if (view) view.classList.toggle('editing', !!A._tdEdit);
    if (typeof A.focusTimerAfter === 'function') A.focusTimerAfter(main);
    if (!A._tdEdit || !main || !main.querySelectorAll) return;
    var dragId = null;
    var bars = main.querySelectorAll('.td-ed-bar[data-card-id]');
    bars.forEach(function (bar) {
      var card = bar.closest('.card');
      if (!card) return;
      var id = bar.getAttribute('data-card-id');
      card.setAttribute('draggable', 'true');
      card.setAttribute('data-card-id', id);
      card.addEventListener('dragstart', function (e) {
        if (e.target && e.target.closest('button, input, textarea, select, a')) { e.preventDefault(); return; }
        dragId = id;
        card.classList.add('td-dragging');
        if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); }
      });
      card.addEventListener('dragover', function (e) {
        if (!dragId || dragId === id) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        card.classList.add('td-drop-over');
      });
      card.addEventListener('dragleave', function (e) {
        if (!card.contains(e.relatedTarget)) card.classList.remove('td-drop-over');
      });
      card.addEventListener('drop', function (e) {
        e.preventDefault();
        card.classList.remove('td-drop-over');
        var from = dragId || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
        dragId = null;
        if (from && from !== id) A.tdReorderCard(from, id);
      });
      card.addEventListener('dragend', function () {
        dragId = null;
        main.querySelectorAll('.td-dragging, .td-drop-over').forEach(function (x) {
          x.classList.remove('td-dragging', 'td-drop-over');
        });
      });
    });
  } });
})();
