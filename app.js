import CONFIG from './config.js';
import * as db from './backend.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const toast = m => { const d = document.createElement('div'); d.textContent = m; d.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#16191d;color:#fff;padding:12px 18px;border-radius:6px;z-index:99;font-size:15px;max-width:90vw'; document.body.append(d); setTimeout(() => d.remove(), 2800); };
const when = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

const ST = { left: '나눔 가능', hold: '예약됨', done: '나눔 완료' };
const RS = { new: '새 신청', called: '연락함', done: '수거 완료', cancel: '취소' };
const COL = ['#2b56b8', '#13979a', '#d9534f', '#6a4fb8', '#e08a1e', '#2f7d4f', '#3b4a63'];
const NOTES = ['없음', '조금 있음', '많이 있음'];

let books = [], requests = [], admin = false, loaded = false, stopReq = null, pending = false;
let wish = load('bz_wish', []), mine = load('bz_mine', []);
let view = { q: '', cat: [], grade: [], cond: [], status: ['left', 'hold'], sort: 'new', book: null };
let reqFilter = 'new', applied = false;
const blankRow = () => ({ title: '', cat: CONFIG.cats[0], cond: CONFIG.conds[0], note: '없음' });
let rows = [blankRow()];

$('#logoName').textContent = $('#footName').textContent = CONFIG.name;

