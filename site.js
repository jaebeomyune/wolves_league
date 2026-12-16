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
const LEAGUES = [{ id: 'daegyeong', name: '대경리그', card: '대경리그 아이스하키', region: '대구', doc: 'public/league' }];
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
const pl = (id) => L.byId.get(id);
const pname = (id, no) => { const p = pl(id); return p ? `#${p.no} ${esc(p.name)}` : (no ? `#${no}` : '(선수 기록 없음)'); };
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
      if (e.a != null) { const x = r.get(e.a); if (x) { x.a++; x.seen ??= e.t; } }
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
const doneGames = () => L.games.filter((g) => g.done).sort((a, b) => when(b).localeCompare(when(a)));
const upGames = () => L.games.filter((g) => !g.done && g.date >= today()).sort((a, b) => when(a).localeCompare(when(b)));

function frame(page) {
  const nav = [['', '홈'], ['schedule', '일정·결과'], ['standings', '순위'], ['stats', '기록'], ['news', '뉴스'], ['join', '리그 모집']];
  document.body.insertAdjacentHTML('afterbegin', `
    ${PREVIEW ? '<div class="draft"><b>초안</b>새 홈페이지 미리보기 · 최고관리자만 보임 · 지금 사이트에는 반영되지 않음</div>' : ''}
    <header><div class="wrap">
      <a class="logo" href="${link('')}"><img src="${ASSET}figma/logo_ring.svg" alt="">ON THE ICE</a>
      <nav id="nav">${nav.map(([p, l]) => `<a href="${link(p)}" class="${p === page || (!p && page === 'home') ? 'on' : ''}">${l}</a>`).join('')}
</nav>
      <a class="btn line" id="joinBtn" href="${link('join')}"><span class="hide-s">리그&nbsp;</span>운영 신청</a>
      <a class="btn blue" id="loginBtn" target="_blank" href="${APP}">로그인</a>
      <button class="menu" id="menuBtn" aria-label="메뉴"><span></span></button>
    </div></header>`);
  document.body.insertAdjacentHTML('beforeend', `<footer><div class="wrap">
    <div><b>ON THE ICE</b>스포츠 리그 플랫폼</div>
    <div class="links"><a href="${link('join')}">리그 모집</a><a target="_blank" href="${APP}">로그인</a><a href="${link('terms')}">이용약관</a><a href="${link('privacy')}"><b>개인정보처리방침</b></a><a href="${link('admin')}">운영자 로그인</a></div>
  </div></footer>`);
  $('menuBtn').onclick = () => $('nav').classList.toggle('open');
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
      if (!['news', 'join', 'admin', 'privacy', 'terms'].includes(page)) L = parse((await getDoc(doc(db, LEAGUE.doc))).data() || {});
      await PAGES[page]();
    } catch (e) {
      console.error(e);
      gate('불러오지 못했습니다', '잠시 뒤 다시 열어 주세요.', '다시 열기');
    }
  });
}

