/* Tasks (screen id: tasks) — Work & Personal To-Do Tasks with deadlines, subtasks & Google Calendar links.
   One section per file: see docs/SECTION-GUIDE.md.
   State lives in C.store.obj('s_tasks') so JSON backups export and restore everything automatically. */
(function () {
  var esc = C.esc, I = Icons.get, A = App;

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

  var PRIOS = [
    { id: 'high', label: 'High', rank: 0 },
    { id: 'med',  label: 'Med',  rank: 1 },
    { id: 'low',  label: 'Low',  rank: 2 }
  ];
  var PRIO_MAP = {};
  PRIOS.forEach(function (p) { PRIO_MAP[p.id] = p; });

  var STATUSES = [
    { id: 'todo',  label: 'To do' },
    { id: 'doing', label: 'In progress' },
    { id: 'done',  label: 'Done' }
  ];
  var STATUS_MAP = {};
  STATUSES.forEach(function (st) { STATUS_MAP[st.id] = st; });

  var TABS = [
    { id: 'overdue',  label: 'Overdue' },
    { id: 'today',    label: 'Today' },
    { id: 'upcoming', label: 'Upcoming' },
    { id: 'all',      label: 'All' },
    { id: 'done',     label: 'Completed' }
  ];

  var editDraft = null; // { id, subtasks: [{ id, text, done }] } while Edit modal is open
  var quickDraft = { dueDate: '', dueTime: '', priority: 'med', category: 'work' };

  // ---------- helpers ----------
  function uid(prefix) {
    return (prefix || 'tk') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function isComposing(e) {
    return !!(e && (e.isComposing || e.keyCode === 229));
  }
  function validIso(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  }
  function normTime(hhmm) {
    if (typeof hhmm !== 'string') return '';
    var s = hhmm.trim();
    if (!/^\d{1,2}:\d{2}$/.test(s)) return '';
    var p = s.split(':');
    var h = Math.max(0, Math.min(23, parseInt(p[0], 10) || 0));
    var m = Math.max(0, Math.min(59, parseInt(p[1], 10) || 0));
    return C.pad(h) + ':' + C.pad(m);
  }
  function catInfo(cat) {
    return CAT_MAP[cat] || CAT_MAP.work;
  }
  function colorForCat(cat) {
    return catInfo(cat).color;
  }
  function prioRank(p) {
    return PRIO_MAP[p] ? PRIO_MAP[p].rank : 1;
  }
  function announce(msg) {
    var live = document.getElementById('tk-live');
    if (!live) return;
    live.textContent = '';
    setTimeout(function () { if (live) live.textContent = msg; }, 20);
  }

  // ---------- state ----------
  function getState() {
    var s = C.store.obj('s_tasks');
    if (!Array.isArray(s.items)) s.items = [];
    if (!s.ui || typeof s.ui !== 'object') s.ui = {};
    if (['all', 'overdue', 'today', 'upcoming', 'done'].indexOf(s.ui.tab) < 0) s.ui.tab = 'all';
    if (s.ui.cat !== 'all' && !CAT_MAP[s.ui.cat]) s.ui.cat = 'all';
    if (s.ui.prio !== 'all' && !PRIO_MAP[s.ui.prio]) s.ui.prio = 'all';
    if (typeof s.ui.search !== 'string') s.ui.search = '';
    if (['due', 'priority', 'created'].indexOf(s.ui.sort) < 0) s.ui.sort = 'due';
    return s;
  }

  function findTask(id) {
    var items = getState().items;
    for (var i = 0; i < items.length; i++) {
      if (items[i] && items[i].id === id) return items[i];
    }
    return null;
  }

  // ---------- Google Calendar link builder ----------
  function buildGcalUrl(task) {
    if (!task || !validIso(task.dueDate)) return '';
    var dCompact = task.dueDate.replace(/-/g, '');
    var tNorm = normTime(task.dueTime);
    var datesParam = '';
    if (!tNorm) {
      var nextIso = C.iso(C.addDays(C.parse(task.dueDate), 1)).replace(/-/g, '');
      datesParam = dCompact + '/' + nextIso;
    } else {
      var parts = tNorm.split(':');
      var startMins = parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
      var endMins = startMins + 30;
      var endDateCompact = dCompact;
      if (endMins >= 1440) {
        endMins -= 1440;
        endDateCompact = C.iso(C.addDays(C.parse(task.dueDate), 1)).replace(/-/g, '');
      }
      var endH = C.pad(Math.floor(endMins / 60));
      var endM = C.pad(endMins % 60);
      var startH = parts[0];
      var startM = parts[1];
      datesParam = dCompact + 'T' + startH + startM + '00/' + endDateCompact + 'T' + endH + endM + '00';
    }

    var detailParts = [];
    if (task.notes && task.notes.trim()) detailParts.push(task.notes.trim());
    if (Array.isArray(task.subtasks) && task.subtasks.length) {
      var subLines = task.subtasks.map(function (st) {
        return (st.done ? '[x] ' : '[ ] ') + (st.text || '');
      });
      detailParts.push('Subtasks:\n' + subLines.join('\n'));
    }
    if (!detailParts.length) {
      var cLabel = catInfo(task.category).label;
      var pLabel = (PRIO_MAP[task.priority] || PRIO_MAP.med).label;
      detailParts.push('Category: ' + cLabel + ' | Priority: ' + pLabel);
    }

    return 'https://calendar.google.com/calendar/render?action=TEMPLATE' +
      '&text=' + encodeURIComponent(task.title || 'Task') +
      '&dates=' + encodeURIComponent(datesParam) +
      '&details=' + encodeURIComponent(detailParts.join('\n\n'));
  }

  // ---------- public API on App ----------
  A.tasksAll = function () {
    return getState().items;
  };

  A.tasksForDate = function (iso) {
    if (!validIso(iso)) return [];
    return getState().items.filter(function (t) {
      return t && t.dueDate === iso;
    });
  };

  A.tasksUpcoming = function (fromIso, days) {
    var base = validIso(fromIso) ? fromIso : C.todayIso();
    var span = (typeof days === 'number' && !isNaN(days) && days >= 0) ? days : 60;
    var maxIso = C.iso(C.addDays(C.parse(base), span));
    return getState().items
      .filter(function (t) {
        return t && t.status !== 'done' && validIso(t.dueDate) && t.dueDate <= maxIso;
      })
      .sort(function (a, b) {
        if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
        var pa = prioRank(a.priority), pb = prioRank(b.priority);
        if (pa !== pb) return pa - pb;
        var ta = a.dueTime || '99:99', tb = b.dueTime || '99:99';
        if (ta !== tb) return ta < tb ? -1 : 1;
        return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
      });
  };

  A.taskToggle = function (id) {
    var t = findTask(id);
    if (!t) return null;
    if (t.status === 'done') {
      t.status = 'todo';
      t.completedAt = null;
    } else {
      t.status = 'done';
      t.completedAt = new Date().toISOString();
    }
    A.save();
    return t;
  };

  A.taskGcalUrl = buildGcalUrl;

  A.taskOpenEdit = function (id) {
    var t = findTask(id);
    if (!t) return;
    editDraft = {
      id: t.id,
      subtasks: (Array.isArray(t.subtasks) ? t.subtasks : []).map(function (st) {
        return { id: st.id || uid('sub'), text: String(st.text || ''), done: !!st.done };
      })
    };
    openEditModal(t);
  };

  // ---------- sorting & filtering ----------
  function tabCounts(items, todayIso) {
    var c = { overdue: 0, today: 0, upcoming: 0, all: 0, done: 0 };
    items.forEach(function (t) {
      if (!t) return;
      c.all++;
      if (t.status === 'done') {
        c.done++;
        return;
      }
      if (validIso(t.dueDate)) {
        if (t.dueDate < todayIso) c.overdue++;
        else if (t.dueDate === todayIso) c.today++;
        else c.upcoming++;
      }
    });
    return c;
  }

  function filterAndSort(items, ui, todayIso) {
    var q = (ui.search || '').trim().toLowerCase();
    var out = items.filter(function (t) {
      if (!t) return false;
      // tab filter
      if (ui.tab === 'overdue') {
        if (t.status === 'done' || !validIso(t.dueDate) || t.dueDate >= todayIso) return false;
      } else if (ui.tab === 'today') {
        if (t.status === 'done' || t.dueDate !== todayIso) return false;
      } else if (ui.tab === 'upcoming') {
        if (t.status === 'done' || !validIso(t.dueDate) || t.dueDate <= todayIso) return false;
      } else if (ui.tab === 'done') {
        if (t.status !== 'done') return false;
      }
      // category filter
      if (ui.cat !== 'all' && t.category !== ui.cat) return false;
      // priority filter
      if (ui.prio !== 'all' && t.priority !== ui.prio) return false;
      // search filter
      if (q) {
        var hay = (t.title || '') + ' ' + (t.notes || '') + ' ' + catInfo(t.category).label;
        if (Array.isArray(t.subtasks)) {
          hay += ' ' + t.subtasks.map(function (st) { return st.text || ''; }).join(' ');
        }
        if (hay.toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });

    out.sort(function (a, b) {
      // Keep active tasks above completed tasks in "all" tab
      if (ui.tab === 'all') {
        var ad = a.status === 'done' ? 1 : 0;
        var bd = b.status === 'done' ? 1 : 0;
        if (ad !== bd) return ad - bd;
      }
      if (ui.sort === 'priority') {
        var pa = prioRank(a.priority), pb = prioRank(b.priority);
        if (pa !== pb) return pa - pb;
        var da = validIso(a.dueDate) ? a.dueDate : '9999-99-99';
        var db = validIso(b.dueDate) ? b.dueDate : '9999-99-99';
        if (da !== db) return da < db ? -1 : 1;
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      }
      if (ui.sort === 'created') {
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      }
      // default: 'due'
      var d1 = validIso(a.dueDate) ? a.dueDate : '9999-99-99';
      var d2 = validIso(b.dueDate) ? b.dueDate : '9999-99-99';
      if (d1 !== d2) return d1 < d2 ? -1 : 1;
      var t1 = a.dueTime || '99:99';
      var t2 = b.dueTime || '99:99';
      if (t1 !== t2) return t1 < t2 ? -1 : 1;
      var p1 = prioRank(a.priority), p2 = prioRank(b.priority);
      if (p1 !== p2) return p1 - p2;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });

    return out;
  }

  // ---------- deadline formatting ----------
  function deadlineMeta(t, todayIso) {
    if (!validIso(t.dueDate)) return null;
    var diff = C.diffDays(C.parse(todayIso), C.parse(t.dueDate));
    var cls = 'upcoming';
    var label = C.short(C.parse(t.dueDate));
    if (t.status !== 'done' && diff < 0) {
      cls = 'overdue';
      label = diff === -1 ? 'Yesterday' : (-diff) + 'd overdue';
    } else if (diff === 0) {
      cls = 'today';
      label = 'Today';
    } else if (diff === 1) {
      cls = 'soon';
      label = 'Tomorrow';
    } else if (diff > 1 && diff <= 7) {
      cls = 'soon';
    }
    if (t.dueTime) label += ' · ' + t.dueTime;
    return { cls: cls, label: label };
  }

  // ---------- render helpers ----------
  function renderTaskRow(t, todayIso) {
    var done = t.status === 'done';
    var cat = catInfo(t.category);
    var color = t.color || cat.color;
    var prio = PRIO_MAP[t.priority] || PRIO_MAP.med;
    var st = STATUS_MAP[t.status] || STATUS_MAP.todo;
    var dl = deadlineMeta(t, todayIso);
    var subs = Array.isArray(t.subtasks) ? t.subtasks : [];
    var subDone = subs.filter(function (x) { return x && x.done; }).length;
    var gcal = buildGcalUrl(t);

    return '<li class="tk-item tone-' + esc(color) + (done ? ' is-done' : '') + (dl && dl.cls === 'overdue' ? ' is-overdue' : '') + '" data-tid="' + esc(t.id) + '">' +
      '<button type="button" class="tk-chk" data-act="tkToggle" data-id="' + esc(t.id) + '" aria-pressed="' + done + '" aria-label="' + esc((done ? 'Mark incomplete: ' : 'Complete: ') + t.title) + '">' +
        A.check(done) +
      '</button>' +
      '<div class="tk-body">' +
        '<div class="tk-top-line">' +
          '<button type="button" class="tk-title-btn" data-act="tkOpenEdit" data-id="' + esc(t.id) + '">' +
            '<span class="tk-title">' + esc(t.title) + '</span>' +
          '</button>' +
        '</div>' +
        '<div class="tk-meta">' +
          '<button type="button" class="tk-status st-' + esc(st.id) + '" data-act="tkStatus" data-id="' + esc(t.id) + '" title="Click to change status">' +
            '<span class="tk-st-dot" aria-hidden="true"></span>' + esc(st.label) +
          '</button>' +
          '<span class="tk-prio pr-' + esc(prio.id) + '">' + esc(prio.label) + '</span>' +
          '<span class="tk-cat-chip"><i class="tk-dot" aria-hidden="true"></i>' + esc(cat.label) + '</span>' +
          (dl ? '<span class="tk-due is-' + esc(dl.cls) + '">' + I('calendar') + '<span>' + esc(dl.label) + '</span></span>' : '') +
          (subs.length ? '<span class="tk-sub-badge" title="Subtasks completed">' + I('checklist') + '<span>' + subDone + '/' + subs.length + '</span></span>' : '') +
        '</div>' +
      '</div>' +
      '<div class="tk-actions">' +
        (gcal ? '<a class="tk-icon-act tk-gcal-btn" href="' + esc(gcal) + '" target="_blank" rel="noopener noreferrer" aria-label="Add to Google Calendar" title="Add to Google Calendar">' + I('calendar') + '</a>' : '') +
        '<button type="button" class="tk-icon-act" data-act="tkOpenEdit" data-id="' + esc(t.id) + '" aria-label="Edit task" title="Edit task">' + I('pen') + '</button>' +
        '<button type="button" class="tk-icon-act tk-del-btn" data-act="tkDelete" data-id="' + esc(t.id) + '" aria-label="Delete task" title="Delete task">' + I('trash') + '</button>' +
      '</div>' +
    '</li>';
  }

  function renderTaskListHtml(s, todayIso) {
    var list = filterAndSort(s.items, s.ui, todayIso);
    if (!list.length) {
      var msg = 'No tasks yet. Add your first task above.';
      if (s.items.length) {
        if (s.ui.search.trim()) msg = 'No tasks match "' + s.ui.search.trim() + '".';
        else if (s.ui.tab === 'overdue') msg = 'Nothing overdue — you are all caught up.';
        else if (s.ui.tab === 'today') msg = 'No tasks due today.';
        else if (s.ui.tab === 'upcoming') msg = 'No upcoming tasks scheduled.';
        else if (s.ui.tab === 'done') msg = 'No completed tasks yet.';
        else msg = 'No tasks match the current filters.';
      }
      return '<div class="tk-empty-wrap">' + A.empty(esc(msg)) + '</div>';
    }
    return '<ul class="tk-list">' + list.map(function (t) { return renderTaskRow(t, todayIso); }).join('') + '</ul>';
  }

  function renderTasks() {
    var s = getState();
    var ui = s.ui;
    var todayIso = C.todayIso();
    var counts = tabCounts(s.items, todayIso);
    var activeCount = counts.all - counts.done;

    var subParts = [];
    if (activeCount === 0 && counts.done === 0) subParts.push('Add work deadlines, errands, and personal to-dos');
    else {
      subParts.push(activeCount === 1 ? '1 active task' : activeCount + ' active tasks');
      if (counts.today > 0) subParts.push(counts.today + ' due today');
      if (counts.overdue > 0) subParts.push(counts.overdue + ' overdue');
    }

    var tabsHtml = TABS.map(function (tb) {
      var on = ui.tab === tb.id;
      var cnt = counts[tb.id] || 0;
      var alertCls = (tb.id === 'overdue' && cnt > 0) ? ' is-alert' : '';
      return '<button type="button" class="tk-tab' + (on ? ' on' : '') + alertCls + '" data-act="tkTab" data-tab="' + tb.id + '" aria-pressed="' + on + '" tabindex="' + (on ? '0' : '-1') + '">' +
        '<span>' + esc(tb.label) + '</span>' +
        '<span class="tk-tab-cnt">' + cnt + '</span>' +
      '</button>';
    }).join('');

    var catPillsHtml = '<button type="button" class="tk-cat-pill' + (ui.cat === 'all' ? ' on' : '') + '" data-act="tkCat" data-cat="all" data-c="all" aria-pressed="' + (ui.cat === 'all') + '">All</button>' +
      CATS.map(function (c) {
        var on = ui.cat === c.id;
        return '<button type="button" class="tk-cat-pill tone-' + c.color + (on ? ' on' : '') + '" data-act="tkCat" data-cat="' + c.id + '" aria-pressed="' + on + '">' +
          '<i class="tk-dot" aria-hidden="true"></i><span>' + esc(c.label) + '</span>' +
        '</button>';
      }).join('');

    var prioOpts = '<option value="all"' + (ui.prio === 'all' ? ' selected' : '') + '>All priorities</option>' +
      PRIOS.map(function (p) {
        return '<option value="' + p.id + '"' + (ui.prio === p.id ? ' selected' : '') + '>' + esc(p.label) + ' priority</option>';
      }).join('');

    var sortOpts = [
      { id: 'due', label: 'Sort: Due date' },
      { id: 'priority', label: 'Sort: Priority' },
      { id: 'created', label: 'Sort: Newest' }
    ].map(function (o) {
      return '<option value="' + o.id + '"' + (ui.sort === o.id ? ' selected' : '') + '>' + esc(o.label) + '</option>';
    }).join('');

    var qPrioOpts = PRIOS.map(function (p) {
      return '<option value="' + p.id + '"' + (quickDraft.priority === p.id ? ' selected' : '') + '>' + esc(p.label) + '</option>';
    }).join('');

    var qCatOpts = CATS.map(function (c) {
      return '<option value="' + c.id + '"' + (quickDraft.category === c.id ? ' selected' : '') + '>' + esc(c.label) + '</option>';
    }).join('');

    return '<div class="tk-shell">' +
      '<div id="tk-live" class="sr-only" role="status" aria-live="polite"></div>' +
      '<header class="tk-head">' +
        '<div class="tk-head-top">' +
          '<div class="tk-head-titles">' +
            '<h1 class="tk-h1">Tasks</h1>' +
            '<p class="tk-sub">' + esc(subParts.join(' · ')) + '</p>' +
          '</div>' +
          '<div class="tk-head-right">' +
            (counts.done > 0 ? '<button type="button" class="tk-clear-done" data-act="tkClearDone">' + I('trash') + '<span>Clear completed (' + counts.done + ')</span></button>' : '') +
            A.go('schedule', 'Schedule') +
          '</div>' +
        '</div>' +

        '<div class="tk-quick" role="form" aria-label="Quick add task">' +
          '<div class="tk-q-main">' +
            '<label class="sr-only" for="tk-q-title">Task title</label>' +
            '<input id="tk-q-title" class="tk-q-title" type="text" placeholder="Add a work or personal task…" autocomplete="off">' +
            '<button type="button" class="btn btn-soft tk-add-btn" data-act="tkAdd">' + I('plus') + '<span>Add</span></button>' +
          '</div>' +
          '<div class="tk-q-fields">' +
            '<label class="tk-q-field">' +
              '<span class="tk-q-lbl">Due date</span>' +
              '<input id="tk-q-date" type="date" value="' + esc(quickDraft.dueDate) + '" aria-label="Due date">' +
            '</label>' +
            '<label class="tk-q-field">' +
              '<span class="tk-q-lbl">Time</span>' +
              '<input id="tk-q-time" type="time" value="' + esc(quickDraft.dueTime) + '" aria-label="Due time">' +
            '</label>' +
            '<label class="tk-q-field">' +
              '<span class="tk-q-lbl">Priority</span>' +
              '<select id="tk-q-prio" aria-label="Priority">' + qPrioOpts + '</select>' +
            '</label>' +
            '<label class="tk-q-field">' +
              '<span class="tk-q-lbl">Category</span>' +
              '<select id="tk-q-cat" aria-label="Category">' + qCatOpts + '</select>' +
            '</label>' +
          '</div>' +
        '</div>' +

        '<div class="tk-tabs" role="toolbar" aria-label="Task views" focusgroup="toolbar wrap">' +
          tabsHtml +
        '</div>' +

        '<div class="tk-filters">' +
          '<div class="tk-search-wrap">' +
            I('search') +
            '<label class="sr-only" for="tk-search">Search tasks</label>' +
            '<input id="tk-search" class="tk-search" type="search" placeholder="Search tasks…" value="' + esc(ui.search) + '" data-live="tkSearch">' +
          '</div>' +
          '<div class="tk-cats" role="group" aria-label="Filter by category">' + catPillsHtml + '</div>' +
          '<div class="tk-selects">' +
            '<select class="tk-sel" data-in="tkPrio" aria-label="Filter by priority">' + prioOpts + '</select>' +
            '<select class="tk-sel" data-in="tkSort" aria-label="Sort tasks">' + sortOpts + '</select>' +
          '</div>' +
        '</div>' +
      '</header>' +

      '<div class="tk-body-wrap" id="tk-list-wrap">' +
        renderTaskListHtml(s, todayIso) +
      '</div>' +
    '</div>';
  }

  function afterTasks(root) {
    // IME-safe Enter on Quick-Add title input
    var titleIn = root.querySelector('#tk-q-title');
    if (titleIn) {
      titleIn.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !isComposing(e)) {
          e.preventDefault();
          A.act.tkAdd();
        }
      });
    }

    // Roving tabindex fallback for Smart View toolbar
    var tb = root.querySelector('.tk-tabs');
    if (tb) {
      tb.addEventListener('keydown', function (e) {
        var btns = Array.prototype.slice.call(tb.querySelectorAll('.tk-tab'));
        if (!btns.length) return;
        var idx = btns.indexOf(document.activeElement);
        if (idx < 0) return;
        var next = -1;
        if (e.key === 'ArrowRight') next = (idx + 1) % btns.length;
        else if (e.key === 'ArrowLeft') next = (idx - 1 + btns.length) % btns.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = btns.length - 1;
        if (next >= 0) {
          e.preventDefault();
          btns.forEach(function (b, i) { b.setAttribute('tabindex', i === next ? '0' : '-1'); });
          btns[next].focus();
        }
      });
    }
  }

  // ---------- Edit Modal ----------
  function renderEditSubtasksHtml() {
    if (!editDraft || !editDraft.subtasks.length) {
      return '<p class="tk-m-sub-empty">No subtasks yet.</p>';
    }
    return '<ul class="tk-m-subs">' + editDraft.subtasks.map(function (st) {
      return '<li class="tk-m-sub-row' + (st.done ? ' is-done' : '') + '">' +
        '<button type="button" class="tk-m-sub-chk" data-act="tkSubToggle" data-sid="' + esc(st.id) + '" aria-pressed="' + (!!st.done) + '" aria-label="Toggle subtask">' +
          A.check(!!st.done) +
        '</button>' +
        '<span class="tk-m-sub-txt">' + esc(st.text) + '</span>' +
        '<button type="button" class="tk-m-sub-del" data-act="tkSubDel" data-sid="' + esc(st.id) + '" aria-label="Remove subtask">' + I('close') + '</button>' +
      '</li>';
    }).join('') + '</ul>';
  }

  function refreshModalGcalLink() {
    var link = document.getElementById('tk-m-gcal');
    if (!link) return;
    var titleEl = document.getElementById('tk-m-title');
    var dateEl = document.getElementById('tk-m-date');
    var timeEl = document.getElementById('tk-m-time');
    var prioEl = document.getElementById('tk-m-prio');
    var catEl = document.getElementById('tk-m-cat');
    var notesEl = document.getElementById('tk-m-notes');
    var url = buildGcalUrl({
      title: titleEl ? titleEl.value.trim() : '',
      dueDate: dateEl ? dateEl.value : '',
      dueTime: timeEl ? timeEl.value : '',
      priority: prioEl ? prioEl.value : 'med',
      category: catEl ? catEl.value : 'work',
      notes: notesEl ? notesEl.value : '',
      subtasks: editDraft ? editDraft.subtasks : []
    });
    if (url) {
      link.setAttribute('href', url);
      link.classList.remove('is-disabled');
      link.removeAttribute('aria-disabled');
    } else {
      link.removeAttribute('href');
      link.classList.add('is-disabled');
      link.setAttribute('aria-disabled', 'true');
    }
  }

  function bindModalEvents() {
    var subIn = document.getElementById('tk-m-sub-in');
    if (subIn) {
      subIn.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !isComposing(e)) {
          e.preventDefault();
          A.act.tkSubAdd();
        }
      });
    }
    ['tk-m-title', 'tk-m-date', 'tk-m-time', 'tk-m-prio', 'tk-m-cat', 'tk-m-notes'].forEach(function (fid) {
      var el = document.getElementById(fid);
      if (el) {
        el.addEventListener('input', refreshModalGcalLink);
        el.addEventListener('change', refreshModalGcalLink);
      }
    });
  }

  function openEditModal(t) {
    var prioOpts = PRIOS.map(function (p) {
      return '<option value="' + p.id + '"' + (t.priority === p.id ? ' selected' : '') + '>' + esc(p.label) + '</option>';
    }).join('');
    var catOpts = CATS.map(function (c) {
      return '<option value="' + c.id + '"' + (t.category === c.id ? ' selected' : '') + '>' + esc(c.label) + '</option>';
    }).join('');
    var stOpts = STATUSES.map(function (st) {
      return '<option value="' + st.id + '"' + (t.status === st.id ? ' selected' : '') + '>' + esc(st.label) + '</option>';
    }).join('');
    var gcal = buildGcalUrl(t);

    var html = '<div class="tk-modal" data-tid="' + esc(t.id) + '">' +
      '<h2 class="tk-m-head">Edit task</h2>' +
      '<div class="tk-m-field">' +
        '<label class="tk-m-lbl" for="tk-m-title">Title</label>' +
        '<input id="tk-m-title" type="text" value="' + esc(t.title) + '" data-autofocus>' +
      '</div>' +
      '<div class="tk-m-row2">' +
        '<div class="tk-m-field">' +
          '<label class="tk-m-lbl" for="tk-m-date">Due date</label>' +
          '<input id="tk-m-date" type="date" value="' + esc(t.dueDate || '') + '">' +
        '</div>' +
        '<div class="tk-m-field">' +
          '<label class="tk-m-lbl" for="tk-m-time">Due time (optional)</label>' +
          '<input id="tk-m-time" type="time" value="' + esc(t.dueTime || '') + '">' +
        '</div>' +
      '</div>' +
      '<div class="tk-m-row3">' +
        '<div class="tk-m-field">' +
          '<label class="tk-m-lbl" for="tk-m-prio">Priority</label>' +
          '<select id="tk-m-prio">' + prioOpts + '</select>' +
        '</div>' +
        '<div class="tk-m-field">' +
          '<label class="tk-m-lbl" for="tk-m-cat">Category</label>' +
          '<select id="tk-m-cat">' + catOpts + '</select>' +
        '</div>' +
        '<div class="tk-m-field">' +
          '<label class="tk-m-lbl" for="tk-m-status">Status</label>' +
          '<select id="tk-m-status">' + stOpts + '</select>' +
        '</div>' +
      '</div>' +
      '<div class="tk-m-field">' +
        '<label class="tk-m-lbl" for="tk-m-notes">Notes</label>' +
        '<textarea id="tk-m-notes" rows="3" placeholder="Details, links, context…">' + esc(t.notes || '') + '</textarea>' +
      '</div>' +
      '<div class="tk-m-field">' +
        '<span class="tk-m-lbl">Subtasks</span>' +
        '<div id="tk-m-sub-list">' + renderEditSubtasksHtml() + '</div>' +
        '<div class="tk-m-sub-add">' +
          '<input id="tk-m-sub-in" type="text" placeholder="Add a subtask…" autocomplete="off">' +
          '<button type="button" class="tk-m-sub-btn" data-act="tkSubAdd" aria-label="Add subtask">' + I('plus') + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="tk-m-gcal-row">' +
        '<a id="tk-m-gcal" class="tk-m-gcal' + (gcal ? '' : ' is-disabled') + '"' + (gcal ? ' href="' + esc(gcal) + '"' : ' aria-disabled="true"') + ' target="_blank" rel="noopener noreferrer">' +
          I('calendar') + '<span>Add to Google Calendar</span>' +
        '</a>' +
      '</div>' +
      '<div class="tk-m-actions">' +
        '<button type="button" class="btn btn-soft" data-act="tkSaveEdit" data-id="' + esc(t.id) + '">Save changes</button>' +
        '<button type="button" class="tk-m-danger" data-act="tkDeleteModal" data-id="' + esc(t.id) + '">' + I('trash') + '<span>Delete</span></button>' +
      '</div>' +
    '</div>';

    A.modal(html);
    bindModalEvents();
  }

  // ---------- actions (all prefixed with tk) ----------
  A.act.tkAdd = function () {
    var titleEl = document.getElementById('tk-q-title');
    var title = titleEl ? titleEl.value.trim() : '';
    if (!title) {
      if (titleEl) titleEl.focus();
      return;
    }
    var dateEl = document.getElementById('tk-q-date');
    var timeEl = document.getElementById('tk-q-time');
    var prioEl = document.getElementById('tk-q-prio');
    var catEl = document.getElementById('tk-q-cat');

    var dueDate = dateEl && validIso(dateEl.value) ? dateEl.value : '';
    var dueTime = timeEl ? normTime(timeEl.value) : '';
    var priority = prioEl && PRIO_MAP[prioEl.value] ? prioEl.value : 'med';
    var category = catEl && CAT_MAP[catEl.value] ? catEl.value : 'work';

    quickDraft.priority = priority;
    quickDraft.category = category;
    quickDraft.dueDate = '';
    quickDraft.dueTime = '';

    var s = getState();
    var item = {
      id: uid('tk'),
      title: title,
      dueDate: dueDate,
      dueTime: dueTime,
      priority: priority,
      category: category,
      color: colorForCat(category),
      status: 'todo',
      notes: '',
      subtasks: [],
      createdAt: new Date().toISOString(),
      completedAt: null,
      gcalId: null
    };
    s.items.unshift(item);

    // If user is on "Completed" tab, switch to "All" so they see the newly added task
    if (s.ui.tab === 'done') s.ui.tab = 'all';

    A.save();
    A.render();
    var fresh = document.getElementById('tk-q-title');
    if (fresh) fresh.focus({ preventScroll: true });
    announce('Added task ' + title);
  };

  A.act.tkToggle = function (el) {
    var id = el.getAttribute('data-id');
    var updated = A.taskToggle(id);
    if (!updated) return;
    if (updated.status === 'done') A.sparkle(el);
    A.render();
    announce((updated.status === 'done' ? 'Completed ' : 'Reopened ') + updated.title);
  };

  A.act.tkStatus = function (el) {
    var id = el.getAttribute('data-id');
    var t = findTask(id);
    if (!t) return;
    var order = ['todo', 'doing', 'done'];
    var idx = order.indexOf(t.status);
    var next = order[(idx + 1) % order.length];
    t.status = next;
    t.completedAt = next === 'done' ? new Date().toISOString() : null;
    A.save();
    if (next === 'done') A.sparkle(el);
    A.render();
    announce(t.title + ' status set to ' + STATUS_MAP[next].label);
  };

  A.act.tkOpenEdit = function (el) {
    var id = el.getAttribute('data-id');
    A.taskOpenEdit(id);
  };

  A.act.tkSubAdd = function () {
    if (!editDraft) return;
    var inp = document.getElementById('tk-m-sub-in');
    var txt = inp ? inp.value.trim() : '';
    if (!txt) { if (inp) inp.focus(); return; }
    editDraft.subtasks.push({ id: uid('sub'), text: txt, done: false });
    if (inp) inp.value = '';
    var box = document.getElementById('tk-m-sub-list');
    if (box) box.innerHTML = renderEditSubtasksHtml();
    refreshModalGcalLink();
    if (inp) inp.focus({ preventScroll: true });
  };

  A.act.tkSubToggle = function (el) {
    if (!editDraft) return;
    var sid = el.getAttribute('data-sid');
    for (var i = 0; i < editDraft.subtasks.length; i++) {
      if (editDraft.subtasks[i].id === sid) {
        editDraft.subtasks[i].done = !editDraft.subtasks[i].done;
        break;
      }
    }
    var box = document.getElementById('tk-m-sub-list');
    if (box) box.innerHTML = renderEditSubtasksHtml();
    refreshModalGcalLink();
  };

  A.act.tkSubDel = function (el) {
    if (!editDraft) return;
    var sid = el.getAttribute('data-sid');
    editDraft.subtasks = editDraft.subtasks.filter(function (st) { return st.id !== sid; });
    var box = document.getElementById('tk-m-sub-list');
    if (box) box.innerHTML = renderEditSubtasksHtml();
    refreshModalGcalLink();
  };

  A.act.tkSaveEdit = function (el) {
    var id = el.getAttribute('data-id') || (editDraft && editDraft.id);
    var t = findTask(id);
    if (!t) { A.act.closeModal(); return; }

    var titleEl = document.getElementById('tk-m-title');
    var title = titleEl ? titleEl.value.trim() : '';
    if (!title) {
      if (titleEl) titleEl.focus();
      A.toast('Task title cannot be empty');
      return;
    }

    var dateEl = document.getElementById('tk-m-date');
    var timeEl = document.getElementById('tk-m-time');
    var prioEl = document.getElementById('tk-m-prio');
    var catEl = document.getElementById('tk-m-cat');
    var stEl = document.getElementById('tk-m-status');
    var notesEl = document.getElementById('tk-m-notes');

    // Also capture any unsubmitted text in subtask input if user clicked Save directly
    var subIn = document.getElementById('tk-m-sub-in');
    if (editDraft && subIn && subIn.value.trim()) {
      editDraft.subtasks.push({ id: uid('sub'), text: subIn.value.trim(), done: false });
    }

    var prevStatus = t.status;
    var nextCat = (catEl && CAT_MAP[catEl.value]) ? catEl.value : t.category;
    var nextStatus = (stEl && STATUS_MAP[stEl.value]) ? stEl.value : t.status;

    t.title = title;
    t.dueDate = (dateEl && validIso(dateEl.value)) ? dateEl.value : '';
    t.dueTime = timeEl ? normTime(timeEl.value) : '';
    t.priority = (prioEl && PRIO_MAP[prioEl.value]) ? prioEl.value : t.priority;
    t.category = nextCat;
    t.color = colorForCat(nextCat);
    t.status = nextStatus;
    if (nextStatus === 'done' && prevStatus !== 'done') t.completedAt = new Date().toISOString();
    else if (nextStatus !== 'done') t.completedAt = null;
    t.notes = notesEl ? notesEl.value : '';
    if (editDraft && editDraft.id === t.id) {
      t.subtasks = editDraft.subtasks.slice();
    }
    editDraft = null;
    A.save();
    A.act.closeModal();
    A.toast('Task saved');
    announce('Saved task ' + t.title);
  };

  A.act.tkDelete = function (el) {
    var id = el.getAttribute('data-id');
    var s = getState();
    var removed = null;
    s.items = s.items.filter(function (t) {
      if (t && t.id === id) { removed = t; return false; }
      return true;
    });
    if (!removed) return;
    A.save();
    A.render();
    A.toast('Task deleted');
    announce('Deleted task ' + removed.title);
  };

  A.act.tkDeleteModal = function (el) {
    var id = el.getAttribute('data-id');
    var s = getState();
    var removed = null;
    s.items = s.items.filter(function (t) {
      if (t && t.id === id) { removed = t; return false; }
      return true;
    });
    editDraft = null;
    A.save();
    A.act.closeModal();
    if (removed) {
      A.toast('Task deleted');
      announce('Deleted task ' + removed.title);
    }
  };

  A.act.tkTab = function (el) {
    var tab = el.getAttribute('data-tab');
    var s = getState();
    if (['all', 'overdue', 'today', 'upcoming', 'done'].indexOf(tab) < 0) return;
    s.ui.tab = tab;
    A.save();
    A.render();
    var activeBtn = document.querySelector('.tk-tab[data-tab="' + tab + '"]');
    if (activeBtn) activeBtn.focus({ preventScroll: true });
    announce('Showing ' + tab + ' tasks');
  };

  A.act.tkCat = function (el) {
    var cat = el.getAttribute('data-cat');
    var s = getState();
    if (cat !== 'all' && !CAT_MAP[cat]) return;
    s.ui.cat = cat;
    A.save();
    A.render();
    announce('Filtered by ' + (cat === 'all' ? 'all categories' : catInfo(cat).label));
  };

  A.act.tkPrio = function (el) {
    var p = el.value;
    var s = getState();
    s.ui.prio = (p === 'all' || PRIO_MAP[p]) ? p : 'all';
    A.save();
    A.render();
  };

  A.act.tkSort = function (el) {
    var sort = el.value;
    var s = getState();
    s.ui.sort = ['due', 'priority', 'created'].indexOf(sort) >= 0 ? sort : 'due';
    A.save();
    A.render();
  };

  A.act.tkSearch = function (el) {
    var s = getState();
    s.ui.search = el.value || '';
    A.save();
    var wrap = document.getElementById('tk-list-wrap');
    if (wrap) {
      wrap.innerHTML = renderTaskListHtml(s, C.todayIso());
    }
  };

  A.act.tkClearDone = function () {
    var s = getState();
    var before = s.items.length;
    s.items = s.items.filter(function (t) { return t && t.status !== 'done'; });
    var removed = before - s.items.length;
    if (!removed) return;
    A.save();
    A.render();
    A.toast('Cleared ' + removed + (removed === 1 ? ' completed task' : ' completed tasks'));
    announce('Cleared ' + removed + ' completed tasks');
  };

  // ---------- screen registration ----------
  A.screen('tasks', {
    nav: 'Tasks',
    title: 'Tasks',
    icon: 'checklist',
    group: 'day',
    rank: 1,
    when: function (P) { return A.on('tasks'); },
    render: renderTasks,
    after: afterTasks
  });
})();
