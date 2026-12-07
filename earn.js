/* TaskPro: sponsored earn tasks, wallet and payouts. Loaded after admin.js. */
(function () {
  'use strict';
  var TP = window.TP, $ = TP.$, $$ = TP.$$, esc = TP.esc, ic = TP.ic, api = TP.api, toast = TP.toast;
  var fmt = TP.fmt, ago = TP.ago, badge = TP.badge, fld = TP.fld, submitBtn = TP.submitBtn, bindForm = TP.bindForm;

  function rs(n) { return 'Rs ' + (Number(n) || 0).toLocaleString('en-US'); }
  function tag(cls, text) { return '<span class="badge ' + cls + '">' + esc(text) + '</span>'; }
  function safeLink(u) { return /^https?:\/\//i.test(u || '') ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(u) + '</a>' : esc(u || ''); }
  var METHODS = { jazzcash: 'JazzCash', easypaisa: 'Easypaisa', bank: 'Bank account' };

  /* ================= USER: earn list ================= */
  function pgEarn(c) {
    var main = TP.shell('earn', 'Earn Money');
    main.innerHTML = TP.loader();
    return api('GET', '/api/earn').then(function (d) {
      if (c.stale()) return;
      main.innerHTML = '<section class="card wallet-strip"><div><small>Your balance</small><b class="big">' + rs(d.balance) + '</b></div><a class="btn primary" href="#/wallet">' + ic('wallet') + 'Wallet &amp; withdraw</a></section>' +
        '<div class="note info">' + ic('shield') + '<span>Sponsored tasks are paid by real businesses. Do the work honestly: the reward is added to your wallet after an administrator approves your answer.</span></div>' +
        (d.items.length ? '<div class="earn-grid">' + d.items.map(function (t) {
          var st = t.my_status, action = st === 'approved' ? tag('approved', 'Completed') : st === 'pending' ? tag('pending', 'In review') :
            !t.open ? tag('locked', t.status === 'paused' ? 'Paused' : 'Full') : '';
          return '<a class="card earn-card" href="#/earn/' + t.id + '"><div class="row between"><span class="reward">' + rs(t.reward) + '</span>' + action + '</div>' +
            '<h3>' + esc(t.title) + '</h3><p class="muted clip2">' + esc(t.description) + '</p>' +
            '<div class="row between"><small>Sponsor: <b>' + esc(t.sponsor) + '</b></small><small>' + t.remaining + ' of ' + t.slots + ' slots left</small></div></a>';
        }).join('') + '</div>' : TP.emptyState('wallet', 'No sponsored tasks right now', 'New paid tasks appear here when sponsors add them. Check back soon.'));
    }, function (e) { if (!c.stale()) main.innerHTML = TP.emptyState('alert', 'Could not load tasks', e.message); });
  }

  function pgEarnTask(c) {
    var id = c.m[1], main = TP.shell('earn', 'Paid Task');
    main.innerHTML = TP.loader();
    return api('GET', '/api/earn/' + id).then(function (d) {
      if (c.stale()) return;
      var t = d.task, st = t.my_status, block;
      if (st === 'approved') block = '<div class="note ok">' + ic('check') + '<span>Completed. ' + rs(t.reward) + ' was added to your wallet.</span></div>';
      else if (st === 'pending') block = '<div class="note info">' + ic('clock') + '<span>Your submission is waiting for review. ' + rs(t.reward) + ' is added to your wallet once it is approved.</span></div>';
      else if (!t.open) block = '<div class="note err">' + ic('lock') + '<span>' + (t.status === 'paused' ? 'This task is paused right now.' : 'All slots for this task are taken.') + '</span></div>';
      else block = (st === 'rejected' ? '<div class="note err">' + ic('alert') + '<span><b>Rejected.</b> ' + esc(t.my_feedback) + ' You can improve your answer and submit again.</span></div>' : '') +
        '<form id="ef" novalidate><div class="alert-box" data-formerr hidden></div><div class="field"><label for="f_content">Your work</label><textarea id="f_content" name="content" rows="8" maxlength="5000" placeholder="Describe what you did..."></textarea><div class="row between"><div class="ferr" data-err="content"></div><small class="counter" id="cnt">0 / ' + t.min_chars + ' min</small></div></div>' +
        fld({ name: 'link', label: 'Proof link (optional)', type: 'url', ph: 'https://...', icon: 'link', max: 500 }) + submitBtn('Submit for ' + rs(t.reward), 'primary') + '</form>';
      main.innerHTML = '<a class="back" href="#/earn">' + ic('arrowL') + 'All paid tasks</a><section class="card task-head"><div class="row between wrap"><span class="reward">' + rs(t.reward) + '</span><small>Sponsor: <b>' + esc(t.sponsor) + '</b> &middot; ' + t.remaining + ' slots left</small></div><h2>' + esc(t.title) + '</h2><p class="muted">' + esc(t.description) + '</p></section>' +
        '<div class="grid2 start"><section class="card"><div class="card-h"><h3>Instructions</h3></div><ol class="steps">' + t.instructions.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol></section>' +
        '<section class="card"><div class="card-h"><h3>Requirements</h3></div>' + (t.requirements.length ? '<ul class="reqs">' + t.requirements.map(function (x) { return '<li>' + ic('check') + '<span>' + esc(x) + '</span></li>'; }).join('') + '</ul>' : '<p class="muted">Follow the instructions carefully.</p>') + '</section></div>' +
        '<section class="card"><div class="card-h"><h3>Submission</h3></div>' + block + '</section>';
      var form = $('#ef', main);
      if (form) {
        var ta = $('#f_content', form), cnt = $('#cnt', form);
        ta.addEventListener('input', function () { var n = ta.value.trim().length; cnt.textContent = n + ' / ' + t.min_chars + ' min'; cnt.classList.toggle('good', n >= t.min_chars); });
        bindForm(form, function (data) {
          return api('POST', '/api/earn/' + t.id + '/submit', { content: data.content, link: data.link }).then(function (r) { toast(r.message); pgEarnTask(c); });
        });
      }
    }, function (e) { if (!c.stale()) main.innerHTML = '<a class="back" href="#/earn">' + ic('arrowL') + 'Back</a>' + TP.emptyState('alert', 'Task not available', e.message); });
  }

  /* ================= USER: wallet ================= */
  function pgWallet(c) {
    var main = TP.shell('wallet', 'My Wallet');
    main.innerHTML = TP.loader();
    function load() {
      return api('GET', '/api/wallet').then(function (w) {
        if (c.stale()) return;
        var wst = { pending: ['pending', 'Waiting'], paid: ['approved', 'Paid'], rejected: ['rejected', 'Rejected'] };
        main.innerHTML = '<section class="stats three">' + TP.statCard('Available balance', w.balance, 'wallet', 'green', 'Rs, ready to withdraw', '') + TP.statCard('Total earned', w.earned, 'trend', 'blue', 'Rs from approved tasks', '') + TP.statCard('Paid out', w.paid_out, 'check', 'violet', w.pending_reward ? rs(w.pending_reward) + ' in review' : 'to your accounts', '') + '</section>' +
          '<div class="grid2 start"><section class="card"><div class="card-h"><h3>Withdraw money</h3></div>' +
          '<p class="muted">Minimum ' + rs(w.min_withdraw) + '. The admin sends the money manually to your account after checking, usually within a few days.</p>' +
          '<form id="wf" novalidate><div class="alert-box" data-formerr hidden></div>' +
          fld({ name: 'amount', label: 'Amount (Rs)', type: 'number', attrs: 'min="' + w.min_withdraw + '" max="' + Math.max(w.balance, w.min_withdraw) + '"', ph: String(w.min_withdraw), value: w.balance >= w.min_withdraw ? String(w.balance) : '' }) +
          '<div class="field"><label for="f_method">Method</label><select id="f_method" name="method">' + w.methods.map(function (m) { return '<option value="' + m + '">' + METHODS[m] + '</option>'; }).join('') + '</select><div class="ferr" data-err="method"></div></div>' +
          fld({ name: 'account', label: 'Mobile number / account number', ph: '03001234567', max: 80, hint: 'JazzCash / Easypaisa: mobile number. Bank: IBAN or account number.' }) +
          submitBtn('Request withdrawal', 'primary') + '</form></section>' +
          '<section class="card"><div class="card-h"><h3>Withdrawal requests</h3></div>' + (w.withdrawals.length ? '<ul class="list">' + w.withdrawals.map(function (x) {
            var s = wst[x.status] || [x.status, x.status];
            return '<li><div class="grow"><b>' + rs(x.amount) + ' &middot; ' + esc(METHODS[x.method] || x.method) + '</b><small>' + esc(x.account) + ' &middot; ' + ago(x.created_at) + (x.note ? ' &middot; ' + esc(x.note) : '') + '</small></div>' + tag(s[0], s[1]) + '</li>';
          }).join('') + '</ul>' : '<p class="muted">No withdrawals yet.</p>') + '</section></div>' +
          '<section class="card"><div class="card-h"><h3>History</h3></div>' + (w.transactions.length ? '<ul class="list rows">' + w.transactions.map(function (x) {
            return '<li><span class="dot ' + (x.amount >= 0 ? 'ok' : 'wait') + '">' + ic(x.amount >= 0 ? 'plus' : 'wallet') + '</span><div class="grow"><b>' + esc(x.note) + '</b><small>' + fmt(x.created_at) + '</small></div><b class="' + (x.amount >= 0 ? 'pos' : 'neg') + '">' + (x.amount >= 0 ? '+' : '-') + rs(Math.abs(x.amount)) + '</b></li>';
          }).join('') + '</ul>' : TP.emptyState('wallet', 'No transactions yet', 'Complete a paid task to earn your first reward.')) + '</section>';
        TP.animate(main);
        bindForm($('#wf', main), function (d) {
          return api('POST', '/api/wallet/withdraw', { amount: d.amount, method: d.method, account: d.account }).then(function (r) { toast(r.message); load(); });
        });
      }, function (e) { if (!c.stale()) main.innerHTML = TP.emptyState('alert', 'Could not load wallet', e.message); });
    }
    return load();
  }

  /* ================= ADMIN: earn tasks ================= */
  function earnForm(t) {
    t = t || {};
    return '<form id="ef" novalidate><div class="alert-box" data-formerr hidden></div>' +
      fld({ name: 'title', label: 'Task title', value: t.title || '', max: 120 }) +
      '<div class="two">' + fld({ name: 'sponsor', label: 'Sponsor / client name', value: t.sponsor || '', max: 80 }) +
      '<div class="field"><label for="f_status">Status</label><select id="f_status" name="status">' + ['active', 'paused', 'closed'].map(function (s) { return '<option value="' + s + '"' + ((t.status || 'active') === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select><div class="ferr" data-err="status"></div></div></div>' +
      '<div class="two">' + fld({ name: 'sponsor_pays', label: 'Sponsor pays you (Rs per completion)', type: 'number', value: t.sponsor_pays != null ? t.sponsor_pays : '', attrs: 'min="0"' }) +
      fld({ name: 'reward', label: 'User reward (Rs)', type: 'number', value: t.reward != null ? t.reward : '', attrs: 'min="0"', hint: 'Your profit per completion = sponsor pays minus user reward.' }) + '</div>' +
      '<div class="two">' + fld({ name: 'slots', label: 'Total slots', type: 'number', value: t.slots || '', attrs: 'min="1"' }) + fld({ name: 'min_chars', label: 'Minimum answer length', type: 'number', value: t.min_chars || 30, attrs: 'min="10" max="2000"' }) + '</div>' +
      '<div class="field"><label for="f_description">Description</label><textarea id="f_description" name="description" rows="3" maxlength="1000">' + esc(t.description || '') + '</textarea><div class="ferr" data-err="description"></div></div>' +
      '<div class="field"><label for="f_instructions">Instructions <small>(one step per line)</small></label><textarea id="f_instructions" name="instructions" rows="5">' + esc((t.instructions || []).join('\n')) + '</textarea><div class="ferr" data-err="instructions"></div></div>' +
      '<div class="field"><label for="f_requirements">Requirements <small>(one per line, optional)</small></label><textarea id="f_requirements" name="requirements" rows="3">' + esc((t.requirements || []).join('\n')) + '</textarea><div class="ferr" data-err="requirements"></div></div>' +
      '<div class="mfoot"><button type="button" class="btn" data-cancel>Cancel</button>' + submitBtn(t.id ? 'Save changes' : 'Add earn task', 'primary') + '</div></form>';
  }

  function pgAdminEarn(c) {
    var main = TP.shell('aearn', 'Earn Tasks'), items = [];
    main.innerHTML = '<div class="note info">' + ic('shield') + '<span>Only add tasks that a real sponsor has agreed to pay for. Money comes from the sponsor, never from users.</span></div>' +
      '<div class="toolbar"><div class="grow"></div><button class="btn primary" id="addE">' + ic('plus') + 'Add earn task</button></div><div class="card flush"><div id="et">' + TP.loader() + '</div></div>';
    function openForm(t) {
      var m = TP.modal({ title: t ? 'Edit earn task' : 'New earn task', body: earnForm(t), wide: true });
      $('[data-cancel]', m.el).addEventListener('click', m.close);
      bindForm($('#ef', m.el), function (d) {
        var body = { title: d.title, sponsor: d.sponsor, status: d.status, sponsor_pays: d.sponsor_pays, reward: d.reward, slots: d.slots, min_chars: d.min_chars, description: d.description, instructions: d.instructions, requirements: d.requirements };
        return (t ? api('PUT', '/api/admin/earn/' + t.id, body) : api('POST', '/api/admin/earn', body)).then(function (r) { toast(r.message); m.close(); load(); });
      });
    }
    function load() {
      return api('GET', '/api/admin/earn').then(function (d) {
        if (c.stale()) return;
        items = d.items;
        $('#et', main).innerHTML = d.items.length ? '<div class="tablewrap"><table class="tbl"><thead><tr><th>Task</th><th>Sponsor pays</th><th>User gets</th><th>Your profit</th><th>Slots</th><th>Status</th><th></th></tr></thead><tbody>' + d.items.map(function (t) {
          return '<tr><td data-l="Task"><b>' + esc(t.title) + '</b><small class="clip">' + esc(t.sponsor) + '</small></td><td data-l="Sponsor pays">' + rs(t.sponsor_pays) + '</td><td data-l="User gets">' + rs(t.reward) + '</td><td data-l="Your profit"><b class="pos">' + rs(t.margin) + '</b></td>' +
            '<td data-l="Slots">' + (t.slots - t.remaining) + ' / ' + t.slots + (t.pending ? ' <span class="badge in_progress">' + t.pending + ' pending</span>' : '') + '</td><td data-l="Status">' + tag(t.status === 'active' ? 'approved' : t.status === 'paused' ? 'pending' : 'locked', t.status) + '</td>' +
            '<td class="act"><button class="icon-btn" data-edit="' + t.id + '" aria-label="Edit ' + esc(t.title) + '">' + ic('edit') + '</button><button class="icon-btn danger" data-del="' + t.id + '" aria-label="Delete ' + esc(t.title) + '">' + ic('trash') + '</button></td></tr>';
        }).join('') + '</tbody></table></div>' : TP.emptyState('wallet', 'No earn tasks yet', 'Add a sponsored task to let users start earning.');
      }, function (e) { if (!c.stale()) $('#et', main).innerHTML = TP.emptyState('alert', 'Could not load', e.message); });
    }
    function find(id) { return items.filter(function (x) { return String(x.id) === id; })[0]; }
    main.addEventListener('click', function (e) {
      if (e.target.closest('#addE')) return openForm(null);
      var ed = e.target.closest('[data-edit]'), del = e.target.closest('[data-del]');
      if (ed) { var t = find(ed.getAttribute('data-edit')); if (t) openForm(t); }
      if (del) {
        var t2 = find(del.getAttribute('data-del'));
        if (t2) TP.confirmBox('Delete earn task?', 'Delete "' + t2.title + '"? This cannot be undone.', 'Delete', true).then(function (ok) {
          if (ok) api('DELETE', '/api/admin/earn/' + t2.id).then(function (r) { toast(r.message); load(); }, function (er) { toast(er.message, 'error'); });
        });
      }
    });
    return load();
  }

  /* ================= ADMIN: earn reviews ================= */
  function openEarnReview(id, done) {
    var m = TP.modal({ title: 'Review paid task', body: TP.loader(), wide: true });
    api('GET', '/api/admin/earn/submissions/' + id).then(function (r) {
      var s = r.submission, pending = s.status === 'pending';
      $('.mbody', m.el).innerHTML = '<div class="rv-meta"><div><small>Task</small><b>' + esc(s.task_title) + '</b><small>Sponsor: ' + esc(s.sponsor) + '</small></div><div><small>Submitted by</small><b>' + esc(s.user_name) + '</b><small>' + esc(s.user_email) + '</small></div><div><small>Status</small>' + badge(s.status) + '</div><div><small>User reward / sponsor pays</small><b>' + rs(s.reward) + ' / ' + rs(s.sponsor_pays) + '</b></div></div>' +
        '<h4>Answer</h4><div class="pre">' + esc(s.content) + '</div>' + (s.link ? '<p>' + safeLink(s.link) + '</p>' : '') +
        (pending ? '<form id="rf" novalidate><div class="alert-box" data-formerr hidden></div><div class="field"><label for="f_feedback">Feedback <small>(required when rejecting)</small></label><textarea id="f_feedback" name="feedback" rows="3" maxlength="1000"></textarea><div class="ferr" data-err="feedback"></div></div>' +
          '<div class="mfoot"><button type="button" class="btn danger" data-d="reject"><span class="spin"></span><span class="lbl">' + ic('x') + 'Reject</span></button><button type="button" class="btn primary" data-d="approve"><span class="spin"></span><span class="lbl">' + ic('check') + 'Approve &amp; pay ' + rs(s.reward) + '</span></button></div></form>'
          : '<div class="note ' + (s.status === 'approved' ? 'ok' : 'err') + '">' + ic(s.status === 'approved' ? 'check' : 'x') + '<span>' + (s.status === 'approved' ? 'Approved: ' + rs(s.reward_paid) + ' paid to the user.' : 'Rejected.') + (s.feedback ? ' Feedback: ' + esc(s.feedback) : '') + '</span></div>');
      if (!pending) return;
      var form = $('#rf', m.el);
      $$('[data-d]', form).forEach(function (b) {
        b.addEventListener('click', function () {
          TP.clearErrors(form);
          $$('[data-d]', form).forEach(function (x) { x.disabled = true; });
          b.classList.add('busy');
          api('POST', '/api/admin/earn/submissions/' + id + '/review', { decision: b.getAttribute('data-d'), feedback: $('#f_feedback', form).value }).then(function (res) {
            toast(res.message); m.close(); done();
          }, function (e) {
            TP.showErr(form, e);
            $$('[data-d]', form).forEach(function (x) { x.disabled = false; });
            b.classList.remove('busy');
            if (e.code === 'already_reviewed') { m.close(); done(); }
          });
        });
      });
    }, function (e) { $('.mbody', m.el).innerHTML = TP.emptyState('alert', 'Could not load', e.message); });
  }

  function pgEarnReviews(c) {
    var main = TP.shell('areviews', 'Earn Reviews'), st = { status: 'pending', page: 1 };
    main.innerHTML = '<div class="toolbar"><div class="chips" id="sc"></div></div><div class="card flush"><div id="st">' + TP.loader() + '</div></div><div id="sp"></div>';
    function load() {
      return api('GET', '/api/admin/earn/submissions?status=' + st.status + '&page=' + st.page).then(function (d) {
        if (c.stale()) return;
        $('#sc', main).innerHTML = [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']].map(function (x) { return '<button class="chip ' + (st.status === x[0] ? 'active' : '') + '" data-s="' + x[0] + '">' + x[1] + ' <em>' + (d.counts[x[0]] || 0) + '</em></button>'; }).join('');
        $('#st', main).innerHTML = d.items.length ? '<ul class="list rows">' + d.items.map(function (s) {
          return '<li><span class="dot ' + (s.status === 'approved' ? 'ok' : s.status === 'rejected' ? 'bad' : 'wait') + '">' + ic(s.status === 'approved' ? 'check' : s.status === 'rejected' ? 'x' : 'clock') + '</span><div class="grow"><b>' + esc(s.task_title) + ' &middot; ' + rs(s.reward) + '</b><small>' + esc(s.user_name) + ' &middot; ' + esc(s.user_email) + ' &middot; ' + ago(s.submitted_at) + '</small><small class="clip">' + esc(s.snippet) + '</small></div>' + badge(s.status) +
            '<button class="btn sm ' + (s.status === 'pending' ? 'primary' : '') + '" data-rv="' + s.id + '">' + (s.status === 'pending' ? 'Review' : 'View') + '</button></li>';
        }).join('') + '</ul>' : TP.emptyState('inbox', st.status === 'pending' ? 'No pending reviews' : 'Nothing here', 'You are all caught up.');
        TP.pager(d, $('#sp', main), function (p) { st.page = p; load(); });
      }, function (e) { if (!c.stale()) $('#st', main).innerHTML = TP.emptyState('alert', 'Could not load', e.message); });
    }
    main.addEventListener('click', function (e) {
      var ch = e.target.closest('[data-s]'), rv = e.target.closest('[data-rv]');
      if (ch) { st.status = ch.getAttribute('data-s'); st.page = 1; load(); }
      if (rv) openEarnReview(rv.getAttribute('data-rv'), load);
    });
    return load();
  }

  /* ================= ADMIN: payouts & accounting ================= */
  function pgPayouts(c) {
    var main = TP.shell('apay', 'Payouts & Profit'), status = 'pending';
    main.innerHTML = TP.loader();
    function load() {
      return api('GET', '/api/admin/withdrawals?status=' + status).then(function (d) {
        if (c.stale()) return;
        var s = d.summary;
        main.innerHTML = '<section class="stats">' + TP.statCard('Sponsor revenue', s.revenue, 'trend', 'blue', 'Rs from approved tasks', '') + TP.statCard('Owed to users', s.user_rewards, 'users', 'amber', 'Rs rewards credited', '') + TP.statCard('Your profit', s.profit, 'wallet', 'green', 'Rs, revenue minus rewards', '') + TP.statCard('To pay now', s.pending_withdrawals, 'clock', 'violet', s.pending_withdrawal_count + ' request(s)', '') + '</section>' +
          '<div class="note info">' + ic('shield') + '<span>Send the money from your own JazzCash / Easypaisa / bank, then press <b>Mark paid</b>. Paid so far: ' + rs(s.paid_out) + '. Users currently hold ' + rs(s.wallet_liability) + ' in wallets.</span></div>' +
          '<div class="toolbar"><div class="chips">' + [['pending', 'Waiting'], ['paid', 'Paid'], ['rejected', 'Rejected'], ['all', 'All']].map(function (x) { return '<button class="chip ' + (status === x[0] ? 'active' : '') + '" data-s="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div></div>' +
          '<div class="card flush">' + (d.items.length ? '<ul class="list rows">' + d.items.map(function (w) {
            return '<li><div class="grow"><b>' + rs(w.amount) + ' &middot; ' + esc(METHODS[w.method] || w.method) + '</b><small>' + esc(w.user_name) + ' &middot; ' + esc(w.user_email) + ' &middot; ' + ago(w.created_at) + '</small><small>Send to: <b class="sel">' + esc(w.account) + '</b></small>' + (w.note ? '<small>Note: ' + esc(w.note) + '</small>' : '') + '</div>' +
              (w.status === 'pending' ? '<button class="btn sm primary" data-pay="' + w.id + '">Mark paid</button><button class="btn sm danger" data-rej="' + w.id + '">Reject</button>' : tag(w.status === 'paid' ? 'approved' : 'rejected', w.status)) + '</li>';
          }).join('') + '</ul>' : TP.emptyState('wallet', 'No withdrawals here', 'Nothing to show for this filter.')) + '</div>';
        TP.animate(main);
      }, function (e) { if (!c.stale()) main.innerHTML = TP.emptyState('alert', 'Could not load', e.message); });
    }
    function process(id, decision) {
      var m = TP.modal({ title: decision === 'paid' ? 'Mark as paid' : 'Reject withdrawal', body: '<form id="pf" novalidate><div class="alert-box" data-formerr hidden></div><p class="muted">' + (decision === 'paid' ? 'Confirm only after you have really sent the money. Add a transaction ID if you have one.' : 'The amount goes back to the user\'s wallet.') + '</p>' +
        '<div class="field"><label for="f_note">' + (decision === 'paid' ? 'Transaction ID / note (optional)' : 'Reason (required)') + '</label><input id="f_note" name="note" maxlength="300"><div class="ferr" data-err="note"></div></div><div class="mfoot"><button type="button" class="btn" data-cancel>Cancel</button>' + submitBtn(decision === 'paid' ? 'Confirm paid' : 'Reject', decision === 'paid' ? 'primary' : 'danger') + '</div></form>' });
      $('[data-cancel]', m.el).addEventListener('click', m.close);
      bindForm($('#pf', m.el), function (d) {
        return api('POST', '/api/admin/withdrawals/' + id + '/process', { decision: decision, note: d.note }).then(function (r) { toast(r.message); m.close(); load(); }, function (e) { if (e.code === 'already_processed') { m.close(); load(); } throw e; });
      });
    }
    main.addEventListener('click', function (e) {
      var ch = e.target.closest('[data-s]'), pay = e.target.closest('[data-pay]'), rej = e.target.closest('[data-rej]');
      if (ch) { status = ch.getAttribute('data-s'); load(); }
      if (pay) process(pay.getAttribute('data-pay'), 'paid');
      if (rej) process(rej.getAttribute('data-rej'), 'reject');
    });
    return load();
  }

  TP.route(/^\/earn$/, 'user', pgEarn);
  TP.route(/^\/earn\/(\d+)$/, 'user', pgEarnTask);
  TP.route(/^\/wallet$/, 'user', pgWallet);
  TP.route(/^\/admin\/earn$/, 'admin', pgAdminEarn);
  TP.route(/^\/admin\/earn-reviews$/, 'admin', pgEarnReviews);
  TP.route(/^\/admin\/payouts$/, 'admin', pgPayouts);
})();
