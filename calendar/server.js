// 서비스 B · 일정 캘린더 (http://localhost:9001, Keycloak Client: calendar-client)
//   로그인한 사용자 본인의 월간 일정 캘린더.
//   커뮤니티(A)의 모임 글을 가져올 때는 A 의 공개키로 서명을 확인한 뒤에만 추가한다.
require('dotenv').config({ path: require('path').join(__dirname, '.env'), quiet: true });
const express = require('express');
const cookieParser = require('cookie-parser');
const { createKeycloakAuth } = require('../common/keycloak');
const { createLayout, esc } = require('../common/layout');
const store = require('../common/store');
const { verifyShareToken, explainToken, forgeToken } = require('../common/share-token');

const COMMUNITY = 'http://localhost:9000';
const COOKIE = 'calendar.sid';
const auth = createKeycloakAuth({
  issuer: process.env.KEYCLOAK_ISSUER,
  clientId: process.env.KEYCLOAK_CLIENT_ID,
  clientSecret: process.env.KEYCLOAK_CLIENT_SECRET,
  callbackUrl: process.env.KEYCLOAK_CALLBACK_URL,
  cookieName: COOKIE,
});
const { render, mePage } = createLayout({
  name: '일정 캘린더',
  icon: '📅',
  color: '#047857',
  light: '#ecfdf5',
  cookieName: COOKIE,
  nav: [['/calendar', '내 캘린더']],
  other: { name: '커뮤니티', url: `${COMMUNITY}/` },
  css: `
    .cal { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .cal th { text-align: center; background: #f3f4f6; }
    .cal td { height: 92px; padding: 4px 6px; }
    .cal .day { font-size: 13px; color: #6b7280; }
    .cal .today { background: #ecfdf5; } .cal .today .day { color: #047857; font-weight: bold; }
    .cal .out { background: #fafafa; }
    .ev { display: block; font-size: 12px; margin-top: 3px; padding: 2px 5px; border-radius: 4px; background: #d1fae5; color: #065f46; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .ev.c { background: #dbeafe; color: #1e40af; }
    .monthbar { display: flex; align-items: center; gap: 14px; margin-bottom: 8px; }
    .monthbar h1 { margin: 0; }
    .preview { border: 2px solid #a7f3d0; border-radius: 10px; padding: 16px 20px; font-size: 16px; line-height: 1.8; margin: 14px 0; }
    .preview.bad { border-color: #fecaca; background: #fef2f2; }
  `,
});

// ---- 데이터: { username: [ { id, title, date, time, place, from, url } ] } ----
const loadAll = () => store.load('events', {});
const myEvents = (username) => (loadAll()[username] || []).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
function addEvent(username, ev) {
  const all = loadAll();
  const list = (all[username] = all[username] || []);
  list.push({ id: Date.now().toString(36), ...ev });
  store.save('events', all);
}

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use(auth.loadUser);
auth.routes(app); // /login, /callback, /logout (common/keycloak.js)

app.get('/', (req, res) => {
  if (req.user) return res.redirect('/calendar');
  res.send(
    render(
      req,
      '홈',
      `<h1>📅 일정 캘린더</h1>
    <p>나만의 일정을 관리하고, 커뮤니티의 모임 일정을 버튼 하나로 가져올 수 있습니다.</p>
    <div class="note">커뮤니티에서 이미 로그인했다면, 아래 버튼을 눌러도 로그인 화면이 나오지 않습니다 (SSO).</div>
    <a class="btn" href="/calendar">내 캘린더 열기</a>`
    )
  );
});

app.get('/me', auth.requireLogin, mePage);

// 월간 캘린더
app.get('/calendar', auth.requireLogin, (req, res) => {
  const now = new Date();
  const [y, m] = (String(req.query.ym || '').match(/^(\d{4})-(\d{2})$/) ? req.query.ym.split('-').map(Number) : [now.getFullYear(), now.getMonth() + 1]);
  const first = new Date(y, m - 1, 1);
  const days = new Date(y, m, 0).getDate();
  const pad = (n) => String(n).padStart(2, '0');
  const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const events = myEvents(req.user.username);

  let cells = '';
  const start = first.getDay(); // 0 = 일요일
  for (let i = 0; i < Math.ceil((start + days) / 7) * 7; i++) {
    if (i % 7 === 0) cells += '<tr>';
    const d = i - start + 1;
    if (d < 1 || d > days) cells += '<td class="out"></td>';
    else {
      const date = `${y}-${pad(m)}-${pad(d)}`;
      const evs = events
        .filter((e) => e.date === date)
        .map((e) => `<span class="ev ${e.from === 'community' ? 'c' : ''}" title="${esc(e.title)}">${esc(e.time)} ${esc(e.title)}</span>`)
        .join('');
      cells += `<td class="${date === todayStr ? 'today' : ''}"><div class="day">${d}</div>${evs}</td>`;
    }
    if (i % 7 === 6) cells += '</tr>';
  }
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
  const next = m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
  const list = events
    .map(
      (e) => `<tr><td>${e.date} ${esc(e.time)}</td><td>${esc(e.title)}</td><td>${esc(e.place)}</td>
      <td>${e.from === 'community' ? `<a href="${esc(e.url)}">커뮤니티 글</a>` : '직접 추가'}</td>
      <td><form method="post" action="/events/${e.id}/delete"><button class="btn small gray">삭제</button></form></td></tr>`
    )
    .join('');

  res.send(
    render(
      req,
      '내 캘린더',
      `<div class="monthbar"><a class="btn small gray" href="/calendar?ym=${prev}">◀</a><h1>${y}년 ${m}월</h1>
      <a class="btn small gray" href="/calendar?ym=${next}">▶</a><span class="muted" style="margin-left:auto">
      <span class="ev" style="display:inline">직접 추가</span> <span class="ev c" style="display:inline">커뮤니티 모임</span></span></div>
    <table class="cal"><tr><th style="color:#dc2626">일</th><th>월</th><th>화</th><th>수</th><th>목</th><th>금</th><th style="color:#2563eb">토</th></tr>${cells}</table>
    <h3>일정 추가</h3>
    <form method="post" action="/events">
      <input type="date" name="date" value="${todayStr}" required> <input type="time" name="time" value="10:00" required>
      <input type="text" name="title" placeholder="일정 제목" required style="width:260px">
      <input type="text" name="place" placeholder="장소" style="width:160px">
      <button class="btn small" type="submit">추가</button>
    </form>
    <h3>전체 일정 (${events.length}개)</h3>
    <table><tr><th>일시</th><th>제목</th><th>장소</th><th>출처</th><th></th></tr>${list || '<tr><td colspan="5">일정이 없습니다</td></tr>'}</table>`
    )
  );
});

