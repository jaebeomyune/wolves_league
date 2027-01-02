// ON THE ICE 홈페이지 (2026-12-10). 로그인 없이 모든 리그 결과를 봄. 앱(로그인 후 서비스)과 같은 Firebase 데이터를 씀
// - 기록: public/league (관리자 저장 때마다 앱이 갱신, 심판 이름 없음) / 뉴스: news (+ 글 속 사진 imgs)
// - 페이지마다 <body data-page="..."> → 아래 PAGES의 함수가 그림
// - /preview/ 아래에서는 초안: 최고관리자 로그인일 때만 보임, 로그인 버튼은 지금 앱(/)으로
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-app.js';
import { getAuth, onAuthStateChanged, connectAuthEmulator, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js';
import { getFirestore, connectFirestoreEmulator, doc, getDoc, collection, query, orderBy, limit, getDocs, writeBatch, serverTimestamp, updateDoc, deleteDoc } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';

const app = initializeApp({
  apiKey: 'AIzaSyCaZ2XVZztkgnqly98ua3ul9Utoy26iD3o',
  appId: '1:969420091528:web:8b2335c89923170d8eaf3d',
  messagingSenderId: '969420091528',
  projectId: 'wolves-league',
  authDomain: 'wolves-league.firebaseapp.com',
  storageBucket: 'wolves-league.firebasestorage.app',
});
const auth = getAuth(app), db = getFirestore(app);
// 내 맥 미리보기(127.0.0.1): 로컬 에뮬레이터(백업 데이터), ?emu=이메일이면 그 계정으로 로그인
if (location.hostname === '127.0.0.1') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const emu = new URLSearchParams(location.search).get('emu');
  if (emu) signInWithEmailAndPassword(auth, emu, 'emu-pass').catch(console.error);
}

/* ---------- 주소 ---------- */
const PREVIEW = location.pathname.startsWith('/preview/');
const BASE = PREVIEW ? '/preview/' : '/';
const APP = PREVIEW ? '/' : '/app/'; // 로그인하면 쓰는 지금 서비스
const ASSET = APP + 'assets/assets/';
const params = new URLSearchParams(location.search);
// card: 리그 선택 바 버튼 이름 (앱 로그인 리그 카드와 같음)
const LEAGUES = [{ id: 'daegyeong', name: '대경리그', card: '대경리그 아이스하키', region: '대구', doc: 'public/league', yt: '@DK_Hockey_League' }]; // yt: 경기 영상 유튜브 채널
const LEAGUE = LEAGUES.find((l) => l.id === params.get('league')) || LEAGUES[0];
const link = (page, q = {}) => {
  const s = new URLSearchParams(q);
  if (LEAGUE !== LEAGUES[0]) s.set('league', LEAGUE.id);
  const qs = s.toString();
  return BASE + (page ? page + '/' : '') + (qs ? '?' + qs : '');
};

/* ---------- 글꼴 (앱과 같은 Pretendard) ---------- */
document.head.insertAdjacentHTML('beforeend', `<style>
@font-face { font-family: P; src: url(${ASSET}fonts/Pretendard-Regular.otf); font-weight: 400; }
@font-face { font-family: P; src: url(${ASSET}fonts/Pretendard-Medium.otf); font-weight: 500; }
@font-face { font-family: P; src: url(${ASSET}fonts/Pretendard-Bold.otf); font-weight: 700; }</style>`);

/* ---------- 작은 도구 ---------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const US = '울브스', D2 = ' D2';
const EMBLEM = { '울브스': 'wolves', '아이스피닉스': 'phoenix', '블랙나이츠': 'knights', '유니언이글스': 'eagles', '레드데빌스': 'devils' };
const club = (t) => t.endsWith(D2) ? t.slice(0, -D2.length) : t;
const emblem = (t, size = 36) => {
  const k = EMBLEM[club(t || '')];
  const inner = k ? `<img src="${ASSET}teams/${k}.svg" alt="">` : esc((t || '')[0] || '');
  return `<span class="em" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .42)}px">${inner}</span>`;
};
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const md = (d) => { const x = new Date(d + 'T00:00:00'); return `${x.getMonth() + 1}/${x.getDate()} (${WD[x.getDay()]})`; };
const ymd = (d) => { const x = new Date(d + 'T00:00:00'); return `${x.getFullYear()}년 ${x.getMonth() + 1}월 ${x.getDate()}일 (${WD[x.getDay()]})`; };
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // 한국 날짜
const when = (g) => g.date + ' ' + (g.time || '');
const perName = (p) => p >= 4 ? 'OT' : p + 'P';

let USER = null; // 로그인한 사람 (앱과 같은 주소라 앱 로그인이 그대로 보임)
const signed = () => !!USER;

/* ---------- 기록 계산 (앱 models.dart와 같은 규칙) ---------- */
let L;
function parse(m) {
  const div2 = m.div2 || [];
  const players = (m.players || []).map((p) => ({ ...p, no: +p.no || 0, team: p.team || US, also: p.also || [] }));
  const games = (m.matches || []).map((g) => {
    let hx = +g.hx || 0, ax = +g.ax || 0;
    if (!('hx' in g)) {
      if (g.home === US) ax = +g.opp || 0;
      else if (g.away === US) hx = +g.opp || 0;
      else { hx = +g.hs || 0; ax = +g.as || 0; }
    }
    const ev = (g.ev || []).map((e) => ({ ...e, t: e.t || US, p: +e.p || 0 }));
    const h = ev.filter((e) => e.t === g.home).length + hx, a = ev.filter((e) => e.t === g.away).length + ax;
    return { ...g, ev, hx, ax, h, a, att: g.att || {}, pen: (g.pen || []).map((e) => ({ ...e, p: +e.p || 0, mins: +e.mins || 0 })), sv: g.sv || [] };
  });
  const divOf = (t) => div2.includes(t) ? 2 : 1;
  const byId = new Map(players.map((p) => [p.id, p]));
  return { teams: m.teams || [], div2, players, games, divOf, byId, hasDivs: div2.length > 0 };
}
// 공개 기록: 본 문서(팀·선수) + 경기마다 games/{ID} (2026-12-24). 경기 문서가 없으면 예전 matches
async function loadLeague() {
  const [m, gs] = await Promise.all([getDoc(doc(db, LEAGUE.doc)), getDocs(collection(db, LEAGUE.doc, 'games'))]);
  const d = m.data() || {};
  if (!gs.empty) d.matches = gs.docs.map((x) => x.data()).sort((a, b) => `${a.date} ${a.time || ''} ${a.id}`.localeCompare(`${b.date} ${b.time || ''} ${b.id}`));
  return parse(d);
}
const pl = (id) => L.byId.get(id);
const pname = (id, no) => { const p = pl(id); return p ? `#${p.no} ${esc(p.name)}` : (no ? `#${no}` : '(선수 기록 없음)'); };
const assists = (e) => [e.a, e.a2].filter((x) => x != null); // 어시스트 0~2명 (2026-12-31)
const gameDiv = (g) => L.divOf(g.home);

function standings(div) {
  const rows = new Map(L.teams.filter((t) => L.divOf(t) === div).map((t) => [t, { t, g: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }]));
  for (const g of L.games.filter((g) => g.done)) {
    const h = rows.get(g.home), a = rows.get(g.away);
    if (!h || !a) continue;
    h.g++; a.g++; h.gf += g.h; h.ga += g.a; a.gf += g.a; a.ga += g.h;
    if (g.h > g.a) { h.w++; a.l++; h.pts += 3; } else if (g.h < g.a) { a.w++; h.l++; a.pts += 3; } else { h.d++; a.d++; h.pts++; a.pts++; }
  }
  const list = [...rows.values()].sort((x, y) => y.pts - x.pts || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf || x.t.localeCompare(y.t));
  const rk = [];
  list.forEach((r, i) => { const b = list[i - 1]; rk.push(b && r.pts === b.pts && r.gf - r.ga === b.gf - b.ga && r.gf === b.gf ? rk[i - 1] : i + 1); });
  return list.map((r, i) => ({ ...r, rk: rk[i] }));
}

// 개인 기록 (div 경기만). 팀은 그 디비전에서 뛴 팀
function pstats(div) {
  const r = new Map(L.players.map((p) => [p.id, { p, g: 0, a: 0, gp: 0, pim: 0, seen: null }]));
  for (const g of L.games) {
    if (gameDiv(g) !== div) continue;
    for (const e of g.ev) {
      const s = r.get(e.s); if (s) { s.g++; s.seen ??= e.t; }
      for (const id of assists(e)) { const x = r.get(id); if (x) { x.a++; x.seen ??= e.t; } }
    }
    for (const e of g.pen) { const s = r.get(e.pl); if (s) { s.pim += e.mins; s.seen ??= e.t; } }
    if (g.done) for (const [t, ids] of Object.entries(g.att)) for (const id of ids) { const s = r.get(id); if (s) { s.gp++; s.seen ??= t; } }
  }
  return [...r.values()].filter((s) => s.gp + s.g + s.a + s.pim > 0).map((s) => {
    const own = [s.p.team, ...s.p.also].find((t) => L.divOf(t) === div && L.teams.includes(t));
    return { ...s, pts: s.g + s.a, team: own || s.seen || s.p.team };
  });
}

/* ---------- 공통 조각 ---------- */
const teamName = (t, size = 32, bold = true) => {
  const inner = `${emblem(t, size)}<span${bold ? '' : ' style="font-weight:500"'}>${esc(t)}</span>`;
  // 팀 페이지는 로그인했을 때만 (2026-12-10)
  return signed() ? `<a class="tm" href="${link('team', { t })}">${inner}</a>` : `<span class="tm">${inner}</span>`;
};
const divTag = (g) => !L.hasDivs ? '' : (gameDiv(g) === 2 ? '<span class="div d2">D2</span>' : '<span class="div">D1</span>');
function tabs(el, items, cur, on) {
  el.innerHTML = items.map(([v, l]) => `<button class="${String(v) === String(cur) ? 'on' : ''}" data-v="${v}">${l}</button>`).join('');
  el.onclick = (e) => { const b = e.target.closest('button'); if (b) on(isNaN(+b.dataset.v) ? b.dataset.v : +b.dataset.v); };
}
const divTabs = (el, cur, on) => L.hasDivs ? tabs(el, [[1, '디비전 1'], [2, '디비전 2']], cur, on) : (el.innerHTML = '');
const resultCard = (g) => {
  const side = (t, s, lose) => `<div class="side ${lose ? 'lose' : ''}">${emblem(t)}<span class="n">${esc(t)}</span><span class="s">${s}</span></div>`;
  return `<a class="card game" href="${link('game', { id: g.id })}"><div class="top"><span>${md(g.date)}${g.time ? ' ' + g.time : ''}</span>${divTag(g)}</div>
    ${side(g.home, g.h, g.h < g.a)}${side(g.away, g.a, g.a < g.h)}</a>`;
};
const gameRow = (g, showDate = true) => `<a class="row" href="${link('game', { id: g.id })}">
    <div class="d">${showDate ? `<b>${md(g.date)}</b>` : ''}<span>${g.time || ''}</span></div>
    <div class="vs"><span class="tw">${emblem(g.home, 28)}<span class="t">${esc(g.home)}</span></span><i>vs</i><span class="tw">${emblem(g.away, 28)}<span class="t">${esc(g.away)}</span></span></div>
    ${g.done ? `<div class="sc">${g.h} : ${g.a}</div>` : `<div class="st">${g.venue ? esc(g.venue) : '예정'}</div>`}
    ${divTag(g)}</a>`;
