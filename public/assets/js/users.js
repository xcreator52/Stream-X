/* STREAM X — customer app. No admin links or admin code paths exist here. */
import {
  $, $$, esc, clamp, fmtP, fmtPT, fmtDur, fmtDateTime, IC, CAT_ICON, CATEGORIES,
  api, State, refreshSession, UI, Sound, Scenes, avatarSVG, AVATARS,
  txCard, txList, videoCard, sponsorCard, bindMediaFallbacks, tickCountdowns,
  mountPlayer, shuffle, debounce, isTyping
} from './core.js';

const App = {
  route: 'home', param: '', videos: [], ads: [], daily: { video: 0, ad: 0 },
  wallet: null, settings: null, transactions: [], withdrawals: [],
  prefs: JSON.parse(localStorage.getItem('sx_prefs') || '{"sound":true,"pureBlack":true,"notifRewards":true}'),
  explore: { q: '', cat: 'All' }, txf: { type: 'all', status: 'all', q: '' },
  dirty: false, player: null, session: null, hbTimer: 0, stopWatch: null, scrollMem: {},
  authMode: 'login', // Track which tab is active
  backgroundRefresh: null // Interval handle for polling
};

const NAV = [['home', 'Home', 'home'], ['explore', 'Explore', 'compass'], ['rewards', 'Rewards', 'gift'], ['profile', 'Profile', 'user']];

function savePrefs() {
  localStorage.setItem('sx_prefs', JSON.stringify(App.prefs));
  Sound.setEnabled(App.prefs.sound);
  document.documentElement.dataset.theme = App.prefs.pureBlack ? 'black' : 'dim';
  paintSound();
}
function paintSound() {
  $('#soundBtn').innerHTML = IC(App.prefs.sound ? 'vol' : 'volX', 18);
  $('#soundBtn').setAttribute('aria-pressed', String(App.prefs.sound));
}

function buildChrome() {
  $('#chrome').hidden = false;
  $('#sideNav').innerHTML = NAV.map(([k, l, i]) => `<a class="snav" href="#/${k}" data-nav="${k}">${IC(i, 18)} ${l}</a>`).join('')
    + `<div class="sdiv"></div><div class="slabel">ACCOUNT</div><a class="snav" href="#/transactions" data-nav="transactions">${IC('history', 18)} Transaction History</a>`;
  $('#bottomnav').innerHTML = NAV.map(([k, l, i]) => `<a href="#/${k}" data-nav="${k}">${IC(i, 21)}<span>${l}</span></a>`).join('');
  $('#signOutBtn').innerHTML = IC('logout', 18);
  $('#signOutBtn').onclick = async () => {
    if (!await UI.confirm({ title: 'Sign out?', message: 'You will need to sign in again to continue earning.', confirmLabel: 'Sign out', icon: 'logout' })) return;
    await api('/auth/logout', { method: 'POST' });
    
    // Clear all state and show login immediately
    State.user = null;
    State.csrf = null;
    State.wallet = null;
    App.wallet = null;
    App.settings = null;
    App.transactions = [];
    App.withdrawals = [];
    App.videos = [];
    App.ads = [];
    App.dirty = false;
    
    // Stop any background refresh
    if (App.backgroundRefresh) clearInterval(App.backgroundRefresh);
    App.backgroundRefresh = null;
    
    // Show login form
    renderAuth('login');
  };
  $('#soundBtn').onclick = () => { App.prefs.sound = !App.prefs.sound; savePrefs(); if (App.prefs.sound) Sound.click(); };
  paintSound();
}

function paintBalances() {
  const w = App.wallet; if (!w) return;
  $('#balChip').innerHTML = `${IC('wallet', 14)}<span class="chip-amt">${fmtP(w.available)}</span>`;
  $('#sideAmt').textContent = fmtP(w.available);
  $$('[data-bind="avail"]').forEach(n => n.textContent = fmtP(w.available));
  $$('[data-bind="pending"]').forEach(n => n.textContent = fmtP(w.pending));
  $$('[data-bind="lifetime"]').forEach(n => n.textContent = fmtP(w.lifetime));
  const int = $('#availInt'), dec = $('#availDec');
  if (int) int.textContent = Math.floor(w.available / 100).toLocaleString('en-IN');
  if (dec) dec.textContent = '.' + String(w.available % 100).padStart(2, '0');
}

async function loadWallet() {
  const d = await api('/wallet');
  App.wallet = d.wallet; App.settings = d.settings; App.daily = d.daily; State.wallet = d.wallet;
  paintBalances();
}
async function loadCatalog() {
  const [v, a] = await Promise.all([api('/catalog/videos'), api('/catalog/ads')]);
  App.videos = v.videos; App.ads = a.ads; App.daily = { video: v.daily.used, ad: a.daily.used };
}
async function loadTransactions() { App.transactions = (await api('/wallet/transactions')).transactions; }
async function loadWithdrawals() { App.withdrawals = (await api('/wallet/withdrawals')).withdrawals; }

/** Background polling: silently refresh wallet + catalog every 5 seconds when logged in */
function startBackgroundRefresh() {
  if (App.backgroundRefresh) clearInterval(App.backgroundRefresh);
  App.backgroundRefresh = setInterval(async () => {
    if (!State.user) return;
    try {
      const beforePending = App.wallet?.pending || 0;
      
      // Refresh wallet & catalog in parallel
      await Promise.all([loadWallet(), loadCatalog()]);
      
      // If pending rewards decreased, notify user
      if (beforePending > 0 && App.wallet.pending < beforePending) {
        await loadTransactions();
        Sound.coin();
        if (App.prefs.notifRewards) UI.toast('success', 'Reward verified!', 'Pending earnings moved to your available balance.');
      }
      
      // Mark as needing re-render but don't force it unless on relevant page
      App.dirty = true;
    } catch (e) { /* Silent fail - network hiccup */ }
  }, 5000);
}

function suspensionBanner() {
  const s = State.user?.suspension; if (!s) return '';
  return `<div class="suspend-banner reveal" style="--d:0" role="status">
    <span class="sb-ic">${IC('ban', 19)}</span>
    <div class="sb-body"><div class="sb-t">Account suspended — earning &amp; withdrawals paused</div>
      <div class="sb-s">${esc(s.reason || 'Suspended')} · ${s.until ? `Restores in <b class="cd-chip" data-cd="${s.until}">…</b>` : 'Contact support to restore access.'}</div></div>
  </div>`;
}