/* ---------- 페이지 ---------- */
const PAGES = {
  /* 홈: 플랫폼 소개 + 리그 요약 + 리그 모집 */
  async home() {
    const done = doneGames(), up = upGames();
    $('main').innerHTML = `
    <div class="hero"><div class="wrap">
      <div>
        <div class="eyebrow">스포츠 리그 플랫폼</div>
        <h1>경기 기록과 순위, <br>선수 기록을 한곳에서</h1>
        <p>온더아이스는 경기 기록과 선수 개인 기록을 쉽게 관리할 수 있습니다.</p>
      </div>
      <div class="nums">
        <div class="num"><div class="v">${LEAGUES.length}</div><div class="l">참여 리그</div></div>
        <div class="num"><div class="v">${L.teams.length}</div><div class="l">참여 팀</div></div>
        <div class="num"><div class="v">${L.players.length}</div><div class="l">등록 선수</div></div>
        <div class="num"><div class="v">${done.length}</div><div class="l">기록된 경기</div></div>
      </div>
    </div></div>
    <div class="wrap">
      <div class="leagues">${LEAGUES.map((l) => `<a class="lg ${l === LEAGUE ? 'on' : ''}" href="${BASE}?league=${l.id}#league">${l.card}</a>`).join('')}
        <a class="lg wait" href="${link('join')}">리그 모집 중</a></div>
      <div class="league-title" id="league"><h2>${LEAGUE.name}</h2><span class="tag">2026 시즌</span>
        <span class="sub">${L.hasDivs ? '디비전 1·2 · ' : ''}${L.teams.length}팀</span></div>
      <section>
        <div class="sh"><h2>최근 경기 결과</h2><a class="more" href="${link('schedule')}">전체 일정·결과</a></div>
        <div class="results">${done.slice(0, 8).map(resultCard).join('') || '<div class="card empty" style="grid-column:1/-1">아직 끝난 경기가 없습니다.</div>'}</div>
      </section>
      <section style="padding-top:0"><div class="two">
        <div class="card panel"><h3>다가오는 경기 <a class="more" href="${link('schedule')}">전체</a></h3>
          <div>${up.slice(0, 6).map((g) => gameRow(g)).join('') || '<div class="empty">예정된 경기가 없습니다.</div>'}</div></div>
        <div class="card panel"><h3>순위 <span class="ctrl"><span class="tabs" id="stDiv"></span><a class="more" href="${link('standings')}">전체</a></span></h3>
          <table><thead><tr><th></th><th class="l">팀</th><th>경기</th><th class="hide-s">승</th><th class="hide-s">무</th><th class="hide-s">패</th><th>득실</th><th>승점</th></tr></thead><tbody id="stBody"></tbody></table></div>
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
            <span class="who"><b>${pname(e.s)}</b>${e.a ? `<small>어시 ${pname(e.a)}</small>` : ''}</span></div>`) : ''}
          ${g.hx + g.ax ? `<div class="ev"><span class="who" style="color:var(--gray)">득점자 기록이 없는 골 ${g.hx ? esc(g.home) + ' ' + g.hx : ''}${g.hx && g.ax ? ', ' : ''}${g.ax ? esc(g.away) + ' ' + g.ax : ''}</span></div>` : ''}
          ${!goals.length && !(g.hx + g.ax) ? '<div class="empty">득점이 없습니다.</div>' : ''}
        </div>
        <div class="card panel"><h3>반칙</h3>
          ${g.pen.length ? byPer([...g.pen].sort((a, b) => a.p - b.p || (a.min || '').localeCompare(b.min || '')), (e) => `<div class="ev"><span class="tmn">${esc(e.min || '')}</span>${emblem(e.t, 26)}
            <span class="who"><b>${pname(e.pl, e.no)}</b><small>${esc(e.what || '반칙')}</small></span><span class="pm">${e.mins}분</span></div>`) : '<div class="empty">반칙이 없습니다.</div>'}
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
        <div class="card panel"><table><thead><tr><th></th><th class="l">팀</th><th>경기</th><th>승</th><th>무</th><th>패</th><th class="hide-s">득점</th><th class="hide-s">실점</th><th>득실</th><th>승점</th></tr></thead><tbody id="body"></tbody></table></div>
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
    $('main').innerHTML = `<div class="wrap"><div class="ph1"><div class="crumb">ON THE ICE</div><h1>이용약관</h1></div><div class="card doc">${TERMS}</div></div>`;
  },

  /* 개인정보처리방침 (2026-12-16) */
  async privacy() {
    $('main').innerHTML = `<div class="wrap"><div class="ph1"><div class="crumb">ON THE ICE</div><h1>개인정보처리방침</h1></div><div class="card doc">${PRIVACY}</div></div>`;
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

/* ---------- 이용약관 (2026-12-16, 앱 lib/legal.dart kTerms와 같은 내용) ---------- */
const TERMS = `
<p>이 약관은 ON THE ICE(이하 '서비스')가 제공하는 스포츠 리그 기록 서비스(홈페이지와 앱)의 이용 조건을 정합니다.</p>
<h3>제1조 서비스 내용</h3>
<p>서비스는 경기 일정·결과, 순위, 선수 개인 기록, 선수 계정, 팀 게시판, 경기 예측, 전광판 등을 무료로 제공합니다.</p>
<h3>제2조 계정</h3>
<p>선수 계정은 리그가 등록한 명단으로 만들어집니다. 계정은 본인만 쓸 수 있습니다.</p><p>처음 로그인한 뒤에는 비밀번호를 바꿔 주세요. 비밀번호 관리 책임은 본인에게 있습니다.</p>
<h3>제3조 경기 기록과 공개</h3>
<p>경기 기록은 리그의 공식 기록지를 바탕으로 운영자가 입력합니다.</p><p>선수 이름, 등번호, 소속 팀, 경기 기록은 홈페이지에 공개됩니다. 기록이 틀렸으면 문의해 주세요. 확인 후 고칩니다.</p>
<h3>제4조 게시물</h3>
<p>게시글과 댓글의 책임은 쓴 사람에게 있습니다.</p><p>욕설, 비방, 다른 사람의 개인정보, 광고 등은 운영자가 알리지 않고 지울 수 있습니다.</p>
<h3>제5조 경기 예측</h3>
<p>경기 예측은 재미를 위한 기능입니다. 예측이나 점수를 돈이나 상품을 건 내기에 쓰면 안 됩니다.</p>
<h3>제6조 이용 제한</h3>
<p>이 약관을 어기면 서비스 이용을 제한하거나 계정을 정지할 수 있습니다.</p>
<h3>제7조 서비스 변경과 중단</h3>
<p>운영 사정에 따라 서비스를 바꾸거나 중단할 수 있습니다. 이 경우 미리 공지합니다.</p>
<h3>제8조 책임</h3>
<p>서비스는 무료로 제공됩니다. 운영자의 고의나 중대한 과실이 없는 기록 오류, 서비스 중단으로 생긴 손해는 책임지지 않습니다.</p>
<h3>제9조 약관 변경</h3>
<p>약관을 바꾸면 공지합니다. 중요한 변경은 다시 동의를 받습니다.</p>
<h3>부칙</h3>
<p>이 약관은 2026년 12월 16일부터 적용합니다.<br>문의: contact.ontheice@gmail.com</p>`;

/* ---------- 개인정보처리방침 (2026-12-16 초안) ---------- */
const PRIVACY = `
<p>ON THE ICE(이하 '서비스')는 이용자의 개인정보를 「개인정보 보호법」에 따라 아래와 같이 처리합니다.</p>
<h3>1. 수집하는 항목과 목적</h3>
<ul>
<li><b>리그 참가 신청</b>: 신청 구분, 리그·팀 이름, 지역·링크장, 팀 수·선수 수, 대표자 이름, 대표자 연락처. 신청 확인과 연락에 씁니다.</li>
<li><b>선수 계정</b>: 이름, 등번호, 소속 팀, 경기 기록. 리그 기록 제공과 로그인에 씁니다.</li>
<li><b>앱 이용 중 선택</b>: 프로필 사진, 게시글·댓글, 문의 내용, 경기 예측. 앱 서비스 제공에 씁니다.</li>
</ul>
<h3>2. 보유 기간</h3>
<ul>
<li>참가 신청: 처리를 마친 뒤 1년이 지나면 파기합니다. 승인된 리그는 운영 기간 동안 보관합니다.</li>
<li>선수 계정: 리그에 참여하는 동안 보관하고, 삭제를 요청하면 바로 파기합니다. 다만 경기 기록(이름·등번호·기록)은 리그 기록으로 남을 수 있습니다.</li>
</ul>
<h3>3. 공개 범위</h3>
<p>홈페이지에는 선수 이름, 등번호, 소속 팀, 경기 기록만 로그인 없이 공개합니다. 프로필 사진, 연락처, 심판·기록원 이름은 공개하지 않습니다.</p>
<h3>4. 제3자 제공</h3>
<p>개인정보를 다른 곳에 제공하지 않습니다.</p>
<h3>5. 처리 위탁과 국외 보관</h3>
<p>데이터 저장과 로그인은 Google Firebase, 홈페이지 운영은 GitHub Pages를 이용합니다. 이에 따라 정보가 국외(미국 등) 서버에 보관될 수 있습니다.</p>
<h3>6. 이용자의 권리</h3>
<p>언제든지 내 정보의 열람, 수정, 삭제, 처리 정지를 요청할 수 있습니다. 아래 문의처로 연락하거나 앱의 '관리자에게 문의하기'를 이용해 주세요.</p>
<h3>7. 개인정보 보호책임자</h3>
<p>윤재범 (ON THE ICE 운영자)<br>문의: contact.ontheice@gmail.com</p>
<h3>8. 시행일</h3>
<p>이 방침은 2026년 12월 16일부터 적용합니다.</p>`;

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

const joinBlock = () => `<div class="join" id="join"><div class="wrap">
  <div class="eyebrow">리그 모집</div>
  <h2 style="font-size:clamp(26px,4vw,34px)">ON THE ICE 참여하기</h2>
  <p style="color:var(--gray);font-size:17px;margin-top:10px">리그 관리가 필요하시면 언제든지 신청해 주세요. 승인 후 리그 페이지와 선수 계정을 만들어 드립니다.</p>
  <div class="feat">
    <div><b>경기 기록</b><span>경기 기록만 넣으면 순위와 선수 개인의 기록이 바로 정리됩니다.</span></div>
    <div><b>선수 개인 계정</b><span>앱에서 직접 내 기록을 확인하고 팀 게시판을 활용할 수 있습니다.</span></div>
    <div><b>경기 예측</b><span>경기 전 결과와 득점자를 맞히는 예측으로 리그가 더 재밌어집니다.</span></div>
    <div><b>전광판·기록지</b><span>태블릿 전광판으로 경기를 진행하고 기록지를 그대로 남깁니다.</span></div>
  </div>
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
