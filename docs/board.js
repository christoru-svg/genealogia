// Vue « tableau blanc » : l'arbre dessiné sur une toile qu'on déplace et qu'on zoome.
import { ordered } from './model.js';

export const CW = 176, CH = 70;          // taille d'une carte
const GAP_SP = 26, GAP = 44, ROW = CH + 100, LABEL = 150;

const spouseIds = p => (p.spouses || []).map(s => s.id);
const isCouple = (P, a, b) => spouseIds(P[a]).includes(b) || spouseIds(P[b]).includes(a);

// Dans une génération, met les conjoints côte à côte. Une personne avec deux conjoints est placée entre eux.
function groupCouples(P, ids) {
  const inRow = new Set(ids), done = new Set(), out = [];
  const n = id => spouseIds(P[id]).filter(x => inRow.has(x)).length;
  for (const id of ids) {
    if (done.has(id)) continue;
    const comp = [], st = [id];
    done.add(id);
    while (st.length) {
      const a = st.pop();
      comp.push(a);
      for (const s of spouseIds(P[a])) if (inRow.has(s) && !done.has(s)) { done.add(s); st.push(s); }
    }
    comp.sort((a, b) => ids.indexOf(a) - ids.indexOf(b));
    const hub = comp.reduce((h, a) => n(a) > n(h) ? a : h, comp[0]);
    if (n(hub) >= 2) { const o = comp.filter(a => a !== hub); out.push(o[0], hub, ...o.slice(1)); }
    else out.push(...comp);
  }
  return out;
}

// Frère ou sœur sans parents dans l'arbre et sans conjoint : placé à côté de son frère ou de sa sœur, hors du couple.
function besideSiblings(P, ids) {
  const out = [...ids];
  for (const id of ids) {
    const p = P[id];
    if ((p.parents || []).some(x => P[x]) || spouseIds(p).some(x => out.includes(x))) continue;
    const sib = [...(p.siblings || []), ...ids.filter(o => (P[o].siblings || []).includes(id))].find(x => x !== id && out.includes(x));
    if (!sib) continue;
    out.splice(out.indexOf(id), 1);
    const j = out.indexOf(sib), right = out[j + 1] && isCouple(P, sib, out[j + 1]);
    out.splice(right ? j : j + 1, 0, id);
  }
  return out;
}

const parentKey = (P, id) => (P[id].parents || []).filter(x => P[x]).sort().join('|');

// Dans un couple, le conjoint venu d'une autre famille se met du côté opposé aux frères et sœurs de l'autre,
// pour que la ligne des enfants d'une famille ne passe pas au-dessus de lui.
function orientCouples(P, ids) {
  const out = [...ids];
  const side = (id, i) => {
    const k = parentKey(P, id);
    if (!k) return 0;
    let n = 0;
    out.forEach((o, j) => { if (o !== id && parentKey(P, o) === k) n += j < i ? -1 : j > i + 1 ? 1 : 0; });
    return n;
  };
  for (let i = 0; i < out.length - 1; i++) {
    const a = out[i], b = out[i + 1];
    if (!isCouple(P, a, b) || (i && isCouple(P, out[i - 1], a)) || (out[i + 2] && isCouple(P, b, out[i + 2]))) continue;
    if (side(a, i) - side(b, i) > 0) { out[i] = b; out[i + 1] = a; }
  }
  return out;
}

// Famille « rapportée » : ses parents ne descendent de personne dans l'arbre et n'ont pas de conjoint qui en descend
// (par ex. la mère d'un gendre). La génération du haut n'est jamais rapportée.
function isInLawFamily(P, g, top, k) {
  return !!k && k.split('|').every(p => g[p] > top && !parentKey(P, p) && !spouseIds(P[p]).some(s => P[s] && parentKey(P, s)));
}

