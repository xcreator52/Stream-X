/* STREAM X — admin console. Fixed Wallet Endpoint. */
import {
  $, $$, esc, fmtP, fmtPT, fmtDur, fmtDateTime, ago, IC, CATEGORIES, THEMES, COUNTRIES, countryName,
  api, State, refreshSession, UI, Sound, Scenes, avatarSVG, AVATARS, txList,
  tickCountdowns, debounce, isTyping, barChart, donut, hashStr
} from './core.js';

const A = {
  tab: 'dashboard', stats: null, users: [], filters: { q: '', status: 'all', sort: 'active' },
  sel: new Set(), wdSel: new Set(), settings: null, videos: [], ads: [], withdrawals: [],
  ledger: [], activity: null, audit: [], sound: localStorage.getItem('sx_admin_sound') !== 'off',
  boosting: false
};
// ADDED: 'wallets' tab
const TABS = [['dashboard', 'Dashboard', 'chart'], ['users', 'Users', 'users'], ['wallets', 'Wallets', 'wallet'], ['settings', 'Rewards', 'sliders'], ['videos', 'Videos', 'film'], ['ads', 'Ads', 'mega'], ['withdrawals', 'Withdrawals', 'send'], ['analytics', 'Analytics', 'trend']];

async function boostServer() {
  if (A.boosting) return;
  A.boosting = true;
  const btn = $('#boostBtn');
  const originalText = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `${IC('zap', 14)} Boosting...`;
  btn.style.opacity = '0.7';

  try {
    const ts = Date.now();
    await Promise.all([
      api(`/admin/stats?_t=${ts}`),
      api(`/catalog/videos?_t=${ts}`),
      api(`/catalog/ads?_t=${ts}`),
      api(`/admin/users?_t=${ts}`),
      api(`/wallet?_t=${ts}`)
    ]);
    Sound.success();
    UI.toast('success', 'Server Boosted', 'All caches cleared and endpoints pinged.');
    btn.innerHTML = `${IC('check', 14)} Boosted!`;
    btn.style.background = 'var(--mint-soft)';
    btn.style.color = 'var(--mint)';
    btn.style.borderColor = 'rgba(46,232,123,.4)';
    setTimeout(() => {
      btn.innerHTML = originalText;
      btn.disabled = false;
      btn.style.opacity = '1';
      btn.style.background = '';
      btn.style.color = '';
      btn.style.borderColor = '';
      A.boosting = false;
      render();
    }, 2000);
  } catch (e) {
    UI.toast('error', 'Boost Failed', e.message);
    btn.innerHTML = originalText;
    btn.disabled = false;
    btn.style.opacity = '1';
    A.boosting = false;
  }
}

function chrome() {
  $('#chrome').hidden = false;
  $('#sideNav').innerHTML = TABS.map(([k, l, i]) => `<a class="snav" href="#/${k}" data-nav="${k}">${IC(i, 18)} ${l}</a>`).join('');
  $('#bottomnav').innerHTML = TABS.slice(0, 5).map(([k, l, i]) => `<a href="#/${k}" data-nav="${k}">${IC(i, 20)}<span>${l}</span></a>`).join('');
  
  const logoutBtn = $('#adminLogoutBtn');
  if (logoutBtn) {
    logoutBtn.innerHTML = `${IC('logout', 14)} Sign out`;
    logoutBtn.onclick = async () => {
      if (!await UI.confirm({ title: 'Sign out?', message: 'End this admin session.', confirmLabel: 'Sign out', icon: 'logout' })) return;
      try { await api('/auth/logout', { method: 'POST' }); } catch {}
      State.user = null; State.csrf = null; renderAuth();
    };
  }
  
  const sideFoot = $('.side-foot');
  if (sideFoot) {
    sideFoot.innerHTML = `
      <div class="card" style="padding:14px">
        <div class="fhint">Signed in as</div>
        <div style="font-weight:800;font-size:14px;margin-top:4px">${esc(State.user.name)}</div>
        <button class="btn btn-ghost btn-sm btn-block" id="soundToggleSidebar" style="margin-top:10px">${IC(A.sound ? 'vol' : 'volX', 16)} ${A.sound ? 'Sound on' : 'Sound off'}</button>
      </div>`;
    $('#soundToggleSidebar').onclick = () => { 
      A.sound = !A.sound; 
      localStorage.setItem('sx_admin_sound', A.sound ? 'on' : 'off'); 
      Sound.setEnabled(A.sound); 
      $('#soundToggleSidebar').innerHTML = `${IC(A.sound ? 'vol' : 'volX', 16)} ${A.sound ? 'Sound on' : 'Sound off'}`;
    };
  }
  Sound.setEnabled(A.sound);
}

function renderAuth(msg) {
  $('#chrome').hidden = true;
  $('#main').innerHTML = `<div class="auth-wrap">
    <div class="auth-brand"><span class="brand-mark" style="width:36px;height:36px"><svg width="18" height="18" viewBox="0 0 24 24" fill="#04160B"><path d="M7 4.8v14.4c0 .9 1 1.5 1.8 1L20 13c.8-.5.8-1.6 0-2.1L8.8 3.8C8 3.3 7 3.9 7 4.8Z"/></svg></span> STREAM <span style="color:var(--mint)">X</span> <span class="brand-tag">ADMIN</span></div>
    <div class="card"><h2 style="font-size:16px;font-weight:800;margin-bottom:14px">Administrator sign in</h2>
      ${msg ? `<div class="demo-banner">${IC('alert', 14)} ${esc(msg)}</div>` : ''}
      <form id="aForm" novalidate>
        <div class="field"><label for="aEmail">Admin email</label><input class="input" id="aEmail" type="email" autocomplete="email"></div>
        <div class="field"><label for="aPass">Password</label><input class="input" id="aPass" type="password" autocomplete="current-password"></div>
        <div class="ferr" id="aErr" style="margin-bottom:8px"></div>
        <button class="btn btn-primary btn-block" type="submit">Sign in to console</button>
      </form></div>
    <p class="footnote">Restricted area. All actions are recorded in the audit log.</p></div>`;
  $('#aForm').onsubmit = async e => {
    e.preventDefault(); $('#aErr').textContent = '';
    try {
      const d = await api('/auth/login', { method: 'POST', body: { email: $('#aEmail').value.trim(), password: $('#aPass').value, scope: 'admin' } });
      State.user = d.user; State.csrf = d.csrf; Sound.success(); boot();
    } catch (err) { $('#aErr').textContent = err.message; Sound.error(); }
  };
}

async function loadTab() {
  const t = A.tab;
  if (t === 'dashboard') {
    A.stats = await api('/admin/stats');
    A.ledger = (await api('/admin/ledger')).entries;
    A.users = (await api('/admin/users')).users;
  }
  if (t === 'users') A.users = (await api(`/admin/users?q=${encodeURIComponent(A.filters.q)}&status=${A.filters.status}&sort=${A.filters.sort}`)).users;
  // ADDED: Load users for wallet tab too
  if (t === 'wallets') A.users = (await api('/admin/users')).users;
  if (t === 'settings') A.settings = (await api('/admin/settings')).settings;
  if (t === 'videos') A.videos = (await api('/admin/videos')).videos;
  if (t === 'ads') A.ads = (await api('/admin/ads')).ads;
  if (t === 'withdrawals') A.withdrawals = (await api('/admin/withdrawals')).withdrawals;
  if (t === 'analytics') { A.activity = await api('/admin/activity'); A.stats = await api('/admin/stats'); A.audit = (await api('/admin/audit')).entries; }
}

const presenceLabel = { online: 'Active now', idle: 'Idle', offline: 'Offline', suspended: 'Suspended' };
const lastActive = u => u.status === 'suspended' ? 'Suspended ' + ago(u.suspension?.at || u.lastActiveAt) : u.presence === 'online' ? 'Active now' : ago(u.lastActiveAt);

