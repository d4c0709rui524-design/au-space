/* ACTION U 仕事スペース：ログイン（メールとパスワード）と保存先（Firebase / suira-app）
   ・ログインした人のメールで、誰の画面かを切り分ける（ausMembers/{uid}）
   ・招待は小西（OWNER）だけ。招待されたメールでログインすると、メンバーになる
   ・ページ本体は window.claude.use('db' | 'mcp' | 'user') を使う。ここでその代わりを用意する */
(() => {
  const OWNER = 'd4c0709rui524@gmail.com';
  const CFG = { apiKey: 'AIzaSyCOedvjuvWV7fX565uyGQE7cZGWTtOH7NA', authDomain: 'suira-app.firebaseapp.com', projectId: 'suira-app', storageBucket: 'suira-app.firebasestorage.app', messagingSenderId: '885000832550', appId: '1:885000832550:web:9ff632ddf4afd203a1c8e7' };
  const app = firebase.initializeApp(CFG), auth = app.auth(), fs = app.firestore(), fn = app.functions('asia-northeast1');
  try { fs.enablePersistence({ synchronizeTabs: true }).catch(() => {}); } catch (e) {}
  const $ = i => document.getElementById(i);
  const low = s => String(s || '').trim().toLowerCase();
  const ROOT = 'aus/ws/';
  const map = p => p === 'members' || p.startsWith('members/') ? 'ausMembers' + p.slice(7) : ROOT + p;
  let me = null, member = null, ready, ok;
  ready = new Promise(r => { ok = r; });

  /* ---------- 保存先：claude の db と同じ形で使えるようにする ---------- */
  const err = e => { e.code = e.code === 'permission-denied' ? 'invalid_argument' : e.code; return e; };
  const wrapDoc = p => {
    const r = fs.doc(map(p));
    return {
      onSnapshot: (f, bad) => r.onSnapshot({ includeMetadataChanges: false }, f, bad),
      get: () => r.get(),
      set: d => r.set(d).catch(e => { throw err(e); }),
      update: d => r.set(d, { merge: true }).catch(e => { throw err(e); }),
      delete: () => r.delete().catch(e => { throw err(e); })
    };
  };
  const wrapCol = c => {
    let q = fs.collection(map(c));
    const o = { orderBy: (a, b) => { q = q.orderBy(a, b); return o; }, limit: n => { q = q.limit(n); return o; }, onSnapshot: (f, bad) => q.onSnapshot(f, bad) };
    return o;
  };
  const db = { doc: wrapDoc, collection: wrapCol };

  /* ---------- 外の数字：集計係が aus/ws/feed に書いたものを読む ---------- */
  async function feed(key) {
    const s = await fs.doc(ROOT + 'feed/' + key).get();
    if (!s.exists) return null;
    const d = s.data(); let t = d.text || '';
    for (let i = 1; i < (d.n || 1); i++) { const x = await fs.doc(ROOT + 'feed/' + key + '_' + i).get(); t += (x.data() || {}).text || ''; }
    return t;
  }
  const mcp = {
    async callTool(server, tool, a) {
      if (server === 'Google Drive') {
        const t = await feed(a.fileId);
        if (t == null) throw { code: 'tool_error' };
        return { content: [{ type: 'resource', resource: { text: t } }] };
      }
      if (server === 'Wix') {
        const t = await feed(/analytics/.test(a.url) ? 'wix_analytics' : 'wix_forms');
        return { payload: t ? JSON.parse(t) : { data: [], submissions: [] } };
      }
      throw { code: 'tool_error' };
    }
  };
  const user = { id: async () => me?.uid ?? null, isOwner: async () => !!me && low(me.email) === OWNER && me.emailVerified };

  window.claude = { use: async n => { await ready; return n === 'db' ? db : n === 'mcp' ? mcp : n === 'user' ? user : null; } };

  /* ---------- VAVEL の管理画面の関数（管理者に登録されたメールだけ使える） ---------- */
  window.auFn = async (name, data) => { const r = await fn.httpsCallable(name, { timeout: 120000 })(data || {}); return r.data; };
  window.auMe = () => ({ uid: me?.uid, email: low(me?.email), owner: !!me && low(me.email) === OWNER && me.emailVerified, name: member?.n || '' });
  window.auLogout = () => auth.signOut().then(() => location.reload());

  /* ---------- 招待（小西だけ） ---------- */
  window.auInvite = async (email, n, role) => {
    email = low(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('メールアドレスが正しくありません');
    await fs.doc('ausInvites/' + email).set({ n, email, at: Date.now(), by: low(me.email) });
    /* アカウントがまだなければ作る（パスワードは本人がメールのリンクから決める） */
    const sub = firebase.apps.find(a => a.name === 'invite') || firebase.initializeApp(CFG, 'invite');
    const pw = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(36).padStart(2, '0')).join('');
    try { await sub.auth().createUserWithEmailAndPassword(email, pw); await sub.auth().signOut(); }
    catch (e) { if (e.code !== 'auth/email-already-in-use') throw e; }
    await auth.sendPasswordResetEmail(email, { url: location.origin + '/' });
    if (role) { try { await window.auFn('adminAdmins', { set: { email, role } }); } catch (e) { return { ok: true, roleErr: e.message }; } }
    return { ok: true };
  };
  window.auRemove = async (uid, email) => { if (uid) await fs.doc('ausMembers/' + uid).delete(); if (email) await fs.doc('ausInvites/' + low(email)).delete().catch(() => {}); };
  window.auWatchTeam = f => {
    let M = {}, I = {};
    const out = () => f(M, I);
    fs.collection('ausMembers').onSnapshot(s => { M = {}; s.docs.forEach(d => M[d.id] = d.data()); out(); }, () => {});
    if (window.auMe().owner) fs.collection('ausInvites').onSnapshot(s => { I = {}; s.docs.forEach(d => I[d.id] = d.data()); out(); }, () => {});
  };

  /* ---------- ログイン画面 ---------- */
  const gate = $('gate'), show = (v, msg) => { gate.hidden = false; gate.dataset.v = v; $('gMsg').textContent = msg || ''; $('gMsg').hidden = !msg; };
  const busy = (b, t) => { const btn = $('gGo'); btn.disabled = b; btn.textContent = b ? t || '確かめています…' : 'ログイン'; };
  $('gForm').addEventListener('submit', async e => {
    e.preventDefault(); busy(true);
    try { await auth.signInWithEmailAndPassword($('gMail').value.trim(), $('gPw').value); }
    catch (x) { busy(false); show('in', x.code === 'auth/too-many-requests' ? '何度も失敗したため、少し時間をおいてください。' : 'メールアドレスかパスワードがちがいます。Googleで作ったアカウントは「Googleでログイン」から入ってください。'); }
  });
  $('gReset').addEventListener('click', async () => {
    const m = $('gMail').value.trim();
    if (!m) { show('in', '先にメールアドレスを入れてください。'); $('gMail').focus(); return; }
    try { await auth.sendPasswordResetEmail(m, { url: location.origin + '/' }); } catch (x) {}
    show('in', 'パスワードを決め直すメールを送りました（登録があるときだけ届きます）。');
  });
  $('gOut').addEventListener('click', () => window.auLogout());
  $('gGoogle').addEventListener('click', async () => {
    const pv = new firebase.auth.GoogleAuthProvider(); pv.setCustomParameters({ prompt: 'select_account' }); busy(true, 'Googleで確かめています…');
    try { await auth.signInWithPopup(pv); }
    catch (x) {
      if (x.code === 'auth/popup-blocked' || x.code === 'auth/operation-not-supported-in-this-environment') { try { await auth.signInWithRedirect(pv); return; } catch (y) { x = y; } }
      busy(false); if (x.code !== 'auth/popup-closed-by-user' && x.code !== 'auth/cancelled-popup-request') show('in', 'Googleでログインできませんでした（' + (x.code || '') + '）。');
    }
  });
  $('gVer').addEventListener('click', async () => { try { await me.sendEmailVerification({ url: location.origin + '/' }); show('ver', '確認のメールを送りました。リンクを開いてから、もう一度ログインしてください。'); } catch (x) { show('ver', '少し時間をおいてください。'); } });

  auth.onAuthStateChanged(async u => {
    me = u;
    if (!u) { busy(false); show('in'); return; }
    if (!u.emailVerified) { show('ver', ''); $('gWho').textContent = u.email; return; }
    const em = low(u.email), ref = fs.doc('ausMembers/' + u.uid);
    try {
      let s = await ref.get();
      if (!s.exists) {
        if (em === OWNER) await ref.set({ n: '小西', email: em, at: Date.now() });
        else { const inv = await fs.doc('ausInvites/' + em).get(); if (!inv.exists) throw { code: 'none' }; await ref.set({ n: inv.data().n, email: em, at: Date.now() }); }
        s = await ref.get();
      }
      member = s.data();
      gate.hidden = true; document.body.dataset.who = member.n; ok();
    } catch (x) { $('gWho').textContent = u.email; show('no', ''); }
  });
})();