/* ---------- 공통 조각 ---------- */
const cover = b => `<div class="cv" style="background:${COL[CONFIG.cats.indexOf(b.cat) % COL.length] || COL[6]}">${b.img && /^data:image\//.test(b.img) ? `<img src="${esc(b.img)}" alt="">` : ''}<span>${esc(b.cat)}</span><div>${esc(b.title)}</div><span>${esc(b.pub)}</span></div>`;
const price = b => { const p = CONFIG.price[b.cond]; return p && p !== '미정' ? esc(p) : '가격 미정'; };
const stBadge = b => `<span class="st ${esc(b.status)}">${ST[b.status] || ''}</span>`;
const admCtl = b => `<div class="adm"><select data-st="${esc(b.id)}" aria-label="나눔 상태">${Object.entries(ST).map(([k, v]) => `<option value="${k}" ${k === b.status ? 'selected' : ''}>${v}</option>`).join('')}</select><button data-edit="${esc(b.id)}">수정</button><button data-del="${esc(b.id)}">삭제</button></div>`;
const opt = (arr, cur) => arr.map(v => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');

$('#catNav').innerHTML = `<a href="#home" data-nav="home">홈</a><a href="#list" data-c="">전체 책</a>` + CONFIG.cats.map(c => `<a href="#list" data-c="${esc(c)}">${esc(c)}</a>`).join('') + `<a href="#apply">나눔 신청</a><a href="#guide">나눔 안내</a>`;

/* ---------- 홈 ---------- */
function home() {
  const left = books.filter(b => b.status === 'left').length;
  const recent = books.slice(0, 10);
  const n = c => books.filter(b => b.cat === c).length, m = Math.max(1, ...CONFIG.cats.map(n));
  return `<div class="home"><nav class="side"><h4>분류별 보기</h4>${CONFIG.cats.map(c => `<a href="#list" data-c="${esc(c)}">${esc(c)} <span class="small">${n(c)}</span></a>`).join('')}<h4>학년별 보기</h4>${CONFIG.grades.map(g => `<a href="#list" data-g="${esc(g)}">${esc(g)}</a>`).join('')}</nav>
  <div><section class="hero"><div class="tx"><span style="font-weight:700;color:#bcd0ff">3학년 선배들이 물려준 책</span><h1>읽던 책이<br>다음 사람에게로</h1><p>바자르에 모인 중고 책을 찾아보고, 다 본 책은 나눔 신청해 주세요. 신청하면 협동조합이 연락드리고 가지러 가요.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn p" href="#list" data-c="" style="display:flex;align-items:center;border-color:#fff">책 둘러보기</a><a class="btn" href="#apply" style="display:flex;align-items:center;background:#fff;color:#1f3f8f;border-color:#fff">내 책 나눔 신청</a></div></div>
  <svg viewBox="0 0 400 300" aria-hidden="true"><rect x="0" y="240" width="400" height="60" fill="#1f3f8f"/>${[['#f6c945', 70, 210], ['#ff7a59', 150, 240], ['#ffffff', 230, 200], ['#13c2b5', 300, 230]].map(([c, x, w]) => `<g transform="translate(${x - 35} ${240 - w})"><rect width="58" height="${w}" rx="4" fill="${c}"/><rect x="8" y="18" width="42" height="6" fill="#00000022"/><rect x="8" y="${w - 30}" width="42" height="6" fill="#00000022"/></g>`).join('')}<g transform="translate(300 60) rotate(14)"><rect width="70" height="18" rx="3" fill="#f6c945"/><rect y="20" width="70" height="18" rx="3" fill="#fff"/></g></svg></section>
  <div class="info"><div><span class="small">나눔 날짜</span><b>${esc(CONFIG.date)}</b></div><div><span class="small">시간</span><b>${esc(CONFIG.time)}</b></div><div><span class="small">장소</span><b>${esc(CONFIG.place)}</b></div><div><span class="small">지금 나눔 가능</span><b style="color:var(--blue)">${left}권</b></div></div>
  <section class="sec"><h2>새로 들어온 책 <a href="#list" data-c="">전체 보기 ›</a></h2>${books.some(b => b.sample) ? '<p class="small" style="margin:-8px 0 12px">지금 보이는 책은 화면 확인용 예시예요.</p>' : ''}${recent.length ? `<div class="grid">${recent.map(b => `<a class="card" href="#book" data-b="${esc(b.id)}">${cover(b)}<b>${esc(b.title)}</b><span class="small">${esc(b.subj)} · ${esc(b.grade)}</span><br>${stBadge(b)}</a>`).join('')}</div>` : '<div class="empty">아직 등록된 책이 없어요. 책이 모이면 여기에 올라와요.</div>'}</section>
  <section class="sec"><h2>분류별 책 수</h2>${CONFIG.cats.map(c => `<div style="display:grid;grid-template-columns:110px minmax(0,1fr) 40px;gap:10px;align-items:center;font-size:14px;margin:6px 0"><span>${esc(c)}</span><span style="height:12px;background:var(--soft);border-radius:6px"><span style="display:block;height:100%;width:${n(c) / m * 100}%;background:var(--blue);border-radius:6px"></span></span><b>${n(c)}</b></div>`).join('')}</section></div></div>`;
}

/* ---------- 목록 ---------- */
function filtered() {
  const q = view.q.trim().toLowerCase();
  const r = books.filter(b => (!q || [b.title, b.subj, b.pub, b.cat, b.memo].join(' ').toLowerCase().includes(q))
    && (!view.cat.length || view.cat.includes(b.cat)) && (!view.grade.length || view.grade.includes(b.grade))
    && (!view.cond.length || view.cond.includes(b.cond)) && (!view.status.length || view.status.includes(b.status)));
  if (view.sort === 'name') r.sort((a, b) => a.title.localeCompare(b.title, 'ko'));
  if (view.sort === 'wish') r.sort((a, b) => wish.includes(b.id) - wish.includes(a.id));
  return r;
}
const chk = (key, vals, lab = v => v) => vals.map(v => `<label><input type="checkbox" data-f="${key}" value="${esc(v)}" ${view[key].includes(v) ? 'checked' : ''}>${esc(lab(v))} <span class="small">(${books.filter(b => (key === 'status' ? b.status : b[key]) === v).length})</span></label>`).join('');

function list(title) {
  const isWish = title === '찜한 책';
  const r = isWish ? books.filter(b => wish.includes(b.id)) : filtered();
  return `<div class="list"><aside class="flt" id="flt">
  <section><h4>결과 내 재검색</h4><input id="q2" value="${esc(view.q)}" placeholder="검색어 입력" style="width:100%;border:1px solid var(--line);border-radius:4px;padding:8px 10px;background:var(--bg)"></section>
  <section><h4>나눔 상태</h4>${chk('status', Object.keys(ST), k => ST[k])}</section>
  <section><h4>분류</h4>${chk('cat', CONFIG.cats)}</section>
  <section><h4>대상 학년</h4>${chk('grade', CONFIG.grades)}</section>
  <section><h4>책 상태</h4>${chk('cond', CONFIG.conds)}</section>
  <section><button class="btn" id="reset" style="width:100%">조건 초기화</button></section></aside>
  <div><div class="bar"><h2>${esc(title || '책 목록')} <span class="small">(${r.length})</span></h2>${isWish ? '' : [['new', '최신순'], ['name', '이름순'], ['wish', '찜한 책 먼저']].map(([k, v]) => `<button data-sort="${k}" class="${view.sort === k ? 'on' : ''}">${v}</button>`).join('')}<button class="btn" id="fltBtn" style="color:var(--ink);font-size:14px">필터</button></div>
  ${r.length ? r.map(b => `<article class="row"><a href="#book" data-b="${esc(b.id)}">${cover(b)}</a><div><h3><a href="#book" data-b="${esc(b.id)}"><em>[${esc(b.cat)}]</em> ${esc(b.title)}</a></h3><div class="small">${esc(b.pub)} · ${esc(b.subj)} · ${esc(b.grade)}</div><div class="price">${price(b)} <small>${esc(b.cond)}</small></div><div>${stBadge(b)} <span class="small">필기 ${esc(b.note)}</span></div><div style="margin-top:6px"><span class="tag">#${esc(b.subj)}</span><span class="tag">#${esc(b.grade)}</span>${b.sample ? '<span class="tag">#예시</span>' : ''}</div>${admCtl(b)}</div>
  <div class="act"><button class="btn ${wish.includes(b.id) ? 't' : 'p'}" data-wish="${esc(b.id)}">${wish.includes(b.id) ? '찜 해제' : '찜하기'}</button><a class="btn" href="#book" data-b="${esc(b.id)}" style="display:flex;align-items:center;justify-content:center">자세히 보기</a></div></article>`).join('') : `<div class="empty">${isWish ? '아직 찜한 책이 없어요.' : '조건에 맞는 책이 없어요.'}</div>`}</div></div>`;
}

/* ---------- 상세 ---------- */
function detail() {
  const b = books.find(x => x.id === view.book);
  if (!b) return '<div class="empty">책을 찾을 수 없어요. <a href="#list" data-c="" style="color:var(--blue)">목록으로</a></div>';
  return `<div class="crumb"><a href="#home">홈</a> › <a href="#list" data-c="${esc(b.cat)}">${esc(b.cat)}</a> › ${esc(b.subj)}</div>
  <div class="det"><div>${cover(b)}</div>
  <div><span class="tag">${esc(b.cat)}</span><span class="tag">${esc(b.grade)}</span><h1>${esc(b.title)}</h1><div class="small">${esc(b.pub)} · ${esc(b.subj)}</div>${admCtl(b)}
  <dl class="kv" style="margin-top:18px"><dt>나눔 가격</dt><dd><span class="big">${price(b)}</span></dd><dt>책 상태</dt><dd>${esc(b.cond)}</dd><dt>필기</dt><dd>${esc(b.note)}</dd><dt>나눔 상태</dt><dd>${stBadge(b)}</dd>${b.memo ? `<dt>메모</dt><dd>${esc(b.memo)}</dd>` : ''}</dl>
  <div class="box">나눔 날짜 <b>${esc(CONFIG.date)}</b> · 장소 <b>${esc(CONFIG.place)}</b><br>찜하기는 이 기기에만 저장되는 관심 목록이에요. 현장에서 먼저 온 사람에게 나눠요.</div></div>
  <aside><div class="small">나눔 상태</div><div>${stBadge(b)}</div><button class="btn ${wish.includes(b.id) ? 't' : 'p'}" data-wish="${esc(b.id)}">${wish.includes(b.id) ? '찜 해제' : '찜하기'}</button><a class="btn" href="#list" style="display:flex;align-items:center;justify-content:center">목록으로</a><a class="btn" href="#apply" style="display:flex;align-items:center;justify-content:center">내 책 나눔 신청</a></aside></div>`;
}

/* ---------- 나눔 신청 ---------- */
function rowsHTML() {
  return rows.map((r, i) => `<div class="brow" data-row="${i}">
  <label class="fm" style="display:grid;gap:4px;font-size:14px;font-weight:600">책 이름<input class="r_title" value="${esc(r.title)}" maxlength="60" placeholder="예: 수능특강 국어" style="border:1px solid var(--line);border-radius:4px;padding:9px 10px;background:var(--bg)"></label>
  <label style="display:grid;gap:4px;font-size:14px;font-weight:600">분류<select class="r_cat" style="border:1px solid var(--line);border-radius:4px;padding:9px 6px;background:var(--bg)">${opt(CONFIG.cats, r.cat)}</select></label>
  <label style="display:grid;gap:4px;font-size:14px;font-weight:600">책 상태<select class="r_cond" style="border:1px solid var(--line);border-radius:4px;padding:9px 6px;background:var(--bg)">${opt(CONFIG.conds, r.cond)}</select></label>
  <label style="display:grid;gap:4px;font-size:14px;font-weight:600">필기<select class="r_note" style="border:1px solid var(--line);border-radius:4px;padding:9px 6px;background:var(--bg)">${opt(NOTES, r.note)}</select></label>
  <button type="button" class="x" data-rmrow="${i}" aria-label="이 책 빼기" ${rows.length === 1 ? 'disabled' : ''}>×</button></div>`).join('');
}
function syncRows() {
  rows = [...document.querySelectorAll('.brow')].map(el => ({ title: el.querySelector('.r_title').value.trim(), cat: el.querySelector('.r_cat').value, cond: el.querySelector('.r_cond').value, note: el.querySelector('.r_note').value }));
}
function apply() {
  if (applied) return `<div class="page"><div class="ok"><b>나눔 신청이 접수됐어요</b><p>협동조합에서 적어 주신 번호로 연락드리고 책을 가지러 갈게요. 고마워요!</p><div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><a class="btn p" href="#mine" style="display:flex;align-items:center">내 신청 보기</a><button class="btn" id="again">다른 책도 신청하기</button></div></div></div>`;
  return `<div class="page"><h1>책 나눔 신청</h1><p class="small" style="margin:0">다 본 책을 적어 주시면 협동조합이 연락드리고 직접 가지러 가요.</p>
  <form id="applyForm" novalidate>
  <div class="card2"><h3>연락처</h3><div class="fm"><div class="two"><label>이름<input id="a_name" maxlength="20" autocomplete="name"></label><label>학년·반 (선택)<input id="a_grade" maxlength="20" placeholder="예: 2학년 3반"></label></div>
  <label>전화번호<input id="a_phone" type="tel" inputmode="numeric" maxlength="13" placeholder="010-0000-0000" autocomplete="tel"></label></div></div>
  <div class="card2"><h3>나눔할 책 <span class="small" id="rowN">${rows.length}권</span></h3><div id="rows">${rowsHTML()}</div>
  <button type="button" class="btn" id="addRow" style="margin-top:10px">+ 책 추가</button></div>
  <div class="card2"><h3>남길 말 (선택)</h3><div class="fm"><textarea id="a_memo" rows="3" maxlength="200" placeholder="연락하기 좋은 시간, 책 있는 곳 등"></textarea></div></div>
  <div class="card2"><label class="agree"><input type="checkbox" id="a_agree"><span><b>개인정보 수집·이용에 동의해요 (필수)</b><br>수집 항목: 이름, 전화번호, 학년·반 / 목적: 나눔 책 수거 연락 / 보관 기간: 바자르가 끝나면 삭제<br>동의하지 않으면 신청할 수 없어요.</span></label>
  <p class="err" id="applyMsg"></p><button class="btn p" id="applyBtn" style="width:100%;font-size:17px">나눔 신청 보내기</button></div>
  </form></div>`;
}
function mineView() {
  return `<div class="page"><h1>내 나눔 신청</h1><p class="small" style="margin:0 0 12px">이 기기에서 보낸 신청만 보여요. 진행 상황은 협동조합이 전화로 알려 드려요. 취소하려면 협동조합에 연락해 주세요.</p>
  ${mine.length ? mine.map(r => `<div class="req"><div class="top"><b>${when(r.at)} 신청</b><span class="small">${esc(r.phone)}</span></div><table><tr><th>책</th><th>상태</th></tr>${r.books.map(b => `<tr><td>${esc(b.title)}</td><td>${esc(b.cond)}</td></tr>`).join('')}</table></div>`).join('') : '<div class="empty">아직 보낸 신청이 없어요. <a href="#apply" style="color:var(--blue)">나눔 신청하기</a></div>'}</div>`;
}

/* ---------- 관리자: 신청 관리 ---------- */
function adminView() {
  if (!admin) return '<div class="empty">관리자만 볼 수 있어요. 오른쪽 위 "관리자"로 로그인해 주세요.</div>';
  const cnt = k => requests.filter(r => k === 'all' || r.status === k).length;
  const r = requests.filter(x => reqFilter === 'all' || x.status === reqFilter);
  return `<h1 style="font-size:clamp(26px,4vw,36px);margin:0">나눔 신청 관리</h1><p class="small" style="margin:4px 0 0">전화번호는 관리자 로그인 상태에서만 보여요. 수거가 끝나면 상태를 바꾸고, 바자르가 끝나면 신청을 지워 주세요.</p>
  <div class="chips">${[['new', '새 신청'], ['called', '연락함'], ['done', '수거 완료'], ['cancel', '취소'], ['all', '전체']].map(([k, v]) => `<button data-rf="${k}" class="${reqFilter === k ? 'on' : ''}">${v} ${cnt(k)}</button>`).join('')}<button data-purge="1" style="margin-left:auto">완료·취소 신청 지우기</button></div>
  ${r.length ? r.map(q => `<div class="req ${esc(q.status)}"><div class="top"><b>${esc(q.name)}</b><span class="small">${esc(q.grade || '학년·반 없음')} · ${when(q.created)} 신청 · 책 ${q.books?.length || 0}권</span></div>
  <div class="ctl" style="margin:8px 0"><a class="tel" href="tel:${esc(q.phone)}">${esc(q.phone)}</a><button data-copy="${esc(q.phone)}">번호 복사</button>
  <select data-rs="${esc(q.id)}" aria-label="신청 상태">${Object.entries(RS).map(([k, v]) => `<option value="${k}" ${k === q.status ? 'selected' : ''}>${v}</option>`).join('')}</select><button data-rdel="${esc(q.id)}">삭제</button></div>
  <table><tr><th>책 이름</th><th>분류</th><th>상태</th><th>필기</th><th></th></tr>${(q.books || []).map((b, i) => `<tr><td>${esc(b.title)}</td><td>${esc(b.cat)}</td><td>${esc(b.cond)}</td><td>${esc(b.note)}</td><td><button data-tobook="${esc(q.id)}" data-i="${i}">책으로 등록</button></td></tr>`).join('')}</table>
  ${q.memo ? `<div class="box">신청자 메모: ${esc(q.memo)}</div>` : ''}
  <textarea data-amemo="${esc(q.id)}" rows="2" maxlength="200" placeholder="관리자 메모 (예: 12/16 점심에 수거 약속)">${esc(q.adminMemo || '')}</textarea></div>`).join('') : '<div class="empty">해당하는 신청이 없어요.</div>'}`;
}

/* ---------- 안내 ---------- */
function guide() {
  const steps = [['책 찾기', '검색창이나 분류 메뉴로 필요한 책을 찾아요.'], ['찜해 두기', '마음에 드는 책을 찜하면 이 폰에서 다시 볼 수 있어요.'], ['바자르 방문', `${CONFIG.date} · ${CONFIG.place}에서 책을 직접 확인해요.`], ['내 책 나누기', '"책 나눔 신청"에 전화번호와 책 상태를 적으면 협동조합이 연락하고 가지러 가요.']];
  return `<h1 style="font-size:clamp(28px,4vw,40px);margin:0 0 6px">나눔 안내</h1><p class="small" style="margin:0 0 20px">바자르(BAZAR)는 협동조합이 학생 중고 물품을 모아 다시 나누는 사업이에요.</p>
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">${steps.map((s, i) => `<div style="border:1px solid var(--line);border-top:4px solid var(--blue);border-radius:6px;padding:16px"><b style="color:var(--blue)">${i + 1}단계</b><h3 style="margin:4px 0">${s[0]}</h3><p style="margin:0;font-size:15px">${esc(s[1])}</p></div>`).join('')}</div>
  <h2 style="margin-top:32px">책 상태별 가격</h2><table style="border-collapse:collapse;width:100%;max-width:520px">${CONFIG.conds.map(c => `<tr><td style="padding:10px;border-bottom:1px solid var(--line)">${esc(c)}</td><td style="padding:10px;border-bottom:1px solid var(--line);font-weight:700">${esc(CONFIG.price[c] || '미정')}</td></tr>`).join('')}</table>
  <p class="small">가격이 정해지면 여기에 올라와요.</p>`;
}

/* ---------- 그리기 ---------- */
function render() {
  pending = false;
  const h = location.hash.slice(1) || 'home';
  document.querySelectorAll('#catNav a').forEach(a => a.classList.toggle('on',
    (h === 'home' && a.dataset.nav === 'home') || (h === 'list' && a.dataset.c !== undefined && (a.dataset.c === '' ? !view.cat.length : view.cat.length === 1 && view.cat[0] === a.dataset.c)) || ((h === 'guide' || h === 'apply') && a.getAttribute('href') === '#' + h)));
  $('#app').innerHTML = !loaded && ['home', 'list', 'book', 'wish'].includes(h) ? '<p class="small">책 목록 불러오는 중…</p>'
    : h === 'list' ? list() : h === 'wish' ? list('찜한 책') : h === 'book' ? detail() : h === 'guide' ? guide()
    : h === 'apply' ? apply() : h === 'mine' ? mineView() : h === 'admin' ? adminView() : home();
  $('#wishN').textContent = wish.length;
  document.body.classList.toggle('admin', admin);
  $('#adminBtn').textContent = admin ? '관리자 나가기' : '관리자';
  const nn = requests.filter(r => r.status === 'new').length;
  $('#newN').textContent = nn ? `(새 ${nn})` : '';
}
// 데이터가 바뀌었을 때: 입력 중이면 끝날 때까지 기다렸다가 다시 그림
function refresh() {
  const h = location.hash.slice(1);
  const a = document.activeElement;
  if (h === 'apply' || (a && $('#app').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName))) { pending = true; return; }
  render();
}
document.addEventListener('focusout', () => setTimeout(() => { if (pending && location.hash !== '#apply') refresh(); }, 50));