/* ---------- 경기 영상 (2026-12-17) ----------
   videos.json = 리그 유튜브 채널 최신 영상 [{id, t(제목), at(올린 날)}], 홈페이지 저장소에서 GitHub가 30분마다 만듦 (tools/videos_workflow.yml)
   제목이 '261216 D2 이글스vs레드데빌스' 꼴이면 그 경기를 찾아 날짜·디비전·점수를 붙임 */
function videoGame(v) {
  const m = v.t.match(/^(\d{2})(\d{2})(\d{2})\s*(.*)$/);
  if (!m) return null;
  const date = `20${m[1]}-${m[2]}-${m[3]}`, rest = m[4];
  const div = /\bD2\b/i.test(rest) ? 2 : /\bD1\b/i.test(rest) ? 1 : 0;
  const [a, b] = rest.split(/\s*vs\.?\s*/i);
  if (!b) return null;
  const ta = a.trim().split(/\s+/).pop(), tb = b.trim().split(/\s+/)[0];
  const club = (t) => t.replace(/ D2$/, '');
  const has = (t, short) => club(t).includes(short);
  return L.games.find((g) => g.date === date && (!div || !L.hasDivs || gameDiv(g) === div)
    && ((has(g.home, ta) && has(g.away, tb)) || (has(g.home, tb) && has(g.away, ta)))) || null;
}
async function drawVideos() {
  let list = [];
  try { list = await (await fetch(`${BASE}videos.json?t=${Math.floor(Date.now() / 60000)}`)).json(); } catch { return; }
  if (!Array.isArray(list) || !list.length) return;
  $('vids').innerHTML = list.slice(0, 4).map((v) => {
    const g = videoGame(v);
    const top = g ? `<span>${md(g.date)}${g.time ? ' ' + g.time : ''}</span>${divTag(g)}` : `<span>${md(v.at)}</span>`;
    const title = g ? (g.done ? `${esc(g.home)} <b>${g.h} : ${g.a}</b> ${esc(g.away)}` : `${esc(g.home)} vs ${esc(g.away)}`) : esc(v.t);
    return `<div class="card vid" data-id="${esc(v.id)}"><div class="th"><img loading="lazy" src="https://i.ytimg.com/vi/${esc(v.id)}/hqdefault.jpg" alt=""><span class="play"></span></div>
      <div class="vb"><div class="top">${top}</div><div class="vt">${title}</div></div></div>`;
  }).join('');
  $('vidSec').hidden = false;
  // 누르면 화면 가운데 크게 (바깥·X·ESC로 닫으면 영상도 멈춤)
  $('vids').onclick = (e) => {
    const c = e.target.closest('.vid');
    if (!c) return;
    let d = $('vmodal');
    if (!d) {
      document.body.insertAdjacentHTML('beforeend', `<dialog class="vmodal" id="vmodal"><div class="vhead"><div class="vtt" id="vmTitle"></div>
        <button class="vx" type="button" aria-label="닫기">✕</button></div><div class="vbox" id="vmBox"></div></dialog>`);
      d = $('vmodal');
      d.addEventListener('close', () => { $('vmBox').innerHTML = ''; });
      d.onclick = (ev) => { if (ev.target === d || ev.target.closest('.vx')) d.close(); };
    }
    $('vmTitle').innerHTML = c.querySelector('.vt').innerHTML;
    $('vmBox').innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${c.dataset.id}?autoplay=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
    d.showModal();
  };
}
const doneGames = () => L.games.filter((g) => g.done).sort((a, b) => when(b).localeCompare(when(a)));
const upGames = () => L.games.filter((g) => !g.done && g.date >= today()).sort((a, b) => when(a).localeCompare(when(b)));

function frame(page) {
  const nav = [['', '홈'], ['schedule', '일정·결과'], ['standings', '순위'], ['stats', '기록'], ['news', '뉴스'], ['about', '서비스 소개'], ['join', '리그 모집']];
  document.body.insertAdjacentHTML('afterbegin', `
    ${PREVIEW ? '<div class="draft"><b>초안</b>새 홈페이지 미리보기 · 최고관리자만 보임 · 지금 사이트에는 반영되지 않음</div>' : ''}
    <header><div class="wrap">
      <a class="logo" href="${link('')}"><img src="${ASSET}logo/logo.svg" alt="ON THE ICE"></a>
      <nav id="nav">${nav.map(([p, l]) => `<a href="${link(p)}" class="${p === page || (!p && page === 'home') ? 'on' : ''}">${l}</a>`).join('')}
</nav>
      <a class="btn line" id="joinBtn" href="${link('join')}"><span class="hide-s">리그&nbsp;</span>운영 신청</a>
      <a class="btn blue" id="loginBtn" target="_blank" href="${APP}">로그인</a>
      <button class="menu" id="menuBtn" aria-label="메뉴"><span></span></button>
    </div></header>`);
  document.body.insertAdjacentHTML('beforeend', `<footer><div class="wrap">
    <div><b>ON THE ICE</b>스포츠 리그 플랫폼</div>
    <div class="links"><a href="${link('about')}">서비스 소개</a><a href="${link('join')}">리그 모집</a><a href="${link('terms')}">이용약관</a><a href="${link('privacy')}"><b>개인정보처리방침</b></a><a href="${link('admin')}">운영자 로그인</a></div>
  </div></footer>`);
  // 폰 메뉴: 햄버거로 열고, 햄버거·바깥(어두운 배경)·헤더 빈 곳·ESC로 닫음 (2027-01-02)
  const dim = document.createElement('div');
  dim.className = 'menu-dim';
  document.body.append(dim);
  const menu = (on) => {
    $('nav').classList.toggle('open', on);
    dim.classList.toggle('open', on);
    $('menuBtn').setAttribute('aria-expanded', on);
  };
  $('menuBtn').onclick = (e) => { e.stopPropagation(); menu(!$('nav').classList.contains('open')); };
  dim.onclick = () => menu(false);
  $('nav').closest('header').onclick = (e) => { if (!e.target.closest('nav')) menu(false); };
  addEventListener('keydown', (e) => { if (e.key === 'Escape') menu(false); });
  addEventListener('pageshow', (e) => { if (e.persisted) menu(false); }); // 뒤로 가기로 돌아왔을 때 열린 채로 남지 않게
}

function gate(title, sub, btn = '로그인') {
  // '로그인'은 앱을 새 창으로, '홈으로'·'다시 열기'는 이 창에서
  const href = btn === '홈으로' ? link('') : btn === '다시 열기' ? location.href : APP;
  $('main').innerHTML = `<div class="gate"><b>${title}</b><span>${sub}</span><a class="btn blue" ${href === APP ? 'target="_blank" ' : ''}href="${href}">${btn}</a></div>`;
}

/* ---------- 시작 ---------- */
export function start(page) {
  frame(page);
  $('main').innerHTML = '<div class="gate"><b>불러오는 중</b></div>';
  let first = true;
  onAuthStateChanged(auth, async (u) => {
    USER = u;
    if (!first) return location.reload(); // 로그인 상태가 바뀌면 다시 그림 (미리보기 에뮬레이터 로그인 등)
    first = false;
    if (PREVIEW && (!u || (u.email || '').endsWith('@ontheice.app'))) {
      // 초안 기간: 최고관리자만
      if (u || !params.get('emu')) gate('준비 중인 페이지입니다', 'PC 웹에서 최고관리자로 로그인한 뒤 \'수정중\' 버튼으로 들어오세요.');
      if (!u && params.get('emu')) first = true;
      return;
    }
    try {
      if (!['news', 'about', 'join', 'admin', 'privacy', 'terms'].includes(page)) L = await loadLeague();
      await PAGES[page]();
    } catch (e) {
      console.error(e);
      gate('불러오지 못했습니다', '잠시 뒤 다시 열어 주세요.', '다시 열기');
    }
  });
}