/* ---------- auth ---------- */
function renderAuth(mode = 'login') {
  App.authMode = mode;
  $('#chrome').hidden = true;
  document.title = 'STREAM X — Sign in';
  $('#main').innerHTML = `<div class="auth-wrap">
    <div class="auth-brand"><span class="brand-mark" style="width:36px;height:36px"><svg width="18" height="18" viewBox="0 0 24 24" fill="#04160B"><path d="M7 4.8v14.4c0 .9 1 1.5 1.8 1L20 13c.8-.5.8-1.6 0-2.1L8.8 3.8C8 3.3 7 3.9 7 4.8Z"/></svg></span> STREAM <span style="color:var(--mint)">X</span></div>
    <div class="card">
      <div class="auth-tabs"><button data-mode="login" class="${mode === 'login' ? 'on' : ''}">Sign in</button><button data-mode="register" class="${mode === 'register' ? 'on' : ''}">Create account</button></div>
      <form id="authForm" novalidate>
        ${mode === 'register' ? `<div class="field"><label for="aName">Full name</label><input class="input"This is a great UI cleanup. We are removing the technical clutter from the player view and making the Profile card look like a premium app dashboard instead of a data dump.

Here is the summary of changes:
1.  **Player View (`watch`)**: Removed the "Watch Reward" panel, timer progress bars, and the manual "Shuffle" button. The recommendations now shuffle automatically in the background on every load.
2.  **Profile View**: Redesigned completely. Merged the messy text info into a clean header row. Combined the three separate balance tiles into one unified "Wallet Card" canvas with better typography.

---

## Complete `public/assets/js/users.js`

```javascript
/* STREAM X — customer app. No admin links or admin code paths exist here. */
import {
  $, $$, esc, clamp, fmtP, fmtPT, fmtDur, fmtDateTime, IC, CAT_ICON, CATEGORIES,
  api, State, refreshSession, UI, Sound, Scenes, avatarSVG, AVATARS,
  txCard, txList, videoCard, sponsorCard, bindMediaFallbacks, tickCountdowns,
  mountPlayer, shuffle, debounce, isTyping
} from './core.js';

const App = {
  route: 'home', param: '', videos: [], ads: [], daily: { video: 0, ad: 0 },
  wallet: null, settings: null, transactions: [], withdrawals: [],
  prefs: JSON.parse(localStorage.getItem('sx_prefs') || '{"sound":true,"pureBlack":true,"notifRewards":true}'),
  explore: { q: '', cat: 'All' }, txf: { type: 'all', status: 'all', q: '' },
  dirty: false, player: null, session: null, hbTimer: 0, stopWatch: null, scrollMem: {},
  authMode: 'login', // Track which tab is active
  backgroundRefresh: null // Interval handle for polling
};

const NAV = [['home', 'Home', 'home'], ['explore', 'Explore', 'compass'], ['rewards', 'Rewards', 'gift'], ['profile', 'Profile', 'user']];

function savePrefs() {
  localStorage.setItem('sx_prefs', JSON.stringify(App.prefs));
  Sound.setEnabled(App.prefs.sound);
  document.documentElement.dataset.theme = App.prefs.pureBlack ? 'black' : 'dim';
  paintSound();
}
function paintSound() {
  $('#soundBtn').innerHTML = IC(App.prefs.sound ? 'vol' : 'volX', 18);
  $('#soundBtn').setAttribute('aria-pressed', String(App.prefs.sound));
}

function buildChrome() {
  $('#chrome').hidden = false;
  $('#sideNav').innerHTML = NAV.map(([k, l, i]) => `<a class="snav" href="#/${k}" data-nav="${k}">${IC(i, 18)} ${l}</a>`).join('')
    + `<div class="sdiv"></div><div class="slabel">ACCOUNT</div><a class="snav" href="#/transactions" data-nav="transactions">${IC('history', 18)} Transaction History</a>`;
  $('#bottomnav').innerHTML = NAV.map(([k, l, i]) => `<a href="#/${k}" data-nav="${k}">${IC(i, 21)}<span>${l}</span></a>`).join('');
  $('#signOutBtn').innerHTML = IC('logout', 18);
  $('#signOutBtn').onclick = async () => {
    if (!await UI.confirm({ title: 'Sign out?', message: 'You will need to sign in again to continue earning.', confirmLabel: 'Sign out', icon: 'logout' })) return;
    await api('/auth/logout', { method: 'POST' });
    
    // Clear all state and show login immediately
    State.user = null;
    State.csrf = null;
    State.wallet = null;
    App.wallet = null;
    App.settings = null;
    App.transactions = [];
    App.withdrawals = [];
    App.videos = [];
    App.ads = [];
    App.dirty = false;
    
    // Stop any background refresh
    if (App.backgroundRefresh) clearInterval(App.backgroundRefresh);
    App.backgroundRefresh = null;
    
    // Show login form
    renderAuth('login');
  };
  $('#soundBtn').onclick = () => { App.prefs.sound = !App.prefs.sound; savePrefs(); if (App.prefs.sound) Sound.click(); };
  paintSound();
}

function paintBalances() {
  const w = App.wallet; if (!w) return;
  $('#balChip').innerHTML = `${IC('wallet', 14)}<span class="chip-amt">${fmtP(w.available)}</span>`;
  $('#sideAmt').textContent = fmtP(w.available);
  $$('[data-bind="avail"]').forEach(n => n.textContent = fmtP(w.available));
  $$('[data-bind="pending"]').forEach(n => n.textContent = fmtP(w.pending));
  $$('[data-bind="lifetime"]').forEach(n => n.textContent = fmtP(w.lifetime));
  const int = $('#availInt'), dec = $('#availDec');
  if (int) int.textContent = Math.floor(w.available / 100).toLocaleString('en-IN');
  if (dec) dec.textContent = '.' + String(w.available % 100).padStart(2, '0');
}

async function loadWallet() {
  const d = await api('/wallet');
  App.wallet = d.wallet; App.settings = d.settings; App.daily = d.daily; State.wallet = d.wallet;
  paintBalances();
}
async function loadCatalog() {
  const [v, a] = await Promise.all([api('/catalog/videos'), api('/catalog/ads')]);
  App.videos = v.videos; App.ads = a.ads; App.daily = { video: v.daily.used, ad: a.daily.used };
}
async function loadTransactions() { App.transactions = (await api('/wallet/transactions')).transactions; }
async function loadWithdrawals() { App.withdrawals = (await api('/wallet/withdrawals')).withdrawals; }

/** Background polling: silently refresh wallet + catalog every 5 seconds when logged in */
function startBackgroundRefresh() {
  if (App.backgroundRefresh) clearInterval(App.backgroundRefresh);
  App.backgroundRefresh = setInterval(async () => {
    if (!State.user) return;
    try {
      const beforePending = App.wallet?.pending || 0;
      
      // Refresh wallet & catalog in parallel
      await Promise.all([loadWallet(), loadCatalog()]);
      
      // If pending rewards decreased, notify user
      if (beforePending > 0 && App.wallet.pending < beforePending) {
        await loadTransactions();
        Sound.coin();
        if (App.prefs.notifRewards) UI.toast('success', 'Reward verified!', 'Pending earnings moved to your available balance.');
      }
      
      // Mark as needing re-render but don't force it unless on relevant page
      App.dirty = true;
    } catch (e) { /* Silent fail - network hiccup */ }
  }, 5000);
}

function suspensionBanner() {
  const s = State.user?.suspension; if (!s) return '';
  return `<div class="suspend-banner reveal" style="--d:0" role="status">
    <span class="sb-ic">${IC('ban', 19)}</span>
    <div class="sb-body"><div class="sb-t">Account suspended — earning &amp; withdrawals paused</div>
      <div class="sb-s">${esc(s.reason || 'Suspended')} · ${s.until ? `Restores in <b class="cd-chip" data-cd="${s.until}">…</b>` : 'Contact support to restore access.'}</div></div>
  </div>`;
}

/* ---------- auth ---------- */
function renderAuth(mode = 'login') {
  App.authMode = mode;
  $('#chrome').hidden = true;
  document.title = 'STREAM X — Sign in';
  $('#main').innerHTML = `<div class="auth-wrap">
    <div class="auth-brand"><span class="brand-mark" style="width:36px;height:36px"><svg width="18" height="18" viewBox="0 0 24 24" fill="#04160B"><path d="M7 4.8v14.4c0 .9 1 1.5 1.8 1L20 13c.8-.5.8-1.6 0-2.1L8.8 3.8C8 3.3 7 3.9 7 4.8Z"/></svg></span> STREAM <span style="color:var(--mint)">X</span></div>
    <div class="card">
      <div class="auth-tabs"><button data-mode="login" class="${mode === 'login' ? 'on' : ''}">Sign in</button><button data-mode="register" class="${mode === 'register' ? 'on' : ''}">Create account</button></div>
      <form id="authForm" novalidate>
        ${mode === 'register' ? `<div class="field"><label for="aName">Full name</label><input class="input" id="aName" autocomplete="name" maxlength="30"><div class="ferr" data-err="name"></div></div>` : ''}
        <div class="field"><label for="aEmail">Email</label><input class="input" id="aEmail" type="email" autocomplete="email" inputmode="email"><div class="ferr" data-err="email"></div></div>
        <div class="field"><label for="aPass">Password</label><input class="input" id="aPass" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}"><div class="ferr" data-err="password"></div></div>
        ${mode === 'register' ? `<div class="field"><label for="aUpi">UPI ID (optional)</label><input class="input mono" id="aUpi" placeholder="name@bank" autocomplete="off"><div class="ferr" data-err="upiId"></div></div>` : ''}
        <div class="ferr" data-err="_" style="margin-bottom:8px"></div>
        <button class="btn btn-primary btn-block" type="submit">${mode === 'login' ? 'Sign in' : 'Create account'}</button>
      </form>
    </div>
    <p class="footnote">Rewards, ads and UPI payouts in this deployment are simulated.<br>No real money moves. Do not enter real banking credentials.</p>
  </div>`;
  $$('.auth-tabs button').forEach(b => b.onclick = () => renderAuth(b.dataset.mode));
  $('#authForm').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true;
    $$('.ferr').forEach(n => n.textContent = '');
    const body = { email: $('#aEmail').value.trim(), password: $('#aPass').value, scope: 'user' };
    if (mode === 'register') { body.name = $('#aName').value.trim(); body.upiId = $('#aUpi').value.trim().toLowerCase(); }
    try {
      const d = await api(mode === 'login' ? '/auth/login' : '/auth/register', { method: 'POST', body });
      State.user = d.user; State.csrf = d.csrf; State.wallet = d.wallet;
      Sound.success(); 
      
      // Build chrome and start background refresh AFTER successful login
      savePrefs(); buildChrome();
      await Promise.all([loadWallet(), loadCatalog(), loadTransactions()]);
      startBackgroundRefresh(); // <-- NEW
      
      if (!location.hash) history.replaceState(null, '', '#/home');
      render();
    } catch (err) {
      btn.disabled = false;
      if (err.fields) for (const [k, v] of Object.entries(err.fields)) { const n = $(`[data-err="${k}"]`); if (n) n.textContent = v; }
      const g = $('[data-err="_"]'); if (g) g.textContent = err.message;
      Sound.error();
    }
  };
}

/* ---------- views ---------- */
const Views = {
  home() {
    return `<h1 class="home-head reveal" style="--d:0">Videos watched now</h1>
      ${App.videos.length ? `<div class="vgrid reveal" style="--d:1">${App.videos.map(videoCard).join('')}</div>`
        : `<div class="card"><div class="empty"><div class="empty-ic">${IC('film', 26)}</div><h4>No videos yet</h4><p>The catalogue is empty. Check back soon.</p></div></div>`}`;
  },
  explore() {
    return `<div class="page-head reveal" style="--d:0"><div><h1 class="page-title">Explore</h1><div class="page-sub">Search the library &amp; browse categories.</div></div></div>
      <div class="reveal" style="--d:1"><div class="search-wrap">${IC('search', 16)}<input class="input" id="exploreQ" placeholder="Search videos…" value="${esc(App.explore.q)}"></div></div>
      <div class="preset-row reveal" style="--d:2;margin-top:12px">${['All', ...CATEGORIES].map(c => `<button class="pchip ${App.explore.cat === c ? 'on' : ''}" data-cat="${esc(c)}">${c === 'All' ? IC('compass', 13) : IC(CAT_ICON[c], 13)} ${esc(c)}</button>`).join('')}</div>
      <div id="exploreResults" class="reveal" style="--d:3">${exploreResults()}</div>`;
  },
  rewards() {
    const w = App.wallet, s = App.settings, blocked = !!State.user.suspension;
    const pend = App.transactions.filter(t => t.status === 'pending').sort((a, b) => a.releaseAt - b.releaseAt);
    const recent = App.transactions.slice(0, 4);
    const eligible = [...App.videos].sort((a, b) => (b.earnedToday ? 0 : 1) - (a.earnedToday ? 0 : 1)).slice(0, 8);
    return `<div class="page-head reveal" style="--d:0"><div><h1 class="page-title">Rewards</h1><div class="page-sub">Watch, earn &amp; withdraw.</div></div>
        <a class="btn btn-ghost btn-sm" href="#/transactions">${IC('history', 15)} History</a></div>
      <section class="wallet-card reveal" style="--d:1">
        <div class="wallet-top"><span class="wallet-lbl">${IC('wallet', 14)} TOTAL AVAILABLE EARNINGS</span></div>
        <div class="wallet-amt num"><span class="cur">₹</span><span class="int" id="availInt">${Math.floor(w.available / 100).toLocaleString('en-IN')}</span><span class="dec" id="availDec">.${String(w.available % 100).padStart(2, '0')}</span></div>
        <div class="wallet-stats">
          <div class="wstat"><span class="k"><span class="dot" style="background:var(--amber)"></span>Pending</span><span class="v num"><span data-bind="pending">${fmtP(w.pending)}</span>${pend[0] ? `<span class="cd-chip" data-cd="${pend[0].releaseAt}">…</span>` : ''}</span></div>
          <div class="wstat"><span class="k"><span class="dot" style="background:var(--mint)"></span>Lifetime earnings</span><span class="v num" data-bind="lifetime">${fmtP(w.lifetime)}</span></div>
        </div>
        <div class="wallet-actions"><button class="btn btn-white" data-act="withdraw">${IC('rupee', 16)} Withdraw via UPI ${IC('arrowUR', 15)}</button><span class="wallet-note">Min ${fmtPT(s.minWithdraw)}</span></div>
      </section>
      <div class="earn-grid reveal" style="--d:2">
        <button class="earn-tile ${blocked ? 'off' : ''}" data-act="earn-videos"><span class="earn-ic">${IC('play', 20)}</span><span class="t">Watch Videos</span><span class="s">${blocked ? 'Paused — account suspended' : 'Auto-credited on completion'}</span><span class="amt num">+${fmtP(s.videoReward)} ${IC('chevR', 16)}</span></button>
        <button class="earn-tile ads ${blocked ? 'off' : ''}" data-act="earn-ads"><span class="earn-ic">${IC('tv', 20)}</span><span class="t">Watch Ads</span><span class="s">${blocked ? 'Paused — account suspended' : 'Full view required'}</span><span class="amt num">+${fmtP(s.adReward)} ${IC('chevR', 16)}</span></button>
      </div>
      <div class="limit-strip reveal" style="--d:3">
        <div class="limit-box"><div class="k"><span>VIDEO REWARDS TODAY</span><b>${App.daily.video}/${s.dailyVideoLimit}</b></div><div class="meter"><div class="meter-fill" style="width:${clamp(App.daily.video / s.dailyVideoLimit * 100, 0, 100)}%"></div></div></div>
        <div class="limit-box"><div class="k"><span>AD REWARDS TODAY</span><b>${App.daily.ad}/${s.dailyAdLimit}</b></div><div class="meter"><div class="meter-fill blue" style="width:${clamp(App.daily.ad / s.dailyAdLimit * 100, 0, 100)}%"></div></div></div>
      </div>
      ${pend.length ? `<section class="section reveal" style="--d:4"><div class="section-head"><h2 class="section-title">${IC('timer', 17)} Verifying now</h2><span class="chip chip-amber">${pend.length} pending</span></div><div class="rowlist">${pend.map(txCard).join('')}</div></section>` : ''}
      <section class="section reveal" style="--d:5"><div class="section-head"><h2 class="section-title">${IC('flame', 17)} Keep earning</h2><button class="link-more" data-act="earn-videos">All videos ${IC('chevR', 14)}</button></div>
        ${eligible.length ? `<div class="hrow">${eligible.map(videoCard).join('')}</div>` : '<p class="dim">No videos available.</p>'}</section>
      <section class="section reveal" style="--d:6"><div class="section-head"><h2 class="section-title">${IC('history', 17)} Recent transactions</h2><a class="link-more" href="#/transactions">View all ${IC('chevR', 14)}</a></div>
        ${recent.length ? `<div class="rowlist">${recent.map(txCard).join('')}</div>` : `<div class="card"><div class="empty"><div class="empty-ic">${IC('history', 24)}</div><h4>No transactions yet</h4><p>Watch your first video to start earning.</p></div></div>`}</section>
      <p class="footnote reveal" style="--d:7">Balances are stored server-side against your account.<br>Payouts in this deployment are simulated — no real UPI transfer occurs.</p>`;
  },
  transactions() {
    const f = App.txf;
    return `<div class="page-head reveal" style="--d:0"><div style="display:flex;gap:10px;align-items:flex-start">
        <a class="icon-btn" href="#/rewards" aria-label="Back">${IC('arrowL', 17)}</a>
        <div><h1 class="page-title">Transaction History</h1><div class="page-sub">${App.transactions.length} transactions</div></div></div></div>
      <div class="filters reveal" style="--d:1">
        <div class="search-wrap">${IC('search', 15)}<input class="input" id="txQ" placeholder="Search ID or description…" value="${esc(f.q)}"></div>
        <select class="input" id="txType"><option value="all">All types</option>${['video', 'ad', 'bonus', 'withdrawal', 'reversal'].map(k => `<option value="${k}" ${f.type === k ? 'selected' : ''}>${k[0].toUpperCase() + k.slice(1)}</option>`).join('')}</select>
        <select class="input" id="txStatus"><option value="all">All statuses</option>${['pending', 'completed', 'processing', 'failed', 'reversed'].map(k => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${k[0].toUpperCase() + k.slice(1)}</option>`).join('')}</select>
      </div>
      <div id="txList" class="reveal" style="--d:2">${txList(filterTx())}</div>`;
  },
  profile() {
    const u = State.user, w = App.wallet;
    const sw = (key, label, sub, icon) => `<div class="setting-row"><span class="set-ic">${IC(icon, 17)}</span><div class="grow"><div class="st">${label}</div><div class="ss">${sub}</div></div><button class="switch" role="switch" aria-checked="${App.prefs[key]}" data-pref="${key}" aria-label="${label}"></button></div>`;
    
    return `<div class="page-head reveal" style="--d:0"><div><h1 class="page-title">Profile</h1><div class="page-sub">Your account &amp; preferences.</div></div></div>
      
      <!-- UNIFIED PROFILE CARD -->
      <section class="card reveal" style="--d:1;padding:0;overflow:hidden;border:none;background:transparent">
        
        <!-- Top Header Section -->
        <div class="profile-hero-section">
          <div class="ph-left">
            <span class="avatar-lg">${avatarSVG(u.avatar, 64)}</span>
            <div class="ph-info">
              <div class="ph-name">${esc(u.name)}</div>
              <div class="ph-meta">
                <span class="chip ${u.suspension ? 'chip-red' : 'chip-green'}" style="font-size:10px;padding:2px 8px">${IC(u.suspension ? 'ban' : 'checkCircle', 10)} ${u.suspension ? 'Suspended' : 'Active'}</span>
                <span class="ph-id mono">${esc(u.id)}</span>
              </div>
            </div>
          </div>
          <button class="btn btn-ghost btn-sm ph-edit" data-act="edit-profile">${IC('edit', 14)} Edit</button>
        </div>

        <!-- Unified Wallet Canvas -->
        <div class="unified-wallet-card">
          <div class="uw-header">
            <span class="uw-label">${IC('wallet', 14)} CURRENT BALANCE</span>
            <span class="uw-action" data-act="withdraw">Withdraw ${IC('chevR', 12)}</span>
          </div>
          <div class="uw-amount">
            <span class="cur">₹</span><span class="val">${Math.floor(w.available / 100).toLocaleString('en-IN')}<small>.${String(w.available % 100).padStart(2, '0')}</small></span>
          </div>
          <div class="uw-stats">
            <div class="uw-stat">
              <span class="k">Lifetime Earned</span>
              <span class="v pos">${fmtP(w.lifetime)}</span>
            </div>
            <div class="uw-divider"></div>
            <div class="uw-stat">
              <span class="k">Total Withdrawn</span>
              <span class="v neg">${fmtP(w.withdrawn)}</span>
            </div>
          </div>
        </div>

        <!-- Settings List -->
        <div class="settings-list-card">
           <div class="slc-header">${IC('sliders', 16)} Preferences</div>
           ${sw('notifRewards', 'Reward notifications', 'Toasts when rewards credit or verify', 'gift')}
           ${sw('pureBlack', 'Pure black theme', 'Off = dim charcoal', 'moon')}
           ${sw('sound', 'Sound effects', 'Clicks, reward chimes & countdown ticks', 'vol')}
           
           <div class="setting-row" style="border-top:1px solid var(--line);margin-top:8px;padding-top:16px">
             <span class="set-ic">${IC('lock', 17)}</span>
             <div class="grow"><div class="st">Change password</div><div class="ss">Signs out your other devices</div></div>
             <button class="btn btn-ghost btn-sm" data-act="change-pass">Update</button>
           </div>
        </div>

      </section>

      <!-- Withdrawals List -->
      <section class="card reveal" style="--d:2;margin-top:14px">
        <div class="section-head" style="margin-bottom:2px"><h2 class="section-title">${IC('send', 16)} Withdrawal History</h2><button class="link-more" data-act="withdraw">New Request ${IC('chevR', 14)}</button></div>
        ${App.withdrawals.length ? `<div class="rowlist">${App.withdrawals.slice(0, 5).map(x => `<div class="list-item"><span class="tx-ic withdrawal">${IC('arrowUR', 17)}</span><div class="grow"><div class="li-title num">${fmtP(x.amount)}</div><div class="li-sub mono">${esc(x.upiId)} · ${fmtDateTime(x.createdAt)}</div>${x.reason ? `<div class="li-sub" style="color:#FF8A94">${esc(x.reason)}</div>` : ''}</div><span class="chip st-${x.status === 'approved' ? 'completed' : x.status === 'rejected' ? 'failed' : 'processing'}">${x.status}</span></div>`).join('')}</div>` : '<p class="fhint">No withdrawal requests yet.</p>'}
      </section>
      
      <p class="footnote reveal" style="--d:3">Rewards, ads and UPI payouts in this deployment are simulated.<br>No real money moves. Do not enter real banking credentials.</p>`;
  },
  watch(id) {
    const back = `<div class="reveal" style="--d:0;margin-bottom:10px"><button class="link-more" data-act="back">${IC('arrowL', 15)} Back</button></div>`;
    const v = App.videos.find(x => x.id === id);
    if (State.user.suspension) return `<div class="watch-wrap">${back}
      <div class="card"><div class="empty"><div class="empty-ic" style="border-style:solid;border-color:rgba(255,77,94,.45);color:#FF8A94">${IC('ban', 26)}</div><h4>Playback paused</h4><p>${esc(State.user.suspension.reason || 'Account suspended')}</p></div></div></div>`;
    if (!v) return `<div class="watch-wrap">${back}
      <div class="card"><div class="empty"><div class="empty-ic">${IC('ban', 26)}</div><h4>Video unavailable</h4><p>It may have been removed.</p><a class="btn btn-primary btn-sm" href="#/home">Browse videos</a></div></div></div>`;
    
    // Auto-shuffle recommendations without manual button
    const others = shuffle(App.videos.filter(x => x.id !== id));
    
    const media = v.sourceUrl
      ? `<video id="pvVideo" src="${esc(v.sourceUrl)}" ${v.posterUrl ? `poster="${esc(v.posterUrl)}"` : ''} playsinline preload="metadata"></video>`
      : `<canvas id="pvCanvas" aria-label="Playback of ${esc(v.title)}"></canvas>`;
      
    return `<div class="watch-wrap">${back}
      <section class="reveal" style="--d:1">
        <div class="watch-stage">${media}
          <div class="pv-top"><span class="chip chip-green">+${fmtP(v.reward)}</span><span class="chip chip-gray">${IC('eye', 11)} ${v.sourceUrl ? 'STREAM' : 'DEMO STREAM'}</span></div>
          <div class="pv-center" id="pvCenter"></div>
          <div class="pv-bottom"><button class="pv-btn" id="pvPlay" aria-label="Play">${IC('play', 16)}</button>
            <div class="track" id="pvTrack" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuemax="${v.duration}" aria-valuenow="0"><div class="base"></div><div class="frontier" id="pvFront"></div><div class="pos" id="pvPos"></div><div class="knob" id="pvKnob"></div></div>
            <span class="pv-time" id="pvTime">0:00 / ${fmtDur(v.duration)}</span></div>
        </div>
        <h1 class="watch-title">${esc(v.title)}</h1>
        <div class="watch-sub">${IC(CAT_ICON[v.category] || 'film', 13)} ${esc(v.category)} · ${fmtDur(v.duration)} · reward at ${fmtDur(v.requiredSeconds)}</div>
      </section>
      
      ${App.ads.length ? `<section class="section reveal" style="--d:2"><div class="section-head"><h2 class="section-title">${IC('mega', 17)} Sponsored</h2><span class="chip chip-amber" style="font-size:9.5px">ADS</span></div><div class="sponsor-grid" id="spGrid">${App.ads.map(sponsorCard).join('')}</div></section>` : ''}
      
      <section class="section reveal" style="--d:3"><div class="section-head"><h2 class="section-title">${IC('spark', 17)} Up Next</h2></div>
        <div class="vgrid" id="recGrid">${others.length ? others.map(videoCard).join('') : '<p class="dim">No other videos yet.</p>'}</div></section>
    </div>`;
  }
};

