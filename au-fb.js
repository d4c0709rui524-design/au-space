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
  const map = p => p.startsWith('priv/') ? 'ausPriv/' + (me && me.uid) + '/' + p.slice(5) : p === 'members' || p.startsWith('members/') ? 'ausMembers' + p.slice(7) : ROOT + p;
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
  window.auApprove = async (uid, email, n) => { await fs.doc('ausMembers/' + uid).set({ n, email: low(email), at: Date.now() }); await fs.doc('ausRequests/' + uid).delete().catch(() => {}); };
  window.auReject = async uid => fs.doc('ausRequests/' + uid).delete();
  window.auRemove = async (uid, email) => { if (uid) await fs.doc('ausMembers/' + uid).delete(); if (email) await fs.doc('ausInvites/' + low(email)).delete().catch(() => {}); };
  window.auWatchTeam = f => {
    let M = {}, I = {}, R = {};
    const out = () => f(M, I, R);
    fs.collection('ausMembers').onSnapshot(s => { M = {}; s.docs.forEach(d => M[d.id] = d.data()); out(); }, () => {});
    if (window.auMe().owner) { fs.collection('ausInvites').onSnapshot(s => { I = {}; s.docs.forEach(d => I[d.id] = d.data()); out(); }, () => {}); fs.collection('ausRequests').onSnapshot(s => { R = {}; s.docs.forEach(d => R[d.id] = d.data()); out(); }, () => {}); }
  };

  /* ---------- ログイン画面（ログイン・新規登録・メール確認・承認待ち） ---------- */
  const gate = $('gate');
  const show = (v, msg, good) => { gate.hidden = false; gate.dataset.v = v; const m = $('gMsg'); m.textContent = msg || ''; m.hidden = !msg; m.classList.toggle('ok', !!good); $('tIn').setAttribute('aria-selected', v === 'in'); $('tUp').setAttribute('aria-selected', v === 'up'); };
  const say = (msg, good) => show(gate.dataset.v, msg, good);
  const hold = (id, b, t) => { const x = $(id); if (!x.dataset.t) x.dataset.t = x.textContent; x.disabled = b; x.textContent = b ? t : x.dataset.t; };
  const ERR = { 'auth/invalid-email': 'メールアドレスの形がちがいます。', 'auth/invalid-credential': 'メールアドレスかパスワードがちがいます。Googleで作ったアカウントなら「Googleで続ける」から入ってください。', 'auth/wrong-password': 'パスワードがちがいます。', 'auth/user-not-found': 'このメールアドレスは登録されていません。「新規登録」から登録してください。', 'auth/email-already-in-use': 'このメールアドレスはもう登録されています。「ログイン」から入るか、「パスワードを忘れた」で決め直してください。', 'auth/weak-password': 'パスワードは8文字以上にしてください。', 'auth/too-many-requests': '何度も失敗したため、少し時間をおいてください。', 'auth/network-request-failed': 'インターネットにつながっていません。電波のよい所でもう一度。', 'auth/user-disabled': 'このアカウントは止められています。小西さんに確かめてください。', 'auth/popup-blocked': 'ポップアップが止められました。もう一度押してください。', 'auth/unauthorized-domain': 'このアドレスではログインできない設定です。小西さんに伝えてください。' };
  const errMsg = x => ERR[x && x.code] || ('うまくいきませんでした（' + ((x && x.code) || 'error') + '）。もう一度お試しください。');
  const inApp = /Line\/|FBAN|FBAV|Instagram|MicroMessenger|; wv\)/i.test(navigator.userAgent);
  $('gApp').hidden = !inApp;
  $('gCopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(location.origin + '/'); say('URLをコピーしました。SafariやChromeに貼り付けて開いてください。', true); } catch (e) { say(location.origin + '/ をSafariやChromeで開いてください。'); } });
  $('tIn').addEventListener('click', () => show('in')); $('tUp').addEventListener('click', () => show('up'));
  document.querySelectorAll('.pwv').forEach(b => b.addEventListener('click', () => { const i = $(b.dataset.pw), v = i.type === 'password'; i.type = v ? 'text' : 'password'; b.textContent = v ? '隠す' : '表示'; }));
  try { const m = localStorage.auMail; if (m) $('gMail').value = m; } catch (e) {}
  $('gForm').addEventListener('submit', async e => {
    e.preventDefault(); const m = $('gMail').value.trim(), pw = $('gPw').value;
    if (!m || !pw) { say('メールアドレスとパスワードを入れてください。'); return; }
    hold('gGo', true, 'ログインしています…');
    try { await auth.signInWithEmailAndPassword(m, pw); try { localStorage.auMail = m; } catch (e) {} }
    catch (x) { say(errMsg(x)); } finally { hold('gGo', false); }
  });
  $('uForm').addEventListener('submit', async e => {
    e.preventDefault(); const n = $('uName').value.trim(), m = $('uMail').value.trim(), pw = $('uPw').value;
    if (!n || !m || !pw) { say('名前・メールアドレス・パスワードを全部入れてください。'); return; }
    if (pw.length < 8) { say('パスワードは8文字以上にしてください。'); return; }
    if (pw !== $('uPw2').value) { say('2つのパスワードが同じではありません。'); return; }
    hold('uGo', true, '登録しています…');
    try {
      const c = await auth.createUserWithEmailAndPassword(m, pw);
      await c.user.updateProfile({ displayName: n }).catch(() => {});
      await c.user.sendEmailVerification({ url: location.origin + '/' }).catch(() => {});
      try { localStorage.auMail = m; } catch (e) {}
      show('ver', '登録しました。確認のメールを送りました。', true); $('gWho').textContent = m;
    } catch (x) { say(errMsg(x)); } finally { hold('uGo', false); }
  });
  $('gReset').addEventListener('click', async () => {
    const m = $('gMail').value.trim();
    if (!m) { say('先にメールアドレスを入れてから押してください。'); $('gMail').focus(); return; }
    try { await auth.sendPasswordResetEmail(m, { url: location.origin + '/' }); } catch (x) { if (x.code === 'auth/invalid-email') { say(errMsg(x)); return; } }
    say('パスワードを決め直すメールを送りました（登録があるときだけ届きます）。届いたメールで新しいパスワードを決めてから、ログインしてください。', true);
  });
  $('gOut').addEventListener('click', () => window.auLogout());
  auth.getRedirectResult().catch(x => { if (x && x.code) say(errMsg(x)); });
  $('gGoogle').addEventListener('click', async () => {
    if (inApp) { say('アプリの中のブラウザではGoogleのログインが使えません。SafariやChromeで開いてください。'); return; }
    const pv = new firebase.auth.GoogleAuthProvider(); pv.setCustomParameters({ prompt: 'select_account' }); hold('gGoogle', true, 'Googleで確かめています…');
    try { await auth.signInWithPopup(pv); }
    catch (x) {
      if (x.code === 'auth/popup-blocked' || x.code === 'auth/operation-not-supported-in-this-environment' || x.code === 'auth/web-storage-unsupported') { try { await auth.signInWithRedirect(pv); return; } catch (y) { x = y; } }
      if (x.code !== 'auth/popup-closed-by-user' && x.code !== 'auth/cancelled-popup-request') say(errMsg(x));
    } finally { hold('gGoogle', false); }
  });
  $('gVer').addEventListener('click', async () => { try { await me.sendEmailVerification({ url: location.origin + '/' }); say('確認のメールをもう一度送りました。', true); } catch (x) { say(errMsg(x)); } });
  $('gVerOk').addEventListener('click', async () => {
    hold('gVerOk', true, '確かめています…');
    try { await me.reload(); await me.getIdToken(true); if (auth.currentUser.emailVerified) enter(auth.currentUser); else say('まだ確認されていません。メールのリンクを開いてから押してください。'); }
    catch (x) { say(errMsg(x)); } finally { hold('gVerOk', false); }
  });
  document.addEventListener('visibilitychange', async () => { if (!document.hidden && me && !me.emailVerified && gate.dataset.v === 'ver') { try { await me.reload(); if (auth.currentUser.emailVerified) { await me.getIdToken(true); enter(auth.currentUser); } } catch (e) {} } });

  let entered = false, waitUnsub = null;
  async function enter(u) {
    if (entered) return;
    const em = low(u.email), ref = fs.doc('ausMembers/' + u.uid);
    try {
      let s = await ref.get();
      if (!s.exists) {
        if (em === OWNER) { await ref.set({ n: '小西', email: em, at: Date.now() }); s = await ref.get(); }
        else {
          const inv = await fs.doc('ausInvites/' + em).get().catch(() => null);
          if (inv && inv.exists) { await ref.set({ n: inv.data().n, email: em, at: Date.now() }); s = await ref.get(); }
        }
      }
      if (!s.exists) {
        await fs.doc('ausRequests/' + u.uid).set({ email: em, name: String(u.displayName || '').slice(0, 20), at: Date.now() }).catch(() => {});
        $('gWho2').textContent = u.email; show('wait');
        if (!waitUnsub) waitUnsub = ref.onSnapshot(d => { if (d.exists) { waitUnsub(); waitUnsub = null; enter(u); } }, () => {});
        return;
      }
      entered = true; member = s.data();
      gate.hidden = true; document.body.dataset.who = member.n; ok();
    } catch (x) { show('in', errMsg(x)); }
  }
  auth.onAuthStateChanged(u => {
    me = u;
    if (!u) { if (entered) location.reload(); show('in'); return; }
    const pw = u.providerData.some(p => p.providerId === 'password') && !u.providerData.some(p => p.providerId === 'google.com');
    if (pw && !u.emailVerified) { $('gWho').textContent = u.email; show('ver'); return; }
    enter(u);
  });
})();
