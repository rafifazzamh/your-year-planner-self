/* Focus Timer widget (no rest/break timer) — integrates into Today dashboard
   and logs completed focus sessions directly into Schedule (s_schedule.items).
   State lives in C.store.obj('s_timer') so JSON backups export & restore automatically. */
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
  var CAT_COLOR = {};
  CATS.forEach(function (c) {
    CAT_MAP[c.id] = c;
    CAT_COLOR[c.id] = c.color;
  });

  var PRESETS = [15, 25, 45, 60];
  var RING_SIZE = 156;
  var RING_R = 66;
  var RING_CIRC = 2 * Math.PI * RING_R;

  var tickTimer = null;

  // ---------- helpers ----------
  function uid(prefix) {
    return (prefix || 'ft') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function isComposing(e) {
    return !!(e && (e.isComposing || e.keyCode === 229));
  }
  function validIso(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  }
  function clampMins(v) {
    var n = parseInt(v, 10);
    if (isNaN(n)) return 25;
    return Math.max(1, Math.min(240, n));
  }
  function normTime(hhmm, fallback) {
    if (typeof hhmm === 'string' && /^\d{1,2}:\d{2}$/.test(hhmm.trim())) {
      var p = hhmm.trim().split(':');
      var h = Math.max(0, Math.min(23, parseInt(p[0], 10) || 0));
      var m = Math.max(0, Math.min(59, parseInt(p[1], 10) || 0));
      return C.pad(h) + ':' + C.pad(m);
    }
    return fallback || '09:00';
  }
  function parseMins(hhmm) {
    var t = normTime(hhmm, '09:00').split(':');
    return parseInt(t[0], 10) * 60 + parseInt(t[1], 10);
  }
  function minsToTime(total) {
    total = Math.max(0, Math.min(23 * 60 + 59, Math.round(total)));
    return C.pad(Math.floor(total / 60)) + ':' + C.pad(total % 60);
  }
  function formatClock(totalSecs) {
    totalSecs = Math.max(0, Math.floor(totalSecs));
    var h = Math.floor(totalSecs / 3600);
    var m = Math.floor((totalSecs % 3600) / 60);
    var s = totalSecs % 60;
    if (h > 0) return h + ':' + C.pad(m) + ':' + C.pad(s);
    return C.pad(m) + ':' + C.pad(s);
  }
  function formatDuration(mins) {
    mins = Math.max(0, Math.round(mins || 0));
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    if (h > 0 && m > 0) return h + 'h ' + m + 'm';
    if (h > 0) return h + 'h';
    return m + 'm';
  }
  function stopTick() {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }
  function playChime() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      var ctx = new Ctx();
      var now = ctx.currentTime;
      var notes = [523.25, 659.25, 783.99]; // C5 - E5 - G5 gentle triad
      notes.forEach(function (freq, idx) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);
        gain.gain.setValueAtTime(0.001, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.14 + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.55);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.58);
      });
      setTimeout(function () {
        try { ctx.close(); } catch (e) { }
      }, 1400);
    } catch (e) { }
  }

  // ---------- state ----------
  function getState() {
    var s = C.store.obj('s_timer');
    if (s.mode !== 'stopwatch' && s.mode !== 'countdown') s.mode = 'countdown';
    s.targetMins = clampMins(typeof s.targetMins === 'number' ? s.targetMins : 25);
    if (typeof s.taskId !== 'string') s.taskId = '';
    if (typeof s.taskTitle !== 'string') s.taskTitle = '';
    if (!CAT_MAP[s.category]) s.category = 'work';
    s.running = !!s.running;
    s.paused = !!s.paused;
    if (typeof s.startedAt !== 'number' || !isFinite(s.startedAt)) s.startedAt = null;
    if (typeof s.segmentStart !== 'number' || !isFinite(s.segmentStart)) s.segmentStart = null;
    if (typeof s.accumMs !== 'number' || !isFinite(s.accumMs) || s.accumMs < 0) s.accumMs = 0;
    if (!Array.isArray(s.log)) s.log = [];
    // Guard against inconsistent persisted running state
    if (s.running && !s.segmentStart) {
      s.running = false;
      s.paused = s.accumMs > 0;
    }
    return s;
  }

  function isActive(s) {
    return !!(s.running || s.paused || s.accumMs > 0);
  }

  function getElapsedMs(s, now) {
    now = now || Date.now();
    var ms = s.accumMs || 0;
    if (s.running && s.segmentStart) {
      ms += Math.max(0, now - s.segmentStart);
    }
    return ms;
  }

  function computeDisplay(s, now) {
    var elapsed = getElapsedMs(s, now);
    var targetMs = s.targetMins * 60000;
    var clock = '00:00';
    var pct = 0;
    var done = false;

    if (s.mode === 'countdown') {
      var rem = Math.max(0, targetMs - elapsed);
      clock = formatClock(Math.ceil(rem / 1000));
      pct = targetMs > 0 ? Math.min(1, elapsed / targetMs) : 0;
      done = s.running && rem <= 0;
    } else {
      clock = formatClock(Math.floor(elapsed / 1000));
      pct = isActive(s) ? ((elapsed % 60000) / 60000) : 0;
    }

    var stateLabel = s.running ? 'Focusing' : (s.paused ? 'Paused' : 'Ready');
    return { elapsed: elapsed, targetMs: targetMs, clock: clock, pct: pct, done: done, stateLabel: stateLabel };
  }

  function resetTimerFields(s) {
    stopTick();
    s.running = false;
    s.paused = false;
    s.startedAt = null;
    s.segmentStart = null;
    s.accumMs = 0;
  }

  function openTasks() {
    if (typeof A.tasksAll !== 'function') return [];
    var all = A.tasksAll() || [];
    return all.filter(function (t) { return t && t.status !== 'done'; });
  }

  function findTaskById(id) {
    if (!id || typeof A.tasksAll !== 'function') return null;
    var all = A.tasksAll() || [];
    for (var i = 0; i < all.length; i++) {
      if (all[i] && all[i].id === id) return all[i];
    }
    return null;
  }

  function todayFocusedMins(s) {
    var iso = C.todayIso();
    var total = 0;
    (s.log || []).forEach(function (entry) {
      if (entry && entry.date === iso) total += (+entry.mins || 0);
    });
    return total;
  }

  // ---------- log modal ----------
  function openLogModal(s) {
    var now = Date.now();
    var elapsedMs = getElapsedMs(s, now);
    var mins = Math.max(1, Math.round(elapsedMs / 60000));
    var startEpoch = s.startedAt || (now - elapsedMs);
    var startDate = new Date(startEpoch);
    var startMins = startDate.getHours() * 60 + startDate.getMinutes();
    var endMins = Math.min(23 * 60 + 59, startMins + mins);
    if (endMins <= startMins) {
      startMins = Math.max(0, endMins - mins);
    }

    var startStr = minsToTime(startMins);
    var endStr = minsToTime(endMins);
    var todayIso = C.todayIso();
    var titleVal = (s.taskTitle || '').trim() || 'Focus session';
    var linkedTask = s.taskId ? findTaskById(s.taskId) : null;
    var showTaskDone = !!(linkedTask && linkedTask.status !== 'done');

    var catOpts = CATS.map(function (c) {
      return '<option value="' + c.id + '"' + (c.id === s.category ? ' selected' : '') + '>' + esc(c.label) + '</option>';
    }).join('');

    var html =
      '<div class="ft-modal">' +
        '<h2 class="ct">Log focus session</h2>' +
        '<p class="muted">Add this ' + formatDuration(mins) + ' block to your Schedule.</p>' +
        '<div class="ft-m-field">' +
          '<label for="ft-log-title">Session title</label>' +
          '<input id="ft-log-title" type="text" value="' + esc(titleVal) + '" placeholder="What did you work on?" data-autofocus>' +
        '</div>' +
        '<div class="ft-m-row">' +
          '<div class="ft-m-field">' +
            '<label for="ft-log-cat">Category</label>' +
            '<select id="ft-log-cat">' + catOpts + '</select>' +
          '</div>' +
          '<div class="ft-m-field">' +
            '<label for="ft-log-date">Date</label>' +
            '<input id="ft-log-date" type="date" value="' + esc(todayIso) + '">' +
          '</div>' +
        '</div>' +
        '<div class="ft-m-row">' +
          '<div class="ft-m-field">' +
            '<label for="ft-log-start">Start time</label>' +
            '<input id="ft-log-start" type="time" value="' + esc(startStr) + '">' +
          '</div>' +
          '<div class="ft-m-field">' +
            '<label for="ft-log-end">End time</label>' +
            '<input id="ft-log-end" type="time" value="' + esc(endStr) + '">' +
          '</div>' +
        '</div>' +
        (showTaskDone
          ? '<label class="ft-m-check"><input id="ft-log-done" type="checkbox"><span>Mark linked task &ldquo;' + esc(linkedTask.title) + '&rdquo; as done</span></label>'
          : '') +
        '<div class="btn-row ft-m-actions">' +
          '<button type="button" class="btn btn-on" data-act="ftLogSave">' + I('check') + 'Add to Schedule</button>' +
          '<button type="button" class="btn btn-soft" data-act="closeModal">Keep timing</button>' +
          '<button type="button" class="btn btn-quiet ft-discard" data-act="ftLogDiscard">Discard</button>' +
        '</div>' +
      '</div>';

    A.modal(html);
  }

  // ---------- card renderer ----------
  A.focusTimerCard = function () {
    var s = getState();
    var disp = computeDisplay(s);
    var active = isActive(s);
    var off = RING_CIRC * (1 - Math.max(0, Math.min(1, disp.pct)));
    var tasks = openTasks();
    var catColor = CAT_COLOR[s.category] || 'blue';
    var todayMins = todayFocusedMins(s);
    var recent = (s.log || []).slice(0, 2);

    var modeHtml =
      '<div class="ft-seg" role="tablist" aria-label="Timer mode">' +
        '<button type="button" role="tab" aria-selected="' + (s.mode === 'countdown' ? 'true' : 'false') + '" class="ft-seg-btn' + (s.mode === 'countdown' ? ' on' : '') + '" data-act="ftMode" data-mode="countdown">Countdown</button>' +
        '<button type="button" role="tab" aria-selected="' + (s.mode === 'stopwatch' ? 'true' : 'false') + '" class="ft-seg-btn' + (s.mode === 'stopwatch' ? ' on' : '') + '" data-act="ftMode" data-mode="stopwatch">Stopwatch</button>' +
      '</div>';

    var presetsHtml = '';
    if (s.mode === 'countdown') {
      var chips = PRESETS.map(function (m) {
        var on = s.targetMins === m;
        return '<button type="button" class="ft-chip' + (on ? ' on' : '') + '" data-act="ftPreset" data-mins="' + m + '"' + (active ? ' disabled' : '') + '>' + m + 'm</button>';
      }).join('');
      presetsHtml =
        '<div class="ft-presets">' +
          chips +
          '<label class="ft-custom-wrap" aria-label="Custom minutes">' +
            '<input type="number" class="ft-custom-in" min="1" max="240" value="' + s.targetMins + '" data-in="ftCustomMins" aria-label="Custom minutes"' + (active ? ' disabled' : '') + '>' +
            '<span>m</span>' +
          '</label>' +
        '</div>';
    }

    var taskOpts = '<option value="">Custom task\u2026</option>' + tasks.map(function (t) {
      var sel = s.taskId === t.id ? ' selected' : '';
      return '<option value="' + esc(t.id) + '"' + sel + '>' + esc(t.title) + '</option>';
    }).join('');

    var controlsHtml = '';
    if (!active) {
      controlsHtml =
        '<button type="button" class="btn btn-on ft-primary" data-act="ftStart">' + I('clock') + 'Start focus</button>';
    } else if (s.running) {
      controlsHtml =
        '<button type="button" class="btn btn-soft" data-act="ftPause">Pause</button>' +
        '<button type="button" class="btn btn-on" data-act="ftFinish">' + I('check') + 'Finish &amp; Log</button>' +
        '<button type="button" class="btn btn-quiet ft-reset-btn" data-act="ftReset">Reset</button>';
    } else {
      controlsHtml =
        '<button type="button" class="btn btn-on" data-act="ftStart">Resume</button>' +
        '<button type="button" class="btn btn-soft" data-act="ftFinish">' + I('check') + 'Finish &amp; Log</button>' +
        '<button type="button" class="btn btn-quiet ft-reset-btn" data-act="ftReset">Reset</button>';
    }

    var recentHtml = recent.length
      ? '<ul class="ft-recent">' + recent.map(function (r) {
          var col = r.color || CAT_COLOR[r.category] || 'blue';
          return '<li class="ft-rec-item">' +
            '<span class="ft-dot tone-' + esc(col) + '" aria-hidden="true"></span>' +
            '<span class="ft-rec-title">' + esc(r.title || 'Focus session') + '</span>' +
            '<span class="ft-rec-meta">' + formatDuration(r.mins) + (r.start && r.end ? ' \u00b7 ' + esc(r.start) + '\u2013' + esc(r.end) : '') + '</span>' +
          '</li>';
        }).join('') + '</ul>'
      : '';

    var body =
      '<div class="ft-wrap tone-' + esc(catColor) + (s.running ? ' is-running' : (s.paused ? ' is-paused' : '')) + '">' +
        '<div class="ft-top">' + modeHtml + '</div>' +
        '<div class="ft-dial-row">' +
          '<div class="ft-ring-box">' +
            '<svg class="ft-ring" viewBox="0 0 ' + RING_SIZE + ' ' + RING_SIZE + '" width="' + RING_SIZE + '" height="' + RING_SIZE + '" aria-hidden="true">' +
              '<circle class="ft-ring-bg" cx="' + (RING_SIZE / 2) + '" cy="' + (RING_SIZE / 2) + '" r="' + RING_R + '"/>' +
              '<circle id="ft-ring-fg" class="ft-ring-fg" cx="' + (RING_SIZE / 2) + '" cy="' + (RING_SIZE / 2) + '" r="' + RING_R + '" stroke-dasharray="' + RING_CIRC.toFixed(2) + '" stroke-dashoffset="' + off.toFixed(2) + '" transform="rotate(-90 ' + (RING_SIZE / 2) + ' ' + (RING_SIZE / 2) + ')"/>' +
            '</svg>' +
            '<div class="ft-clock-wrap">' +
              '<div id="ft-clock" class="ft-clock">' + disp.clock + '</div>' +
              '<div id="ft-state" class="ft-state">' + disp.stateLabel + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="ft-setup">' +
            presetsHtml +
            '<div class="ft-task-box">' +
              '<select class="ft-select" data-in="ftPickTask" aria-label="Select task">' + taskOpts + '</select>' +
              '<input type="text" class="ft-title-in" value="' + esc(s.taskTitle) + '" placeholder="What are you focusing on?" data-live="ftTitle" data-in="ftTitle" aria-label="Focus session title">' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="ft-controls btn-row">' + controlsHtml + '</div>' +
        '<div class="ft-footer">' +
          '<div class="ft-today-total">' + I('clock') + '<span><strong>' + formatDuration(todayMins) + '</strong> focused today</span></div>' +
          recentHtml +
        '</div>' +
      '</div>';

    return {
      id: 'timer',
      title: A.blush() ? 'focus timer' : 'Focus timer',
      cls: 'ft-card',
      span: 6,
      leaf: 'L',
      aside: A.go('schedule', 'Schedule'),
      body: body
    };
  };

  // ---------- live 250ms DOM tick ----------
  function tickOnce() {
    var clockEl = document.getElementById('ft-clock');
    if (!clockEl) {
      stopTick();
      return;
    }
    var s = getState();
    var disp = computeDisplay(s);
    clockEl.textContent = disp.clock;

    var ringEl = document.getElementById('ft-ring-fg');
    if (ringEl) {
      var off = RING_CIRC * (1 - Math.max(0, Math.min(1, disp.pct)));
      ringEl.setAttribute('stroke-dashoffset', off.toFixed(2));
    }

    var stateEl = document.getElementById('ft-state');
    if (stateEl) {
      stateEl.textContent = disp.stateLabel;
    }

    if (disp.done) {
      // Countdown reached 00:00: anchor elapsed, pause, chime, and open log modal
      s.accumMs = disp.targetMs;
      s.running = false;
      s.paused = true;
      s.segmentStart = null;
      A.save();
      stopTick();
      if (stateEl) stateEl.textContent = 'Done';
      playChime();
      var modalEl = document.getElementById('modal');
      if (!modalEl || !modalEl.classList.contains('open')) {
        openLogModal(s);
      }
    } else if (!s.running) {
      stopTick();
    }
  }

  A.focusTimerAfter = function () {
    stopTick();
    var clockEl = document.getElementById('ft-clock');
    if (!clockEl) return;
    var s = getState();
    if (s.running) {
      tickOnce();
      if (s.running) {
        tickTimer = setInterval(tickOnce, 250);
      }
    }
  };

  // ---------- actions (all prefixed with ft) ----------
  A.act.ftMode = function (el) {
    var s = getState();
    var mode = el.getAttribute('data-mode');
    if (mode !== 'countdown' && mode !== 'stopwatch') return;
    if (mode === s.mode) return;
    if (isActive(s)) {
      A.toast('Finish or reset the current session first');
      return;
    }
    s.mode = mode;
    A.save();
    A.render();
  };

  A.act.ftPreset = function (el) {
    var s = getState();
    if (isActive(s)) {
      A.toast('Finish or reset the current session first');
      return;
    }
    s.targetMins = clampMins(el.getAttribute('data-mins'));
    A.save();
    A.render();
  };

  A.act.ftCustomMins = function (el) {
    var s = getState();
    if (isActive(s)) {
      A.toast('Finish or reset the current session first');
      el.value = String(s.targetMins);
      return;
    }
    s.targetMins = clampMins(el.value);
    el.value = String(s.targetMins);
    A.save();
    A.render();
  };

  A.act.ftPickTask = function (el) {
    var s = getState();
    var id = el.value || '';
    if (!id) {
      if (s.taskId) s.taskTitle = '';
      s.taskId = '';
      A.save();
      A.render();
      return;
    }
    var task = findTaskById(id);
    if (task) {
      s.taskId = task.id;
      s.taskTitle = task.title || '';
      s.category = CAT_MAP[task.category] ? task.category : 'work';
    } else {
      s.taskId = '';
    }
    A.save();
    A.render();
  };

  A.act.ftTitle = function (el, e) {
    if (isComposing(e)) return;
    var s = getState();
    s.taskTitle = el.value || '';
    if (s.taskId) {
      var linked = findTaskById(s.taskId);
      if (!linked || linked.title !== s.taskTitle) {
        s.taskId = '';
      }
    }
    A.save();
  };

  A.act.ftStart = function () {
    var s = getState();
    var now = Date.now();
    s.startedAt = s.startedAt || now;
    s.segmentStart = now;
    s.running = true;
    s.paused = false;
    A.save();
    A.render();
  };

  A.act.ftPause = function () {
    var s = getState();
    if (s.running && s.segmentStart) {
      s.accumMs = (s.accumMs || 0) + Math.max(0, Date.now() - s.segmentStart);
    }
    s.running = false;
    s.paused = true;
    s.segmentStart = null;
    stopTick();
    A.save();
    A.render();
  };

  A.act.ftReset = function () {
    var s = getState();
    resetTimerFields(s);
    A.save();
    A.render();
  };

  A.act.ftFinish = function () {
    var s = getState();
    if (s.running && s.segmentStart) {
      s.accumMs = (s.accumMs || 0) + Math.max(0, Date.now() - s.segmentStart);
    }
    s.running = false;
    s.paused = true;
    s.segmentStart = null;
    stopTick();
    A.save();
    openLogModal(s);
  };

  A.act.ftLogSave = function () {
    var s = getState();
    var titleEl = document.getElementById('ft-log-title');
    var catEl = document.getElementById('ft-log-cat');
    var dateEl = document.getElementById('ft-log-date');
    var startEl = document.getElementById('ft-log-start');
    var endEl = document.getElementById('ft-log-end');
    var doneEl = document.getElementById('ft-log-done');

    var elapsedMs = getElapsedMs(s);
    var fallbackMins = Math.max(1, Math.round(elapsedMs / 60000));
    var title = (titleEl && titleEl.value.trim()) || (s.taskTitle || '').trim() || 'Focus session';
    var category = (catEl && CAT_MAP[catEl.value]) ? catEl.value : (CAT_MAP[s.category] ? s.category : 'work');
    var color = CAT_COLOR[category] || 'blue';
    var date = (dateEl && validIso(dateEl.value)) ? dateEl.value : C.todayIso();

    var now = Date.now();
    var defStartDate = new Date(s.startedAt || (now - elapsedMs));
    var defStartMins = defStartDate.getHours() * 60 + defStartDate.getMinutes();
    var defEndMins = Math.min(23 * 60 + 59, defStartMins + fallbackMins);
    var start = normTime(startEl ? startEl.value : '', minsToTime(defStartMins));
    var end = normTime(endEl ? endEl.value : '', minsToTime(defEndMins));

    var startM = parseMins(start);
    var endM = parseMins(end);
    var mins = endM > startM ? (endM - startM) : fallbackMins;
    if (endM <= startM) {
      end = minsToTime(Math.min(23 * 60 + 59, startM + mins));
    }

    var sc = C.store.obj('s_schedule');
    if (!Array.isArray(sc.items)) sc.items = [];
    var schedId = uid('sc_ft');
    sc.items.push({
      id: schedId,
      title: title,
      date: date,
      allDay: false,
      start: start,
      end: end,
      category: category,
      color: color,
      repeat: 'none',
      notes: 'Focused ' + mins + 'm',
      done: true,
      doneDates: {},
      src: null
    });

    s.log.unshift({
      id: uid('ft'),
      title: title,
      date: date,
      start: start,
      end: end,
      mins: mins,
      category: category,
      color: color,
      scheduleId: schedId
    });
    if (s.log.length > 100) s.log.length = 100;

    if (doneEl && doneEl.checked && s.taskId && typeof A.taskToggle === 'function') {
      var linked = findTaskById(s.taskId);
      if (linked && linked.status !== 'done') {
        A.taskToggle(s.taskId);
      }
      s.taskId = '';
      s.taskTitle = '';
    }

    resetTimerFields(s);
    A.save();

    var m = document.getElementById('modal');
    if (m) { m.classList.remove('open'); m.innerHTML = ''; }
    A.toast('Added ' + mins + 'm to Schedule');
    A.render();
  };

  A.act.ftLogDiscard = function () {
    var s = getState();
    resetTimerFields(s);
    A.save();
    var m = document.getElementById('modal');
    if (m) { m.classList.remove('open'); m.innerHTML = ''; }
    A.render();
  };
})();
