/* TaskPro frontend core: utilities, router, auth pages, user pages. */
(function () {
  'use strict';

  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }

  var S = { user: null, config: {}, loaded: false, flash: null };
  var TP = { routes: [], state: S, $: $, $$: $$, esc: esc };
  window.TP = TP;

  /* ---------- icons ---------- */
  var ICONS = {
    wallet: '<path d="M20 12V8H6a2 2 0 0 1 0-4h12v4"/><path d="M4 6v12a2 2 0 0 0 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4z"/>',
    grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>',
    tasks: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    mail: '<path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><polyline points="22,6 12,13 2,6"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    phone: '<rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    play: '<polygon points="5 3 19 12 5 21 5 3"/>',
    send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    menu: '<line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    sun: '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>',
    moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
    inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m5 0V4a2 2 0 0 1 2-2h0a2 2 0 0 1 2 2v2"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    arrowR: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
    arrowL: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
    alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
    award: '<circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/>',
    trend: '<polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
    ban: '<circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>',
    list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
    zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>'
  };
  function ic(name, cls) {
    return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }
  TP.ic = ic;

  /* ---------- formatting ---------- */
  function fmt(ts) {
    if (!ts) return '-';
    return new Date(ts * 1000).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function fmtDate(ts) {
    if (!ts) return '-';
    return new Date(ts * 1000).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
  }
  function ago(ts) {
    if (!ts) return 'never';
    var d = Math.max(0, Math.floor(Date.now() / 1000) - ts);
    if (d < 60) return 'just now';
    if (d < 3600) return Math.floor(d / 60) + ' min ago';
    if (d < 86400) return Math.floor(d / 3600) + ' h ago';
    if (d < 86400 * 30) return Math.floor(d / 86400) + ' d ago';
    return fmtDate(ts);
  }
  function initials(name) {
    var p = String(name || '?').trim().split(/\s+/);
    return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  function debounce(fn, ms) {
    var t;
    return function () { var a = arguments, self = this; clearTimeout(t); t = setTimeout(function () { fn.apply(self, a); }, ms); };
  }
  Object.assign(TP, { fmt: fmt, fmtDate: fmtDate, ago: ago, initials: initials, debounce: debounce });

  /* ---------- API ---------- */
  function api(method, path, body) {
    var opt = { method: method, headers: { 'X-Requested-With': 'TaskPro' }, credentials: 'same-origin' };
    if (body !== undefined) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
    return fetch(path, opt).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          if (res.status === 401 && data.code === 'auth_required' && S.user) {
            S.user = null;
            toast('Your session has expired. Please log in again.', 'error');
            go('/login');
          }
          var err = Object.assign({}, data, { status: res.status, message: data.error || 'Request failed.' });
          throw err;
        }
        return data;
      });
    }, function () {
      throw { status: 0, message: 'Cannot reach the server. Check your connection and try again.' };
    });
  }
  TP.api = api;

  /* ---------- toasts, modal, confirm ---------- */
  function toast(msg, type) {
    type = type || 'success';
    var box = $('#toasts');
    var el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = ic(type === 'error' ? 'alert' : type === 'info' ? 'zap' : 'check') + '<span>' + esc(msg) + '</span><button class="tx" aria-label="Dismiss">' + ic('x') + '</button>';
    box.appendChild(el);
    var kill = function () { el.classList.add('out'); setTimeout(function () { el.remove(); }, 250); };
    $('.tx', el).addEventListener('click', kill);
    setTimeout(kill, type === 'error' ? 6500 : 4200);
  }
  TP.toast = toast;

  function modal(opts) {
    var ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = '<div class="modal ' + (opts.wide ? 'wide' : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(opts.title) + '">' +
      '<div class="mhead"><h3>' + esc(opts.title) + '</h3><button class="icon-btn mclose" aria-label="Close">' + ic('x') + '</button></div>' +
      '<div class="mbody">' + opts.body + '</div></div>';
    document.body.appendChild(ov);
    document.body.classList.add('noscroll');
    var prev = document.activeElement;
    var api_ = {
      el: ov.firstChild,
      close: function () {
        document.removeEventListener('keydown', onKey);
        ov.remove();
        if (!$('.overlay')) document.body.classList.remove('noscroll');
        if (prev && prev.focus) prev.focus();
        if (opts.onClose) opts.onClose();
      }
    };
    function onKey(e) { if (e.key === 'Escape') api_.close(); }
    document.addEventListener('keydown', onKey);
    $('.mclose', ov).addEventListener('click', api_.close);
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) api_.close(); });
    var first = $('input,textarea,select,button.primary', ov.firstChild);
    if (first) setTimeout(function () { first.focus(); }, 30);
    return api_;
  }
  TP.modal = modal;

  function confirmBox(title, message, okLabel, danger) {
    return new Promise(function (resolve) {
      var done = false;
      var m = modal({
        title: title,
        body: '<p class="muted">' + esc(message) + '</p><div class="mfoot"><button class="btn" data-no>Cancel</button><button class="btn ' + (danger ? 'danger' : 'primary') + '" data-yes>' + esc(okLabel || 'Confirm') + '</button></div>',
        onClose: function () { if (!done) { done = true; resolve(false); } }
      });
      $('[data-no]', m.el).addEventListener('click', function () { m.close(); });
      $('[data-yes]', m.el).addEventListener('click', function () { done = true; m.close(); resolve(true); });
    });
  }
  TP.confirmBox = confirmBox;

  /* ---------- forms ---------- */
  function fld(o) {
    var type = o.type || 'text', pw = type === 'password';
    return '<div class="field"><label for="f_' + o.name + '">' + esc(o.label) + '</label><div class="inp">' + (o.icon ? ic(o.icon) : '') +
      '<input id="f_' + o.name + '" name="' + o.name + '" type="' + type + '" placeholder="' + esc(o.ph || '') + '" autocomplete="' + (o.auto || 'off') + '" value="' + esc(o.value || '') + '"' +
      (o.max ? ' maxlength="' + o.max + '"' : '') + (o.attrs ? ' ' + o.attrs : '') + '>' +
      (pw ? '<button type="button" class="eye" data-eye aria-label="Show password">' + ic('eye') + '</button>' : '') + '</div>' +
      (o.hint ? '<small class="hint">' + o.hint + '</small>' : '') + '<div class="ferr" data-err="' + o.name + '"></div></div>';
  }
  TP.fld = fld;
  function submitBtn(label, cls) {
    return '<button class="btn ' + (cls || 'primary block') + '" type="submit"><span class="spin"></span><span class="lbl">' + esc(label) + '</span></button>';
  }
  TP.submitBtn = submitBtn;

  function clearErrors(form) {
    $$('.ferr', form).forEach(function (e) { e.textContent = ''; });
    $$('.field.bad', form).forEach(function (e) { e.classList.remove('bad'); });
    var box = $('[data-formerr]', form);
    if (box) { box.hidden = true; box.innerHTML = ''; }
  }
  function showErr(form, err) {
    var f = err.fields || {};
    Object.keys(f).forEach(function (k) {
      if (!f[k]) return;
      var el = $('[data-err="' + k + '"]', form);
      if (el) { el.textContent = f[k]; var fl = el.closest('.field'); if (fl) fl.classList.add('bad'); }
    });
    var box = $('[data-formerr]', form);
    if (box) { box.textContent = err.message || 'Something went wrong.'; box.hidden = false; }
    else toast(err.message || 'Something went wrong.', 'error');
  }
  function bindForm(form, fn) {
    if (!form) return;
    $$('[data-eye]', form).forEach(function (b) {
      b.addEventListener('click', function () {
        var inp = $('input', b.parentNode);
        var show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        b.innerHTML = ic(show ? 'eyeoff' : 'eye');
        b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      });
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = $('button[type=submit]', form);
      if (btn.disabled) return;
      clearErrors(form);
      btn.classList.add('busy');
      btn.disabled = true;
      var data = {};
      $$('input,textarea,select', form).forEach(function (el) {
        if (!el.name) return;
        data[el.name] = el.type === 'checkbox' ? el.checked : el.value;
      });
      Promise.resolve().then(function () { return fn(data, form); }).catch(function (err) {
        showErr(form, err || {});
      }).then(function () {
        btn.classList.remove('busy');
        btn.disabled = false;
      });
    });
  }
  Object.assign(TP, { bindForm: bindForm, showErr: showErr, clearErrors: clearErrors });

  /* ---------- small components ---------- */
  var STATUS = {
    locked: ['Locked', 'lock'], available: ['Available', 'zap'], in_progress: ['In Progress', 'clock'], completed: ['Completed', 'check'],
    pending: ['Pending', 'clock'], approved: ['Approved', 'check'], rejected: ['Rejected', 'x']
  };
  function badge(st) {
    var s = STATUS[st] || [st, 'list'];
    return '<span class="badge ' + esc(st) + '">' + ic(s[1]) + s[0] + '</span>';
  }
  function loader() { return '<div class="loader"><div class="ring"></div></div>'; }
  function emptyState(icon, title, msg) {
    return '<div class="empty">' + ic(icon) + '<h4>' + esc(title) + '</h4><p>' + esc(msg || '') + '</p></div>';
  }
  function ring(pct, size) {
    var r = 52, c = 2 * Math.PI * r, off = c * (1 - Math.min(100, Math.max(0, pct)) / 100);
    return '<div class="pring" style="width:' + size + 'px;height:' + size + 'px"><svg viewBox="0 0 120 120"><circle class="bg" cx="60" cy="60" r="' + r + '"/><circle class="fg" cx="60" cy="60" r="' + r +
      '" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + c.toFixed(1) + '" data-off="' + off.toFixed(1) + '"/></svg><div class="pval"><b data-count="' + pct + '" data-dec="' + (pct % 1 ? 1 : 0) + '" data-suffix="%">0%</b></div></div>';
  }
  function pager(meta, el, onPage) {
    if (!meta || meta.pages <= 1) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="pager"><button class="btn sm" data-p="' + (meta.page - 1) + '" ' + (meta.page <= 1 ? 'disabled' : '') + '>' + ic('arrowL') + 'Prev</button><span>Page ' + meta.page + ' of ' + meta.pages + ' &middot; ' + meta.total + ' total</span><button class="btn sm" data-p="' + (meta.page + 1) + '" ' + (meta.page >= meta.pages ? 'disabled' : '') + '>Next' + ic('arrowR') + '</button></div>';
    $$('[data-p]', el).forEach(function (b) { b.addEventListener('click', function () { onPage(parseInt(b.getAttribute('data-p'), 10)); }); });
  }
  function animate(root) {
    $$('[data-count]', root).forEach(function (el) {
      var target = parseFloat(el.getAttribute('data-count')) || 0, dec = parseInt(el.getAttribute('data-dec') || '0', 10), suf = el.getAttribute('data-suffix') || '';
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = target.toFixed(dec) + suf; return; }
      var start = null;
      function step(ts) {
        if (start === null) start = ts;
        var p = Math.min(1, (ts - start) / 800), e = 1 - Math.pow(1 - p, 3);
        el.textContent = (target * e).toFixed(dec) + suf;
        if (p < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
    $$('.pring .fg', root).forEach(function (c) { requestAnimationFrame(function () { requestAnimationFrame(function () { c.style.strokeDashoffset = c.getAttribute('data-off'); }); }); });
    $$('.bar > i[data-w]', root).forEach(function (b) { requestAnimationFrame(function () { b.style.width = b.getAttribute('data-w') + '%'; }); });
  }
  Object.assign(TP, { badge: badge, loader: loader, emptyState: emptyState, ring: ring, pager: pager, animate: animate });

  /* ---------- theme ---------- */
  function getTheme() {
    var t = null;
    try { t = localStorage.getItem('taskpro-theme'); } catch (e) { /* ignore */ }
    return t || (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  }
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    var m = $('meta[name=theme-color]');
    if (m) m.setAttribute('content', t === 'dark' ? '#0b1530' : '#2563eb');
    $$('[data-theme-btn]').forEach(function (b) { b.innerHTML = ic(t === 'dark' ? 'sun' : 'moon'); b.setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'); });
  }
  function toggleTheme() {
    var t = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('taskpro-theme', t); } catch (e) { /* ignore */ }
    applyTheme(t);
  }
  function bindThemeBtns(root) { $$('[data-theme-btn]', root).forEach(function (b) { b.addEventListener('click', toggleTheme); }); applyTheme(document.documentElement.getAttribute('data-theme') || 'light'); }

  /* ---------- router ---------- */
  var rt = 0;
  function parseHash() {
    var h = location.hash.replace(/^#/, '') || '/';
    var i = h.indexOf('?');
    return { path: i < 0 ? h : h.slice(0, i), query: new URLSearchParams(i < 0 ? '' : h.slice(i + 1)) };
  }
  function go(p) { if (location.hash === '#' + p) render(); else location.hash = p; }
  TP.go = go;
  function home() { return S.user ? (S.user.role === 'admin' ? '/admin' : '/dashboard') : '/login'; }
  TP.route = function (re, access, fn) { TP.routes.push({ re: re, access: access, fn: fn }); };

  function boot() {
    return Promise.all([
      api('GET', '/api/config').catch(function () { return {}; }),
      api('GET', '/api/auth/me').then(function (d) { return d.user; })
    ]).then(function (r) { S.config = r[0]; S.user = r[1]; S.loaded = true; });
  }

  function errorView(e, retry) {
    var main = $('#main');
    var html = '<div class="card center-card">' + ic('alert', 'big') + '<h3>' + (e.status === 403 ? 'Access denied' : 'Something went wrong') + '</h3><p class="muted">' + esc(e.message || 'Unexpected error.') +
      '</p><div class="row gap center"><a class="btn" href="#/">Go home</a><button class="btn primary" data-retry>Try again</button></div></div>';
    if (main) main.innerHTML = html; else $('#app').innerHTML = '<div class="boot">' + html + '</div>';
    var b = $('[data-retry]');
    if (b) b.addEventListener('click', function () { render(); });
  }

  function render() {
    var t = ++rt;
    var go1 = S.loaded ? Promise.resolve() : boot();
    return go1.then(function () {
      if (t !== rt) return;
      var p = parseHash(), r = null, m = null;
      for (var i = 0; i < TP.routes.length; i++) { m = p.path.match(TP.routes[i].re); if (m) { r = TP.routes[i]; break; } }
      var u = S.user;
      if (!r) { return go(home()); }
      if (r.access === 'public' && u) return go(home());
      if ((r.access === 'user' || r.access === 'admin' || r.access === 'member') && !u) return go('/login');
      if (r.access === 'admin' && u.role !== 'admin') return go('/dashboard');
      if (r.access === 'user' && u.role === 'admin') return go('/admin');
      window.scrollTo(0, 0);
      return Promise.resolve(r.fn({ m: m, query: p.query, stale: function () { return t !== rt; } })).catch(function (e) {
        if (t === rt && !(e && e.status === 401)) errorView(e || {});
      });
    }).catch(function (e) { if (t === rt) errorView(e || {}); });
  }

  /* ---------- shell (sidebar layout) ---------- */
  var NAV = {
    user: [['dashboard', '/dashboard', 'grid', 'Dashboard'], ['tasks', '/tasks', 'tasks', 'My Tasks'], ['earn', '/earn', 'zap', 'Earn Money'], ['wallet', '/wallet', 'wallet', 'My Wallet'], ['profile', '/profile', 'user', 'My Profile']],
    admin: [['overview', '/admin', 'grid', 'Overview'], ['users', '/admin/users', 'users', 'Users'], ['atasks', '/admin/tasks', 'tasks', 'Manage Tasks'],
      ['subs', '/admin/submissions', 'inbox', 'Submissions'],
      ['aearn', '/admin/earn', 'zap', 'Earn Tasks'], ['areviews', '/admin/earn-reviews', 'inbox', 'Earn Reviews'], ['apay', '/admin/payouts', 'wallet', 'Payouts & Profit'], ['activity', '/admin/activity', 'activity', 'Activity'], ['profile', '/profile', 'user', 'My Account']]
  };
  function shellHTML() {
    var u = S.user, nav = NAV[u.role === 'admin' ? 'admin' : 'user'];
    return '<div class="shell"><div class="scrim" data-scrim></div>' +
      '<aside class="side" id="side"><a class="brand" href="#/">' + brandMark() + '<span>TaskPro</span>' + (u.role === 'admin' ? '<em>Admin</em>' : '') + '</a>' +
      '<nav class="nav" aria-label="Main">' + nav.map(function (n) { return '<a href="#' + n[1] + '" data-k="' + n[0] + '">' + ic(n[2]) + '<span>' + n[3] + '</span></a>'; }).join('') + '</nav>' +
      '<div class="side-foot"><a class="me" href="#/profile"><span class="avatar">' + esc(initials(u.name)) + '</span><span class="meinfo"><b id="sideName">' + esc(u.name) + '</b><small>' + (u.role === 'admin' ? 'Administrator' : 'Member') + '</small></span></a>' +
      '<button class="btn ghost block" data-logout>' + ic('logout') + 'Logout</button></div></aside>' +
      '<div class="content"><header class="top"><button class="icon-btn menu-btn" data-menu aria-label="Open menu">' + ic('menu') + '</button><h1 id="pgtitle"></h1><div class="grow"></div>' +
      '<button class="icon-btn" data-theme-btn></button><button class="icon-btn" data-logout aria-label="Logout" title="Logout">' + ic('logout') + '</button></header>' +
      '<main id="main" class="main"></main></div></div>';
  }
  function brandMark() { return '<span class="logo"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M9 16.5l4.5 4.5L23 11" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>'; }
  TP.brandMark = brandMark;

  function closeNav() { var s = $('.shell'); if (s) s.classList.remove('open'); }
  function logout() {
    api('POST', '/api/auth/logout', {}).catch(function () { }).then(function () {
      S.user = null;
      S.flash = { type: 'success', msg: 'You have been logged out.' };
      $('#app').dataset.role = '';
      go('/login');
    });
  }
  function shell(active, title) {
    var app = $('#app'), role = S.user.role;
    if (!$('.shell', app) || app.dataset.role !== role) {
      app.innerHTML = shellHTML();
      app.dataset.role = role;
      $$('[data-logout]', app).forEach(function (b) { b.addEventListener('click', logout); });
      $('[data-menu]', app).addEventListener('click', function () { $('.shell').classList.add('open'); });
      $('[data-scrim]', app).addEventListener('click', closeNav);
      // Clicking the link of the page you are already on refreshes it (hash does not change).
      $('.nav', app).addEventListener('click', function (e) {
        var a = e.target.closest('a');
        if (a && a.getAttribute('href') === location.hash) { e.preventDefault(); closeNav(); render(); }
      });
      bindThemeBtns(app);
    }
    $$('.nav a', app).forEach(function (a) { a.classList.toggle('active', a.getAttribute('data-k') === active); });
    $('#pgtitle').textContent = title;
    document.title = title + ' - TaskPro';
    closeNav();
    // Fresh <main> per page so delegated listeners from earlier pages never pile up.
    var old = $('#main'), main = document.createElement('main');
    main.id = 'main';
    main.className = 'main';
    main.innerHTML = loader();
    old.replaceWith(main);
    return main;
  }
  TP.shell = shell;

  /* ---------- auth layout & pages ---------- */
  function authLayout(inner) {
    var app = $('#app');
    app.dataset.role = '';
    app.innerHTML = '<div class="auth"><aside class="auth-art"><a class="brand" href="#/login">' + brandMark() + '<span>TaskPro</span></a>' +
      '<div class="art-copy"><h2>Finish 100 guided tasks.<br>Build habits that last.</h2><p>Work through a structured path, one approved task at a time, and watch your progress grow.</p>' +
      '<ul class="feats"><li>' + ic('tasks') + 'Ordered tasks that unlock as you succeed</li><li>' + ic('shield') + 'Every submission reviewed by an administrator</li><li>' + ic('trend') + 'Live progress tracking on your dashboard</li></ul></div>' +
      '<div class="art-orb o1"></div><div class="art-orb o2"></div></aside>' +
      '<main class="auth-main"><button class="icon-btn theme-float" data-theme-btn></button><div class="auth-card">' + inner + '</div></main></div>';
    bindThemeBtns(app);
    return $('.auth-card', app);
  }
  function devNote() {
    return S.config.dev_mailbox ? '<div class="note info">' + ic('mail') + '<span><b>Development mode:</b> no email server is set up, so emails open in the <a href="/dev/mailbox" target="_blank" rel="noopener">local dev mailbox</a>.</span></div>' : '';
  }
  function takeFlash() {
    var f = S.flash; S.flash = null;
    return f ? '<div class="note ' + (f.type === 'error' ? 'err' : 'ok') + '">' + ic(f.type === 'error' ? 'alert' : 'check') + '<span>' + esc(f.msg) + '</span></div>' : '';
  }

  function pgLogin() {
    document.title = 'Login - TaskPro';
    var card = authLayout('<h2>Welcome back</h2><p class="muted">Log in to continue your tasks.</p>' + takeFlash() +
      '<form id="lf" novalidate><div class="alert-box" data-formerr hidden></div>' +
      fld({ name: 'email', label: 'Email address', type: 'email', ph: 'you@example.com', auto: 'email', icon: 'mail' }) +
      fld({ name: 'password', label: 'Password', type: 'password', ph: 'Your password', auto: 'current-password', icon: 'lock' }) +
      '<div class="row between wrap"><label class="check"><input type="checkbox" name="remember"><span>Remember me</span></label><a href="#/forgot">Forgot password?</a></div>' +
      submitBtn('Login') + '</form>' +
      '<p class="switch">New to TaskPro? <a href="#/register">Create new account</a></p>' + devNote());
    bindForm($('#lf', card), function (d, form) {
      return api('POST', '/api/auth/login', { email: d.email, password: d.password, remember: d.remember }).then(function (r) {
        S.user = r.user;
        toast('Welcome back, ' + r.user.name.split(' ')[0] + '!');
        go(r.redirect === '/admin' ? '/admin' : '/dashboard');
      }, function (err) {
        if (err.code === 'unverified') {
          showErr(form, err);
          var box = $('[data-formerr]', form);
          box.innerHTML = esc(err.message) + ' <button type="button" class="linkbtn" data-resend>Resend verification email</button>';
          $('[data-resend]', box).addEventListener('click', function () {
            api('POST', '/api/auth/resend-verification', { email: d.email }).then(function (r) { toast(r.message, 'info'); }, function (e) { toast(e.message, 'error'); });
          });
          return;
        }
        throw err;
      });
    });
  }

  function pgRegister() {
    document.title = 'Create account - TaskPro';
    var card = authLayout('<h2>Create your account</h2><p class="muted">Join TaskPro and start with Task 1.</p>' +
      '<form id="rf" novalidate><div class="alert-box" data-formerr hidden></div>' +
      fld({ name: 'name', label: 'Full name', ph: 'Ayesha Khan', auto: 'name', icon: 'user', max: 60 }) +
      fld({ name: 'email', label: 'Email address', type: 'email', ph: 'you@example.com', auto: 'email', icon: 'mail' }) +
      fld({ name: 'phone', label: 'Mobile number', type: 'tel', ph: '+92 300 1234567', auto: 'tel', icon: 'phone', max: 24 }) +
      fld({ name: 'password', label: 'Password', type: 'password', ph: 'At least 8 characters', auto: 'new-password', icon: 'lock', hint: '8+ characters with letters and numbers.' }) +
      '<div class="meter" id="meter"><i></i></div>' +
      fld({ name: 'confirm', label: 'Confirm password', type: 'password', ph: 'Repeat password', auto: 'new-password', icon: 'lock' }) +
      submitBtn('Register') + '</form><p class="switch">Already have an account? <a href="#/login">Login</a></p>' + devNote());
    $('#f_password', card).addEventListener('input', function (e) {
      var v = e.target.value, sc = 0;
      if (v.length >= 8) sc++; if (/[A-Z]/.test(v) && /[a-z]/.test(v)) sc++; if (/\d/.test(v)) sc++; if (/[^A-Za-z0-9]/.test(v) || v.length >= 12) sc++;
      var m = $('#meter', card); m.dataset.s = v ? sc : 0; $('i', m).style.width = (sc * 25) + '%';
    });
    bindForm($('#rf', card), function (d) {
      return api('POST', '/api/auth/register', { name: d.name, email: d.email, phone: d.phone, password: d.password, confirm: d.confirm }).then(function (r) {
        S.flash = { type: 'success', msg: r.message };
        toast('Account created. Please log in.');
        go('/login');
      });
    });
  }

  function pgForgot() {
    document.title = 'Forgot password - TaskPro';
    var card = authLayout('<h2>Forgot password?</h2><p class="muted">Enter your registered email and we will send you a reset link.</p>' +
      '<form id="ff" novalidate><div class="alert-box" data-formerr hidden></div>' +
      fld({ name: 'email', label: 'Registered email', type: 'email', ph: 'you@example.com', auto: 'email', icon: 'mail' }) +
      submitBtn('Send reset link') + '</form><p class="switch"><a href="#/login">' + ic('arrowL') + ' Back to login</a></p>' + devNote());
    bindForm($('#ff', card), function (d) {
      return api('POST', '/api/auth/forgot', { email: d.email }).then(function (r) {
        card.innerHTML = '<div class="result ok">' + ic('mail', 'big') + '<h2>Check your email</h2><p class="muted">' + esc(r.message) + '</p>' + devNote() +
          '<a class="btn primary block" href="#/login">Back to login</a></div>';
      });
    });
  }

  function pgReset(c) {
    document.title = 'Reset password - TaskPro';
    var token = c.query.get('token') || '';
    var card = authLayout('<div class="result">' + loader() + '<p class="muted">Checking your reset link...</p></div>');
    var bad = function (msg) {
      card.innerHTML = '<div class="result bad">' + ic('alert', 'big') + '<h2>Link not valid</h2><p class="muted">' + esc(msg) + '</p><a class="btn primary block" href="#/forgot">Request a new link</a></div>';
    };
    if (!token) return bad('This password reset link is invalid or has expired.');
    return api('POST', '/api/auth/reset-check', { token: token }).then(function () {
      if (c.stale()) return;
      card.innerHTML = '<h2>Set a new password</h2><p class="muted">Choose a strong password you have not used before.</p>' +
        '<form id="pf" novalidate><div class="alert-box" data-formerr hidden></div>' +
        fld({ name: 'password', label: 'New password', type: 'password', ph: 'At least 8 characters', auto: 'new-password', icon: 'lock', hint: '8+ characters with letters and numbers.' }) +
        fld({ name: 'confirm', label: 'Confirm new password', type: 'password', ph: 'Repeat password', auto: 'new-password', icon: 'lock' }) +
        submitBtn('Reset password') + '</form>';
      bindForm($('#pf', card), function (d) {
        return api('POST', '/api/auth/reset', { token: token, password: d.password, confirm: d.confirm }).then(function (r) {
          card.innerHTML = '<div class="result ok">' + ic('check', 'big') + '<h2>Password updated</h2><p class="muted">' + esc(r.message) + '</p><a class="btn primary block" href="#/login">Go to login</a></div>';
          toast('Password reset successfully.');
        }, function (err) {
          if (err.code === 'invalid_token') { bad(err.message); return; }
          throw err;
        });
      });
    }, function (e) { if (!c.stale()) bad(e.message); });
  }

  function pgVerify(c) {
    document.title = 'Verify email - TaskPro';
    var token = c.query.get('token') || '';
    var card = authLayout('<div class="result">' + loader() + '<p class="muted">Verifying your email...</p></div>');
    return api('POST', '/api/auth/verify-email', { token: token }).then(function (r) {
      if (c.stale()) return;
      card.innerHTML = '<div class="result ok">' + ic('check', 'big') + '<h2>Email verified</h2><p class="muted">' + esc(r.message) + '</p><a class="btn primary block" href="#/login">Go to login</a></div>';
    }, function (e) {
      if (c.stale()) return;
      card.innerHTML = '<div class="result bad">' + ic('alert', 'big') + '<h2>Verification failed</h2><p class="muted">' + esc(e.message) + '</p><a class="btn primary block" href="#/login">Back to login</a></div>';
    });
  }

  /* ---------- user: dashboard ---------- */
  function startTask(id) {
    return api('POST', '/api/tasks/' + id + '/start', {}).then(function (r) { toast(r.message); go('/task/' + id); }, function (e) { toast(e.message, 'error'); });
  }
  TP.startTask = startTask;

  function pgDashboard(c) {
    var main = shell('dashboard', 'Dashboard');
    return api('GET', '/api/dashboard').then(function (d) {
      if (c.stale()) return;
      var u = d.user, s = d.stats, cur = d.current, first = u.name.split(' ')[0];
      var sub = cur ? 'Your next step is <b>Task ' + cur.number + ': ' + esc(cur.title) + '</b>.' : 'You have completed every task. Outstanding work!';
      var map = d.map.map(function (t) {
        var tip = 'Task ' + t.number + ' - ' + (STATUS[t.status] || [''])[0];
        return t.status === 'locked' ? '<span class="cell locked" title="' + tip + '">' + t.number + '</span>' : '<a class="cell ' + t.status + '" href="#/task/' + t.id + '" title="' + tip + '">' + t.number + '</a>';
      }).join('');
      var recent = d.recent.length ? '<ul class="list">' + d.recent.map(function (r) {
        return '<li><span class="dot ok">' + ic('check') + '</span><div><b>Task ' + r.number + ': ' + esc(r.title) + '</b><small>' + ago(r.completed_at) + '</small></div></li>';
      }).join('') + '</ul>' : emptyState('award', 'No completed tasks yet', 'Finish Task 1 to get started.');
      var curCard = cur ? '<div class="cur-head">' + badge(cur.status) + '<span class="muted">Task ' + cur.number + ' of ' + s.total + '</span></div><h3>' + esc(cur.title) + '</h3><p class="muted">' + esc(cur.description) + '</p>' +
        (cur.review === 'pending' ? '<div class="note info">' + ic('clock') + '<span>Your submission is waiting for administrator review.</span></div>' : '') +
        (cur.review === 'rejected' ? '<div class="note err">' + ic('alert') + '<span>Needs changes: ' + esc(cur.feedback || 'See task for details.') + '</span></div>' : '') +
        '<div class="row gap wrap">' + (cur.status === 'available' ? '<button class="btn primary" data-start="' + cur.id + '">' + ic('play') + 'Start Task</button>' : '<a class="btn primary" href="#/task/' + cur.id + '">' + ic('arrowR') + (cur.review === 'pending' ? 'View Task' : 'Continue Task') + '</a>') +
        '<a class="btn" href="#/tasks">All tasks</a></div>' : '<div class="empty">' + ic('award') + '<h4>All 100 tasks completed</h4><p>You finished the entire program.</p></div>';
      main.innerHTML = '<section class="hero"><div><p class="eyebrow">Dashboard</p><h2>Welcome back, ' + esc(first) + '</h2><p>' + sub + '</p>' +
        '<div class="row gap wrap"><a class="btn light" href="#/tasks">' + ic('tasks') + 'My tasks</a><a class="btn outline-light" href="#/profile">' + ic('user') + 'My profile</a></div></div>' + '<div class="hero-ring">' + ring(s.progress, 150) + '<small>Overall progress</small></div></section>' +
        '<section class="stats">' +
        statCard('Total Tasks', s.total, 'tasks', 'blue', 'Full program') + statCard('Completed Tasks', s.completed, 'check', 'green', 'Approved by admin') +
        statCard('Pending Tasks', s.pending, 'clock', 'amber', s.in_review ? s.in_review + ' in review' : 'Still to do') + statCard('Progress', s.progress, 'trend', 'violet', 'of 100 tasks', '%') + '</section>' +
        '<section class="grid2"><div class="card"><div class="card-h"><h3>Current task</h3></div>' + curCard + '</div>' +
        '<div class="card profile-mini"><div class="card-h"><h3>Your profile</h3><a href="#/profile">Edit</a></div><div class="pm-top"><span class="avatar lg">' + esc(initials(u.name)) + '</span><div><b>' + esc(u.name) + '</b><small>' + esc(u.email) + '</small></div></div>' +
        '<dl class="kv"><div><dt>Mobile</dt><dd>' + esc(u.phone || '-') + '</dd></div><div><dt>Email</dt><dd>' + (u.email_verified ? '<span class="badge completed">' + ic('check') + 'Verified</span>' : '<span class="badge locked">Not verified</span>') + '</dd></div><div><dt>Member since</dt><dd>' + fmtDate(u.created_at) + '</dd></div></dl>' +
        '<button class="btn ghost block" data-logout2>' + ic('logout') + 'Logout</button></div></section>' +
        '<section class="card"><div class="card-h"><h3>Progress map</h3><div class="legend"><span class="sq completed"></span>Completed<span class="sq in_progress"></span>In progress<span class="sq available"></span>Available<span class="sq locked"></span>Locked</div></div><div class="map">' + map + '</div></section>' +
        '<section class="card"><div class="card-h"><h3>Recently completed</h3></div>' + recent + '</section>';
      animate(main);
      var sb = $('[data-start]', main);
      if (sb) sb.addEventListener('click', function () { sb.disabled = true; startTask(sb.getAttribute('data-start')); });
      $('[data-logout2]', main).addEventListener('click', logout);
    });
  }
  function statCard(label, val, icon, tone, sub, suffix) {
    return '<div class="stat ' + tone + '"><div class="stat-ic">' + ic(icon) + '</div><div><small>' + esc(label) + '</small><b data-count="' + val + '" data-dec="' + (val % 1 ? 1 : 0) + '" data-suffix="' + (suffix || '') + '">0</b><span>' + esc(sub) + '</span></div></div>';
  }
  TP.statCard = statCard;

  /* ---------- user: tasks list ---------- */
  function pgTasks(c) {
    var main = shell('tasks', 'My Tasks');
    return api('GET', '/api/tasks').then(function (d) {
      if (c.stale()) return;
      var filter = c.query.get('f') || 'all', q = '';
      var chips = [['all', 'All'], ['available', 'Available'], ['in_progress', 'In Progress'], ['completed', 'Completed'], ['locked', 'Locked']];
      main.innerHTML = '<div class="toolbar"><div class="chips" role="tablist">' + chips.map(function (x) {
        return '<button class="chip" data-f="' + x[0] + '">' + x[1] + ' <em>' + (d.counts[x[0]] || 0) + '</em></button>';
      }).join('') + '</div><div class="search">' + ic('search') + '<input id="tq" type="search" placeholder="Search by number or title" aria-label="Search tasks"></div></div><div id="tgrid" class="tgrid"></div>';
      var grid = $('#tgrid', main);
      function paint() {
        $$('.chip', main).forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-f') === filter); });
        var list = d.tasks.filter(function (t) {
          if (filter !== 'all' && t.status !== filter) return false;
          if (!q) return true;
          return String(t.number) === q || ('task ' + t.number + ' ' + t.title).toLowerCase().indexOf(q) >= 0;
        });
        if (!list.length) { grid.innerHTML = emptyState('search', 'No tasks found', 'Try another filter or search term.'); return; }
        grid.innerHTML = list.map(function (t) {
          var main_ = t.status === 'available' ? '<button class="btn primary sm" data-start="' + t.id + '">' + ic('play') + 'Start Task</button>' :
            t.status === 'in_progress' ? '<a class="btn primary sm" href="#/task/' + t.id + '">' + ic('arrowR') + 'Continue</a>' :
              t.status === 'completed' ? '<a class="btn sm" href="#/task/' + t.id + '">' + ic('eye') + 'View</a>' : '<button class="btn sm" disabled>' + ic('lock') + 'Start Task</button>';
          var can = t.status === 'in_progress' && t.review !== 'pending';
          var note = t.review === 'pending' ? '<div class="tnote info">' + ic('clock') + 'Awaiting review</div>' : t.review === 'rejected' ? '<div class="tnote err">' + ic('alert') + 'Needs changes</div>' : '';
          return '<article class="tcard ' + t.status + '"><div class="thead"><span class="tnum">Task ' + t.number + '</span>' + badge(t.status) + '</div><h3>' + esc(t.title) + '</h3><p>' + esc(t.description) + '</p>' + note +
            '<div class="tact">' + main_ + '<a class="btn sm ' + (can ? '' : 'disabled') + '" ' + (can ? 'href="#/task/' + t.id + '?s=1"' : 'aria-disabled="true"') + '>' + ic('send') + 'Submit Task</a></div></article>';
        }).join('');
      }
      paint();
      $$('.chip', main).forEach(function (b) { b.addEventListener('click', function () { filter = b.getAttribute('data-f'); paint(); }); });
      $('#tq', main).addEventListener('input', debounce(function (e) { q = e.target.value.trim().toLowerCase(); paint(); }, 120));
      grid.addEventListener('click', function (e) {
        var b = e.target.closest('[data-start]');
        if (b) { b.disabled = true; startTask(b.getAttribute('data-start')).then(function () { b.disabled = false; }); }
        var dis = e.target.closest('a.disabled');
        if (dis) e.preventDefault();
      });
    });
  }

  /* ---------- user: task detail ---------- */
  function pgTask(c) {
    var id = c.m[1];
    var main = shell('tasks', 'Task');
    return api('GET', '/api/tasks/' + id).then(function (d) {
      if (c.stale()) return;
      var t = d.task, st = d.status;
      document.title = 'Task ' + t.number + ' - TaskPro';
      $('#pgtitle').textContent = 'Task ' + t.number;
      var canSubmit = st === 'in_progress' && d.review !== 'pending';
      var subBlock;
      if (st === 'completed') {
        subBlock = '<div class="note ok">' + ic('check') + '<span>This task is complete. Your submission was approved.</span></div>';
      } else if (st === 'available') {
        subBlock = '<div class="locked-sub">' + ic('lock') + '<h4>Start this task to unlock the submission form</h4><p class="muted">Read the instructions, then press the button below when you are ready to begin.</p><button class="btn primary" data-start>' + ic('play') + 'Start Task</button></div>';
      } else if (d.review === 'pending') {
        subBlock = '<div class="note info">' + ic('clock') + '<span>Your submission is waiting for administrator review. You will be able to continue as soon as it is approved (or fix it if it is rejected).</span></div>';
      } else {
        subBlock = (d.review === 'rejected' ? '<div class="note err">' + ic('alert') + '<span><b>Rejected.</b> ' + esc(d.feedback || '') + ' Please improve your answer and submit again.</span></div>' : '') +
          '<form id="sf" novalidate><div class="alert-box" data-formerr hidden></div><div class="field"><label for="f_content">Your work</label><textarea id="f_content" name="content" rows="9" maxlength="5000" placeholder="Describe your work in detail..."></textarea><div class="row between"><div class="ferr" data-err="content"></div><small class="counter" id="cnt">0 / ' + t.min_chars + ' min</small></div></div>' +
          fld({ name: 'link', label: 'Supporting link (optional)', type: 'url', ph: 'https://...', icon: 'link', max: 500 }) + submitBtn('Submit Task', 'primary') + '</form>';
      }
      var hist = d.submissions.length ? '<ul class="list">' + d.submissions.map(function (s) {
        return '<li><span class="dot ' + (s.status === 'approved' ? 'ok' : s.status === 'rejected' ? 'bad' : 'wait') + '">' + ic(s.status === 'approved' ? 'check' : s.status === 'rejected' ? 'x' : 'clock') + '</span><div><b>' + badge(s.status) + ' <span class="muted">' + fmt(s.submitted_at) + '</span></b>' +
          (s.feedback ? '<small>Feedback: ' + esc(s.feedback) + '</small>' : '') + '<details><summary>View answer</summary><div class="pre">' + esc(s.content) + '</div>' + (s.link ? '<a href="' + esc(s.link) + '" target="_blank" rel="noopener noreferrer">' + esc(s.link) + '</a>' : '') + '</details></div></li>';
      }).join('') + '</ul>' : '<p class="muted">No submissions yet.</p>';
      main.innerHTML = '<a class="back" href="#/tasks">' + ic('arrowL') + 'All tasks</a><section class="card task-head"><div class="row between wrap"><span class="tnum">Task ' + t.number + ' of 100</span>' + badge(st) + '</div><h2>' + esc(t.title) + '</h2><p class="muted">' + esc(t.description) + '</p></section>' +
        '<div class="grid2 start"><section class="card"><div class="card-h"><h3>Instructions</h3></div><ol class="steps">' + t.instructions.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol></section>' +
        '<section class="card"><div class="card-h"><h3>Requirements</h3></div><ul class="reqs">' + t.requirements.map(function (x) { return '<li>' + ic('check') + '<span>' + esc(x) + '</span></li>'; }).join('') + '</ul></section></div>' +
        '<section class="card" id="submit"><div class="card-h"><h3>Submission</h3></div>' + subBlock + '</section>' +
        '<section class="card"><div class="card-h"><h3>Submission history</h3></div>' + hist + '</section>' +
        '<div class="row between"><span>' + (d.prev_id ? '<a class="btn sm" href="#/task/' + d.prev_id + '">' + ic('arrowL') + 'Previous</a>' : '') + '</span><span>' + (d.next_id ? '<a class="btn sm" href="#/task/' + d.next_id + '">Next' + ic('arrowR') + '</a>' : '') + '</span></div>';
      var sb = $('[data-start]', main);
      if (sb) sb.addEventListener('click', function () { sb.disabled = true; api('POST', '/api/tasks/' + t.id + '/start', {}).then(function (r) { toast(r.message); pgTask(c); }, function (e) { toast(e.message, 'error'); sb.disabled = false; }); });
      var form = $('#sf', main);
      if (form) {
        var ta = $('#f_content', form), cnt = $('#cnt', form);
        ta.addEventListener('input', function () { var n = ta.value.trim().length; cnt.textContent = n + ' / ' + t.min_chars + ' min'; cnt.classList.toggle('good', n >= t.min_chars); });
        bindForm(form, function (data) {
          return api('POST', '/api/tasks/' + t.id + '/submit', { content: data.content, link: data.link }).then(function (r) {
            toast(r.message);
            pgTask(c);
          });
        });
        if (c.query.get('s') === '1') { $('#submit', main).scrollIntoView({ behavior: 'smooth', block: 'start' }); ta.focus({ preventScroll: true }); }
      }
    }, function (e) {
      if (c.stale()) return;
      if (e.code === 'locked') {
        main.innerHTML = '<div class="card center-card">' + ic('lock', 'big') + '<h3>Task ' + (e.task ? e.task.number : '') + ' is locked</h3><p class="muted">' + esc(e.message) + '</p><a class="btn primary" href="#/tasks">Back to my tasks</a></div>';
        return;
      }
      throw e;
    });
  }

  /* ---------- profile (user + admin) ---------- */
  function pgProfile(c) {
    var main = shell('profile', S.user.role === 'admin' ? 'My Account' : 'My Profile');
    return api('GET', '/api/profile').then(function (d) {
      if (c.stale()) return;
      var u = d.user, s = d.stats, admin = u.role === 'admin';
      var done = d.completed.length ? '<ul class="list">' + d.completed.slice().reverse().map(function (r) {
        return '<li><span class="dot ok">' + ic('check') + '</span><div><b>Task ' + r.number + ': ' + esc(r.title) + '</b><small>Completed ' + fmt(r.completed_at) + '</small></div></li>';
      }).join('') + '</ul>' : emptyState('award', 'Nothing completed yet', 'Your approved tasks will appear here.');
      main.innerHTML = '<section class="card prof-head"><span class="avatar xl">' + esc(initials(u.name)) + '</span><div class="grow"><h2>' + esc(u.name) + '</h2><p class="muted">' + esc(u.email) + '</p><div class="row gap wrap">' +
        '<span class="badge ' + (admin ? 'in_progress' : 'available') + '">' + ic(admin ? 'shield' : 'user') + (admin ? 'Administrator' : 'Member') + '</span>' + (u.email_verified ? '<span class="badge completed">' + ic('check') + 'Email verified</span>' : '') + '<span class="badge locked">Joined ' + fmtDate(u.created_at) + '</span></div></div>' +
        (admin ? '' : '<div class="prof-ring">' + ring(s.progress, 110) + '</div>') + '</section>' +
        (admin ? '' : '<section class="stats three">' + statCard('Completed', s.completed, 'check', 'green', 'tasks approved') + statCard('Pending', s.pending, 'clock', 'amber', 'tasks remaining') + statCard('Progress', s.progress, 'trend', 'violet', 'overall', '%') + '</section>') +
        '<section class="grid2 start"><div class="card"><div class="card-h"><h3>Personal information</h3></div><form id="pf1" novalidate><div class="alert-box" data-formerr hidden></div>' +
        fld({ name: 'name', label: 'Full name', icon: 'user', value: u.name, auto: 'name', max: 60 }) +
        '<div class="field"><label>Email address</label><div class="inp readonly">' + ic('mail') + '<input value="' + esc(u.email) + '" disabled></div><small class="hint">Your email cannot be changed.</small></div>' +
        (admin ? '' : fld({ name: 'phone', label: 'Mobile number', type: 'tel', icon: 'phone', value: u.phone, auto: 'tel', max: 24 })) +
        submitBtn('Save changes', 'primary') + '</form></div>' +
        '<div class="card"><div class="card-h"><h3>Change password</h3></div><form id="pf2" novalidate><div class="alert-box" data-formerr hidden></div>' +
        fld({ name: 'current', label: 'Current password', type: 'password', icon: 'lock', auto: 'current-password' }) +
        fld({ name: 'password', label: 'New password', type: 'password', icon: 'lock', auto: 'new-password', hint: '8+ characters with letters and numbers.' }) +
        fld({ name: 'confirm', label: 'Confirm new password', type: 'password', icon: 'lock', auto: 'new-password' }) +
        submitBtn('Update password', 'primary') + '</form></div></section>' +
        (admin ? '' : '<section class="card"><div class="card-h"><h3>Completed tasks (' + d.completed.length + ')</h3></div>' + done + '</section>');
      animate(main);
      bindForm($('#pf1', main), function (data) {
        return api('PUT', '/api/profile', { name: data.name, phone: admin ? '' : data.phone }).then(function (r) {
          S.user = r.user; $('#sideName').textContent = r.user.name; $('.avatar', $('.me')).textContent = initials(r.user.name);
          toast(r.message); $('h2', main).textContent = r.user.name;
        });
      });
      bindForm($('#pf2', main), function (data, form) {
        return api('POST', '/api/profile/password', { current: data.current, password: data.password, confirm: data.confirm }).then(function (r) {
          toast(r.message); form.reset();
        });
      });
    });
  }

  /* ---------- routes ---------- */
  TP.route(/^\/$/, 'any', function () { go(home()); });
  TP.route(/^\/login$/, 'public', pgLogin);
  TP.route(/^\/register$/, 'public', pgRegister);
  TP.route(/^\/forgot$/, 'public', pgForgot);
  TP.route(/^\/reset-password$/, 'any', pgReset);
  TP.route(/^\/verify-email$/, 'any', pgVerify);
  TP.route(/^\/dashboard$/, 'user', pgDashboard);
  TP.route(/^\/tasks$/, 'user', pgTasks);
  TP.route(/^\/task\/(\d+)$/, 'user', pgTask);
  TP.route(/^\/profile$/, 'member', pgProfile);

  TP.start = function () {
    applyTheme(getTheme());
    window.addEventListener('hashchange', render);
    render();
  };
  TP.logout = logout;
  TP.render = render;
})();
