import { firebaseConfig, ROOT_ID, ADMIN_NAME } from './firebase-config.js';
import { createStore } from './store.js';
import { T, getLang, setLang } from './i18n.js';
import * as M from './model.js';

const $ = s => document.querySelector(s);
const main = $('#main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const enc = encodeURIComponent;
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const codeParam = (new URLSearchParams(location.search).get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

let lang = getLang(), t = T(lang);
let store, S, D = { P: {}, kids: {}, g: {} };
let dirty = false, lastRoute = '', query = '', onlyMissing = false, installEvt = null;

/* ---------- utilitaires ---------- */
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => el.classList.remove('on'), 3500);
}
function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  return { name: parts[0] || 'home', id: parts[1] ? decodeURIComponent(parts[1]) : null };
}
function derive() {
  const P = S.persons, kids = M.childrenIndex(P);
  const root = P[ROOT_ID] ? ROOT_ID : Object.keys(P)[0];
  return { P, kids, g: root ? M.generations(P, root, kids) : {} };
}
const firstOf = id => (D.P[id]?.first || '').split(' ')[0] || '?';
function nameOf(id) {
  const p = D.P[id];
  if (!p) return '?';
  if (p.first) return [p.first, p.last || p.marriedLast].filter(Boolean).join(' ');
  const r = M.relatives(D.P, id, D.kids), f = p.sex === 'f';
  if (r.spouses.length) {
    const s = r.spouses[0];
    return `${t(s.kind === 'ex' ? (f ? 'exWifeOf' : 'exHusbandOf') : (f ? 'wifeOf' : 'husbandOf'))} ${firstOf(s.id)}`;
  }
  if (r.parents.length) return `${t(f ? 'daughterOf' : 'sonOf')} ${firstOf(r.parents[0])}`;
  return t('nameless');
}
function relLine(id) {
  const p = D.P[id];
  if (!p.first) return '';
  const r = M.relatives(D.P, id, D.kids), f = p.sex === 'f';
  const named = r.parents.filter(x => D.P[x].first).map(firstOf);
  if (named.length) return `${t(f ? 'daughterOf' : 'sonOf')} ${named.join(' ' + t('and') + ' ')}`;
  const s = r.spouses.find(x => D.P[x.id].first);
  if (s) return `${t(s.kind === 'ex' ? (f ? 'exWifeOf' : 'exHusbandOf') : (f ? 'wifeOf' : 'husbandOf'))} ${firstOf(s.id)}`;
  return '';
}
function bornLine(p) {
  let s = p.birth ? '° ' + p.birth : '';
  if (p.birthPlace) s += (s ? ', ' : '° ') + p.birthPlace;
  if (!s) s = t('birthUnknown');
  if (p.death) s += ` · † ${p.death}${p.deathPlace ? ', ' + p.deathPlace : ''}`;
  return s;
}
const missLabel = m => m.startsWith('check:') ? `${t(m.slice(6))} (${t('check')})` : t(m);
const fmtDate = ms => new Date(ms).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
function summary(s) {
  if (s.type === 'edit') return `${t('typeEdit')} ${nameOf(s.personId)}: ${Object.keys(s.fields || {}).map(k => t(k).toLowerCase()).join(', ')}`;
  return `${t('typeAdd')} ${nameOf(s.of)}: ${s.fields?.first || t('newPerson')} (${t('rel_' + s.relation).toLowerCase()})`;
}
function collect(form, p) {
  const fd = new FormData(form), out = {};
  for (const k of M.FIELDS) {
    if (!fd.has(k)) continue;
    const v = String(fd.get(k)).trim().slice(0, k === 'note' ? 1000 : 120);
    if (v !== (p[k] || '')) out[k] = v;
  }
  return out;
}

