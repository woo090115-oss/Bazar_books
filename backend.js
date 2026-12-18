// 데이터 저장소: Firebase(Firestore + Authentication) 또는 테스트 모드(localStorage)
import CONFIG from './config.js?v=25';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
export const state = { mode: 'test', error: '' };
let fb = null;

const load = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
const ms = t => (t && t.toMillis) ? t.toMillis() : (typeof t === 'number' ? t : Date.now());
const isAdminEmail = e => !!e && CONFIG.adminEmails.map(x => x.toLowerCase()).includes(e.toLowerCase());

/* ---------- 테스트 모드용 예시 책 (실제 책 아님) ---------- */
function sampleBooks() {
  const C = CONFIG;
  return [
    ['수학 개념서 (예시)', '수학', '문제집', 0, 0, '없음', 'left'],
    ['국어 문학 문제집 (예시)', '국어', '문제집', 2, 1, '조금 있음', 'left'],
    ['영어 독해 문제집 (예시)', '영어', '문제집', 1, 2, '많이 있음', 'hold'],
    ['통합과학 교과서 (예시)', '통합과학', '교과서', 0, 1, '조금 있음', 'left'],
    ['한국사 개념서 (예시)', '한국사', '참고서', 0, 0, '없음', 'left'],
    ['장편소설 (예시)', '일반 도서', '소설', 3, 0, '없음', 'done'],
    ['역사 교양서 (예시)', '일반 도서', '역사', 3, 0, '없음', 'left']
  ].map((b, i) => ({ id: 's' + i, title: b[0], cat: b[1], sub: '', subj: b[2], 
    cond: C.conds[b[4]], note: b[5], qty: i % 3 + 1, status: b[6], memo: '', img: '', created: Date.now() - i * 36e5, sample: true }));
}

/* ---------- 테스트 모드 저장소 ---------- */
const T = { subs: { books: new Set(), requests: new Set(), resv: new Set(), meta: new Set(), qna: new Set(), wishcnt: new Set() }, auth: new Set() };
const M = {};
const tGet = k => M[k] || (M[k] = load('bz_t3_' + k, k === 'meta' ? { open: false, cap: CONFIG.resv.defaultCap } : k === 'wishcnt' ? {} : []));
const tSet = (k, v) => { M[k] = v; save('bz_t3_' + k, v); T.subs[k].forEach(cb => cb(v)); };
const tAdmin = () => { try { return sessionStorage.getItem('bz_t_admin') === '1'; } catch (e) { return false; } };

export async function init() {
  const c = CONFIG.firebase || {};
  if (!c.apiKey || !c.projectId) { state.mode = 'test'; seed(); return; }
  try {
    const [app, fs, au] = await Promise.all([
      import(SDK + 'firebase-app.js'), import(SDK + 'firebase-firestore.js'), import(SDK + 'firebase-auth.js')]);
    const a = app.initializeApp(c);
    fb = { fs, au, db: fs.getFirestore(a), auth: au.getAuth(a) };
    state.mode = 'firebase';
  } catch (e) {
    state.mode = 'test'; state.error = 'Firebase 연결 실패: ' + (e.message || e); seed();
  }
}
function seed() { if (load('bz_t3_books', null) === null) { M.books = sampleBooks(); save('bz_t3_books', M.books); } }

/* ---------- 책 (누구나 읽기, 관리자만 쓰기) ---------- */
export function watchBooks(cb, onErr) {
  if (!fb) { cb(tGet('books')); T.subs.books.add(cb); return () => T.subs.books.delete(cb); }
  const { fs, db } = fb;
  return fs.onSnapshot(fs.query(fs.collection(db, 'bz_books'), fs.orderBy('created', 'desc')),
    s => cb(s.docs.map(d => { const x = d.data({ serverTimestamps: 'estimate' }); return { ...x, id: d.id, created: ms(x.created) }; })),
    e => onErr && onErr(e));
}
export async function addBook(d) {
  if (!fb) { tSet('books', [{ ...d, id: 'b' + Date.now(), created: Date.now() }, ...tGet('books')]); return; }
  await fb.fs.addDoc(fb.fs.collection(fb.db, 'bz_books'), { ...d, created: fb.fs.serverTimestamp() });
}
export async function updateBook(id, d) {
  if (!fb) { tSet('books', tGet('books').map(b => b.id === id ? { ...b, ...d } : b)); return; }
  await fb.fs.updateDoc(fb.fs.doc(fb.db, 'bz_books', id), d);
}
export async function deleteBook(id) {
  if (!fb) { tSet('books', tGet('books').filter(b => b.id !== id)); return; }
  await fb.fs.deleteDoc(fb.fs.doc(fb.db, 'bz_books', id));
}