/* ---------- 클릭 ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-c],[data-g],[data-b],[data-wish],[data-sort],[data-edit],[data-del],[data-close],[data-rf],[data-copy],[data-rdel],[data-tobook],[data-purge],[data-rmrow],#reset,#fltBtn,#addBook,#clearSample,#adminBtn,#addRow,#again');
  if (!t) return;
  if (t.dataset.c !== undefined) { view = { ...view, q: '', cat: t.dataset.c ? [t.dataset.c] : [], grade: [], cond: [] }; $('#q').value = ''; if (location.hash === '#list') render(); }
  if (t.dataset.g !== undefined) { view = { ...view, q: '', cat: [], grade: [t.dataset.g], cond: [] }; if (location.hash === '#list') render(); }
  if (t.dataset.b) { view.book = t.dataset.b; if (location.hash === '#book') render(); }
  if (t.dataset.wish) { e.preventDefault(); const id = t.dataset.wish; wish = wish.includes(id) ? wish.filter(x => x !== id) : [...wish, id]; save('bz_wish', wish); render(); }
  if (t.dataset.sort) { view.sort = t.dataset.sort; render(); }
  if (t.id === 'reset') { view = { ...view, q: '', cat: [], grade: [], cond: [], status: ['left', 'hold'] }; render(); }
  if (t.id === 'fltBtn') $('#flt').classList.toggle('open');
  if (t.dataset.close) t.closest('dialog').close();
  if (t.id === 'adminBtn') {
    if (admin) { await db.logout(); if (location.hash === '#admin') location.hash = 'home'; }
    else { $('#pw').value = ''; $('#pwMsg').textContent = ''; $('#emailRow').classList.toggle('hide', db.state.mode !== 'firebase'); $('#dlgLogin').showModal(); }
  }
  if (t.id === 'addBook') openBook();
  if (t.dataset.edit) openBook(t.dataset.edit);
  if (t.dataset.del) {
    if (t.dataset.sure) { try { await db.deleteBook(t.dataset.del); toast('삭제했어요.'); if (location.hash === '#book') location.hash = 'list'; } catch (err) { toast('삭제 실패: ' + err.message); } }
    else { t.dataset.sure = '1'; t.textContent = '한 번 더 누르면 삭제'; t.style.color = 'var(--red)'; }
  }
  if (t.id === 'clearSample') { const s = books.filter(b => b.sample); for (const b of s) await db.deleteBook(b.id); toast(s.length ? '예시 책을 지웠어요.' : '지울 예시 책이 없어요.'); }
  if (t.id === 'addRow') { syncRows(); if (rows.length >= 20) return toast('한 번에 20권까지 신청할 수 있어요.'); rows.push(blankRow()); $('#rows').innerHTML = rowsHTML(); $('#rowN').textContent = rows.length + '권'; document.querySelector('.brow:last-child .r_title').focus(); }
  if (t.dataset.rmrow) { syncRows(); rows.splice(+t.dataset.rmrow, 1); $('#rows').innerHTML = rowsHTML(); $('#rowN').textContent = rows.length + '권'; }
  if (t.id === 'again') { applied = false; rows = [blankRow()]; render(); }
  if (t.dataset.rf) { reqFilter = t.dataset.rf; render(); }
  if (t.dataset.copy) { try { await navigator.clipboard.writeText(t.dataset.copy); toast('번호를 복사했어요.'); } catch (err) { toast('복사가 안 돼요. 번호를 길게 눌러 복사해 주세요.'); } }
  if (t.dataset.rdel) {
    if (t.dataset.sure) { try { await db.deleteRequest(t.dataset.rdel); toast('신청을 지웠어요.'); } catch (err) { toast('삭제 실패: ' + err.message); } }
    else { t.dataset.sure = '1'; t.textContent = '한 번 더 누르면 삭제'; t.style.color = 'var(--red)'; }
  }
  if (t.dataset.purge) {
    const old = requests.filter(r => r.status === 'done' || r.status === 'cancel');
    if (!old.length) return toast('지울 신청이 없어요.');
    if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = `${old.length}건 지우기 — 한 번 더 누르기`; t.style.color = 'var(--red)'; return; }
    for (const r of old) await db.deleteRequest(r.id); toast(`${old.length}건을 지웠어요.`);
  }
  if (t.dataset.tobook) { const q = requests.find(r => r.id === t.dataset.tobook); const b = q && q.books[+t.dataset.i]; if (b) openBook(null, { title: b.title, cat: b.cat, cond: b.cond, note: b.note }); }
});

/* ---------- 입력 변화 ---------- */
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.f) { const k = t.dataset.f; view[k] = t.checked ? [...view[k], t.value] : view[k].filter(v => v !== t.value); render(); }
  if (t.dataset.st) { try { await db.updateBook(t.dataset.st, { status: t.value }); } catch (err) { toast('저장 실패: ' + err.message); } }
  if (t.dataset.rs) { try { await db.updateRequest(t.dataset.rs, { status: t.value }); } catch (err) { toast('저장 실패: ' + err.message); } }
  if (t.dataset.amemo !== undefined) { try { await db.updateRequest(t.dataset.amemo, { adminMemo: t.value.slice(0, 200) }); toast('메모를 저장했어요.'); } catch (err) { toast('저장 실패: ' + err.message); } }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'q2') { view.q = t.value; clearTimeout(window._t); window._t = setTimeout(() => { render(); const i = $('#q2'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); }
  if (t.id === 'a_phone') { const d = t.value.replace(/\D/g, '').slice(0, 11); t.value = d.length < 4 ? d : d.length < 8 ? `${d.slice(0, 3)}-${d.slice(3)}` : `${d.slice(0, 3)}-${d.slice(3, d.length - 4)}-${d.slice(-4)}`; }
});
$('#schForm').addEventListener('submit', e => { e.preventDefault(); view = { ...view, q: $('#q').value, cat: [], grade: [], cond: [] }; if (location.hash === '#list') render(); else location.hash = 'list'; });