function exploreResults() {
  const { q, cat } = App.explore;
  let list = App.videos;
  if (cat !== 'All') list = list.filter(v => v.category === cat);
  if (q.trim()) { const s = q.trim().toLowerCase(); list = list.filter(v => (v.title + ' ' + v.description + ' ' + v.category).toLowerCase().includes(s)); }
  return list.length ? `<div class="vgrid">${list.map(videoCard).join('')}</div>`
    : `<div class="card"><div class="empty"><div class="empty-ic">${IC('search', 24)}</div><h4>No results</h4><p>Try another keyword or category.</p><button class="btn btn-ghost btn-sm" data-act="explore-clear">Clear filters</button></div></div>`;
}
function filterTx() {
  const f = App.txf; let list = App.transactions;
  if (f.type !== 'all') list = list.filter(t => t.type === f.type);
  if (f.status !== 'all') list = list.filter(t => t.status === f.status);
  if (f.q.trim()) { const q = f.q.trim().toLowerCase(); list = list.filter(t => (t.id + ' ' + t.description).toLowerCase().includes(q)); }
  return list;
}

/* ---------- watch session ---------- */
async function startWatch(id) {
  if (State.user.suspension) return;
  const root = $('#main');
  if (!$('#pvCanvas', root) && !$('#pvVideo', root)) return;
  const v = App.videos.find(x => x.id === id); if (!v) return;

  let sess;
  try { sess = await api('/earn/sessions', { method: 'POST', body: { kind: 'video', contentId: id } }); }
  catch (e) { return; } // Silent fail or redirect handled elsewhere
  App.session = sess.session;

  const player = mountPlayer(root, {
    durationMs: v.duration * 1000, requiredMs: sess.session.requiredMs,
    draw: Scenes.make(v.theme, v.seed), videoEl: $('#pvVideo', root),
    onProgress: ({ frontierMs }) => {} // Progress tracking still happens internally
  });
  App.player = player;

  let credited = false, sending = false;
  async function beat() {
    if (!App.session || credited || sending) return;
    sending = true;
    try {
      const r = await api(`/earn/sessions/${App.session.id}/heartbeat`, { method: 'POST', body: { positionMs: Math.round(player.frontier) } });
      if (r.credited && !credited) {
        credited = true;
        Sound.success();
        if (App.prefs.notifRewards) UI.toast('success', 'Video completed!', `${fmtP(r.reward)} added to your wallet.`);
        
        // Silently refresh wallet & transactions in background
        await Promise.all([loadWallet(), loadTransactions()]);
        App.dirty = true;
      }
    } catch (e) {
      if (e.code === 'ACCOUNT_SUSPENDED') player.pause();
    } finally { sending = false; }
  }
  App.hbTimer = setInterval(beat, 3000);
  App.stopWatch = async () => {
    clearInterval(App.hbTimer); App.hbTimer = 0;
    await beat();
    player.destroy();
    if (App.session && !credited) { try { await api(`/earn/sessions/${App.session.id}/abandon`, { method: 'POST' }); } catch {} }
    App.session = null; App.player = null;
  };
}

