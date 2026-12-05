// Accès aux données : Firebase (Auth anonyme + Google, Firestore) ou mode démo local.
import * as M from './model.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';

export async function createStore(config) {
  return config && config.apiKey ? firebaseStore(config) : demoStore();
}

function emitter(state) {
  const subs = new Set();
  return { on: cb => subs.add(cb), emit: () => subs.forEach(cb => cb(state)) };
}

/* ---------- Mode démo : tout reste dans le navigateur ---------- */
async function demoStore() {
  const KEY = 'albero-demo-v1';
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY)); } catch (_) { }
  const initial = async () => {
    try {
      const r = await fetch('../dati/famiglia.json', { cache: 'no-store' });
      if (r.ok) return M.fromList(await r.json());
    } catch (_) { }
    return M.fromList(M.SAMPLE);
  };
  const state = {
    mode: 'demo', ready: true, user: { uid: 'demo' }, isAdmin: true, member: { name: 'Demo' },
    persons: saved?.persons || await initial(), suggestions: saved?.suggestions || [], invites: saved?.invites || {}
  };
  const ev = emitter(state);
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify({ persons: state.persons, suggestions: state.suggestions, invites: state.invites })); } catch (_) { }
    ev.emit();
  };
  const applyAdd = s => {
    const id = M.newId(s.fields);
    const { np, updates } = M.planAdd(state.persons, s, id);
    state.persons = { ...state.persons, [id]: np };
    updates.forEach(u => { state.persons[u.id] = { ...state.persons[u.id], ...u.patch }; });
    return id;
  };
  return {
    state, on: ev.on,
    async join() { },
    async adminSignIn() { },
    async signOut() { },
    setDemoRole(admin) { state.isAdmin = admin; ev.emit(); },
    async submit(s) {
      state.suggestions = [{ ...M.clean(s), id: 's' + Date.now(), by: 'demo', byName: state.member.name, status: 'pending', createdAt: Date.now() }, ...state.suggestions];
      save();
    },
    async approve(s) {
      let newId;
      if (s.type === 'edit') state.persons[s.personId] = { ...state.persons[s.personId], ...M.editPatch(state.persons[s.personId], s.fields) };
      else newId = applyAdd(s);
      state.suggestions = state.suggestions.map(x => x.id === s.id ? { ...x, status: 'approved', newId } : x);
      save();
    },
    async reject(s) { state.suggestions = state.suggestions.map(x => x.id === s.id ? { ...x, status: 'rejected' } : x); save(); },
    async savePerson(id, fields) { state.persons[id] = { ...state.persons[id], ...M.editPatch(state.persons[id], fields) }; save(); },
    async addDirect(s) { const id = applyAdd(M.clean(s)); save(); return id; },
    async linkExisting(s) {
      M.planLink(state.persons, s).forEach(u => { state.persons[u.id] = { ...state.persons[u.id], ...u.patch }; });
      save();
    },
    async setBoardPos(id, pos) {
      const p = { ...state.persons[id] };
      if (pos) p.boardPos = pos; else delete p.boardPos;
      state.persons = { ...state.persons, [id]: p };
      save();
    },
    async deletePerson(id) {
      const updates = M.planDelete(state.persons, id);
      const { [id]: _, ...rest } = state.persons;
      state.persons = rest;
      updates.forEach(u => { state.persons[u.id] = { ...state.persons[u.id], ...u.patch }; });
      state.suggestions = state.suggestions.map(x => x.status === 'pending' && (x.personId === id || x.of === id || x.coParent === id) ? { ...x, status: 'rejected' } : x);
      save();
    },
    async createInvite(label) { const code = M.randomCode(); state.invites = { ...state.invites, [code]: { label, createdAt: Date.now() } }; save(); return code; },
    async deleteInvite(code) { const { [code]: _, ...rest } = state.invites; state.invites = rest; save(); },
    async importList(list) { state.persons = M.fromList(list); save(); },
    async resetDemo() { try { localStorage.removeItem(KEY); } catch (_) { } state.persons = await initial(); state.suggestions = []; state.invites = {}; save(); }
  };
}