// Le conjoint d'une famille rapportée se place du côté extérieur de la fratrie de l'autre,
// et ses propres frères et sœurs (avec leurs conjoints) viennent à côté de lui.
function attachInLaws(P, g, top, ids) {
  const units = [];
  ids.forEach((id, i) => { if (i && isCouple(P, ids[i - 1], id)) units.at(-1).push(id); else units.push([id]); });
  for (const u of [...units]) {
    if (u.length !== 2) continue;
    const [a, b] = u, ka = parentKey(P, a), kb = parentKey(P, b);
    const ia = isInLawFamily(P, g, top, ka), ib = isInLawFamily(P, g, top, kb);
    if (ia === ib) continue;
    const [anc, inl, kAnc, kIn] = ia ? [b, a, kb, ka] : [a, b, ka, kb];
    const sibUnits = units.filter(v => v !== u && v.some(id => parentKey(P, id) === kIn));
    sibUnits.forEach(v => units.splice(units.indexOf(v), 1));
    const at = units.indexOf(u);
    const count = list => list.flat().filter(id => kAnc && parentKey(P, id) === kAnc).length;
    const right = count(units.slice(at + 1)) <= count(units.slice(0, at));
    u.splice(0, 2, ...(right ? [anc, inl] : [inl, anc]));
    units.splice(right ? at + 1 : at, 0, ...sibUnits);
  }
  return units.flat();
}

// Une personne ajoutée seulement comme parent (sans parents ni conjoint dans l'arbre, par ex. la mère d'un gendre)
// se place au-dessus de ses enfants, et non en bout de ligne.
function aboveChildren(P, kids, ids, below) {
  let out = [...ids];
  const units = [];
  out.forEach((id, i) => { if (i && isCouple(P, out[i - 1], id)) units.at(-1).push(id); else units.push([id]); });
  const idx = u => u.flatMap(id => kids[id] || []).map(k => below.indexOf(k)).filter(j => j >= 0);
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const floating = units.filter(u => u.every(id => !parentKey(P, id) && !(P[id].siblings || []).length) && idx(u).length);
  for (const u of floating) {
    const c = mean(idx(u));
    let best = null, dist = Infinity;
    for (const v of units) {
      if (v === u || floating.includes(v) || !idx(v).length) continue;
      const d = Math.abs(mean(idx(v)) - c);
      if (d < dist) { dist = d; best = v; }
    }
    if (!best) continue;
    out = out.filter(id => !u.includes(id));
    const at = c < mean(idx(best)) ? out.indexOf(best[0]) : out.indexOf(best.at(-1)) + 1;
    out.splice(at, 0, ...u);
  }
  return out;
}

// Range les couples d'une ligne dans l'ordre de leurs parents (ligne du dessus), pour éviter que les traits se croisent.
// Un couple sans parents dans l'arbre garde sa place, juste après son voisin de gauche.
function followParents(P, ids, above) {
  const units = [];
  ids.forEach((id, i) => { if (i && isCouple(P, ids[i - 1], id)) units.at(-1).push(id); else units.push([id]); });
  let prev = -Infinity;
  const pidx = id => (P[id].parents || []).map(p => above.indexOf(p)).filter(j => j >= 0);
  // Sans parents : suit les parents d'un frère ou d'une sœur (liens notés dans un sens ou dans l'autre).
  const sibOf = id => [...(P[id].siblings || []), ...Object.keys(P).filter(o => (P[o].siblings || []).includes(id))].filter(o => P[o]);
  const keyed = units.map(u => {
    let idx = u.flatMap(pidx);
    if (!idx.length) idx = u.flatMap(id => sibOf(id).flatMap(pidx));
    if (idx.length) prev = idx.reduce((s, v) => s + v, 0) / idx.length;
    return { u, k: prev };
  });
  return keyed.sort((a, b) => a.k - b.k).flatMap(e => e.u);
}

const unitsOf = (P, ids) => {
  const units = [];
  ids.forEach((id, i) => { if (i && isCouple(P, ids[i - 1], id)) units.at(-1).push(id); else units.push([id]); });
  return units;
};