/* ---------- ad modal ---------- */
async function openAd(adId) {
  const a = App.ads.find(x => x.id === adId); if (!a) return;
  let sess;
  try { sess = await api('/earn/sessions', { method: 'POST', body: { kind: 'ad', contentId: adId } }); }
  catch (e) { UI.toast('error', 'Cannot start ad', e.message); return; }
  const dlg = UI.modal({
    size: 'lg', label: 'Advertisement — ' + a.advertiser,
    beforeClose: () => {
      UI.confirm({ title: 'Leave advertisement?', message: 'You must watch the full ad to earn. Progress will be lost.', confirmLabel: 'Leave', danger: true })
        .then(ok => ok && UI.closeModal());
      return false;
    }
  });
  dlg.innerHTML = `<div class="dialog-head"><div><div class="dialog-title">${esc(a.advertiser)}</div><div class="dialog-sub">${esc(a.tagline)} · ${a.duration}s <span class="chip chip-amber">ADVERTISEMENT</span></div></div><button class="icon-btn" data-close>${IC('x', 17)}</button></div>
    <div class="player-wrap"><canvas id="pvCanvas"></canvas>
      <div class="pv-top"><span class="chip chip-green">+${fmtP(a.reward)} reward</span><span class="ad-count" id="adCount">${fmtDur(a.duration)}</span></div>
      <div class="pv-center" id="pvCenter"></div>
      <div class="pv-bottom"><button class="pv-btn" id="pvPlay">${IC('play', 16)}</button><div class="track noseek"><div class="base"></div><div class="pos" id="pvPos"></div></div><span class="pv-time" id="pvTime">0:00 / ${fmtDur(a.duration)}</span></div></div>
    <div class="earn-panel" id="adPanel"><div class="earn-row"><div class="earn-info"><div class="k">Ad reward</div><div class="v">+${fmtP(a.reward)}</div><div class="s" id="adStatus">${sess.eligible ? 'Watch the full ad, then claim.' : esc(sess.reason)}</div></div>
      <button class="btn btn-primary" id="claimBtn" disabled>${IC('lock', 15)} Watch ${a.duration}s</button></div>
      <div class="earn-meter"><div class="lbl"><span id="adLbl">0s / ${a.duration}s</span><span>no skipping</span></div><div class="meter"><div class="meter-fill blue" id="adFill" style="width:0%"></div></div></div></div>`;
  $('[data-close]', dlg).onclick = () => UI.requestClose();

  const totalMs = a.duration * 1000;
  const player = mountPlayer(dlg, {
    durationMs: totalMs, requiredMs: totalMs, seekable: false,
    draw: Scenes.make('ad', a.id, { hue: a.hue, pattern: a.pattern, letter: a.advertiser.charAt(0).toUpperCase() }),
    onProgress: ({ positionMs, frontierMs, completed }) => {
      $('#adFill', dlg).style.width = clamp(frontierMs / totalMs * 100, 0, 100) + '%';
      $('#adLbl', dlg).textContent = `${Math.floor(positionMs / 1000)}s / ${a.duration}s`;
      $('#adCount', dlg).textContent = fmtDur(Math.max(0, Math.ceil((totalMs - positionMs) / 1000)));
      const btn = $('#claimBtn', dlg);
      if (completed && sess.eligible && btn && btn.disabled) { btn.disabled = false; btn.innerHTML = `${IC('rupee', 15)} Claim ${fmtP(a.reward)}`; }
    }
  });
  const timer = setInterval(async () => {
    try { await api(`/earn/sessions/${sess.session.id}/heartbeat`, { method: 'POST', body: { positionMs: Math.round(player.frontier) } }); } catch {}
  }, 3000);
  UI.setCleanup(() => { clearInterval(timer); player.destroy(); });

  $('#claimBtn', dlg).onclick = async () => {
    const btn = $('#claimBtn', dlg); btn.disabled = true;
    try {
      const r = await api(`/earn/sessions/${sess.session.id}/claim`, { method: 'POST' });
      Sound.success();
      const panel = $('#adPanel', dlg);
      panel.classList.add('success');
      panel.innerHTML = `<div class="earn-row"><div class="earn-info"><div class="k" style="color:var(--mint)">Reward claimed</div><div class="v">+${fmtP(r.reward)} pending</div><div class="s">Verifies in ${App.settings.pendingVerifySeconds}s · <span class="mono">${esc(r.transactionId)}</span></div></div>${IC('checkCircle', 34, 'pos')}</div>
        <div style="display:flex;gap:9px;margin-top:13px"><button class="btn btn-ghost btn-sm" data-close2>Done</button></div>`;
      $('[data-close2]', dlg).onclick = () => UI.closeModal();
      
      // Silently refresh everything after claiming
      await Promise.all([loadWallet(), loadTransactions(), loadCatalog()]);
      App.dirty = true;
    } catch (e) { btn.disabled = false; UI.toast('error', 'Claim failed', e.message); }
  };
}

