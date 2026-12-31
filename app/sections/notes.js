/* Notes (screen id: notes) — Apple Notes-style notes with Apple Pencil ink engine.
   Shared by index.html (#/notes) and standalone notes.html (App.startNotesStandalone).
   State lives in C.store.obj('s_notes') so JSON backups export and restore everything automatically. */
(function () {
  var esc = C.esc, I = Icons.get, A = App;
  var TRASH_MS = 30 * 864e5;
  var MAX_UNDO = 60;
  var ALLOWED_TAGS = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, BR: 1 };

  var DEFAULT_FOLDERS = [
    { id: 'personal', name: 'Personal', builtin: true },
    { id: 'work', name: 'Work', builtin: true },
    { id: 'quick', name: 'Quick Notes', builtin: true }
  ];

  // Theme-aware color palettes (first swatch is the theme's signature ink)
  var PALETTES = {
    meadow: [
      { hex: '#2C3A31', name: 'Forest ink' },
      { hex: '#4F7FB0', name: 'Lake blue' },
      { hex: '#568A5D', name: 'Meadow sage' },
      { hex: '#C25C78', name: 'Wild rose' },
      { hex: '#C06C47', name: 'Terracotta' },
      { hex: '#7861B0', name: 'Lavender' }
    ],
    blush: [
      { hex: '#5E1A2C', name: 'Burgundy ink' },
      { hex: '#B03E5E', name: 'Rosewood' },
      { hex: '#5B6B9A', name: 'Slate blue' },
      { hex: '#6B8A5E', name: 'Botanical' },
      { hex: '#A0703E', name: 'Sepia' },
      { hex: '#7E4E8E', name: 'Plum' }
    ],
    summit: [
      { hex: '#EDE5D6', name: 'Chalk cream' },
      { hex: '#E07A3F', name: 'Summit orange' },
      { hex: '#8DB7DC', name: 'Glacier blue' },
      { hex: '#8CBF95', name: 'Pine sage' },
      { hex: '#E59A8C', name: 'Alpenglow' },
      { hex: '#E2C083', name: 'Lantern gold' }
    ],
    pastel: [
      { hex: '#3E3342', name: 'Cocoa ink' },
      { hex: '#C46C8E', name: 'Strawberry' },
      { hex: '#7F69B2', name: 'Lavender' },
      { hex: '#5D8F6B', name: 'Matcha' },
      { hex: '#5A85B5', name: 'Cloud blue' },
      { hex: '#B87A52', name: 'Peach tea' }
    ],
    stationery: [
      { hex: '#3E3342', name: 'Cocoa ink' },
      { hex: '#B8647E', name: 'Berry rose' },
      { hex: '#7B65A8', name: 'Wisteria' },
      { hex: '#5B8868', name: 'Sage leaf' },
      { hex: '#B07B4A', name: 'Honey ink' },
      { hex: '#587FA8', name: 'Cornflower' }
    ]
  };
  var SIZES = [
    { v: 2, label: 'Fine' },
    { v: 4, label: 'Medium' },
    { v: 7, label: 'Bold' },
    { v: 12, label: 'Broad' }
  ];
  var PAPERS = [
    { id: 'plain', label: 'Plain' },
    { id: 'lined', label: 'Lined' },
    { id: 'grid', label: 'Grid' },
    { id: 'dotted', label: 'Dotted' }
  ];

  // Runtime (in-memory) UI & ink state
  var searchQuery = '';
  var mobilePane = 'list'; // 'folders' | 'list' | 'editor'
  var activeTool = 'pen'; // 'pen' | 'pencil' | 'highlighter' | 'eraser'
  var activeColor = null; // null => first swatch of current theme
  var activeSize = 4;
  var activeCanvasKey = null; // '<noteId>:paper' or '<noteId>:<blockId>'
  var historyMap = {}; // key -> { undo: [strokesJson], redo: [strokesJson] }
  var canvasRegistry = {}; // key -> controller { canvas, redraw, updatePalm, exportPng, clear, undo, redo, getStrokes }
  var resizeObs = null;
  var saveTimer = null;
  var globalBound = false;
  var standaloneBound = false;

  // ---------- helpers ----------
  function uid(prefix) {
    return (prefix || 'nt') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function th() {
    var t = (A.P && A.P.theme) || document.documentElement.getAttribute('data-theme') || 'meadow';
    return PALETTES[t] ? t : 'meadow';
  }
  function palette() { return PALETTES[th()] || PALETTES.meadow; }
  function inkColor() {
    var p = palette();
    if (!activeColor) return p[0].hex;
    return activeColor;
  }
  function isCoarse() {
    return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  }
  function isComposing(e) {
    return !!(e && (e.isComposing || e.keyCode === 229));
  }
  function announce(msg) {
    var live = document.getElementById('nt-live');
    if (!live) return;
    live.textContent = '';
    setTimeout(function () { if (live) live.textContent = msg; }, 20);
  }
  function persist() { C.store.save(); }
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { persist(); }, 260);
  }
  function flushSave() {
    clearTimeout(saveTimer);
    persist();
  }

  // ---------- strict HTML sanitizer (allowlist: b, strong, i, em, u, br) ----------
  function sanitizeWalk(src, doc) {
    var frag = doc.createDocumentFragment();
    var nodes = src.childNodes;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.nodeType === 3) {
        frag.appendChild(doc.createTextNode(n.nodeValue));
      } else if (n.nodeType === 1) {
        var tag = n.tagName.toUpperCase();
        if (ALLOWED_TAGS[tag]) {
          var el = doc.createElement(tag.toLowerCase());
          if (tag !== 'BR') el.appendChild(sanitizeWalk(n, doc));
          frag.appendChild(el);
        } else if (tag === 'DIV' || tag === 'P' || tag === 'LI') {
          if (frag.childNodes.length && frag.lastChild.nodeName !== 'BR') {
            frag.appendChild(doc.createElement('br'));
          }
          frag.appendChild(sanitizeWalk(n, doc));
        } else if (tag !== 'SCRIPT' && tag !== 'STYLE' && tag !== 'IFRAME' && tag !== 'OBJECT') {
          frag.appendChild(sanitizeWalk(n, doc));
        }
      }
    }
    return frag;
  }

  function sanitizeHtml(raw) {
    if (!raw) return '';
    var box = document.createElement('div');
    var usedNative = false;
    if (typeof box.setHTML === 'function') {
      try {
        box.setHTML(String(raw), {
          sanitizer: { elements: ['b', 'strong', 'i', 'em', 'u', 'br'], attributes: [] }
        });
        usedNative = true;
      } catch (e) {
        usedNative = false;
      }
    }
    if (!usedNative) {
      var tpl = document.createElement('template');
      tpl.innerHTML = String(raw);
      box.innerHTML = '';
      box.appendChild(sanitizeWalk(tpl.content, document));
    }
    // Strip any stray attributes even if a browser's setHTML kept defaults
    var out = document.createElement('div');
    out.appendChild(sanitizeWalk(box, document));
    return out.innerHTML;
  }

  function plainText(html) {
    if (!html) return '';
    return String(html)
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  // ---------- store & starter note ----------
  function starterStrokes() {
    // A gentle botanical sprig + wave doodle in universal sage & warm terracotta
    return [
      {
        t: 'pen', c: '#568A5D', s: 3,
        p: [[56, 152, 0.4, 0, 0], [88, 136, 0.55, 0, 0], [124, 118, 0.65, 0, 0], [164, 96, 0.6, 0, 0], [204, 72, 0.5, 0, 0], [238, 52, 0.35, 0, 0]]
      },
      {
        t: 'pen', c: '#568A5D', s: 2.5,
        p: [[118, 120, 0.45, 0, 0], [108, 94, 0.65, 0, 0], [116, 74, 0.5, 0, 0], [134, 88, 0.55, 0, 0], [122, 116, 0.4, 0, 0]]
      },
      {
        t: 'pen', c: '#568A5D', s: 2.5,
        p: [[160, 98, 0.45, 0, 0], [186, 108, 0.65, 0, 0], [208, 100, 0.5, 0, 0], [190, 84, 0.55, 0, 0], [164, 94, 0.4, 0, 0]]
      },
      {
        t: 'highlighter', c: '#D48A5A', s: 6,
        p: [[268, 114, 0.5, 0, 0], [312, 104, 0.5, 0, 0], [358, 114, 0.5, 0, 0], [404, 102, 0.5, 0, 0], [448, 110, 0.5, 0, 0]]
      },
      {
        t: 'pencil', c: '#C06C47', s: 3,
        p: [[246, 46, 0.6, 20, 12], [254, 42, 0.55, 20, 12], [250, 54, 0.6, 20, 12], [240, 50, 0.5, 20, 12]]
      }
    ];
  }

  function store() {
    var s = C.store.obj('s_notes');
    if (!s.v) s.v = 1;
    if (!Array.isArray(s.folders) || !s.folders.length) {
      s.folders = DEFAULT_FOLDERS.map(function (f) { return { id: f.id, name: f.name, builtin: true }; });
    }
    if (!Array.isArray(s.notes)) s.notes = [];
    if (!s.ui || typeof s.ui !== 'object') s.ui = {};
    if (!s.ui.view) s.ui.view = 'all';
    if (!s.ui.sort) s.ui.sort = 'updated';
    if (typeof s.ui.sidebarOpen !== 'boolean') s.ui.sidebarOpen = true;

    // Purge trash older than 30 days
    var now = Date.now();
    var before = s.notes.length;
    s.notes = s.notes.filter(function (n) {
      return n && (!n.deletedAt || (now - n.deletedAt) < TRASH_MS);
    });

    // Seed welcoming starter note once if completely empty
    if (!s.seeded && !s.notes.length) {
      s.seeded = true;
      var id = uid('nt');
      s.notes.push({
        id: id,
        folderId: 'quick',
        title: 'Welcome to Notes',
        pinned: true,
        mode: 'mixed',
        paper: 'lined',
        blocks: [
          { id: uid('blk'), type: 'heading', html: 'Ideas, checklists &amp; Apple Pencil sketches' },
          { id: uid('blk'), type: 'text', html: 'Everything you write or sketch here stays private on this device and syncs automatically with your <b>Year Planner</b>.' },
          {
            id: uid('blk'), type: 'checklist', items: [
              { id: uid('chk'), text: 'Sketch on the canvas below with Apple Pencil or mouse', done: false },
              { id: uid('chk'), text: 'Try Full-Page Paper mode for distraction-free handwriting', done: false },
              { id: uid('chk'), text: 'Export as PNG or Print / Save as PDF anytime', done: false }
            ]
          },
          { id: uid('blk'), type: 'sketch', paper: 'dotted', height: 220, strokes: starterStrokes() }
        ],
        paperStrokes: [],
        paperHeight: 1100,
        createdAt: now,
        updatedAt: now,
        deletedAt: null
      });
      s.ui.activeId = id;
      persist();
    } else if (s.notes.length !== before) {
      persist();
    }

    return s;
  }

  function palmRejectOn() {
    var st = store();
    if (typeof st.ui.palmReject === 'boolean') return st.ui.palmReject;
    return isCoarse();
  }

  function findNote(id) {
    var list = store().notes;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function findFolder(id) {
    var list = store().folders;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function folderName(id) {
    var f = findFolder(id);
    return f ? f.name : 'Quick Notes';
  }

  function noteHasSketch(note) {
    if (!note) return false;
    if (note.paperStrokes && note.paperStrokes.length) return true;
    var blks = note.blocks || [];
    for (var i = 0; i < blks.length; i++) {
      if (blks[i].type === 'sketch' && blks[i].strokes && blks[i].strokes.length) return true;
    }
    return false;
  }

  function noteSearchText(note) {
    var parts = [note.title || ''];
    (note.blocks || []).forEach(function (b) {
      if (b.type === 'text' || b.type === 'heading') parts.push(plainText(b.html));
      else if (b.type === 'checklist') (b.items || []).forEach(function (it) { parts.push(it.text || ''); });
    });
    return parts.join(' ').toLowerCase();
  }

  function noteSnippet(note) {
    if (note.mode === 'paper') {
      var cnt = (note.paperStrokes || []).length;
      return cnt ? ('Handwritten page · ' + cnt + (cnt === 1 ? ' stroke' : ' strokes')) : 'Blank paper sheet';
    }
    var blks = note.blocks || [];
    for (var i = 0; i < blks.length; i++) {
      var b = blks[i];
      if ((b.type === 'text' || b.type === 'heading') && plainText(b.html)) return plainText(b.html).slice(0, 96);
      if (b.type === 'checklist' && b.items && b.items.length) {
        var first = b.items[0].text || '';
        if (first) return (b.items[0].done ? '✓ ' : '○ ') + first.slice(0, 90);
      }
    }
    if (noteHasSketch(note)) return 'Sketch note';
    return 'No additional text';
  }

  function formatRelDate(ts) {
    if (!ts) return '';
    var d = new Date(ts), now = new Date();
    var sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (sameDay) return C.pad(d.getHours()) + ':' + C.pad(d.getMinutes());
    var diff = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
    if (diff === 1) return 'Yesterday';
    if (diff > 1 && diff < 7) return C.DAYS[C.dow(d)].slice(0, 3);
    return C.short(d) + (d.getFullYear() !== now.getFullYear() ? ' ' + d.getFullYear() : '');
  }

  function formatFullDate(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    return C.nice(d) + ', ' + d.getFullYear() + ' · ' + C.pad(d.getHours()) + ':' + C.pad(d.getMinutes());
  }

  function filteredNotes() {
    var st = store(), view = st.ui.view, q = searchQuery.trim().toLowerCase();
    var list = st.notes.filter(function (n) {
      if (view === 'trash') return !!n.deletedAt;
      if (n.deletedAt) return false;
      if (view === 'pinned') return !!n.pinned;
      if (view === 'all') return true;
      return n.folderId === view;
    });
    if (q) list = list.filter(function (n) { return noteSearchText(n).indexOf(q) >= 0; });
    var sort = st.ui.sort || 'updated';
    list.sort(function (a, b) {
      if (view !== 'trash' && !!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      if (sort === 'title') return (a.title || '').localeCompare(b.title || '');
      if (sort === 'created') return (b.createdAt || 0) - (a.createdAt || 0);
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
    return list;
  }

  function counts() {
    var st = store(), all = 0, pinned = 0, trash = 0, byFolder = {};
    st.notes.forEach(function (n) {
      if (n.deletedAt) { trash++; return; }
      all++;
      if (n.pinned) pinned++;
      byFolder[n.folderId] = (byFolder[n.folderId] || 0) + 1;
    });
    return { all: all, pinned: pinned, trash: trash, byFolder: byFolder };
  }

  function activeNote() {
    var st = store(), list = filteredNotes();
    var cur = st.ui.activeId ? findNote(st.ui.activeId) : null;
    if (cur && list.indexOf(cur) >= 0) return cur;
    if (list.length) {
      st.ui.activeId = list[0].id;
      return list[0];
    }
    return null;
  }

  function ensureBlocks(note) {
    if (!Array.isArray(note.blocks) || !note.blocks.length) {
      note.blocks = [{ id: uid('blk'), type: 'text', html: '' }];
    }
    return note.blocks;
  }

  // ---------- paper & ink rendering engine ----------
  function paperPalette(themeName) {
    if (themeName === 'blush') {
      return { bg: '#FFFCF8', rule: 'rgba(176, 92, 112, 0.16)', margin: 'rgba(176, 92, 112, 0.28)', dot: 'rgba(148, 86, 106, 0.28)' };
    }
    if (themeName === 'summit') {
      return { bg: '#1D2936', rule: 'rgba(237, 229, 214, 0.09)', margin: 'rgba(224, 122, 63, 0.26)', dot: 'rgba(237, 229, 214, 0.20)' };
    }
    if (themeName === 'pastel') {
      return { bg: '#FFFDF9', rule: 'rgba(62, 51, 66, 0.10)', margin: 'rgba(196, 108, 142, 0.22)', dot: 'rgba(127, 105, 178, 0.24)' };
    }
    if (themeName === 'stationery') {
      return { bg: '#FFFCF7', rule: 'rgba(140, 104, 118, 0.14)', margin: 'rgba(184, 100, 126, 0.24)', dot: 'rgba(120, 96, 114, 0.24)' };
    }
    return { bg: '#FFFFFF', rule: 'rgba(44, 58, 49, 0.10)', margin: 'rgba(194, 92, 120, 0.18)', dot: 'rgba(44, 58, 49, 0.22)' };
  }

  function drawPaper(ctx, w, h, style, themeName) {
    var p = paperPalette(themeName);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, w, h);

    if (style === 'lined') {
      ctx.strokeStyle = p.rule;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var y = 32; y < h; y += 32) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(w, y + 0.5);
      }
      ctx.stroke();
      ctx.strokeStyle = p.margin;
      ctx.beginPath();
      ctx.moveTo(44.5, 0);
      ctx.lineTo(44.5, h);
      ctx.stroke();
    } else if (style === 'grid') {
      ctx.strokeStyle = p.rule;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var gx = 24; gx < w; gx += 24) {
        ctx.moveTo(gx + 0.5, 0);
        ctx.lineTo(gx + 0.5, h);
      }
      for (var gy = 24; gy < h; gy += 24) {
        ctx.moveTo(0, gy + 0.5);
        ctx.lineTo(w, gy + 0.5);
      }
      ctx.stroke();
    } else if (style === 'dotted') {
      ctx.fillStyle = p.dot;
      for (var dy = 24; dy < h; dy += 24) {
        for (var dx = 24; dx < w; dx += 24) {
          ctx.beginPath();
          ctx.arc(dx, dy, 1.15, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  function hashGrain(seed) {
    var x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  function drawStroke(ctx, st, idx, themeName) {
    var pts = st.p;
    if (!pts || !pts.length) return;
    var tool = st.t || 'pen';
    var color = st.c || '#2C3A31';
    var baseSize = +st.s || 4;

    ctx.save();
    if (tool === 'highlighter') {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = baseSize * 3.4;
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      if (themeName === 'summit') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 0.28;
      } else {
        ctx.globalCompositeOperation = 'multiply';
        ctx.globalAlpha = 0.34;
      }
      ctx.beginPath();
      if (pts.length === 1) {
        ctx.moveTo(pts[0][0] - baseSize, pts[0][1]);
        ctx.lineTo(pts[0][0] + baseSize, pts[0][1]);
      } else {
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (var i = 1; i < pts.length - 1; i++) {
          var mx = (pts[i][0] + pts[i + 1][0]) * 0.5;
          var my = (pts[i][1] + pts[i + 1][1]) * 0.5;
          ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
        }
        var last = pts[pts.length - 1];
        ctx.lineTo(last[0], last[1]);
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (tool === 'pencil') {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalCompositeOperation = 'source-over';

      if (pts.length === 1) {
        var p0 = pts[0];
        var pr0 = p0[2] != null ? p0[2] : 0.5;
        ctx.globalAlpha = 0.35 + pr0 * 0.45;
        ctx.beginPath();
        ctx.arc(p0[0], p0[1], Math.max(1, baseSize * (0.4 + pr0 * 0.5)), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      for (var k = 0; k < pts.length - 1; k++) {
        var a = pts[k], b = pts[k + 1];
        var pr = ((a[2] || 0.5) + (b[2] || 0.5)) * 0.5;
        var tilt = Math.min(1, Math.hypot((a[3] || 0), (a[4] || 0)) / 65);
        var width = Math.max(1, baseSize * (0.55 + 0.85 * pr) * (1 + tilt * 1.35));

        ctx.globalAlpha = Math.min(0.82, 0.24 + pr * 0.44 - tilt * 0.1);
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();

        // Graphite grain fibers
        var dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
        var grains = Math.min(10, Math.max(2, Math.ceil(dist * 0.6)));
        ctx.globalAlpha = Math.min(0.55, 0.16 + pr * 0.32);
        for (var g = 0; g < grains; g++) {
          var t = g / grains;
          var seed = (idx + 1) * 131 + k * 19 + g * 7;
          var jx = (hashGrain(seed) - 0.5) * width * 1.15;
          var jy = (hashGrain(seed + 3) - 0.5) * width * 1.15;
          var gx = a[0] + (b[0] - a[0]) * t + jx;
          var gy = a[1] + (b[1] - a[1]) * t + jy;
          ctx.fillRect(gx, gy, 1.1, 1.1);
        }
      }
      ctx.restore();
      return;
    }

    // Pen: pressure-sensitive smooth variable-width quadratic Bézier
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    if (pts.length === 1) {
      var sp = pts[0], spr = sp[2] != null ? sp[2] : 0.5;
      ctx.beginPath();
      ctx.arc(sp[0], sp[1], Math.max(0.8, baseSize * (0.45 + 1.1 * spr) * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    var prevX = pts[0][0], prevY = pts[0][1];
    for (var j = 1; j < pts.length; j++) {
      var cur = pts[j];
      var next = pts[j + 1];
      var endX = next ? (cur[0] + next[0]) * 0.5 : cur[0];
      var endY = next ? (cur[1] + next[1]) * 0.5 : cur[1];
      var press = cur[2] != null ? cur[2] : 0.5;
      ctx.lineWidth = Math.max(0.8, baseSize * (0.45 + 1.15 * press));
      ctx.beginPath();
      ctx.moveTo(prevX, prevY);
      ctx.quadraticCurveTo(cur[0], cur[1], endX, endY);
      ctx.stroke();
      prevX = endX;
      prevY = endY;
    }
    ctx.restore();
  }

  function pointToSegmentDist(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay;
    var len2 = dx * dx + dy * dy;
    if (len2 === 0) return Math.hypot(px - ax, py - ay);
    var t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function strokeHit(st, x, y) {
    var pts = st.p;
    if (!pts || !pts.length) return false;
    var thr = Math.max(12, (+st.s || 4) * (st.t === 'highlighter' ? 2.4 : 1.7));
    if (pts.length === 1) return Math.hypot(x - pts[0][0], y - pts[0][1]) <= thr;
    for (var i = 0; i < pts.length - 1; i++) {
      if (pointToSegmentDist(x, y, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= thr) return true;
    }
    return false;
  }

  function cloneStrokes(arr) {
    return JSON.parse(JSON.stringify(arr || []));
  }

  function getHistory(key) {
    if (!historyMap[key]) historyMap[key] = { undo: [], redo: [] };
    return historyMap[key];
  }

  function pushHistory(key, prevStrokes) {
    var h = getHistory(key);
    h.undo.push(JSON.stringify(prevStrokes || []));
    if (h.undo.length > MAX_UNDO) h.undo.shift();
    h.redo = [];
    syncDockState();
  }

  function getCanvasTarget(key) {
    if (!key) return null;
    var parts = key.split(':');
    var note = findNote(parts[0]);
    if (!note) return null;
    if (parts[1] === 'paper') {
      if (!Array.isArray(note.paperStrokes)) note.paperStrokes = [];
      return {
        note: note,
        isPaper: true,
        getPaper: function () { return note.paper || 'lined'; },
        getStrokes: function () { return note.paperStrokes; },
        setStrokes: function (arr) { note.paperStrokes = arr; note.updatedAt = Date.now(); }
      };
    }
    var blks = note.blocks || [];
    for (var i = 0; i < blks.length; i++) {
      if (blks[i].id === parts[1] && blks[i].type === 'sketch') {
        var blk = blks[i];
        if (!Array.isArray(blk.strokes)) blk.strokes = [];
        return {
          note: note,
          block: blk,
          isPaper: false,
          getPaper: function () { return blk.paper || 'dotted'; },
          getStrokes: function () { return blk.strokes; },
          setStrokes: function (arr) { blk.strokes = arr; note.updatedAt = Date.now(); }
        };
      }
    }
    return null;
  }

  function syncDockState() {
    var dock = document.getElementById('nt-dock');
    if (!dock) return;
    var key = activeCanvasKey;
    var h = key ? getHistory(key) : { undo: [], redo: [] };
    var target = key ? getCanvasTarget(key) : null;
    var hasStrokes = !!(target && target.getStrokes().length);

    var undoBtn = dock.querySelector('[data-act="ntUndo"]');
    var redoBtn = dock.querySelector('[data-act="ntRedo"]');
    var clearBtn = dock.querySelector('[data-act="ntClearCanvas"]');
    if (undoBtn) undoBtn.setAttribute('aria-disabled', h.undo.length ? 'false' : 'true');
    if (redoBtn) redoBtn.setAttribute('aria-disabled', h.redo.length ? 'false' : 'true');
    if (clearBtn) clearBtn.setAttribute('aria-disabled', hasStrokes ? 'false' : 'true');

    dock.querySelectorAll('[data-act="ntTool"]').forEach(function (b) {
      var on = b.getAttribute('data-v') === activeTool;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var shell = document.getElementById('nt-shell');
    if (shell) shell.setAttribute('data-tool', activeTool);
    dock.querySelectorAll('[data-act="ntColor"]').forEach(function (b) {
      var on = b.getAttribute('data-v').toLowerCase() === inkColor().toLowerCase();
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    dock.querySelectorAll('[data-act="ntSize"]').forEach(function (b) {
      var on = +b.getAttribute('data-v') === activeSize;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var palmBtn = dock.querySelector('[data-act="ntPalm"]');
    if (palmBtn) {
      var pr = palmRejectOn();
      palmBtn.classList.toggle('on', pr);
      palmBtn.setAttribute('aria-pressed', pr ? 'true' : 'false');
      var lbl = palmBtn.querySelector('.nt-palm-lbl');
      if (lbl) lbl.textContent = pr ? 'Pencil only' : 'Pencil + finger';
    }
  }

  function mountCanvas(canvas) {
    var key = canvas.getAttribute('data-canvas-key');
    var target = getCanvasTarget(key);
    if (!target) return;

    var ctx = canvas.getContext('2d');
    var drawing = false;
    var activePointerId = null;
    var currentStroke = null;
    var preEraseSnapshot = null;
    var erasedAny = false;
    var lastPt = null;
    var lastTime = 0;
    var mousePress = 0.55;

    function updatePalm() {
      var pr = palmRejectOn();
      canvas.style.touchAction = pr ? 'pan-y' : 'none';
      canvas.setAttribute('data-palm', pr ? '1' : '0');
    }

    function sizeAndRedraw() {
      var rect = canvas.getBoundingClientRect();
      var w = Math.max(100, Math.round(rect.width || canvas.clientWidth || 600));
      var h = Math.max(120, Math.round(rect.height || canvas.clientHeight || 260));
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var tName = th();
      drawPaper(ctx, w, h, target.getPaper(), tName);
      var strokes = target.getStrokes();
      for (var i = 0; i < strokes.length; i++) {
        drawStroke(ctx, strokes[i], i, tName);
      }
      if (currentStroke) {
        drawStroke(ctx, currentStroke, strokes.length, tName);
      }
    }

    function localPoint(e) {
      var r = canvas.getBoundingClientRect();
      var x = Math.round((e.clientX - r.left) * 10) / 10;
      var y = Math.round((e.clientY - r.top) * 10) / 10;
      var press = 0.5;
      if (e.pointerType === 'pen') {
        press = e.pressure > 0 ? e.pressure : 0.5;
      } else if (e.pointerType === 'mouse') {
        var now = e.timeStamp || Date.now();
        if (lastPt && lastTime) {
          var dt = Math.max(4, now - lastTime);
          var vel = Math.hypot(x - lastPt[0], y - lastPt[1]) / dt;
          var targetP = Math.max(0.32, Math.min(0.72, 0.72 - vel * 0.28));
          mousePress = mousePress * 0.7 + targetP * 0.3;
        } else {
          mousePress = 0.56;
        }
        press = mousePress;
        lastTime = now;
      } else {
        press = e.pressure > 0 ? e.pressure : 0.52;
      }
      return [
        x,
        y,
        Math.round(press * 100) / 100,
        Math.round(e.tiltX || 0),
        Math.round(e.tiltY || 0)
      ];
    }

    // True iPadOS Palm Rejection: intercept touch events ONLY when stylus is present (when palmReject is ON)
    function onTouch(e) {
      if (!palmRejectOn()) {
        // When Pencil + finger is enabled, prevent browser scrolling while drawing on canvas
        if (e.cancelable) e.preventDefault();
        return;
      }
      var touches = e.touches || [];
      for (var i = 0; i < touches.length; i++) {
        if (touches[i].touchType === 'stylus') {
          if (e.cancelable) e.preventDefault();
          return;
        }
      }
      // Otherwise let finger scroll naturally (pan-y)
    }
    canvas.addEventListener('touchstart', onTouch, { passive: false });
    canvas.addEventListener('touchmove', onTouch, { passive: false });

    canvas.addEventListener('pointerdown', function (e) {
      if (target.note.deletedAt) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (palmRejectOn() && e.pointerType === 'touch') return;

      activeCanvasKey = key;
      document.querySelectorAll('.nt-canvas-wrap.is-active').forEach(function (w) { w.classList.remove('is-active'); });
      var wrap = canvas.closest('.nt-canvas-wrap');
      if (wrap) wrap.classList.add('is-active');
      syncDockState();

      drawing = true;
      activePointerId = e.pointerId;
      lastPt = null;
      lastTime = e.timeStamp || Date.now();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { }
      if (e.cancelable) e.preventDefault();

      var pt = localPoint(e);
      if (activeTool === 'eraser') {
        preEraseSnapshot = cloneStrokes(target.getStrokes());
        erasedAny = false;
        eraseAt(pt[0], pt[1]);
        return;
      }

      currentStroke = {
        t: activeTool,
        c: inkColor(),
        s: activeSize,
        p: [pt]
      };
      lastPt = pt;
      sizeAndRedraw();
    });

    function eraseAt(x, y) {
      var list = target.getStrokes();
      var kept = [];
      var hit = false;
      for (var i = 0; i < list.length; i++) {
        if (strokeHit(list[i], x, y)) hit = true;
        else kept.push(list[i]);
      }
      if (hit) {
        erasedAny = true;
        target.setStrokes(kept);
        sizeAndRedraw();
      }
    }

    canvas.addEventListener('pointermove', function (e) {
      if (!drawing || e.pointerId !== activePointerId) return;
      if (palmRejectOn() && e.pointerType === 'touch') return;

      var evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null;
      if (!evs || !evs.length) evs = [e];

      if (activeTool === 'eraser') {
        for (var i = 0; i < evs.length; i++) {
          var ep = localPoint(evs[i]);
          eraseAt(ep[0], ep[1]);
        }
        return;
      }

      if (!currentStroke) return;
      var added = false;
      for (var j = 0; j < evs.length; j++) {
        var pt = localPoint(evs[j]);
        if (!lastPt || Math.hypot(pt[0] - lastPt[0], pt[1] - lastPt[1]) >= 1.5) {
          currentStroke.p.push(pt);
          lastPt = pt;
          added = true;
        }
      }
      if (added) sizeAndRedraw();
    });

    function finishPointer(e) {
      if (!drawing || (e && e.pointerId !== activePointerId)) return;
      drawing = false;
      try { if (e) canvas.releasePointerCapture(e.pointerId); } catch (err) { }
      activePointerId = null;

      if (activeTool === 'eraser') {
        if (erasedAny && preEraseSnapshot) {
          pushHistory(key, preEraseSnapshot);
          persist();
          updateNoteMetaInList(target.note);
        }
        preEraseSnapshot = null;
        erasedAny = false;
        return;
      }

      if (currentStroke && currentStroke.p.length) {
        if (e) {
          var endPt = localPoint(e);
          if (lastPt && Math.hypot(endPt[0] - lastPt[0], endPt[1] - lastPt[1]) >= 0.6) {
            currentStroke.p.push(endPt);
          }
        }
        var prev = cloneStrokes(target.getStrokes());
        pushHistory(key, prev);
        var next = target.getStrokes().slice();
        next.push(currentStroke);
        target.setStrokes(next);
        currentStroke = null;
        sizeAndRedraw();
        persist();
        updateNoteMetaInList(target.note);
      } else {
        currentStroke = null;
      }
    }

    canvas.addEventListener('pointerup', finishPointer);
    canvas.addEventListener('pointercancel', finishPointer);

    updatePalm();
    sizeAndRedraw();

    var ctrl = {
      key: key,
      canvas: canvas,
      redraw: sizeAndRedraw,
      updatePalm: updatePalm,
      exportPng: function (filename) {
        var rect = canvas.getBoundingClientRect();
        var w = Math.max(300, Math.round(rect.width || canvas.clientWidth || 720));
        var h = Math.max(160, Math.round(rect.height || canvas.clientHeight || 300));
        var out = document.createElement('canvas');
        out.width = w * 2;
        out.height = h * 2;
        var octx = out.getContext('2d');
        octx.scale(2, 2);
        var tName = th();
        drawPaper(octx, w, h, target.getPaper(), tName);
        var strokes = target.getStrokes();
        for (var i = 0; i < strokes.length; i++) drawStroke(octx, strokes[i], i, tName);
        downloadCanvas(out, filename);
      }
    };
    canvasRegistry[key] = ctrl;
    if (resizeObs) resizeObs.observe(canvas);
  }

  function downloadCanvas(canvas, filename) {
    function trigger(url, revoke) {
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (revoke) setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    }
    if (canvas.toBlob) {
      canvas.toBlob(function (blob) {
        if (blob) trigger(URL.createObjectURL(blob), true);
        else trigger(canvas.toDataURL('image/png'), false);
      }, 'image/png');
    } else {
      trigger(canvas.toDataURL('image/png'), false);
    }
  }

  // Export entire mixed note as a crisp PNG
  function exportMixedNotePng(note) {
    var tName = th();
    var pPal = paperPalette(tName);
    var isPastel = tName === 'pastel' || tName === 'stationery';
    var ink = tName === 'summit' ? '#EDE5D6' : tName === 'blush' ? '#5E1A2C' : isPastel ? '#3E3342' : '#2C3A31';
    var ink2 = tName === 'summit' ? '#A9B1B4' : tName === 'blush' ? '#94566A' : isPastel ? '#7B6E80' : '#66746A';
    var acc = tName === 'summit' ? '#E07A3F' : tName === 'blush' ? '#B03E5E' : isPastel ? '#C46C8E' : '#568A5D';
    var W = 820, padX = 52, contentW = W - padX * 2;
    var tmp = document.createElement('canvas').getContext('2d');

    function wrapLines(text, font, maxW) {
      tmp.font = font;
      var paras = String(text || '').split('\n');
      var lines = [];
      paras.forEach(function (para) {
        var words = para.split(/\s+/);
        var line = '';
        words.forEach(function (word) {
          var test = line ? line + ' ' + word : word;
          if (tmp.measureText(test).width > maxW && line) {
            lines.push(line);
            line = word;
          } else {
            line = test;
          }
        });
        lines.push(line);
      });
      return lines;
    }

    var bodyFont = '16px system-ui, -apple-system, sans-serif';
    var headFont = '600 22px Georgia, serif';
    var titleFont = '600 30px Georgia, serif';
    var metaFont = '13px system-ui, -apple-system, sans-serif';

    // Layout pass to measure height
    var y = 56;
    var titleLines = wrapLines(note.title || 'Untitled Note', titleFont, contentW);
    y += titleLines.length * 38 + 10;
    y += 28; // date line

    var items = [];
    (note.blocks || []).forEach(function (b) {
      if (b.type === 'heading') {
        var hl = wrapLines(plainText(b.html), headFont, contentW);
        items.push({ kind: 'heading', lines: hl, y: y });
        y += hl.length * 30 + 14;
      } else if (b.type === 'text') {
        var rawLines = String(b.html || '').split(/<br\s*\/?>/gi).map(plainText);
        var tl = wrapLines(rawLines.join('\n'), bodyFont, contentW);
        items.push({ kind: 'text', lines: tl, y: y });
        y += tl.length * 24 + 14;
      } else if (b.type === 'checklist') {
        (b.items || []).forEach(function (it) {
          var cl = wrapLines(it.text || '', bodyFont, contentW - 32);
          items.push({ kind: 'check', done: !!it.done, lines: cl, y: y });
          y += Math.max(26, cl.length * 24) + 6;
        });
        y += 8;
      } else if (b.type === 'sketch') {
        var sh = Math.max(180, +b.height || 240);
        items.push({ kind: 'sketch', block: b, y: y, h: sh });
        y += sh + 22;
      }
    });

    var H = Math.max(360, y + 48);
    var out = document.createElement('canvas');
    out.width = W * 2;
    out.height = H * 2;
    var ctx = out.getContext('2d');
    ctx.scale(2, 2);

    ctx.fillStyle = pPal.bg;
    ctx.fillRect(0, 0, W, H);

    // Title
    ctx.fillStyle = ink;
    ctx.font = titleFont;
    var cy = 56;
    titleLines.forEach(function (l) { ctx.fillText(l, padX, cy); cy += 38; });
    ctx.fillStyle = ink2;
    ctx.font = metaFont;
    ctx.fillText(folderName(note.folderId) + ' · ' + formatFullDate(note.updatedAt), padX, cy - 4);

    // Blocks
    items.forEach(function (it) {
      if (it.kind === 'heading') {
        ctx.fillStyle = ink;
        ctx.font = headFont;
        it.lines.forEach(function (l, idx) { ctx.fillText(l, padX, it.y + 22 + idx * 30); });
      } else if (it.kind === 'text') {
        ctx.fillStyle = ink;
        ctx.font = bodyFont;
        it.lines.forEach(function (l, idx) { ctx.fillText(l, padX, it.y + 18 + idx * 24); });
      } else if (it.kind === 'check') {
        ctx.save();
        ctx.strokeStyle = it.done ? acc : ink2;
        ctx.fillStyle = it.done ? acc : 'transparent';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(padX + 9, it.y + 12, 8, 0, Math.PI * 2);
        if (it.done) ctx.fill();
        ctx.stroke();
        if (it.done) {
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(padX + 5.5, it.y + 12);
          ctx.lineTo(padX + 8.2, it.y + 15);
          ctx.lineTo(padX + 13, it.y + 9);
          ctx.stroke();
        }
        ctx.fillStyle = it.done ? ink2 : ink;
        ctx.font = bodyFont;
        it.lines.forEach(function (l, idx) { ctx.fillText(l, padX + 28, it.y + 17 + idx * 24); });
        ctx.restore();
      } else if (it.kind === 'sketch') {
        ctx.save();
        ctx.translate(padX, it.y);
        ctx.beginPath();
        ctx.rect(0, 0, contentW, it.h);
        ctx.clip();
        drawPaper(ctx, contentW, it.h, it.block.paper || 'dotted', tName);
        var strokes = it.block.strokes || [];
        for (var i = 0; i < strokes.length; i++) drawStroke(ctx, strokes[i], i, tName);
        ctx.strokeStyle = pPal.rule;
        ctx.lineWidth = 1;
        ctx.strokeRect(0.5, 0.5, contentW - 1, it.h - 1);
        ctx.restore();
      }
    });

    downloadCanvas(out, C.slug(note.title || 'note') + '.png');
  }

  // ---------- live list row update without destroying editor focus ----------
  function updateNoteMetaInList(note) {
    if (!note) return;
    var row = document.querySelector('.nt-item[data-id="' + note.id + '"]');
    if (!row) return;
    var tEl = row.querySelector('.nt-item-t');
    var sEl = row.querySelector('.nt-item-s');
    var dEl = row.querySelector('.nt-item-d');
    if (tEl) tEl.textContent = note.title || 'Untitled Note';
    if (sEl) sEl.textContent = noteSnippet(note);
    if (dEl) dEl.textContent = formatRelDate(note.updatedAt);
  }

  // ---------- renderers ----------
  function renderFoldersPane() {
    var st = store(), c = counts(), view = st.ui.view;
    var smart = [
      { id: 'all', name: 'All Notes', icon: 'notes', n: c.all },
      { id: 'pinned', name: 'Pinned', icon: 'pin', n: c.pinned },
      { id: 'trash', name: 'Recently Deleted', icon: 'trash', n: c.trash }
    ];
    var smartHtml = smart.map(function (s) {
      var on = view === s.id;
      return '<button type="button" class="nt-frow' + (on ? ' on' : '') + '" data-act="ntView" data-v="' + s.id + '" aria-current="' + (on ? 'page' : 'false') + '">' +
        I(s.icon) + '<span class="nt-fname">' + s.name + '</span><span class="nt-fcnt">' + s.n + '</span></button>';
    }).join('');

    var folderHtml = st.folders.map(function (f) {
      var on = view === f.id;
      var cnt = c.byFolder[f.id] || 0;
      var customBtns = f.builtin ? '' :
        '<span class="nt-factions">' +
          '<button type="button" class="nt-fmini" data-act="ntFolderRename" data-id="' + esc(f.id) + '" aria-label="Rename folder ' + esc(f.name) + '" title="Rename">' + I('pen') + '</button>' +
          '<button type="button" class="nt-fmini" data-act="ntFolderDelete" data-id="' + esc(f.id) + '" aria-label="Delete folder ' + esc(f.name) + '" title="Delete">' + I('trash') + '</button>' +
        '</span>';
      return '<div class="nt-frow-wrap' + (on ? ' on' : '') + '">' +
        '<button type="button" class="nt-frow' + (on ? ' on' : '') + '" data-act="ntView" data-v="' + esc(f.id) + '" aria-current="' + (on ? 'page' : 'false') + '">' +
        I('folder') + '<span class="nt-fname">' + esc(f.name) + '</span><span class="nt-fcnt">' + cnt + '</span></button>' + customBtns + '</div>';
    }).join('');

    return '<aside class="nt-pane nt-folders" aria-label="Folders">' +
      '<div class="nt-phead"><h2 class="nt-ptitle">Folders</h2></div>' +
      '<div class="nt-fgroup">' + smartHtml + '</div>' +
      '<div class="nt-flabel">My Folders</div>' +
      '<div class="nt-fgroup">' + folderHtml + '</div>' +
      '<div class="nt-ffoot">' +
        '<button type="button" class="nt-new-folder" data-act="ntFolderNew">' + I('plus') + '<span>New Folder</span></button>' +
      '</div>' +
    '</aside>';
  }

  function renderNoteListItems(list, curId, isTrash) {
    if (!list.length) {
      return '<div class="nt-list-empty">' +
        '<p>' + (searchQuery.trim() ? 'No matching notes.' : isTrash ? 'Recently Deleted is empty.' : 'No notes here yet.') + '</p>' +
        (!isTrash && !searchQuery.trim() ? '<button type="button" class="btn btn-soft nt-sm-btn" data-act="ntNew">' + I('plus') + 'New Note</button>' : '') +
      '</div>';
    }
    var pinned = [], regular = [];
    list.forEach(function (n) {
      if (!isTrash && n.pinned) pinned.push(n);
      else regular.push(n);
    });

    function itemHtml(n) {
      var on = n.id === curId;
      var hasSk = noteHasSketch(n);
      var badges = (n.mode === 'paper' ? '<span class="nt-badge" title="Paper sheet">' + I('paper') + '</span>' : '') +
                   (hasSk && n.mode !== 'paper' ? '<span class="nt-badge" title="Contains sketch">' + I('sketch') + '</span>' : '');
      var subMeta = isTrash && n.deletedAt
        ? (Math.max(1, 30 - Math.floor((Date.now() - n.deletedAt) / 864e5)) + 'd left')
        : folderName(n.folderId);
      return '<button type="button" class="nt-item' + (on ? ' on' : '') + '" data-act="ntSelect" data-id="' + esc(n.id) + '" aria-current="' + (on ? 'true' : 'false') + '">' +
        '<div class="nt-item-top"><span class="nt-item-t">' + esc(n.title || 'Untitled Note') + '</span>' + badges + '</div>' +
        '<div class="nt-item-mid"><span class="nt-item-d">' + esc(formatRelDate(n.updatedAt)) + '</span><span class="nt-item-s">' + esc(noteSnippet(n)) + '</span></div>' +
        '<div class="nt-item-bot">' + I('folder') + '<span>' + esc(subMeta) + '</span></div>' +
      '</button>';
    }

    var out = '';
    if (pinned.length) {
      out += '<div class="nt-sec-lbl">' + I('pin') + '<span>Pinned</span></div>' + pinned.map(itemHtml).join('');
    }
    if (regular.length) {
      if (pinned.length) out += '<div class="nt-sec-lbl"><span>Notes</span></div>';
      out += regular.map(itemHtml).join('');
    }
    return out;
  }

  function currentViewTitle() {
    var v = store().ui.view;
    if (v === 'all') return 'All Notes';
    if (v === 'pinned') return 'Pinned';
    if (v === 'trash') return 'Recently Deleted';
    return folderName(v);
  }

  function renderListPane(list, cur) {
    var st = store(), isTrash = st.ui.view === 'trash', sort = st.ui.sort || 'updated';
    return '<section class="nt-pane nt-list" aria-label="Note list">' +
      '<div class="nt-phead">' +
        '<div class="nt-phead-l">' +
          '<button type="button" class="nt-ibtn nt-mob-back" data-act="ntMobilePane" data-v="folders" aria-label="Back to folders">' + I('left') + '<span>Folders</span></button>' +
          '<button type="button" class="nt-ibtn nt-desk-side" data-act="ntToggleSidebar" aria-label="Toggle folders sidebar" aria-pressed="' + (st.ui.sidebarOpen ? 'true' : 'false') + '" title="Folders">' + I('sidebar') + '</button>' +
          '<h2 class="nt-ptitle">' + esc(currentViewTitle()) + '</h2>' +
        '</div>' +
        '<div class="nt-phead-r">' +
          (isTrash
            ? (list.length ? '<button type="button" class="nt-txt-btn nt-danger" data-act="ntEmptyTrash">Empty</button>' : '')
            : '<button type="button" class="nt-ibtn nt-accent" data-act="ntNew" aria-label="New note" title="New note">' + I('plus') + '</button>') +
        '</div>' +
      '</div>' +
      '<div class="nt-list-bar">' +
        '<label class="nt-search">' + I('search') +
          '<input type="search" id="nt-search" placeholder="Search notes" aria-label="Search notes" value="' + esc(searchQuery) + '" data-live="ntSearch">' +
        '</label>' +
        '<select class="nt-sort" aria-label="Sort notes" data-in="ntSort">' +
          '<option value="updated"' + (sort === 'updated' ? ' selected' : '') + '>Edited</option>' +
          '<option value="created"' + (sort === 'created' ? ' selected' : '') + '>Created</option>' +
          '<option value="title"' + (sort === 'title' ? ' selected' : '') + '>Title</option>' +
        '</select>' +
      '</div>' +
      '<div class="nt-items" id="nt-items">' + renderNoteListItems(list, cur ? cur.id : '', isTrash) + '</div>' +
    '</section>';
  }

  function renderDock(note) {
    var pal = palette(), curC = inkColor().toLowerCase(), pr = palmRejectOn();
    var isPaper = note.mode === 'paper';
    var key = activeCanvasKey;
    var h = key ? getHistory(key) : { undo: [], redo: [] };
    var target = key ? getCanvasTarget(key) : null;
    var hasStrokes = !!(target && target.getStrokes().length);

    var tools = [
      { id: 'pen', icon: 'pen', label: 'Pen' },
      { id: 'pencil', icon: 'brush', label: 'Pencil' },
      { id: 'highlighter', icon: 'highlighter', label: 'Highlighter' },
      { id: 'eraser', icon: 'eraser', label: 'Stroke eraser' }
    ].map(function (t) {
      var on = activeTool === t.id;
      return '<button type="button" class="nt-dtool' + (on ? ' on' : '') + '" data-act="ntTool" data-v="' + t.id + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + t.label + '" title="' + t.label + '">' + I(t.icon) + '</button>';
    }).join('');

    var swatches = pal.map(function (s) {
      var on = s.hex.toLowerCase() === curC;
      return '<button type="button" class="nt-swatch' + (on ? ' on' : '') + '" data-act="ntColor" data-v="' + s.hex + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + s.name + '" title="' + s.name + '" style="--sw:' + s.hex + '"></button>';
    }).join('');

    var sizes = SIZES.map(function (sz) {
      var on = activeSize === sz.v;
      return '<button type="button" class="nt-sz' + (on ? ' on' : '') + '" data-act="ntSize" data-v="' + sz.v + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + sz.label + ' stroke" title="' + sz.label + '"><i style="--dot:' + Math.min(14, sz.v + 3) + 'px"></i></button>';
    }).join('');

    var paperPicker = isPaper ? (
      '<span class="nt-dsep" aria-hidden="true"></span>' +
      '<div class="nt-dgrp nt-paper-pills" role="group" aria-label="Paper template">' +
        PAPERS.map(function (p) {
          var on = (note.paper || 'lined') === p.id;
          return '<button type="button" class="nt-ppill' + (on ? ' on' : '') + '" data-act="ntPaper" data-v="' + p.id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + p.label + '</button>';
        }).join('') +
      '</div>' +
      '<button type="button" class="nt-dtool nt-dtxt" data-act="ntPaperExtend" title="Extend sheet height">' + I('expand') + '<span>+Space</span></button>'
    ) : '';

    return '<div class="nt-dock" id="nt-dock" role="toolbar" aria-label="Apple Pencil drawing tools" focusgroup="toolbar wrap">' +
      '<div class="nt-dgrp">' + tools + '</div>' +
      '<span class="nt-dsep" aria-hidden="true"></span>' +
      '<div class="nt-dgrp nt-swatches">' + swatches + '</div>' +
      '<span class="nt-dsep" aria-hidden="true"></span>' +
      '<div class="nt-dgrp nt-sizes">' + sizes + '</div>' +
      '<span class="nt-dsep" aria-hidden="true"></span>' +
      '<div class="nt-dgrp">' +
        '<button type="button" class="nt-dtool nt-palm' + (pr ? ' on' : '') + '" data-act="ntPalm" aria-pressed="' + (pr ? 'true' : 'false') + '" title="Toggle iPad palm rejection">' + I('pen') + '<span class="nt-palm-lbl">' + (pr ? 'Pencil only' : 'Pencil + finger') + '</span></button>' +
        '<button type="button" class="nt-dtool" data-act="ntUndo" aria-disabled="' + (h.undo.length ? 'false' : 'true') + '" aria-label="Undo stroke" title="Undo">' + I('undo') + '</button>' +
        '<button type="button" class="nt-dtool" data-act="ntRedo" aria-disabled="' + (h.redo.length ? 'false' : 'true') + '" aria-label="Redo stroke" title="Redo">' + I('redo') + '</button>' +
        '<button type="button" class="nt-dtool" data-act="ntClearCanvas" aria-disabled="' + (hasStrokes ? 'false' : 'true') + '" aria-label="Clear canvas" title="Clear canvas">' + I('trash') + '</button>' +
      '</div>' +
      paperPicker +
    '</div>';
  }

  function renderBlock(note, b) {
    var ro = !!note.deletedAt;
    if (b.type === 'heading' || b.type === 'text') {
      var cls = b.type === 'heading' ? 'nt-blk-head' : 'nt-blk-text';
      var ph = b.type === 'heading' ? 'Heading' : 'Start writing...';
      return '<div class="nt-blk" data-blk-id="' + esc(b.id) + '" data-blk-type="' + b.type + '">' +
        '<div class="' + cls + '" contenteditable="' + (!ro ? 'true' : 'false') + '" data-blk-edit="' + esc(b.id) + '" data-placeholder="' + ph + '" spellcheck="true">' + sanitizeHtml(b.html || '') + '</div>' +
      '</div>';
    }
    if (b.type === 'checklist') {
      var rows = (b.items || []).map(function (it) {
        return '<li class="nt-chk-row' + (it.done ? ' done' : '') + '" data-chk-id="' + esc(it.id) + '">' +
          '<button type="button" class="nt-chk-btn" data-act="ntChkToggle" data-blk="' + esc(b.id) + '" data-chk="' + esc(it.id) + '" aria-pressed="' + (it.done ? 'true' : 'false') + '" aria-label="' + (it.done ? 'Mark incomplete' : 'Mark complete') + '"' + (ro ? ' disabled' : '') + '>' +
            A.check(it.done) +
          '</button>' +
          '<input type="text" class="nt-chk-in" value="' + esc(it.text || '') + '" placeholder="Checklist item" data-blk="' + esc(b.id) + '" data-chk="' + esc(it.id) + '"' + (ro ? ' readonly' : '') + '>' +
        '</li>';
      }).join('');
      return '<div class="nt-blk nt-blk-checklist" data-blk-id="' + esc(b.id) + '" data-blk-type="checklist">' +
        '<ul class="nt-chk-list">' + rows + '</ul>' +
        (!ro ? '<div class="nt-chk-foot"><button type="button" class="nt-blk-mini" data-act="ntChkAdd" data-blk="' + esc(b.id) + '">' + I('plus') + 'Add item</button>' +
          '<button type="button" class="nt-blk-mini nt-danger" data-act="ntRemoveBlock" data-blk="' + esc(b.id) + '" aria-label="Remove checklist">' + I('trash') + 'Remove</button></div>' : '') +
      '</div>';
    }
    if (b.type === 'sketch') {
      var key = note.id + ':' + b.id;
      var h = Math.max(160, +b.height || 260);
      var paper = b.paper || 'dotted';
      var isAct = activeCanvasKey === key;
      return '<div class="nt-blk nt-blk-sketch" data-blk-id="' + esc(b.id) + '" data-blk-type="sketch">' +
        '<div class="nt-sk-bar">' +
          '<span class="nt-sk-lbl">' + I('sketch') + '<span>Sketch</span></span>' +
          (!ro ? '<div class="nt-sk-ctrls">' +
            '<select class="nt-sk-paper" aria-label="Sketch paper style" data-in="ntSketchPaper" data-blk="' + esc(b.id) + '">' +
              PAPERS.map(function (p) { return '<option value="' + p.id + '"' + (paper === p.id ? ' selected' : '') + '>' + p.label + '</option>'; }).join('') +
            '</select>' +
            '<button type="button" class="nt-blk-mini" data-act="ntSketchExtend" data-blk="' + esc(b.id) + '" title="Extend sketch height">' + I('expand') + '+Space</button>' +
            '<button type="button" class="nt-blk-mini" data-act="ntSketchPng" data-blk="' + esc(b.id) + '" title="Export sketch PNG">' + I('download') + 'PNG</button>' +
            '<button type="button" class="nt-blk-mini nt-danger" data-act="ntRemoveBlock" data-blk="' + esc(b.id) + '" aria-label="Delete sketch">' + I('trash') + '</button>' +
          '</div>' : '') +
        '</div>' +
        '<div class="nt-canvas-wrap' + (isAct ? ' is-active' : '') + '" style="height:' + h + 'px">' +
          '<canvas class="nt-canvas" data-canvas-key="' + esc(key) + '" aria-label="Apple Pencil sketch canvas"></canvas>' +
        '</div>' +
      '</div>';
    }
    return '';
  }

  function renderEditorPane(note) {
    var st = store();
    if (!note) {
      return '<section class="nt-pane nt-editor nt-editor-empty" aria-label="Note editor">' +
        '<div class="nt-toolbar nt-empty-tb">' +
          '<button type="button" class="nt-tbtn nt-mob-back" data-act="ntMobilePane" data-v="list" aria-label="Back to notes">' + I('left') + '<span>Notes</span></button>' +
        '</div>' +
        '<div class="nt-empty-box">' +
          '<div class="nt-empty-ic">' + I('notes') + '</div>' +
          '<h3>' + (st.ui.view === 'trash' ? 'No deleted notes' : 'Select or create a note') + '</h3>' +
          '<p>Jot down ideas, checklists, or sketch freely with Apple Pencil.</p>' +
          (st.ui.view !== 'trash' ? '<button type="button" class="btn btn-soft" data-act="ntNew">' + I('plus') + 'New Note</button>' : '') +
        '</div>' +
      '</section>';
    }

    var isTrash = !!note.deletedAt;
    var isPaper = note.mode === 'paper';
    var hasAnyCanvas = isPaper || (note.blocks || []).some(function (b) { return b.type === 'sketch'; });

    // Pick a sensible default activeCanvasKey for this note
    if (isPaper) {
      activeCanvasKey = note.id + ':paper';
    } else if (!activeCanvasKey || activeCanvasKey.indexOf(note.id + ':') !== 0 || !getCanvasTarget(activeCanvasKey)) {
      var firstSk = (note.blocks || []).filter(function (b) { return b.type === 'sketch'; })[0];
      activeCanvasKey = firstSk ? (note.id + ':' + firstSk.id) : null;
    }

    var folderOpts = st.folders.map(function (f) {
      return '<option value="' + esc(f.id) + '"' + (note.folderId === f.id ? ' selected' : '') + '>' + esc(f.name) + '</option>';
    }).join('');

    var toolbar = isTrash ? (
      '<div class="nt-toolbar nt-trash-bar" role="toolbar" aria-label="Deleted note actions" focusgroup="toolbar wrap">' +
        '<button type="button" class="nt-tbtn nt-mob-back" data-act="ntMobilePane" data-v="list" aria-label="Back to notes">' + I('left') + '<span>Notes</span></button>' +
        '<span class="nt-trash-msg">In Recently Deleted · restores anytime within 30 days</span>' +
        '<div class="nt-tgrp nt-tgrp-r">' +
          '<button type="button" class="nt-tbtn nt-tbtn-txt" data-act="ntRestore">' + I('restore') + '<span>Restore</span></button>' +
          '<button type="button" class="nt-tbtn nt-tbtn-txt nt-danger" data-act="ntDeleteForever">' + I('trash') + '<span>Delete Forever</span></button>' +
        '</div>' +
      '</div>'
    ) : (
      '<div class="nt-toolbar" id="nt-toolbar" role="toolbar" aria-label="Note formatting and actions" focusgroup="toolbar wrap">' +
        '<div class="nt-tgrp">' +
          '<button type="button" class="nt-tbtn nt-mob-back" data-act="ntMobilePane" data-v="list" aria-label="Back to notes">' + I('left') + '<span>Notes</span></button>' +
          '<button type="button" class="nt-tbtn nt-fmt" data-act="ntFmt" data-cmd="bold" aria-pressed="false" aria-disabled="' + (isPaper ? 'true' : 'false') + '" aria-label="Bold" title="Bold"><b>B</b></button>' +
          '<button type="button" class="nt-tbtn nt-fmt" data-act="ntFmt" data-cmd="italic" aria-pressed="false" aria-disabled="' + (isPaper ? 'true' : 'false') + '" aria-label="Italic" title="Italic"><i>I</i></button>' +
          '<button type="button" class="nt-tbtn nt-fmt" data-act="ntFmt" data-cmd="underline" aria-pressed="false" aria-disabled="' + (isPaper ? 'true' : 'false') + '" aria-label="Underline" title="Underline"><u>U</u></button>' +
          '<button type="button" class="nt-tbtn nt-fmt" data-act="ntToggleHeading" aria-pressed="false" aria-disabled="' + (isPaper ? 'true' : 'false') + '" aria-label="Toggle heading" title="Heading">H</button>' +
          '<span class="nt-tsep" aria-hidden="true"></span>' +
          '<button type="button" class="nt-tbtn" data-act="ntAddChecklist" aria-disabled="' + (isPaper ? 'true' : 'false') + '" aria-label="Add checklist" title="Add checklist">' + I('checklist') + '</button>' +
          '<button type="button" class="nt-tbtn" data-act="ntAddSketch" aria-disabled="' + (isPaper ? 'true' : 'false') + '" aria-label="Insert Apple Pencil sketch" title="Insert sketch">' + I('sketch') + '</button>' +
        '</div>' +
        '<div class="nt-tgrp nt-tgrp-r">' +
          '<button type="button" class="nt-tbtn nt-tbtn-txt' + (isPaper ? ' on' : '') + '" data-act="ntMode" aria-pressed="' + (isPaper ? 'true' : 'false') + '" title="Toggle Full-Page Paper mode">' + I('paper') + '<span>' + (isPaper ? 'Paper' : 'Mixed') + '</span></button>' +
          '<button type="button" class="nt-tbtn' + (note.pinned ? ' on' : '') + '" data-act="ntPin" aria-pressed="' + (note.pinned ? 'true' : 'false') + '" aria-label="' + (note.pinned ? 'Unpin note' : 'Pin note') + '" title="' + (note.pinned ? 'Unpin' : 'Pin') + '">' + I('pin') + '</button>' +
          '<button type="button" class="nt-tbtn" data-act="ntExportPng" aria-label="Export PNG" title="Export PNG">' + I('download') + '</button>' +
          '<button type="button" class="nt-tbtn" data-act="ntPrint" aria-label="Print or Save as PDF" title="Print / Save as PDF">' + I('share') + '</button>' +
          '<button type="button" class="nt-tbtn nt-danger" data-act="ntDelete" aria-label="Delete note" title="Delete note">' + I('trash') + '</button>' +
        '</div>' +
      '</div>'
    );

    var bodyHtml;
    if (isPaper) {
      var ph = Math.max(760, +note.paperHeight || 1100);
      bodyHtml = '<div class="nt-paper-wrap">' +
        '<div class="nt-canvas-wrap nt-paper-sheet is-active" style="height:' + ph + 'px">' +
          '<canvas class="nt-canvas" data-canvas-key="' + esc(note.id + ':paper') + '" aria-label="Full-page Apple Pencil paper sheet"></canvas>' +
        '</div>' +
      '</div>';
    } else {
      ensureBlocks(note);
      bodyHtml = '<div class="nt-blocks" id="nt-blocks">' +
        note.blocks.map(function (b) { return renderBlock(note, b); }).join('') +
      '</div>' +
      (!isTrash ? '<div class="nt-add-row">' +
        '<button type="button" class="nt-add-pill" data-act="ntAddChecklist">' + I('checklist') + 'Checklist</button>' +
        '<button type="button" class="nt-add-pill" data-act="ntAddSketch">' + I('sketch') + 'Apple Pencil Sketch</button>' +
        '<button type="button" class="nt-add-pill" data-act="ntMode">' + I('paper') + 'Full-Page Paper</button>' +
      '</div>' : '');
    }

    return '<section class="nt-pane nt-editor' + (isPaper ? ' is-paper' : '') + (hasAnyCanvas && !isTrash ? ' has-dock' : '') + '" aria-label="Note editor">' +
      toolbar +
      '<div class="nt-scroll" id="nt-scroll">' +
        '<div class="nt-doc">' +
          '<div class="nt-meta-bar">' +
            '<span class="nt-meta-date">' + esc(formatFullDate(note.updatedAt)) + '</span>' +
            (!isTrash ? '<label class="nt-meta-folder">' + I('folder') +
              '<select aria-label="Move to folder" data-in="ntMoveFolder">' + folderOpts + '</select></label>' : '<span class="nt-meta-folder">' + I('folder') + esc(folderName(note.folderId)) + '</span>') +
          '</div>' +
          '<input type="text" class="nt-title" id="nt-title" value="' + esc(note.title || '') + '" placeholder="Note title" aria-label="Note title"' + (isTrash ? ' readonly' : '') + '>' +
          bodyHtml +
        '</div>' +
      '</div>' +
      (hasAnyCanvas && !isTrash ? renderDock(note) : '') +
      '<div id="nt-live" class="sr-only" role="status" aria-live="polite"></div>' +
    '</section>';
  }

  function renderNotesApp() {
    var st = store();
    var list = filteredNotes();
    var cur = activeNote();
    var cls = 'nt-shell' +
      (st.ui.sidebarOpen ? '' : ' nt-side-collapsed') +
      ' nt-mob-' + mobilePane;
    return '<div class="' + cls + '" id="nt-shell">' +
      renderFoldersPane() +
      renderListPane(list, cur) +
      renderEditorPane(cur) +
    '</div>';
  }

  // ---------- post-render binding (editor, canvases, roving tabindex) ----------
  function setupToolbarFocusgroup(tb) {
    if (!tb || 'focusGroup' in HTMLElement.prototype) return;
    var btns = Array.prototype.slice.call(tb.querySelectorAll('button:not([disabled])'));
    if (!btns.length) return;
    btns.forEach(function (b, idx) { b.setAttribute('tabindex', idx === 0 ? '0' : '-1'); });
    tb.addEventListener('keydown', function (e) {
      var dir = 0;
      if (e.key === 'ArrowRight') dir = 1;
      else if (e.key === 'ArrowLeft') dir = -1;
      else if (e.key === 'Home') dir = -999;
      else if (e.key === 'End') dir = 999;
      else return;
      var cur = btns.indexOf(document.activeElement);
      if (cur < 0) return;
      e.preventDefault();
      var next = dir === -999 ? 0 : dir === 999 ? btns.length - 1 : (cur + dir + btns.length) % btns.length;
      btns[cur].setAttribute('tabindex', '-1');
      btns[next].setAttribute('tabindex', '0');
      btns[next].focus();
    });
  }

  function updateFormatStates() {
    var tb = document.getElementById('nt-toolbar');
    if (!tb) return;
    ['bold', 'italic', 'underline'].forEach(function (cmd) {
      var btn = tb.querySelector('[data-cmd="' + cmd + '"]');
      if (!btn || btn.getAttribute('aria-disabled') === 'true') return;
      var on = false;
      try { on = !!document.queryCommandState(cmd); } catch (e) { }
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var hBtn = tb.querySelector('[data-act="ntToggleHeading"]');
    if (hBtn && hBtn.getAttribute('aria-disabled') !== 'true') {
      var sel = window.getSelection && window.getSelection();
      var node = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
      var blk = node && node.closest ? node.closest('[data-blk-type]') : null;
      var isH = !!(blk && blk.getAttribute('data-blk-type') === 'heading');
      hBtn.classList.toggle('on', isH);
      hBtn.setAttribute('aria-pressed', isH ? 'true' : 'false');
    }
  }

  function bindGlobalOnce() {
    if (globalBound) return;
    globalBound = true;
    document.addEventListener('selectionchange', updateFormatStates);
    document.addEventListener('keydown', function (e) {
      if (!document.getElementById('nt-shell')) return;
      var mod = e.metaKey || e.ctrlKey;
      if (!mod || isComposing(e)) return;
      var tag = document.activeElement && document.activeElement.tagName;
      var inText = tag === 'INPUT' || tag === 'TEXTAREA' || (document.activeElement && document.activeElement.isContentEditable);
      if (!inText && e.key.toLowerCase() === 'z' && activeCanvasKey) {
        e.preventDefault();
        if (e.shiftKey) A.act.ntRedo();
        else A.act.ntUndo();
      }
    });
    window.addEventListener('afterprint', function () {
      document.body.removeAttribute('data-nt-print');
    });
  }

  function afterRender(root) {
    bindGlobalOnce();
    if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
    canvasRegistry = {};

    var scope = root || document;
    scope.querySelectorAll('[role="toolbar"]').forEach(setupToolbarFocusgroup);
    // Keep text selection intact inside contenteditable when clicking B/I/U/H buttons
    scope.querySelectorAll('.nt-fmt').forEach(function (btn) {
      btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
    });

    // Mount all Apple Pencil canvases
    var canvases = scope.querySelectorAll('canvas.nt-canvas');
    if (canvases.length && window.ResizeObserver) {
      resizeObs = new ResizeObserver(function (entries) {
        entries.forEach(function (entry) {
          var k = entry.target.getAttribute('data-canvas-key');
          if (k && canvasRegistry[k]) canvasRegistry[k].redraw();
        });
      });
    }
    canvases.forEach(mountCanvas);
    syncDockState();

    // Title input bindings (IME-safe)
    var titleEl = scope.querySelector('#nt-title');
    if (titleEl && !titleEl.readOnly) {
      titleEl.addEventListener('input', function () {
        var note = activeNote();
        if (!note) return;
        note.title = titleEl.value;
        note.updatedAt = Date.now();
        updateNoteMetaInList(note);
        scheduleSave();
      });
      titleEl.addEventListener('blur', flushSave);
      titleEl.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' || isComposing(e)) return;
        e.preventDefault();
        var firstEdit = document.querySelector('[data-blk-edit], .nt-chk-in');
        if (firstEdit) {
          firstEdit.focus();
        } else {
          var note = activeNote();
          if (note && note.mode === 'mixed') {
            ensureBlocks(note);
            persist();
            rerender(function () {
              var ed = document.querySelector('[data-blk-edit]');
              if (ed) ed.focus();
            });
          }
        }
      });
    }

    // Contenteditable text/heading blocks
    scope.querySelectorAll('[data-blk-edit]').forEach(function (ed) {
      if (ed.getAttribute('contenteditable') !== 'true') return;
      var blkId = ed.getAttribute('data-blk-edit');

      ed.addEventListener('input', function () {
        var note = activeNote();
        if (!note) return;
        var blk = (note.blocks || []).filter(function (x) { return x.id === blkId; })[0];
        if (!blk) return;
        blk.html = sanitizeHtml(ed.innerHTML);
        note.updatedAt = Date.now();
        updateNoteMetaInList(note);
        scheduleSave();
      });

      ed.addEventListener('blur', function () {
        var note = activeNote();
        if (!note) return;
        var blk = (note.blocks || []).filter(function (x) { return x.id === blkId; })[0];
        if (!blk) return;
        var clean = sanitizeHtml(ed.innerHTML);
        if (ed.innerHTML !== clean) ed.innerHTML = clean;
        blk.html = clean;
        flushSave();
      });

      ed.addEventListener('paste', function (e) {
        e.preventDefault();
        var txt = (e.clipboardData || window.clipboardData).getData('text/plain') || '';
        if (!txt) return;
        if (document.queryCommandSupported && document.queryCommandSupported('insertText')) {
          document.execCommand('insertText', false, txt);
        } else {
          var sel = window.getSelection();
          if (sel && sel.rangeCount) {
            var range = sel.getRangeAt(0);
            range.deleteContents();
            range.insertNode(document.createTextNode(txt));
            range.collapse(false);
          }
        }
      });

      ed.addEventListener('keydown', function (e) {
        if (isComposing(e)) return;
        var note = activeNote();
        if (!note) return;
        var idx = -1;
        for (var i = 0; i < note.blocks.length; i++) if (note.blocks[i].id === blkId) { idx = i; break; }
        if (idx < 0) return;
        var blk = note.blocks[idx];

        // Enter in heading jumps to / creates a body text block below
        if (e.key === 'Enter' && blk.type === 'heading' && !e.shiftKey) {
          e.preventDefault();
          blk.html = sanitizeHtml(ed.innerHTML);
          var newBlk = { id: uid('blk'), type: 'text', html: '' };
          note.blocks.splice(idx + 1, 0, newBlk);
          note.updatedAt = Date.now();
          persist();
          rerender(function () {
            var target = document.querySelector('[data-blk-edit="' + newBlk.id + '"]');
            if (target) target.focus();
          });
          return;
        }

        // Backspace on empty block removes it if other blocks exist
        if (e.key === 'Backspace' && !plainText(ed.innerHTML) && note.blocks.length > 1) {
          e.preventDefault();
          note.blocks.splice(idx, 1);
          note.updatedAt = Date.now();
          persist();
          var prevId = idx > 0 ? note.blocks[idx - 1].id : note.blocks[0].id;
          rerender(function () {
            var prev = document.querySelector('[data-blk-edit="' + prevId + '"]');
            if (prev) prev.focus();
          });
        }
      });
    });

    // Checklist inputs (IME-safe Enter & Backspace)
    scope.querySelectorAll('.nt-chk-in').forEach(function (inp) {
      if (inp.readOnly) return;
      var blkId = inp.getAttribute('data-blk');
      var chkId = inp.getAttribute('data-chk');

      inp.addEventListener('input', function () {
        var note = activeNote();
        if (!note) return;
        var blk = (note.blocks || []).filter(function (x) { return x.id === blkId; })[0];
        if (!blk || !blk.items) return;
        for (var i = 0; i < blk.items.length; i++) {
          if (blk.items[i].id === chkId) { blk.items[i].text = inp.value; break; }
        }
        note.updatedAt = Date.now();
        updateNoteMetaInList(note);
        scheduleSave();
      });

      inp.addEventListener('blur', flushSave);

      inp.addEventListener('keydown', function (e) {
        if (isComposing(e)) return;
        var note = activeNote();
        if (!note) return;
        var blk = (note.blocks || []).filter(function (x) { return x.id === blkId; })[0];
        if (!blk || !blk.items) return;
        var idx = -1;
        for (var i = 0; i < blk.items.length; i++) if (blk.items[i].id === chkId) { idx = i; break; }
        if (idx < 0) return;

        if (e.key === 'Enter') {
          e.preventDefault();
          var nextItem = { id: uid('chk'), text: '', done: false };
          blk.items.splice(idx + 1, 0, nextItem);
          note.updatedAt = Date.now();
          persist();
          rerender(function () {
            var nextEl = document.querySelector('.nt-chk-in[data-chk="' + nextItem.id + '"]');
            if (nextEl) nextEl.focus();
          });
          return;
        }

        if (e.key === 'Backspace' && inp.value === '') {
          e.preventDefault();
          if (blk.items.length > 1) {
            blk.items.splice(idx, 1);
            var focusId = blk.items[Math.max(0, idx - 1)].id;
            note.updatedAt = Date.now();
            persist();
            rerender(function () {
              var prevEl = document.querySelector('.nt-chk-in[data-chk="' + focusId + '"]');
              if (prevEl) { prevEl.focus(); prevEl.setSelectionRange(prevEl.value.length, prevEl.value.length); }
            });
          } else {
            // Remove entire checklist block
            var bIdx = note.blocks.indexOf(blk);
            if (bIdx >= 0) note.blocks.splice(bIdx, 1);
            ensureBlocks(note);
            note.updatedAt = Date.now();
            persist();
            rerender();
          }
        }
      });
    });
  }

  function rerender(cb) {
    A.render();
    if (cb) setTimeout(cb, 10);
  }

  // ---------- actions (all prefixed with nt) ----------
  A.act.ntView = function (el) {
    flushSave();
    var st = store();
    st.ui.view = el.getAttribute('data-v');
    var list = filteredNotes();
    st.ui.activeId = list.length ? list[0].id : null;
    mobilePane = 'list';
    persist();
    rerender();
  };

  A.act.ntSelect = function (el) {
    flushSave();
    var st = store();
    st.ui.activeId = el.getAttribute('data-id');
    activeCanvasKey = null;
    mobilePane = 'editor';
    persist();
    rerender();
  };

  A.act.ntMobilePane = function (el) {
    flushSave();
    mobilePane = el.getAttribute('data-v') || 'list';
    var shell = document.getElementById('nt-shell');
    if (shell) {
      shell.classList.remove('nt-mob-folders', 'nt-mob-list', 'nt-mob-editor');
      shell.classList.add('nt-mob-' + mobilePane);
      // Redraw canvases if switching into editor
      if (mobilePane === 'editor') {
        Object.keys(canvasRegistry).forEach(function (k) { canvasRegistry[k].redraw(); });
      }
    } else {
      rerender();
    }
  };

  A.act.ntToggleSidebar = function () {
    var st = store();
    st.ui.sidebarOpen = !st.ui.sidebarOpen;
    persist();
    var shell = document.getElementById('nt-shell');
    if (shell) {
      shell.classList.toggle('nt-side-collapsed', !st.ui.sidebarOpen);
      var btn = shell.querySelector('[data-act="ntToggleSidebar"]');
      if (btn) btn.setAttribute('aria-pressed', st.ui.sidebarOpen ? 'true' : 'false');
      setTimeout(function () {
        Object.keys(canvasRegistry).forEach(function (k) { canvasRegistry[k].redraw(); });
      }, 40);
    }
  };

  A.act.ntNew = function () {
    flushSave();
    var st = store();
    var v = st.ui.view;
    var folderId = (v !== 'all' && v !== 'pinned' && v !== 'trash' && findFolder(v)) ? v : 'quick';
    var now = Date.now();
    var note = {
      id: uid('nt'),
      folderId: folderId,
      title: '',
      pinned: v === 'pinned',
      mode: 'mixed',
      paper: 'lined',
      blocks: [{ id: uid('blk'), type: 'text', html: '' }],
      paperStrokes: [],
      paperHeight: 1100,
      createdAt: now,
      updatedAt: now,
      deletedAt: null
    };
    st.notes.unshift(note);
    if (v === 'trash') st.ui.view = 'all';
    st.ui.activeId = note.id;
    activeCanvasKey = null;
    mobilePane = 'editor';
    persist();
    rerender(function () {
      var t = document.getElementById('nt-title');
      if (t) t.focus();
      announce('New note created');
    });
  };

  A.act.ntSearch = function (el) {
    searchQuery = el.value || '';
    var st = store(), list = filteredNotes(), cur = activeNote();
    var box = document.getElementById('nt-items');
    if (box) box.innerHTML = renderNoteListItems(list, cur ? cur.id : '', st.ui.view === 'trash');
  };

  A.act.ntSort = function (el) {
    var st = store();
    st.ui.sort = el.value;
    persist();
    rerender();
  };

  A.act.ntMoveFolder = function (el) {
    var note = activeNote();
    if (!note) return;
    note.folderId = el.value;
    note.updatedAt = Date.now();
    persist();
    rerender();
    A.toast('Moved to ' + folderName(note.folderId));
  };

  A.act.ntPin = function () {
    var note = activeNote();
    if (!note || note.deletedAt) return;
    note.pinned = !note.pinned;
    note.updatedAt = Date.now();
    persist();
    rerender(function () {
      announce(note.pinned ? 'Note pinned' : 'Note unpinned');
    });
    A.toast(note.pinned ? 'Pinned note' : 'Unpinned note');
  };

  A.act.ntDelete = function () {
    var note = activeNote();
    if (!note || note.deletedAt) return;
    flushSave();
    note.deletedAt = Date.now();
    note.pinned = false;
    var st = store();
    var list = filteredNotes();
    st.ui.activeId = list.length ? list[0].id : null;
    mobilePane = 'list';
    persist();
    rerender();
    A.toast('Moved to Recently Deleted');
  };

  A.act.ntRestore = function () {
    var note = activeNote();
    if (!note || !note.deletedAt) return;
    note.deletedAt = null;
    note.updatedAt = Date.now();
    var st = store();
    if (!findFolder(note.folderId)) note.folderId = 'quick';
    var list = filteredNotes();
    st.ui.activeId = list.length ? list[0].id : null;
    persist();
    rerender();
    A.toast('Note restored');
  };

  A.act.ntDeleteForever = function () {
    var note = activeNote();
    if (!note) return;
    var st = store();
    st.notes = st.notes.filter(function (n) { return n.id !== note.id; });
    var list = filteredNotes();
    st.ui.activeId = list.length ? list[0].id : null;
    mobilePane = 'list';
    persist();
    rerender();
    A.toast('Deleted permanently');
  };

  A.act.ntEmptyTrash = function () {
    A.modal('<h2 class="ct">Empty Recently Deleted?</h2>' +
      '<p class="muted">This permanently removes every deleted note and its sketches. It cannot be undone.</p>' +
      '<div class="btn-row"><button type="button" class="btn nt-btn-danger" data-act="ntEmptyTrashConfirm">' + I('trash') + 'Empty Trash</button>' +
      '<button type="button" class="btn btn-quiet" data-act="closeModal">Cancel</button></div>');
  };

  A.act.ntEmptyTrashConfirm = function () {
    var st = store();
    st.notes = st.notes.filter(function (n) { return !n.deletedAt; });
    st.ui.activeId = null;
    persist();
    A.act.closeModal();
    A.toast('Recently Deleted emptied');
  };

  // ---------- folders CRUD ----------
  A.act.ntFolderNew = function () {
    A.modal('<h2 class="ct">New Folder</h2>' +
      '<p class="muted">Group related notes, sketches, and checklists together.</p>' +
      '<input type="text" id="nt-fnew-in" placeholder="Folder name" maxlength="40" data-autofocus data-enter="ntFolderCreate">' +
      '<div class="btn-row"><button type="button" class="btn btn-soft" data-act="ntFolderCreate">' + I('check') + 'Create Folder</button>' +
      '<button type="button" class="btn btn-quiet" data-act="closeModal">Cancel</button></div>');
  };

  A.act.ntFolderCreate = function () {
    var inp = document.getElementById('nt-fnew-in');
    var name = inp ? inp.value.trim() : '';
    if (!name) { if (inp) inp.focus(); return; }
    var st = store();
    var f = { id: uid('fld'), name: name, builtin: false };
    st.folders.push(f);
    st.ui.view = f.id;
    st.ui.activeId = null;
    persist();
    A.act.closeModal();
    A.toast('Created "' + name + '"');
  };

  A.act.ntFolderRename = function (el, e) {
    if (e) e.stopPropagation();
    var f = findFolder(el.getAttribute('data-id'));
    if (!f || f.builtin) return;
    A.modal('<h2 class="ct">Rename Folder</h2>' +
      '<input type="text" id="nt-fren-in" value="' + esc(f.name) + '" maxlength="40" data-autofocus data-enter="ntFolderRenameSave" data-id="' + esc(f.id) + '">' +
      '<div class="btn-row"><button type="button" class="btn btn-soft" data-act="ntFolderRenameSave" data-id="' + esc(f.id) + '">' + I('check') + 'Save</button>' +
      '<button type="button" class="btn btn-quiet" data-act="closeModal">Cancel</button></div>');
  };

  A.act.ntFolderRenameSave = function (el) {
    var inp = document.getElementById('nt-fren-in');
    var id = el.getAttribute('data-id') || (inp && inp.getAttribute('data-id'));
    var f = findFolder(id);
    var name = inp ? inp.value.trim() : '';
    if (!f || !name) return;
    f.name = name;
    persist();
    A.act.closeModal();
    A.toast('Folder renamed');
  };

  A.act.ntFolderDelete = function (el, e) {
    if (e) e.stopPropagation();
    var f = findFolder(el.getAttribute('data-id'));
    if (!f || f.builtin) return;
    var st = store();
    st.notes.forEach(function (n) { if (n.folderId === f.id) n.folderId = 'quick'; });
    st.folders = st.folders.filter(function (x) { return x.id !== f.id; });
    if (st.ui.view === f.id) st.ui.view = 'all';
    persist();
    rerender();
    A.toast('Folder removed (notes moved to Quick Notes)');
  };

  // ---------- editor formatting & blocks ----------
  A.act.ntFmt = function (el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var cmd = el.getAttribute('data-cmd');
    var sel = window.getSelection && window.getSelection();
    var node = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
    var ed = node && node.closest ? node.closest('[data-blk-edit]') : null;
    if (!ed) {
      ed = document.querySelector('[data-blk-edit]');
      if (ed) ed.focus();
    }
    if (!ed) return;
    try { document.execCommand(cmd, false, null); } catch (e) { }
    ed.dispatchEvent(new Event('input', { bubbles: true }));
    updateFormatStates();
    announce(cmd + ' toggled');
  };

  A.act.ntToggleHeading = function (el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var note = activeNote();
    if (!note || note.mode !== 'mixed') return;
    var sel = window.getSelection && window.getSelection();
    var node = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
    var wrap = node && node.closest ? node.closest('[data-blk-id]') : null;
    var blkId = wrap ? wrap.getAttribute('data-blk-id') : null;
    var blk = null;
    if (blkId) blk = (note.blocks || []).filter(function (x) { return x.id === blkId && (x.type === 'text' || x.type === 'heading'); })[0];
    if (!blk) blk = (note.blocks || []).filter(function (x) { return x.type === 'text' || x.type === 'heading'; })[0];
    if (!blk) return;
    blk.type = blk.type === 'heading' ? 'text' : 'heading';
    note.updatedAt = Date.now();
    persist();
    rerender(function () {
      var target = document.querySelector('[data-blk-edit="' + blk.id + '"]');
      if (target) target.focus();
      announce(blk.type === 'heading' ? 'Heading style applied' : 'Body style applied');
    });
  };

  A.act.ntAddChecklist = function (el) {
    if (el && el.getAttribute('aria-disabled') === 'true') return;
    var note = activeNote();
    if (!note || note.deletedAt) return;
    if (note.mode === 'paper') note.mode = 'mixed';
    var itemId = uid('chk');
    var blk = { id: uid('blk'), type: 'checklist', items: [{ id: itemId, text: '', done: false }] };
    ensureBlocks(note).push(blk);
    note.updatedAt = Date.now();
    persist();
    rerender(function () {
      var inp = document.querySelector('.nt-chk-in[data-chk="' + itemId + '"]');
      if (inp) { inp.focus(); inp.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
      announce('Checklist added');
    });
  };

  A.act.ntChkToggle = function (el) {
    var note = activeNote();
    if (!note || note.deletedAt) return;
    var blkId = el.getAttribute('data-blk'), chkId = el.getAttribute('data-chk');
    var blk = (note.blocks || []).filter(function (x) { return x.id === blkId; })[0];
    if (!blk || !blk.items) return;
    for (var i = 0; i < blk.items.length; i++) {
      if (blk.items[i].id === chkId) {
        blk.items[i].done = !blk.items[i].done;
        var done = blk.items[i].done;
        el.setAttribute('aria-pressed', done ? 'true' : 'false');
        var tick = el.querySelector('.tick');
        if (tick) tick.classList.toggle('on', done);
        var row = el.closest('.nt-chk-row');
        if (row) row.classList.toggle('done', done);
        note.updatedAt = Date.now();
        persist();
        updateNoteMetaInList(note);
        announce(done ? 'Item checked' : 'Item unchecked');
        return;
      }
    }
  };

  A.act.ntChkAdd = function (el) {
    var note = activeNote();
    if (!note || note.deletedAt) return;
    var blkId = el.getAttribute('data-blk');
    var blk = (note.blocks || []).filter(function (x) { return x.id === blkId; })[0];
    if (!blk || !blk.items) return;
    var item = { id: uid('chk'), text: '', done: false };
    blk.items.push(item);
    note.updatedAt = Date.now();
    persist();
    rerender(function () {
      var inp = document.querySelector('.nt-chk-in[data-chk="' + item.id + '"]');
      if (inp) inp.focus();
    });
  };

  A.act.ntAddSketch = function (el) {
    if (el && el.getAttribute('aria-disabled') === 'true') return;
    var note = activeNote();
    if (!note || note.deletedAt) return;
    if (note.mode === 'paper') note.mode = 'mixed';
    var blk = { id: uid('blk'), type: 'sketch', paper: note.paper || 'dotted', height: 280, strokes: [] };
    ensureBlocks(note).push(blk);
    activeCanvasKey = note.id + ':' + blk.id;
    note.updatedAt = Date.now();
    persist();
    rerender(function () {
      var c = document.querySelector('canvas[data-canvas-key="' + activeCanvasKey + '"]');
      if (c) c.scrollIntoView({ behavior: 'smooth', block: 'center' });
      announce('Sketch canvas inserted');
    });
  };

  A.act.ntRemoveBlock = function (el) {
    var note = activeNote();
    if (!note || note.deletedAt) return;
    var blkId = el.getAttribute('data-blk');
    note.blocks = (note.blocks || []).filter(function (b) { return b.id !== blkId; });
    ensureBlocks(note);
    if (activeCanvasKey === note.id + ':' + blkId) activeCanvasKey = null;
    note.updatedAt = Date.now();
    persist();
    rerender();
    announce('Block removed');
  };

  A.act.ntSketchPaper = function (el) {
    var note = activeNote();
    if (!note) return;
    var blkId = el.getAttribute('data-blk');
    var blk = (note.blocks || []).filter(function (x) { return x.id === blkId; })[0];
    if (!blk) return;
    blk.paper = el.value;
    note.updatedAt = Date.now();
    persist();
    var ctrl = canvasRegistry[note.id + ':' + blkId];
    if (ctrl) ctrl.redraw();
  };

  A.act.ntSketchExtend = function (el) {
    var note = activeNote();
    if (!note) return;
    var blkId = el.getAttribute('data-blk');
    var blk = (note.blocks || []).filter(function (x) { return x.id === blkId; })[0];
    if (!blk) return;
    blk.height = Math.min(2400, (+blk.height || 260) + 220);
    note.updatedAt = Date.now();
    persist();
    var key = note.id + ':' + blkId;
    var ctrl = canvasRegistry[key];
    if (ctrl && ctrl.canvas && ctrl.canvas.parentElement) {
      ctrl.canvas.parentElement.style.height = blk.height + 'px';
      ctrl.redraw();
    }
    announce('Sketch height extended');
  };

  A.act.ntSketchPng = function (el) {
    var note = activeNote();
    if (!note) return;
    var key = note.id + ':' + el.getAttribute('data-blk');
    if (canvasRegistry[key]) {
      canvasRegistry[key].exportPng(C.slug(note.title || 'sketch') + '-sketch.png');
      A.toast('Sketch exported as PNG');
    }
  };

  // ---------- paper mode ----------
  A.act.ntMode = function () {
    var note = activeNote();
    if (!note || note.deletedAt) return;
    flushSave();
    note.mode = note.mode === 'paper' ? 'mixed' : 'paper';
    if (note.mode === 'paper') {
      activeCanvasKey = note.id + ':paper';
      if (!Array.isArray(note.paperStrokes)) note.paperStrokes = [];
      if (!note.paperHeight) note.paperHeight = 1100;
    } else {
      activeCanvasKey = null;
    }
    note.updatedAt = Date.now();
    persist();
    rerender(function () {
      announce(note.mode === 'paper' ? 'Full-page paper mode enabled' : 'Mixed block mode enabled');
    });
  };

  A.act.ntPaper = function (el) {
    var note = activeNote();
    if (!note) return;
    note.paper = el.getAttribute('data-v');
    note.updatedAt = Date.now();
    persist();
    var ctrl = canvasRegistry[note.id + ':paper'];
    if (ctrl) ctrl.redraw();
    document.querySelectorAll('[data-act="ntPaper"]').forEach(function (b) {
      var on = b.getAttribute('data-v') === note.paper;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    announce('Paper template set to ' + note.paper);
  };

  A.act.ntPaperExtend = function () {
    var note = activeNote();
    if (!note) return;
    note.paperHeight = Math.min(4800, (+note.paperHeight || 1100) + 420);
    note.updatedAt = Date.now();
    persist();
    var ctrl = canvasRegistry[note.id + ':paper'];
    if (ctrl && ctrl.canvas && ctrl.canvas.parentElement) {
      ctrl.canvas.parentElement.style.height = note.paperHeight + 'px';
      ctrl.redraw();
    }
    A.toast('Added more paper space');
  };

  // ---------- drawing dock actions ----------
  A.act.ntTool = function (el) {
    activeTool = el.getAttribute('data-v') || 'pen';
    syncDockState();
    announce('Tool set to ' + activeTool);
  };

  A.act.ntColor = function (el) {
    activeColor = el.getAttribute('data-v');
    if (activeTool === 'eraser') activeTool = 'pen';
    syncDockState();
  };

  A.act.ntSize = function (el) {
    activeSize = +el.getAttribute('data-v') || 4;
    syncDockState();
  };

  A.act.ntPalm = function () {
    var st = store();
    st.ui.palmReject = !palmRejectOn();
    persist();
    Object.keys(canvasRegistry).forEach(function (k) { canvasRegistry[k].updatePalm(); });
    syncDockState();
    var on = palmRejectOn();
    announce(on ? 'Pencil only palm rejection on' : 'Pencil and finger drawing enabled');
    A.toast(on ? 'Palm rejection ON (Apple Pencil + mouse)' : 'Finger + Pencil drawing ON');
  };

  A.act.ntUndo = function () {
    if (!activeCanvasKey) return;
    var h = getHistory(activeCanvasKey);
    var target = getCanvasTarget(activeCanvasKey);
    if (!h.undo.length || !target) return;
    h.redo.push(JSON.stringify(target.getStrokes()));
    target.setStrokes(JSON.parse(h.undo.pop()));
    persist();
    if (canvasRegistry[activeCanvasKey]) canvasRegistry[activeCanvasKey].redraw();
    syncDockState();
    announce('Undone');
  };

  A.act.ntRedo = function () {
    if (!activeCanvasKey) return;
    var h = getHistory(activeCanvasKey);
    var target = getCanvasTarget(activeCanvasKey);
    if (!h.redo.length || !target) return;
    h.undo.push(JSON.stringify(target.getStrokes()));
    target.setStrokes(JSON.parse(h.redo.pop()));
    persist();
    if (canvasRegistry[activeCanvasKey]) canvasRegistry[activeCanvasKey].redraw();
    syncDockState();
    announce('Redone');
  };

  A.act.ntClearCanvas = function () {
    if (!activeCanvasKey) return;
    var target = getCanvasTarget(activeCanvasKey);
    if (!target || !target.getStrokes().length) return;
    pushHistory(activeCanvasKey, cloneStrokes(target.getStrokes()));
    target.setStrokes([]);
    persist();
    if (canvasRegistry[activeCanvasKey]) canvasRegistry[activeCanvasKey].redraw();
    syncDockState();
    updateNoteMetaInList(target.note);
    A.toast('Canvas cleared (Undo available)');
  };

  // ---------- export & print ----------
  A.act.ntExportPng = function () {
    var note = activeNote();
    if (!note) return;
    flushSave();
    if (note.mode === 'paper' && canvasRegistry[note.id + ':paper']) {
      canvasRegistry[note.id + ':paper'].exportPng(C.slug(note.title || 'note') + '-paper.png');
    } else {
      exportMixedNotePng(note);
    }
    A.toast('Exported PNG');
  };

  A.act.ntPrint = function () {
    var note = activeNote();
    if (!note) return;
    flushSave();
    Object.keys(canvasRegistry).forEach(function (k) { canvasRegistry[k].redraw(); });
    document.body.setAttribute('data-nt-print', '1');
    setTimeout(function () {
      window.print();
      setTimeout(function () { document.body.removeAttribute('data-nt-print'); }, 1200);
    }, 60);
  };

  // ---------- theme switcher (used in standalone top bar) ----------
  A.act.ntTheme = function (el) {
    var t = el.getAttribute('data-t');
    if (!PALETTES[t] || t === th()) return;
    activeColor = null; // reset to new theme's signature ink
    C.store.obj('settings').theme = t;
    persist();
    if (A.P) A.P.theme = t;
    document.documentElement.setAttribute('data-theme', t);
    try {
      var u = new URL(location.href);
      if (u.searchParams.has('theme')) { u.searchParams.delete('theme'); history.replaceState(null, '', u.toString()); }
    } catch (e) { }
    rerender();
    A.toast({ meadow: 'Meadow theme', blush: 'Blush theme', summit: 'Summit theme', pastel: 'Pastel Cloud theme', stationery: 'Pastel Diary theme' }[t]);
  };

  // ---------- standalone mode (notes.html) ----------
  function renderStandaloneTopbar() {
    var curT = th();
    var pills = [['meadow', 'Meadow'], ['blush', 'Blush'], ['summit', 'Summit'], ['pastel', 'Pastel'], ['stationery', 'Diary']].map(function (x) {
      var on = curT === x[0];
      return '<button type="button" class="nt-tpill' + (on ? ' on' : '') + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" data-act="ntTheme" data-t="' + x[0] + '">' + x[1] + '</button>';
    }).join('');
    var owner = A.P && !A.P.demo && A.P.name ? ' · ' + esc(A.P.name) : '';
    var syncInner = (window.CloudSync && typeof CloudSync.pillHtml === 'function') ? CloudSync.pillHtml('compact') : '';
    return '<header class="nt-topbar">' +
      '<div class="nt-tb-brand">' + I('notes') + '<span>Notes</span><small>' + owner + '</small></div>' +
      '<div class="nt-tb-themes" role="radiogroup" aria-label="Theme">' + pills + '</div>' +
      '<div class="nt-tb-r" style="display:flex;align-items:center;gap:8px">' +
        '<div class="nt-sync-slot" data-sync-pill="compact">' + syncInner + '</div>' +
        '<a class="nt-open-planner" href="index.html"><span>Open Planner</span>' + I('right') + '</a>' +
      '</div>' +
    '</header>';
  }

  function renderStandalone() {
    var app = document.getElementById('app');
    if (!app) return;
    var main = document.getElementById('main');
    var topbar = document.getElementById('nt-topbar-slot');
    if (!main || !topbar) {
      app.innerHTML =
        '<div id="nt-topbar-slot">' + renderStandaloneTopbar() + '</div>' +
        '<main class="nt-standalone-main" id="main" tabindex="-1"></main>' +
        '<div class="modal" id="modal"></div><div class="toast" id="toast" role="status"></div>';
      main = document.getElementById('main');
      topbar = document.getElementById('nt-topbar-slot');
    } else {
      topbar.innerHTML = renderStandaloneTopbar();
    }
    main.innerHTML = '<div class="view view-notes again nt-standalone-view">' + renderNotesApp() + '</div>';
    afterRender(main);
  }

  function bindStandaloneEvents() {
    if (standaloneBound) return;
    standaloneBound = true;
    document.addEventListener('click', function (e) {
      var m = document.getElementById('modal');
      if (m && e.target === m) { A.act.closeModal(); return; }
      var el = e.target.closest('[data-act]');
      if (el && A.act[el.getAttribute('data-act')]) {
        e.preventDefault();
        A.act[el.getAttribute('data-act')](el, e);
      }
    });
    document.addEventListener('change', function (e) {
      var el = e.target.closest('[data-in]');
      if (el && A.act[el.getAttribute('data-in')]) A.act[el.getAttribute('data-in')](el, e);
    });
    document.addEventListener('input', function (e) {
      var el = e.target.closest('[data-live]');
      if (el && A.act[el.getAttribute('data-live')]) A.act[el.getAttribute('data-live')](el, e);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var m = document.getElementById('modal');
        if (m && m.classList.contains('open')) A.act.closeModal();
      }
      if (e.key === 'Enter' && !isComposing(e) && e.target && e.target.matches && e.target.matches('[data-enter]')) {
        e.preventDefault();
        var a = A.act[e.target.getAttribute('data-enter')];
        if (a) a(e.target, e);
      }
    });
  }

  A.renderNotesStandalone = renderStandalone;

  A.startNotesStandalone = function (raw, problems) {
    var P = A.P = C.normalize(raw);
    C.store.open(P.demo ? 'yyp.demo' : 'yyp.mine');
    A.save = function () { C.store.save(); };
    A.render = renderStandalone;
    A.problems = problems || [];
    var st = C.store.state.settings || {};
    var theme = C.query.get('theme') || st.theme || P.theme;
    P.theme = PALETTES[theme] ? theme : 'meadow';
    document.documentElement.setAttribute('data-theme', P.theme);
    document.documentElement.classList.toggle('custom', !!P.custom_colors);
    document.documentElement.classList.add('nt-standalone-root');
    document.title = 'Notes | ' + C.PRODUCT_NAME;
    bindStandaloneEvents();
    renderStandalone();
    if (window.CloudSync) CloudSync.init();
    document.documentElement.classList.add('ready');
  };

  // ---------- integrated planner screen registration ----------
  if (!window.__NOTES_STANDALONE) {
    A.screen('notes', {
      nav: 'Notes',
      title: 'Notes',
      icon: 'notes',
      group: 'day',
      rank: 3,
      when: function (P) { return !!(P && P.mod && P.mod.notes); },
      render: function () { return renderNotesApp(); },
      after: function (main) { afterRender(main); }
    });
  }
})();
