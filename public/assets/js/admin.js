/* STREAM X — admin console. Simplified header: logo left, logout right only. */
import {
  $, $$, esc, fmtP, fmtPT, fmtDur, fmtDateTime, ago, IC, CATEGORIES, THEMES, COUNTRIES, countryName,
  api, State, refreshSession, UI, Sound, Scenes, avatarSVG, AVATARS, txList,
  tickCountdowns, debounce, isTyping, barChart, donut, hashStr
} from './core.js';

const A = {
  tab: 'dashboard', stats: null, users: [], filters: { q: '', status: 'all', sort: 'active' },
  sel: new Set(), wdSel: new Set(), settings: null, videos: [], ads: [], withdrawals: [],
  ledger: [], activity: null, audit: [], sound: localStorage.getItem('sx_admin_sound') !== 'off'
};
const TABS = [['dashboard', 'Dashboard', 'chart'], ['users', 'Users', 'users'], ['settings', 'Rewards', 'sliders'], ['videos', 'Videos', 'film'], ['ads', 'Ads', 'mega'], ['withdrawals', 'Withdrawals', 'send'], ['analytics', 'Analytics', 'trend']];

function chrome() {
  $('#chrome').hidden = false;
  
  // Sidebar navigation
  $('#sideNav').innerHTML = TABS.map(([k, l, i]) => `<a class="snav" href="#/${k}" data-nav="${k}">${IC(i, 18)} ${l}</a>`).join('');
  
  // Bottom nav for mobile
  $('#bottomnav').innerHTML = TABS.slice(0, 5).map(([k, l, i]) => `<a href="#/${k}" data-nav="${k}">${IC(i, 20)}<span>${l}</span></a>`).join('');
  
  // SIDEBAR FOOTER - show user info here instead of header
  const sideFoot = $('.side-foot');
  if (sideFoot) {
    sideFoot.innerHTML = `
      <div class="card" style="padding:12px">
        <div class="fhint">Signed in as</div>
        <div style="font-weight:800;font-size:14px;margin-top:4px">${esc(State.user.name)}</div>
        <button class="btn btn-danger btn-sm btn-block" id="sidebarLogoutBtn" style="margin-top:10px">${IC('logout', 14)} Sign out</button>
      </div>`;
    
    $('#sidebarLogoutBtn').onclick = async () => {
      if (!await UI.confirm({ title: 'Sign out?', message: 'End this admin session.', confirmLabel: 'Sign out', icon: 'logout' })) return;
      await api('/auth/logout', { method: 'POST' }); 
      State.user = null; 
      renderAuth();
    };
  }
  
  // HEADER - ONLY LOGO LEFT, ONLY LOGOUT BUTTON RIGHT
  const topbar = $('#topbar');
  if (topbar) {
    topbar.innerHTML = `
      <a class="brand" href="#/dashboard">
        <span class="brand-mark"><svg width="15" height="15" viewBox="0 0 24 24" fill="#04160B"><path d="M7 4.8v14.4c0 .9 1 1.5 1.8 1L20 13c.8-.5.8-1.6 0-2.1L8.8 3.8C8 3.3 7 3.9 7 4.8Z"/></svg></span>
        <span>STREAM&nbsp;<span class="x">X</span></span>
      </a>
      <div class="top-spacer"></div>
      <button class="btn btn-danger btn-sm admin-header-logout" aria-label="Sign out">
        ${IC('logout', 14)} Sign out
      </button>`;
    
    $('.admin-header-logout', topbar).onclick = async () => {
      if (!await UI.confirm({ title: 'Sign out?', message: 'End this admin session.', confirmLabel: 'Sign out', icon: 'logout' })) return;
      await api('/auth/logout', { method: 'POST' }); 
      State.user = null; 
      renderAuth();
    };
  }
  
  // Sound toggle stays but moves to sidebar footer area
  const paint = () => { 
    const sb = $('#soundToggleSidebar');
    if (sb) sb.innerHTML = `${IC(A.sound ? 'vol' : 'volX', 16)} ${A.sound ? 'Sound on' : 'Sound off'}`;
  };
  
  // Add sound toggle to sidebar if exists
  const sidebar = $('#sidebar');
  if (sidebar && !$('#soundToggleSidebar')) {
    const div = document.createElement('div');
    div.className = 'card';
    div.style.cssText = 'padding:10px;margin-top:10px';
    div.innerHTML = `<button class="btn btn-ghost btn-sm btn-block" id="soundToggleSidebar">${IC(A.sound ? 'vol' : 'volX', 16)} ${A.sound ? 'Sound on' : 'Sound off'}</button>`;
    sidebar.appendChild(div);
    $('#soundToggleSidebar').onclick = () => { 
      A.sound = !A.sound; 
      localStorage.setItem('sx_admin_sound', A.sound ? 'on' : 'off'); 
      Sound.setEnabled(A.sound); 
      paint(); 
    };
  }
  
  Sound.setEnabled(A.sound); 
  paint();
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

// ... rest of the functions remain unchanged ...

async function loadTab() {
  const t = A.tab;
  if (t === 'dashboard') {
    A.stats = await api('/admin/stats');
    A.ledger = (await api('/admin/ledger')).entries;
    A.users = (await api('/admin/users')).users;
  }
  if (t === 'users') A.users = (await api(`/admin/users?q=${encodeURIComponent(A.filters.q)}&status=${A.filters.status}&sort=${A.filters.sort}`)).users;
  if (t === 'settings') A.settings = (await api('/admin/settings')).settings;
  if (t === 'videos') A.videos = (await api('/admin/videos')).videos;
  if (t === 'ads') A.ads = (await api('/admin/ads')).ads;
  if (t === 'withdrawals') A.withdrawals = (await api('/admin/withdrawals')).withdrawals;
  if (t === 'analytics') { A.activity = await api('/admin/activity'); A.stats = await api('/admin/stats'); A.audit = (await api('/admin/audit')).entries; }
}

const presenceLabel = { online: 'Active now', idle: 'Idle', offline: 'Offline', suspended: 'Suspended' };
const lastActive = u => u.status === 'suspended' ? 'Suspended ' + ago(u.suspension?.at || u.lastActiveAt) : u.presence === 'online' ? 'Active now' : ago(u.lastActiveAt);

const V = {
  dashboard() { /* ... same as before ... */ },
  users() { /* ... same as before ... */ },
  settings() { /* ... same as before ... */ },
  videos() { /* ... same as before ... */ },
  ads() { /* ... same as before ... */ },
  withdrawals() { /* ... same as before ... */ },
  analytics() { /* ... same as before ... */ }
};

function userRows() { /* ... same as before ... */ }

/* ---------- dialogs ---------- */
async function userDetail(id) { /* ... same as before ... */ }
function userForm(id) { /* ... same as before ... */ }
const REASONS = ['Violation of community terms', 'Suspicious earning pattern', 'Payment / chargeback review', 'Abusive behaviour reports', 'Duplicate or bot accounts', 'Requested by the user', 'Other (see note)'];
function suspendForm(ids) { /* ... same as before ... */ }
async function restore(ids) { /* ... same as before ... */ }
async function delUser(id) { /* ... same as before ... */ }
function videoForm(id) { /* ... same as before ... */ }
function adForm(id) { /* ... same as before ... */ }
async function decide(ids, approve) { /* ... same as before ... */ }

/* ---------- events ---------- */
document.addEventListener('click', async e => { /* ... same as before ... */ });
document.addEventListener('change', e => { /* ... same as before ... */ });
const searchUsers = debounce(async v => { /* ... same as before ... */ }, 250);
document.addEventListener('input', e => { if (e.target.id === 'uq') searchUsers(e.target.value); });

async function render() { /* ... same as before ... */ }
addEventListener('hashchange', () => { UI.closeModal(true); render(); });
setInterval(() => { /* ... same as before ... */ }, 12000);

async function boot() {
  try { await refreshSession(); } catch {}
  if (!State.user) return renderAuth();
  if (State.user.role !== 'admin') return renderAuth('This account does not have admin access.');
  chrome();
  if (!location.hash) history.replaceState(null, '', '#/dashboard');
  render();
}
boot();