/* ---------- lists, withdrawal, profile dialogs ---------- */
function openList(kind) {
  const blocked = !!State.user.suspension;
  const items = kind === 'video' ? App.videos : App.ads;
  const rows = items.map(x => kind === 'video'
    ? `<div class="list-item"><img class="thumb-sm" src="${x.posterUrl || Scenes.thumb(x.theme, x.seed)}" alt=""><div class="grow"><div class="li-title">${esc(x.title)}</div><div class="li-sub">${fmtDur(x.duration)} · credits at ${fmtDur(x.requiredSeconds)}</div></div>
        <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">${x.earnedToday ? '<span class="chip chip-green">Earned</span>' : `<span class="chip chip-green">+${fmtPT(x.reward)}</span>`}<button class="btn btn-primary btn-sm" data-video="${esc(x.id)}">${IC('play', 13)} Watch</button></div></div>`
    : `<div class="list-item"><img class="thumb-sm" src="${Scenes.thumb('ad', x.id, 400, 225, 2.5, { hue: x.hue, pattern: x.pattern, letter: x.advertiser[0] })}" alt=""><div class="grow"><div class="li-title">${esc(x.advertiser)}</div><div class="li-sub">${esc(x.tagline)} · ${x.duration}s</div></div>
        <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">${x.earnedToday ? '<span class="chip chip-green">Earned</span>' : `<span class="chip chip-green">+${fmtPT(x.reward)}</span>`}<button class="btn btn-primary btn-sm" data-ad="${esc(x.id)}">${IC('tv', 13)} Watch</button></div></div>`).join('');
  const dlg = UI.modal({
    size: 'lg', label: kind === 'video' ? 'Watch videos' : 'Watch ads',
    html: `<div class="dialog-head"><div><div class="dialog-title">${kind === 'video' ? 'Watch Videos · Earn' : 'Watch Ads · Earn'}</div><div class="dialog-sub">${kind === 'video' ? 'Rewards credit automatically to your available balance.' : 'Full view required, then claim to pending.'}</div></div><button class="icon-btn" data-close>${IC('x', 17)}</button></div>
      ${blocked ? `<div class="suspend-banner"><span class="sb-ic">${IC('ban', 18)}</span><div class="sb-body"><div class="sb-t">Earning paused</div><div class="sb-s">${esc(State.user.suspension.reason || '')}</div></div></div>` : ''}
      ${items.length ? `<div class="rowlist">${rows}</div>` : `<div class="empty"><div class="empty-ic">${IC('film', 24)}</div><h4>Nothing available</h4><p>Check back later.</p></div>`}`
  });
  $('[data-close]', dlg).onclick = () => UI.closeModal();
}