/* ---------- morceaux de formulaire ---------- */
function fld(p, k, hint) {
  const chk = (p.check || []).includes(k);
  return `<label class="f"><span>${t(k)}${chk ? ` <em>${t('check')}</em>` : ''}</span><input id="f_${k}" name="${k}" value="${esc(p[k] || '')}" maxlength="120" autocomplete="off">${hint ? `<small>${t(hint)}</small>` : ''}</label>`;
}
function personFields(p) {
  return `<div class="row">${fld(p, 'first')}${fld(p, 'last')}</div>
  <div class="row"><label class="f"><span>${t('sex')}</span><select id="f_sex" name="sex"><option value=""></option><option value="m"${p.sex === 'm' ? ' selected' : ''}>${t('m')}</option><option value="f"${p.sex === 'f' ? ' selected' : ''}>${t('f')}</option></select></label>${p.sex === 'f' || p.marriedLast ? fld(p, 'marriedLast') : '<span></span>'}</div>
  <div class="row">${fld(p, 'birth', 'birthHint')}${fld(p, 'birthPlace')}</div>
  <div class="row">${fld(p, 'death', 'deathHint')}${fld(p, 'deathPlace')}</div>
  <label class="f"><span>${t('note')}</span><textarea id="f_note" name="note" rows="3" maxlength="1000">${esc(p.note || '')}</textarea></label>`;
}
function sourceBlock() {
  if (S.isAdmin) return '';
  return `<fieldset class="src"><legend>${t('source')}</legend>${['memory', 'told', 'doc', 'grave'].map((k, i) => `<label class="radio"><input type="radio" name="source" value="${k}"${i === 0 ? ' checked' : ''}> ${t('src_' + k)}</label>`).join('')}</fieldset>
  <label class="f"><span>${esc(t('comment', ADMIN_NAME))}</span><textarea id="f_comment" name="comment" rows="2" maxlength="1000"></textarea></label>`;
}