/* ---------- 나눔 신청 (누구나 보내기, 관리자만 읽기) ---------- */
export async function addRequest(d) {
  const r = { ...d, status: 'new' };
  if (!fb) { tSet('requests', [{ ...r, id: 'r' + Date.now(), created: Date.now() }, ...tGet('requests')]); return; }
  await fb.fs.addDoc(fb.fs.collection(fb.db, 'bz_requests'), { ...r, created: fb.fs.serverTimestamp() });
}
export function watchRequests(cb, onErr) {
  if (!fb) { cb(tGet('requests')); T.subs.requests.add(cb); return () => T.subs.requests.delete(cb); }
  const { fs, db } = fb;
  return fs.onSnapshot(fs.query(fs.collection(db, 'bz_requests'), fs.orderBy('created', 'desc')),
    s => cb(s.docs.map(d => { const x = d.data({ serverTimestamps: 'estimate' }); return { ...x, id: d.id, created: ms(x.created) }; })),
    e => onErr && onErr(e));
}
export async function updateRequest(id, d) {
  if (!fb) { tSet('requests', tGet('requests').map(r => r.id === id ? { ...r, ...d } : r)); return; }
  await fb.fs.updateDoc(fb.fs.doc(fb.db, 'bz_requests', id), d);
}
export async function deleteRequest(id) {
  if (!fb) { tSet('requests', tGet('requests').filter(r => r.id !== id)); return; }
  await fb.fs.deleteDoc(fb.fs.doc(fb.db, 'bz_requests', id));
}

/* ---------- 찜 수 (누구나 읽기, 1씩 올리고 내리기만 가능) ----------
   bz_wishcnt/{책id} : { n } */
export function watchWish(cb, onErr) {
  if (!fb) { cb(tGet('wishcnt')); T.subs.wishcnt.add(cb); return; }
  const { fs, db } = fb;
  fs.onSnapshot(fs.collection(db, 'bz_wishcnt'), s => { const o = {}; s.docs.forEach(d => { o[d.id] = Math.max(0, d.data().n || 0); }); cb(o); }, e => onErr && onErr(e));
}
export async function changeWish(id, delta) {
  if (!fb) { const o = { ...tGet('wishcnt') }; o[id] = Math.max(0, (o[id] || 0) + delta); tSet('wishcnt', o); return; }
  await fb.fs.setDoc(fb.fs.doc(fb.db, 'bz_wishcnt', id), { n: fb.fs.increment(delta) }, { merge: true });
}

/* ---------- 책 문의 (누구나 읽기·쓰기, 답변·삭제는 관리자만) ----------
   bz_qna/{id} : { bookId, name, text, created, answer?, answeredAt? } */
export function watchQna(cb, onErr) {
  if (!fb) { cb(tGet('qna')); T.subs.qna.add(cb); return () => T.subs.qna.delete(cb); }
  const { fs, db } = fb;
  return fs.onSnapshot(fs.query(fs.collection(db, 'bz_qna'), fs.orderBy('created', 'asc')),
    s => cb(s.docs.map(d => { const x = d.data({ serverTimestamps: 'estimate' }); return { ...x, id: d.id, created: ms(x.created), answeredAt: x.answeredAt ? ms(x.answeredAt) : 0 }; })),
    e => onErr && onErr(e));
}
export async function addQna(d) {
  if (!fb) { tSet('qna', [...tGet('qna'), { ...d, id: 'q' + Date.now(), created: Date.now() }]); return; }
  await fb.fs.addDoc(fb.fs.collection(fb.db, 'bz_qna'), { ...d, created: fb.fs.serverTimestamp() });
}
export async function answerQna(id, answer) {
  if (!fb) { tSet('qna', tGet('qna').map(q => q.id === id ? { ...q, answer, answeredAt: answer ? Date.now() : 0 } : q)); return; }
  await fb.fs.updateDoc(fb.fs.doc(fb.db, 'bz_qna', id), { answer, answeredAt: answer ? fb.fs.serverTimestamp() : null });
}
export async function deleteQna(id) {
  if (!fb) { tSet('qna', tGet('qna').filter(q => q.id !== id)); return; }
  await fb.fs.deleteDoc(fb.fs.doc(fb.db, 'bz_qna', id));
}

/* ---------- 관리자 로그인 ---------- */
export function onAuth(cb) {
  if (!fb) { cb(tAdmin()); T.auth.add(cb); return; }
  // 학생은 이름 없는 익명 로그인으로 들어가요(예약 본인 취소용). 막혀 있어도 사이트는 그대로 동작해요.
  fb.au.onAuthStateChanged(fb.auth, u => { if (!u && fb.au.signInAnonymously) fb.au.signInAnonymously(fb.auth).catch(() => {}); cb(!!u && isAdminEmail(u.email), u); });
}
export async function login(email, pw) {
  if (!fb) {
    if (pw !== CONFIG.testPassword) throw new Error('비밀번호가 달라요.');
    try { sessionStorage.setItem('bz_t_admin', '1'); } catch (e) {}
    T.auth.forEach(cb => cb(true)); return;
  }
  if (!isAdminEmail(email)) throw new Error('관리자 이메일이 아니에요.');
  try { await fb.au.signInWithEmailAndPassword(fb.auth, email, pw); }
  catch (e) { throw new Error('로그인 실패: 이메일 또는 비밀번호를 확인해 주세요.'); }
}
export async function logout() {
  if (!fb) { try { sessionStorage.removeItem('bz_t_admin'); } catch (e) {} T.auth.forEach(cb => cb(false)); return; }
  await fb.au.signOut(fb.auth);
}