function openWithdraw() {
  const w = App.wallet, min = App.settings.minWithdraw;
  if (State.user.suspension) {
    const d = UI.modal({ size: 'sm', label: 'Withdrawals paused', html: `<div class="dialog-head"><div class="dialog-title">Withdraw via UPI</div><button class="icon-btn" data-close>${IC('x', 17)}</button></div><div class="empty"><div class="empty-ic" style="border-style:solid;border-color:rgba(255,77,94,.45);color:#FF8A94">${IC('ban', 26)}</div><h4>Withdrawals paused</h4><p>${esc(State.user.suspension.reason || '')}</p></div>` });
    $('[data-close]', d).onclick = () => UI.closeModal(); return;
  }
  if (w.available < min) {
    const d = UI.modal({ size: 'sm', label: 'Withdraw', html: `<div class="dialog-head"><div class="dialog-title">Withdraw via UPI</div><button class="icon-btn" data-close>${IC('x', 17)}</button></div>
      <div class="empty"><div class="empty-ic" style="border-style:solid;border-color:rgba(255,176,32,.4);color:var(--amber)">${IC('wallet', 26)}</div><h4>Insufficient balance</h4>
      <p>You have <b class="pos">${fmtP(w.available)}</b>. Minimum is <b>${fmtP(min)}</b> — earn <b class="pos">${fmtP(min - w.available)}</b> more.</p>
      <div class="meter" style="width:220px;margin-top:14px"><div class="meter-fill amber" style="width:${clamp(w.available / min * 100, 0, 100)}%"></div></div></div>
      <div class="demo-banner">${IC('shield', 14)} No real UPI payment is initiated.</div>` });
    $('[data-close]', d).onclick = () => UI.closeModal(); return;
  }
  const dlg = UI.modal({ size: 'sm', label: 'Withdraw', html: `<div class="dialog-head"><div><div class="dialog-title">Withdraw via UPI</div><div class="dialog-sub">Available <b class="pos">${fmtP(w.available)}</b> · min ${fmtPT(min)}</div></div><button class="icon-btn" data-close>${IC('x', 17)}</button></div>
    <div class="demo-banner">${IC('shield', 14)} Simulated payout — no real UPI transfer occurs.</div>
    <div id="wdStep"></div>` });
  $('[data-close]', dlg).onclick = () => UI.closeModal();
  const step = $('#wdStep', dlg);
  const idem = 'wd-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);

  step.innerHTML = `<div class="field"><label for="wdUpi">UPI ID</label><input class="input mono" id="wdUpi" value="${esc(State.user.upiId || '')}" placeholder="name@bank" autocomplete="off"><div class="ferr" data-err="upiId"></div></div>
    <div class="field"><label for="wdAmt">Amount (₹)</label><input class="input num" id="wdAmt" inputmode="decimal" placeholder="100.00">
      <div class="amount-chips"><button class="amt-chip" data-amt="${min}">Min ${fmtPT(min)}</button><button class="amt-chip" data-amt="${w.available}">Max ${fmtPT(w.available)}</button></div><div class="ferr" data-err="amount"></div></div>
    <button class="btn btn-primary btn-block" id="wdNext">Review withdrawal ${IC('chevR', 15)}</button>`;
  $$('[data-amt]', step).forEach(b => b.onclick = () => { const p = +b.dataset.amt; $('#wdAmt', step).value = (p / 100).toFixed(2); });
  $('#wdNext', step).onclick = async () => {
    const upi = $('#wdUpi', step).value.trim().toLowerCase(), amt = $('#wdAmt', step).value.trim();
    $$('.ferr', step).forEach(n => n.textContent = '');
    const btn = $('#wdNext', step); btn.disabled = true;
    try {
      const r = await api('/wallet/withdrawals', { method: 'POST', body: { amount: amt, upiId: upi }, headers: { 'idempotency-key': idem } });
      App.wallet = r.wallet; paintBalances(); await loadTransactions(); await loadWithdrawals();
      step.innerHTML = `<div class="processing-box"><div class="big-ic blue">${IC('clock', 30)}</div><h4>${fmtP(r.withdrawal.amount)} reserved</h4>
        <p>Request <span class="mono">${esc(r.withdrawal.id)}</span> is awaiting approval. Rejected requests return the funds automatically.</p></div>
        <button class="btn btn-ghost btn-block" data-done>Done</button>`;
      $('[data-done]', step).onclick = () => { UI.closeModal(); App.dirty = true; };
      Sound.success(); UI.toast('info', 'Withdrawal submitted', 'Awaiting approval.');
    } catch (e) {
      btn.disabled = false;
      if (e.fields) for (const [k, v] of Object.entries(e.fields)) { const n = $(`[data-err="${k}"]`, step); if (n) n.textContent = v; }
      else UI.toast('error', 'Withdrawal failed', e.message);
    }
  };
}

