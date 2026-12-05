// Logique de l'arbre, sans dépendance : relations, générations, ordre, champs manquants, ajouts.
export const FIELDS = ['first', 'last', 'marriedLast', 'sex', 'birth', 'birthPlace', 'death', 'deathPlace', 'note'];
export const RELATIONS = ['child', 'spouse', 'ex', 'parent', 'sibling'];

export function childrenIndex(P) {
  const kids = {};
  for (const [id, p] of Object.entries(P)) for (const par of p.parents || []) (kids[par] ||= []).push(id);
  for (const k in kids) kids[k].sort((a, b) => (P[a].order ?? 0) - (P[b].order ?? 0));
  return kids;
}

export function relatives(P, id, kids) {
  const p = P[id] || {};
  const parents = (p.parents || []).filter(x => P[x]);
  const children = (kids[id] || []).filter(x => P[x]);
  const spouses = (p.spouses || []).filter(s => P[s.id]);
  const sib = new Set();
  for (const par of parents) for (const k of kids[par] || []) if (k !== id) sib.add(k);
  for (const s of p.siblings || []) if (P[s]) sib.add(s);
  for (const [o, q] of Object.entries(P)) if (o !== id && (q.siblings || []).includes(id)) sib.add(o);
  return { parents, children, spouses, siblings: [...sib] };
}

export function generations(P, root, kids) {
  const g = {};
  if (!P[root]) return g;
  const q = [root];
  g[root] = 0;
  while (q.length) {
    const id = q.shift();
    const r = relatives(P, id, kids);
    const push = (x, v) => { if (g[x] === undefined) { g[x] = v; q.push(x); } };
    r.parents.forEach(x => push(x, g[id] - 1));
    r.children.forEach(x => push(x, g[id] + 1));
    r.spouses.forEach(s => push(s.id, g[id]));
    r.siblings.forEach(x => push(x, g[id]));
  }
  for (const id in P) if (g[id] === undefined) g[id] = 0;
  return g;
}

// Personnes groupées par génération, couples et fratries côte à côte.
export function ordered(P, g) {
  const gens = [...new Set(Object.values(g))].sort((a, b) => a - b);
  const pos = {};
  return gens.map(gen => {
    const ids = Object.keys(P).filter(id => g[id] === gen);
    const key = {};
    ids.forEach(id => {
      const ps = (P[id].parents || []).filter(x => pos[x] !== undefined);
      if (ps.length) key[id] = ps.reduce((a, x) => a + pos[x], 0) / ps.length + (P[id].order ?? 0) * 1e-6;
    });
    for (let pass = 0; pass < 3; pass++) ids.forEach(id => {
      if (key[id] !== undefined) return;
      const p = P[id];
      const sp = (p.spouses || []).map(s => s.id).find(x => key[x] !== undefined);
      if (sp) { key[id] = key[sp] + 1e-4; return; }
      const sb = (p.siblings || []).find(x => key[x] !== undefined);
      if (sb) key[id] = key[sb] + 2e-4;
    });
    ids.forEach(id => { if (key[id] === undefined) key[id] = 1e6 + (P[id].order ?? 0); });
    ids.sort((a, b) => key[a] - key[b]);
    ids.forEach((id, i) => { pos[id] = i; });
    return { gen, ids };
  });
}

export function missing(p) {
  const m = [];
  if (!p.first) m.push('first');
  if (!p.last) m.push('last');
  if (!p.birth) m.push('birth');
  if (!p.birthPlace) m.push('birthPlace');
  (p.check || []).forEach(c => m.push('check:' + c));
  return m;
}

export function editPatch(p, fields) {
  return { ...fields, check: (p.check || []).filter(c => !(c in fields)) };
}