/* ---------- 신청 보내기 ---------- */
document.addEventListener('submit', async e => {
  if (e.target.id !== 'applyForm') return;
  e.preventDefault(); syncRows();
  const msg = $('#applyMsg'), btn = $('#applyBtn');
  const name = $('#a_name').value.trim(), phone = $('#a_phone').value.trim(), grade = $('#a_grade').value.trim(), memo = $('#a_memo').value.trim();
  const bks = rows.filter(r => r.title);
  const fail = m => { msg.textContent = m; };
  if (!name) return fail('이름을 적어 주세요.');
  if (!/^01[016789]-\d{3,4}-\d{4}$/.test(phone)) return fail('전화번호를 010-0000-0000 형식으로 적어 주세요.');
  if (!bks.length) return fail('나눔할 책을 한 권 이상 적어 주세요.');
  if (rows.some(r => !r.title)) return fail('책 이름이 빈 줄이 있어요. 적거나 × 로 빼 주세요.');
  if (!$('#a_agree').checked) return fail('개인정보 수집·이용에 동의해야 신청할 수 있어요.');
  const last = load('bz_last_apply', 0), wait = Math.ceil((last + CONFIG.applyCooldown * 1000 - Date.now()) / 1000);
  if (wait > 0) return fail(`방금 신청을 보냈어요. ${wait}초 뒤에 다시 보낼 수 있어요.`);
  btn.disabled = true; btn.textContent = '보내는 중…'; msg.textContent = '';
  try {
    await db.addRequest({ name, phone, grade, memo, agree: true, books: bks });
    save('bz_last_apply', Date.now());
    mine = [{ at: Date.now(), phone: phone.replace(/-(\d{3,4})-/, '-****-'), books: bks.map(b => ({ title: b.title, cond: b.cond })) }, ...mine].slice(0, 20);
    save('bz_mine', mine);
    applied = true; rows = [blankRow()]; render(); scrollTo(0, 0);
  } catch (err) {
    btn.disabled = false; btn.textContent = '나눔 신청 보내기';
    fail('보내지 못했어요. 잠시 뒤 다시 시도해 주세요. (' + (err.code || err.message) + ')');
  }
});