function editProfile() {
  const u = State.user; let av = u.avatar;
  const dlg = UI.modal({ size: 'sm', label: 'Edit profile', html: `<div class="dialog-head"><div class="dialog-title">Edit profile</div><button class="icon-btn" data-close>${IC('x', 17)}</button></div>
    <div class="field"><label for="pfName">Display name</label><input class="input" id="pfName" maxlength="30" value="${esc(u.name)}"><div class="ferr" data-err="name"></div></div>
    <div class="field"><label for="pfUpi">UPI ID</label><input class="input mono" id="pfUpi" value="${esc(u.upiId || '')}" placeholder="name@bank"><div class="ferr" data-err="upiId"></div></div>
    <div class="field"><label>Avatar</label><div class="avatar-row" id="pfAv">${AVATARS.map((a, i) => `<button class="avatar-pick ${i === av ? 'on' : ''}" data-av="${i}" aria-label="${a.name}">${avatarSVG(i, 40)}</button>`).join('')}</div></div>
    <button class="btn btn-primary btn-block" id="pfSave">${IC('check', 15)} Save</button>` });
  $('[data-close]', dlg).onclick = () => UI.closeModal();
  $$('#pfAv .avatar-pick', dlg).forEach(b => b.onclick = () => { av = +b.dataset.av; $$('#pfAv .avatar-pick', dlg).forEach(x => x.classList.toggle('on', +x.dataset.av === av)); });
  $('#pfSave', dlg).onclick = async () => {
    try {
      const d = await api('/auth/profile', { method: 'PATCH', body: { name: $('#pfName', dlg).value.trim(), avatar: av, upiId: $('#pfUpi', dlg).value.trim().toLowerCase() } });
      State.user = d.user; Sound.success(); UI.toast('success', 'Profile updated'); UI.closeModal(); render();
    } catch (e) {
      $$('.ferr', dlg).forEach(n => n.textContent = '');
      if (e.fields) for (const [k, v] of Object.entries(e.fields)) { const n = $(`[data-err="${k}"]`, dlg); if (n) n.textContent = v; }
      else UI.toast('error', 'Update failed', e.message);
    }
  };
}