export function newId(fields) {
  const base = String(fields.first || 'p').toLowerCase().normalize('NFD').replace(/[^a-z]/g, '').slice(0, 12) || 'p';
  return base + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// Prépare l'ajout d'un proche : nouvelle fiche + mises à jour des fiches liées.
export function planAdd(P, s, id) {
  const of = P[s.of];
  if (!of) throw new Error('missing person');
  const np = { first: '', last: '', parents: [], spouses: [], siblings: [], check: [], ...s.fields, order: 1000 + Object.keys(P).length };
  const updates = [];
  if (s.relation === 'child') {
    np.parents = [s.of, s.coParent].filter(x => x && P[x]);
  } else if (s.relation === 'spouse' || s.relation === 'ex') {
    const kind = s.relation === 'ex' ? 'ex' : 'married';
    np.spouses = [{ id: s.of, kind }];
    updates.push({ id: s.of, patch: { spouses: [...(of.spouses || []), { id, kind }] } });
  } else if (s.relation === 'parent') {
    updates.push({ id: s.of, patch: { parents: [...(of.parents || []), id].slice(0, 2) } });
    // Les frères et sœurs notés sans parents reçoivent aussi ce parent.
    const sib = new Set((of.siblings || []).filter(x => P[x]));
    for (const [o, q] of Object.entries(P)) if ((q.siblings || []).includes(s.of)) sib.add(o);
    sib.forEach(o => { if (o !== s.of && !(P[o].parents || []).some(x => P[x])) updates.push({ id: o, patch: { parents: [id] } }); });
  } else if (s.relation === 'sibling') {
    if ((of.parents || []).length) np.parents = [...of.parents];
    else {
      np.siblings = [s.of];
      updates.push({ id: s.of, patch: { siblings: [...(of.siblings || []), id] } });
    }
  }
  return { np, updates };
}

// Prépare la suppression d'une personne : retire son id des fiches qui la citent.
// Des frères et sœurs reliés seulement par elle restent reliés entre eux.
export function planDelete(P, id) {
  const p = P[id];
  if (!p) throw new Error('missing person');
  const group = new Set([...(p.siblings || []).filter(x => P[x])]);
  for (const [o, q] of Object.entries(P)) if ((q.siblings || []).includes(id)) group.add(o);
  group.delete(id);
  const updates = [];
  for (const [o, q] of Object.entries(P)) {
    if (o === id) continue;
    const patch = {};
    if ((q.parents || []).includes(id)) patch.parents = q.parents.filter(x => x !== id);
    if ((q.spouses || []).some(s => s.id === id)) patch.spouses = q.spouses.filter(s => s.id !== id);
    if (group.has(o) || (q.siblings || []).includes(id)) {
      const sib = new Set((q.siblings || []).filter(x => x !== id));
      if (!(q.parents || []).length) group.forEach(x => { if (x !== o) sib.add(x); });
      const next = [...sib];
      if (next.join() !== (q.siblings || []).join()) patch.siblings = next;
    }
    if (Object.keys(patch).length) updates.push({ id: o, patch });
  }
  return updates;
}

// Relie deux personnes déjà dans l'arbre. s = { of, relation, target, coParent? }.
// Renvoie les mises à jour, ou lève une erreur : linkBad, parentsFull, alreadyLinked.
export function planLink(P, s) {
  const a = s.of, b = s.target, A = P[a], Bp = P[b];
  if (!A || !Bp || a === b) throw new Error('linkBad');
  const par = id => (P[id].parents || []).filter(x => P[x]);
  const ancestors = id => { const seen = new Set(), st = [...par(id)]; while (st.length) { const x = st.pop(); if (!seen.has(x)) { seen.add(x); st.push(...par(x)); } } return seen; };
  const updates = [];
  const setParents = (id, add) => {
    const cur = par(id), next = [...new Set([...cur, ...add.filter(x => x && P[x])])];
    if (next.length === cur.length) throw new Error('alreadyLinked');
    if (next.length > 2) throw new Error('parentsFull');
    updates.push({ id, patch: { parents: next } });
  };
  if (s.relation === 'child') {
    // b devient enfant de a (et de l'autre parent choisi).
    if (ancestors(a).has(b)) throw new Error('linkBad');
    setParents(b, [a, s.coParent]);
  } else if (s.relation === 'parent') {
    // b devient parent de a, et des frères et sœurs de a notés sans parents.
    if (ancestors(b).has(a)) throw new Error('linkBad');
    setParents(a, [b]);
    const sib = new Set((A.siblings || []).filter(x => P[x]));
    for (const [o, q] of Object.entries(P)) if ((q.siblings || []).includes(a)) sib.add(o);
    sib.forEach(o => { if (o !== a && o !== b && !par(o).length) updates.push({ id: o, patch: { parents: [b] } }); });
  } else if (s.relation === 'spouse' || s.relation === 'ex') {
    if ((A.spouses || []).some(x => x.id === b) || (Bp.spouses || []).some(x => x.id === a)) throw new Error('alreadyLinked');
    if (ancestors(a).has(b) || ancestors(b).has(a)) throw new Error('linkBad');
    const kind = s.relation === 'ex' ? 'ex' : 'married';
    updates.push({ id: a, patch: { spouses: [...(A.spouses || []), { id: b, kind }] } });
    updates.push({ id: b, patch: { spouses: [...(Bp.spouses || []), { id: a, kind }] } });
  } else if (s.relation === 'sibling') {
    const pa = par(a), pb = par(b);
    if (pa.length && pa.join() === pb.join()) throw new Error('alreadyLinked');
    if ((A.siblings || []).includes(b) || (Bp.siblings || []).includes(a)) throw new Error('alreadyLinked');
    if (ancestors(a).has(b) || ancestors(b).has(a)) throw new Error('linkBad');
    // Si un seul des deux a des parents dans l'arbre, l'autre les reçoit ; sinon simple lien frère-sœur.
    if (pa.length && !pb.length) updates.push({ id: b, patch: { parents: [...pa] } });
    else if (pb.length && !pa.length) updates.push({ id: a, patch: { parents: [...pb] } });
    else {
      updates.push({ id: a, patch: { siblings: [...(A.siblings || []), b] } });
      updates.push({ id: b, patch: { siblings: [...(Bp.siblings || []), a] } });
    }
  } else throw new Error('linkBad');
  return updates;
}

export function randomCode() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const b = new Uint32Array(8);
  crypto.getRandomValues(b);
  return [...b].map(x => A[x % A.length]).join('');
}