/* ---------- 페이지 ---------- */
const PAGES = {
  /* 홈: 플랫폼 소개 + 고른 리그의 숫자·경기·순위·기록·소식 */
  async home() {
    const done = doneGames(), up = upGames();
    $('main').innerHTML = `
    <div class="hero"><div class="wrap">
      <div>
        <div class="eyebrow">스포츠 리그 플랫폼</div>
        <h1>경기 기록과 순위, <br>선수 기록을 한곳에서</h1>
        <p>ON THE ICE는 경기 기록과 선수 개인 기록을 쉽게 관리할 수 있습니다.</p>
      </div>
    </div></div>
    <div class="wrap">
      <div class="leagues">${LEAGUES.map((l) => `<a class="lg ${l === LEAGUE ? 'on' : ''}" href="${BASE}?league=${l.id}#league">${l.card}</a>`).join('')}
        <a class="lg wait" href="${link('join')}">리그 모집 중</a></div>
      <div class="league-title" id="league"><h2>${LEAGUE.name}</h2><span class="tag">2026~2027 시즌</span>
        ${L.hasDivs ? '<span class="sub">디비전 1·2</span>' : ''}</div>
      <div class="nums">
        <div class="num"><div class="v">${L.teams.length}</div><div class="l">참여 팀</div></div>
        <div class="num"><div class="v">${L.players.length}</div><div class="l">등록 선수</div></div>
        <div class="num"><div class="v">${done.length}</div><div class="l">기록된 경기</div></div>
        <div class="num"><div class="v">${up.length}</div><div class="l">남은 경기</div></div>
      </div>
      <section>
        <div class="sh"><h2>최근 경기 결과</h2><a class="more" href="${link('schedule')}">전체 일정·결과</a></div>
        <div class="results">${done.slice(0, 4).map(resultCard).join('') || '<div class="card empty" style="grid-column:1/-1">아직 끝난 경기가 없습니다.</div>'}</div>
      </section>
      <section style="padding-top:0" id="vidSec" hidden>
        <div class="sh"><h2>경기 영상</h2><a class="more" target="_blank" rel="noopener" href="https://www.youtube.com/${LEAGUE.yt || ''}">유튜브 채널</a></div>
        <div class="results" id="vids"></div>
      </section>
      <section style="padding-top:0"><div class="two">
        <div class="card panel"><h3>다가오는 경기 <a class="more" href="${link('schedule')}">전체</a></h3>
          <div>${up.slice(0, 6).map((g) => gameRow(g)).join('') || '<div class="empty">예정된 경기가 없습니다.</div>'}</div></div>
        <div class="card panel"><h3>순위 <span class="ctrl"><span class="tabs" id="stDiv"></span><a class="more" href="${link('standings')}">전체</a></span></h3>
          <table class="st"><thead><tr><th></th><th class="l">팀</th><th>경기</th><th class="hide-s">승</th><th class="hide-s">무</th><th class="hide-s">패</th><th>득실</th><th>승점</th></tr></thead><tbody id="stBody"></tbody></table></div>
      </div></section>
      <section>
        <div class="sh"><div><h2>선수 기록</h2><div class="sub">TOP 10</div></div>
          <div class="ctrl"><span class="tabs" id="psDiv"></span><span class="tabs" id="psKind"></span><a class="more" href="${link('stats')}">전체 기록</a></div></div>
        <div class="card panel"><table><thead><tr><th></th><th class="l">선수</th><th class="l hide-s">팀</th><th class="hide-s">경기</th><th>골</th><th>어시</th><th>포인트</th></tr></thead><tbody id="psBody"></tbody></table></div>
      </section>
      <section>
        <div class="sh"><h2>리그 소식</h2><a class="more" href="${link('news')}">전체 뉴스</a></div>
        <div class="news" id="newsList"></div>
      </section>
    </div>
`;
    if (LEAGUE.yt) drawVideos();
    let stDiv = 1, psDiv = 1, psKind = 'pts';
    const drawSt = () => {
      divTabs($('stDiv'), stDiv, (v) => { stDiv = v; drawSt(); });
      $('stBody').innerHTML = standings(stDiv).map((r) => `<tr><td class="rk ${r.rk === 1 && r.g ? 'first' : ''}">${r.rk}</td>
        <td class="l">${teamName(r.t)}</td><td>${r.g}</td><td class="hide-s">${r.w}</td><td class="hide-s">${r.d}</td><td class="hide-s">${r.l}</td>
        <td>${sign(r.gf - r.ga)}</td><td class="pts">${r.pts}</td></tr>`).join('');
    };
    const drawPs = () => {
      divTabs($('psDiv'), psDiv, (v) => { psDiv = v; drawPs(); });
      tabs($('psKind'), [['pts', '포인트'], ['g', '골'], ['a', '어시']], psKind, (v) => { psKind = v; drawPs(); });
      const list = sortStats(pstats(psDiv).filter((s) => s.pts > 0), psKind).slice(0, 10);
      // 늘 10줄: 빈 자리는 - (앱 리그 TOP 5와 같음)
      const blank = '<tr style="height:52px"><td class="rk" style="color:var(--grayLight)">-</td><td class="l" style="color:var(--grayLight)">-</td><td class="l hide-s" style="color:var(--grayLight)">-</td>' + '<td class="hide-s" style="color:var(--grayLight)">-</td>' + '<td style="color:var(--grayLight)">-</td>'.repeat(3) + '</tr>';
      $('psBody').innerHTML = statRows(list, psKind, false) + blank.repeat(10 - list.length);
    };
    drawSt(); drawPs();
    newsCards($('newsList'), 3);
    if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
  },

  /* 일정·결과: 월별 */
  async schedule() {
    const months = [...new Set(L.games.map((g) => g.date.slice(0, 7)))].sort();
    let m = params.get('m') || today().slice(0, 7), div = 0;
    $('main').innerHTML = `<div class="wrap">
      <div class="ph1"><div class="crumb">${LEAGUE.name}</div><h1>일정·결과</h1></div>
      <section style="padding-top:16px">
        <div class="sh"><div class="mnav"><button id="prev" aria-label="이전 달">‹</button><b id="mon"></b><button id="next" aria-label="다음 달">›</button></div>
          <span class="tabs" id="dv"></span></div>
        <div id="days"></div>
      </section></div>`;
    const draw = () => {
      const [y, mm] = m.split('-').map(Number);
      $('mon').textContent = `${y}년 ${mm}월`;
      if (L.hasDivs) tabs($('dv'), [[0, '전체'], [1, '디비전 1'], [2, '디비전 2']], div, (v) => { div = v; draw(); });
      const list = L.games.filter((g) => g.date.startsWith(m) && (!div || gameDiv(g) === div)).sort((a, b) => when(a).localeCompare(when(b)));
      const by = {};
      for (const g of list) (by[g.date] ??= []).push(g);
      $('days').innerHTML = Object.entries(by).map(([d, gs]) => `<div class="card day"><h4>${ymd(d)}${d === today() ? ' · 오늘' : ''}</h4>
        ${gs.map((g) => gameRow(g, false)).join('')}</div>`).join('') || `<div class="card empty">${mm}월에는 경기가 없습니다.</div>`;
      history.replaceState(null, '', link('schedule', { m }));
    };
    const shift = (k) => { const [y, mm] = m.split('-').map(Number); const d = new Date(y, mm - 1 + k, 1); m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; draw(); };
    $('prev').onclick = () => shift(-1);
    $('next').onclick = () => shift(1);
    if (!params.get('m') && months.length && !months.includes(m)) m = months.filter((x) => x <= m).pop() || months[0];
    draw();
  },

  /* 경기 상세: 점수·피리어드별 득점·득점·반칙·세이브·출전 명단 (심판 이름 없음) */
  async game() {
    const g = L.games.find((x) => x.id === params.get('id'));
    if (!g) return gate('경기를 찾을 수 없습니다', '일정에서 다시 골라 주세요.', '홈으로');
    document.title = `${g.home} vs ${g.away} · ${md(g.date)} · ON THE ICE`;
    const pers = [...new Set([1, 2, 3, ...g.ev.map((e) => e.p).filter((p) => p > 0)])].sort();
    const perGoals = (t, p) => g.ev.filter((e) => e.t === t && e.p === p).length;
    const hasPer = g.ev.some((e) => e.p > 0);
    const goals = [...g.ev].sort((a, b) => a.p - b.p || (a.min || '').localeCompare(b.min || ''));
    const byPer = (arr, fn) => {
      let out = '', cur = null;
      for (const e of arr) { if (e.p !== cur) { cur = e.p; out += `<div class="per">${e.p ? perName(e.p) : '피리어드 기록 없음'}</div>`; } out += fn(e); }
      return out;
    };
    const lineup = (t) => {
      const ids = g.att[t] || [];
      if (!ids.length) return '<div class="empty" style="padding:20px 0">출전 명단 기록이 없습니다.</div>';
      const ps = ids.map((id) => pl(id)).filter(Boolean).sort((a, b) => a.no - b.no);
      return `<ul>${ps.map((p) => `<li><span class="no">${p.no}</span><span>${esc(p.name)}${p.pos === 'GK' ? '<span class="gk">GK</span>' : ''}</span></li>`).join('')}</ul>`;
    };
    const saves = g.sv.filter((s) => s.pl);
    $('main').innerHTML = `<div class="wrap">
      <div class="ph1"><div class="crumb"><a href="${link('schedule', { m: g.date.slice(0, 7) })}">일정·결과</a> › 경기 상세</div></div>
      <section style="padding-top:16px">
        <div class="card">
          <div class="score">
            <div class="team">${emblem(g.home, 84)}<span>${esc(g.home)}</span></div>
            <div class="mid">${g.done ? `<b>${g.h}<i>:</i>${g.a}</b><div class="st">경기 종료</div>` : `<b style="color:var(--grayLight)">VS</b><div class="st">경기 전</div>`}</div>
            <div class="team">${emblem(g.away, 84)}<span>${esc(g.away)}</span></div>
          </div>
          <div class="meta">${ymd(g.date)}${g.time ? ' ' + g.time : ''}${g.venue ? ' · ' + esc(g.venue) : ''} ${divTag(g)}</div>
        </div>
      </section>
      ${g.done ? `
      ${hasPer ? `<section style="padding-top:0"><div class="card panel"><h3>피리어드별 득점</h3><div class="scroll"><table>
        <thead><tr><th class="l">팀</th>${pers.map((p) => `<th>${perName(p)}</th>`).join('')}<th>합계</th></tr></thead>
        <tbody>${[[g.home, g.h], [g.away, g.a]].map(([t, s]) => `<tr><td class="l">${teamName(t, 28)}</td>${pers.map((p) => `<td>${perGoals(t, p)}</td>`).join('')}<td class="pts">${s}</td></tr>`).join('')}</tbody>
      </table></div></div></section>` : ''}
      <section style="padding-top:0"><div class="two">
        <div class="card panel"><h3>득점</h3>
          ${goals.length ? byPer(goals, (e) => `<div class="ev"><span class="tmn">${esc(e.min || '')}</span>${emblem(e.t, 26)}
            <span class="who"><b>${pname(e.s)}</b>${assists(e).length ? `<small>어시 ${assists(e).map((id) => pname(id)).join(', ')}</small>` : ''}</span></div>`) : ''}
          ${g.hx + g.ax ? `<div class="ev"><span class="who" style="color:var(--gray)">득점자 기록이 없는 골 ${g.hx ? esc(g.home) + ' ' + g.hx : ''}${g.hx && g.ax ? ', ' : ''}${g.ax ? esc(g.away) + ' ' + g.ax : ''}</span></div>` : ''}
          ${!goals.length && !(g.hx + g.ax) ? '<div class="empty">득점이 없습니다.</div>' : ''}
        </div>
        <div class="card panel"><h3>반칙</h3>
          ${g.pen.length ? byPer([...g.pen].sort((a, b) => a.p - b.p || (a.min || '').localeCompare(b.min || '')), (e) => `<div class="ev"><span class="tmn">${esc(e.min || '')}</span>${emblem(e.t, 26)}
            <span class="who"><b>${!e.pl && !e.no ? '팀 반칙' : pname(e.pl, e.no)}</b><small>${esc(e.what || '반칙')}</small></span><span class="pm">${e.mins}분</span></div>`) : '<div class="empty">반칙이 없습니다.</div>'}
          ${saves.length ? `<h3 style="margin-top:24px">골리 세이브</h3>${saves.map((s) => `<div class="ev">${emblem(s.t, 26)}<span class="who"><b>${pname(s.pl)}</b><small>${(s.sp || []).map((v, i) => `${i + 1}P ${v}`).join(' · ')}</small></span><span class="sc" style="font-weight:700">${(s.sp || []).reduce((a, b) => a + (+b || 0), 0)}</span></div>`).join('')}` : ''}
        </div>
      </div></section>
      <section style="padding-top:0"><div class="card panel"><h3>출전 명단</h3><div class="lineup">
        <div><div class="per">${esc(g.home)}</div>${lineup(g.home)}</div>
        <div><div class="per">${esc(g.away)}</div>${lineup(g.away)}</div>
      </div></div></section>` : `<section style="padding-top:0"><div class="card empty">경기가 끝나면 기록이 올라옵니다.</div></section>`}
    </div>`;
  },

  /* 순위 */
  async standings() {
    let div = +params.get('div') || 1;
    const n = doneGames().length;
    $('main').innerHTML = `<div class="wrap">
      <div class="ph1"><div class="crumb">${LEAGUE.name}</div><h1>순위</h1><div class="sub">종료된 경기 ${n}개 기준 · 승 3점, 무 1점 · 승점이 같으면 득실차, 다득점</div></div>
      <section style="padding-top:16px"><div class="sh"><span class="tabs" id="dv"></span></div>
        <div class="card panel"><table class="st"><thead><tr><th></th><th class="l">팀</th><th>경기</th><th>승</th><th>무</th><th>패</th><th class="hide-s">득점</th><th class="hide-s">실점</th><th>득실</th><th>승점</th></tr></thead><tbody id="body"></tbody></table></div>
      </section></div>`;
    const draw = () => {
      divTabs($('dv'), div, (v) => { div = v; draw(); });
      $('body').innerHTML = standings(div).map((r) => `<tr><td class="rk ${r.rk === 1 && r.g ? 'first' : ''}">${r.rk}</td><td class="l">${teamName(r.t)}</td>
        <td>${r.g}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td class="hide-s">${r.gf}</td><td class="hide-s">${r.ga}</td><td>${sign(r.gf - r.ga)}</td><td class="pts">${r.pts}</td></tr>`).join('');
    };
    draw();
  },

  /* 선수 기록: 디비전·팀·이름 검색·기준 */
  async stats() {
    let div = 1, kind = 'pts', team = '', q = '';
    $('main').innerHTML = `<div class="wrap">
      <div class="ph1"><div class="crumb">${LEAGUE.name}</div><h1>선수 기록</h1><div class="sub">경기 수는 출전 명단 기준</div></div>
      <section style="padding-top:16px">
        <div class="sh"><div class="ctrl"><span class="tabs" id="dv"></span><select class="field" id="tm"></select><input class="field" id="q" placeholder="이름 검색"></div>
          <span class="tabs" id="kd"></span></div>
        <div class="card panel"><table><thead id="head"></thead><tbody id="body"></tbody></table><div id="cnt" style="color:var(--gray);font-size:14px;padding-top:12px"></div></div>
      </section></div>`;
    $('q').oninput = (e) => { q = e.target.value.replace(/\s/g, ''); draw(); };
    $('tm').onchange = (e) => { team = e.target.value; draw(); };
    const draw = () => {
      divTabs($('dv'), div, (v) => { div = v; team = ''; draw(); });
      tabs($('kd'), [['pts', '포인트'], ['g', '골'], ['a', '어시'], ['pim', '반칙']], kind, (v) => { kind = v; draw(); });
      const ts = L.teams.filter((t) => L.divOf(t) === div);
      $('tm').innerHTML = `<option value="">전체 팀</option>` + ts.map((t) => `<option ${t === team ? 'selected' : ''}>${esc(t)}</option>`).join('');
      const col = (k, l, cls = '') => `<th class="${k === kind ? 'on ' : ''}${cls}">${l}</th>`;
      $('head').innerHTML = `<tr><th></th><th class="l">선수</th><th class="l hide-s">팀</th><th class="hide-s">경기</th>${col('g', '골')}${col('a', '어시')}${col('pts', '포인트')}${col('pim', '반칙(분)', 'hide-s')}</tr>`;
      const all = sortStats(pstats(div), kind);
      const list = all.filter((s) => (!team || s.team === team) && (!q || s.p.name.replace(/\s/g, '').includes(q)));
      $('body').innerHTML = statRows(list, kind, true, all) || '<tr><td colspan="8" class="empty">해당하는 선수가 없습니다.</td></tr>';
      $('cnt').textContent = `${list.length}명`;
    };
    draw();
  },

  /* 뉴스 목록 / 본문 (?id=) */
  async news() {
    const id = params.get('id');
    if (!id) {
      $('main').innerHTML = `<div class="wrap"><div class="ph1"><div class="crumb">${LEAGUE.name}</div><h1>뉴스</h1></div>
        <section style="padding-top:16px"><div class="news" id="newsList"></div></section></div>`;
      return newsCards($('newsList'), 30);
    }
    const s = await getDoc(doc(db, 'news', id));
    if (!s.exists()) return gate('글을 찾을 수 없습니다', '지워졌거나 주소가 바뀌었을 수 있습니다.', '홈으로');
    const n = s.data();
    document.title = `${n.title} · ON THE ICE`;
    const parts = []; let buf = [];
    for (const line of String(n.body || '').split('\n')) {
      const m = line.trim().match(/^\{\{img:([^}]+)\}\}$/);
      if (m) { if (buf.length) parts.push({ t: buf.join('\n') }); buf = []; parts.push({ img: m[1] }); } else buf.push(line);
    }
    if (buf.length) parts.push({ t: buf.join('\n') });
    $('main').innerHTML = `<div class="wrap"><div class="ph1"><div class="crumb"><a href="${link('news')}">뉴스</a></div></div>
      <section style="padding-top:12px"><article class="card article">
        <h1>${esc(n.title)}</h1><div class="dt">${dateText(n.at)} · 조회 ${+n.vc || 0}</div>
        <div class="body">${parts.map((p) => p.img ? `<img id="img_${esc(p.img)}" alt="">` : `<p>${esc(p.t.trim())}</p>`).join('')}</div>
        <div class="foot"><span>댓글과 좋아요는 로그인하면 남길 수 있습니다.</span><a class="btn line" target="_blank" href="${APP}#/news/${esc(id)}">댓글 보기</a></div>
      </article></section></div>`;
    for (const p of parts.filter((p) => p.img)) {
      getDoc(doc(db, 'news', id, 'imgs', p.img)).then((x) => { const v = x.data()?.img; const el = document.getElementById('img_' + p.img); if (el) v ? (el.src = `data:image/jpeg;base64,${v}`) : el.remove(); }).catch(() => {});
    }
  },

  /* 이용약관 (2026-12-16) */
  async terms() {
    $('main').innerHTML = `<div class="wrap"><div class="ph1"><div class="crumb">ON THE ICE</div><h1>이용약관</h1></div><div class="card doc">${await legalHtml('terms', TERMS)}</div></div>`;
  },

  /* 개인정보처리방침 (2026-12-16) */
  async privacy() {
    $('main').innerHTML = `<div class="wrap"><div class="ph1"><div class="crumb">ON THE ICE</div><h1>개인정보처리방침</h1></div><div class="card doc">${await legalHtml('privacy', PRIVACY)}</div></div>`;
  },

  /* 운영자 (2026-12-16, /admin/): 플랫폼 관리. 지금은 최고관리자만, 참가 신청 목록 */
  async admin() {
    if (!USER) return adminLogin();
    if (!ADMINS.includes(USER.email)) {
      $('main').innerHTML = `<div class="gate"><b>운영자 계정이 아닙니다</b><span>지금 이 브라우저는 선수 계정으로 로그인되어 있습니다. 로그아웃하면 이 브라우저의 앱도 로그아웃됩니다.</span><button class="btn line" id="out">로그아웃</button></div>`;
      $('out').onclick = () => signOut(auth);
      return;
    }
    const snap = await getDocs(query(collection(db, 'applies'), orderBy('at', 'desc'), limit(200)));
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    let tab = 'all';
    const draw = () => {
      const rows = list.filter((a) => tab === 'all' || a.st === tab);
      $('main').innerHTML = `<div class="wrap">
        <div class="ph1 adhead"><div><div class="crumb">플랫폼 관리</div><h1>참가 신청</h1></div><span>${esc(USER.email)} · <a href="#" id="out">로그아웃</a></span></div>
        <div class="chips">${[['all', '전체'], ...Object.entries(ST)].map(([k, l]) => `<button class="chip${k === tab ? ' on' : ''}" data-t="${k}">${l} ${k === 'all' ? list.length : list.filter((a) => a.st === k).length}</button>`).join('')}</div>
        ${rows.length ? rows.map((a) => `<div class="card apply" data-id="${a.id}">
          <div class="ah"><span class="tag ${a.st}">${ST[a.st] || a.st}</span><b>${esc(a.name)}</b><small>${a.kind === 'team' ? '팀 참가' : '리그 운영'} · ${a.at ? fmtAt(a.at.toDate()) : ''}</small></div>
          <dl><dt>대표자</dt><dd>${esc(a.rep)}</dd><dt>연락처</dt><dd>${esc(a.contact)}</dd><dt>지역·링크장</dt><dd>${esc(a.region) || '-'}</dd><dt>팀 수 / 선수 수</dt><dd>${esc(a.size) || '-'}</dd></dl>
          <div class="aedit"><select>${Object.entries(ST).map(([k, l]) => `<option value="${k}"${k === a.st ? ' selected' : ''}>${l}</option>`).join('')}</select>
          <input placeholder="메모 (관리자만 보임)" maxlength="1000" value="${esc(a.memo || '')}">
          <button class="btn blue save">저장</button><button class="btn gray del">삭제</button></div>
        </div>`).join('') : '<div class="card empty">신청이 없습니다.</div>'}
      </div>`;
      $('out').onclick = (e) => { e.preventDefault(); signOut(auth); };
      document.querySelectorAll('.chip[data-t]').forEach((b) => (b.onclick = () => { tab = b.dataset.t; draw(); }));
      document.querySelectorAll('.apply').forEach((c) => {
        const a = list.find((x) => x.id === c.dataset.id);
        c.querySelector('.save').onclick = async () => {
          a.st = c.querySelector('select').value; a.memo = c.querySelector('input').value.trim();
          await updateDoc(doc(db, 'applies', a.id), { st: a.st, memo: a.memo });
          draw();
        };
        c.querySelector('.del').onclick = async () => {
          if (!confirm(`'${a.name}' 신청을 삭제할까요? 되돌릴 수 없습니다.`)) return;
          await deleteDoc(doc(db, 'applies', a.id));
          list.splice(list.indexOf(a), 1);
          draw();
        };
      });
    };
    draw();
  },

  /* 서비스 소개 (2027-01-02): 플랫폼 장점을 한 페이지에. 신청은 리그 모집에서 */
  async about() {
    $('main').innerHTML = aboutBlock();
    try { // 운영 사례 숫자. 못 받아도 소개 글은 그대로 보임
      L = await loadLeague();
      const v = [[L.teams.length, '참여 팀'], [L.players.length, '등록 선수'], [doneGames().length, '기록된 경기'], [upGames().length, '남은 경기']];
      $('abNums').innerHTML = v.map(([n, l]) => `<div class="num"><div class="v">${n}</div><div class="l">${l}</div></div>`).join('');
      $('abNums').hidden = false;
    } catch (e) { console.error(e); }
  },

  /* 리그 모집 (2026-12-11 별도 페이지: 메뉴·위 '리그 운영 신청'·리그 선택 바 '리그 모집 중') */
  async join() {
    $('main').innerHTML = joinBlock();
    const m = $('joinModal');
    $('joinOpen').onclick = () => m.showModal();
    $('joinClose').onclick = $('joinCancel').onclick = () => m.close();
    m.onclick = (e) => { if (e.target === m) m.close(); }; // 바깥 누르면 닫힘
    let opened = 0;
    $('joinOpen').addEventListener('click', () => { opened = Date.now(); });
    $('joinForm').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target, v = (n) => f[n].value.trim(), done = () => { f.reset(); m.close(); alert('신청이 접수되었습니다. 확인 후 연락드리겠습니다.'); };
      // 봇 거르기: 숨긴 칸을 채웠거나 3초 안에 보냄 → 저장하지 않고 끝난 것처럼
      if (f.website.value || Date.now() - opened < 3000) return done();
      // 같은 브라우저 하루 1건
      if (Date.now() - Number(localStorage.getItem('applied_at') || 0) < 864e5) return alert('오늘 이미 신청하셨습니다. 확인 후 연락드리겠습니다.');
      const btn = f.querySelector('[type=submit]');
      btn.disabled = true;
      try {
        const ref = doc(collection(db, 'applies')), b = writeBatch(db);
        b.set(ref, { kind: f.kind.value, name: v('name'), region: v('region'), size: v('size'), rep: v('rep'), contact: v('contact'), at: serverTimestamp(), st: 'new', memo: '' });
        b.set(doc(db, 'public/applyGate'), { t: serverTimestamp(), id: ref.id });
        await b.commit();
        localStorage.setItem('applied_at', Date.now());
        done();
      } catch (err) {
        console.error(err);
        alert('지금은 신청이 몰려 있습니다. 잠시 뒤 다시 신청해 주세요.');
      } finally { btn.disabled = false; }
    };
  },

  /* 팀 (로그인했을 때만): 순위·명단·경기·선수 기록 */
  async team() {
    const t = params.get('t');
    if (!signed()) return gate('로그인하면 볼 수 있습니다', '팀 페이지는 로그인한 회원에게만 보입니다.');
    if (!L.teams.includes(t)) return gate('팀을 찾을 수 없습니다', '순위에서 다시 골라 주세요.', '홈으로');
    document.title = `${t} · ON THE ICE`;
    const div = L.divOf(t);
    const row = standings(div).find((r) => r.t === t);
    const roster = L.players.filter((p) => p.team === t || p.also.includes(t)).sort((a, b) => a.no - b.no);
    const games = L.games.filter((g) => g.home === t || g.away === t).sort((a, b) => when(b).localeCompare(when(a)));
    const st = sortStats(pstats(div).filter((s) => s.team === t), 'pts');
    $('main').innerHTML = `<div class="wrap">
      <div class="ph1"><div class="crumb"><a href="${link('standings', { div })}">순위</a> › 팀</div></div>
      <section style="padding-top:12px"><div class="card teamhead">${emblem(t, 88)}<div><h1>${esc(t)}</h1><div style="color:var(--gray)">${LEAGUE.name}${L.hasDivs ? ' · 디비전 ' + div : ''} · 선수 ${roster.length}명</div></div>
        <div class="facts"><div><b>${row.rk}위</b><span>순위</span></div><div><b>${row.pts}</b><span>승점</span></div><div><b>${row.w}-${row.d}-${row.l}</b><span>승-무-패</span></div><div><b>${sign(row.gf - row.ga)}</b><span>득실</span></div></div></div></section>
      <section style="padding-top:0"><div class="two">
        <div class="card panel"><h3>경기</h3>${games.map((g) => gameRow(g)).join('') || '<div class="empty">경기가 없습니다.</div>'}</div>
        <div class="card panel"><h3>명단</h3><div class="lineup" style="grid-template-columns:1fr"><ul>${roster.map((p) => `<li><span class="no">${p.no}</span><span>${esc(p.name)}${p.pos === 'GK' ? '<span class="gk">GK</span>' : ''}</span></li>`).join('')}</ul></div></div>
      </div></section>
      <section style="padding-top:0"><div class="card panel"><h3>선수 기록</h3><table><thead><tr><th></th><th class="l">선수</th><th class="l hide-s">팀</th><th class="hide-s">경기</th><th>골</th><th>어시</th><th class="on">포인트</th></tr></thead>
        <tbody>${statRows(st, 'pts', false) || '<tr><td colspan="7" class="empty">아직 기록이 없습니다.</td></tr>'}</tbody></table></div></section>
    </div>`;
  },
};