/* ---------- Firebase ---------- */
async function firebaseStore(config) {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js')
  ]);
  const app = initializeApp(config);
  const auth = A.getAuth(app);
  let db;
  try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
  catch (_) { db = F.getFirestore(app); }

  const state = { mode: 'firebase', ready: false, user: null, isAdmin: false, member: null, persons: {}, suggestions: [], invites: {}, error: null };
  const ev = emitter(state);
  let subs = [], joining = false;
  const stop = () => { subs.forEach(u => u()); subs = []; };
  const info = u => u && { uid: u.uid, anonymous: u.isAnonymous, email: u.email || '' };
  const fail = e => { console.error(e); state.error = e.code || e.message; ev.emit(); };
  const ts = d => { const v = d.data({ serverTimestamps: 'estimate' }); return { id: d.id, ...v, createdAt: v.createdAt?.toMillis?.() ?? Date.now() }; };

  function subscribe() {
    stop();
    subs.push(F.onSnapshot(F.collection(db, 'persons'), snap => {
      const P = {};
      snap.forEach(d => { P[d.id] = d.data(); });
      state.persons = P;
      ev.emit();
    }, fail));
    const col = F.collection(db, 'suggestions');
    const q = state.isAdmin ? F.query(col, F.where('status', '==', 'pending')) : F.query(col, F.where('by', '==', auth.currentUser.uid));
    subs.push(F.onSnapshot(q, snap => { state.suggestions = snap.docs.map(ts); ev.emit(); }, fail));
    if (state.isAdmin) subs.push(F.onSnapshot(F.collection(db, 'invites'), snap => {
      const I = {};
      snap.forEach(d => { I[d.id] = ts(d); });
      state.invites = I;
      ev.emit();
    }, fail));
  }

  A.onAuthStateChanged(auth, async u => {
    if (joining) { state.user = info(u); return; }
    stop();
    Object.assign(state, { user: info(u), isAdmin: false, member: null, persons: {}, suggestions: [], invites: {} });
    if (u) {
      const key = 'roles-' + u.uid;
      let roles = null;
      try {
        const [a, m] = await Promise.all([F.getDoc(F.doc(db, 'admins', u.uid)), F.getDoc(F.doc(db, 'members', u.uid))]);
        roles = { isAdmin: a.exists(), member: m.exists() ? { name: m.data().name } : null };
        try { localStorage.setItem(key, JSON.stringify(roles)); } catch (_) { }
      } catch (_) {
        try { roles = JSON.parse(localStorage.getItem(key)); } catch (_) { }
      }
      if (roles) { state.isAdmin = roles.isAdmin; state.member = roles.member; }
      if (state.isAdmin || state.member) subscribe();
    }
    state.ready = true;
    ev.emit();
  });

  const batchAdd = (b, s) => {
    const id = M.newId(s.fields);
    const { np, updates } = M.planAdd(state.persons, s, id);
    b.set(F.doc(db, 'persons', id), M.clean(np));
    updates.forEach(x => b.update(F.doc(db, 'persons', x.id), x.patch));
    return id;
  };

  return {
    state, on: ev.on,
    async join(code, name) {
      joining = true;
      try {
        if (!auth.currentUser) await A.signInAnonymously(auth);
        const uid = auth.currentUser.uid;
        await F.setDoc(F.doc(db, 'members', uid), { name, code, joinedAt: F.serverTimestamp() });
        state.user = info(auth.currentUser);
        state.member = { name };
        try { localStorage.setItem('roles-' + uid, JSON.stringify({ isAdmin: false, member: { name } })); } catch (_) { }
        subscribe();
        ev.emit();
      } catch (e) {
        throw new Error(e.code === 'permission-denied' ? 'badCode' : (e.code || 'error'));
      } finally { joining = false; }
    },
    async adminSignIn() {
      if (auth.currentUser?.isAnonymous) await A.signOut(auth);
      const provider = new A.GoogleAuthProvider();
      try { await A.signInWithPopup(auth, provider); }
      catch (e) { if (e.code === 'auth/popup-blocked') await A.signInWithRedirect(auth, provider); else throw e; }
    },
    async signOut() { await A.signOut(auth); },
    async submit(s) {
      const data = M.clean({
        ...s, by: auth.currentUser.uid, byName: (state.member?.name || auth.currentUser.displayName || 'Admin').slice(0, 60), status: 'pending'
      });
      await F.addDoc(F.collection(db, 'suggestions'), { ...data, createdAt: F.serverTimestamp() });
    },
    async approve(s) {
      const b = F.writeBatch(db);
      const ref = F.doc(db, 'suggestions', s.id);
      if (s.type === 'edit') {
        const p = state.persons[s.personId];
        if (!p) throw new Error('missing');
        b.update(F.doc(db, 'persons', s.personId), M.clean(M.editPatch(p, s.fields)));
        b.update(ref, { status: 'approved', reviewedAt: F.serverTimestamp() });
      } else {
        const id = batchAdd(b, s);
        b.update(ref, { status: 'approved', newId: id, reviewedAt: F.serverTimestamp() });
      }
      await b.commit();
    },
    async reject(s) { await F.updateDoc(F.doc(db, 'suggestions', s.id), { status: 'rejected', reviewedAt: F.serverTimestamp() }); },
    async savePerson(id, fields) { await F.updateDoc(F.doc(db, 'persons', id), M.clean(M.editPatch(state.persons[id], fields))); },
    async addDirect(s) { const b = F.writeBatch(db); const id = batchAdd(b, M.clean(s)); await b.commit(); return id; },
    async setBoardPos(id, pos) { await F.updateDoc(F.doc(db, 'persons', id), { boardPos: pos ? { anchor: pos.anchor, side: pos.side } : F.deleteField() }); },
    async linkExisting(s) {
      const b = F.writeBatch(db);
      M.planLink(state.persons, s).forEach(u => b.update(F.doc(db, 'persons', u.id), u.patch));
      await b.commit();
    },
    // Supprime la fiche, retire les liens vers elle et refuse les propositions en attente qui la concernent.
    async deletePerson(id) {
      const b = F.writeBatch(db);
      M.planDelete(state.persons, id).forEach(u => b.update(F.doc(db, 'persons', u.id), u.patch));
      b.delete(F.doc(db, 'persons', id));
      state.suggestions.filter(x => x.status === 'pending' && (x.personId === id || x.of === id || x.coParent === id))
        .forEach(x => b.update(F.doc(db, 'suggestions', x.id), { status: 'rejected', reviewedAt: F.serverTimestamp() }));
      await b.commit();
    },
    async createInvite(label) {
      const code = M.randomCode();
      await F.setDoc(F.doc(db, 'invites', code), { label, createdAt: F.serverTimestamp() });
      return code;
    },
    async deleteInvite(code) { await F.deleteDoc(F.doc(db, 'invites', code)); },
    async importList(list) {
      const P = M.fromList(list);
      if (Object.keys(state.persons).length) throw new Error('notEmpty');
      const b = F.writeBatch(db);
      Object.entries(P).forEach(([id, p]) => b.set(F.doc(db, 'persons', id), p));
      await b.commit();
    }
  };
}