// Places choisies à la main (boardPos = { anchor, side }) : la personne, avec son conjoint, va à côté de l'ancre.
function manualOrder(P, ids) {
  const units = unitsOf(P, ids);
  const find = id => units.find(u => u.includes(id));
  const movers = ids.filter(id => P[id].boardPos && ids.includes(P[id].boardPos.anchor)).sort((a, b) => (P[a].order ?? 0) - (P[b].order ?? 0));
  for (const id of movers) {
    const { anchor, side } = P[id].boardPos, u = find(id), v = find(anchor);
    if (u === v) continue;
    units.splice(units.indexOf(u), 1);
    const at = units.indexOf(v);
    units.splice(side === 'before' ? at : at + 1, 0, u);
  }
  return units.flat();
}

// Positions les plus proches des positions voulues, sans chevauchement et sans changer l'ordre (régression isotone).
function place(want, offs) {
  const blocks = [];
  want.forEach((w, i) => {
    blocks.push({ s: w - offs[i], n: 1 });
    while (blocks.length > 1 && blocks.at(-2).s / blocks.at(-2).n > blocks.at(-1).s / blocks.at(-1).n) {
      const b = blocks.pop();
      blocks.at(-1).s += b.s;
      blocks.at(-1).n += b.n;
    }
  });
  const out = [];
  for (const b of blocks) for (let k = 0; k < b.n; k++) out.push(b.s / b.n + offs[out.length]);
  return out;
}