/* ---------- 페이지끼리 같이 쓰는 것 ---------- */
const sign = (n) => n > 0 ? '+' + n : String(n);
const dateText = (at) => { const d = new Date(+at || 0); return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`; };
const sortStats = (list, k) => [...list].sort((x, y) => y[k] - x[k] || y.pts - x.pts || y.g - x.g || x.p.name.localeCompare(y.p.name));

// 표 줄. 순위는 기준값이 같으면 같은 순위(둘째부터 비움). rankFrom: 검색·팀 고르기 전 전체 목록(순위는 전체 기준)
function statRows(list, k, pim, rankFrom = list) {
  const rank = new Map(); let prev = null, rk = 0;
  rankFrom.forEach((s, i) => { if (s[k] !== prev) rk = i + 1; prev = s[k]; rank.set(s.p.id, rk); });
  let last = null;
  return list.map((s) => {
    const r = rank.get(s.p.id), show = r !== last; last = r;
    const cell = (key, cls = '') => `<td class="${key === k ? 'big ' : ''}${cls}">${s[key]}</td>`;
    return `<tr><td class="rk ${r === 1 ? 'first' : ''}">${show ? r : ''}</td>
      <td class="l pn"><b>${esc(s.p.name)}</b><small>#${s.p.no}</small></td>
      <td class="l hide-s">${teamName(s.team, 26, false)}</td>
      <td class="hide-s">${s.gp}</td>${cell('g')}${cell('a')}${cell('pts')}${pim ? cell('pim', 'hide-s') : ''}</tr>`;
  }).join('');
}

async function newsCards(el, n) {
  const q = await getDocs(query(collection(db, 'news'), orderBy('at', 'desc'), limit(n)));
  const docs = q.docs.map((d) => ({ id: d.id, ...d.data() }));
  if (!docs.length) { el.innerHTML = '<div class="card empty" style="grid-column:1/-1">아직 소식이 없습니다.</div>'; return; }
  el.innerHTML = docs.map((x) => {
    const text = String(x.body || '').split('\n').filter((l) => !/^\{\{img:/.test(l.trim())).join(' ').trim();
    return `<a class="card nw" href="${link('news', { id: x.id })}"><div class="phot" id="ph_${x.id}"></div><div class="tx">
      <h4>${esc(x.title)}</h4><p>${esc(text)}</p><div class="dt">${dateText(x.at)}</div></div></a>`;
  }).join('');
  for (const x of docs.slice(0, 6)) {
    const m = String(x.body || '').match(/\{\{img:([^}]+)\}\}/);
    const ph = document.getElementById('ph_' + x.id);
    if (!m) { ph.remove(); continue; }
    getDoc(doc(db, 'news', x.id, 'imgs', m[1])).then((s) => { const v = s.data()?.img; if (v) ph.style.backgroundImage = `url(data:image/jpeg;base64,${v})`; }).catch(() => {});
  }
  for (const x of docs.slice(6)) document.getElementById('ph_' + x.id)?.remove();
}

/* ---------- 약관 글: 관리자가 앱 더보기에서 고친 서버 글(public/terms·privacy)이 있으면 그것, 없으면 아래 글 (2027-01-02, 제목 규칙은 앱 legal.dart와 같음) ---------- */
async function legalHtml(key, base) {
  try {
    const t = (await getDoc(doc(db, 'public', key))).data()?.body;
    if (!t || !t.trim()) return base;
    return t.split('\n').map((l) => l.trim()).filter(Boolean).map((l) =>
      /^(제\s*\d+\s*조(의\s*\d+)?\s*\(.*\)|부칙)$/.test(l) ? `<h3>${esc(l)}</h3>`
        : l.startsWith('- ') ? `<p class="sub">${esc(l.slice(2))}</p>` : `<p>${esc(l)}</p>`).join('\n');
  } catch (e) { console.error(e); return base; }
}

/* ---------- 이용약관·개인정보 처리방침 (tools/legal.py가 만듦, 직접 고치지 말 것) ---------- */
const TERMS = `
<p>ON THE ICE 서비스 이용약관입니다. 서비스를 이용하기 전에 꼭 읽어 주세요.</p>
<h3>제1조 (목적)</h3>
<p>이 약관은 ON THE ICE(이하 &quot;서비스&quot;)가 제공하는 스포츠 리그 기록 서비스의 이용과 관련하여 이용자와 서비스 운영자(이하 &quot;운영자&quot;) 간의 권리, 의무 및 책임사항을 정함을 목적으로 합니다.</p>
<h3>제2조 (용어의 정의)</h3>
<p>이 약관에서 사용하는 용어의 뜻은 다음과 같습니다.</p>
<p>① 서비스: 운영자가 홈페이지(ontheice.co.kr)와 앱으로 제공하는 경기 일정·결과, 순위, 선수 기록, 게시판, 경기 예측, 전광판 등의 기능</p>
<p>② 리그: 서비스 참가 승인을 받아 경기 기록을 관리하는 아마추어 스포츠 리그</p>
<p>③ 이용자: 이 약관에 따라 서비스를 이용하는 사람. 선수 계정으로 로그인하는 사람(이하 &quot;선수&quot;)과 로그인 없이 홈페이지를 보는 사람을 포함합니다.</p>
<p>④ 선수 계정: 소속 팀 대표가 제출한 선수 명단(이름, 등번호, 소속 팀)을 바탕으로 만들어지는 개인 계정</p>
<p>⑤ 관리자: 운영자와 운영자가 권한을 준 리그 운영진. 경기 기록 입력, 선수 명단 관리, 공지 등을 맡습니다.</p>
<p>⑥ 게시물: 이용자가 서비스에 올린 글, 댓글, 사진 등</p>
<h3>제3조 (운영자 정보의 제공)</h3>
<p>운영자는 이용자가 알 수 있도록 다음 사항을 홈페이지 또는 앱에 게시합니다. 제4호와 제5호는 연결 화면으로 볼 수 있게 합니다.</p>
<p class="sub">1. 서비스명: ON THE ICE</p>
<p class="sub">2. 운영자: 윤재범</p>
<p class="sub">3. 문의: contact.ontheice@gmail.com, 앱의 &#x27;관리자에게 문의하기&#x27;</p>
<p class="sub">4. 서비스 이용약관</p>
<p class="sub">5. 개인정보 처리방침</p>
<h3>제4조 (약관의 효력 및 변경)</h3>
<p>① 운영자는 이 약관을 홈페이지와 앱에 게시합니다.</p>
<p>② 운영자는 「약관의 규제에 관한 법률」, 「정보통신망 이용촉진 및 정보보호 등에 관한 법률」 등 관련 법령을 위반하지 않는 범위에서 이 약관을 바꿀 수 있습니다.</p>
<p>③ 약관을 바꿀 때는 적용일, 바뀌는 내용과 이유를 적어 적용일 7일 전부터 공지합니다. 이용자에게 불리한 변경은 30일 전부터 공지합니다.</p>
<p>④ 중요한 변경은 앱에서 다시 동의를 받습니다. 바뀐 약관에 동의하지 않으면 서비스 이용을 멈추고 계정 삭제를 요청할 수 있습니다.</p>
<h3>제5조 (이용 신청과 선수 계정)</h3>
<p>① 리그 또는 팀 대표가 홈페이지의 &#x27;참가 신청&#x27;으로 신청하면, 운영자가 확인하고 승인한 뒤 리그 페이지와 선수 계정을 만듭니다.</p>
<p>② 선수 계정은 소속 팀 대표가 제출한 명단으로 만들어집니다. 선수는 처음 로그인할 때 이 약관과 개인정보 수집·이용에 동의해야 앱을 이용할 수 있습니다.</p>
<p>③ 선수는 처음 로그인한 뒤 초기 비밀번호를 바꿔야 합니다.</p>
<p>④ 운영자는 다음 중 하나에 해당하는 신청은 거절할 수 있습니다.</p>
<p class="sub">1. 신청 내용에 거짓이나 빠진 것이 있는 경우</p>
<p class="sub">2. 다른 사람의 이름이나 정보를 도용한 경우</p>
<p class="sub">3. 법령이나 이 약관을 어기려는 목적인 경우</p>
<p class="sub">4. 그 밖에 이에 준하는 사유로 승인이 어렵다고 판단되는 경우</p>
<p>⑤ 설비에 여유가 없거나 기술적 문제가 있으면 문제가 풀릴 때까지 승인을 미룰 수 있습니다.</p>
<h3>제6조 (경기 기록과 공개)</h3>
<p>① 경기 기록은 리그의 공식 경기 기록지를 바탕으로 관리자가 입력합니다.</p>
<p>② 선수 이름, 등번호, 소속 팀, 경기 기록(출전, 골, 어시스트, 반칙 등)은 리그의 공식 기록으로 홈페이지에 로그인 없이 공개됩니다.</p>
<p>③ 기록이 틀렸으면 문의해 주세요. 확인한 뒤 고칩니다.</p>
<p>④ 경기 기록은 리그의 공식 기록이므로 선수 계정을 삭제해도 남을 수 있습니다.</p>
<h3>제7조 (개인정보의 보호)</h3>
<p>① 운영자는 「개인정보 보호법」 등 관련 법령과 개인정보 처리방침에 따라 이용자의 개인정보를 보호합니다.</p>
<p>② 이용자의 부주의(비밀번호 유출, 기기 분실 등)로 생긴 피해는 운영자가 책임지지 않습니다. 다만 운영자의 고의 또는 중대한 과실이 있는 경우는 예외로 합니다.</p>
<h3>제8조 (운영자의 의무)</h3>
<p>① 운영자는 관련 법령과 이 약관에 따라 서비스를 성실하게 운영합니다.</p>
<p>② 운영자는 개인정보 보호를 위한 보안 조치를 갖추고, 이용자의 동의 없이 개인정보를 제3자에게 제공하지 않습니다.</p>
<p>③ 운영자는 장애나 오류가 생기면 빨리 복구하도록 노력합니다. 다만 천재지변 등 어쩔 수 없는 경우는 예외로 합니다.</p>
<p>④ 운영자는 이용자가 오류 신고, 개선 요청, 문의를 할 수 있는 창구(앱의 &#x27;관리자에게 문의하기&#x27;, 이메일)를 둡니다.</p>
<h3>제9조 (이용자의 의무)</h3>
<p>① 이용자는 이 약관과 서비스 안내를 지켜야 하며, 이를 어겨 생긴 책임은 이용자에게 있습니다.</p>
<p>② 선수 계정은 본인만 쓸 수 있으며 다른 사람에게 빌려주거나 넘길 수 없습니다.</p>
<p>③ 계정이 도용된 것을 알게 되면 바로 운영자에게 알려야 합니다.</p>
<p>④ 서비스에서 알게 된 다른 선수의 정보를 허락 없이 외부에 알리거나 영리 목적으로 쓸 수 없습니다.</p>
<h3>제10조 (금지행위)</h3>
<p>① 이용자는 다음 행위를 해서는 안 됩니다.</p>
<p class="sub">1. 정해진 방법이 아닌 비정상적인 방법으로 시스템에 접근하거나 서비스를 이용하는 행위</p>
<p class="sub">2. 다른 사람의 계정이나 정보를 도용하는 행위</p>
<p class="sub">3. 욕설, 비방, 명예훼손 등 다른 사람에게 피해를 주는 행위</p>
<p class="sub">4. 다른 사람의 개인정보를 올리는 행위</p>
<p class="sub">5. 광고, 홍보, 도배 등 서비스 목적과 관계없는 게시물을 올리는 행위</p>
<p class="sub">6. 경기 예측을 돈이나 상품을 건 내기에 이용하는 행위</p>
<p class="sub">7. 그 밖에 법령이나 공공질서에 어긋나는 행위</p>
<p>② 이용자가 이 조의 금지행위를 하면 운영자는 게시물을 지우거나 서비스 이용을 제한할 수 있습니다.</p>
<h3>제11조 (게시물)</h3>
<p>① 게시물의 책임은 쓴 사람에게 있습니다.</p>
<p>② 제10조에 해당하는 게시물은 알리지 않고 지우거나 가릴 수 있습니다.</p>
<p>③ 팀 게시판의 글은 같은 팀 선수만 볼 수 있습니다.</p>
<p>④ 게시물의 저작권은 쓴 사람에게 있으며, 운영자는 서비스 안에서 보여 주는 용도로만 씁니다.</p>
<h3>제12조 (경기 예측)</h3>
<p>경기 예측은 재미를 위한 무료 기능입니다. 예측 점수와 랭킹은 돈이나 상품으로 바꿀 수 없으며, 내기에 쓰면 안 됩니다.</p>
<h3>제13조 (서비스 이용 제한)</h3>
<p>① 이용자가 다음 중 하나에 해당하면 운영자는 서비스의 전부 또는 일부 이용을 제한할 수 있습니다.</p>
<p class="sub">1. 다른 사람의 정보로 서비스를 신청하거나 이용한 경우</p>
<p class="sub">2. 제9조의 의무를 어긴 경우</p>
<p class="sub">3. 제10조의 금지행위를 한 경우</p>
<p class="sub">4. 그 밖에 이 약관을 어긴 경우</p>
<p>② 이에 따른 이용 제한으로 생긴 손해는 운영자의 고의 또는 중대한 과실이 없는 한 책임지지 않습니다.</p>
<h3>제14조 (서비스의 변경 및 중단)</h3>
<p>① 운영자는 다음의 경우 서비스의 전부 또는 일부를 잠시 멈출 수 있습니다. 이 경우 미리 공지하며, 미리 알리기 어려우면 나중에 공지합니다.</p>
<p class="sub">1. 시스템 점검, 서버 교체 등 기술적 조치가 필요한 경우</p>
<p class="sub">2. 정전, 장비 장애, 통신망 오류 등 외부 요인으로 서비스가 어려운 경우</p>
<p class="sub">3. 천재지변, 보안 위협 등 운영자가 통제할 수 없는 경우</p>
<p>② 운영자는 서비스를 더 좋게 하기 위해 기능을 바꾸거나 더하거나 뺄 수 있으며, 큰 변경은 미리 공지합니다. 다만 급한 보안·오류 수정은 나중에 공지할 수 있습니다.</p>
<p>③ 서비스는 무료로 제공되며, 운영 사정에 따라 서비스를 끝낼 수 있습니다. 이 경우 30일 전에 공지합니다.</p>
<h3>제15조 (책임의 제한)</h3>
<p>① 서비스는 무료로 제공됩니다. 운영자는 고의 또는 중대한 과실이 없는 한 기록 오류나 서비스 중단으로 생긴 손해를 책임지지 않습니다.</p>
<p>② 운영자는 이용자끼리 생긴 분쟁에 개입하지 않으며, 이로 인한 손해를 책임지지 않습니다.</p>
<h3>제16조 (준거법 및 관할)</h3>
<p>이 약관은 대한민국 법률에 따라 해석되며, 서비스 이용과 관련해 생긴 분쟁은 「민사소송법」에 따른 관할 법원에서 해결합니다.</p>
<h3>부칙</h3>
<p>이 약관은 2026년 12월 16일부터 시행합니다.</p>`;

const PRIVACY = `
<p>ON THE ICE(이하 &quot;서비스&quot;)는 「개인정보 보호법」 제30조에 따라 정보주체의 개인정보를 보호하고 관련 고충을 원활하게 처리할 수 있도록 다음과 같이 개인정보 처리방침을 정하여 공개합니다.</p>
<h3>제1조 (개인정보의 처리 목적)</h3>
<p>서비스는 다음 목적으로만 개인정보를 처리합니다. 목적이 바뀌면 「개인정보 보호법」 제18조에 따라 별도로 동의를 받습니다.</p>
<p class="sub">1. 리그 참가 신청 접수와 처리: 신청 확인, 대표자 연락, 리그 페이지와 선수 계정 개설</p>
<p class="sub">2. 선수 계정 관리: 본인 확인(로그인), 부정 이용 방지</p>
<p class="sub">3. 리그 기록 제공: 경기 일정·결과, 순위, 선수 개인 기록의 집계와 공개</p>
<p class="sub">4. 앱 서비스 제공: 팀 게시판, 공지·뉴스 댓글, 경기 예측, 프로필 사진, 문의 응대</p>
<p class="sub">5. 심판·기록원 경기 배정 관리</p>
<h3>제2조 (처리하는 개인정보 항목)</h3>
<p>① 서비스는 다음 개인정보를 처리합니다.</p>
<p class="sub">1. 리그 참가 신청(홈페이지): (필수) 신청 구분, 리그·팀 이름, 대표자 이름, 대표자 연락처 / (선택) 지역·링크장, 팀 수·선수 수</p>
<p class="sub">2. 선수 계정: (필수) 이름, 등번호, 소속 팀, 포지션(골리 여부), 비밀번호. 비밀번호는 암호화되어 저장되며 운영자도 볼 수 없습니다.</p>
<p class="sub">3. 경기 기록: 출전 여부, 골, 어시스트, 반칙, 골리 세이브</p>
<p class="sub">4. 앱 이용 중 직접 입력(선택): 프로필 사진, 게시글·댓글·좋아요, 문의 내용, 경기 예측</p>
<p class="sub">5. 심판·기록원: 심판·기록원 여부, 배정된 경기</p>
<p class="sub">6. 자동으로 생기는 정보: 약관 동의 일시, 로그인 일시, 접속 기록(IP 주소, 브라우저 종류)</p>
<p>② 선수 정보(이름, 등번호, 소속 팀, 포지션)는 소속 팀 대표가 제출한 선수 명단으로, 경기 기록은 리그의 공식 경기 기록지로 받습니다. 그 밖의 정보는 이용자가 홈페이지나 앱에 직접 입력합니다.</p>
<p>③ 서비스는 만 14세 미만 아동의 개인정보를 처리하지 않습니다.</p>
<h3>제3조 (개인정보의 처리 및 보유 기간)</h3>
<p>① 서비스는 정보주체의 동의(「개인정보 보호법」 제15조 제1항 제1호)를 근거로 개인정보를 처리하며, 동의받은 기간 안에서 보유합니다.</p>
<p>② 보유 기간은 다음과 같습니다.</p>
<p class="sub">1. 리그 참가 신청: 처리를 마친 뒤 1년. 승인된 리그는 리그 운영 기간 동안</p>
<p class="sub">2. 선수 계정과 앱 이용 정보: 계정 삭제를 요청하거나 리그 참여가 끝날 때까지</p>
<p class="sub">3. 경기 기록(이름, 등번호, 소속 팀, 기록): 리그의 공식 기록으로 리그 운영 기간 동안</p>
<h3>제4조 (개인정보의 공개 범위)</h3>
<p>① 홈페이지(ontheice.co.kr)에는 선수 이름, 등번호, 소속 팀, 경기 기록만 로그인 없이 공개합니다.</p>
<p>② 프로필 사진, 연락처, 심판·기록원 이름, 게시판 글은 홈페이지에 공개하지 않습니다.</p>
<p>③ 앱에서는 같은 리그 선수에게 프로필 사진과 게시글·댓글이 보입니다. 팀 게시판은 같은 팀 선수만 볼 수 있습니다.</p>
<h3>제5조 (개인정보의 제3자 제공)</h3>
<p>서비스는 제1조에서 밝힌 범위에서만 개인정보를 처리하며, 정보주체의 동의나 법률의 특별한 규정 등 「개인정보 보호법」 제17조 및 제18조에 해당하는 경우에만 제3자에게 제공합니다.</p>
<h3>제6조 (개인정보 처리 위탁 및 국외 이전)</h3>
<p>① 서비스는 원활한 운영을 위해 다음과 같이 개인정보 처리 업무를 위탁하고 있습니다.</p>
<p class="sub">Google LLC (Firebase): 데이터 저장, 로그인 처리</p>
<p class="sub">GitHub, Inc. (GitHub Pages): 홈페이지 운영</p>
<p>② 데이터는 Google의 서울 데이터센터에 저장됩니다. 다만 로그인 처리를 위해 다음과 같이 국외로 이전됩니다.</p>
<p class="sub">이전받는 자: Google LLC</p>
<p class="sub">이전 국가: 미국 등 Google 데이터센터가 있는 국가</p>
<p class="sub">이전 항목: 선수 계정 아이디, 비밀번호(암호화), 로그인 일시</p>
<p class="sub">이전 시기와 방법: 로그인할 때 네트워크로 전송</p>
<p class="sub">이용 목적과 보유 기간: 로그인 처리, 계정 삭제 때까지</p>
<p class="sub">이전받는 자: GitHub, Inc. (미국) / 이전 항목: 홈페이지 접속 기록(IP 주소, 브라우저 종류) / 목적: 홈페이지 운영</p>
<p>③ 국외 이전을 원하지 않으면 계정 삭제를 요청할 수 있습니다. 이 경우 앱 서비스를 이용할 수 없습니다.</p>
<p>④ 위탁 업무의 내용이나 수탁자가 바뀌면 이 처리방침으로 바로 알립니다.</p>
<h3>제7조 (정보주체의 권리와 행사 방법)</h3>
<p>① 정보주체는 언제든지 다음 권리를 행사할 수 있습니다.</p>
<p class="sub">1. 개인정보 열람 요구</p>
<p class="sub">2. 잘못된 개인정보의 정정·삭제 요구</p>
<p class="sub">3. 처리정지 요구</p>
<p>② 권리 행사는 앱의 &#x27;관리자에게 문의하기&#x27; 또는 이메일(contact.ontheice@gmail.com)로 할 수 있으며, 서비스는 지체 없이 조치합니다.</p>
<p>③ 법정대리인이나 위임을 받은 사람을 통해서도 권리를 행사할 수 있습니다.</p>
<p>④ 「개인정보 보호법」 제35조 제4항, 제37조 제2항에 따라 권리가 제한될 수 있습니다.</p>
<p>⑤ 서비스는 요구한 사람이 본인이거나 정당한 대리인인지 확인합니다.</p>
<h3>제8조 (개인정보의 파기 절차 및 방법)</h3>
<p>① 서비스는 보유 기간이 지나거나 처리 목적을 이루면 지체 없이 개인정보를 파기합니다. 다만 다른 법령에 따라 보존해야 하는 경우는 예외로 합니다.</p>
<p>② 전자 파일은 복구할 수 없는 방법으로 지우고, 종이에 출력된 개인정보는 분쇄하거나 소각합니다.</p>
<h3>제9조 (개인정보의 안전성 확보 조치)</h3>
<p>서비스는 「개인정보 보호법」 제29조에 따라 다음과 같은 조치를 하고 있습니다.</p>
<p class="sub">1. 관리자 최소화: 개인정보를 다룰 수 있는 관리자 계정을 최소한으로 둡니다.</p>
<p class="sub">2. 접근 제한: 서버 보안 규칙으로 본인과 관리자만 해당 정보를 읽고 쓸 수 있게 합니다.</p>
<p class="sub">3. 암호화: 비밀번호는 암호화하여 저장하고, 모든 통신은 HTTPS로 암호화합니다.</p>
<p class="sub">4. 백업: 데이터를 매일 백업하여 손실에 대비합니다.</p>
<h3>제10조 (자동 수집 장치의 설치·운영 및 거부)</h3>
<p>① 서비스는 쿠키(cookie)와 광고·분석 도구를 사용하지 않습니다.</p>
<p>② 로그인 상태 유지와 화면 설정 저장을 위해 브라우저·기기 저장소를 사용합니다. 브라우저 설정에서 지울 수 있으며, 지우면 로그아웃됩니다.</p>
<h3>제11조 (개인정보 보호책임자)</h3>
<p>서비스는 개인정보 처리에 관한 업무를 총괄하고 관련 불만을 처리하기 위해 다음과 같이 개인정보 보호책임자를 지정하고 있습니다.</p>
<p class="sub">개인정보 보호책임자: 윤재범 (ON THE ICE 운영자)</p>
<p class="sub">연락처: contact.ontheice@gmail.com</p>
<p>개인정보 열람 청구도 위 연락처로 할 수 있습니다. 개인정보보호위원회 개인정보 포털(www.privacy.go.kr)에서도 열람 등을 요청할 수 있습니다.</p>
<h3>제12조 (권익침해 구제 방법)</h3>
<p>개인정보 침해에 대한 피해 구제나 상담이 필요하면 아래 기관에 문의할 수 있습니다.</p>
<p class="sub">1. 개인정보 침해신고센터 (한국인터넷진흥원): privacy.kisa.or.kr, (국번 없이) 118</p>
<p class="sub">2. 개인정보 분쟁조정위원회: www.kopico.go.kr, 1833-6972</p>
<p class="sub">3. 대검찰청: www.spo.go.kr, (국번 없이) 1301</p>
<p class="sub">4. 경찰청: ecrm.police.go.kr, (국번 없이) 182</p>
<h3>제13조 (개인정보 처리방침의 변경)</h3>
<p>① 이 방침은 2026년 12월 16일부터 시행합니다.</p>
<p>② 이 방침을 바꿀 때는 시행 7일 전부터 홈페이지와 앱에 공지합니다.</p>`;

/* ---------- 운영자 ---------- */
const ADMINS = ['jaebeomyune@gmail.com', 'contact.ontheice@gmail.com']; // 최고관리자 (서버 규칙 isAdmin과 같게)
const ST = { new: '새 신청', contact: '연락함', ok: '승인', no: '거절' };
const fmtAt = (d) => `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
function adminLogin() {
  $('main').innerHTML = `<div class="wrap"><form class="card login" id="lf">
    <div class="eyebrow">플랫폼 관리</div><h2>운영자 로그인</h2>
    <p>ON THE ICE 운영자 계정으로 로그인하세요. 선수는 위 '로그인'에서 앱으로 들어갑니다.</p>
    <label>이메일<input name="e" type="email" required autocomplete="username"></label>
    <label>비밀번호<input name="p" type="password" required autocomplete="current-password"></label>
    <span class="err" id="le"></span>
    <button class="btn blue big" type="submit">로그인</button></form></div>`;
  $('lf').onsubmit = async (e) => {
    e.preventDefault();
    try { await signInWithEmailAndPassword(auth, e.target.e.value.trim(), e.target.p.value); }
    catch { $('le').textContent = '이메일 또는 비밀번호가 맞지 않습니다.'; }
  };
}

/* 서비스 소개 (2027-01-02). 화면 그림은 사진이 아니라 HTML로 그린 예시(가상의 팀·이름) */
const abTable = () => `<table class="ab-t"><thead><tr><th></th><th class="l">팀</th><th>승</th><th>무</th><th>패</th><th>득실</th><th>승점</th></tr></thead><tbody>
  ${[['블루웨이브', 4, 1, 1, '+9', 13], ['레드폭스', 3, 1, 2, '+4', 10], ['화이트베어', 2, 1, 3, '-3', 7], ['그린호크', 1, 1, 4, '-10', 4]]
    .map(([t, ...v], i) => `<tr><td>${i + 1}</td><td class="l"><b>${t}</b></td>${v.map((x, j) => `<td${j === 4 ? ' class="p"' : ''}>${x}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const abPhone = () => `<div class="ab-phone"><div class="ab-me"><b>홍길동</b><small>#10 · 블루웨이브</small></div>
  <div class="ab-four">${[[6, '경기'], [5, '골'], [4, '어시'], [9, '포인트']].map(([v, l]) => `<div><b>${v}</b><small>${l}</small></div>`).join('')}</div>
  <div class="ab-box"><b>이번주 경기</b><div class="ab-line"><span>토 21:00</span><span>블루웨이브 vs 레드폭스</span></div></div>
  <div class="ab-box"><b>리그 TOP 3</b>${[['홍길동', 9], ['김철수', 7], ['이영수', 6]].map(([n, v], i) => `<div class="ab-line"><span>${i + 1}&nbsp; ${n}</span><span class="p">${v}</span></div>`).join('')}</div></div>`;
const abBoard = () => `<div class="ab-board"><div class="t"><small>HOME</small><b>2</b></div><div class="c"><b>12:34</b><small>2P</small></div><div class="t"><small>AWAY</small><b>1</b></div>
  <table><thead><tr><th></th><th>1P</th><th>2P</th><th>3P</th><th>TOT</th></tr></thead><tbody><tr><td>HOME</td><td>1</td><td>1</td><td></td><td>2</td></tr><tr><td>AWAY</td><td>0</td><td>1</td><td></td><td>1</td></tr></tbody></table></div>`;
const abGame = () => `<div class="ab-win"><div class="ab-score"><b>블루웨이브</b><strong>3 : 2</strong><b>레드폭스</b></div>
  ${[['1P', '홍길동', '어시 김철수'], ['2P', '이영수', '어시 홍길동'], ['3P', '홍길동', '어시 김철수, 이영수']].map(([p, n, a]) => `<div class="ab-line"><span>${p}&nbsp; <b>${n}</b></span><span>${a}</span></div>`).join('')}
  <div class="ab-to">순위와 개인 기록에 바로 반영</div></div>`;
const aboutBlock = () => {
  const feats = [
    ['경기 기록만 넣으면 순위까지 정리됩니다', '득점, 어시스트, 반칙을 입력하면 팀 순위와 선수 개인 기록이 함께 바뀝니다. 승점을 따로 계산하거나 표를 다시 만들 필요가 없습니다.', abGame()],
    ['로그인 없이 보는 리그 홈페이지', '일정과 결과, 순위, 선수 기록, 뉴스를 누구나 볼 수 있습니다. 주소만 보내면 가족과 지인도 바로 확인합니다.', `<div class="ab-win"><div class="ab-bar"><i></i><i></i><i></i><span>ontheice.co.kr</span></div>${abTable()}</div>`],
    ['선수마다 갖는 개인 계정', '선수는 앱에서 내 기록과 이번주 경기를 확인하고 팀 게시판에서 이야기를 나눕니다.', abPhone()],
    ['태블릿으로 쓰는 전광판과 기록지', '경기 시계, 피리어드별 점수, 반칙 시간을 태블릿 한 대로 진행합니다. 전광판에 남긴 득점과 반칙은 경기 기록지로 정리됩니다.', abBoard()],
  ];
  const cards = (list) => list.map(([t, d]) => `<div><b>${t}</b><span>${d}</span></div>`).join('');
  return `<div class="ab">
  <div class="hero"><div class="wrap ab-hero">
    <div><div class="eyebrow">서비스 소개</div>
      <h1>리그 운영, <br>기록부터 공개까지 한&nbsp;번에</h1>
      <p>경기 기록, 순위, 선수 기록, 리그 홈페이지와 앱을 ON THE ICE 하나로 운영하세요. 아이스하키 외 다른 종목의 리그도 신청을 받습니다.</p>
      <div class="btns"><a class="btn blue big" href="${link('join')}">리그 모집 보기</a><a class="btn line big" href="${BASE}?league=${LEAGUE.id}#league">운영 중인 리그 보기</a></div></div>
    <div class="ab-shot"><div class="ab-win"><div class="ab-bar"><i></i><i></i><i></i><span>ontheice.co.kr</span></div>${abTable()}</div>${abPhone()}</div>
  </div></div>
  <div class="wrap">
    <section><div class="sh"><h2>리그를 운영하며 이런 점이 불편하셨나요?</h2></div>
      <div class="feat three">${cards([
    ['종이로만 남는 기록지', '지난 경기를 찾아보려면 사진첩이나 서류철을 뒤져야 합니다.'],
    ['매번 직접 계산하는 순위', '경기가 끝날 때마다 승점과 득실을 다시 계산해 표를 고칩니다.'],
    ['대화방에 묻히는 일정', '경기 시간과 장소를 묻는 질문이 계속 반복됩니다.']])}</div></section>
    <section class="ab-feats"><div class="sh"><h2>ON THE ICE로 이렇게 바뀝니다</h2></div>
      ${feats.map(([t, d, m]) => `<div class="ab-row"><div class="ab-txt"><h3>${t}</h3><p>${d}</p></div><div class="ab-pic" aria-hidden="true">${m}</div></div>`).join('')}
      <p class="ab-note">화면 속 팀과 이름, 기록은 예시입니다.</p></section>
    <section><div class="sh"><h2>경기가 없는 날에도 즐길 거리가 있습니다</h2></div>
      <div class="feat">${cards([
    ['경기 예측', '최다 득점자, 첫 골 주인공, 경기 결과를 맞히고 랭킹을 겨룹니다.'],
    ['팀 게시판', '같은 팀 선수끼리만 글과 댓글을 주고받습니다.'],
    ['리그 뉴스', '경기 결과와 리그 소식을 사진과 함께 기사로 전합니다.'],
    ['경기 영상', '리그 유튜브 채널의 경기 영상을 홈페이지에서 바로 봅니다.']])}</div></section>
    <section><div class="sh"><h2>누가 쓰면 좋을까요?</h2></div>
      <div class="feat">${cards([
    ['리그 운영자', '일정, 결과, 순위, 공지를 한곳에서 관리합니다.'],
    ['팀', '팀 성적과 선수 기록을 한눈에 보고 게시판으로 소통합니다.'],
    ['선수', '시즌 동안 쌓인 내 경기, 골, 어시스트를 확인합니다.'],
    ['심판·기록원', '배정된 경기를 모아 보고 전용 게시판을 씁니다.']])}</div></section>
    <section><div class="sh"><div><h2>${LEAGUE.name}가 함께하고 있습니다</h2><div class="sub">2026~2027 시즌</div></div><a class="more" href="${BASE}?league=${LEAGUE.id}#league">리그 보기</a></div>
      <div class="nums" id="abNums" hidden></div></section>
    <section><div class="sh"><h2>자주 묻는 질문</h2></div>
      <div class="card ab-faq">${[
    ['이용 비용은 얼마인가요?', '리그 규모와 필요한 기능을 확인한 뒤 신청 시 안내해 드립니다.'],
    ['아이스하키가 아닌 종목도 신청할 수 있나요?', '네, 다른 종목의 리그도 신청을 받습니다. 종목에 필요한 기록 항목을 확인한 뒤 안내해 드립니다.'],
    ['신청할 때 무엇을 준비하면 되나요?', '리그 또는 팀 이름과 대표자 연락처만 있으면 신청할 수 있습니다. 승인 후 선수 이름과 등번호가 담긴 명단을 요청드립니다.'],
    ['선수들이 앱을 따로 설치해야 하나요?', '아니요. 인터넷 브라우저에서 바로 쓸 수 있고, 휴대폰 홈 화면에 추가하면 앱처럼 열립니다. 플레이스토어와 앱스토어에도 곧 공개될 예정입니다.'],
    ['홈페이지에 선수 정보가 얼마나 공개되나요?', '이름, 등번호, 소속 팀과 경기 기록만 공개됩니다. 선수 사진은 홈페이지에 나오지 않습니다.'],
  ].map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div></section>
  </div>
  <div class="ab-end"><div class="wrap"><h2>우리 리그도 시작해 보세요</h2><p>신청을 남겨 주시면 확인 후 연락드립니다.</p><a class="btn blue big" href="${link('join')}">참가 신청하러 가기</a></div></div>
  </div>`;
};

const joinBlock = () => `<div class="join" id="join"><div class="wrap">
  <div class="eyebrow">리그 모집</div>
  <h2 style="font-size:clamp(26px,4vw,34px)">ON THE ICE 참여하기</h2>
  <p style="color:var(--gray);font-size:17px;margin-top:10px">리그 관리가 필요하시면 언제든지 신청해 주세요. 승인 후 리그 페이지와 선수 계정을 만들어 드립니다. <a class="more" href="${link('about')}">서비스 소개 보기</a></p>
  <div class="steps">
    <div><b>참가 신청</b><span>리그 또는 팀 대표가 참가 신청 버튼으로 신청</span></div>
    <div><b>승인·자료 요청</b><span>ON THE ICE가 확인하고 팀원 명단을 요청</span></div>
    <div><b>명단 등록</b><span>이름·등번호를 등록하고 선수 계정 발급</span></div>
    <div><b>운영 시작</b><span>일정·결과·순위가 홈페이지와 앱에 공개</span></div>
  </div>
  <button class="btn blue big" id="joinOpen" type="button" style="margin-top:40px">참가 신청</button>
</div></div>
<dialog class="modal" id="joinModal"><div class="mhead"><h3>참가 신청</h3><button class="mx" id="joinClose" type="button" aria-label="닫기">✕</button></div>
  <form class="form" id="joinForm">
    <div><label>신청 구분</label><select name="kind"><option value="league">리그 운영</option><option value="team">팀 참가 (기존 리그)</option></select></div>
    <div><label>리그 또는 팀 이름</label><input name="name" maxlength="40" required placeholder="예: 대경리그, 울브스"></div>
    <div><label>지역·링크장</label><input name="region" maxlength="60" placeholder="예: 대구실내빙상장"></div>
    <div><label>팀 수 / 선수 수</label><input name="size" maxlength="40" placeholder="예: 5팀 / 120명"></div>
    <div><label>대표자 이름</label><input name="rep" maxlength="20" required></div>
    <div><label>대표자 연락처</label><input name="contact" maxlength="60" minlength="5" required placeholder="휴대폰 또는 이메일"></div>
    <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <label class="agree full"><input type="checkbox" name="agree" required> 신청 확인을 위한 개인정보(이름·연락처) 수집에 동의합니다. <a href="${link('privacy')}" target="_blank">처리방침 보기</a></label>
    <div class="full btns"><button class="btn line big" type="button" id="joinCancel">취소</button><button class="btn blue big" type="submit">신청하기</button></div>
  </form>
</dialog>`;