/* ---------- 바자르 입장 예약 ----------
   bz_meta/main : { open, cap }  — 관리자만 수정
   bz_slots/{세션id} : { n, last } — 세션별 예약 수 (정원 확인용)
   bz_resv/{id} : { name, session, status, created } — 이름은 누구나 읽음(화면엔 가운데를 가림) */
export function watchMeta(cb) {
  if (!fb) { cb(tGet('meta')); T.subs.meta.add(cb); return; }
  fb.fs.onSnapshot(fb.fs.doc(fb.db, 'bz_meta', 'main'),
    d => cb(d.exists() ? d.data() : { open: false, cap: CONFIG.resv.defaultCap }),
    () => cb({ open: false, cap: CONFIG.resv.defaultCap }));
}
export async function setMeta(d) {
  if (!fb) { tSet('meta', { ...tGet('meta'), ...d }); return; }
  await fb.fs.setDoc(fb.fs.doc(fb.db, 'bz_meta', 'main'), d, { merge: true });
}
export function watchResv(cb, onErr) {
  if (!fb) { cb(tGet('resv')); T.subs.resv.add(cb); return; }
  const { fs, db } = fb;
  fs.onSnapshot(fs.query(fs.collection(db, 'bz_resv'), fs.orderBy('created', 'asc')),
    s => cb(s.docs.map(d => { const x = d.data({ serverTimestamps: 'estimate' }); return { ...x, id: d.id, created: ms(x.created) }; })),
    e => onErr && onErr(e));
}
// 예약하기. admin이면 정원을 넘겨도 됨(현장 추가). 성공하면 예약 id를 돌려줌
export async function reserve(name, sid, cap, admin) {
  if (!fb) {
    const all = tGet('resv'), n = all.filter(r => r.session === sid).length;
    if (!admin && n >= cap) throw new Error('FULL');
    const id = 'v' + Date.now();
    tSet('resv', [...all, { id, name, session: sid, status: 'ok', created: Date.now() }]);
    return id;
  }
  const { fs, db } = fb;
  if (!admin && !fb.auth.currentUser && fb.au.signInAnonymously) { try { await fb.au.signInAnonymously(fb.auth); } catch (e) {} }
  const uid = !admin && fb.auth.currentUser ? fb.auth.currentUser.uid : '';
  return fs.runTransaction(db, async tx => {
    const sref = fs.doc(db, 'bz_slots', sid), snap = await tx.get(sref);
    const n = snap.exists() ? snap.data().n : 0;
    if (!admin && n >= cap) throw new Error('FULL');
    const rref = fs.doc(fs.collection(db, 'bz_resv'));
    tx.set(sref, { n: n + 1, last: rref.id });
    tx.set(rref, { name, session: sid, status: 'ok', created: fs.serverTimestamp(), ...(uid ? { uid } : {}) });
    return rref.id;
  });
}
export async function updateResv(id, d) {
  if (!fb) { tSet('resv', tGet('resv').map(r => r.id === id ? { ...r, ...d } : r)); return; }
  await fb.fs.updateDoc(fb.fs.doc(fb.db, 'bz_resv', id), d);
}
// 예약자 본인 취소 — 자리 수도 하나 줄임 (예약할 때 로그인해 둔 같은 기기에서만 됨)
export async function cancelResv(r) {
  if (!fb) { tSet('resv', tGet('resv').filter(x => x.id !== r.id)); return; }
  const { fs, db } = fb;
  await fs.runTransaction(db, async tx => {
    const sref = fs.doc(db, 'bz_slots', r.session), snap = await tx.get(sref);
    if (snap.exists() && snap.data().n > 0) tx.update(sref, { n: snap.data().n - 1, cx: r.id });
    tx.delete(fs.doc(db, 'bz_resv', r.id));
  });
}
// 반려(삭제) — 자리 수도 하나 줄임
export async function rejectResv(r) {
  if (!fb) { tSet('resv', tGet('resv').filter(x => x.id !== r.id)); return; }
  const { fs, db } = fb;
  await fs.runTransaction(db, async tx => {
    const sref = fs.doc(db, 'bz_slots', r.session), snap = await tx.get(sref);
    if (snap.exists()) tx.update(sref, { n: Math.max(0, snap.data().n - 1) });
    tx.delete(fs.doc(db, 'bz_resv', r.id));
  });
}
export async function resetResv(list, sessionIds) {
  if (!fb) { tSet('resv', []); return; }
  const { fs, db } = fb, b = fs.writeBatch(db);
  list.forEach(r => b.delete(fs.doc(db, 'bz_resv', r.id)));
  sessionIds.forEach(id => b.delete(fs.doc(db, 'bz_slots', id)));
  await b.commit();
}