export function layout(P, g, kids) {
  const top = Math.min(...Object.values(g));
  const rows = ordered(P, g).map(R => ({ gen: R.gen, ids: besideSiblings(P, attachInLaws(P, g, top, orientCouples(P, groupCouples(P, R.ids)))) }));
  for (let ri = rows.length - 2; ri >= 1; ri--) rows[ri].ids = aboveChildren(P, kids, rows[ri].ids, rows[ri + 1].ids);
  for (let ri = 1; ri < rows.length; ri++) rows[ri].ids = followParents(P, rows[ri].ids, rows[ri - 1].ids);
  rows.forEach(R => { R.ids = manualOrder(P, R.ids); });
  const x = {}, y = {};
  const offsOf = ids => { let c = 0; return ids.map((id, i) => (i ? (c += CW + (isCouple(P, ids[i - 1], id) ? GAP_SP : GAP)) : 0)); };
  const offs = rows.map(R => offsOf(R.ids));
  rows.forEach((R, ri) => R.ids.forEach((id, i) => { x[id] = offs[ri][i]; y[id] = ri * ROW; }));
  const parentsOf = id => (P[id].parents || []).filter(p => x[p] !== undefined);
  // Frères et sœurs notés sans parents communs, dans les deux sens.
  const sibs = {};
  for (const id in P) for (const s of P[id].siblings || []) if (P[s]) { (sibs[id] ||= []).push(s); (sibs[s] ||= []).push(id); }
  const kidsOf = id => (kids[id] || []).filter(k => x[k] !== undefined);
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const sweep = (ri, anchor) => {
    const R = rows[ri], want = {};
    R.ids.forEach(id => { const a = anchor(id); if (a.length) want[id] = mean(a.map(v => x[v])); });
    // Sans repère (par ex. un conjoint venu d'une autre famille) : suit son conjoint, ou son frère ou sa sœur.
    for (let pass = 0; pass < 3; pass++) R.ids.forEach(id => {
      if (want[id] !== undefined) return;
      const s = [...spouseIds(P[id]), ...(sibs[id] || [])].find(v => want[v] !== undefined);
      if (s) want[id] = want[s];
    });
    R.ids.forEach(id => { if (want[id] === undefined) want[id] = x[id]; });
    place(R.ids.map(id => want[id]), offs[ri]).forEach((v, i) => { x[R.ids[i]] = v; });
  };
  for (let it = 0; it < 8; it++) {
    for (let ri = 1; ri < rows.length; ri++) sweep(ri, parentsOf);
    for (let ri = rows.length - 2; ri >= 0; ri--) sweep(ri, kidsOf);
  }
  for (let ri = 1; ri < rows.length; ri++) sweep(ri, parentsOf);

  const minX = Math.min(...Object.values(x));
  for (const id in x) x[id] += LABEL - minX;
  const width = Math.max(...Object.values(x)) + CW, height = rows.length * ROW - (ROW - CH);

  // Traits : couples, puis enfants rattachés au milieu du couple (ou au parent seul).
  const cx = id => x[id] + CW / 2, mid = y => y + CH / 2;
  const couples = [], families = [], loose = [];
  rows.forEach(R => R.ids.forEach((a, i) => {
    for (const s of P[a].spouses || []) {
      const b = s.id;
      if (y[b] !== y[a] || R.ids.indexOf(b) < i) continue;
      const adj = R.ids.indexOf(b) === i + 1;
      const d = adj
        ? `M${x[a] + CW} ${mid(y[a])}H${x[b]}`
        : `M${cx(a)} ${y[a]}C${cx(a)} ${y[a] - 34} ${cx(b)} ${y[b] - 34} ${cx(b)} ${y[b]}`;
      couples.push({ d, ex: s.kind === 'ex' || (P[b].spouses || []).some(t => t.id === a && t.kind === 'ex') });
    }
  }));
  const fam = {};
  for (const id in x) {
    const ps = parentsOf(id).sort();
    if (ps.length) (fam[ps.join('|')] ||= { ps, kids: [] }).kids.push(id);
  }
  const fams = Object.values(fam).map(({ ps, kids: ks }) => {
    const [a, b] = ps;
    const coupled = b && y[a] === y[b] && isCouple(P, a, b);
    const ox = b ? (coupled && Math.abs(x[a] - x[b]) <= CW + GAP_SP + 1 ? (x[a] < x[b] ? x[a] + CW + x[b] : x[b] + CW + x[a]) / 2 : (cx(a) + cx(b)) / 2) : cx(a);
    const oy = b ? mid(Math.max(y[a], y[b])) : y[a] + CH;
    const xs = ks.map(cx).concat(ox);
    return { ks, ox, oy, ky: Math.min(...ks.map(k => y[k])), l: Math.min(...xs), r: Math.max(...xs) };
  });
  // Une ligne de rattachement par famille : si deux familles se chevauchent, elles prennent des hauteurs différentes.
  const byRow = {};
  fams.forEach(f => (byRow[f.ky] ||= []).push(f));
  for (const list of Object.values(byRow)) {
    const ends = [];
    list.sort((a, b) => a.l - b.l).forEach(f => {
      let lane = ends.findIndex(e => e < f.l - 14);
      if (lane < 0) lane = ends.length;
      ends[lane] = f.r;
      f.lane = lane;
    });
    list.forEach(f => {
      const busY = f.ky - (ROW - CH) / 2 + (f.lane - (ends.length - 1) / 2) * 16;
      let d = `M${f.ox} ${f.oy}V${busY}M${f.l} ${busY}H${f.r}`;
      f.ks.forEach(k => { d += `M${cx(k)} ${busY}V${y[k]}`; });
      families.push({ d });
    });
  }
  // Frères et sœurs dont les parents ne sont pas dans l'arbre : accolade pointillée au-dessus.
  const seen = new Set();
  for (const id in x) {
    const sib = (P[id].siblings || []).filter(s => x[s] !== undefined && y[s] === y[id]);
    if (!sib.length || seen.has(id)) continue;
    const grp = [id, ...sib];
    grp.forEach(s => seen.add(s));
    const top = y[id] - 22, xs = grp.map(cx);
    let d = `M${Math.min(...xs)} ${top}H${Math.max(...xs)}`;
    grp.forEach(s => { d += `M${cx(s)} ${top}V${y[s]}`; });
    loose.push({ d });
  }
  const order = rows.map(R => R.ids), units = rows.map(R => unitsOf(P, R.ids));
  return { x, y, rows: rows.map((R, i) => ({ gen: R.gen, y: i * ROW })), order, units, couples, families, loose, width, height };
}

/* ---------- déplacement et zoom ---------- */
const clampK = k => Math.min(2.5, Math.max(0.15, k));