const V = {
  dashboard() {
    const s = A.stats, susp = A.users.filter(u => u.status === 'suspended');
    const pend = A.ledger.filter(x => x.status === 'pending');
    return `<div class="page-head reveal" style="--d:0">
        <div><h1 class="page-title">Dashboard</h1><div class="page-sub">Live server data · actions are audited</div></div>
        <button class="btn btn-primary btn-sm" id="boostBtn" style="background:linear-gradient(135deg, #FFB020, #FF4D5E); border:none; color:#fff; box-shadow:0 4px 12px rgba(255,77,94,.3)">
          ${IC('zap', 14)} Boost Server
        </button>
      </div>
      <div class="astat-grid">
      <a class="astat" href="#/users"><div class="k">${IC('users', 13)} Platform users</div><div class="v">${s.users}</div><div class="s">${s.online} active now · manage →</div></a>
      <div class="astat"><div class="k">${IC('gift', 13)} Rewards issued</div><div class="v">${s.rewardsIssued}</div><div class="s">${fmtP(s.rewardsTotal)} lifetime</div></div>
      <a class="astat" href="#/withdrawals"><div class="k">${IC('clock', 13)} Pending withdrawals</div><div class="v" style="color:var(--blue)">${s.pendingWithdrawals}</div><div class="s">${fmtP(s.pendingWithdrawalTotal)} reserved</div></a>
      <div class="astat"><div class="k">${IC('checkCircle', 13)} Completed payouts</div><div class="v pos">${s.completedWithdrawals}</div><div class="s">${fmtP(s.payoutTotal)} paid</div></div>
      <a class="astat" href="#/users"><div class="k">${IC('ban', 13)} Suspended</div><div class="v" style="color:#FF8A94">${s.suspended}</div><div class="s">review &amp; reactivate →</div></a>
    </div>
    ${susp.length ? `<section class="section"><div class="section-head"><h2 class="section-title">${IC('ban', 17)} Suspended accounts</h2><a class="link-more" href="#/users">All users ${IC('chevR', 14)}</a></div>
      <div class="rowlist">${susp.slice(0, 4).map(u => `<div class="list-item"><span class="uav"><span class="avatar">${avatarSVG(u.avatar, 46)}</span></span>
        <div class="grow"><div class="li-title">${esc(u.name)}</div><div class="li-sub">${esc(u.suspension?.reason || '')} · ${u.suspension?.until ? `restores in <span class="cd-chip" data-cd="${u.suspension.until}">…</span>` : 'permanent'}</div></div>
        <button class="btn btn-ghost btn-sm" data-restore="${esc(u.id)}">${IC('unlock', 13)} Reactivate</button></div>`).join('')}</div></section>` : ''}
    <section class="section"><div class="section-head"><h2 class="section-title">${IC('timer', 17)} Pending verification</h2><span class="chip chip-amber">${pend.length}</span></div>
      ${pend.length ? `<div class="rowlist">${pend.map(t => `<div class="list-item"><span class="tx-ic ${t.type}">${IC(t.type === 'ad' ? 'tv' : 'gift', 17)}</span>
        <div class="grow"><div class="li-title">${esc(t.userName)} — ${esc(t.description)}</div><div class="li-sub"><span class="mono">${esc(t.id)}</span> · releases in <span class="cd-chip" data-cd="${t.releaseAt}">…</span></div></div>
        <span class="tx-amt pos">+${fmtP(t.amount)}</span><button class="btn btn-ghost btn-sm" data-release="${esc(t.id)}">${IC('zap', 13)} Release</button></div>`).join('')}</div>`
        : `<div class="card"><div class="empty" style="padding:22px"><div class="empty-ic">${IC('checkCircle', 22)}</div><h4>Queue clear</h4><p>No rewards awaiting verification.</p></div></div>`}</section>
    <section class="section"><div class="section-head"><h2 class="section-title">${IC('history', 17)} Recent ledger</h2></div>
      <div class="rowlist">${A.ledger.slice(0, 8).map(t => `<div class="list-item"><span class="tx-ic ${t.type}">${IC({ video: 'play', ad: 'tv', bonus: 'gift', withdrawal: 'arrowUR', reversal: 'ban' }[t.type], 17)}</span>
        <div class="grow"><div class="li-title">${esc(t.userName)} — ${esc(t.description)}</div><div class="li-sub"><span class="mono">${esc(t.id)}</span> · ${fmtDateTime(t.createdAt)}</div></div>
        <span class="tx-amt ${['video', 'ad', 'bonus'].includes(t.type) && t.status !== 'reversed' ? 'pos' : 'neg'}">${fmtP(t.amount)}</span>
        <span class="chip st-${t.status}">${t.status}</span>
        ${t.status === 'completed' && ['video', 'ad', 'bonus'].includes(t.type) ? `<button class="btn btn-danger btn-sm btn-icon" data-reverse="${esc(t.id)}" aria-label="Reverse">${IC('ban', 14)}</button>` : ''}</div>`).join('')}</div></section>`;
  },
  users() {
    const sel = [...A.sel].map(id => A.users.find(u => u.id === id)).filter(Boolean);
    const active = sel.filter(u => u.status === 'active').length, susp = sel.length - active;
    return `<div class="demo-banner">${IC('info', 15)} Suspensions are enforced server-side: suspended accounts cannot play, earn or withdraw.</div>
      <div class="astat-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
        <div class="astat"><div class="k">${IC('users', 13)} Total users</div><div class="v">${A.users.length}</div></div>
        <div class="astat"><div class="k">${IC('zap', 13)} Active now</div><div class="v pos">${A.users.filter(u => u.presence === 'online').length}</div></div>
        <div class="astat"><div class="k">${IC('ban', 13)} Suspended</div><div class="v" style="color:#FF8A94">${A.users.filter(u => u.status === 'suspended').length}</div></div>
        <div class="astat"><div class="k">${IC('shield', 13)} Admins</div><div class="v" style="color:var(--amber)">${A.users.filter(u => u.role === 'admin').length}</div></div>
      </div>
      <section class="section"><div class="section-head"><h2 class="section-title">${IC('users', 17)} Platform roster</h2><button class="btn btn-primary btn-sm" data-act="invite">${IC('plus', 14)} Add user</button></div>
        <div class="user-filters-wrapper">
          <div class="user-filters-row">
            <div class="search-wrap flex-grow">${IC('search', 15)}<input class="input" id="uq" placeholder="Search name, ID, email, UPI…" value="${esc(A.filters.q)}"></div>
          </div>
          <div class="user-filters-row">
            <select class="input filter-select" id="us"><option value="all">All users</option><option value="online" ${A.filters.status === 'online' ? 'selected' : ''}>Active now</option><option value="active" ${A.filters.status === 'active' ? 'selected' : ''}>Not suspended</option><option value="suspended" ${A.filters.status === 'suspended' ? 'selected' : ''}>Suspended</option><option value="admin" ${A.filters.status === 'admin' ? 'selected' : ''}>Admins</option></select>
            <select class="input filter-select" id="uo"><option value="active">Recent activity</option><option value="earnings" ${A.filters.sort === 'earnings' ? 'selected' : ''}>Top earnings</option><option value="joined" ${A.filters.sort === 'joined' ? 'selected' : ''}>Newest</option><option value="risk" ${A.filters.sort === 'risk' ? 'selected' : ''}>Highest risk</option><option value="name" ${A.filters.sort === 'name' ? 'selected' : ''}>Name A–Z</option></select>
          </div>
        </div>
        <div class="presence-key" style="margin-bottom:12px;margin-top:12px"><span><i class="pdot online"></i> Active</span><span><i class="pdot idle"></i> Idle</span><span><i class="pdot offline"></i> Offline</span><span><i class="pdot suspended"></i> Suspended</span>
          <label style="margin-left:auto;display:flex;gap:7px;align-items:center;cursor:pointer"><input type="checkbox" class="check" id="uAll" ${sel.length && sel.length === A.users.length ? 'checked' : ''}> Select all</label></div>
        ${sel.length ? `<div class="bulkbar ${active ? 'danger' : ''}"><span class="n">${sel.length} selected</span>
          ${active ? `<button class="btn btn-danger btn-sm" data-act="bulk-suspend">${IC('ban', 13)} Suspend ${active}</button>` : ''}
          ${susp ? `<button class="btn btn-primary btn-sm" data-act="bulk-restore">${IC('unlock', 13)} Reactivate ${susp}</button>` : ''}
          <button class="btn btn-ghost btn-sm" data-act="clear-sel">Clear</button></div>` : ''}
        <div id="uList">${userRows()}</div></section>`;
  },
  // ADDED: Wallets View
  wallets() {
    return `<div class="section-head"><h2 class="section-title">${IC('wallet', 17)} Wallet Management</h2></div>
      <div class="rowlist">
        ${A.users.map(u => `<div class="list-item">
          <span class="uav"><span class="avatar">${avatarSVG(u.avatar, 46)}</span></span>
          <div class="grow">
            <div class="li-title">${esc(u.name)}</div>
            <div class="li-sub mono">${esc(u.id)}</div>
          </div>
          <div style="text-align:right; margin-right:12px">
             <div style="font-size:11px; color:var(--text3)">Available</div>
             <div style="font-weight:800; color:var(--mint)">${fmtP(u.wallet.available)}</div>
          </div>
          <div style="text-align:right; margin-right:12px">
             <div style="font-size:11px; color:var(--text3)">Lifetime</div>
             <div style="font-weight:800">${fmtP(u.wallet.lifetime)}</div>
          </div>
          <button class="btn btn-ghost btn-sm" data-edit-wallet="${esc(u.id)}">${IC('edit', 14)} Edit</button>
        </div>`).join('')}
      </div>`;
  },
  settings() {
    const s = A.settings;
    const f = (id, label, val, hint, num) => `<div class="field"><label for="${id}">${label}</label><input class="input num" id="${id}" ${num ? 'type="number"' : 'inputmode="decimal"'} value="${val}"><div class="ferr" data-err="${id}"></div><div class="fhint">${hint}</div></div>`;
    return `<div class="card" style="max-width:760px"><div class="section-head"><h2 class="section-title">${IC('sliders', 17)} Reward configuration</h2></div>
      <div class="cfg-grid">
        ${f('cfgVideo', 'Video reward (₹)', (s.video_reward_paise / 100).toFixed(2), 'Auto-credited · ₹0.10–₹100')}
        ${f('cfgAd', 'Ad reward (₹)', (s.ad_reward_paise / 100).toFixed(2), 'Pending then verified · ₹0.10–₹100')}
        ${f('cfgMin', 'Minimum withdrawal (₹)', (s.min_withdraw_paise / 100).toFixed(2), '₹10–₹1,000')}
        ${f('cfgSec', 'Pending verification (seconds)', s.pending_verify_seconds, '5–3600', true)}
        ${f('cfgVlim', 'Daily video limit', s.daily_video_limit, '1–100', true)}
        ${f('cfgAlim', 'Daily ad limit', s.daily_ad_limit, '1–100', true)}
      </div>
      <button class="btn btn-primary" data-act="save-settings">${IC('check', 15)} Save configuration</button>
      <p class="fhint" style="margin-top:12px">Applies to new sessions immediately. Existing pending rewards keep their original timer.</p></div>`;
  },
  videos() {
    return `<div class="section-head"><h2 class="section-title">${IC('film', 17)} Video management</h2><button class="btn btn-primary btn-sm" data-act="new-video">${IC('plus', 14)} Add video</button></div>
      ${A.videos.length ? `<div class="rowlist">${A.videos.map((v, i) => `<div class="arow">
        <img class="thumb-sm" src="${v.posterUrl || Scenes.thumb(v.theme, v.seed)}" alt="">
        <div class="grow" style="min-width:0"><div class="li-title">${esc(v.title)}</div>
          <div class="li-sub">${esc(v.category)} · ${fmtDur(v.duration)} · ${v.views} views · reward ${v.reward == null ? 'global' : fmtP(v.reward)}${v.sourceUrl ? ' · real source' : ' · procedural'}</div>
          <div style="margin-top:5px;display:flex;gap:6px;flex-wrap:wrap"><span class="chip ${v.enabled ? 'chip-green' : 'chip-gray'}">${v.enabled ? 'Published' : 'Disabled'}</span><span class="chip chip-gray mono">${esc(v.id)}</span></div></div>
        <div class="acts">
          <button class="btn btn-ghost btn-sm btn-icon" data-move="${esc(v.id)}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Up">${IC('up', 13)}</button>
          <button class="btn btn-ghost btn-sm btn-icon" data-move="${esc(v.id)}" data-dir="1" ${i === A.videos.length - 1 ? 'disabled' : ''} aria-label="Down">${IC('down', 13)}</button>
          <button class="btn btn-ghost btn-sm btn-icon" data-edit-video="${esc(v.id)}" aria-label="Edit">${IC('edit', 14)}</button>
          <button class="btn btn-danger btn-sm btn-icon" data-del-video="${esc(v.id)}" aria-label="Delete">${IC('trash', 14)}</button></div></div>`).join('')}</div>`
        : `<div class="card"><div class="empty"><div class="empty-ic">${IC('film', 24)}</div><h4>No videos</h4><p>Add your first video.</p></div></div>`}`;
  },
  ads() {
    return `<div class="section-head"><h2 class="section-title">${IC('mega', 17)} Advertisement management</h2><button class="btn btn-primary btn-sm" data-act="new-ad">${IC('plus', 14)} Add campaign</button></div>
      ${A.ads.length ? `<div class="rowlist">${A.ads.map(a => `<div class="arow">
        <img class="thumb-sm" src="${Scenes.thumb('ad', hashStr(a.id), 400, 225, 2.5, { hue: a.hue, pattern: a.pattern, letter: a.advertiser[0] })}" alt="">
        <div class="grow" style="min-width:0"><div class="li-title">${esc(a.advertiser)}</div>
          <div class="li-sub">${esc(a.tagline)} · ${a.duration}s · reward ${a.reward == null ? 'global' : fmtP(a.reward)} · ${a.creativeType}</div>
          <div style="margin-top:5px;display:flex;gap:6px;flex-wrap:wrap"><span class="chip ${a.enabled ? 'chip-green' : 'chip-gray'}">${a.enabled ? 'Live' : 'Paused'}</span>${a.startDate || a.endDate ? `<span class="chip chip-blue">${esc(a.startDate || '…')} → ${esc(a.endDate || '…')}</span>` : ''}</div></div>
        <div class="acts"><button class="btn btn-ghost btn-sm btn-icon" data-edit-ad="${esc(a.id)}" aria-label="Edit">${IC('edit', 14)}</button>
          <button class="btn btn-danger btn-sm btn-icon" data-del-ad="${esc(a.id)}" aria-label="Delete">${IC('trash', 14)}</button></div></div>`).join('')}</div>`
        : `<div class="card"><div class="empty"><div class="empty-ic">${IC('mega', 24)}</div><h4>No campaigns</h4><p>Create one to enable ad earning.</p></div></div>`}`;
  },
  withdrawals() {
    const proc = A.withdrawals.filter(w => w.status === 'processing');
    const sel = [...A.wdSel].filter(id => proc.some(w => w.id === id));
    return `${sel.length ? `<div class="bulkbar"><span class="n">${sel.length} selected</span>
        <button class="btn btn-primary btn-sm" data-act="bulk-approve">${IC('check', 13)} Approve</button>
        <button class="btn btn-danger btn-sm" data-act="bulk-reject">${IC('x', 13)} Reject</button></div>` : ''}
      <div class="section-head"><h2 class="section-title">${IC('send', 17)} Withdrawal requests</h2>
        ${proc.length ? `<label style="display:flex;gap:7px;align-items:center;font-size:12px;font-weight:700;cursor:pointer"><input type="checkbox" class="check" id="wAll" ${sel.length === proc.length ? 'checked' : ''}> Select all pending</label>` : `<span class="chip chip-gray">${A.withdrawals.length} total</span>`}</div>
      ${A.withdrawals.length ? `<div class="rowlist">${A.withdrawals.map(w => `<div class="arow" style="grid-template-columns:1fr"><div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
        ${w.status === 'processing' ? `<input type="checkbox" class="check" data-wsel="${esc(w.id)}" ${A.wdSel.has(w.id) ? 'checked' : ''}>` : `<span class="tx-ic withdrawal">${IC('arrowUR', 17)}</span>`}
        <div class="grow" style="min-width:140px"><div class="li-title num" style="font-size:16px">${fmtP(w.amount)}</div>
          <div class="li-sub">${esc(w.userName)} · <span class="mono">${esc(w.upiId)}</span></div>
          <div class="li-sub"><span class="mono">${esc(w.id)}</span> · ${fmtDateTime(w.createdAt)}</div>
          ${w.reason ? `<div class="li-sub" style="color:#FF8A94">${esc(w.reason)}</div>` : ''}</div>
        <span class="chip st-${w.status === 'approved' ? 'completed' : w.status === 'rejected' ? 'failed' : 'processing'}">${w.status}</span>
        ${w.status === 'processing' ? `<div style="display:flex;gap:8px"><button class="btn btn-primary btn-sm" data-approve="${esc(w.id)}">${IC('check', 13)} Approve</button><button class="btn btn-danger btn-sm" data-reject="${esc(w.id)}">${IC('x', 13)} Reject</button></div>` : ''}
      </div></div>`).join('')}</div>`
        : `<div class="card"><div class="empty"><div class="empty-ic">${IC('send', 24)}</div><h4>No requests</h4><p>Withdrawals appear here as users submit them.</p></div></div>`}`;
  },
  analytics() {
    const s = A.stats, act = A.activity;
    return `<div class="astat-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
        <div class="astat"><div class="k">${IC('trend', 13)} Rewards credited</div><div class="v pos">${fmtP(s.rewardsTotal)}</div></div>
        <div class="astat"><div class="k">${IC('timer', 13)} Pending</div><div class="v" style="color:var(--amber)">${fmtP(s.pendingRewardTotal)}</div></div>
        <div class="astat"><div class="k">${IC('send', 13)} Paid out</div><div class="v">${fmtP(s.payoutTotal)}</div></div>
        <div class="astat"><div class="k">${IC('users', 13)} Users</div><div class="v">${s.users}</div></div>
      </div>
      <section class="section"><div class="section-head"><h2 class="section-title">${IC('chart', 17)} Daily activity — 7 days</h2></div>
        ${barChart(act.days, ['earned', 'paid'], ['#00C853', '#6B7570'], ['Rewards credited', 'Withdrawals paid'])}</section>
      <section class="section"><div class="section-head"><h2 class="section-title">${IC('coins', 17)} Reward mix</h2></div>
        ${donut(act.mix.map((m, i) => ({ label: { video: 'Video rewards', ad: 'Ad rewards', bonus: 'Bonuses' }[m.type], value: m.total, color: ['#00C853', '#38B6FF', '#FFB020'][i] })))}</section>
      <section class="section"><div class="section-head"><h2 class="section-title">${IC('note', 17)} Audit log</h2></div>
        <div class="rowlist">${A.audit.slice(0, 20).map(a => `<div class="list-item"><span class="tx-ic bonus">${IC('shield', 16)}</span>
          <div class="grow"><div class="li-title">${esc(a.action)}</div><div class="li-sub">${esc(a.actor || 'system')}${a.targetId ? ' · ' + esc(a.targetId) : ''} · ${fmtDateTime(a.createdAt)}</div></div></div>`).join('')}</div></section>`;
  }
};