function changePassword() {
  const dlg = UI.modal({ size: 'sm', label: 'Change password', html: `<div class="dialog-head"><div class="dialog-title">Change password</div><button class="icon-btn" data-close>${IC('x', 17)}</button></div>
    <div class="field"><label for="cpCur">Current password</label><input class="input" id="cpCur" type="password" autocomplete="current-password"><div class="ferr" data-err="current"></div></div>
    <div class="field"><label for="cpNew">New password</label><input class="input" id="cpNew" type="password" autocomplete="new-password"><div class="ferr" data-err="next"></div><div class="fhint">At least 8 characters. Other devices will be signed out.</div></div>
    <button class="btn btn-primary btn-block" id="cpSave">Update password</button>` });
  $('[data-close]', dlg).onclick = () => UI.closeModal();
  $('#cpSave', dlg).onclick = async () => {
    $$('.ferr', dlg).forEach(n => n.textContent = '');
    try { await api('/auth/password', { method: 'POST', body: { current: $('#cpCur', dlg).value, next: $('#cpNew', dlg).value } }); Sound.success(); UI.toast('success', 'Password updated'); UI.closeModal(); }
    catch (e) { if (e.fields) for (const [k, v] of Object.entries(e.fields)) { const n = $(`[data-err="${k}"]`, dlg); if (n) n.textContent = v; } else UI.toast('error', 'Failed', e.message); }
  };
}

function openTx(id) {
  const t = App.transactions.find(x => x.id === id); if (!t) return;
  const credit = ['video', 'ad', 'bonus'].includes(t.type);
  const d = UI.modal({ drawer: true, size: 'md', label: 'Transaction', html: `<div class="dialog-head"><div><div class="dialog-title">Transaction details</div><div class="dialog-sub mono">${esc(t.id)}</div></div><button class="icon-btn" data-close>${IC('x', 17)}</button></div>
    <div style="text-align:center;padding:8px 0"><div class="tx-amt ${credit && t.status !== 'reversed' ? 'pos' : 'neg'}" style="font-size:34px">${credit ? '+' : '−'}${fmtP(t.amount)}</div><div style="margin-top:8px"><span class="chip st-${t.status}">${t.status}</span></div></div>
    <dl class="detail-grid"><dt>Description</dt><dd>${esc(t.description)}</dd><dt>Date</dt><dd>${fmtDateTime(t.createdAt)}</dd>${t.releaseAt ? `<dt>Releases</dt><dd>${fmtDateTime(t.releaseAt)}</dd>` : ''}${t.meta?.title ? `<dt>Content</dt><dd>${esc(t.meta.title)}</dd>` : ''}${t.meta?.upiId ? `<dt>UPI</dt><dd class="mono">${esc(t.meta.upiId)}</dd>` : ''}</dl>
    <button class="btn btn-ghost btn-block" data-close>Close</button>` });
  $$('[data-close]', d).forEach(b => b.onclick = () => UI.closeModal());
}

/* ---------- router ---------- */
function parseHash() {
  const h = (location.hash || '#/home').replace(/^#\/?/, '');
  const [r, p] = h.split('/');
  return ['home', 'explore', 'rewards', 'profile', 'transactions', 'watch'].includes(r) ? { r, p: p || '' } : { r: 'home', p: '' };
}

async function render() {
  if (App.stopWatch) { const fn = App.stopWatch; App.stopWatch = null; await fn(); }
  const { r, p } = parseHash();
  App.route = r; App.param = p;
  const main = $('#main');
  if (r === 'watch') main.innerHTML = suspensionBanner() + Views.watch(p);
  else if (r === 'transactions') { await loadTransactions(); main.innerHTML = suspensionBanner() + Views.transactions(); }
  else if (r === 'profile') { await loadWithdrawals(); main.innerHTML = suspensionBanner() + Views.profile(); }
  else if (r === 'rewards') { await Promise.all([loadWallet(), loadTransactions()]); main.innerHTML = suspensionBanner() + Views.rewards(); }
  else main.innerHTML = suspensionBanner() + Views[r]();

  document.title = 'STREAM X — ' + r[0].toUpperCase() + r.slice(1);
  $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === (r === 'watch' ? 'home' : r)));
  paintBalances(); tickCountdowns();
  if (r === 'watch') startWatch(p);
  bindMediaFallbacks(main);

  const sp = $('#spGrid');
  if (sp && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting ? e.target.play?.().catch(() => {}) : e.target.pause?.()), { threshold: .25 });
    $$('video', sp).forEach(v => io.observe(v));
  }
  if (r === 'explore') {
    $('#exploreQ').oninput = debounce(e => { App.explore.q = e.target.value; $('#exploreResults').innerHTML = exploreResults(); }, 200);
    $$('[data-cat]').forEach(b => b.onclick = () => { App.explore.cat = b.dataset.cat; Sound.click(); render(); });
  }
  if (r === 'transactions') {
    const upd = () => { $('#txList').innerHTML = txList(filterTx()); tickCountdowns(); };
    $('#txQ').oninput = debounce(e => { App.txf.q = e.target.value; upd(); }, 200);
    $('#txType').onchange = e => { App.txf.type = e.target.value; upd(); };
    $('#txStatus').onchange = e => { App.txf.status = e.target.value; upd(); };
  }
  window.scrollTo(0, App.scrollMem[r + p] || 0);
  App.dirty = false;
}

document.addEventListener('click', e => {
  const vid = e.target.closest('[data-video]');
  if (vid) { UI.closeModal(true); App.scrollMem[App.route + App.param] = scrollY; location.hash = '#/watch/' + vid.dataset.video; return; }
  const ad = e.target.closest('[data-ad]'); if (ad) { openAd(ad.dataset.ad); return; }
  const tx = e.target.closest('[data-tx]'); if (tx) { openTx(tx.dataset.tx); return; }
  const pref = e.target.closest('[data-pref]');
  if (pref) { App.prefs[pref.dataset.pref] = !App.prefs[pref.dataset.pref]; savePrefs(); pref.setAttribute('aria-checked', String(App.prefs[pref.dataset.pref])); Sound.click(); return; }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'back') { history.length > 1 ? history.back() : location.hash = '#/home'; }
  else if (act === 'withdraw') openWithdraw();
  else if (act === 'earn-videos') openList('video');
  else if (act === 'earn-ads') openList('ad');
  else if (act === 'edit-profile') editProfile();
  else if (act === 'change-pass') changePassword();
  else if (act === 'explore-clear') { App.explore = { q: '', cat: 'All' }; render(); }
});

addEventListener('hashchange', () => { UI.closeModal(true); render(); });
document.addEventListener('sx:modal-closed', () => { if (App.dirty && !isTyping()) render(); });

// Presence beacon
setInterval(() => { if (State.user) api('/earn/presence', { method: 'POST' }).catch(() => {}); }, 30000);

async function boot() {
  try { await refreshSession(); } catch {}
  if (!State.user) { renderAuth('login'); return; }
  if (State.user.role === 'admin') { location.replace('/admin.html'); return; }
  savePrefs(); buildChrome();
  await Promise.all([loadWallet(), loadCatalog(), loadTransactions()]);
  startBackgroundRefresh(); // <-- NEW: starts silent polling
  
  if (!location.hash) history.replaceState(null, '', '#/home');
  render();
}
boot();
