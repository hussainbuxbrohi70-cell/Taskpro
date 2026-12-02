// Browser end-to-end test for TaskPro (real Chromium via Playwright).
// Run: NODE_PATH=$(npm root -g) node tests/ui_test.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const net = require('net');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'taskpro-shots');
fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const check = (name, ok, extra) => { ok ? pass++ : fail++; console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (ok ? '' : '   <-- ' + (extra || ''))); };

function freePort() { return new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const port = await freePort();
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'taskpro-ui-'));
  const srv = spawn('python3', ['server.py'], { cwd: ROOT, env: { ...process.env, PORT: String(port), TASKPRO_DATA_DIR: data, TASKPRO_BASE_URL: 'http://127.0.0.1:' + port, TASKPRO_ADMIN_EMAIL: 'boss@example.com', TASKPRO_ADMIN_PASSWORD: 'AdminPass123' }, stdio: 'ignore' });
  const base = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/api/config'); break; } catch (e) { await sleep(150); } }

  const browser = await chromium.launch();
  const errors = [];
  const watch = p => { p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400) errors.push('http ' + r.status() + ' ' + r.request().method() + ' ' + r.url().replace(base, '')); }); p.on('pageerror', e => errors.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); }); };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage(); watch(page); global.__errors = errors;
    await page.goto(base + '/');
    await page.waitForSelector('#lf');
    check('root redirects anonymous users to the login page', page.url().endsWith('#/login'), page.url());
    await page.screenshot({ path: SHOTS + '/01-login.png' });

    // Login validation + wrong password
    await page.click('#lf button[type=submit]');
    await page.waitForSelector('[data-formerr]:not([hidden])');
    check('empty login shows validation error', (await page.textContent('#lf [data-formerr]')).length > 0);
    await page.fill('#f_email', 'nobody@example.com'); await page.fill('#f_password', 'WrongPass1');
    await page.click('#lf button[type=submit]');
    await page.waitForFunction(() => /Invalid email or password/.test(document.querySelector('[data-formerr]').textContent));
    check('wrong credentials show an error', true);

    // Register
    await page.click('a[href="#/register"]');
    await page.waitForSelector('#rf');
    await page.screenshot({ path: SHOTS + '/02-register.png' });
    await page.fill('#f_name', 'Ayesha Khan'); await page.fill('#f_email', 'ayesha@example.com'); await page.fill('#f_phone', '+92 300 1234567');
    await page.fill('#f_password', 'Secret123'); await page.fill('#f_confirm', 'Secret999');
    await page.click('#rf button[type=submit]');
    await page.waitForSelector('.field.bad');
    check('password mismatch flagged on the confirm field', /match/.test(await page.textContent('[data-err=confirm]')));
    await page.fill('#f_confirm', 'Secret123');
    await page.click('#rf button[type=submit]');
    await page.waitForSelector('#lf');
    check('after registration the user lands on the login page', page.url().endsWith('#/login'));
    check('login page shows the verification notice', /verification link/.test(await page.textContent('.note.ok')));

    // Unverified login
    await page.fill('#f_email', 'ayesha@example.com'); await page.fill('#f_password', 'Secret123');
    await page.click('#lf button[type=submit]');
    await page.waitForSelector('[data-resend]');
    check('unverified login is blocked and offers a resend link', true);

    // Verify via dev mailbox
    const mp = await ctx.newPage();
    await mp.goto(base + '/dev/mailbox');
    const vlink = await mp.$eval('article a[href*="verify-email"]', a => a.getAttribute('href'));
    await mp.close();
    await page.goto(vlink); await page.reload();
    await page.waitForSelector('.result.ok');
    check('email verification link works in the browser', /Email verified/.test(await page.textContent('.result h2')));
    await page.screenshot({ path: SHOTS + '/03-verified.png' });
    await page.click('.result a.btn');
    await page.waitForSelector('#lf');

    // Login
    await page.fill('#f_email', 'ayesha@example.com'); await page.fill('#f_password', 'Secret123');
    await page.check('input[name=remember]');
    await page.click('#lf button[type=submit]');
    await page.waitForSelector('.hero');
    check('login lands on the dashboard with a welcome message', /Welcome back, Ayesha/.test(await page.textContent('.hero h2')));
    await page.waitForTimeout(1300);
    const nums = await page.$$eval('.stat b', els => els.map(e => e.textContent));
    check('dashboard shows 100 total / 0 completed / 100 pending / 0%', nums.join('|') === '100|0|100|0%', nums.join('|'));
    check('current task card says Task 1', /Task 1/.test(await page.textContent('.grid2 .card')));
    check('logout button and profile card are on the dashboard', !!(await page.$('[data-logout2]')) && !!(await page.$('.profile-mini')));
    await page.screenshot({ path: SHOTS + '/04-dashboard.png' });

    // Tasks list
    await page.click('.nav a[data-k=tasks]');
    await page.waitForSelector('.tcard');
    check('100 task cards are listed', (await page.$$('.tcard')).length === 100);
    const statuses = await page.$$eval('.tcard', els => els.slice(0, 3).map(e => e.className.replace('tcard ', '')));
    check('Task 1 available, Tasks 2-3 locked', statuses.join(',') === 'available,locked,locked', statuses.join(','));
    check('locked card buttons are disabled', await page.$eval('.tcard.locked button', b => b.disabled));
    await page.screenshot({ path: SHOTS + '/05-tasks.png' });
    await page.click('.chip[data-f=locked]');
    check('filter chips work (99 locked)', (await page.$$('.tcard')).length === 99);
    await page.click('.chip[data-f=all]');
    await page.fill('#tq', 'Define Your Workspace');
    await page.waitForFunction(() => document.querySelectorAll('.tcard').length === 1);
    check('search narrows the list to one task', (await page.$$('.tcard')).length === 1);
    await page.fill('#tq', '');
    await page.waitForFunction(() => document.querySelectorAll('.tcard').length === 100);

    // Start task 1
    await page.click('.tcard.available [data-start]');
    await page.waitForSelector('.task-head');
    check('Start Task opens the task details page', /#\/task\/\d+/.test(page.url()));
    check('details page has title, instructions and requirements', !!(await page.$('.steps li')) && !!(await page.$('.reqs li')) && /Welcome to TaskPro/.test(await page.textContent('.task-head h2')));
    await page.waitForSelector('#sf');
    await page.screenshot({ path: SHOTS + '/06-task-detail.png', fullPage: true });
    await page.fill('#f_content', 'too short');
    await page.click('#sf button[type=submit]');
    await page.waitForSelector('[data-err=content]:not(:empty)');
    check('server rejects a too-short submission with a field error', /at least/.test(await page.textContent('[data-err=content]')));
    await page.fill('#f_content', 'I am a student who wants to master planning. My three goals are to finish all 100 tasks, build a daily routine and share what I learn.');
    await page.click('#sf button[type=submit]');
    await page.waitForSelector('.note.info');
    check('submitting shows "waiting for review" state', /waiting for administrator review/.test(await page.textContent('#submit')));
    check('toast notification appears', !!(await page.$('.toast')));
    await page.click('.nav a[data-k=tasks]');
    await page.waitForSelector('.tcard');
    const st2 = await page.$$eval('.tcard', els => els.slice(0, 2).map(e => e.className.replace('tcard ', '')));
    check('Task 2 stays locked while Task 1 is under review', st2.join(',') === 'in_progress,locked', st2.join(','));

    // Locked task URL
    const t2id = await page.$$eval('.tcard', els => 0);
    await page.goto(base + '/#/task/2');
    await page.waitForSelector('.center-card');
    check('opening a locked task by URL shows the locked message', /locked/i.test(await page.textContent('.center-card h3')));

    // Admin
    const actx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
    const ap = await actx.newPage(); watch(ap);
    await ap.goto(base + '/#/admin');
    await ap.waitForSelector('#lf');
    check('admin page redirects anonymous visitors to login', ap.url().endsWith('#/login'));
    await ap.fill('#f_email', 'boss@example.com'); await ap.fill('#f_password', 'AdminPass123');
    await ap.click('#lf button[type=submit]');
    await ap.waitForSelector('.stats.six');
    await ap.waitForTimeout(1300);
    check('admin login opens the admin overview', /Admin/.test(await ap.textContent('.side .brand')));
    const astats = await ap.$$eval('.stat b', els => els.map(e => e.textContent));
    check('overview stats: 1 user, 100 tasks, 1 pending review', astats[0] === '1' && astats[2] === '100' && astats[3] === '1', astats.join('|'));
    await ap.screenshot({ path: SHOTS + '/07-admin-overview.png' });
    await ap.click('.nav a[data-k=users]');
    await ap.waitForSelector('.tbl');
    check('admin users table lists Ayesha', /Ayesha Khan/.test(await ap.textContent('.tbl')));
    await ap.screenshot({ path: SHOTS + '/08-admin-users.png' });
    await ap.click('.tbl a.btn');
    await ap.waitForSelector('.prof-head');
    check('admin can open a user profile', /ayesha@example.com/.test(await ap.textContent('.prof-head')));
    await ap.click('.nav a[data-k=subs]');
    await ap.waitForSelector('[data-rv]');
    await ap.click('[data-rv]');
    await ap.waitForSelector('#rf [data-d=reject]');
    await ap.screenshot({ path: SHOTS + '/09-admin-review.png' });
    await ap.click('#rf [data-d=reject]');
    await ap.waitForSelector('[data-err=feedback]:not(:empty)');
    check('rejecting without feedback is refused', true);
    await ap.fill('#f_feedback', 'Please number your three goals clearly.');
    await ap.click('#rf [data-d=reject]');
    await ap.waitForSelector('.overlay', { state: 'detached' });
    check('admin rejects with feedback', true);

    await page.goto(base + '/#/tasks'); await page.reload();
    await page.waitForSelector('.tcard.in_progress');
    check('user sees "Needs changes" after rejection', /Needs changes/.test(await page.textContent('.tcard.in_progress')));
    await page.click('.tcard.in_progress a[href*="?s=1"]');
    await page.waitForSelector('#sf');
    check('Submit Task button opens the submission form', /Rejected/.test(await page.textContent('#submit')));
    await page.fill('#f_content', '1. Finish all 100 tasks. 2. Build a one-hour daily routine. 3. Share what I learn with a friend each week.');
    await page.fill('#f_link', 'https://docs.example.com/my-goals');
    await page.click('#sf button[type=submit]');
    await page.waitForSelector('.note.info');

    await ap.click('.nav a[data-k=subs]');
    await ap.waitForSelector('[data-rv]');
    await ap.click('[data-rv]');
    await ap.waitForSelector('#rf [data-d=approve]');
    check('review modal shows the supporting link', !!(await ap.$('.modal a[href^="https://docs.example.com"]')));
    try { await ap.click('#rf [data-d=approve]', { timeout: 8000 }); } catch (e) { console.log('APPROVE CLICK DETAIL: ' + e.message.slice(0, 900)); throw e; }
    await ap.waitForSelector('.overlay', { state: 'detached' });
    check('admin approves the submission', true);

    await page.goto(base + '/#/dashboard'); await page.reload();
    await page.waitForSelector('.hero'); await page.waitForTimeout(1300);
    const n2 = await page.$$eval('.stat b', els => els.map(e => e.textContent));
    check('dashboard progress updates after approval (1 / 99 / 1%)', n2.join('|') === '100|1|99|1%', n2.join('|'));
    check('current task is now Task 2 and available', /Task 2/.test(await page.textContent('.grid2 .card')) && !!(await page.$('[data-start]')));
    await page.screenshot({ path: SHOTS + '/10-dashboard-progress.png' });

    // User cannot see admin
    await page.goto(base + '/#/admin'); await page.reload();
    await page.waitForSelector('.hero');
    check('a normal user is bounced away from /admin', page.url().endsWith('#/dashboard'), page.url());

    // Profile
    await page.click('.nav a[data-k=profile]');
    await page.waitForSelector('#pf1');
    await page.fill('#pf1 #f_name', 'Ayesha R. Khan');
    await page.click('#pf1 button[type=submit]');
    await page.waitForFunction(() => document.querySelector('#sideName').textContent === 'Ayesha R. Khan');
    check('profile name update works and updates the sidebar', true);
    check('profile lists the completed task', /Task 1: Welcome to TaskPro/.test(await page.textContent('.main')));
    await page.fill('#pf2 #f_current', 'Secret123'); await page.fill('#pf2 #f_password', 'Brand9New'); await page.fill('#pf2 #f_confirm', 'Brand9New');
    await page.click('#pf2 button[type=submit]');
    await page.waitForFunction(() => /Password changed/.test(document.querySelector('#toasts').textContent));
    check('password change works', true);
    await page.screenshot({ path: SHOTS + '/11-profile.png', fullPage: true });

    // Admin task management
    await ap.click('.nav a[data-k=atasks]');
    await ap.waitForSelector('.tbl');
    await ap.click('#addT');
    await ap.waitForSelector('#tf');
    await ap.click('#tf button[type=submit]');
    await ap.waitForSelector('#tf .field.bad');
    check('add-task form validates input', true);
    await ap.fill('#tf #f_title', 'Bonus task from admin'); await ap.fill('#tf #f_description', 'A bonus task created in the admin panel test.');
    await ap.fill('#tf #f_instructions', 'Do the work\nWrite it up'); await ap.fill('#tf #f_requirements', 'Be honest');
    await ap.click('#tf button[type=submit]');
    await ap.waitForSelector('.overlay', { state: 'detached' });
    await ap.fill('#tq', 'Bonus'); await ap.waitForFunction(() => document.querySelectorAll('.tbl tbody tr').length === 1);
    check('admin adds a task and finds it by search', /Bonus task from admin/.test(await ap.textContent('.tbl')));
    await ap.click('[data-edit]'); await ap.waitForSelector('#tf');
    await ap.fill('#tf #f_title', 'Bonus task (edited)'); await ap.click('#tf button[type=submit]');
    await ap.waitForSelector('.overlay', { state: 'detached' });
    await ap.waitForFunction(() => /edited/.test(document.querySelector('.tbl').textContent));
    check('admin edits a task', true);
    await ap.click('[data-del]'); await ap.waitForSelector('[data-yes]'); await ap.click('[data-yes]');
    await ap.waitForFunction(() => !!document.querySelector('.empty'));
    check('admin deletes a task', true);
    await ap.click('.nav a[data-k=activity]'); await ap.waitForSelector('.list.rows');
    check('activity log shows events', (await ap.$$('.list.rows li')).length >= 8);
    await ap.screenshot({ path: SHOTS + '/12-admin-activity.png' });

    // Logout
    await page.click('.side [data-logout]');
    await page.waitForSelector('#lf');
    check('logout returns to login and shows a message', /logged out/.test(await page.textContent('.note.ok')));
    await page.goto(base + '/#/dashboard'); await page.reload();
    await page.waitForSelector('#lf');
    check('dashboard is not reachable after logout', page.url().endsWith('#/login'));
    await page.fill('#f_email', 'ayesha@example.com'); await page.fill('#f_password', 'Brand9New');
    await page.click('#lf button[type=submit]'); await page.waitForSelector('.hero');
    check('login works with the changed password', true);
    await page.click('.side [data-logout]'); await page.waitForSelector('#lf');

    // Forgot password flow
    await page.click('a[href="#/forgot"]'); await page.waitForSelector('#ff');
    await page.screenshot({ path: SHOTS + '/13-forgot.png' });
    await page.fill('#f_email', 'ayesha@example.com'); await page.click('#ff button[type=submit]');
    await page.waitForSelector('.result.ok');
    check('forgot password shows the success message', /reset link has been sent/.test(await page.textContent('.result')));
    const mp2 = await ctx.newPage(); await mp2.goto(base + '/dev/mailbox');
    const rlink = await mp2.$eval('article a[href*="reset-password"]', a => a.getAttribute('href')); await mp2.close();
    await page.goto(rlink); await page.reload();
    await page.waitForSelector('#pf');
    await page.fill('#f_password', 'weak'); await page.fill('#f_confirm', 'weak'); await page.click('#pf button[type=submit]');
    await page.waitForSelector('.field.bad');
    check('reset form rejects weak passwords', true);
    await page.fill('#f_password', 'Fresh2Start9'); await page.fill('#f_confirm', 'Fresh2Start9'); await page.click('#pf button[type=submit]');
    await page.waitForSelector('.result.ok');
    check('password reset succeeds and shows success', /Password updated/.test(await page.textContent('.result h2')));
    await page.click('.result a.btn'); await page.waitForSelector('#lf');
    await page.fill('#f_email', 'ayesha@example.com'); await page.fill('#f_password', 'Fresh2Start9'); await page.click('#lf button[type=submit]');
    await page.waitForSelector('.hero');
    check('login works with the reset password', true);
    await page.goto(rlink); await page.reload(); await page.waitForSelector('.result.bad');
    check('the reset link cannot be reused', /not valid/.test(await page.textContent('.result h2')));

    // Mobile
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const mp3 = await mctx.newPage(); watch(mp3);
    await mp3.goto(base + '/#/login'); await mp3.waitForSelector('#lf');
    await mp3.screenshot({ path: SHOTS + '/m1-login.png' });
    const noHScroll = async p => await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    check('mobile login has no horizontal scroll', await noHScroll(mp3));
    await mp3.fill('#f_email', 'ayesha@example.com'); await mp3.fill('#f_password', 'Fresh2Start9'); await mp3.click('#lf button[type=submit]');
    await mp3.waitForSelector('.hero'); await mp3.waitForTimeout(1300);
    check('mobile dashboard has no horizontal scroll', await noHScroll(mp3));
    await mp3.screenshot({ path: SHOTS + '/m2-dashboard.png' });
    await mp3.click('[data-menu]'); await mp3.waitForTimeout(400);
    check('mobile sidebar opens from the menu button', await mp3.$eval('.shell', s => s.classList.contains('open')));
    await mp3.screenshot({ path: SHOTS + '/m3-menu.png' });
    await mp3.click('.nav a[data-k=tasks]'); await mp3.waitForSelector('.tcard');
    check('mobile tasks page has no horizontal scroll', await noHScroll(mp3));
    await mp3.screenshot({ path: SHOTS + '/m4-tasks.png' });
    const mad = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const map_ = await mad.newPage(); watch(map_);
    await map_.goto(base + '/#/login'); await map_.waitForSelector('#lf');
    await map_.fill('#f_email', 'boss@example.com'); await map_.fill('#f_password', 'AdminPass123'); await map_.click('#lf button[type=submit]');
    await map_.waitForSelector('.stats.six'); await map_.waitForTimeout(1300);
    check('mobile admin overview has no horizontal scroll', await noHScroll(map_));
    await map_.screenshot({ path: SHOTS + '/m5-admin.png' });
    await map_.goto(base + '/#/admin/users'); await map_.waitForSelector('.tbl');
    check('mobile admin users table has no horizontal scroll', await noHScroll(map_));
    await map_.screenshot({ path: SHOTS + '/m6-admin-users.png' });

    // dark theme
    await page.click('[data-theme-btn]');
    await page.waitForTimeout(300);
    check('dark theme toggles', (await page.getAttribute('html', 'data-theme')) === 'dark');
    await page.screenshot({ path: SHOTS + '/14-dark-dashboard.png' });

    const real = errors.filter(e => !/Failed to load resource|^http (4\d\d)/.test(e));
    check('no unexpected JavaScript errors in the console', real.length === 0, real.slice(0, 4).join(' || '));
  } catch (e) {
    fail++; console.log('  FAIL  test crashed: ' + e.message.split('\n')[0]); console.log('  recent errors: ' + JSON.stringify(errors.slice(-8)));
    try { const pages = browser.contexts().flatMap(c => c.pages()); for (let i = 0; i < pages.length; i++) await pages[i].screenshot({ path: SHOTS + '/crash-' + i + '.png' }); } catch (_) { }
  } finally {
    await browser.close(); srv.kill();
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed\nScreenshots: ' + SHOTS);
  process.exit(fail ? 1 : 0);
})();