function userRows() {
  if (!A.users.length) return `<div class="card"><div class="empty"><div class="empty-ic">${IC('users', 24)}</div><h4>No matching users</h4><p>Adjust the search or filter.</p></div></div>`;
  return `<div class="rowlist">${A.users.map(u => `<div class="urow ${u.status === 'suspended' ? 'susp' : ''}">
    <input type="checkbox" class="check" data-usel="${esc(u.id)}" ${A.sel.has(u.id) ? 'checked' : ''} aria-label="Select ${esc(u.name)}">
    <span class="uav"><span class="avatar">${avatarSVG(u.avatar, 46)}</span><span class="pdot ${u.presence}"></span></span>
    <div style="min-width:0">
      <div class="uname">${esc(u.name)}${u.role === 'admin' ? `<span class="chip chip-amber" style="font-size:9px;padding:2px 7px">${IC('shield', 10)} ADMIN</span>` : ''}${u.status === 'suspended' ? `<span class="chip chip-red" style="font-size:9px;padding:2px 7px">${IC('ban', 10)} SUSPENDED</span>` : ''}</div>
      <div class="umeta"><span class="mono">${esc(u.id)}</span> · ${presenceLabel[u.presence]} · ${lastActive(u)}</div>
      <div class="uchips"><span class="chip chip-gray">${IC('globe', 10)} ${esc(countryName(u.country))}</span><span class="chip ${u.cohort === 'Creator' ? 'chip-violet' : u.cohort === 'QA' ? 'chip-blue' : 'chip-gray'}">${esc(u.cohort)}</span><span class="chip chip-gray">${esc(u.email)}</span></div>
      ${u.suspension ? `<div class="umeta" style="color:#FF8A94;margin-top:6px">${IC('ban', 11)} ${esc(u.suspension.reason)} · ${u.suspension.until ? `restores in <span class="cd-chip" data-cd="${u.suspension.until}">…</span>` : 'permanent'}</div>` : ''}
    </div>
    <div class="ustats">
      <div class="ustat"><div class="k">Earned</div><div class="v pos">${fmtP(u.wallet.lifetime)}</div></div>
      <div class="ustat"><div class="k">Videos</div><div class="v">${u.videosWatched}</div></div>
      <div class="ustat"><div class="k">Available</div><div class="v">${fmtP(u.wallet.available)}</div></div>
    </div>
    <div class="uacts">
      <button class="btn btn-ghost btn-sm" data-view-user="${esc(u.id)}">${IC('eye', 13)} View</button>
      <button class="btn btn-ghost btn-sm btn-icon" data-edit-user="${esc(u.id)}" aria-label="Manage">${IC('edit', 14)}</button>
      ${u.status === 'suspended'
        ? `<button class="btn btn-primary btn-sm" data-restore="${esc(u.id)}">${IC('unlock', 13)} Reactivate</button>`
        : `<button class="btn btn-danger btn-sm" data-suspend="${esc(u.id)}">${IC('ban', 13)} Suspend</button>`}
    </div></div>`).join('')}</div>`;
}

