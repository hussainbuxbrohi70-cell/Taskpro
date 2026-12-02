/* TaskPro admin panel pages. Loaded after core.js. */
(function () {
  'use strict';
  var TP = window.TP, $ = TP.$, $$ = TP.$$, esc = TP.esc, ic = TP.ic, api = TP.api, toast = TP.toast;
  var fmt = TP.fmt, ago = TP.ago, badge = TP.badge, debounce = TP.debounce, fld = TP.fld, submitBtn = TP.submitBtn;

  function qs(o) {
    var p = [];
    Object.keys(o).forEach(function (k) { if (o[k] !== '' && o[k] != null) p.push(encodeURIComponent(k) + '=' + encodeURIComponent(o[k])); });
    return p.length ? '?' + p.join('&') : '';
  }
  function userBadges(u) {
    var out = [];
    if (u.role === 'admin') out.push('<span class="badge in_progress">' + ic('shield') + 'Admin</span>');
    out.push(u.status === 'suspended' ? '<span class="badge rejected">' + ic('ban') + 'Suspended</span>' : '<span class="badge completed">' + ic('check') + 'Active</span>');
    if (!u.email_verified) out.push('<span class="badge locked">Unverified</span>');
    return out.join(' ');
  }
  function bar(pct) { return '<div class="bar"><i data-w="' + pct + '" style="width:0"></i></div>'; }
  function safeLink(l) {
    return /^https?:\/\//i.test(l || '') ? '<a href="' + esc(l) + '" target="_blank" rel="noopener noreferrer">' + ic('link') + esc(l) + '</a>' : '';
  }
  var ACTION_ICON = {
    register: 'user', login: 'logout', logout: 'logout', login_failed: 'alert', verify_email: 'mail', task_start: 'play', task_submit: 'send',
    submission_approved: 'check', submission_rejected: 'x', task_created: 'plus', task_updated: 'edit', task_deleted: 'trash', user_suspended: 'ban',
    user_activated: 'check', admin_denied: 'shield', password_change: 'lock', password_reset: 'lock', password_reset_request: 'mail', profile_update: 'user',
    user_deleted: 'trash', user_progress_reset: 'refresh', user_verified: 'mail'
  };
  function actTone(a) {
    if (/failed|denied|rejected|deleted|suspended/.test(a)) return 'bad';
    if (/approved|verify|verified|activated|created|register/.test(a)) return 'ok';
    return 'wait';
  }
  function actItem(a) {
    return '<li><span class="dot ' + actTone(a.action) + '">' + ic(ACTION_ICON[a.action] || 'activity') + '</span><div><b>' + esc(a.detail || a.action) + '</b><small>' + esc(a.actor_name || 'System') + ' &middot; ' + ago(a.created_at) + '</small></div></li>';
  }

  /* ---------- overview ---------- */
  function lineChart(ch) {
    var W = 640, H = 220, pl = 34, pr = 10, pt = 14, pb = 26, n = ch.days.length;
    var series = [['Sign-ups', ch.signups, 'c1'], ['Submissions', ch.submissions, 'c2'], ['Approvals', ch.approvals, 'c3']];
    var max = 1;
    series.forEach(function (s) { s[1].forEach(function (v) { if (v > max) max = v; }); });
    max = Math.max(4, Math.ceil(max / 4) * 4);
    var x = function (i) { return pl + (W - pl - pr) * i / (n - 1); };
    var y = function (v) { return pt + (H - pt - pb) * (1 - v / max); };
    var g = '';
    for (var k = 0; k <= 4; k++) {
      var gv = max * k / 4;
      g += '<line class="grid" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(gv) + '" y2="' + y(gv) + '"/><text class="ax" x="' + (pl - 6) + '" y="' + (y(gv) + 4) + '" text-anchor="end">' + gv + '</text>';
    }
    var labels = '';
    ch.days.forEach(function (d, i) { if (i % 3 === 0 || i === n - 1) labels += '<text class="ax" x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="' + (i === n - 1 ? 'end' : 'middle') + '">' + d.slice(5) + '</text>'; });
    var lines = series.map(function (s) {
      var pts = s[1].map(function (v, i) { return x(i).toFixed(1) + ',' + y(v).toFixed(1); }).join(' ');
      var dots = s[1].map(function (v, i) { return '<circle class="pt ' + s[2] + '" cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="3.5"><title>' + s[0] + ' - ' + ch.days[i] + ': ' + v + '</title></circle>'; }).join('');
      return '<polyline class="ln ' + s[2] + '" points="' + pts + '"/>' + dots;
    }).join('');
    var legend = series.map(function (s) { return '<span><i class="sw ' + s[2] + '"></i>' + s[0] + '</span>'; }).join('');
    return '<div class="chart-legend">' + legend + '</div><svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Activity over the last 14 days">' + g + labels + lines + '</svg>';
  }

  function pgOverview(c) {
    var main = TP.shell('overview', 'Admin Overview');
    return api('GET', '/api/admin/stats').then(function (d) {
      if (c.stale()) return;
      var s = d.stats;
      var top = d.top.length ? '<ul class="list">' + d.top.map(function (u, i) {
        return '<li><span class="rank">' + (i + 1) + '</span><div><b><a href="#/admin/users/' + u.id + '">' + esc(u.name) + '</a></b><small>' + u.completed + ' task' + (u.completed === 1 ? '' : 's') + ' completed</small></div></li>';
      }).join('') + '</ul>' : TP.emptyState('award', 'No completions yet', 'Approved tasks will rank users here.');
      var pend = d.pending.length ? '<ul class="list">' + d.pending.map(function (p) {
        return '<li><span class="dot wait">' + ic('clock') + '</span><div><b>Task ' + p.task_number + ': ' + esc(p.task_title) + '</b><small>' + esc(p.user_name) + ' &middot; ' + ago(p.submitted_at) + '</small></div></li>';
      }).join('') + '</ul><a class="btn block" href="#/admin/submissions">Review submissions' + ic('arrowR') + '</a>' : TP.emptyState('check', 'All caught up', 'No submissions are waiting.');
      var recent = d.recent.length ? '<ul class="list">' + d.recent.map(actItem).join('') + '</ul>' : TP.emptyState('activity', 'No activity yet', '');
      main.innerHTML = '<section class="stats six">' +
        TP.statCard('Registered users', s.users, 'users', 'blue', s.new_7d + ' new in 7 days') + TP.statCard('Active (24h)', s.active_24h, 'zap', 'green', s.verified + ' verified') +
        TP.statCard('Total tasks', s.tasks, 'tasks', 'violet', 'in the program') + TP.statCard('Pending reviews', s.pending, 'inbox', 'amber', 'need attention') +
        TP.statCard('Approved', s.approved, 'check', 'green', 'submissions') + TP.statCard('Rejected', s.rejected, 'x', 'red', s.suspended + ' suspended users') + '</section>' +
        '<section class="grid2 wide-left"><div class="card"><div class="card-h"><h3>Last 14 days</h3></div>' + lineChart(d.chart) + '</div>' +
        '<div class="card"><div class="card-h"><h3>Needs review</h3><a href="#/admin/submissions">View all</a></div>' + pend + '</div></section>' +
        '<section class="grid2"><div class="card"><div class="card-h"><h3>Top learners</h3></div>' + top + '</div>' +
        '<div class="card"><div class="card-h"><h3>Recent activity</h3><a href="#/admin/activity">View all</a></div>' + recent + '</div></section>';
      TP.animate(main);
    });
  }

  /* ---------- users ---------- */
  function pgUsers(c) {
    var main = TP.shell('users', 'Users');
    var st = { q: '', status: 'all', page: 1 };
    main.innerHTML = '<div class="toolbar"><div class="search">' + ic('search') + '<input id="uq" type="search" placeholder="Search name, email or phone" aria-label="Search users"></div>' +
      '<select id="us" aria-label="Filter users"><option value="all">All users</option><option value="active">Active</option><option value="unverified">Unverified</option><option value="suspended">Suspended</option><option value="admin">Admins</option></select></div>' +
      '<div class="card flush"><div id="ut">' + TP.loader() + '</div></div><div id="up"></div>';
    function load() {
      return api('GET', '/api/admin/users' + qs({ q: st.q, status: st.status, page: st.page, per_page: 15 })).then(function (d) {
        if (c.stale()) return;
        $('#ut', main).innerHTML = d.items.length ? '<div class="tablewrap"><table class="tbl"><thead><tr><th>User</th><th>Mobile</th><th>Status</th><th>Progress</th><th>Joined</th><th></th></tr></thead><tbody>' + d.items.map(function (u) {
          return '<tr><td data-l="User"><div class="ucell"><span class="avatar">' + esc(TP.initials(u.name)) + '</span><div><b>' + esc(u.name) + '</b><small>' + esc(u.email) + '</small></div></div></td><td data-l="Mobile">' + esc(u.phone || '-') + '</td><td data-l="Status">' + userBadges(u) + '</td>' +
            '<td data-l="Progress">' + (u.role === 'admin' ? '-' : '<div class="pcell">' + bar(u.progress) + '<small>' + u.completed + ' / ' + d.total_tasks + '</small></div>') + '</td><td data-l="Joined">' + TP.fmtDate(u.created_at) + '</td><td class="act"><a class="btn sm" href="#/admin/users/' + u.id + '">View</a></td></tr>';
        }).join('') + '</tbody></table></div>' : TP.emptyState('users', 'No users found', 'Try a different search or filter.');
        TP.animate(main);
        TP.pager(d, $('#up', main), function (p) { st.page = p; load(); });
      }, function (e) { if (!c.stale()) $('#ut', main).innerHTML = TP.emptyState('alert', 'Could not load users', e.message); });
    }
    $('#uq', main).addEventListener('input', debounce(function (e) { st.q = e.target.value.trim(); st.page = 1; load(); }, 250));
    $('#us', main).addEventListener('change', function (e) { st.status = e.target.value; st.page = 1; load(); });
    return load();
  }

  function pgUser(c) {
    var id = c.m[1];
    var main = TP.shell('users', 'User profile');
    return api('GET', '/api/admin/users/' + id).then(function (d) {
      if (c.stale()) return;
      var u = d.user, s = d.stats, cur = d.current, isAdmin = u.role === 'admin';
      var subs = d.submissions.length ? '<div class="tablewrap"><table class="tbl"><thead><tr><th>Task</th><th>Status</th><th>Submitted</th><th>Reviewed</th></tr></thead><tbody>' + d.submissions.map(function (x) {
        return '<tr><td data-l="Task"><b>Task ' + x.task_number + '</b> ' + esc(x.task_title) + '<small class="clip">' + esc(x.snippet) + '</small></td><td data-l="Status">' + badge(x.status) + '</td><td data-l="Submitted">' + fmt(x.submitted_at) + '</td><td data-l="Reviewed">' + (x.reviewed_at ? fmt(x.reviewed_at) : '-') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : TP.emptyState('inbox', 'No submissions', 'This user has not submitted anything yet.');
      var acts = d.activity.length ? '<ul class="list">' + d.activity.map(actItem).join('') + '</ul>' : TP.emptyState('activity', 'No activity', '');
      var actions = isAdmin ? '<p class="muted">Administrator accounts cannot be changed from the panel.</p>' : '<div class="row gap wrap">' +
        (u.status === 'active' ? '<button class="btn" data-act="suspend">' + ic('ban') + 'Suspend</button>' : '<button class="btn primary" data-act="activate">' + ic('check') + 'Re-activate</button>') +
        (u.email_verified ? '' : '<button class="btn" data-act="verify_email">' + ic('mail') + 'Mark email verified</button>') +
        '<button class="btn" data-act="reset_progress">' + ic('refresh') + 'Reset progress</button><button class="btn danger" data-act="delete">' + ic('trash') + 'Delete account</button></div>';
      main.innerHTML = '<a class="back" href="#/admin/users">' + ic('arrowL') + 'All users</a><section class="card prof-head"><span class="avatar xl">' + esc(TP.initials(u.name)) + '</span><div class="grow"><h2>' + esc(u.name) + '</h2><p class="muted">' + esc(u.email) + ' &middot; ' + esc(u.phone || 'no mobile') + '</p><div class="row gap wrap">' + userBadges(u) +
        '<span class="badge locked">Joined ' + TP.fmtDate(u.created_at) + '</span><span class="badge locked">Last login ' + ago(u.last_login) + '</span></div></div>' + (isAdmin ? '' : '<div class="prof-ring">' + TP.ring(s.progress, 110) + '</div>') + '</section>' +
        (isAdmin ? '' : '<section class="stats">' + TP.statCard('Completed', s.completed, 'check', 'green', 'tasks approved') + TP.statCard('Remaining', s.pending, 'clock', 'amber', 'tasks to go') + TP.statCard('In review', s.in_review, 'inbox', 'blue', 'awaiting admin') +
          TP.statCard('Current task', cur ? cur.number : 0, 'tasks', 'violet', cur ? cur.title : 'All done') + '</section>') +
        '<section class="card"><div class="card-h"><h3>Manage account</h3></div>' + actions + '</section>' +
        '<section class="card"><div class="card-h"><h3>Submissions</h3></div>' + subs + '</section><section class="card"><div class="card-h"><h3>Recent activity</h3></div>' + acts + '</section>';
      TP.animate(main);
      var labels = { suspend: ['Suspend this user?', 'They will be signed out immediately and cannot log in until re-activated.', 'Suspend', true], activate: ['Re-activate this user?', 'They will be able to log in again.', 'Re-activate', false],
        verify_email: ['Mark email as verified?', 'Use this only if you have confirmed the address belongs to the user.', 'Mark verified', false],
        reset_progress: ['Reset progress to Task 1?', 'All submissions and progress of this user will be permanently deleted.', 'Reset progress', true],
        delete: ['Delete this account?', 'The account and all of its data will be permanently deleted. This cannot be undone.', 'Delete account', true] };
      $$('[data-act]', main).forEach(function (b) {
        b.addEventListener('click', function () {
          var a = b.getAttribute('data-act'), l = labels[a];
          TP.confirmBox(l[0], l[1], l[2], l[3]).then(function (ok) {
            if (!ok) return;
            api('POST', '/api/admin/users/' + id + '/action', { action: a }).then(function (r) {
              toast(r.message);
              if (r.deleted) TP.go('/admin/users'); else pgUser(c);
            }, function (e) { toast(e.message, 'error'); });
          });
        });
      });
    }, function (e) { if (!c.stale() && e.status === 404) { main.innerHTML = '<div class="card center-card">' + ic('alert', 'big') + '<h3>User not found</h3><a class="btn primary" href="#/admin/users">Back to users</a></div>'; } else throw e; });
  }

  /* ---------- tasks management ---------- */
  function taskForm(t) {
    t = t || {};
    return '<form id="tf" novalidate><div class="alert-box" data-formerr hidden></div>' +
      '<div class="two">' + fld({ name: 'number', label: 'Task number', type: 'number', value: t.number || '', ph: t.number ? '' : 'Auto', attrs: 'min="1" max="9999"', hint: t.number ? '' : 'Leave empty to add at the end.' }) +
      fld({ name: 'min_chars', label: 'Minimum answer length', type: 'number', value: t.min_chars || 60, attrs: 'min="10" max="2000"' }) + '</div>' +
      fld({ name: 'title', label: 'Title', value: t.title || '', max: 120 }) +
      '<div class="field"><label for="f_description">Description</label><textarea id="f_description" name="description" rows="3" maxlength="1000">' + esc(t.description || '') + '</textarea><div class="ferr" data-err="description"></div></div>' +
      '<div class="field"><label for="f_instructions">Instructions <small>(one step per line)</small></label><textarea id="f_instructions" name="instructions" rows="5">' + esc((t.instructions || []).join('\n')) + '</textarea><div class="ferr" data-err="instructions"></div></div>' +
      '<div class="field"><label for="f_requirements">Requirements <small>(one per line)</small></label><textarea id="f_requirements" name="requirements" rows="4">' + esc((t.requirements || []).join('\n')) + '</textarea><div class="ferr" data-err="requirements"></div></div>' +
      '<div class="mfoot"><button type="button" class="btn" data-cancel>Cancel</button>' + submitBtn(t.id ? 'Save changes' : 'Add task', 'primary') + '</div></form>';
  }
  function pgAdminTasks(c) {
    var main = TP.shell('atasks', 'Manage Tasks');
    var st = { q: '', page: 1 };
    main.innerHTML = '<div class="toolbar"><div class="search">' + ic('search') + '<input id="tq" type="search" placeholder="Search by number or title" aria-label="Search tasks"></div><button class="btn primary" id="addT">' + ic('plus') + 'Add task</button></div>' +
      '<div class="card flush"><div id="tt">' + TP.loader() + '</div></div><div id="tp"></div>';
    var items = [];
    function openForm(t) {
      var m = TP.modal({ title: t ? 'Edit Task ' + t.number : 'Add new task', body: taskForm(t), wide: true });
      $('[data-cancel]', m.el).addEventListener('click', m.close);
      TP.bindForm($('#tf', m.el), function (d) {
        var body = { number: d.number, title: d.title, description: d.description, instructions: d.instructions, requirements: d.requirements, min_chars: d.min_chars };
        return (t ? api('PUT', '/api/admin/tasks/' + t.id, body) : api('POST', '/api/admin/tasks', body)).then(function (r) { toast(r.message); m.close(); load(); });
      });
    }
    function load() {
      return api('GET', '/api/admin/tasks' + qs({ q: st.q, page: st.page, per_page: 20 })).then(function (d) {
        if (c.stale()) return;
        items = d.items;
        $('#tt', main).innerHTML = d.items.length ? '<div class="tablewrap"><table class="tbl"><thead><tr><th>#</th><th>Task</th><th>Min. length</th><th>Completed by</th><th>Pending</th><th></th></tr></thead><tbody>' + d.items.map(function (t) {
          return '<tr><td data-l="#"><b>' + t.number + '</b></td><td data-l="Task"><b>' + esc(t.title) + '</b><small class="clip">' + esc(t.description) + '</small></td><td data-l="Min. length">' + t.min_chars + '</td><td data-l="Completed by">' + t.completions + '</td><td data-l="Pending">' + (t.pending ? '<span class="badge in_progress">' + t.pending + '</span>' : '0') + '</td>' +
            '<td class="act"><button class="icon-btn" data-edit="' + t.id + '" aria-label="Edit Task ' + t.number + '" title="Edit">' + ic('edit') + '</button><button class="icon-btn danger" data-del="' + t.id + '" aria-label="Delete Task ' + t.number + '" title="Delete">' + ic('trash') + '</button></td></tr>';
        }).join('') + '</tbody></table></div>' : TP.emptyState('tasks', 'No tasks found', 'Add a task to get started.');
        TP.pager(d, $('#tp', main), function (p) { st.page = p; load(); });
      }, function (e) { if (!c.stale()) $('#tt', main).innerHTML = TP.emptyState('alert', 'Could not load tasks', e.message); });
    }
    main.addEventListener('click', function (e) {
      var ed = e.target.closest('[data-edit]'), del = e.target.closest('[data-del]');
      if (ed) { var t = items.filter(function (x) { return String(x.id) === ed.getAttribute('data-edit'); })[0]; if (t) openForm(t); }
      if (del) {
        var t2 = items.filter(function (x) { return String(x.id) === del.getAttribute('data-del'); })[0];
        if (!t2) return;
        TP.confirmBox('Delete Task ' + t2.number + '?', 'This also deletes all user submissions for this task' + (t2.completions ? ' (' + t2.completions + ' user(s) completed it)' : '') + '. This cannot be undone.', 'Delete task', true).then(function (ok) {
          if (ok) api('DELETE', '/api/admin/tasks/' + t2.id).then(function (r) { toast(r.message); load(); }, function (er) { toast(er.message, 'error'); });
        });
      }
    });
    $('#addT', main).addEventListener('click', function () { openForm(null); });
    $('#tq', main).addEventListener('input', debounce(function (e) { st.q = e.target.value.trim(); st.page = 1; load(); }, 250));
    return load();
  }

  /* ---------- submissions ---------- */
  function openReview(id, done) {
    var m = TP.modal({ title: 'Review submission', body: TP.loader(), wide: true });
    api('GET', '/api/admin/submissions/' + id).then(function (r) {
      var s = r.submission, pending = s.status === 'pending';
      $('.mbody', m.el).innerHTML = '<div class="rv-meta"><div><small>Task</small><b>Task ' + s.task_number + ': ' + esc(s.task_title) + '</b></div><div><small>Submitted by</small><b>' + esc(s.user_name) + '</b><small>' + esc(s.user_email) + '</small></div><div><small>Status</small>' + badge(s.status) + '</div><div><small>Submitted</small><b>' + fmt(s.submitted_at) + '</b></div></div>' +
        '<h4>Answer</h4><div class="pre">' + esc(s.content) + '</div>' + (s.link ? '<p>' + (safeLink(s.link) || esc(s.link)) + '</p>' : '') +
        (pending ? '<form id="rf" novalidate><div class="alert-box" data-formerr hidden></div><div class="field"><label for="f_feedback">Feedback <small>(required when rejecting)</small></label><textarea id="f_feedback" name="feedback" rows="3" maxlength="1000" placeholder="Tell the user what to improve..."></textarea><div class="ferr" data-err="feedback"></div></div>' +
          '<div class="mfoot"><button type="button" class="btn danger" data-d="reject"><span class="spin"></span><span class="lbl">' + ic('x') + 'Reject</span></button><button type="button" class="btn primary" data-d="approve"><span class="spin"></span><span class="lbl">' + ic('check') + 'Approve</span></button></div></form>'
          : '<div class="note ' + (s.status === 'approved' ? 'ok' : 'err') + '">' + ic(s.status === 'approved' ? 'check' : 'x') + '<span>' + (s.status === 'approved' ? 'Approved' : 'Rejected') + ' by ' + esc(s.reviewer_name || 'an administrator') + ' on ' + fmt(s.reviewed_at) + (s.feedback ? '. Feedback: ' + esc(s.feedback) : '.') + '</span></div>');
      if (!pending) return;
      var form = $('#rf', m.el);
      $$('[data-d]', form).forEach(function (b) {
        b.addEventListener('click', function () {
          TP.clearErrors(form);
          $$('[data-d]', form).forEach(function (x) { x.disabled = true; });
          b.classList.add('busy');
          api('POST', '/api/admin/submissions/' + id + '/review', { decision: b.getAttribute('data-d'), feedback: $('#f_feedback', form).value }).then(function (res) {
            toast(res.message); m.close(); done();
          }, function (e) {
            TP.showErr(form, e);
            $$('[data-d]', form).forEach(function (x) { x.disabled = false; });
            b.classList.remove('busy');
            if (e.code === 'already_reviewed') { m.close(); done(); }
          });
        });
      });
    }, function (e) { $('.mbody', m.el).innerHTML = TP.emptyState('alert', 'Could not load submission', e.message); });
  }

  function pgSubmissions(c) {
    var main = TP.shell('subs', 'Submissions');
    var st = { q: '', status: 'pending', page: 1 };
    main.innerHTML = '<div class="toolbar"><div class="chips" id="sc"></div><div class="search">' + ic('search') + '<input id="sq" type="search" placeholder="Search user, email or task" aria-label="Search submissions"></div></div>' +
      '<div class="card flush"><div id="st">' + TP.loader() + '</div></div><div id="sp"></div>';
    function chips(counts) {
      var list = [['pending', 'Pending'], ['approved', 'Approved (completed)'], ['rejected', 'Rejected'], ['all', 'All']];
      $('#sc', main).innerHTML = list.map(function (x) { return '<button class="chip ' + (st.status === x[0] ? 'active' : '') + '" data-s="' + x[0] + '">' + x[1] + ' <em>' + (counts[x[0]] || 0) + '</em></button>'; }).join('');
    }
    function load() {
      return api('GET', '/api/admin/submissions' + qs({ status: st.status, q: st.q, page: st.page, per_page: 15 })).then(function (d) {
        if (c.stale()) return;
        chips(d.counts);
        $('#st', main).innerHTML = d.items.length ? '<ul class="list rows">' + d.items.map(function (s) {
          return '<li><span class="dot ' + (s.status === 'approved' ? 'ok' : s.status === 'rejected' ? 'bad' : 'wait') + '">' + ic(s.status === 'approved' ? 'check' : s.status === 'rejected' ? 'x' : 'clock') + '</span><div class="grow"><b>Task ' + s.task_number + ': ' + esc(s.task_title) + '</b>' +
            '<small><a href="#/admin/users/' + s.user_id + '">' + esc(s.user_name) + '</a> &middot; ' + esc(s.user_email) + ' &middot; ' + ago(s.submitted_at) + '</small><small class="clip">' + esc(s.snippet) + '</small></div>' + badge(s.status) +
            '<button class="btn sm ' + (s.status === 'pending' ? 'primary' : '') + '" data-rv="' + s.id + '">' + (s.status === 'pending' ? 'Review' : 'View') + '</button></li>';
        }).join('') + '</ul>' : TP.emptyState('inbox', st.status === 'pending' ? 'No pending submissions' : 'Nothing here', st.status === 'pending' ? 'You are all caught up.' : 'No submissions match this view.');
        TP.pager(d, $('#sp', main), function (p) { st.page = p; load(); });
      }, function (e) { if (!c.stale()) $('#st', main).innerHTML = TP.emptyState('alert', 'Could not load submissions', e.message); });
    }
    main.addEventListener('click', function (e) {
      var ch = e.target.closest('[data-s]'), rv = e.target.closest('[data-rv]');
      if (ch) { st.status = ch.getAttribute('data-s'); st.page = 1; load(); }
      if (rv) openReview(rv.getAttribute('data-rv'), load);
    });
    $('#sq', main).addEventListener('input', debounce(function (e) { st.q = e.target.value.trim(); st.page = 1; load(); }, 250));
    return load();
  }

  /* ---------- activity ---------- */
  function pgActivity(c) {
    var main = TP.shell('activity', 'Website Activity');
    var page = 1;
    main.innerHTML = '<div class="card flush"><div id="at">' + TP.loader() + '</div></div><div id="ap"></div>';
    function load() {
      return api('GET', '/api/admin/activity' + qs({ page: page, per_page: 25 })).then(function (d) {
        if (c.stale()) return;
        $('#at', main).innerHTML = d.items.length ? '<ul class="list rows">' + d.items.map(function (a) {
          return '<li><span class="dot ' + actTone(a.action) + '">' + ic(ACTION_ICON[a.action] || 'activity') + '</span><div class="grow"><b>' + esc(a.detail || a.action) + '</b><small>' + esc(a.actor_name || 'System') + (a.ip ? ' &middot; ' + esc(a.ip) : '') + '</small></div><small class="when">' + fmt(a.created_at) + '</small></li>';
        }).join('') + '</ul>' : TP.emptyState('activity', 'No activity yet', 'Events will show up here.');
        TP.pager(d, $('#ap', main), function (p) { page = p; load(); });
      });
    }
    return load();
  }

  TP.route(/^\/admin$/, 'admin', pgOverview);
  TP.route(/^\/admin\/users$/, 'admin', pgUsers);
  TP.route(/^\/admin\/users\/(\d+)$/, 'admin', pgUser);
  TP.route(/^\/admin\/tasks$/, 'admin', pgAdminTasks);
  TP.route(/^\/admin\/submissions$/, 'admin', pgSubmissions);
  TP.route(/^\/admin\/activity$/, 'admin', pgActivity);
})();
