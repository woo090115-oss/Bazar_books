// 데이터 저장소: Firebase(Firestore + Authentication) 또는 테스트 모드(localStorage)
import CONFIG from './config.js';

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
    ['수학 개념서 (예시)', 0, '수학', 0, 0, '없음', 'left'],
    ['수능특강 국어 (예시)', 1, '국어', 2, 1, '조금 있음', 'left'],
    ['영어 독해 문제집 (예시)', 0, '영어', 1, 2, '많이 있음', 'hold'],
    ['통합사회 교과서 (예시)', 2, '사회', 0, 1, '조금 있음', 'left'],
    ['장편소설 (예시)', 3, '문학', 3, 0, '없음', 'done'],
    ['English Novel (예시)', 5, '영어', 3, 0, '없음', 'left']
  ].map((b, i) => ({ id: 's' + i, title: b[0], cat: C.cats[b[1]], subj: b[2], pub: '예시출판', grade: C.grades[b[3]],
    cond: C.conds[b[4]], note: b[5], status: b[6], memo: '', img: '', created: Date.now() - i * 36e5, sample: true }));
}

/* ---------- 테스트 모드 저장소 ---------- */
const T = { subs: { books: new Set(), requests: new Set() }, auth: new Set() };
const M = {};
const tGet = k => M[k] || (M[k] = load('bz_t_' + k, []));
const tSet = (k, v) => { M[k] = v; save('bz_t_' + k, v); T.subs[k].forEach(cb => cb(v)); };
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
function seed() { if (load('bz_t_books', null) === null) { M.books = sampleBooks(); save('bz_t_books', M.books); } }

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

/* ---------- 관리자 로그인 ---------- */
export function onAuth(cb) {
  if (!fb) { cb(tAdmin()); T.auth.add(cb); return; }
  fb.au.onAuthStateChanged(fb.auth, u => cb(!!u && isAdminEmail(u.email), u));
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