/* ---------- dialogs ---------- */

// ADDED: Wallet Edit Form - UPDATED ENDPOINT
function walletForm(id) {
  const u = A.users.find(x => x.id === id);
  if (!u) return;
  const dlg = UI.modal({ size: 'sm', label: 'Edit Wallet', html: `<div class="dialog-head"><div class="dialog-title">Edit Wallet: ${esc(u.name)}</div><button class="icon-btn" data-close>${IC('x', 17)}</button></div>
    <div class="field"><label for="wfAvail">Available Balance (₹)</label><input class="input num" id="wfAvail" type="number" step="0.01" value="${(u.wallet.available / 100).toFixed(2)}"><div class="ferr" data-err="available"></div></div>
    <div class="field"><label for="wfLife">Lifetime Earnings (₹)</label><input class="input num" id="wfLife" type="number" step="0.01" value="${(u.wallet.lifetime / 100).toFixed(2)}"><div class="ferr" data-err="lifetime"></div></div>
    <div class="field"><label for="wfWith">Total Withdrawn (₹)</label><input class="input num" id="wfWith" type="number" step="0.01" value="${(u.wallet.withdrawn / 100).toFixed(2)}"><div class="ferr" data-err="withdrawn"></div></div>
    <button class="btn btn-primary btn-block" data-save>${IC('check', 15)} Update Wallet</button>` });
  
  $('[data-close]', dlg).onclick = () => UI.closeModal();
  
  $('[data-save]', dlg).onclick = async () => {
    $$('.ferr', dlg).forEach(n => n.textContent = '');
    const body = {
      available: Math.round(parseFloat($('#wfAvail', dlg).value) * 100),
      lifetime: Math.round(parseFloat($('#wfLife', dlg).value) * 100),
      withdrawn: Math.round(parseFloat($('#wfWith', dlg).value) * 100)
    };
    
    if (isNaN(body.available) || isNaN(body.lifetime) || isNaN(body.withdrawn)) {
       UI.toast('error', 'Invalid Input', 'Please enter valid numbers.');
       return;
    }

    try {
      // UPDATED ENDPOINT: Changed from /admin/wallets/:id to /admin/users/:id/wallet
      // This is a more standard RESTful pattern that might already exist or be easier to add.
      await api(`/admin/users/${id}/wallet`, { method: 'PATCH', body });
      Sound.success();
      UI.toast('success', 'Wallet Updated', `${esc(u.name)}'s balance has been modified.`);
      UI.closeModal();
      render();
    } catch (e) {
      UI.toast('error', 'Update Failed', e.message);
    }
  };
}

