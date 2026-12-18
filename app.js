import CONFIG from './config.js?v=25';
import * as db from './backend.js?v=25';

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
const qty = b => Math.max(1, Math.min(99, parseInt(b.qty, 10) || 1));
const sumQ = l => l.reduce((n, b) => n + qty(b), 0);

let loadedResv = false;
let books = [], requests = [], resv = [], qna = [], wcnt = {}, meta = { open: false, cap: CONFIG.resv.defaultCap }, adminTab = 'req', admin = false, loaded = false, stopReq = null, pending = false;
let wish = load('bz_wish', []), mine = load('bz_mine', []);
let view = { q: '', cat: [], sub: [], cond: [], status: ['left', 'hold'], sort: 'new', book: null };
const SUBS = CONFIG.subs || {};
const catLabel = b => esc(b.cat) + (b.sub ? ' › ' + esc(b.sub) : '');
let reqFilter = 'new', applied = false, regSrc = null, fieldSid = '', fieldQ = '', fieldBq = '';
const firstCat = () => { const c = CONFIG.cats[0]; return { cat: c, sub: (SUBS[c] || [''])[0] }; };
const blankRow = () => ({ title: '', ...firstCat(), cond: CONFIG.conds[0], note: '없음', qty: 1, desc: '', how: '', img: '' });
const INP = 'border:1px solid var(--line);border-radius:4px;padding:9px 10px;background:var(--bg);color:var(--ink);width:100%;box-sizing:border-box;font:inherit';
const MAX_ROWS = 5; // 책마다 사진이 붙어서 한 번에 5종까지 (Firestore 문서 1MB 한도)
let rows = [blankRow()];

$('#logoName').textContent = $('#footName').textContent = CONFIG.name;