export function mount(wrap, view, L, focusId, opts = {}) {
  const stage = wrap.querySelector('.stage');
  const apply = () => {
    stage.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`;
    let grid = 24 * view.k;
    while (grid < 14) grid *= 2;
    wrap.style.backgroundSize = `${grid}px ${grid}px`;
    wrap.style.backgroundPosition = `${view.x}px ${view.y}px`;
  };
  const box = () => wrap.getBoundingClientRect();
  const zoomAt = (px, py, f) => {
    const k = clampK(view.k * f);
    view.x = px - (px - view.x) * k / view.k;
    view.y = py - (py - view.y) * k / view.k;
    view.k = k;
    apply();
  };
  const fit = () => {
    const r = box(), pad = 24;
    view.k = clampK(Math.min(1, (r.width - pad * 2) / L.width, (r.height - pad * 2) / L.height));
    view.x = (r.width - L.width * view.k) / 2;
    view.y = (r.height - L.height * view.k) / 2;
    apply();
  };
  const center = id => {
    const r = box();
    view.k = 0.8;
    view.x = r.width / 2 - (L.x[id] + CW / 2) * view.k;
    view.y = r.height / 2 - (L.y[id] + CH / 2) * view.k;
    apply();
  };
  // Première ouverture : tout l'arbre s'il reste lisible, sinon centré sur la personne de référence.
  if (!view.set) {
    fit();
    if (view.k < 0.5 && focusId && L.x[focusId] !== undefined) center(focusId);
    view.set = true;
  } else apply();

  const pts = new Map();
  let moved = false, startPt = null;

  // Appui long sur une carte : relâcher sans bouger ouvre le menu ; faire glisser déplace la personne dans sa ligne.
  let press = null;
  const nodeEl = id => stage.querySelector(`.node[data-id="${CSS.escape(id)}"]`);
  const clearDrop = () => stage.querySelectorAll('.drop-before, .drop-after').forEach(n => n.classList.remove('drop-before', 'drop-after'));
  const cancelPress = () => {
    if (!press) return;
    clearTimeout(press.timer);
    clearDrop();
    press.node.classList.remove('lifted');
    press.node.style.transform = '';
    press = null;
    delete wrap.dataset.pressing;
  };
  // Où la carte tomberait : à côté de la carte la plus proche de la même ligne (hors de son propre couple).
  const target = dx => {
    const id = press.id, row = L.units.find(us => us.some(u => u.includes(id)));
    if (!row || Math.abs(dx) < CW / 3) return null;
    const mine = row.find(u => u.includes(id)), c = L.x[id] + CW / 2 + dx;
    let best = null;
    for (const u of row) if (u !== mine) for (const o of u) if (!best || Math.abs(L.x[o] + CW / 2 - c) < Math.abs(L.x[best] + CW / 2 - c)) best = o;
    if (!best) return null;
    const side = c < L.x[best] + CW / 2 ? 'before' : 'after';
    const iu = row.indexOf(mine), iv = row.findIndex(u => u.includes(best));
    if ((side === 'after' && iu === iv + 1) || (side === 'before' && iu === iv - 1)) return null;
    return { anchor: best, side };
  };
  wrap.addEventListener('pointerdown', e => {
    if (e.target.closest('.btools') || (e.pointerType === 'mouse' && e.button !== 0)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) { moved = false; startPt = { x: e.clientX, y: e.clientY }; }
    wrap.classList.add('touched');
    const node = e.target.closest('.node');
    cancelPress();
    if (!node || pts.size !== 1) return;
    press = { id: node.dataset.id, node, pid: e.pointerId, x0: e.clientX, y0: e.clientY };
    wrap.dataset.pressing = '1';
    press.timer = setTimeout(() => {
      if (!press) return;
      press.fired = true;
      moved = true;
      navigator.vibrate?.(12);
      if (opts.canMove) { press.node.classList.add('lifted'); press.node.style.transform = 'scale(1.04)'; }
      else { const id = press.id; cancelPress(); opts.onMenu?.(id); }
    }, 500);
  });
  wrap.addEventListener('pointermove', e => {
    const prev = pts.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    if (press && e.pointerId === press.pid) {
      const dx = (cur.x - press.x0) / view.k, dy = (cur.y - press.y0) / view.k;
      if (!press.fired) { if (Math.hypot(cur.x - press.x0, cur.y - press.y0) > 6) cancelPress(); }
      else {
        if (!press.dragging && Math.hypot(dx, dy) * view.k > 6) { press.dragging = true; wrap.setPointerCapture(e.pointerId); }
        if (press.dragging) {
          press.node.style.transform = `translate(${dx}px,${dy}px) scale(1.04)`;
          clearDrop();
          const tg = target(dx);
          if (tg) nodeEl(tg.anchor)?.classList.add(tg.side === 'before' ? 'drop-before' : 'drop-after');
        }
        pts.set(e.pointerId, cur);
        return;
      }
    }
    if (press && pts.size > 1) cancelPress();
    if (pts.size === 1) {
      if (!moved && Math.hypot(cur.x - startPt.x, cur.y - startPt.y) > 6) {
        moved = true;
        wrap.setPointerCapture(e.pointerId);
        wrap.classList.add('drag');
      }
      if (moved) { view.x += cur.x - prev.x; view.y += cur.y - prev.y; apply(); }
    } else if (pts.size === 2) {
      moved = true;
      const other = [...pts.entries()].find(([id]) => id !== e.pointerId)[1];
      const r = box();
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y), d1 = Math.hypot(cur.x - other.x, cur.y - other.y);
      const m0 = { x: (prev.x + other.x) / 2 - r.left, y: (prev.y + other.y) / 2 - r.top };
      const m1 = { x: (cur.x + other.x) / 2 - r.left, y: (cur.y + other.y) / 2 - r.top };
      view.x += m1.x - m0.x;
      view.y += m1.y - m0.y;
      if (d0 > 0) zoomAt(m1.x, m1.y, d1 / d0); else apply();
    }
    pts.set(e.pointerId, cur);
  });
  const end = e => {
    if (press && e.pointerId === press.pid) {
      if (press.fired && e.type === 'pointerup') {
        const { id, dragging } = press, tg = dragging ? target((e.clientX - press.x0) / view.k) : null;
        cancelPress();
        if (tg) opts.onMove?.(id, tg.anchor, tg.side);
        else if (!dragging) opts.onMenu?.(id);
      } else cancelPress();
    }
    pts.delete(e.pointerId);
    if (!pts.size) wrap.classList.remove('drag');
  };
  wrap.addEventListener('pointerup', end);
  wrap.addEventListener('pointercancel', end);
  // Après un glissement, on n'ouvre pas la fiche sous le doigt.
  wrap.addEventListener('click', e => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
  // Pavé tactile : deux doigts pour se déplacer, pincer (ou Ctrl + molette) pour zoomer.
  wrap.addEventListener('wheel', e => {
    e.preventDefault();
    const r = box();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.01));
    else { view.x -= e.deltaX; view.y -= e.deltaY; apply(); }
  }, { passive: false });
  wrap.addEventListener('keydown', e => {
    if (e.target !== wrap) return;
    const r = box(), step = 60, keys = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (keys[e.key]) { view.x += keys[e.key][0]; view.y += keys[e.key][1]; apply(); }
    else if (e.key === '+' || e.key === '=') zoomAt(r.width / 2, r.height / 2, 1.25);
    else if (e.key === '-') zoomAt(r.width / 2, r.height / 2, 0.8);
    else if (e.key === '0') fit();
    else return;
    e.preventDefault();
  });
  wrap.querySelector('.btools').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const r = box();
    if (b.dataset.z === 'in') zoomAt(r.width / 2, r.height / 2, 1.3);
    if (b.dataset.z === 'out') zoomAt(r.width / 2, r.height / 2, 1 / 1.3);
    if (b.dataset.z === 'fit') fit();
  });
}

// Hauteur de la toile : tout l'écran sous l'en-tête, au-dessus de la barre d'onglets.
export function size(wrap) {
  const bar = document.getElementById('tabbar');
  const below = bar && getComputedStyle(bar).display !== 'none' ? bar.offsetHeight : 0;
  wrap.style.height = Math.max(320, innerHeight - wrap.getBoundingClientRect().top - window.scrollY - below) + 'px';
}