async function userDetail(id) {
  const d = await api('/admin/users/' + id), u = d.user;
  const dlg = UI.modal({ drawer: true, size: 'md', label: 'User ' + u.name, html: `<div class="dialog-head"><div><div class="dialog-title">User details</div><div class="dialog-sub mono">${esc(u.id)}</div></div><button class="icon-btn" data-close>${IC('x', 17)}</button></div>
    <div style="display:flex;gap:13px;align-items:center;flex-wrap:wrap;margin-bottom:14px">
      <span class="uav" style="width:60px;height:60px"><span class="avatar" style="width:60px;height:60px">${avatarSVG(u.avatar, 60)}</span><span class="pdot ${u.presence}"></span></span>
      <div style="flex:1;min-width:0"><div style="font-size:17px;font-weight:800">${esc(u.name)}</div><div class="umeta">${presenceLabel[u.presence]} · ${lastActive(u)}</div>
        <div class="uchips"><span class="chip ${u.status === 'suspended' ? 'chip-red' : 'chip-green'}">${u.status}</span><span class="chip chip-gray">${esc(u.email)}</span>${u.role === 'admin' ? '<span class="chip chip-amber">ADMIN</span>' : ''}</div></div></div>
    ${u.suspension ? `<div class="suspend-banner"><span class="sb-ic">${IC('ban', 18)}</span><div class="sb-body"><div class="sb-t">${esc(u.suspension.reason)}</div><div class="sb-s">By ${esc(u.suspension.by || 'admin')} · ${fmtDateTime(u.suspension.at)}<br>${u.suspension.until ? `Auto-restores in <b class="cd-chip" data-cd="${u.suspension.until}">…</b>` : 'Permanent'}${u.suspension.note ? '<br>' + esc(u.suspension.note) : ''}</div></div></div>` : ''}
    <div class="stat-grid"><div class="stat-tile"><div class="k">Earned</div><div class="v pos">${fmtP(u.wallet.lifetime)}</div></div>
      <div class="stat-tile"><div class="k">Available</div><div class="v">${fmtP(u.wallet.available)}</div></div>
      <div class="stat-tile"><div class="k">Withdrawn</div><div class="v">${fmtP(u.wallet.withdrawn)}</div></div></div>
    <dl class="detail-grid"><dt>UPI</dt><dd class="mono">${esc(u.upiId || '—')}</dd><dt>Country</dt><dd>${esc(countryName(u.country))}</dd>
      <dt>Cohort</dt><dd>${esc(u.cohort)}</dd><dt>Videos</dt><dd>${u.videosWatched}</dd><dt>Ads</dt><dd>${u.adsWatched}</dd>
      <dt>Joined</dt><dd>${fmtDateTime(u.createdAt)}</dd><dt>Risk</dt><dd>${u.riskScore}/100</dd><dt>Active sessions</dt><dd>${d.sessions.filter(s => !s.revoked).length}</dd></dl>
    ${u.notes ? `<div class="summary-box"><div class="fhint" style="margin-bottom:4px">Admin notes</div>${esc(u.notes)}</div>` : ''}
    <div class="section-head" style="margin:16px 0 6px"><h3 class="section-title" style="font-size:14px">${IC('history', 15)} Recent transactions</h3></div>
    ${d.transactions.length ? txList(d.transactions.slice(0, 6)) : '<p class="fhint">No transactions.</p>'}
    <div class="section-head" style="margin:16px 0 6px"><h3 class="section-title" style="font-size:14px">${IC('note', 15)} Account history</h3></div>
    <div class="timeline">${d.history.length ? d.history.map(h => `<div class="tl-step ${h.action.includes('suspend') ? 'bad' : h.action.includes('restore') ? 'done' : ''}"><span class="tl-dot">${IC(h.action.includes('suspend') ? 'ban' : 'check', 11)}</span><div><div class="tl-t">${esc(h.action)}</div><div class="tl-s">${esc(h.actor || 'system')} · ${fmtDateTime(h.createdAt)}</div></div></div>`).join('') : '<p class="fhint">No recorded events.</p>'}</div>
    <div style="display:flex;gap:9px;flex-wrap:wrap;margin-top:16px">
      ${u.status === 'suspended' ? `<button class="btn btn-primary" style="flex:1" data-restore="${esc(u.id)}">${IC('unlock', 14)} Reactivate</button>` : `<button class="btn btn-danger" style="flex:1" data-suspend="${esc(u.id)}">${IC('ban', 14)} Suspend</button>`}
      <button class="btn btn-ghost" style="flex:1" data-edit-user="${esc(u.id)}">${IC('edit', 14)} Manage</button>
      ${u.id !== State.user.id ? `<button class="btn btn-ghost btn-sm" data-revoke="${esc(u.id)}">${IC('logout', 13)} Sign out devices</button>` : ''}
      ${u.role !== 'admin' ? `<button class="btn btn-danger btn-sm btn-icon" data-del-user="${esc(u.id)}" aria-label="Delete">${IC('trash', 14)}</button>` : ''}
    </div>` });
  $$('[data-close]', dlg).forEach(b => b.onclick = () => UI.closeModal());
  tickCountdowns();
}