// Transforme la liste du fichier famiglia.json en fiches prêtes à enregistrer.
export function fromList(list) {
  if (!Array.isArray(list)) throw new Error('format');
  const out = {};
  list.forEach((p, i) => {
    if (!p || typeof p.id !== 'string' || !/^[\w-]{1,40}$/.test(p.id)) throw new Error('format');
    const { id, ...rest } = p;
    const keep = {};
    for (const k of FIELDS) if (typeof rest[k] === 'string') keep[k] = rest[k].slice(0, k === 'note' ? 1000 : 120);
    out[id] = {
      first: '', last: '', ...keep,
      parents: (rest.parents || []).filter(x => typeof x === 'string'),
      spouses: (rest.spouses || []).map(s => ({ id: String(s.id), kind: s.kind === 'ex' ? 'ex' : 'married' })),
      siblings: (rest.siblings || []).filter(x => typeof x === 'string'),
      check: (rest.check || []).filter(x => FIELDS.includes(x)),
      order: i
    };
  });
  return out;
}

export const SAMPLE = [
  { id: 'anna', first: 'Anna', last: 'Esempio', sex: 'f', birth: '1950', birthPlace: 'Lucca', spouses: [{ id: 'luca' }] },
  { id: 'luca', first: 'Luca', last: 'Esempio', sex: 'm', spouses: [{ id: 'anna' }] },
  { id: 'marco', first: 'Marco', last: 'Esempio', sex: 'm', birth: '1980', parents: ['anna', 'luca'] }
];

export function clean(o) {
  return JSON.parse(JSON.stringify(o));
}