/* ---------- 관리자 로그인 ---------- */
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault(); $('#pwMsg').textContent = '';
  try { await db.login($('#email').value.trim(), $('#pw').value); $('#dlgLogin').close(); toast('관리자로 들어왔어요.'); }
  catch (err) { $('#pwMsg').textContent = err.message; }
});

/* ---------- 책 등록·수정 ---------- */
const fill = (sel, arr) => { $(sel).innerHTML = opt(arr); };
fill('#f_cat', CONFIG.cats); fill('#f_grade', CONFIG.grades); fill('#f_cond', CONFIG.conds);
let editing = null;
function openBook(id, pre) {
  editing = id ? books.find(b => b.id === id) : null;
  const b = editing || pre || {};
  $('#bookTitle').textContent = editing ? '책 수정' : '책 등록'; $('#bookMsg').textContent = '';
  $('#f_title').value = b.title || ''; $('#f_subj').value = b.subj || ''; $('#f_pub').value = b.pub || ''; $('#f_memo').value = b.memo || '';
  $('#f_cat').value = b.cat || CONFIG.cats[0]; $('#f_grade').value = b.grade || CONFIG.grades[0]; $('#f_cond').value = b.cond || CONFIG.conds[0]; $('#f_note').value = b.note || '없음'; $('#f_img').value = '';
  $('#dlgBook').showModal();
}
const shrink = f => new Promise(res => {
  if (!f) return res('');
  const img = new Image();
  img.onload = () => { const s = Math.min(1, 360 / img.width), c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.72)); };
  img.onerror = () => res(''); img.src = URL.createObjectURL(f);
});
$('#bookForm').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('#bookSave'); btn.disabled = true;
  try {
    const img = await shrink($('#f_img').files[0]);
    const d = { title: $('#f_title').value.trim(), cat: $('#f_cat').value, subj: $('#f_subj').value.trim() || '기타', pub: $('#f_pub').value.trim() || '출판사 모름', grade: $('#f_grade').value, cond: $('#f_cond').value, note: $('#f_note').value, memo: $('#f_memo').value.trim() };
    if (!d.title) throw new Error('책 이름을 적어 주세요.');
    if (img) d.img = img;
    if (editing) await db.updateBook(editing.id, d);
    else await db.addBook({ ...d, img: d.img || '', status: 'left', sample: false });
    $('#dlgBook').close(); toast(editing ? '수정했어요.' : '책을 등록했어요. 모두에게 보여요.');
  } catch (err) { $('#bookMsg').textContent = err.message; }
  btn.disabled = false;
});

/* ---------- 시작 ---------- */
window.addEventListener('hashchange', () => { if (location.hash === '#apply') applied = false; render(); scrollTo(0, 0); });
(async () => {
  await db.init();
  const live = db.state.mode === 'firebase';
  $('#modeTag').textContent = live ? 'Firebase 연결됨' : '테스트 모드: 이 기기에만 저장';
  $('#modeTag').classList.toggle('live', live);
  $('#modeFoot').textContent = db.state.error || (live ? '' : '테스트 모드로 실행 중이에요. config.js에 Firebase 정보를 넣으면 모두가 같은 목록을 봐요.');
  db.watchBooks(list => { books = list; loaded = true; refresh(); }, err => { loaded = true; toast('책 목록을 못 불러왔어요: ' + err.code); refresh(); });
  db.onAuth(isAdm => {
    admin = isAdm;
    if (stopReq) { stopReq(); stopReq = null; requests = []; }
    if (admin) stopReq = db.watchRequests(list => { requests = list; refresh(); }, err => toast('신청 목록을 못 불러왔어요: ' + err.code + ' (보안 규칙의 관리자 이메일 확인)'));
    render();
  });
  render();
})();