/* ---------- 공통 조각 ---------- */
const wn = b => wcnt[b.id] || 0;
const heart = b => { const on = wish.includes(b.id); return `<i class="hrt ${on ? 'on' : ''}" title="찜 ${wn(b)}개">${on ? '♥' : '♡'} ${wn(b)}</i>`; };
const cover = b => `<div class="cv" style="background:${COL[CONFIG.cats.indexOf(b.cat) % COL.length] || COL[6]}">${b.img && /^data:image\//.test(b.img) ? `<img src="${esc(b.img)}" alt="">` : ''}<span>${catLabel(b)}</span><div>${esc(b.title)}</div>${heart(b)}</div>`;
const condPrice = c => { const p = (meta.price && meta.price[c]) || CONFIG.price[c]; return p && p !== '미정' ? p : ''; };
/* 일괄 할인: '500원', '1,000원'처럼 숫자+원인 가격만 깎고, '무료'·'가격 미정' 같은 글자는 그대로 둠. 10원 단위로 반올림 */
const discPct = () => { const d = Number(meta.disc); return d >= 1 && d <= 99 ? Math.round(d) : 0; };
const discTxt = p => {
  const d = discPct(); if (!d || !/\d/.test(p)) return esc(p);
  const now = String(p).replace(/\d[\d,]*/g, m => { const n = parseInt(m.replace(/,/g, ''), 10); return (Math.round(n * (100 - d) / 100 / 10) * 10).toLocaleString('ko-KR'); });
  return `<s class="was">${esc(p)}</s> ${esc(now)} <small class="dcb">${d}% 할인</small>`;
};
const price = b => {
  const p = (b.price || '').trim() || condPrice(b.cond), txt = p ? discTxt(p) : '가격 미정';
  if (!meta.hidePrice) return txt;
  return admin ? `${txt} <small class="hidn">학생에겐 숨김</small>` : '가격 비공개';
};
const stBadge = b => `<span class="st ${esc(b.status)}">${ST[b.status] || ''}</span>`;
const admCtl = b => `<div class="adm"><select data-st="${esc(b.id)}" aria-label="나눔 상태">${Object.entries(ST).map(([k, v]) => `<option value="${k}" ${k === b.status ? 'selected' : ''}>${v}</option>`).join('')}</select><button data-edit="${esc(b.id)}">수정</button><button data-del="${esc(b.id)}">삭제</button></div>`;
const opt = (arr, cur) => arr.map(v => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');

$('#catNav').innerHTML = `<a href="#home" data-nav="home">홈</a><a href="#apply">나눔 신청</a><a href="#resv">입장 예약</a><a href="#list" data-c="">전체 책</a>` + CONFIG.cats.map(c => `<a href="#list" data-c="${esc(c)}">${esc(c)}${SUBS[c] ? ' ▾' : ''}</a>`).join('') + `<a href="#guide">나눔 안내</a>`;

/* ---------- 홈 ---------- */
// 오른쪽 인기 책 목록: 찜 수가 많은 순(같으면 최근 등록 순). 나눔 완료 책은 뺌
/* ---------- 공지 배너 (관리자가 추가·숨기기) ----------
   meta.notice = { on: true/false, items: [{ id, text, link, show }] } */
const noticeData = () => { const n = meta.notice || {}; return { on: n.on !== false, items: Array.isArray(n.items) ? n.items : [] }; };
const okLink = l => !l || /^(https?:\/\/[^\s"'<>]+|#[a-z]+)$/i.test(l);
function renderNotice() {
  const el = $('#notice'), n = noticeData();
  const vis = n.on ? n.items.filter(x => x.show !== false && x.text) : [];
  el.hidden = !vis.length;
  el.innerHTML = vis.length ? `<div class="wrap">${vis.map(x => {
    const t = esc(x.text), ext = /^https?:/i.test(x.link || '');
    return `<div class="nrow"><span class="npill">공지</span>${x.link ? `<a href="${esc(x.link)}" ${ext ? 'target="_blank" rel="noopener"' : ''}>${t} <small>›</small></a>` : `<span>${t}</span>`}</div>`;
  }).join('')}</div>` : '';
  const b = $('#bnBtn'); if (b) b.textContent = n.on ? '배너 가리기' : '배너 보이기';
}
function noticeAdmin() {
  const n = noticeData();
  return `<div class="card2" style="margin-top:0"><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding-bottom:12px;margin-bottom:12px;border-bottom:1px solid var(--line)"><button class="btn ${n.on ? '' : 'p'}" data-bn="1">${n.on ? '배너 전체 가리기' : '배너 다시 보이기'}</button><b>${n.on ? '배너가 학생 화면에 보여요' : '배너가 가려져 있어요 (공지는 그대로 저장돼 있어요)'}</b></div>
  <h3>새 공지 추가</h3><div class="fm" style="max-width:560px"><label>공지 내용 (100자까지)<input id="n_text" maxlength="100" placeholder="예: 12월 23일(수) M316에서 바자르를 열어요"></label>
  <label>눌렀을 때 갈 주소 (선택)<input id="n_link" maxlength="200" placeholder="예: #resv (입장 예약), #apply (나눔 신청), 또는 https://..."></label>
  <p class="err" id="nMsg" style="margin:0"></p><button class="btn p" data-nadd="1" style="justify-self:start">공지 추가</button></div></div>
  <h3 style="margin:18px 0 8px">올린 공지 <span class="small">${n.items.length}개</span></h3>
  ${n.items.length ? n.items.map(x => `<div class="req"><div class="top"><b>${x.show === false ? '<span class="st done">숨김</span>' : '<span class="st left">보이는 중</span>'}</b><span class="small">${x.link ? esc(x.link) : '링크 없음'}</span></div>
  <div class="fm" style="margin-top:8px"><input id="nt_${esc(x.id)}" maxlength="100" value="${esc(x.text)}" aria-label="공지 내용"><input id="nl_${esc(x.id)}" maxlength="200" value="${esc(x.link || '')}" placeholder="링크 (선택)" aria-label="링크"></div>
  <div class="ctl" style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button data-nsave="${esc(x.id)}">수정 저장</button><button data-nshow="${esc(x.id)}">${x.show === false ? '보이게' : '숨기기'}</button><button data-ndel="${esc(x.id)}">삭제</button></div></div>`).join('') : '<div class="empty">아직 올린 공지가 없어요.</div>'}`;
}
function popRail() {
  const top = books.filter(b => b.status !== 'done' && wn(b) > 0).sort((a, b) => wn(b) - wn(a) || (b.created || 0) - (a.created || 0)).slice(0, 10);
  return `<aside class="rail" aria-label="인기 책"><h3>인기 책 TOP ${top.length || 10} <span>찜 많은 순</span></h3>
  ${top.length ? `<ol>${top.map((b, i) => `<li><a href="#book" data-b="${esc(b.id)}"><span class="rk ${i < 3 ? 'top' : ''}">${i + 1}</span><span class="rt"><b>${esc(b.title)}</b><small>${catLabel(b)}${b.status === 'hold' ? ' · 예약됨' : ''}</small></span><span class="rh ${wish.includes(b.id) ? 'on' : ''}">${wish.includes(b.id) ? '♥' : '♡'} ${wn(b)}</span></a></li>`).join('')}</ol>` : '<p class="small" style="margin:6px 0 0">아직 찜한 책이 없어요. 마음에 드는 책을 찜해 보세요.</p>'}</aside>`;
}
function home() {
  const left = sumQ(books.filter(b => b.status === 'left'));
  const recent = books.slice(0, 10);
  const n = c => books.filter(b => b.cat === c).length, m = Math.max(1, ...CONFIG.cats.map(n));
  return `<div class="home"><nav class="side"><h4>분류별 보기</h4>${CONFIG.cats.map(c => `<a href="#list" data-c="${esc(c)}">${esc(c)} <span class="small">${n(c)}</span></a>` + (SUBS[c] || []).map(sb => `<a href="#list" data-c="${esc(c)}" data-s="${esc(sb)}" style="padding-left:30px;font-size:14px;color:var(--mute)">└ ${esc(sb)} <span class="small">${books.filter(b => b.cat === c && b.sub === sb).length}</span></a>`).join('')).join('')}</nav>
  <div><section class="hero"><div class="tx"><span style="font-weight:700;color:#cbd5e1">3학년 선배들이 물려준 책</span><h1>읽던 책이<br>다음 사람에게로</h1><p>바자르에 모인 중고 책을 찾아보고, 다 본 책은 나눔 신청해 주세요. 신청하면 협동조합이 연락드리고 가지러 가요.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn p" href="#list" data-c="" style="display:flex;align-items:center;border-color:#fff">책 둘러보기</a><a class="btn" href="#resv" style="display:flex;align-items:center;background:#fff;color:#29333E;border-color:#fff">입장 예약</a><a class="btn" href="#apply" style="display:flex;align-items:center;background:transparent;color:#fff;border-color:#ffffff88">내 책 나눔 신청</a></div></div>
  <svg viewBox="0 0 400 300" aria-hidden="true"><rect x="0" y="240" width="400" height="60" fill="#1d252d"/>${[['#f6c945', 70, 210], ['#ff7a59', 150, 240], ['#ffffff', 230, 200], ['#13c2b5', 300, 230]].map(([c, x, w]) => `<g transform="translate(${x - 35} ${240 - w})"><rect width="58" height="${w}" rx="4" fill="${c}"/><rect x="8" y="18" width="42" height="6" fill="#00000022"/><rect x="8" y="${w - 30}" width="42" height="6" fill="#00000022"/></g>`).join('')}<g transform="translate(300 60) rotate(14)"><rect width="70" height="18" rx="3" fill="#f6c945"/><rect y="20" width="70" height="18" rx="3" fill="#fff"/></g></svg></section>
  <div class="info"><div><span class="small">나눔 날짜</span><b>${esc(CONFIG.date)}</b></div><div><span class="small">시간</span><b>${esc(CONFIG.time)}</b></div><div><span class="small">장소</span><b>${esc(CONFIG.place)}</b></div><div><span class="small">지금 나눔 가능</span><b style="color:var(--blue)">${left}권</b></div></div>
  <section class="sec"><h2>새로 들어온 책 <a href="#list" data-c="">전체 보기 ›</a></h2>${books.some(b => b.sample) ? '<p class="small" style="margin:-8px 0 12px">지금 보이는 책은 화면 확인용 예시예요.</p>' : ''}${recent.length ? `<div class="grid">${recent.map(b => `<a class="card" href="#book" data-b="${esc(b.id)}">${cover(b)}<b>${esc(b.title)}</b><span class="small">${b.subj ? esc(b.subj) : '&nbsp;'}</span><div class="cprice">${price(b)}</div>${stBadge(b)}</a>`).join('')}</div>` : '<div class="empty">아직 등록된 책이 없어요. 책이 모이면 여기에 올라와요.</div>'}</section>
  <section class="sec"><h2>분류별 책 수</h2>${CONFIG.cats.map(c => `<div style="display:grid;grid-template-columns:110px minmax(0,1fr) 40px;gap:10px;align-items:center;font-size:14px;margin:6px 0"><span>${esc(c)}</span><span style="height:12px;background:var(--soft);border-radius:6px"><span style="display:block;height:100%;width:${n(c) / m * 100}%;background:var(--blue);border-radius:6px"></span></span><b>${n(c)}</b></div>`).join('')}</section></div></div>`;
}

/* ---------- 목록 ---------- */
function filtered() {
  const q = view.q.trim().toLowerCase();
  const r = books.filter(b => (!q || [b.title, b.subj, b.cat, b.intro, b.memo].join(' ').toLowerCase().includes(q))
    && (!view.cat.length || view.cat.includes(b.cat)) && (!view.sub.length || view.sub.includes(b.sub))
    && (!view.cond.length || view.cond.includes(b.cond)) && (!view.status.length || view.status.includes(b.status)));
  if (view.sort === 'name') r.sort((a, b) => a.title.localeCompare(b.title, 'ko'));
  if (view.sort === 'wish') r.sort((a, b) => wish.includes(b.id) - wish.includes(a.id));
  return r;
}
const chk = (key, vals, lab = v => v) => vals.map(v => `<label><input type="checkbox" data-f="${key}" value="${esc(v)}" ${view[key].includes(v) ? 'checked' : ''}>${esc(lab(v))} <span class="small">(${books.filter(b => (key === 'status' ? b.status : b[key]) === v).length})</span></label>`).join('');

function subTabs() {
  const c = view.cat.length === 1 && view.cat[0], l = c && SUBS[c];
  if (!l) return '';
  const k = s => books.filter(b => b.cat === c && (!s || b.sub === s) && (!view.status.length || view.status.includes(b.status))).length;
  return `<div class="subtabs">${[''].concat(l).map(s => `<button data-s2="${esc(s)}" class="${(s ? view.sub.length === 1 && view.sub[0] === s : !view.sub.length) ? 'on' : ''}">${s ? esc(s) : '전체'} <span>${k(s)}</span></button>`).join('')}</div>`;
}
function list(title) {
  const isWish = title === '찜한 책';
  const r = isWish ? books.filter(b => wish.includes(b.id)) : filtered();
  return `<div class="list"><aside class="flt" id="flt">
  <section><h4>결과 내 재검색</h4><input id="q2" value="${esc(view.q)}" placeholder="검색어 입력" style="width:100%;border:1px solid var(--line);border-radius:4px;padding:8px 10px;background:var(--bg)"></section>
  <section><h4>나눔 상태</h4>${chk('status', Object.keys(ST), k => ST[k])}</section>
  <section><h4>분류</h4>${chk('cat', CONFIG.cats)}</section>
  ${Object.entries(SUBS).map(([c, l]) => `<section><h4>${esc(c)} 과목</h4>${chk('sub', l)}</section>`).join('')}
  <section><h4>책 상태</h4>${chk('cond', CONFIG.conds)}</section>
  <section><button class="btn" id="reset" style="width:100%">조건 초기화</button></section></aside>
  <div><div class="bar"><h2>${esc(title || '책 목록')} <span class="small">(${r.length})</span></h2>${isWish ? '' : [['new', '최신순'], ['name', '이름순'], ['wish', '찜한 책 먼저']].map(([k, v]) => `<button data-sort="${k}" class="${view.sort === k ? 'on' : ''}">${v}</button>`).join('')}<button class="btn" id="fltBtn" style="color:var(--ink);font-size:14px">필터</button></div>
  ${subTabs()}
  ${r.length ? r.map(b => `<article class="row"><a href="#book" data-b="${esc(b.id)}">${cover(b)}</a><div><h3><a href="#book" data-b="${esc(b.id)}"><em>[${catLabel(b)}]</em> ${esc(b.title)}</a></h3><div class="small">${b.subj ? esc(b.subj) : ''}</div><div class="price">${price(b)} <small>${esc(b.cond)}</small></div><div>${stBadge(b)} <span class="small">수량 <b style="color:var(--ink)">${qty(b)}권</b> · 필기 ${esc(b.note)}</span></div><div style="margin-top:6px">${b.subj ? `<span class="tag">#${esc(b.subj)}</span>` : ''}${b.sample ? '<span class="tag">#예시</span>' : ''}</div>${(b.intro || b.memo) ? `<p class="rintro">${esc(b.intro || b.memo)}</p>` : ''}${admCtl(b)}</div>
  <div class="act"><button class="btn ${wish.includes(b.id) ? 't' : 'p'}" data-wish="${esc(b.id)}">${wish.includes(b.id) ? '♥ 찜 해제' : '♡ 찜하기'} ${wn(b)}</button><a class="btn" href="#book" data-b="${esc(b.id)}" style="display:flex;align-items:center;justify-content:center">자세히 보기</a></div></article>`).join('') : `<div class="empty">${isWish ? '아직 찜한 책이 없어요.' : '조건에 맞는 책이 없어요.'}</div>`}</div></div>`;
}

/* ---------- 상세 ---------- */
function detail() {
  const b = books.find(x => x.id === view.book);
  if (!b) return '<div class="empty">책을 찾을 수 없어요. <a href="#list" data-c="" style="color:var(--blue)">목록으로</a></div>';
  return `<div class="crumb"><a href="#home">홈</a> › <a href="#list" data-c="${esc(b.cat)}">${esc(b.cat)}</a>${b.sub ? ` › <a href="#list" data-c="${esc(b.cat)}" data-s="${esc(b.sub)}">${esc(b.sub)}</a>` : ''}</div>
  <div class="det"><div>${cover(b)}</div>
  <div><span class="tag">${catLabel(b)}</span><h1>${esc(b.title)}</h1>${b.subj ? `<div class="small">${esc(b.subj)}</div>` : ''}${admCtl(b)}
  <dl class="kv" style="margin-top:18px"><dt>나눔 가격</dt><dd><span class="big">${price(b)}</span></dd><dt>수량</dt><dd>${qty(b)}권</dd><dt>책 상태</dt><dd>${esc(b.cond)}</dd><dt>필기</dt><dd>${esc(b.note)}</dd><dt>나눔 상태</dt><dd>${stBadge(b)}</dd></dl>
  <div class="box">나눔 날짜 <b>${esc(CONFIG.date)}</b> · 장소 <b>${esc(CONFIG.place)}</b><br>찜 수는 모든 사람이 누른 찜을 합친 숫자예요. 현장에서 먼저 온 사람에게 나눠요.</div></div>
  <aside><div class="small">나눔 상태</div><div>${stBadge(b)}</div><button class="btn ${wish.includes(b.id) ? 't' : 'p'}" data-wish="${esc(b.id)}">${wish.includes(b.id) ? '♥ 찜 해제' : '♡ 찜하기'} ${wn(b)}</button><a class="btn" href="#list" style="display:flex;align-items:center;justify-content:center">목록으로</a><a class="btn" href="#apply" style="display:flex;align-items:center;justify-content:center">내 책 나눔 신청</a></aside></div>
  ${(b.intro || b.memo) ? `<section class="intro"><h2>책 소개</h2><p>${esc(b.intro || b.memo)}</p></section>` : ''}
  ${qnaSection(b)}`;
}
/* ---------- 책 문의 ---------- */
const qnaItem = (q, showBook) => {
  const bk = showBook ? books.find(x => x.id === q.bookId) : null;
  return `<li class="qi ${q.answer ? 'ans' : ''}"><div class="qh">${showBook ? `<a href="#book" data-b="${esc(q.bookId)}" class="qbook">${bk ? esc(bk.title) : '(지워진 책)'}</a>` : ''}<b>${esc(q.name || '익명')}</b><span class="small">${when(q.created)}</span><span class="qs ${q.answer ? 'd' : ''}">${q.answer ? '답변 완료' : '답변 대기'}</span></div>
  <p class="qt">${esc(q.text)}</p>
  ${q.answer ? `<div class="qa"><b>협동조합 답변</b><p>${esc(q.answer)}</p></div>` : ''}
  ${admin ? `<div class="qadm"><textarea id="qa_${esc(q.id)}" maxlength="500" rows="2" placeholder="답변 쓰기 (모두에게 보여요)">${esc(q.answer || '')}</textarea><button class="btn p" data-qans="${esc(q.id)}">답변 저장</button><button class="btn" data-qdel="${esc(q.id)}">문의 삭제</button></div>` : ''}</li>`;
};
function qnaSection(b) {
  const l = qna.filter(q => q.bookId === b.id);
  return `<section class="qna"><h2>이 책에 대한 문의 <span>${l.length}</span></h2>
  <form id="qnaForm" data-book="${esc(b.id)}"><div class="two"><label>이름 (선택)<input id="q_name" maxlength="10" placeholder="비우면 익명" autocomplete="off"></label><span class="small" style="align-self:end;padding-bottom:10px">문의 내용은 <b>모두에게 보여요.</b> 전화번호 같은 개인정보는 적지 마세요.</span></div>
  <label>문의 내용<textarea id="q_text" maxlength="300" rows="3" placeholder="예: 필기가 어느 정도인가요? 몇 권 남았나요?"></textarea></label>
  <div class="qrow"><span class="small" id="q_cnt">0/300</span><button class="btn p" id="qBtn" type="submit">문의 남기기</button></div><p class="err" id="qMsg" role="status"></p></form>
  ${l.length ? `<ul class="qlist">${l.slice().reverse().map(q => qnaItem(q, false)).join('')}</ul>` : '<div class="empty" style="margin-top:14px">아직 문의가 없어요. 궁금한 점을 남겨 보세요.</div>'}</section>`;
}
function qnaAdmin() {
  const l = qna.slice().sort((a, b) => (!a.answer - !b.answer) || b.created - a.created);
  return `<p class="small" style="margin:4px 0 12px">책 상세 화면 아래에도 같은 문의가 보여요. 답변이 없는 문의가 먼저 나와요.</p>${l.length ? `<ul class="qlist">${l.map(q => qnaItem(q, true)).join('')}</ul>` : '<div class="empty">아직 받은 문의가 없어요.</div>'}`;
}

/* ---------- 나눔 신청 ---------- */
function rowsHTML() {
  return rows.map((r, i) => `<div class="brow" data-row="${i}">
  <label style="display:grid;gap:4px;font-size:14px;font-weight:600">책 이름<input class="r_title" value="${esc(r.title)}" maxlength="60" placeholder="표지에 적힌 이름 그대로 (예: 수학의 정석 수학(상))" style="border:1px solid var(--line);border-radius:4px;padding:9px 10px;background:var(--bg)"></label>
  <label style="display:grid;gap:4px;font-size:14px;font-weight:600">분류<select class="r_cat" style="border:1px solid var(--line);border-radius:4px;padding:9px 6px;background:var(--bg)">${catOpts(r.cat, r.sub)}</select></label>
  <label style="display:grid;gap:4px;font-size:14px;font-weight:600">책 상태<select class="r_cond" style="border:1px solid var(--line);border-radius:4px;padding:9px 6px;background:var(--bg)">${opt(CONFIG.conds, r.cond)}</select></label>
  <label style="display:grid;gap:4px;font-size:14px;font-weight:600">필기<select class="r_note" style="border:1px solid var(--line);border-radius:4px;padding:9px 6px;background:var(--bg)">${opt(NOTES, r.note)}</select></label>
  <label style="display:grid;gap:4px;font-size:14px;font-weight:600">수량<input class="r_qty" type="number" inputmode="numeric" min="1" max="20" value="${qty(r)}" style="border:1px solid var(--line);border-radius:4px;padding:9px 8px;background:var(--bg);width:100%"></label>
  <button type="button" class="x" data-rmrow="${i}" aria-label="이 책 빼기" ${rows.length === 1 ? 'disabled' : ''}>×</button>
  <label class="wide">책 설명 <b class="req-m">필수</b><textarea class="r_desc" rows="3" maxlength="300" placeholder="어떤 책인지, 상태가 어떤지 자세히 적어 주세요. (예: 2025년 개정판, 겉표지 모서리가 접혔어요, 낙서 없음)" style="${INP}">${esc(r.desc)}</textarea></label>
  <label class="wide r_how_w" ${r.note === '없음' ? 'hidden' : ''}>얼마나 풀었는지·필기했는지 <b class="req-m">필기가 있으면 필수</b><input class="r_how" maxlength="80" value="${esc(r.how)}" placeholder="예: 1~3단원만 풀었고 나머지는 새 것 / 형광펜 밑줄 조금" style="${INP}"></label>
  <div class="wide pic"><span>책 사진 <span class="small">(선택)</span></span><div class="picrow"><label class="btn picbtn">${r.img ? '사진 다시 고르기' : '사진 올리기'}<input type="file" class="r_img" accept="image/*" hidden></label><span class="small">표지가 보이게 찍어 주세요. 필기가 있으면 필기한 쪽도 같이 보이면 좋아요.</span></div>${r.img ? `<img class="r_prev" src="${esc(r.img)}" alt="올린 책 사진">` : ''}</div></div>`).join('');
}
function catOpts(cat, sub) {
  return CONFIG.cats.map(c => SUBS[c] ? `<optgroup label="${esc(c)}">${SUBS[c].map(s => `<option value="${esc(c + '|' + s)}" ${c === cat && s === sub ? 'selected' : ''}>${esc(c)} › ${esc(s)}</option>`).join('')}</optgroup>` : `<option value="${esc(c + '|')}" ${c === cat ? 'selected' : ''}>${esc(c)}</option>`).join('');
}
function syncRows() {
  rows = [...document.querySelectorAll('.brow')].map((el, i) => ({ title: el.querySelector('.r_title').value.trim(), cat: el.querySelector('.r_cat').value.split('|')[0], sub: el.querySelector('.r_cat').value.split('|')[1] || '', cond: el.querySelector('.r_cond').value, note: el.querySelector('.r_note').value, qty: Math.max(1, Math.min(20, parseInt(el.querySelector('.r_qty').value, 10) || 1)),
    desc: el.querySelector('.r_desc').value.trim(), how: el.querySelector('.r_note').value === '없음' ? '' : el.querySelector('.r_how').value.trim(), img: (rows[i] && rows[i].img) || '' }));
}
// 책 사진: 너무 크면 문서가 안 들어가서 작게 줄임 (한 장 약 100KB 이하)
const shrinkPhoto = f => new Promise(res => {
  const img = new Image(), url = URL.createObjectURL(f);
  img.onload = () => {
    let out = '';
    for (const max of [720, 600, 480]) {
      const s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      for (const q of [0.7, 0.55, 0.4]) { out = c.toDataURL('image/jpeg', q); if (out.length <= 140000) { URL.revokeObjectURL(url); return res(out); } }
    }
    URL.revokeObjectURL(url); res(out.length <= 190000 ? out : '');
  };
  img.onerror = () => { URL.revokeObjectURL(url); res(''); }; img.src = url;
});
const GENERIC = ['문제집', '참고서', '교과서', '책', '소설', '개념서', '국어', '수학', '영어', '통합과학', '통합사회', '한국사', '일반도서', '일반책', '교재', '시집', '만화책'];
function apply() {
  if (applied) return `<div class="page"><div class="ok"><b>나눔 신청이 접수됐어요</b><p>협동조합에서 적어 주신 번호로 연락드리고 책을 가지러 갈게요. 고마워요!</p><div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><a class="btn p" href="#mine" style="display:flex;align-items:center">내 신청 보기</a><button class="btn" id="again">다른 책도 신청하기</button></div></div></div>`;
  return `<div class="page"><h1>책 나눔 신청</h1><p class="small" style="margin:0">다 본 책을 적어 주시면 협동조합이 연락드리고 직접 가지러 가요.</p>
  <div class="box" style="margin:12px 0 0"><b>신청하려면 책마다 아래가 꼭 필요해요. 빠지면 신청이 되지 않아요.</b><ol style="margin:6px 0 0;padding-left:20px"><li><b>정확한 책 이름</b> (표지에 적힌 이름 그대로)</li><li><b>책 설명</b> (어떤 책인지, 상태가 어떤지)</li><li>풀거나 필기한 책이면 <b>얼마나 풀었는지</b></li></ol><p class="small" style="margin:6px 0 0">책 사진은 선택이에요. 올려 주면 책 상태를 확인하기 쉬워요.</p></div>
  <form id="applyForm" novalidate>
  <div class="card2"><h3>연락처</h3><div class="fm"><div class="two"><label>이름<input id="a_name" maxlength="20" autocomplete="name"></label><label>학년·반 (선택)<input id="a_grade" maxlength="20" placeholder="예: 2학년 3반"></label></div>
  <label>전화번호<input id="a_phone" type="tel" inputmode="numeric" maxlength="13" placeholder="010-0000-0000" autocomplete="tel"></label></div></div>
  <div class="card2"><h3>나눔할 책 <span class="small" id="rowN">${rows.length}종</span></h3><div id="rows">${rowsHTML()}</div>
  <button type="button" class="btn" id="addRow" style="margin-top:10px">+ 책 추가</button></div>
  <div class="card2"><h3>남길 말 (선택)</h3><div class="fm"><textarea id="a_memo" rows="3" maxlength="200" placeholder="연락하기 좋은 시간, 책 있는 곳 등"></textarea></div></div>
  <div class="card2"><label class="agree"><input type="checkbox" id="a_agree"><span><b>개인정보 수집·이용에 동의해요 (필수)</b><br>수집 항목: 이름, 전화번호, 학년·반 / 목적: 나눔 책 수거 연락 / 보관 기간: 바자르가 끝나면 삭제<br>동의하지 않으면 신청할 수 없어요.</span></label>
  <p class="err" id="applyMsg"></p><button class="btn p" id="applyBtn" style="width:100%;font-size:17px">나눔 신청 보내기</button></div>
  </form></div>`;
}
function mineView() {
  return `<div class="page"><h1>내 나눔 신청</h1><p class="small" style="margin:0 0 12px">이 기기에서 보낸 신청만 보여요. 진행 상황은 협동조합이 전화로 알려 드려요. 취소하려면 협동조합에 연락해 주세요.</p>
  ${mine.length ? mine.map(r => `<div class="req"><div class="top"><b>${when(r.at)} 신청</b><span class="small">${esc(r.phone)}</span></div><table><tr><th>책</th><th>상태</th><th>수량</th></tr>${r.books.map(b => `<tr><td>${esc(b.title)}</td><td>${esc(b.cond)}</td><td>${qty(b)}권</td></tr>`).join('')}</table></div>`).join('') : '<div class="empty">아직 보낸 신청이 없어요. <a href="#apply" style="color:var(--blue)">나눔 신청하기</a></div>'}</div>`;
}

/* ---------- 관리자: 신청 관리 ---------- */
function adminView() {
  if (!admin) return '<div class="empty">관리자만 볼 수 있어요. 오른쪽 위 "관리자"로 로그인해 주세요.</div>';
  const tabs = `<div class="subtabs" style="padding-top:0;margin-bottom:14px"><button data-at="req" class="${adminTab === 'req' ? 'on' : ''}">나눔 신청 <span>${requests.filter(r => r.status === 'new').length}</span></button><button data-at="resv" class="${adminTab === 'resv' ? 'on' : ''}">입장 예약 <span>${resv.length}</span></button><button data-at="qna" class="${adminTab === 'qna' ? 'on' : ''}">책 문의 <span>${qna.filter(q => !q.answer).length}</span></button><button data-at="notice" class="${adminTab === 'notice' ? 'on' : ''}">공지 배너 <span>${noticeData().items.filter(x => x.show !== false).length}</span></button><button data-at="price" class="${adminTab === 'price' ? 'on' : ''}">가격 설정</button><button data-at="field" class="${adminTab === 'field' ? 'on' : ''}">현장</button><button data-at="stats" class="${adminTab === 'stats' ? 'on' : ''}">통계</button></div>`;
  if (adminTab === 'notice') return `<h1 style="font-size:clamp(26px,4vw,36px);margin:0 0 12px">관리자</h1>${tabs}${noticeAdmin()}`;
  if (adminTab === 'qna') return `<h1 style="font-size:clamp(26px,4vw,36px);margin:0 0 12px">관리자</h1>${tabs}${qnaAdmin()}`;
  if (adminTab === 'stats') return `<h1 style="font-size:clamp(26px,4vw,36px);margin:0 0 12px">관리자</h1>${tabs}${statsAdmin()}`;
  if (adminTab === 'field') return `<h1 style="font-size:clamp(26px,4vw,36px);margin:0 0 12px">관리자</h1>${tabs}${fieldAdmin()}`;
  if (adminTab === 'price') return `<h1 style="font-size:clamp(26px,4vw,36px);margin:0 0 12px">관리자</h1>${tabs}${priceAdmin()}`;
  if (adminTab === 'resv') return `<h1 style="font-size:clamp(26px,4vw,36px);margin:0 0 12px">관리자</h1>${tabs}${resvAdmin()}`;
  const cnt = k => requests.filter(r => k === 'all' || r.status === k).length;
  const r = requests.filter(x => reqFilter === 'all' || x.status === reqFilter);
  return `<h1 style="font-size:clamp(26px,4vw,36px);margin:0 0 12px">관리자</h1>${tabs}<p class="small" style="margin:4px 0 0">전화번호는 관리자 로그인 상태에서만 보여요. 수거가 끝나면 상태를 바꾸고, 바자르가 끝나면 신청을 지워 주세요.</p>
  <div class="chips">${[['new', '새 신청'], ['called', '연락함'], ['done', '수거 완료'], ['cancel', '취소'], ['all', '전체']].map(([k, v]) => `<button data-rf="${k}" class="${reqFilter === k ? 'on' : ''}">${v} ${cnt(k)}</button>`).join('')}<button data-regdone="1" style="margin-left:auto">수거 완료 신청 책 전부 등록</button><button data-purge="1">완료·취소 신청 지우기</button></div>
  ${r.length ? r.map(q => `<div class="req ${esc(q.status)}"><div class="top"><b>${esc(q.name)}</b><span class="small">${esc(q.grade || '학년·반 없음')} · ${when(q.created)} 신청 · ${q.books?.length || 0}종 ${sumQ(q.books || [])}권</span></div>
  <div class="ctl" style="margin:8px 0"><a class="tel" href="tel:${esc(q.phone)}">${esc(q.phone)}</a><button data-copy="${esc(q.phone)}">번호 복사</button>
  <select data-rs="${esc(q.id)}" aria-label="신청 상태">${Object.entries(RS).map(([k, v]) => `<option value="${k}" ${k === q.status ? 'selected' : ''}>${v}</option>`).join('')}</select><button data-regall="${esc(q.id)}">${(q.books || []).some(b => !b.reg) ? `이 신청 책 ${(q.books || []).filter(b => !b.reg).length}종 전부 등록` : '전부 등록됨'}</button><button data-rdel="${esc(q.id)}">삭제</button></div>
  <table class="bt"><tr><th>사진</th><th>책</th><th>상태</th><th>수량</th><th></th></tr>${(q.books || []).map((b, i) => `<tr><td>${b.img && /^data:image\//.test(b.img) ? `<img class="thumb" src="${esc(b.img)}" alt="책 사진 (누르면 크게)">` : '<span class="small">사진 없음</span>'}</td><td><b>${esc(b.title)}</b> <span class="small">${catLabel(b)}</span>${b.reg ? ' <span class="st done">등록됨</span>' : ''}${b.desc ? `<p class="bd">${esc(b.desc)}</p>` : ''}${b.how ? `<p class="bd"><b>풀이·필기:</b> ${esc(b.how)}</p>` : ''}</td><td>${esc(b.cond)}<br><span class="small">필기 ${esc(b.note)}</span></td><td>${qty(b)}권</td><td><button data-tobook="${esc(q.id)}" data-i="${i}">책으로 등록</button></td></tr>`).join('')}</table>
  ${q.memo ? `<div class="box">신청자 메모: ${esc(q.memo)}</div>` : ''}
  <textarea data-amemo="${esc(q.id)}" rows="2" maxlength="200" placeholder="관리자 메모 (예: 12/16 점심에 수거 약속)">${esc(q.adminMemo || '')}</textarea></div>`).join('') : '<div class="empty">해당하는 신청이 없어요.</div>'}`;
}


/* ---------- 바자르 입장 예약 ---------- */
const R = CONFIG.resv;
const SESS = R.sessions.map(([id, a, b]) => ({ id, a, b }));
const sessLabel = id => { const x = SESS.find(s => s.id === id); return x ? `${x.a}–${x.b}` : id; };
const sessStart = s => { if (!R.date) return null; const [h, m] = s.a.split(':'); return new Date(`${R.date}T${h.padStart(2, '0')}:${m}:00`); };
const toMin = t => { const [h, m] = t.split(':'); return +h * 60 + +m; };
const isPast = s => { const t = sessStart(s); return t ? Date.now() >= t.getTime() : false; };
const mask = n => { n = String(n || ''); return n.length <= 1 ? n : n.length === 2 ? n[0] + '*' : n[0] + '*'.repeat(n.length - 2) + n[n.length - 1]; };
const cntOf = id => resv.filter(x => x.session === id).length;
const AUTO_MIN = R.autoOpenMin ?? 5;
const sessMode = s => (meta.sess && meta.sess[s.id]) || 'auto';
const MODE_TXT = { auto: '자동', open: '열기', closed: '닫기', time: '시간 지정' };
/* '시간 지정': 관리자가 날짜·시각을 정해 두면 그때 열리고 그때 닫힘. meta.sched[세션id] = { o: 열리는 때(ms), c: 닫히는 때(ms, 0이면 세션 시작 때) } */
let schedEdit = null;
const pad2 = n => String(n).padStart(2, '0');
const fmtDT = ms => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${pad2(d.getMinutes())}`; };
const toInput = ms => { if (!ms) return ''; const d = new Date(ms); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const fromInput = v => { if (!v) return 0; const t = new Date(v).getTime(); return isNaN(t) ? NaN : t; };
const schedOf = s => { const v = (meta.sched && meta.sched[s.id]) || {}, st = sessStart(s); return { o: v.o || (st ? st.getTime() - AUTO_MIN * 60000 : 0), c: v.c || (st ? st.getTime() : 0) }; };
// 'open' 예약 받는 중 / 'before' 아직 안 열림(자동) / 'closed' 관리자가 닫음·기능 꺼짐 / 'past' 세션 시작함
const sessState = s => {
  const st = sessStart(s), now = Date.now(), mode = sessMode(s);
  if (meta.off || mode === 'closed') return st && now >= st.getTime() ? 'past' : 'closed';
  if (st && now >= st.getTime()) return 'past';
  if (mode === 'open') return 'open';
  if (mode === 'time') { const { o, c } = schedOf(s); return now < o ? 'before' : c && now >= c ? 'closed' : 'open'; }
  if (!st) return 'before';
  return now >= st.getTime() - AUTO_MIN * 60000 ? 'open' : 'before';
};
const openAtTxt = s => { if (sessMode(s) === 'time') return fmtDT(schedOf(s).o); const st = sessStart(s); if (!st) return ''; const d = new Date(st.getTime() - AUTO_MIN * 60000); return d.toDateString() === new Date().toDateString() ? `${d.getHours()}:${pad2(d.getMinutes())}` : fmtDT(d.getTime()); };
const schedForm = sid => { const x = SESS.find(v => v.id === sid), d = x ? schedOf(x) : { o: 0, c: 0 }, v = x && meta.sched && meta.sched[sid];
  return `<div class="schedf"><b>${sid === '*' ? '모든 세션' : sessLabel(sid) + ' 세션'} 예약 시간 정하기</b><label>열리는 때<input type="datetime-local" id="schO" value="${toInput(sid === '*' ? 0 : d.o)}"></label><label>닫히는 때 <span class="small">(비우면 세션 시작할 때)</span><input type="datetime-local" id="schC" value="${toInput(sid === '*' || !(v && v.c) ? 0 : d.c)}"></label><div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn p" data-sched="${esc(sid)}">저장</button><button class="btn" data-schedx="1">취소</button></div></div>`; };
const modeBtns = s => `<span class="smode" role="group" aria-label="예약 열기 설정">${['auto', 'open', 'closed', 'time'].map(m => `<button data-sm="${esc(s.id)}|${m}" class="${sessMode(s) === m ? 'on' : ''}">${MODE_TXT[m]}</button>`).join('')}</span>${sessMode(s) === 'time' ? `<span class="small schedtxt">열림 ${fmtDT(schedOf(s).o)} · 닫힘 ${fmtDT(schedOf(s).c)}</span>` : sessMode(s) === 'auto' && sessStart(s) ? `<span class="small schedtxt">자동: ${fmtDT(schedOf(s).o)}에 열림</span>` : ''}${schedEdit === s.id ? schedForm(s.id) : ''}`;
let myResv = load('bz_myresv', null), resvOk = load('bz_resv_ok', false), resvSid = null;

function resvView() {
  const cap = meta.cap || R.defaultCap;
  const adm = admin ? `<div class="admquick"><b>관리자</b><button class="btn ${meta.off ? 'p' : ''}" id="toggleOff">${meta.off ? '예약 기능 다시 켜기' : '예약 기능 끄기'}</button>${meta.off ? '' : `<span class="small" style="color:inherit">세션마다 아래 카드에서 자동·열기·닫기를 고를 수 있어요.</span>`}<a class="btn" href="#admin" data-at="resv" style="display:flex;align-items:center">예약 명단 관리</a></div>` : '';
  if (meta.off) return `${adm}<div class="rhead"><h1>바자르 입장 안내</h1></div>
  <div class="offbox"><b>예약 없이 입장 가능합니다</b><span>운영 시간 안에 편하게 들어와서 책을 둘러보세요.</span></div>
  <div class="card2"><h3>운영 시간</h3><p style="margin:0">${R.date ? esc(R.date.replace(/^\d{4}-0?(\d+)-0?(\d+)$/, '$1월 $2일')) + ' · ' : ''}${esc(SESS[0].a)}–12:10 · 장소 ${esc(CONFIG.place)}</p>
  <p class="small" style="margin:6px 0 0">${esc(R.breakText)}</p>
  <ul style="margin:12px 0 0;padding-left:20px"><li>책은 <b>한 사람당 ${esc(R.perPerson)}</b>까지 가져갈 수 있어요. 정확한 권수는 모인 책 분량에 따라 당일 입구에서 안내해요.</li><li>사람이 많으면 입구에서 잠깐 기다릴 수 있어요.</li></ul></div>`;
  const mine = myResv && resv.find(x => x.id === myResv.id);
  const myBox = myResv ? (mine
    ? `<div class="mybox"><span class="small" style="color:inherit">내 예약</span><b>${sessLabel(mine.session)}</b><span>${esc(mine.name)} · ${mine.status === 'in' ? '입장 완료' : mine.status === 'noshow' ? '노쇼 처리됨' : '예약 확정'}</span><span class="small" style="color:inherit">시간 맞춰 와서 이름을 말해 주세요. 못 오게 되면 취소해 주세요. 다른 사람이 쓸 수 있어요.</span>${isPast(SESS.find(x => x.id === mine.session) || SESS[0]) ? '' : '<button class="btn" id="cancelMy" style="color:var(--ink);justify-self:start;margin-top:6px">예약 취소</button>'}</div>`
    : (loadedResv ? `<div class="mybox off"><b>예약이 반려되었거나 취소됐어요</b><span>다른 세션에 다시 예약할 수 있어요.</span><button class="btn" id="clearMy" style="color:var(--ink)">다시 예약하기</button></div>` : '')) : '';
  return `${adm}<div class="rhead"><h1>바자르 입장 예약</h1><p>이름만 적으면 예약돼요. 세션마다 정해진 인원만 들어가서 천천히 둘러볼 수 있어요.</p></div>
  ${myBox}
  <details class="rguide" id="rguide" ${resvOk ? '' : 'open'}><summary>예약 방법과 규칙 ${resvOk ? '(확인함)' : '<b style="color:var(--red)">꼭 읽어 주세요</b>'}</summary>
  <ol><li><b>한 사람당 한 세션</b>만 예약할 수 있어요. 이름은 <b>실제 이름 그대로</b> 적어 주세요. 입구에서 이름으로 확인해요.</li>
  <li>책은 <b>한 사람당 ${esc(R.perPerson)}</b>까지 가져갈 수 있어요. 정확한 권수는 모인 책 분량에 따라 당일 정해서 입구에 안내해요.</li>
  <li>세션 하나는 <b>15분 둘러보기</b>예요. 세션 사이 5분 동안 책을 다시 채워 놓아요.</li>
  <li>예약은 각 세션이 <b>시작하기 ${AUTO_MIN}분 전</b>에 열려요(협동조합이 미리 열어 둘 수도 있어요). 세션이 시작되면 그 세션 예약은 닫혀요. 늦으면 자리가 다음 사람에게 갈 수 있어요.</li>
  <li>${esc(R.freeText)} — 예약 못 한 사람도 남은 책을 볼 수 있어요.</li>
  <li>못 오게 되면 위 <b>'내 예약'의 '예약 취소'</b> 버튼으로 직접 취소해 주세요(예약한 그 폰에서만 돼요). 폰을 바꿨거나 안 되면 협동조합에 말해 주세요. 장난 이름은 관리자가 반려해요.</li></ol>
  <label class="agree" style="margin-top:10px"><input type="checkbox" id="resvOk" ${resvOk ? 'checked' : ''}><b>위 내용을 다 읽었어요</b></label></details>
  <p class="err" id="resvMsg"></p>
  <div class="rstate">${SESS.some(x => sessState(x) === 'open') ? `<span class="st left">예약 받는 세션 ${SESS.filter(x => sessState(x) === 'open').length}개</span>` : '<span class="st done">지금은 예약을 받는 세션이 없어요</span>'}<span class="small">세션 시작 ${AUTO_MIN}분 전에 자동으로 열려요</span><span class="small">${R.date ? esc(R.date.replace(/^\d{4}-0?(\d+)-0?(\d+)$/, '$1월 $2일')) + ' · ' : ''}세션당 ${cap}명 · 1인 ${esc(R.perPerson)}</span></div>
  <div class="sgrid">${SESS.map((x, i) => {
    const n = cntOf(x.id), past = isPast(x), full = n >= cap, ss = sessState(x);
    const brk = (i === 0 ? '<div class="stime">1타임</div>' : '') + (i > 0 && toMin(x.a) - toMin(SESS[i - 1].b) > 10 ? `<div class="sbreak">${esc(R.breakText)}</div><div class="stime">${SESS.slice(0, i + 1).filter((y, k) => k > 0 && toMin(y.a) - toMin(SESS[k - 1].b) > 10).length + 1}타임</div>` : '');
    const btn = past ? '<button class="btn" disabled>지난 세션</button>' : full ? '<button class="btn" disabled>마감</button>' : ss === 'closed' ? '<button class="btn" disabled>예약 닫힘</button>' : ss === 'before' ? `<button class="btn" disabled>${openAtTxt(x) ? openAtTxt(x) + '에 열려요' : '예약 전'}</button>` : myResv && mine ? '<button class="btn" disabled>예약 완료</button>' : `<button class="btn p" data-rsv="${x.id}">예약하기</button>`;
    return `${brk}<div class="scard ${past ? 'past' : ''} ${myResv && mine && mine.session === x.id ? 'me' : ''}"><div class="stime"><b>${i + 1}세션</b>${x.a}–${x.b}</div>
    <div class="seats">${Array.from({ length: cap }, (_, k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('')}</div>
    <div class="scount"><b>${n}</b>/${cap}명 ${full ? '<span style="color:var(--red)">마감</span>' : `<span class="small">${cap - n}자리 남음</span>`}</div>
    <div class="snames">${resv.filter(r => r.session === x.id).map(r => esc(mask(r.name))).join(', ')}</div>${btn}${admin ? modeBtns(x) : ''}</div>`;
  }).join('')}<div class="sbreak">${esc(R.freeText)}</div></div>`;
}

/* ---------- 현장 빠른 처리: 입장 체크 + 책 나눔 상태 ---------- */
const curSess = () => { const t = Date.now(); let c = SESS[0]; SESS.forEach(x => { const st = sessStart(x); if (st && st.getTime() - AUTO_MIN * 60000 <= t) c = x; }); return c; };
function fieldResvHTML() {
  const sid = fieldSid || curSess().id, x = SESS.find(v => v.id === sid) || SESS[0], q = fieldQ.trim();
  const l = resv.filter(r => r.session === x.id), shown = q ? l.filter(r => r.name.includes(q)) : l;
  const lab = { ok: '확정', in: '입장 완료', noshow: '노쇼' };
  return `<div class="fchips">${SESS.map((v, i) => `<button data-fsid="${v.id}" class="${v.id === x.id ? 'on' : ''}">${i + 1}세션<br><small>${esc(v.a)}</small></button>`).join('')}</div>
  <p style="margin:10px 0 6px"><b>${SESS.indexOf(x) + 1}세션 ${esc(x.a)}–${esc(x.b)}</b> · 예약 ${l.length}명 · 입장 <b>${l.filter(r => r.status === 'in').length}</b> · 노쇼 ${l.filter(r => r.status === 'noshow').length} · 아직 ${l.filter(r => r.status === 'ok').length}</p>
  <input class="fin" id="fq" placeholder="이름으로 찾기" value="${esc(fieldQ)}" autocomplete="off">
  ${shown.length ? shown.map(r => `<div class="frow ${esc(r.status)}"><div><b>${esc(r.name)}</b><span class="small"> ${lab[r.status] || ''}</span></div><div class="fbtn">${r.status === 'in' ? `<button data-fst="${esc(r.id)}|ok">취소</button>` : `<button class="go" data-fst="${esc(r.id)}|in">입장</button>${r.status === 'noshow' ? `<button data-fst="${esc(r.id)}|ok">되돌리기</button>` : `<button data-fst="${esc(r.id)}|noshow">노쇼</button>`}`}</div></div>`).join('') : `<p class="small">${q ? '찾는 이름이 없어요.' : '이 세션 예약이 아직 없어요.'}</p>`}
  <div class="frow"><input class="fin" id="fwalkName" maxlength="10" placeholder="예약 없이 온 사람 이름" style="margin:0;flex:1"><button class="go" data-fwalk="${x.id}" style="margin-left:8px">입장 추가</button></div>`;
}
function fieldBooksHTML() {
  const q = fieldBq.trim().toLowerCase();
  const l = books.filter(b => !q || (b.title + ' ' + (b.subj || '') + ' ' + catLabel(b)).toLowerCase().includes(q)).slice(0, 40);
  return `<p class="small" style="margin:0 0 6px">나눔 가능 ${books.filter(b => b.status === 'left').length}종 · 예약됨 ${books.filter(b => b.status === 'hold').length} · 나눔 완료 ${books.filter(b => b.status === 'done').length}</p>` + (l.length ? l.map(b => `<div class="frow"><div><b>${esc(b.title)}</b><span class="small"> ${catLabel(b)} · ${qty(b)}권</span></div><div class="fbtn">${Object.entries(ST).map(([k, v]) => `<button data-fbk="${esc(b.id)}|${k}" class="${b.status === k ? 'go' : ''}">${v}</button>`).join('')}</div></div>`).join('') + (books.length > l.length && !q ? '<p class="small">이름으로 찾으면 더 나와요. (40권까지 보여요)</p>' : '') : '<p class="small">찾는 책이 없어요.</p>');
}
function fieldAdmin() {
  return `<div class="card2" style="margin-top:0"><h3>입장 체크</h3><div id="fResv">${fieldResvHTML()}</div></div>
  <div class="card2"><h3>책 나눔 처리</h3><input class="fin" id="fbq" placeholder="책 이름·과목으로 찾기" value="${esc(fieldBq)}" autocomplete="off"><div id="fBooks">${fieldBooksHTML()}</div></div>`;
}
/* 복사: https가 아닌 주소(지금 '보안 안 됨' 상태)에서는 navigator.clipboard가 없어서 옛 방식으로 대신 복사 */
async function copyText(v) {
  if (navigator.clipboard && window.isSecureContext) { try { return await navigator.clipboard.writeText(v); } catch (e) {} }
  const ta = document.createElement('textarea'); ta.value = v; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, v.length);
  const ok = document.execCommand('copy'); ta.remove(); if (!ok) throw new Error('copy');
}
/* ---------- 책 일괄 등록: 신청에 적힌 책을 한 번에 책 목록으로 ---------- */
async function regBooks(q) {
  const arr = (q.books || []).map(b => ({ ...b })); let n = 0;
  for (let i = 0; i < arr.length; i++) {
    const b = arr[i]; if (b.reg) continue;
    await db.addBook({ title: b.title, cat: b.cat, sub: b.sub || '', subj: b.sub || '', cond: b.cond, note: b.note, qty: qty(b), intro: [b.desc, b.how ? '풀이·필기: ' + b.how : ''].filter(Boolean).join('\n').slice(0, 1000), memo: '', price: '', img: b.img || '', status: 'left', sample: false });
    arr[i] = { ...b, reg: true }; n++;
    await db.updateRequest(q.id, { books: arr });  // 한 권씩 표시해 두어서, 중간에 실패해도 다시 눌렀을 때 중복 등록 안 됨
  }
  return n;
}

/* ---------- 마무리 통계 ---------- */
const statBooks = () => books.filter(b => !b.sample);
function statsData() {
  const books = statBooks();
  const act = requests.filter(r => r.status !== 'cancel'), rb = act.flatMap(r => r.books || []);
  const by = k => books.filter(b => b.status === k);
  const sQ = l => sumQ(l);
  const inN = resv.filter(r => r.status === 'in').length, nsN = resv.filter(r => r.status === 'noshow').length;
  const cats = CONFIG.cats.map(c => { const l = books.filter(b => b.cat === c); return { c, n: l.length, done: l.filter(b => b.status === 'done').length, wish: l.reduce((a, b) => a + wn(b), 0) }; }).filter(x => x.n);
  const top = [...books].sort((a, b) => wn(b) - wn(a)).filter(b => wn(b) > 0).slice(0, 5);
  const sess = SESS.map((x, i) => { const l = resv.filter(r => r.session === x.id); return { lab: `${i + 1}세션 ${x.a}`, n: l.length, in: l.filter(r => r.status === 'in').length, ns: l.filter(r => r.status === 'noshow').length }; });
  const lines = [
    `[바자르 책방 결과] ${R.date || ''}`,
    `나눔 신청 ${act.length}건 (책 ${rb.length}종 ${sQ(rb)}권)`,
    `등록된 책 ${books.length}종 ${sQ(books)}권 / 나눔 가능 ${by('left').length}종 · 예약됨 ${by('hold').length}종 · 나눔 완료 ${by('done').length}종 ${sQ(by('done'))}권`,
    `입장 예약 ${resv.length}명 / 입장 ${inN}명 · 노쇼 ${nsN}명 · 아직 ${resv.length - inN - nsN}명`,
    `찜 합계 ${books.reduce((a, b) => a + wn(b), 0)}회`,
    ...cats.map(x => `${x.c}: ${x.n}종 중 ${x.done}종 나눔 완료 (찜 ${x.wish})`),
  ];
  return { act, rb, by, inN, nsN, cats, top, sess, text: lines.join('\n'), sQ };
}
function statsAdmin() {
  const books = statBooks(), d = statsData(), box = (k, v, sub) => `<div class="stbox"><span class="small">${k}</span><b>${v}</b>${sub ? `<span class="small">${sub}</span>` : ''}</div>`;
  return `<div class="card2" style="margin-top:0"><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:12px"><h3 style="margin:0">지금까지 숫자</h3><button class="btn" data-copy="${esc(d.text)}" data-copymsg="통계를 복사했어요. 보고서에 붙여 넣으세요." style="margin-left:auto">요약 복사</button></div>
  <div class="stgrid">${box('나눔 신청', d.act.length + '건', `책 ${d.rb.length}종 ${d.sQ(d.rb)}권`)}${box('등록된 책', books.length + '종', d.sQ(books) + '권')}${box('나눔 완료', d.by('done').length + '종', d.sQ(d.by('done')) + '권')}${box('입장 예약', resv.length + '명', `입장 ${d.inN} · 노쇼 ${d.nsN}`)}</div>
  <h3 style="margin-top:18px">분류별</h3><table class="bt"><tr><th>분류</th><th>등록</th><th>나눔 완료</th><th>찜</th></tr>${d.cats.map(x => `<tr><td>${esc(x.c)}</td><td>${x.n}종</td><td>${x.done}종</td><td>${x.wish}</td></tr>`).join('') || '<tr><td colspan="4" class="small">아직 책이 없어요.</td></tr>'}</table>
  <h3 style="margin-top:18px">세션별 입장</h3><table class="bt"><tr><th>세션</th><th>예약</th><th>입장</th><th>노쇼</th></tr>${d.sess.map(x => `<tr><td>${esc(x.lab)}</td><td>${x.n}</td><td>${x.in}</td><td>${x.ns}</td></tr>`).join('')}</table>
  <h3 style="margin-top:18px">찜 많은 책 TOP 5</h3>${d.top.length ? '<ol style="margin:0;padding-left:20px">' + d.top.map(b => `<li>${esc(b.title)} <span class="small">♥ ${wn(b)}</span></li>`).join('') + '</ol>' : '<p class="small">아직 찜이 없어요.</p>'}</div>
  <div class="card2"><h3>바자르 끝난 뒤 정리</h3><p class="small" style="margin:-6px 0 10px">신청 동의 때 '바자르가 끝나면 삭제'라고 약속했어요. 위 '요약 복사'로 숫자를 남긴 다음 지워 주세요. 등록된 책·예약·통계 숫자 중 책과 예약은 그대로 남아요.</p><button class="btn" data-purgeall="1">나눔 신청 전부 지우기 (이름·전화번호)</button></div>`;
}

function priceAdmin() {
  return `<div class="card2" style="margin-top:0"><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding-bottom:12px;margin-bottom:12px;border-bottom:1px solid var(--line)"><button class="btn ${meta.hidePrice ? 'p' : ''}" data-hp="1">${meta.hidePrice ? '가격 다시 보이게 하기' : '가격 한 번에 숨기기'}</button><b>${meta.hidePrice ? '지금 학생에게 가격이 숨겨져 있어요' : '지금 가격이 모두에게 보여요'}</b></div>${meta.hidePrice ? '<p class="small" style="margin:-4px 0 12px">학생 화면의 모든 책 가격과 나눔 안내의 가격표가 \'가격 비공개\'로 바뀌어요. 정해 둔 가격은 그대로 저장돼 있고, 관리자 화면에는 그대로 보여요.</p>' : ''}<h3>일괄 할인</h3><p class="small" style="margin:-6px 0 10px">모든 책 가격을 같은 비율로 깎아서 보여 줘요. '500원', '500', '₩1,000'처럼 숫자가 들어간 가격을 깎고, '무료'나 '가격 미정'은 그대로예요. 계산 결과는 10원 단위로 반올림해요. 원래 가격은 지워지지 않아서 해제하면 바로 돌아와요.</p><div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding-bottom:14px;margin-bottom:14px;border-bottom:1px solid var(--line)"><input id="discIn" type="number" inputmode="numeric" min="1" max="99" step="1" value="${discPct() || ''}" placeholder="예: 20" style="width:90px"><b>% 할인</b><button class="btn p" id="discSave">적용</button><button class="btn" id="discOff">할인 해제</button><span class="small">${discPct() ? `지금 ${discPct()}% 할인 중` : '지금 할인 없음'}</span></div><h3>책 상태별 가격</h3><p class="small" style="margin:-6px 0 12px">여기서 정한 가격이 모든 책에 적용돼요. 비워 두면 '가격 미정'. 예: 500원, 1,000원, 무료</p>
  <div class="fm" style="max-width:420px">${CONFIG.conds.map((c, i) => `<label>${esc(c)}<input data-pc="${esc(c)}" maxlength="20" value="${esc((meta.price && meta.price[c]) || '')}" placeholder="${esc(CONFIG.price[c] && CONFIG.price[c] !== '미정' ? CONFIG.price[c] : '가격 미정')}"></label>`).join('')}
  <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn p" id="priceSave">가격 저장</button><button class="btn" id="priceFree">전부 무료로</button></div></div>
  <p class="small" style="margin:14px 0 0">책 한 권만 다른 가격으로 하고 싶으면, 그 책의 '수정'에서 '이 책 가격'을 적으면 그게 우선이에요.</p></div>`;
}
function resvAdmin() {
  const cap = meta.cap || R.defaultCap;
  const offBtn = `<button class="btn ${meta.off ? 'p' : ''}" id="toggleOff">${meta.off ? '예약 기능 다시 켜기' : '예약 기능 끄기'}</button>`;
  if (meta.off) return `<div class="card2" style="margin-top:0"><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center">${offBtn}<b>예약 기능 꺼짐</b></div>
  <p style="margin:10px 0 0">학생 화면에는 <b>"예약 없이 입장 가능합니다"</b>가 떠요. 메뉴 이름도 '입장 안내'로 바뀌어요.</p>
  <p class="small" style="margin:6px 0 0">이미 받은 예약 ${resv.length}명은 지워지지 않고 남아 있어요. 다시 켜면 그대로 보여요.</p></div>`;
  return `<div class="card2" style="margin-top:0"><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding-bottom:12px;margin-bottom:12px;border-bottom:1px solid var(--line)">${offBtn}<span class="small">사람이 적으면 끄세요. 끄면 예약 없이 입장하는 안내로 바뀌어요.</span></div><div class="ctl" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center">
  <b>모든 세션 한 번에</b>
  <button class="btn" data-sm="*|auto">전체 자동</button><button class="btn p" data-sm="*|open">전체 열기</button><button class="btn" data-sm="*|closed">전체 닫기</button><button class="btn" data-sm="*|time">전체 시간 지정</button>${schedEdit === '*' ? schedForm('*') : ''}
  <label style="display:flex;gap:6px;align-items:center;font-size:14px">세션당 인원 <input id="capIn" type="number" min="1" max="60" value="${cap}" style="width:76px;min-height:40px;border:1px solid var(--line);border-radius:4px;padding:0 8px;background:var(--bg)"></label><button class="btn" id="capSave">저장</button>
  <span class="small">총 ${resv.length}명 예약</span><button class="btn" id="resetResv" style="margin-left:auto">예약 전체 지우기</button></div>
  <p class="small" style="margin:8px 0 0"><b>자동</b> = 세션 시작 ${AUTO_MIN}분 전에 열리고 시작하면 닫혀요. <b>열기</b> = 시작 전까지 지금부터 받아요. <b>닫기</b> = 받지 않아요. <b>시간 지정</b> = 정한 날짜·시각에 열리고, 정한 때(비우면 세션 시작)에 닫혀요. 세션이 시작되면 어떤 설정이어도 닫혀요. 현장 추가는 정원을 넘겨도 들어가요.</p></div>
  ${SESS.map((x, i) => { const l = resv.filter(r => r.session === x.id); return `<div class="req" style="margin-top:12px"><div class="top"><b>${i + 1}세션 ${x.a}–${x.b}</b>${modeBtns(x)}<span class="st ${sessState(x) === 'open' ? 'left' : 'done'}">${{ open: '받는 중', before: '자동 대기', closed: '닫힘', past: '지난 세션' }[sessState(x)]}</span><span class="small">${l.length}/${cap}명 · 입장 ${l.filter(r => r.status === 'in').length} · 노쇼 ${l.filter(r => r.status === 'noshow').length}</span></div>
  ${l.length ? `<table><tr><th>이름</th><th>예약 시각</th><th>상태</th><th></th></tr>${l.map(r => `<tr><td><b>${esc(r.name)}</b></td><td>${when(r.created)}</td><td><select data-vs="${esc(r.id)}" style="min-height:36px;border:1px solid var(--line);border-radius:4px;background:var(--bg)">${[['ok', '확정'], ['in', '입장'], ['noshow', '노쇼']].map(([k, v]) => `<option value="${k}" ${k === r.status ? 'selected' : ''}>${v}</option>`).join('')}</select></td><td><button data-vdel="${esc(r.id)}">반려</button></td></tr>`).join('')}</table>` : '<p class="small">아직 예약이 없어요.</p>'}
  <div class="ctl"><input data-walk="${x.id}" maxlength="10" placeholder="현장 추가 이름" style="min-height:36px;border:1px solid var(--line);border-radius:4px;padding:0 8px;background:var(--bg);font-size:15px;width:150px"><button data-walkadd="${x.id}">추가</button></div></div>`; }).join('')}`;
}

/* ---------- 안내 ---------- */
function guide() {
  const steps = [['책 찾기', '검색창이나 분류 메뉴로 필요한 책을 찾아요.'], ['찜해 두기', '마음에 드는 책을 찜하면 이 폰에서 다시 볼 수 있어요.'], ['바자르 방문', `${CONFIG.date} · ${CONFIG.place}에서 책을 직접 확인해요.`], ['내 책 나누기', '"책 나눔 신청"에 전화번호와 책 상태를 적으면 협동조합이 연락하고 가지러 가요.']];
  return `<h1 style="font-size:clamp(28px,4vw,40px);margin:0 0 6px">나눔 안내</h1><p class="small" style="margin:0 0 20px">바자르(BAZAR)는 협동조합이 학생 중고 물품을 모아 다시 나누는 사업이에요.</p>
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">${steps.map((s, i) => `<div style="border:1px solid var(--line);border-top:4px solid var(--blue);border-radius:6px;padding:16px"><b style="color:var(--blue)">${i + 1}단계</b><h3 style="margin:4px 0">${s[0]}</h3><p style="margin:0;font-size:15px">${esc(s[1])}</p></div>`).join('')}</div>
  <h2 style="margin-top:32px">책 상태별 가격</h2>${meta.hidePrice && !admin ? '<p class="small" style="margin:0">가격은 아직 공개하지 않았어요. 현장에서 안내해요.</p><div hidden>' : '<div>'}<table style="border-collapse:collapse;width:100%;max-width:520px">${CONFIG.conds.map(c => `<tr><td style="padding:10px;border-bottom:1px solid var(--line)">${esc(c)}</td><td style="padding:10px;border-bottom:1px solid var(--line);font-weight:700">${condPrice(c) ? discTxt(condPrice(c)) : '미정'}</td></tr>`).join('')}</table>
  <p class="small">책마다 가격이 따로 정해진 경우 책 상세 화면의 가격이 우선이에요.</p></div>`;
}

/* ---------- 그리기 ---------- */
function render() {
  pending = false;
  const h = location.hash.slice(1) || 'home';
  document.querySelectorAll('#catNav a').forEach(a => a.classList.toggle('on',
    (h === 'home' && a.dataset.nav === 'home') || (h === 'list' && a.dataset.c !== undefined && (a.dataset.c === '' ? !view.cat.length && !view.sub.length : view.cat.length === 1 && view.cat[0] === a.dataset.c)) || ((h === 'guide' || h === 'apply' || h === 'resv') && a.getAttribute('href') === '#' + h)));
  const body = (!loaded && ['home', 'list', 'book', 'wish'].includes(h)) || (!loadedResv && h === 'resv') ? '<p class="small">책 목록 불러오는 중…</p>'
    : h === 'list' ? list() : h === 'wish' ? list('찜한 책') : h === 'book' ? detail() : h === 'guide' ? guide()
    : h === 'apply' ? apply() : h === 'resv' ? resvView() : h === 'mine' ? mineView() : h === 'admin' ? adminView() : home();
  const rail = loaded && ['home', 'list', 'wish', 'book', ''].includes(h) ? popRail() : '';
  $('#app').innerHTML = rail ? `<div class="withrail"><div class="mainc">${body}</div>${rail}</div>` : body;
  $('#wishN').textContent = wish.length;
  document.querySelectorAll('a[href="#resv"]').forEach(a => { a.textContent = meta.off ? '입장 안내' : '입장 예약'; });
  document.body.classList.toggle('admin', admin);
  $('#adminBtn').textContent = admin ? '관리자 나가기' : '관리자';
  renderNotice();
  const hp = $('#hpBtn'); if (hp) hp.textContent = meta.hidePrice ? '가격 다시 보이게' : '가격 숨기기';
  const nn = requests.filter(r => r.status === 'new').length;
  $('#newN').textContent = nn ? `(새 ${nn})` : '';
}
// 데이터가 바뀌었을 때: 입력 중이면 끝날 때까지 기다렸다가 다시 그림
function refresh() {
  const h = location.hash.slice(1);
  const a = document.activeElement;
  if (h === 'apply' || $('#dlgBook').open || (a && $('#app').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName))) { pending = true; return; }
  render();
}
document.addEventListener('focusout', () => setTimeout(() => { if (pending && location.hash !== '#apply') refresh(); }, 50));

/* ---------- 클릭 ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('#cancelMy,[data-sched],[data-schedx],[data-purgeall],[data-regall],[data-regdone],[data-fsid],[data-fst],[data-fbk],[data-fwalk],[data-bn],[data-nadd],[data-nsave],[data-nshow],[data-ndel],[data-hp],[data-sm],[data-qans],[data-qdel],#priceSave,#priceFree,#discSave,#discOff,#toggleOff,[data-rsv],[data-at],[data-vdel],[data-walkadd],#toggleOpen,#capSave,#resetResv,#clearMy,[data-s2],[data-c],[data-g],[data-b],[data-wish],[data-sort],[data-edit],[data-del],[data-close],[data-rf],[data-copy],[data-rdel],[data-tobook],[data-purge],[data-rmrow],#reset,#fltBtn,#addBook,#clearSample,#adminBtn,#addRow,#again');
  if (!t) return;
  if (t.dataset.c !== undefined) { view = { ...view, q: '', cat: t.dataset.c ? [t.dataset.c] : [], sub: t.dataset.s ? [t.dataset.s] : [], cond: [] }; $('#q').value = ''; if (location.hash === '#list') render(); }
  if (t.dataset.at) { adminTab = t.dataset.at; render(); }
  if (t.dataset.fsid) { fieldSid = t.dataset.fsid; fieldQ = ''; $('#fResv').innerHTML = fieldResvHTML(); }
  if (t.dataset.fst) {
    const [id, st] = t.dataset.fst.split('|');
    try { await db.updateResv(id, { status: st }); } catch (err) { toast('저장 실패: ' + (err.code || err.message)); }
  }
  if (t.dataset.fbk) {
    const [id, st] = t.dataset.fbk.split('|');
    try { await db.updateBook(id, { status: st }); } catch (err) { toast('저장 실패: ' + (err.code || err.message)); }
  }
  if (t.dataset.fwalk) {
    const inp = $('#fwalkName'), nm = inp.value.trim();
    if (nm.length < 2) return toast('이름을 2글자 이상 적어 주세요.');
    try { const id = await db.reserve(nm, t.dataset.fwalk, meta.cap || R.defaultCap, true); await db.updateResv(id, { status: 'in' }); toast(nm + ' 입장 처리했어요.'); } catch (err) { toast('실패: ' + (err.code || err.message)); }
  }
  if (t.dataset.qans) {
    const id = t.dataset.qans, v = ($('#qa_' + id)?.value || '').trim().slice(0, 500);
    t.disabled = true;
    try { await db.answerQna(id, v); toast(v ? '답변을 저장했어요.' : '답변을 지웠어요.'); } catch (err) { toast('저장 못 했어요: ' + (err.code || err.message)); t.disabled = false; }
  }
  if (t.dataset.qdel) {
    if (!confirm('이 문의를 지울까요?')) return;
    try { await db.deleteQna(t.dataset.qdel); toast('문의를 지웠어요.'); } catch (err) { toast('지우지 못했어요: ' + (err.code || err.message)); }
  }
  if (t.dataset.bn || t.dataset.nadd || t.dataset.nsave || t.dataset.nshow || t.dataset.ndel) {
    const n = noticeData(); let items = n.items.slice(), on = n.on, ok = '';
    const bad = m => { const e = $('#nMsg'); if (e) e.textContent = m; else toast(m); };
    if (t.dataset.bn) { on = !on; ok = on ? '배너를 다시 보이게 했어요.' : '배너를 가렸어요.'; }
    else if (t.dataset.nadd) {
      const text = $('#n_text').value.trim(), link = $('#n_link').value.trim();
      if (text.length < 2) return bad('공지 내용을 2글자 이상 적어 주세요.');
      if (!okLink(link)) return bad('주소는 https://로 시작하거나 #resv 같은 형식이어야 해요.');
      items.unshift({ id: 'n' + Date.now(), text, link, show: true }); on = true; ok = '공지를 올렸어요.';
    } else {
      const id = t.dataset.nsave || t.dataset.nshow || t.dataset.ndel, i = items.findIndex(x => x.id === id); if (i < 0) return;
      if (t.dataset.nsave) {
        const text = ($('#nt_' + id).value || '').trim(), link = ($('#nl_' + id).value || '').trim();
        if (text.length < 2) return toast('공지 내용을 2글자 이상 적어 주세요.');
        if (!okLink(link)) return toast('주소는 https://로 시작하거나 #resv 같은 형식이어야 해요.');
        items[i] = { ...items[i], text, link }; ok = '공지를 고쳤어요.';
      } else if (t.dataset.nshow) { items[i] = { ...items[i], show: items[i].show === false }; ok = items[i].show ? '공지를 보이게 했어요.' : '공지를 숨겼어요.'; }
      else {
        if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = '한 번 더 누르면 삭제'; t.style.color = 'var(--red)'; return; }
        items.splice(i, 1); ok = '공지를 지웠어요.';
      }
    }
    try { await db.setMeta({ notice: { on, items } }); toast(ok); } catch (err) { toast('저장하지 못했어요: ' + (err.code || err.message)); }
  }
  if (t.dataset.hp) {
    const hide = !meta.hidePrice;
    try { await db.setMeta({ hidePrice: hide }); toast(hide ? '가격을 숨겼어요. 학생 화면에 \'가격 비공개\'로 떠요.' : '가격을 다시 보이게 했어요.'); } catch (err) { toast('바꾸지 못했어요: ' + (err.code || err.message)); }
  }
  if (t.id === 'discSave' || t.id === 'discOff') {
    const v = t.id === 'discOff' ? 0 : Math.round(Number($('#discIn').value));
    if (t.id === 'discSave' && !(v >= 1 && v <= 99)) { toast('할인율은 1~99 사이 숫자로 적어 주세요.'); return; }
    try { await db.setMeta({ disc: v }); toast(v ? v + '% 할인을 적용했어요. 모든 화면에 바로 반영돼요.' : '할인을 해제했어요.'); } catch (err) { toast('저장하지 못했어요: ' + (err.code || err.message)); }
  }
  if (t.id === 'priceSave' || t.id === 'priceFree') {
    const pr = {}; document.querySelectorAll('[data-pc]').forEach(i => { pr[i.dataset.pc] = t.id === 'priceFree' ? '무료' : i.value.trim().slice(0, 20); });
    try { await db.setMeta({ price: pr }); toast('가격을 저장했어요. 모든 화면에 바로 반영돼요.'); } catch (err) { toast('저장 실패: ' + err.message); }
  }
  if (t.dataset.rsv) {
    if (!resvOk) { $('#rguide').open = true; $('#resvMsg').textContent = '예약 방법을 다 읽고 "위 내용을 다 읽었어요"에 체크해 주세요.'; $('#rguide').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    resvSid = t.dataset.rsv; $('#rvTitle').textContent = `${SESS.findIndex(s => s.id === resvSid) + 1}세션 ${sessLabel(resvSid)} 예약`; $('#rvName').value = ''; $('#rvMsg').textContent = ''; $('#dlgResv').showModal();
  }
  if (t.id === 'cancelMy') {
    if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = '정말 취소 — 한 번 더 누르기'; t.style.color = 'var(--red)'; return; }
    const mineR = myResv && resv.find(x => x.id === myResv.id); if (!mineR) return;
    t.disabled = true;
    try { await db.cancelResv(mineR); myResv = null; save('bz_myresv', null); toast('예약을 취소했어요.'); render(); }
    catch (err) { t.disabled = false; toast('취소하지 못했어요. 협동조합에 말해 주세요. (' + (err.code || err.message) + ')'); }
  }
  if (t.id === 'clearMy') { myResv = null; save('bz_myresv', null); render(); }
  if (t.id === 'toggleOff') {
    if (!meta.off && !t.dataset.sure) { t.dataset.sure = '1'; t.textContent = '정말 끄기 — 한 번 더 누르기'; t.style.color = 'var(--red)'; return; }
    const turnOff = !meta.off; try { await db.setMeta({ off: turnOff, cap: meta.cap || R.defaultCap }); toast(turnOff ? '예약 기능을 껐어요. 예약 없이 입장 안내가 떠요.' : '예약 기능을 다시 켰어요.'); } catch (err) { toast('저장 실패: ' + err.message); }
  }
  if (t.dataset.schedx) { schedEdit = null; render(); }
  if (t.dataset.sched) {
    const sid = t.dataset.sched, o = fromInput($('#schO').value), c = fromInput($('#schC').value);
    if (!o || isNaN(o)) return toast('열리는 날짜와 시각을 정해 주세요.');
    if (isNaN(c) || (c && c <= o)) return toast('닫히는 때는 열리는 때보다 뒤여야 해요.');
    const ids = sid === '*' ? SESS.map(x => x.id) : [sid];
    const sched = { ...(meta.sched || {}) }, sess = { ...(meta.sess || {}) };
    ids.forEach(id => { sched[id] = { o, c: c || 0 }; sess[id] = 'time'; });
    try { await db.setMeta({ sched, sess, cap: meta.cap || R.defaultCap, off: !!meta.off }); schedEdit = null; toast(`${sid === '*' ? '모든 세션' : sessLabel(sid) + ' 세션'}: ${fmtDT(o)}에 열려요${c ? `, ${fmtDT(c)}에 닫혀요` : ''}.`); render(); }
    catch (err) { toast('저장하지 못했어요: ' + (err.code || err.message)); }
  }
  if (t.dataset.sm && t.dataset.sm.endsWith('|time')) { schedEdit = t.dataset.sm.split('|')[0]; render(); return; }
  if (t.dataset.sm) {
    const [sid, mode] = t.dataset.sm.split('|'); schedEdit = null;
    const sess = sid === '*' ? Object.fromEntries(SESS.map(x => [x.id, mode])) : { ...(meta.sess || {}), [sid]: mode };
    try { await db.setMeta({ sess, cap: meta.cap || R.defaultCap, off: !!meta.off }); toast(sid === '*' ? `모든 세션을 '${MODE_TXT[mode]}'로 바꿨어요.` : `${sessLabel(sid)} 세션: ${MODE_TXT[mode]}`); }
    catch (err) { toast('바꾸지 못했어요: ' + (err.code || err.message)); }
  }
  if (t.id === 'capSave') { const c = Math.max(1, Math.min(60, parseInt($('#capIn').value, 10) || R.defaultCap)); try { await db.setMeta({ cap: c, off: !!meta.off }); toast(`세션당 ${c}명으로 저장했어요.`); } catch (err) { toast('저장 실패: ' + err.message); } }
  if (t.id === 'resetResv') {
    if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = `${resv.length}명 다 지우기 — 한 번 더 누르기`; t.style.color = 'var(--red)'; return; }
    try { await db.resetResv(resv, SESS.map(s => s.id)); toast('예약을 모두 지웠어요.'); } catch (err) { toast('실패: ' + err.message); }
  }
  if (t.dataset.vdel) {
    const v = resv.find(x => x.id === t.dataset.vdel); if (!v) return;
    if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = '한 번 더'; t.style.color = 'var(--red)'; return; }
    try { await db.rejectResv(v); toast('반려했어요. 자리가 다시 열렸어요.'); } catch (err) { toast('실패: ' + err.message); }
  }
  if (t.dataset.walkadd) {
    const sid = t.dataset.walkadd, inp = document.querySelector(`[data-walk="${sid}"]`), nm = inp.value.trim();
    if (nm.length < 2) return toast('이름을 2글자 이상 적어 주세요.');
    try { await db.reserve(nm, sid, meta.cap || R.defaultCap, true); inp.value = ''; toast('현장 추가했어요.'); } catch (err) { toast('실패: ' + err.message); }
  }
  if (t.dataset.s2 !== undefined) { view.sub = t.dataset.s2 ? [t.dataset.s2] : []; render(); }
  if (t.dataset.b) { view.book = t.dataset.b; if (location.hash === '#book') render(); }
  if (t.dataset.wish) {
    e.preventDefault(); const id = t.dataset.wish, had = wish.includes(id);
    wish = had ? wish.filter(x => x !== id) : [...wish, id]; save('bz_wish', wish); render();
    db.changeWish(id, had ? -1 : 1).catch(err => {
      if (had) return; // 내리기 실패는 조용히 넘어감(숫자가 이미 0일 수 있음)
      wish = wish.filter(x => x !== id); save('bz_wish', wish); render(); toast('찜을 못 했어요: ' + (err.code || err.message));
    });
  }
  if (t.dataset.sort) { view.sort = t.dataset.sort; render(); }
  if (t.id === 'reset') { view = { ...view, q: '', cat: [], sub: [], cond: [], status: ['left', 'hold'] }; render(); }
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
  if (t.id === 'addRow') { syncRows(); if (rows.length >= MAX_ROWS) return toast(`사진 용량 때문에 한 번에 ${MAX_ROWS}종까지 신청할 수 있어요. 더 있으면 신청을 한 번 더 해 주세요.`); rows.push(blankRow()); $('#rows').innerHTML = rowsHTML(); $('#rowN').textContent = rows.length + '종'; document.querySelector('.brow:last-child .r_title').focus(); }
  if (t.dataset.rmrow) { syncRows(); rows.splice(+t.dataset.rmrow, 1); $('#rows').innerHTML = rowsHTML(); $('#rowN').textContent = rows.length + '종'; }
  if (t.id === 'again') { applied = false; rows = [blankRow()]; render(); }
  if (t.dataset.rf) { reqFilter = t.dataset.rf; render(); }
  if (t.dataset.copy) { try { await copyText(t.dataset.copy); toast(t.dataset.copymsg || '번호를 복사했어요.'); } catch (err) { toast(t.dataset.copymsg ? '복사가 안 돼요. 이 기기에서는 화면 글자를 직접 골라 복사해 주세요.' : '복사가 안 돼요. 번호를 길게 눌러 복사해 주세요.'); } }
  if (t.dataset.rdel) {
    if (t.dataset.sure) { try { await db.deleteRequest(t.dataset.rdel); toast('신청을 지웠어요.'); } catch (err) { toast('삭제 실패: ' + err.message); } }
    else { t.dataset.sure = '1'; t.textContent = '한 번 더 누르면 삭제'; t.style.color = 'var(--red)'; }
  }
  if (t.dataset.regall || t.dataset.regdone) {
    const list = t.dataset.regdone ? requests.filter(r => r.status === 'done' && (r.books || []).some(b => !b.reg)) : requests.filter(r => r.id === t.dataset.regall);
    const cnt = list.reduce((a, r) => a + (r.books || []).filter(b => !b.reg).length, 0);
    if (!cnt) return toast('새로 등록할 책이 없어요.');
    if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = `책 ${cnt}종 등록 — 한 번 더 누르기`; t.style.color = 'var(--red)'; return; }
    t.disabled = true; let n = 0;
    try { for (const q of list) n += await regBooks(q); toast(`책 ${n}종을 등록했어요. 모두에게 보여요.`); }
    catch (err) { toast(`${n}종 등록하고 멈췄어요: ` + (err.code || err.message) + ' (다시 누르면 이어서 해요)'); }
    t.disabled = false;
  }
  if (t.dataset.purge) {
    const old = requests.filter(r => r.status === 'done' || r.status === 'cancel');
    if (!old.length) return toast('지울 신청이 없어요.');
    if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = `${old.length}건 지우기 — 한 번 더 누르기`; t.style.color = 'var(--red)'; return; }
    let n = 0; try { for (const r of old) { await db.deleteRequest(r.id); n++; } toast(`${n}건을 지웠어요.`); } catch (err) { toast(`${n}건 지우고 멈췄어요: ` + (err.code || err.message)); }
  }
  if (t.dataset.purgeall) {
    if (!requests.length) return toast('지울 신청이 없어요.');
    if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = `신청 ${requests.length}건(전화번호 포함) 전부 지우기 — 한 번 더`; t.style.color = 'var(--red)'; return; }
    const all = [...requests]; let n = 0; t.disabled = true;
    try { for (const r of all) { await db.deleteRequest(r.id); n++; } toast(`신청 ${n}건을 모두 지웠어요.`); } catch (err) { toast(`${n}건 지우고 멈췄어요: ` + (err.code || err.message) + ' (다시 누르면 이어서 해요)'); t.disabled = false; }
  }
  if (t.dataset.tobook) { const q = requests.find(r => r.id === t.dataset.tobook); const b = q && q.books[+t.dataset.i]; if (b) { openBook(null, { title: b.title, cat: b.cat, sub: b.sub || '', subj: '', cond: b.cond, note: b.note, qty: qty(b), intro: [b.desc, b.how ? '풀이·필기: ' + b.how : ''].filter(Boolean).join('\n') }); regSrc = { id: q.id, i: +t.dataset.i }; } }
});

/* ---------- 입력 변화 ---------- */
document.addEventListener('input', e => {
  if (e.target.id === 'fq') { fieldQ = e.target.value; const el = $('#fResv'); if (el) { el.innerHTML = fieldResvHTML(); const n = $('#fq'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }
  if (e.target.id === 'fbq') { fieldBq = e.target.value; const el = $('#fBooks'); if (el) el.innerHTML = fieldBooksHTML(); }
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'resvOk') { resvOk = t.checked; save('bz_resv_ok', resvOk); if (resvOk) { $('#resvMsg').textContent = ''; $('#rguide').open = false; } render(); }
  if (t.dataset.vs) { try { await db.updateResv(t.dataset.vs, { status: t.value }); } catch (err) { toast('저장 실패: ' + err.message); } }
  if (t.dataset.f) { const k = t.dataset.f; view[k] = t.checked ? [...view[k], t.value] : view[k].filter(v => v !== t.value); render(); }
  if (t.dataset.st) { try { await db.updateBook(t.dataset.st, { status: t.value }); } catch (err) { toast('저장 실패: ' + err.message); } }
  if (t.dataset.rs) { try { await db.updateRequest(t.dataset.rs, { status: t.value }); } catch (err) { toast('저장 실패: ' + err.message); } }
  if (t.dataset.amemo !== undefined) { try { await db.updateRequest(t.dataset.amemo, { adminMemo: t.value.slice(0, 200) }); toast('메모를 저장했어요.'); } catch (err) { toast('저장 실패: ' + err.message); } }
});
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.classList && el.classList.contains('r_note')) { const w = el.closest('.brow').querySelector('.r_how_w'); if (w) w.hidden = el.value === '없음'; }
  if (el.classList && el.classList.contains('r_img') && el.files && el.files[0]) {
    const i = [...document.querySelectorAll('.brow')].indexOf(el.closest('.brow')), f = el.files[0], msg = $('#applyMsg');
    if (!/^image\//.test(f.type)) { msg.textContent = '사진 파일만 올릴 수 있어요.'; return; }
    msg.textContent = '사진 줄이는 중…'; syncRows();
    const d = await shrinkPhoto(f);
    if (!d) { msg.textContent = '사진을 처리하지 못했어요. 다른 사진으로 해 주세요.'; return; }
    if (rows[i]) rows[i].img = d; msg.textContent = '';
    $('#rows').innerHTML = rowsHTML();
  }
});
document.addEventListener('click', e => {
  const im = e.target.closest('.thumb,.r_prev'); if (!im) return;
  const o = document.createElement('div'); o.className = 'zoom'; o.innerHTML = `<img src="${im.getAttribute('src')}" alt="책 사진 크게 보기">`; o.onclick = () => o.remove(); document.body.appendChild(o);
});
document.addEventListener('input', e => {
  if (e.target.id === 'q_text') { const c = $('#q_cnt'); if (c) c.textContent = e.target.value.length + '/300'; }
  const t = e.target;
  if (t.id === 'q2') { view.q = t.value; clearTimeout(window._t); window._t = setTimeout(() => { render(); const i = $('#q2'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); }
  if (t.id === 'a_phone') { const d = t.value.replace(/\D/g, '').slice(0, 11); t.value = d.length < 4 ? d : d.length < 8 ? `${d.slice(0, 3)}-${d.slice(3)}` : `${d.slice(0, 3)}-${d.slice(3, d.length - 4)}-${d.slice(-4)}`; }
});
$('#schForm').addEventListener('submit', e => { e.preventDefault(); view = { ...view, q: $('#q').value, cat: [], sub: [], cond: [] }; if (location.hash === '#list') render(); else location.hash = 'list'; });

/* ---------- 신청 보내기 ---------- */
let lastQna = load('bz_lastqna', 0);
document.addEventListener('submit', async e => {
  if (e.target.id === 'qnaForm') {
    e.preventDefault();
    const msg = $('#qMsg'), btn = $('#qBtn'), bid = e.target.dataset.book;
    const name = $('#q_name').value.trim().slice(0, 10), text = $('#q_text').value.trim();
    const fail = m => { msg.textContent = m; };
    if (text.length < 2) return fail('문의 내용을 2글자 이상 적어 주세요.');
    if (/01[016789][-\s]?\d{3,4}[-\s]?\d{4}/.test(text)) return fail('전화번호는 적지 마세요. 문의는 모두에게 보여요.');
    const wait = 30 - Math.floor((Date.now() - lastQna) / 1000);
    if (wait > 0) return fail(`잠시 뒤에 다시 남겨 주세요. (${wait}초)`);
    btn.disabled = true; btn.textContent = '보내는 중…';
    try { await db.addQna({ bookId: bid, name, text }); lastQna = Date.now(); save('bz_lastqna', lastQna); toast('문의를 남겼어요.'); render(); }
    catch (err) { btn.disabled = false; btn.textContent = '문의 남기기'; fail('남기지 못했어요. 잠시 뒤 다시 시도해 주세요. (' + (err.code || err.message) + ')'); }
    return;
  }
  if (e.target.id !== 'applyForm') return;
  e.preventDefault(); syncRows();
  const msg = $('#applyMsg'), btn = $('#applyBtn');
  const name = $('#a_name').value.trim(), phone = $('#a_phone').value.trim(), grade = $('#a_grade').value.trim(), memo = $('#a_memo').value.trim();
  const bks = rows;
  const fail = (m, i) => { msg.textContent = m; if (i >= 0) { const el = document.querySelectorAll('.brow')[i]; if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } };
  if (!name) return fail('이름을 적어 주세요.');
  if (!/^01[016789]-\d{3,4}-\d{4}$/.test(phone)) return fail('전화번호를 010-0000-0000 형식으로 적어 주세요.');
  if (!bks.length) return fail('나눔할 책을 한 권 이상 적어 주세요.');
  for (const [i, r] of rows.entries()) {
    const p = rows.length > 1 ? `${i + 1}번째 책: ` : '';
    if (!r.title) return fail(p + '책 이름이 비어 있어요. 적거나 × 로 빼 주세요.', i);
    if (r.title.length < 2 || GENERIC.includes(r.title.replace(/\s/g, ''))) return fail(p + '"문제집", "수학"처럼 줄이지 말고 책 표지에 적힌 정확한 이름을 적어 주세요.', i);
    if (r.desc.length < 10) return fail(p + '책 설명을 10글자 이상 자세히 적어 주세요. (어떤 책인지, 상태가 어떤지)', i);
    if (r.note !== '없음' && r.how.length < 4) return fail(p + '필기가 있는 책이에요. 얼마나 풀었는지(또는 필기 정도)를 적어 주세요.', i);
  }
  if (new Blob([JSON.stringify(bks)]).size > 940000) return fail('사진 용량이 너무 커요. 책 수를 줄여서 나눠 신청해 주세요.');
  if (!$('#a_agree').checked) return fail('개인정보 수집·이용에 동의해야 신청할 수 있어요.');
  const last = load('bz_last_apply', 0), wait = Math.ceil((last + CONFIG.applyCooldown * 1000 - Date.now()) / 1000);
  if (wait > 0) return fail(`방금 신청을 보냈어요. ${wait}초 뒤에 다시 보낼 수 있어요.`);
  btn.disabled = true; btn.textContent = '보내는 중…'; msg.textContent = '';
  try {
    await db.addRequest({ name, phone, grade, memo, agree: true, books: bks.map(b => ({ title: b.title, cat: b.cat, sub: b.sub || '', cond: b.cond, note: b.note, qty: b.qty, desc: b.desc, how: b.how, img: b.img })) });
    save('bz_last_apply', Date.now());
    mine = [{ at: Date.now(), phone: phone.replace(/-(\d{3,4})-/, '-****-'), books: bks.map(b => ({ title: b.title, cond: b.cond, qty: b.qty })) }, ...mine].slice(0, 20);
    save('bz_mine', mine);
    applied = true; rows = [blankRow()]; render(); scrollTo(0, 0);
  } catch (err) {
    btn.disabled = false; btn.textContent = '나눔 신청 보내기';
    fail('보내지 못했어요. 잠시 뒤 다시 시도해 주세요. (' + (err.code || err.message) + ')');
  }
});

/* ---------- 예약 보내기 ---------- */
$('#resvForm').addEventListener('submit', async e => {
  e.preventDefault();
  const nm = $('#rvName').value.trim().replace(/\s+/g, ' '), msg = $('#rvMsg'), btn = $('#rvBtn');
  if (!/^[가-힣a-zA-Z0-9 ]{2,10}$/.test(nm)) { msg.textContent = '이름은 한글·영어(숫자 가능)로 2~10글자 적어 주세요.'; return; }
  if (myResv && resv.find(x => x.id === myResv.id)) { msg.textContent = '이 기기에서 이미 예약했어요. 한 사람당 한 세션만 돼요.'; return; }
  if (resv.some(x => x.name.replace(/\s/g, '') === nm.replace(/\s/g, ''))) { msg.textContent = '같은 이름으로 이미 예약돼 있어요. 동명이인이면 이름 뒤에 반을 붙여 주세요(예: 김민준2반).'; return; }
  const s = SESS.find(x => x.id === resvSid);
  if (!s || sessState(s) !== 'open') { msg.textContent = '이 세션은 지금 예약할 수 없어요.'; return; }
  btn.disabled = true; btn.textContent = '예약 중…';
  try {
    const id = await db.reserve(nm, resvSid, meta.cap || R.defaultCap, false);
    myResv = { id, name: nm, session: resvSid, at: Date.now() }; save('bz_myresv', myResv);
    $('#dlgResv').close(); toast(`${sessLabel(resvSid)} 예약 완료!`); render();
  } catch (err) {
    msg.textContent = err.message === 'FULL' ? '방금 자리가 다 찼어요. 다른 세션을 골라 주세요.' : '예약하지 못했어요. 잠시 뒤 다시 해 주세요. (' + (err.code || err.message) + ')';
  }
  btn.disabled = false; btn.textContent = '예약하기';
});

/* ---------- 관리자 로그인 ---------- */
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault(); $('#pwMsg').textContent = '';
  try { await db.login($('#email').value.trim(), $('#pw').value); $('#dlgLogin').close(); toast('관리자로 들어왔어요.'); }
  catch (err) { $('#pwMsg').textContent = err.message; }
});

/* ---------- 책 등록·수정 ---------- */
const fill = (sel, arr) => { $(sel).innerHTML = opt(arr); };
fill('#f_cat', CONFIG.cats); fill('#f_cond', CONFIG.conds);
const syncSub = cur => { const l = SUBS[$('#f_cat').value]; $('#subRow').classList.toggle('hide', !l); $('#f_sub').innerHTML = l ? opt(l, cur) : ''; };
$('#f_cat').addEventListener('change', () => syncSub());
let editing = null;
function openBook(id, pre) {
  regSrc = null;
  editing = id ? books.find(b => b.id === id) : null;
  const b = editing || pre || {};
  $('#bookTitle').textContent = editing ? '책 수정' : '책 등록'; $('#bookMsg').textContent = '';
  $('#f_title').value = b.title || ''; $('#f_subj').value = b.subj || ''; $('#f_intro').value = b.intro || b.memo || ''; $('#f_price').value = b.price || '';
  $('#f_cat').value = b.cat || CONFIG.cats[0]; syncSub(b.sub); $('#f_cond').value = b.cond || CONFIG.conds[0]; $('#f_note').value = b.note || '없음'; $('#f_qty').value = qty(b); $('#f_img').value = '';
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
    const sub = SUBS[$('#f_cat').value] ? $('#f_sub').value : '';
    const d = { title: $('#f_title').value.trim(), cat: $('#f_cat').value, sub, subj: $('#f_subj').value.trim() || sub, cond: $('#f_cond').value, note: $('#f_note').value, qty: Math.max(1, Math.min(99, parseInt($('#f_qty').value, 10) || 1)), intro: $('#f_intro').value.trim().slice(0, 1000), memo: '', price: $('#f_price').value.trim().slice(0, 20) };
    if (!d.title) throw new Error('책 이름을 적어 주세요.');
    if (img) d.img = img;
    if (editing) await db.updateBook(editing.id, d);
    else {
      await db.addBook({ ...d, img: d.img || '', status: 'left', sample: false });
      const q = regSrc && requests.find(r => r.id === regSrc.id);  // 신청에서 '책으로 등록'한 거면 그 책에 등록됨 표시
      if (q && q.books && q.books[regSrc.i]) { try { await db.updateRequest(q.id, { books: q.books.map((b, k) => k === regSrc.i ? { ...b, reg: true } : b) }); } catch (e) {} }
      regSrc = null;
    }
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
  if (!live) { const w = document.createElement('div'); w.className = 'testbar'; w.innerHTML = '<div class="wrap"><b>테스트 모드</b> 지금 바꾼 내용은 <b>이 기기에만</b> 저장돼요. 다른 기기와 공유하려면 config.js에 Firebase 정보를 넣어야 해요.</div>'; document.body.prepend(w); }
  $('#modeFoot').textContent = db.state.error || (live ? '' : '테스트 모드로 실행 중이에요. config.js에 Firebase 정보를 넣으면 모두가 같은 목록을 봐요.');
  db.watchBooks(list => { books = list; loaded = true; refresh(); }, err => { loaded = true; toast('책 목록을 못 불러왔어요: ' + err.code); refresh(); });
  db.watchMeta(m => { meta = m; refresh(); });
  db.watchWish(o => { wcnt = o; refresh(); }, err => { if (admin) toast('찜 수를 못 불러왔어요: ' + err.code + ' (firestore.rules를 다시 게시했는지 확인)'); });
  db.watchQna(l => { qna = l; refresh(); }, err => { if (admin) toast('문의를 못 불러왔어요: ' + err.code + ' (firestore.rules를 다시 게시했는지 확인)'); });
  db.watchResv(l => { resv = l; loadedResv = true; refresh(); }, err => { loadedResv = true; toast('예약 현황을 못 불러왔어요: ' + err.code); refresh(); });
  setInterval(() => { if (location.hash === '#resv') refresh(); }, 30000);
  db.onAuth(isAdm => {
    admin = isAdm;
    if (stopReq) { stopReq(); stopReq = null; requests = []; }
    if (admin) stopReq = db.watchRequests(list => { requests = list; refresh(); }, err => toast('신청 목록을 못 불러왔어요: ' + err.code + ' (보안 규칙의 관리자 이메일 확인)'));
    render();
  });
  render();
})();
