import { firebaseConfig, ROOT_ID, ADMIN_NAME } from './firebase-config.js';
import { createStore } from './store.js';
import { T, getLang, setLang } from './i18n.js';
import * as M from './model.js';
import * as B from './board.js';

const $ = s => document.querySelector(s);
const main = $('#main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const enc = encodeURIComponent;
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const codeParam = (new URLSearchParams(location.search).get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

let lang = getLang(), t = T(lang);
let store, S, D = { P: {}, kids: {}, g: {} };
let dirty = false, lastRoute = '', query = '', onlyMissing = false, installEvt = null;
// Affichage préféré de l'arbre (liste ou tableau blanc) et position de la toile.
let treeView = (() => { try { return localStorage.getItem('treeView') === 'board' ? 'board' : 'list'; } catch (_) { return 'list'; } })();
const boardView = { k: 1, x: 0, y: 0, set: false };
let boardL = null;
const treeHref = () => treeView === 'board' ? '#/board' : '#/';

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
function viewHome(todo) {
  const ids = Object.keys(D.P);
  if (!ids.length) return `<p class="empty">${esc(t('emptyTree', ADMIN_NAME))}</p>${S.isAdmin ? `<p><a class="btn" href="#/admin">${t('importTitle')}</a></p>` : ''}`;
  const total = ids.length, miss = ids.reduce((a, id) => a + M.missing(D.P[id]).length, 0);
  const gens = M.ordered(D.P, D.g);
  const head = todo
    ? `<h1 class="title">${t('tabTodo')}</h1><p class="lead">${esc(t('todoLead', miss))}</p>`
    : `<section class="intro"><p class="lead">${esc(t('intro', ADMIN_NAME))}</p>
    <div class="figs"><div><b>${total}</b><span>${t('people')}</span></div><div><b>${miss}</b><span>${t('toFind')}</span></div></div></section>${viewSwitch('list')}`;
  return `${head}
  <div class="filters"><input id="q" type="search" placeholder="${t('search')}" aria-label="${t('search')}" value="${esc(query)}">
    ${todo ? '' : `<label class="tg"><input type="checkbox" id="om"${onlyMissing ? ' checked' : ''}> ${t('onlyMissing')}</label>`}</div>
  ${gens.map((G, i) => `<section class="gen"><h2>${esc(t('gen', i + 1))}</h2><div class="grid">${G.ids.map(card).join('')}</div></section>`).join('')}
  <p class="empty" id="noRes" hidden>${t('noResult')}</p>`;
}
function viewSwitch(cur) {
  const a = (k, h, l) => `<a href="${h}"${cur === k ? ' aria-current="page"' : ''}>${t(l)}</a>`;
  return `<nav class="vsw" aria-label="${t('viewAs')}">${a('list', '#/', 'viewList')}${a('board', '#/board', 'viewBoard')}</nav>`;
}
function viewBoard() {
  if (!Object.keys(D.P).length) return viewHome(false);
  const L = boardL = B.layout(D.P, D.g, D.kids), root = D.P[ROOT_ID] ? ROOT_ID : null;
  const node = id => {
    const p = D.P[id], m = M.missing(p).length;
    return `<a data-id="${esc(id)}" class="node${p.first ? '' : ' ph'}${m ? ' miss' : ''}${id === root ? ' me' : ''}${p.sex ? ' s-' + p.sex : ''}" href="#/p/${enc(id)}" style="left:${L.x[id]}px;top:${L.y[id]}px" draggable="false">
      <span class="nm">${esc(nameOf(id))}</span><span class="bd">${esc(bornLine(p))}</span>${m ? `<b class="mc" title="${esc(t('missingN', m))}">${m}</b>` : ''}</a>`;
  };
  const paths = (list, cls) => list.map(l => `<path class="${cls}${l.ex ? ' ex' : ''}" d="${l.d}"/>`).join('');
  return `<section class="board" tabindex="0" aria-label="${t('viewBoard')}">
    <div class="stage" style="width:${L.width}px;height:${L.height}px">
      <svg width="${L.width}" height="${L.height}" aria-hidden="true">${paths(L.families, 'kid')}${paths(L.loose, 'sib')}${paths(L.couples, 'cpl')}</svg>
      ${L.rows.map((R, i) => `<span class="glab" style="top:${R.y}px">${esc(t('gen', i + 1))}</span>`).join('')}
      ${Object.keys(L.x).map(node).join('')}
    </div>
    <div class="btools">${viewSwitch('board')}<span class="zm"><button class="mini" data-z="out" aria-label="${t('zoomOut')}">−</button><button class="mini" data-z="in" aria-label="${t('zoomIn')}">+</button><button class="mini" data-z="fit">${t('fit')}</button></span></div>
    <p class="bhint">${esc(t(S.isAdmin ? 'boardHintAdmin' : 'boardHint'))}</p>
  </section>`;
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
  if (!p) return `<a class="back" href="${treeHref()}">${t('back')}</a><p class="empty">${t('notFound')}</p>`;
  const r = M.relatives(D.P, id, D.kids), miss = M.missing(p);
  const pend = S.suggestions.filter(s => s.status === 'pending' && (s.personId === id || s.of === id));
  return `<a class="back" href="${treeHref()}">${t('back')}</a>
  <header class="phead"><h1>${esc(nameOf(id))}</h1><p class="lead">${esc(bornLine(p))}</p>${p.note ? `<p>${esc(p.note)}</p>` : ''}</header>
  <div class="cols">
    <div class="side">${chips(t('parents'), r.parents)}${chips(t('spouses'), r.spouses)}${chips(t('siblings'), r.siblings)}${chips(t('children'), r.children)}
      <a class="btn ghost" href="#/add/${enc(id)}">+ ${t('addRelative')}</a>
      ${S.isAdmin && id !== ROOT_ID ? `<button class="btn danger" data-delperson="${esc(id)}">${t('deletePerson')}</button>` : ''}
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
  if (!D.P[id]) return `<a class="back" href="${treeHref()}">${t('back')}</a><p class="empty">${t('notFound')}</p>`;
  const r = M.relatives(D.P, id, D.kids);
  const rels = M.RELATIONS.filter(x => !(x === 'parent' && r.parents.length >= 2));
  return `<a class="back" href="#/p/${enc(id)}">${esc(t('backTo', nameOf(id)))}</a>
  <header class="phead"><h1>${esc(t('addTitle', nameOf(id)))}</h1><p class="lead">${t('addHint')}</p></header>
  <form id="addForm" class="form narrow">
    <label class="f"><span>${t('relation')}</span><select id="a_rel" name="relation">${rels.map(x => `<option value="${x}">${t('rel_' + x)}</option>`).join('')}</select></label>
    ${r.spouses.length ? `<label class="f" id="coWrap"><span>${t('coParent')}</span><select id="a_co" name="coParent">${r.spouses.map(s => `<option value="${esc(s.id)}">${esc(nameOf(s.id))}</option>`).join('')}<option value="">${t('coUnknown')}</option></select></label>` : ''}
    ${S.isAdmin ? `<fieldset class="src"><legend>${t('whoIsIt')}</legend><label class="radio"><input type="radio" name="mode" value="new" checked> ${t('modeNew')}</label><label class="radio"><input type="radio" name="mode" value="link"> ${t('modeLink')}</label></fieldset>
    <div id="linkPart" hidden><label class="f"><span>${t('pickPerson')}</span><select id="a_target" name="target">${Object.keys(D.P).filter(x => x !== id).sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map(x => `<option value="${esc(x)}">${esc(nameOf(x))} · ${esc(bornLine(D.P[x]))}</option>`).join('')}</select><small>${t('pickHint')}</small></label></div>` : ''}
    <div id="newPart">${personFields({})}${sourceBlock()}</div>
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
  const tabs = !inside ? [] : [['home', 'tabTree', treeHref()], ['todo', 'tabTodo', '#/todo'], S.isAdmin ? ['admin', 'tabAdmin', '#/admin'] : ['mine', 'tabMine', '#/mine']];
  const cur = r === 'p' || r === 'add' || r === 'board' ? 'home' : r;
  const link = (k, l, h, icon) => `<a href="${h}"${cur === k ? ' aria-current="page"' : ''}>${icon ? `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>` : ''}<span>${t(l)}</span>${k === 'admin' && pending ? ` <b class="count">${pending}</b>` : ''}</a>`;
  $('#nav').innerHTML = tabs.map(([k, l, h]) => link(k, l, h, false)).join('');
  $('#tabbar').innerHTML = tabs.map(([k, l, h]) => link(k, l, h, true)).join('');
  document.body.classList.toggle('has-tabs', tabs.length > 0);
}
// Icônes de la barre d'onglets (mobile), dessinées au trait.
const ICONS = {
  home: '<path d="M12 3.5a5 5 0 0 0-4.8 6.3A4 4 0 0 0 8 17.5h8a4 4 0 0 0 .8-7.7A5 5 0 0 0 12 3.5Z"/><path d="M12 17.5v3.5M9 21h6"/>',
  todo: '<path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3Z"/><path d="m14.5 7.5 3 3"/>',
  mine: '<path d="M4 13h4l1.5 3h5L16 13h4"/><path d="M5.5 5h13L20 13v6H4v-6Z"/>',
  admin: '<path d="M12 3 4.5 6v5.5c0 4.4 3.2 8.2 7.5 9.5 4.3-1.3 7.5-5.1 7.5-9.5V6Z"/><path d="m8.8 12 2.2 2.2 4.3-4.4"/>'
};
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
  else if (r.name === 'board') html = viewBoard();
  else if (r.name === 'admin' && S.isAdmin) html = viewAdmin();
  else html = viewHome(r.name === 'todo');
  if (inside && (r.name === 'home' || r.name === 'board')) setTreeView(r.name === 'board' ? 'board' : 'list');
  document.body.classList.toggle('on-board', inside && r.name === 'board');
  main.innerHTML = html;
  const wrap = $('.board');
  if (wrap) {
    B.size(wrap);
    B.mount(wrap, boardView, boardL, D.P[ROOT_ID] ? ROOT_ID : null, {
      canMove: S.isAdmin,
      onMenu: id => openSheet(id),
      onMove: (id, anchor, side) => busy(null, async () => { await store.setBoardPos(id, { anchor, side }); toast(t('moved')); })
    });
  }
  if (r.name === 'home' || r.name === 'todo' || !inside) applyFilter();
  const rel = $('#a_rel');
  if (rel) toggleCo();
}
function setTreeView(v) {
  if (v === treeView) return;
  treeView = v;
  try { localStorage.setItem('treeView', v); } catch (_) { }
  renderTop();
}
function applyFilter() {
  const q = norm(query.trim()), needMissing = onlyMissing || route().name === 'todo';
  let any = false;
  document.querySelectorAll('.gen').forEach(sec => {
    let vis = 0;
    sec.querySelectorAll('.card').forEach(c => {
      const ok = (!q || c.dataset.q.includes(q)) && (!needMissing || +c.dataset.m > 0);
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
  catch (e) { console.error(e); toast(t(['notEmpty', 'linkBad', 'parentsFull', 'alreadyLinked'].includes(e.message) ? e.message : 'error')); }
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
  } else if (f.id === 'addForm' && S.isAdmin && new FormData(f).get('mode') === 'link') {
    const fd = new FormData(f), relation = String(fd.get('relation'));
    const s = { of: r.id, relation, target: String(fd.get('target') || '') };
    if (relation === 'child' && fd.get('coParent')) s.coParent = String(fd.get('coParent'));
    await busy(btn, async () => {
      await store.linkExisting(s);
      dirty = false;
      toast(t('linked'));
      location.hash = '#/p/' + enc(r.id);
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
  else if (b.dataset.delperson) openSheet(b.dataset.delperson, 'confirm');
  else if (b.dataset.copy) {
    const link = `${location.origin}${location.pathname}?code=${b.dataset.copy}`;
    try { await navigator.clipboard.writeText(link); toast(t('copied')); } catch (_) { toast(link); }
  } else if (b.id === 'signout') await busy(b, () => store.signOut());
  else if (b.id === 'gsignin') await busy(b, () => store.adminSignIn());
}
/* ---------- menu d'une personne (appui long ou clic droit sur une carte) ---------- */
let sheetId = null, sheetAt = 0;
function sheetHtml(id, step) {
  const p = D.P[id], canDel = S.isAdmin && id !== ROOT_ID;
  const head = `<h2 id="sheetTitle">${esc(nameOf(id))}</h2>`;
  if (step === 'confirm' && canDel) return `${head}<p>${esc(t('deleteConfirm', nameOf(id)))}</p>
    <div class="sheet-acts"><button class="btn danger solid" data-sheet="del">${t('deletePerson')}</button><button class="btn ghost" data-sheet="close">${t('cancel')}</button></div>`;
  return `${head}<p class="lead">${esc(bornLine(p))}</p>
    <div class="sheet-acts"><a class="btn ghost" href="#/p/${enc(id)}" data-sheet="go">${t('openCard')}</a>
    <a class="btn ghost" href="#/add/${enc(id)}" data-sheet="go">+ ${t('addRelative')}</a>
    ${S.isAdmin && p.boardPos ? `<button class="btn ghost" data-sheet="unpin">${t('resetPos')}</button>` : ''}
    ${canDel ? `<button class="btn danger" data-sheet="ask">${t('deletePerson')}</button>` : ''}
    <button class="btn ghost" data-sheet="close">${t('cancel')}</button></div>`;
}
function openSheet(id, step = 'menu') {
  if (!S || !D.P[id]) return;
  const d = $('#sheet');
  if (d.open && sheetId === id && step === 'menu') return;
  sheetId = id;
  sheetAt = Date.now();
  d.innerHTML = `<div class="sheet-in">${sheetHtml(id, step)}</div>`;
  if (!d.open) d.showModal();
  d.querySelector('.sheet-acts > *')?.focus();
}
$('#sheet').addEventListener('click', async e => {
  const d = $('#sheet');
  // Toucher le fond ferme le menu (sauf juste après l'ouverture, quand le doigt se relève).
  if (e.target === d) { if (Date.now() - sheetAt > 400) d.close(); return; }
  const b = e.target.closest('[data-sheet]');
  if (!b) return;
  const a = b.dataset.sheet;
  if (a === 'go' || a === 'close') d.close();
  else if (a === 'ask') openSheet(sheetId, 'confirm');
  else if (a === 'unpin') await busy(b, async () => { await store.setBoardPos(sheetId, null); d.close(); toast(t('saved')); });
  else if (a === 'del') await busy(b, async () => {
    const id = sheetId;
    await store.deletePerson(id);
    d.close();
    dirty = false;
    toast(t('deleted'));
    if (route().id === id) location.hash = treeHref();
  });
});
const cardId = c => decodeURIComponent(c.getAttribute('href').split('/').pop());
let press = null, eatClick = false;
const cancelPress = () => { if (press) { clearTimeout(press.timer); press = null; } };
main.addEventListener('pointerdown', e => {
  eatClick = false;
  // Sur le tableau blanc, l'appui long est géré par board.js (menu ou déplacement).
  const c = e.target.closest('.card');
  if (!c || (e.pointerType === 'mouse' && e.button !== 0)) return;
  cancelPress();
  press = { x: e.clientX, y: e.clientY, timer: setTimeout(() => {
    press = null;
    eatClick = true;
    navigator.vibrate?.(12);
    openSheet(cardId(c));
  }, 500) };
});
main.addEventListener('pointermove', e => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) cancelPress(); });
main.addEventListener('pointerup', cancelPress);
main.addEventListener('pointercancel', cancelPress);
// Après un appui long, le doigt qui se relève n'ouvre pas la fiche.
main.addEventListener('click', e => {
  if (!eatClick) return;
  eatClick = false;
  if (e.target.closest('.card, .node')) { e.preventDefault(); e.stopPropagation(); }
}, true);
main.addEventListener('contextmenu', e => {
  const c = e.target.closest('.card, .node');
  if (!c) return;
  e.preventDefault();
  if (c.classList.contains('node') && $('.board')?.dataset.pressing) return;
  cancelPress();
  openSheet(cardId(c));
});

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
  if (e.target.name === 'mode') { const link = e.target.value === 'link'; $('#linkPart').hidden = !link; $('#newPart').hidden = link; }
  if (e.target.id === 'importFile') doImport(e.target.files[0]);
});
window.addEventListener('hashchange', () => { render(true); window.scrollTo(0, 0); });
window.addEventListener('resize', () => { const w = $('.board'); if (w) B.size(w); });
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