app.post('/events', auth.requireLogin, (req, res) => {
  const b = req.body;
  addEvent(req.user.username, { title: String(b.title).slice(0, 100), date: String(b.date), time: String(b.time), place: String(b.place || ''), from: 'self' });
  res.redirect(`/calendar?ym=${String(b.date).slice(0, 7)}`);
});

app.post('/events/:id/delete', auth.requireLogin, (req, res) => {
  const all = loadAll();
  all[req.user.username] = (all[req.user.username] || []).filter((e) => e.id !== req.params.id);
  store.save('events', all);
  res.redirect('/calendar');
});

// ---- 커뮤니티 일정 가져오기 ----
function importPage(req, token, tampered) {
  const v = verifyShareToken(token, req.user.username);
  const p = v.payload || {};
  const t = explainToken(token);
  const mark = (ok) => (ok ? '<span class="badge ok">통과</span>' : '<span class="badge bad">실패</span>');
  return render(
    req,
    '일정 가져오기',
    `<h1>${tampered ? '변조된 일정 검증 결과' : '커뮤니티 일정 가져오기'}</h1>
    <p>${v.valid ? '<span class="badge ok">✔ 서명 확인 — 커뮤니티가 보낸 일정입니다</span>' : '<span class="badge bad">✘ 검증 실패 — 일정을 추가할 수 없습니다</span>'}</p>
    <div class="preview ${v.valid ? '' : 'bad'}">📌 <b>${esc(p.title)}</b><br>📅 ${esc(p.date)} ${esc(p.time)}<br>📍 ${esc(p.place)}</div>
    ${
      v.valid && !tampered
        ? `<form method="post" action="/import"><input type="hidden" name="token" value="${esc(token)}">
         <button class="btn" type="submit">✔ 내 캘린더에 추가</button> <a class="btn gray" href="/calendar">취소</a></form>`
        : ''
    }
    <h3>검증 과정</h3>
    <table class="kv">
      <tr><th>① ECDSA 서명 검증<br>(커뮤니티 공개키)</th><td class="mono">알고리즘 ES256 = ECDSA(P-256) + SHA-256<br>r = ${t.r}<br>s = ${t.s}<br>${mark(v.signatureOk)} ${v.error ? `(${esc(v.error)})` : ''}</td></tr>
      <tr><th>② 받는 사람 확인</th><td>토큰의 for = <b>${esc(p.for)}</b>, 현재 로그인 = <b>${esc(req.user.username)}</b> ${mark(v.userOk)}</td></tr>
    </table>
    ${tampered ? '<div class="note">공격자가 일정 내용을 바꿨지만, 커뮤니티의 <b>개인키가 없어 새 서명을 만들 수 없습니다</b>. 원래 서명 (r, s) 를 그대로 붙였기 때문에 공개키 검증에서 걸립니다.</div>' : ''}
    <h3>받은 토큰 (JWT: 헤더 . 내용 . 서명)</h3>
    <pre><span class="jwt-h">${t.header}</span>.<span class="jwt-p">${t.payload}</span>.<span class="jwt-s">${t.signature}</span></pre>
    <h3>변조 실험</h3>
    <form method="post" action="/import/check">
      <input type="hidden" name="token" value="${esc(token)}">
      <p>일정 내용을 바꿔서 다시 검증해 보세요. (서명은 그대로 두고 내용만 바꿉니다)</p>
      제목 <input type="text" name="title" value="${esc(p.title)}" style="width:300px">
      날짜 <input type="date" name="date" value="${esc(p.date)}">
      <button class="btn small" type="submit">바꾼 내용으로 검증</button>
    </form>`
  );
}

app.get('/import', auth.requireLogin, (req, res) => {
  if (!req.query.token) return res.redirect('/calendar');
  res.send(importPage(req, String(req.query.token), false));
});

app.post('/import/check', auth.requireLogin, (req, res) => {
  const forged = forgeToken(String(req.body.token), { title: String(req.body.title), date: String(req.body.date) });
  res.send(importPage(req, forged, true));
});

app.post('/import', auth.requireLogin, (req, res) => {
  const v = verifyShareToken(String(req.body.token), req.user.username); // 추가 직전에 한 번 더 검증
  if (!v.valid) return res.status(400).send(importPage(req, String(req.body.token), false));
  const p = v.payload;
  if (!myEvents(req.user.username).some((e) => e.postId === p.postId)) {
    addEvent(req.user.username, { title: p.title, date: p.date, time: p.time, place: p.place, from: 'community', postId: p.postId, url: p.url });
  }
  res.redirect(`/calendar?ym=${p.date.slice(0, 7)}`);
});

app.listen(process.env.PORT, () => console.log(`일정 캘린더 (서비스 B) http://localhost:${process.env.PORT}`));