/* ---------- vues ---------- */
function viewJoin() {
  return `<section class="join"><h1>${t('joinTitle')}</h1><p class="lead">${esc(t('joinHelp', ADMIN_NAME))}</p>
  <form id="joinForm" class="form">
    <label class="f"><span>${t('codeLabel')}</span><input id="j_code" name="code" required maxlength="12" autocomplete="off" autocapitalize="characters" value="${esc(codeParam)}"></label>
    <label class="f"><span>${t('nameLabel')}</span><input id="j_name" name="name" required maxlength="60" autocomplete="name"></label>
    <p class="err" id="joinErr" hidden></p>
    <button class="btn" type="submit">${t('joinBtn')}</button>
  </form>
  <p class="small"><a href="#/admin">${t('adminLink')}</a></p></section>`;
}
function viewAdminLogin() {
  if (S.user && !S.user.anonymous) {
    return `<section class="join"><h1>${t('tabAdmin')}</h1><p>${t('notAdmin')}</p><p><code class="uid">${esc(S.user.uid)}</code></p><p class="lead">${t('adminHowTo')}</p><button class="btn ghost" id="signout">${t('signOut')}</button></section>`;
  }
  return `<section class="join"><h1>${t('tabAdmin')}</h1><button class="btn" id="gsignin">${t('adminLogin')}</button><p class="small"><a href="#/">${t('back')}</a></p></section>`;
}
function card(id) {
  const p = D.P[id], miss = M.missing(p), nm = nameOf(id), rl = relLine(id);
  return `<a class="card${p.first ? '' : ' ph'}${miss.length ? ' miss' : ''}" href="#/p/${enc(id)}" data-q="${esc(norm(nm + ' ' + (p.last || '') + ' ' + (p.marriedLast || '')))}" data-m="${miss.length}">
    <span class="nm">${esc(nm)}</span>${rl ? `<span class="rl">${esc(rl)}</span>` : ''}<span class="bd">${esc(bornLine(p))}</span>
    <span class="badge${miss.length ? '' : ' ok'}">${esc(miss.length ? t('missingN', miss.length) : t('complete'))}</span></a>`;
}
function viewHome() {
  const ids = Object.keys(D.P);
  if (!ids.length) return `<p class="empty">${esc(t('emptyTree', ADMIN_NAME))}</p>${S.isAdmin ? `<p><a class="btn" href="#/admin">${t('importTitle')}</a></p>` : ''}`;
  const total = ids.length, miss = ids.reduce((a, id) => a + M.missing(D.P[id]).length, 0);
  const gens = M.ordered(D.P, D.g);
  return `<section class="intro"><p class="lead">${esc(t('intro', ADMIN_NAME))}</p>
    <div class="figs"><div><b>${total}</b><span>${t('people')}</span></div><div><b>${miss}</b><span>${t('toFind')}</span></div></div></section>
  <div class="filters"><input id="q" type="search" placeholder="${t('search')}" aria-label="${t('search')}" value="${esc(query)}">
    <label class="tg"><input type="checkbox" id="om"${onlyMissing ? ' checked' : ''}> ${t('onlyMissing')}</label></div>
  ${gens.map((G, i) => `<section class="gen"><h2>${esc(t('gen', i + 1))}</h2><div class="grid">${G.ids.map(card).join('')}</div></section>`).join('')}
  <p class="empty" id="noRes" hidden>${t('noResult')}</p>`;
}
function chips(label, list) {
  if (!list.length) return '';
  return `<div class="rel"><span>${label}</span><div>${list.map(x => {
    const id = x.id || x;
    return `<a class="chip" href="#/p/${enc(id)}">${esc(nameOf(id))}${x.kind === 'ex' ? ' ' + t('exTag') : ''}</a>`;
  }).join('')}</div></div>`;
}
function viewPerson(id) {
  const p = D.P[id];
  if (!p) return `<a class="back" href="#/">${t('back')}</a><p class="empty">${t('notFound')}</p>`;
  const r = M.relatives(D.P, id, D.kids), miss = M.missing(p);
  const pend = S.suggestions.filter(s => s.status === 'pending' && (s.personId === id || s.of === id));
  return `<a class="back" href="#/">${t('back')}</a>
  <header class="phead"><h1>${esc(nameOf(id))}</h1><p class="lead">${esc(bornLine(p))}</p>${p.note ? `<p>${esc(p.note)}</p>` : ''}</header>
  <div class="cols">
    <div class="side">${chips(t('parents'), r.parents)}${chips(t('spouses'), r.spouses)}${chips(t('siblings'), r.siblings)}${chips(t('children'), r.children)}
      <a class="btn ghost" href="#/add/${enc(id)}">+ ${t('addRelative')}</a>
      ${pend.length ? `<div class="pend"><h3>${t('pendingHere')}</h3>${pend.map(s => `<p>${esc(summary(s))}<small>${t('by')} ${esc(s.byName)}</small></p>`).join('')}</div>` : ''}
    </div>
    <form id="editForm" class="form">
      <h2>${t('whatYouKnow')}</h2>
      ${miss.length ? `<p class="hint">${t('toComplete')} ${esc(miss.map(missLabel).join(', '))}</p>` : ''}
      ${personFields(p)}${sourceBlock()}
      <div class="actions"><button class="btn" type="submit">${t(S.isAdmin ? 'saveDirect' : 'send')}</button></div>
    </form>
  </div>`;
}
function viewAdd(id) {
  if (!D.P[id]) return `<a class="back" href="#/">${t('back')}</a><p class="empty">${t('notFound')}</p>`;
  const r = M.relatives(D.P, id, D.kids);
  const rels = M.RELATIONS.filter(x => !(x === 'parent' && r.parents.length >= 2));
  return `<a class="back" href="#/p/${enc(id)}">${esc(t('backTo', nameOf(id)))}</a>
  <header class="phead"><h1>${esc(t('addTitle', nameOf(id)))}</h1><p class="lead">${t('addHint')}</p></header>
  <form id="addForm" class="form narrow">
    <label class="f"><span>${t('relation')}</span><select id="a_rel" name="relation">${rels.map(x => `<option value="${x}">${t('rel_' + x)}</option>`).join('')}</select></label>
    ${r.spouses.length ? `<label class="f" id="coWrap"><span>${t('coParent')}</span><select id="a_co" name="coParent">${r.spouses.map(s => `<option value="${esc(s.id)}">${esc(nameOf(s.id))}</option>`).join('')}<option value="">${t('coUnknown')}</option></select></label>` : ''}
    ${personFields({})}${sourceBlock()}
    <div class="actions"><button class="btn" type="submit">${t(S.isAdmin ? 'saveDirect' : 'send')}</button></div>
  </form>`;
}
function viewMine() {
  const mine = S.suggestions.filter(s => S.mode === 'demo' || s.by === S.user?.uid).sort((a, b) => b.createdAt - a.createdAt);
  return `<h1 class="title">${t('tabMine')}</h1>${mine.length ? `<ul class="list">${mine.map(s => `<li><span class="st st-${esc(s.status)}">${t('status_' + s.status)}</span><div><b>${esc(summary(s))}</b><small>${fmtDate(s.createdAt)}</small></div></li>`).join('')}</ul>` : `<p class="empty">${t('mineEmpty')}</p>`}`;
}
function sugCard(s) {
  const show = (k, v) => k === 'sex' && v ? t(v) : (v || '–');
  const rows = Object.entries(s.fields || {}).map(([k, v]) => `<tr><th>${t(k)}</th><td>${s.type === 'edit' ? esc(show(k, D.P[s.personId]?.[k])) : ''}</td><td><b>${esc(show(k, v))}</b></td></tr>`).join('');
  return `<article class="sug"><header><b>${esc(summary(s))}</b><small>${t('by')} ${esc(s.byName)}, ${fmtDate(s.createdAt)}${s.source ? ', ' + esc(t('src_' + s.source)) : ''}</small></header>
    ${rows ? `<div class="scroll"><table><thead><tr><th></th><th>${t('current')}</th><th>${t('proposed')}</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}
    ${s.comment ? `<blockquote>${esc(s.comment)}</blockquote>` : ''}
    <div class="actions"><button class="btn" data-approve="${esc(s.id)}">${t('approve')}</button><button class="btn ghost" data-reject="${esc(s.id)}">${t('reject')}</button></div></article>`;
}
function viewAdmin() {
  const pend = S.suggestions.filter(s => s.status === 'pending').sort((a, b) => a.createdAt - b.createdAt);
  const inv = Object.entries(S.invites);
  const canImport = S.mode === 'demo' || !Object.keys(S.persons).length;
  return `<h1 class="title">${t('adminTitle')}</h1>
  ${pend.length ? pend.map(sugCard).join('') : `<p class="empty">${t('noPending')}</p>`}
  <section class="panel"><h2>${t('invites')}</h2><p class="lead">${t('invitesHelp')}</p>
    <form id="invForm" class="inline"><input id="inv_label" name="label" maxlength="60" placeholder="${t('inviteLabel')}" aria-label="${t('inviteLabel')}"><button class="btn" type="submit">${t('newInvite')}</button></form>
    ${inv.length ? `<ul class="list inv">${inv.map(([code, v]) => `<li><code>${esc(code)}</code><span>${esc(v.label || '')}</span><span class="acts"><button class="mini" data-copy="${esc(code)}">${t('copyLink')}</button><button class="mini" data-del="${esc(code)}">${t('disable')}</button></span></li>`).join('')}</ul>` : `<p class="empty">${t('noInvites')}</p>`}
  </section>
  ${canImport ? `<section class="panel"><h2>${t('importTitle')}</h2><p class="lead">${t('importHelp')}</p><label class="btn ghost file">${t('importBtn')}<input type="file" id="importFile" accept=".json,application/json"></label></section>` : ''}
  ${S.mode === 'firebase' ? `<p><button class="mini" id="signout">${t('signOut')}</button></p>` : ''}`;
}

/* ---------- rendu ---------- */
function renderTop() {
  document.documentElement.lang = lang;
  document.title = t('appTitle');
  $('#brand').textContent = t('appTitle');
  $('#sub').textContent = t('appSub');
  document.querySelectorAll('[data-lang]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  $('#install').hidden = !installEvt;
  $('#install').textContent = t('install');
  const inside = S && (S.isAdmin || S.member);
  const r = route().name;
  const pending = S ? S.suggestions.filter(s => s.status === 'pending').length : 0;
  const tabs = !inside ? [] : [['home', 'tabTree', '#/'], S.isAdmin ? ['admin', 'tabAdmin', '#/admin'] : ['mine', 'tabMine', '#/mine']];
  const cur = r === 'p' || r === 'add' ? 'home' : r;
  $('#nav').innerHTML = tabs.map(([k, l, h]) => `<a href="${h}"${cur === k ? ' aria-current="page"' : ''}>${t(l)}${k === 'admin' && pending ? ` <b class="count">${pending}</b>` : ''}</a>`).join('');
}
function renderBanner() {
  let h = '';
  if (S.mode === 'demo') h += `<div class="demo"><span>${t('demo')}</span><span class="seg">${t('demoAs')} <button data-role="admin" aria-pressed="${S.isAdmin}">${t('demoAdmin')}</button><button data-role="cousin" aria-pressed="${!S.isAdmin}">${t('demoCousin')}</button></span><button class="link" data-reset>${t('resetDemo')}</button></div>`;
  if (!navigator.onLine) h += `<div class="off">${t('offline')}</div>`;
  if (S.error) h += `<div class="off">${t('error')} (${esc(S.error)})</div>`;
  $('#banner').innerHTML = h;
}
function render(force) {
  renderTop();
  if (!S || !S.ready) { main.innerHTML = `<p class="empty">${t('loading')}</p>`; return; }
  renderBanner();
  const key = location.hash;
  if (!force && dirty && key === lastRoute) return;
  lastRoute = key;
  dirty = false;
  D = derive();
  const r = route(), inside = S.isAdmin || S.member;
  let html;
  if (!inside) html = r.name === 'admin' ? viewAdminLogin() : viewJoin();
  else if (r.name === 'p') html = viewPerson(r.id);
  else if (r.name === 'add') html = viewAdd(r.id);
  else if (r.name === 'mine') html = viewMine();
  else if (r.name === 'admin' && S.isAdmin) html = viewAdmin();
  else html = viewHome();
  main.innerHTML = html;
  if (r.name === 'home' || !inside) applyFilter();
  const rel = $('#a_rel');
  if (rel) toggleCo();
}
function applyFilter() {
  const q = norm(query.trim());
  let any = false;
  document.querySelectorAll('.gen').forEach(sec => {
    let vis = 0;
    sec.querySelectorAll('.card').forEach(c => {
      const ok = (!q || c.dataset.q.includes(q)) && (!onlyMissing || +c.dataset.m > 0);
      c.hidden = !ok;
      if (ok) vis++;
    });
    sec.hidden = !vis;
    if (vis) any = true;
  });
  const nr = $('#noRes');
  if (nr) nr.hidden = any;
}
function toggleCo() {
  const w = $('#coWrap');
  if (w) w.hidden = $('#a_rel').value !== 'child';
}

/* ---------- actions ---------- */
async function busy(btn, fn) {
  if (btn) btn.disabled = true;
  try { await fn(); }
  catch (e) { console.error(e); toast(t(e.message === 'notEmpty' ? 'notEmpty' : 'error')); }
  finally { if (btn) btn.disabled = false; }
}
async function onSubmit(e) {
  e.preventDefault();
  const f = e.target, btn = f.querySelector('[type=submit]'), r = route();
  const extra = () => {
    const fd = new FormData(f), o = {};
    if (fd.get('source')) o.source = String(fd.get('source'));
    const c = String(fd.get('comment') || '').trim().slice(0, 1000);
    if (c) o.comment = c;
    return o;
  };
  if (f.id === 'joinForm') {
    const code = String(new FormData(f).get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const name = String(new FormData(f).get('name') || '').trim().slice(0, 60);
    const err = $('#joinErr');
    btn.disabled = true;
    try {
      await store.join(code, name);
      history.replaceState(null, '', location.pathname + '#/');
      render(true);
    } catch (x) {
      err.textContent = t(x.message === 'badCode' ? 'badCode' : 'error');
      err.hidden = false;
    } finally { btn.disabled = false; }
  } else if (f.id === 'editForm') {
    const p = D.P[r.id], fields = collect(f, p);
    if (!Object.keys(fields).length) { toast(t('nothingChanged')); return; }
    await busy(btn, async () => {
      if (S.isAdmin) { await store.savePerson(r.id, fields); toast(t('saved')); }
      else { await store.submit({ type: 'edit', personId: r.id, fields, ...extra() }); toast(t('thanks', ADMIN_NAME)); }
      dirty = false;
      render(true);
    });
  } else if (f.id === 'addForm') {
    const fd = new FormData(f), relation = String(fd.get('relation'));
    const s = { type: 'add', of: r.id, relation, fields: collect(f, {}), ...extra() };
    if (relation === 'child' && fd.get('coParent')) s.coParent = String(fd.get('coParent'));
    await busy(btn, async () => {
      dirty = false;
      if (S.isAdmin) { const id = await store.addDirect(s); toast(t('saved')); location.hash = '#/p/' + enc(id); }
      else { await store.submit(s); toast(t('thanks', ADMIN_NAME)); location.hash = '#/p/' + enc(r.id); }
    });
  } else if (f.id === 'invForm') {
    const label = String(new FormData(f).get('label') || '').trim().slice(0, 60);
    await busy(btn, async () => { await store.createInvite(label); f.reset(); });
  }
}
async function onClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const find = id => S.suggestions.find(s => s.id === id);
  if (b.dataset.approve) await busy(b, async () => { await store.approve(find(b.dataset.approve)); toast(t('saved')); });
  else if (b.dataset.reject) await busy(b, () => store.reject(find(b.dataset.reject)));
  else if (b.dataset.del) await busy(b, () => store.deleteInvite(b.dataset.del));
  else if (b.dataset.copy) {
    const link = `${location.origin}${location.pathname}?code=${b.dataset.copy}`;
    try { await navigator.clipboard.writeText(link); toast(t('copied')); } catch (_) { toast(link); }
  } else if (b.id === 'signout') await busy(b, () => store.signOut());
  else if (b.id === 'gsignin') await busy(b, () => store.adminSignIn());
}
async function doImport(file) {
  if (!file) return;
  try {
    const list = JSON.parse(await file.text());
    await store.importList(list);
    toast(t('imported', list.length));
    location.hash = '#/';
  } catch (e) {
    console.error(e);
    toast(t(e.message === 'notEmpty' ? 'notEmpty' : 'importBad'));
  }
}

/* ---------- démarrage ---------- */
document.querySelectorAll('[data-lang]').forEach(b => b.addEventListener('click', () => {
  lang = b.dataset.lang;
  setLang(lang);
  t = T(lang);
  render(true);
}));
$('#install').addEventListener('click', async () => {
  if (!installEvt) return;
  installEvt.prompt();
  await installEvt.userChoice.catch(() => { });
  installEvt = null;
  renderTop();
});
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; renderTop(); });
$('#banner').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.role) { store.setDemoRole(b.dataset.role === 'admin'); if (route().name === 'admin' && !S.isAdmin) location.hash = '#/'; render(true); }
  if ('reset' in b.dataset) { await store.resetDemo(); location.hash = '#/'; render(true); }
});
main.addEventListener('submit', onSubmit);
main.addEventListener('click', onClick);
main.addEventListener('input', e => {
  if (e.target.closest('#editForm, #addForm')) dirty = true;
  if (e.target.id === 'q') { query = e.target.value; applyFilter(); }
});
main.addEventListener('change', e => {
  if (e.target.id === 'om') { onlyMissing = e.target.checked; applyFilter(); }
  if (e.target.id === 'a_rel') toggleCo();
  if (e.target.id === 'importFile') doImport(e.target.files[0]);
});
window.addEventListener('hashchange', () => { render(true); window.scrollTo(0, 0); });
window.addEventListener('online', () => S && renderBanner());
window.addEventListener('offline', () => S && renderBanner());
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => { });

renderTop();
render();
try {
  store = await createStore(new URLSearchParams(location.search).has('demo') ? null : firebaseConfig);
  S = store.state;
  store.on(() => render());
  render(true);
} catch (e) {
  console.error(e);
  main.innerHTML = `<p class="err">${t('error')}</p>`;
}