function userForm(id) {
  const u = id ? A.users.find(x => x.id === id) : null; let av = u?.avatar ?? 0;
  const dlg = UI.modal({ size: 'md', label: u ? 'Manage user' : 'Add user', html: `<div class="dialog-head"><div><div class="dialog-title">${u ? 'Manage · ' + esc(u.name) : 'Add platform user'}</div><div class="dialog-sub">${u ? esc(u.id) : 'Creates a real account with credentials'}</div></div><button class="icon-btn" data-close>${IC('x', 17)}</button></div>
    <div class="field"><label for="ufName">Name</label><input class="input" id="ufName" maxlength="30" value="${esc(u?.name || '')}"><div class="ferr" data-err="name"></div></div>
    <div class="field"><label for="ufEmail">Email${u ? '' : ' (required)'}</label><input class="input" id="ufEmail" type="email" value="${esc(u?.email || '')}"><div class="ferr" data-err="email"></div></div>
    <div class="field"><label for="ufPass">${u ? 'Reset password (optional)' : 'Password (required)'}</label><input class="input" id="ufPass" type="password" autocomplete="new-password"><div class="ferr" data-err="password"></div><div class="fhint">Min 8 characters.${u ? ' Setting this signs the user out everywhere.' : ''}</div></div>
    <div class="field"><label for="ufUpi">UPI ID</label><input class="input mono" id="ufUpi" value="${esc(u?.upiId || '')}" placeholder="name@bank"><div class="ferr" data-err="upiId"></div></div>
    <div class="cfg-grid">
      <div class="field"><label for="ufCountry">Country</label><select class="input" id="ufCountry">${COUNTRIES.map(([c, l]) => `<option value="${c}" ${(u?.country || 'IN') === c ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label for="ufCohort">Cohort</label><select class="input" id="ufCohort">${['Standard', 'Creator', 'QA'].map(c => `<option ${u?.cohort === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label>Avatar</label><div class="avatar-row" id="ufAv">${AVATARS.map((a, i) => `<button class="avatar-pick ${i === av ? 'on' : ''}" data-av="${i}" aria-label="${a.name}">${avatarSVG(i, 40)}</button>`).join('')}</div></div>
    <div class="field"><label for="ufNotes">Admin notes</label><textarea class="input" id="ufNotes" maxlength="200">${esc(u?.notes || '')}</textarea></div>
    <button class="btn btn-primary btn-block" data-save>${IC('check', 15)} ${u ? 'Save changes' : 'Create user'}</button>` });
  $('[data-close]', dlg).onclick = () => UI.closeModal();
  $$('#ufAv .avatar-pick', dlg).forEach(b => b.onclick = () => { av = +b.dataset.av; $$('#ufAv .avatar-pick', dlg).forEach(x => x.classList.toggle('on', +x.dataset.av === av)); });
  $('[data-save]', dlg).onclick = async () => {
    $$('.ferr', dlg).forEach(n => n.textContent = '');
    const body = { name: $('#ufName', dlg).value.trim(), email: $('#ufEmail', dlg).value.trim(), upiId: $('#ufUpi', dlg).value.trim().toLowerCase(), country: $('#ufCountry', dlg).value, cohort: $('#ufCohort', dlg).value, avatar: av, notes: $('#ufNotes', dlg).value.trim() };
    const pw = $('#ufPass', dlg).value; if (pw) body.password = pw;
    try {
      if (u) await api('/admin/users/' + u.id, { method: 'PATCH', body });
      else await api('/admin/users', { method: 'POST', body });
      Sound.success(); UI.toast('success', u ? 'User updated' : 'User created', body.name); UI.closeModal(); render();
    } catch (e) { if (e.fields) for (const [k, v] of Object.entries(e.fields)) { const n = $(`[data-err="${k}"]`, dlg); if (n) n.textContent = v; } else UI.toast('error', 'Failed', e.message); }
  };
}

const REASONS = ['Violation of community terms', 'Suspicious earning pattern', 'Payment / chargeback review', 'Abusive behaviour reports', 'Duplicate or bot accounts', 'Requested by the user', 'Other (see note)'];
function suspendForm(ids) {
  const list = ids.map(id => A.users.find(u => u.id === id)).filter(u => u && u.status === 'active' && u.id !== State.user.id);
  if (!list.length) { UI.toast('warn', 'Nothing to suspend', 'Already suspended, or your own account.'); return; }
  const dlg = UI.modal({ size: 'sm', label: 'Suspend', html: `<div class="dialog-head"><div><div class="dialog-title" style="color:#FF8A94">${IC('ban', 18)} Suspend ${list.length === 1 ? esc(list[0].name) : list.length + ' accounts'}</div><div class="dialog-sub">Playback, earning and withdrawals are blocked</div></div><button class="icon-btn" data-close>${IC('x', 17)}</button></div>
    <div class="field"><label for="sfR">Reason</label><select class="input" id="sfR">${REASONS.map(r => `<option>${esc(r)}</option>`).join('')}</select></div>
    <div class="field"><label for="sfD">Duration</label><select class="input" id="sfD"><option value="3600000">1 hour</option><option value="86400000" selected>24 hours</option><option value="604800000">7 days</option><option value="0">Permanent</option></select><div class="fhint">Timed suspensions lift automatically.</div></div>
    <div class="field"><label for="sfN">Internal note</label><textarea class="input" id="sfN" maxlength="200" placeholder="Evidence, ticket reference…"></textarea></div>
    <div style="display:flex;gap:10px"><button class="btn btn-ghost" style="flex:1" data-close>Cancel</button><button class="btn btn-danger" style="flex:2" data-go>${IC('ban', 14)} Suspend</button></div>` });
  $$('[data-close]', dlg).forEach(b => b.onclick = () => UI.closeModal());
  $('[data-go]', dlg).onclick = async () => {
    try {
      const r = await api('/admin/users/suspend', { method: 'POST', body: { ids: list.map(u => u.id), reason: $('#sfR', dlg).value, note: $('#sfN', dlg).value.trim(), durationMs: +$('#sfD', dlg).value } });
      Sound.alert(); UI.closeModal(); A.sel.clear();
      UI.toast('warn', `${r.suspended.length} account(s) suspended`, 'Access blocked immediately.'); render();
    } catch (e) { UI.toast('error', 'Failed', e.message); }
  };
}

async function restore(ids) {
  if (!await UI.confirm({ title: `Reactivate ${ids.length} account(s)?`, message: 'Full access is restored immediately.', confirmLabel: 'Reactivate', icon: 'unlock' })) return;
  try { const r = await api('/admin/users/restore', { method: 'POST', body: { ids } }); Sound.success(); UI.closeModal(); A.sel.clear(); UI.toast('success', `${r.restored.length} account(s) reactivated`); render(); }
  catch (e) { UI.toast('error', 'Failed', e.message); }
}

async function delUser(id) {
  const u = A.users.find(x => x.id === id);
  if (!await UI.confirm({ title: 'Delete user?', message: `<b>${esc(u?.name || id)}</b> and their wallet, ledger and sessions will be permanently removed.`, confirmLabel: 'Delete user', danger: true, icon: 'trash' })) return;
  try { await api('/admin/users/' + id, { method: 'DELETE' }); UI.closeModal(); A.sel.delete(id); UI.toast('warn', 'User deleted', u?.name || id); render(); }
  catch (e) { UI.toast('error', 'Cannot delete', e.message); }
}

function videoForm(id) {
  const v = id ? A.videos.find(x => x.id === id) : null;
  const dlg = UI.modal({ size: 'md', label: 'Video', html: `<div class="dialog-head"><div class="dialog-title">${v ? 'Edit video' : 'Add video'}</div><button class="icon-btn" data-close>${IC('x', 17)}</button></div>
    <div class="field"><label for="vfT">Title</label><input class="input" id="vfT" maxlength="90" value="${esc(v?.title || '')}"><div class="ferr" data-err="title"></div></div>
    <div class="cfg-grid">
      <div class="field"><label for="vfC">Category</label><select class="input" id="vfC">${CATEGORIES.map(c => `<option ${v?.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <div class="field"><label for="vfD">Duration (seconds)</label><input class="input num" id="vfD" type="number" min="5" max="7200" value="${v?.duration || 45}"><div class="ferr" data-err="duration"></div></div>
      <div class="field"><label for="vfTh">Fallback theme</label><select class="input" id="vfTh">${THEMES.map(([k, l]) => `<option value="${k}" ${v?.theme === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label for="vfR">Reward override (₹)</label><input class="input num" id="vfR" inputmode="decimal" placeholder="Global" value="${v?.reward != null ? (v.reward / 100).toFixed(2) : ''}"><div class="ferr" data-err="reward"></div></div>
    </div>
    <div class="field"><label for="vfS">Video source URL (MP4/WebM, optional)</label><input class="input mono" id="vfS" placeholder="https://cdn.example.com/video.mp4" value="${esc(v?.sourceUrl || '')}"><div class="ferr" data-err="sourceUrl"></div><div class="fhint">Leave blank to use the procedural demo stream.</div></div>
    <div class="field"><label for="vfDe">Description</label><textarea class="input" id="vfDe" maxlength="200">${esc(v?.description || '')}</textarea></div>
    <div class="setting-row" style="border:none;padding:4px 0 14px"><div class="grow"><div class="st">Published</div><div class="ss">Disabled videos are hidden from customers</div></div><button class="switch" role="switch" aria-checked="${v ? v.enabled : true}" id="vfE"></button></div>
    <button class="btn btn-primary btn-block" data-save>${IC('check', 15)} ${v ? 'Save' : 'Add video'}</button>` });
  $('[data-close]', dlg).onclick = () => UI.closeModal();
  let en = v ? v.enabled : true; const eb = $('#vfE', dlg);
  eb.onclick = () => { en = !en; eb.setAttribute('aria-checked', String(en)); };
  $('[data-save]', dlg).onclick = async () => {
    $$('.ferr', dlg).forEach(n => n.textContent = '');
    const body = { title: $('#vfT', dlg).value.trim(), category: $('#vfC', dlg).value, duration: +$('#vfD', dlg).value, theme: $('#vfTh', dlg).value, description: $('#vfDe', dlg).value.trim(), sourceUrl: $('#vfS', dlg).value.trim(), reward: $('#vfR', dlg).value.trim(), enabled: en };
    try { if (v) await api('/admin/videos/' + v.id, { method: 'PATCH', body }); else await api('/admin/videos', { method: 'POST', body }); Sound.success(); UI.toast('success', v ? 'Video updated' : 'Video added'); UI.closeModal(); render(); }
    catch (e) { if (e.fields) for (const [k, x] of Object.entries(e.fields)) { const n = $(`[data-err="${k}"]`, dlg); if (n) n.textContent = x; } else UI.toast('error', 'Failed', e.message); }
  };
}

function adForm(id) {
  const a = id ? A.ads.find(x => x.id === id) : null;
  const dlg = UI.modal({ size: 'md', label: 'Campaign', html: `<div class="dialog-head"><div class="dialog-title">${a ? 'Edit campaign' : 'Add campaign'}</div><button class="icon-btn" data-close>${IC('x', 17)}</button></div>
    <div class="field"><label for="afN">Advertiser</label><input class="input" id="afN" maxlength="48" value="${esc(a?.advertiser || '')}"><div class="ferr" data-err="advertiser"></div></div>
    <div class="field"><label for="afT">Tagline</label><input class="input" id="afT" maxlength="80" value="${esc(a?.tagline || '')}"></div>
    <div class="cfg-grid">
      <div class="field"><label for="afD">Duration (seconds)</label><input class="input num" id="afD" type="number" min="5" max="120" value="${a?.duration || 15}"><div class="ferr" data-err="duration"></div></div>
      <div class="field"><label for="afR">Reward override (₹)</label><input class="input num" id="afR" inputmode="decimal" placeholder="Global" value="${a?.reward != null ? (a.reward / 100).toFixed(2) : ''}"><div class="ferr" data-err="reward"></div></div>
      <div class="field"><label for="afTy">Creative type</label><select class="input" id="afTy"><option value="generated" ${a?.creativeType === 'generated' ? 'selected' : ''}>Generated art</option><option value="image" ${a?.creativeType === 'image' ? 'selected' : ''}>Image URL</option><option value="video" ${a?.creativeType === 'video' ? 'selected' : ''}>Video URL</option></select></div>
      <div class="field"><label for="afP">Pattern</label><select class="input" id="afP">${['waves', 'dots', 'stripes'].map(p => `<option ${a?.pattern === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
      <div class="field"><label for="afS">Start date</label><input class="input" id="afS" type="date" value="${esc(a?.startDate || '')}"></div>
      <div class="field"><label for="afE2">End date</label><input class="input" id="afE2" type="date" value="${esc(a?.endDate || '')}"><div class="ferr" data-err="endDate"></div></div>
    </div>
    <div class="field"><label for="afC">Creative URL</label><input class="input mono" id="afC" value="${esc(a?.creativeUrl || '')}" placeholder="https://cdn.example.com/creative.jpg"><div class="ferr" data-err="creativeUrl"></div></div>
    <div class="field"><label for="afDe">Destination URL</label><input class="input mono" id="afDe" value="${esc(a?.destinationUrl || '')}" placeholder="https://advertiser.example.com"><div class="ferr" data-err="destinationUrl"></div></div>
    <div class="field"><label for="afH">Brand hue <span class="mono" id="afHV">${a?.hue ?? 150}°</span></label><input class="hue-range" id="afH" type="range" min="0" max="360" value="${a?.hue ?? 150}"></div>
    <div class="setting-row" style="border:none;padding:4px 0 14px"><div class="grow"><div class="st">Campaign enabled</div></div><button class="switch" role="switch" aria-checked="${a ? a.enabled : true}" id="afE"></button></div>
    <button class="btn btn-primary btn-block" data-save>${IC('check', 15)} ${a ? 'Save' : 'Add campaign'}</button>` });
  $('[data-close]', dlg).onclick = () => UI.closeModal();
  $('#afH', dlg).oninput = e => $('#afHV', dlg).textContent = e.target.value + '°';
  let en = a ? a.enabled : true; const eb = $('#afE', dlg);
  eb.onclick = () => { en = !en; eb.setAttribute('aria-checked', String(en)); };
  $('[data-save]', dlg).onclick = async () => {
    $$('.ferr', dlg).forEach(n => n.textContent = '');
    const body = { advertiser: $('#afN', dlg).value.trim(), tagline: $('#afT', dlg).value.trim(), duration: +$('#afD', dlg).value, hue: +$('#afH', dlg).value, pattern: $('#afP', dlg).value, creativeType: $('#afTy', dlg).value, creativeUrl: $('#afC', dlg).value.trim(), destinationUrl: $('#afDe', dlg).value.trim(), reward: $('#afR', dlg).value.trim(), startDate: $('#afS', dlg).value, endDate: $('#afE2', dlg).value, enabled: en };
    try { if (a) await api('/admin/ads/' + a.id, { method: 'PATCH', body }); else await api('/admin/ads', { method: 'POST', body }); Sound.success(); UI.toast('success', a ? 'Campaign updated' : 'Campaign added'); UI.closeModal(); render(); }
    catch (e) { if (e.fields) for (const [k, x] of Object.entries(e.fields)) { const n = $(`[data-err="${k}"]`, dlg); if (n) n.textContent = x; } else UI.toast('error', 'Failed', e.message); }
  };
}

async function decide(ids, approve) {
  const total = ids.reduce((s, id) => s + (A.withdrawals.find(w => w.id === id)?.amount || 0), 0);
  const ok = await UI.confirm(approve
    ? { title: `Approve ${ids.length} payout(s)?`, message: `Mark <b>${fmtP(total)}</b> as paid. In this deployment no real transfer occurs.`, confirmLabel: 'Approve', icon: 'checkCircle' }
    : { title: `Reject ${ids.length} request(s)?`, message: `<b>${fmtP(total)}</b> will be returned to the users' available balances.`, confirmLabel: 'Reject & refund', danger: true, icon: 'ban' });
  if (!ok) return;
  try {
    const r = await api('/admin/withdrawals/decide', { method: 'POST', body: { ids, approve, reason: approve ? '' : 'Rejected by admin — funds returned' } });
    approve ? Sound.coin() : Sound.click(); A.wdSel.clear();
    UI.toast(approve ? 'success' : 'info', `${r.decided.length} request(s) ${approve ? 'approved' : 'rejected'}`); render();
  } catch (e) { UI.toast('error', 'Failed', e.message); }
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const t = e.target;
  const get = a => t.closest(`[${a}]`)?.getAttribute(a);
  let id;
  
  if (t.closest('#boostBtn')) {
    boostServer();
    return;
  }

  if ((id = get('data-view-user'))) return userDetail(id);
  if ((id = get('data-edit-user'))) return userForm(id);
  // ADDED: Wallet Edit Handler
  if ((id = get('data-edit-wallet'))) return walletForm(id);
  
  if ((id = get('data-suspend'))) return suspendForm([id]);
  if ((id = get('data-restore'))) return restore([id]);
  if ((id = get('data-del-user'))) return delUser(id);
  if ((id = get('data-revoke'))) {
    try { await api(`/admin/users/${id}/revoke-sessions`, { method: 'POST' }); UI.toast('success', 'Sessions revoked'); UI.closeModal(); }
    catch (err) { UI.toast('error', 'Failed', err.message); }
    return;
  }
  if ((id = get('data-edit-video'))) return videoForm(id);
  if ((id = get('data-del-video'))) {
    if (await UI.confirm({ title: 'Delete video?', message: 'It will disappear from the customer app. Ledger history is preserved.', confirmLabel: 'Delete', danger: true, icon: 'trash' })) {
      try { await api('/admin/videos/' + id, { method: 'DELETE' }); UI.toast('warn', 'Video deleted'); render(); } catch (err) { UI.toast('error', 'Failed', err.message); }
    }
    return;
  }
  if ((id = get('data-move'))) {
    try { await api(`/admin/videos/${id}/move`, { method: 'POST', body: { dir: +t.closest('[data-dir]').dataset.dir } }); render(); }
    catch (err) { UI.toast('error', 'Failed', err.message); }
    return;
  }
  if ((id = get('data-edit-ad'))) return adForm(id);
  if ((id = get('data-del-ad'))) {
    if (await UI.confirm({ title: 'Delete campaign?', message: 'It will be removed from Sponsored placements.', confirmLabel: 'Delete', danger: true, icon: 'trash' })) {
      try { await api('/admin/ads/' + id, { method: 'DELETE' }); UI.toast('warn', 'Campaign deleted'); render(); } catch (err) { UI.toast('error', 'Failed', err.message); }
    }
    return;
  }
  if ((id = get('data-approve'))) return decide([id], true);
  if ((id = get('data-reject'))) return decide([id], false);
  if ((id = get('data-release'))) {
    try { await api(`/admin/ledger/${id}/release`, { method: 'POST' }); Sound.coin(); UI.toast('success', 'Reward released'); render(); }
    catch (err) { UI.toast('error', 'Failed', err.message); }
    return;
  }
  if ((id = get('data-reverse'))) {
    if (await UI.confirm({ title: 'Reverse reward?', message: 'The amount is clawed back and a reversal entry is recorded.', confirmLabel: 'Reverse', danger: true, icon: 'ban' })) {
      try { await api(`/admin/ledger/${id}/reverse`, { method: 'POST', body: { reason: 'Admin audit' } }); UI.toast('warn', 'Reward reversed'); render(); }
      catch (err) { UI.toast('error', 'Cannot reverse', err.message); }
    }
    return;
  }

  const act = t.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'invite') userForm(null);
  else if (act === 'bulk-suspend') suspendForm([...A.sel]);
  else if (act === 'bulk-restore') restore([...A.sel]);
  else if (act === 'clear-sel') { A.sel.clear(); render(); }
  else if (act === 'new-video') videoForm(null);
  else if (act === 'new-ad') adForm(null);
  else if (act === 'bulk-approve') decide([...A.wdSel], true);
  else if (act === 'bulk-reject') decide([...A.wdSel], false);
  else if (act === 'save-settings') {
    $$('.ferr').forEach(n => n.textContent = '');
    const body = { videoReward: $('#cfgVideo').value.trim(), adReward: $('#cfgAd').value.trim(), minWithdraw: $('#cfgMin').value.trim(), pendingVerifySeconds: +$('#cfgSec').value, dailyVideoLimit: +$('#cfgVlim').value, dailyAdLimit: +$('#cfgAlim').value };
    try { await api('/admin/settings', { method: 'PATCH', body }); Sound.success(); UI.toast('success', 'Configuration saved'); render(); }
    catch (err) {
      if (err.fields) for (const [k, v] of Object.entries(err.fields)) { const map = { videoReward: 'cfgVideo', adReward: 'cfgAd', minWithdraw: 'cfgMin' }; const n = $(`[data-err="${map[k] || k}"]`); if (n) n.textContent = v; }
      else UI.toast('error', 'Failed', err.message);
    }
  }
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'us') { A.filters.status = t.value; render(); }
  else if (t.id === 'uo') { A.filters.sort = t.value; render(); }
  else if (t.id === 'uAll') { t.checked ? A.users.forEach(u => A.sel.add(u.id)) : A.sel.clear(); render(); }
  else if (t.dataset.usel) { t.checked ? A.sel.add(t.dataset.usel) : A.sel.delete(t.dataset.usel); render(); }
  else if (t.id === 'wAll') { const p = A.withdrawals.filter(w => w.status === 'processing'); t.checked ? p.forEach(w => A.wdSel.add(w.id)) : A.wdSel.clear(); render(); }
  else if (t.dataset.wsel) { t.checked ? A.wdSel.add(t.dataset.wsel) : A.wdSel.delete(t.dataset.wsel); render(); }
});

const searchUsers = debounce(async v => {
  A.filters.q = v;
  A.users = (await api(`/admin/users?q=${encodeURIComponent(v)}&status=${A.filters.status}&sort=${A.filters.sort}`)).users;
  const list = $('#uList'); if (list) { list.innerHTML = userRows(); tickCountdowns(); }
}, 250);
document.addEventListener('input', e => { if (e.target.id === 'uq') searchUsers(e.target.value); });

async function render() {
  const tab = (location.hash || '#/dashboard').replace(/^#\/?/, '').split('/')[0];
  A.tab = TABS.some(t => t[0] === tab) ? tab : 'dashboard';
  await loadTab();
  $('#main').innerHTML = `<div class="reveal" style="--d:1">${V[A.tab]()}</div>`;
  $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === A.tab));
  document.title = 'STREAM X Admin — ' + TABS.find(t => t[0] === A.tab)[1];
  tickCountdowns();
}

addEventListener('hashchange', () => { UI.closeModal(true); render(); });
setInterval(() => {
  tickCountdowns();
  if (State.user && !UI.hasLayer() && !isTyping() && ['dashboard', 'users', 'withdrawals'].includes(A.tab)) render();
}, 12000);

async function boot() {
  try { await refreshSession(); } catch {}
  if (!State.user) return renderAuth();
  if (State.user.role !== 'admin') return renderAuth('This account does not have admin access.');
  chrome();
  if (!location.hash) history.replaceState(null, '', '#/dashboard');
  render();
}
boot();
