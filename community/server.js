// 서비스 A · 커뮤니티 (http://localhost:9000, Keycloak Client: community-client)
//   게시판: 글 목록/읽기는 누구나, 글쓰기·댓글은 로그인 필요.
//   "모임" 글은 일정(날짜·시간·장소)을 가지며, 버튼 하나로 캘린더(B)에 추가할 수 있다.
require('dotenv').config({ path: require('path').join(__dirname, '.env'), quiet: true });
const express = require('express');
const cookieParser = require('cookie-parser');
const { createKeycloakAuth } = require('../common/keycloak');
const { createLayout, esc } = require('../common/layout');
const store = require('../common/store');
const { signShareToken } = require('../common/share-token');

const CALENDAR = 'http://localhost:9001';
const COOKIE = 'community.sid'; // localhost 쿠키는 포트를 구분하지 않아 서비스마다 이름을 다르게
const auth = createKeycloakAuth({
  issuer: process.env.KEYCLOAK_ISSUER,
  clientId: process.env.KEYCLOAK_CLIENT_ID,
  clientSecret: process.env.KEYCLOAK_CLIENT_SECRET,
  callbackUrl: process.env.KEYCLOAK_CALLBACK_URL,
  cookieName: COOKIE,
});
const { render, mePage } = createLayout({
  name: '커뮤니티',
  icon: '💬',
  color: '#1d4ed8',
  light: '#eff6ff',
  cookieName: COOKIE,
  nav: [['/', '게시판'], ['/posts/new', '글쓰기']],
  other: { name: '일정 캘린더', url: `${CALENDAR}/calendar` },
  css: `
    .post-row { display: flex; align-items: center; gap: 12px; padding: 14px 4px; border-bottom: 1px solid #e5e7eb; }
    .post-row a.title { font-size: 16px; font-weight: bold; color: #111827; text-decoration: none; }
    .post-row .meta { margin-left: auto; text-align: right; }
    .when { display: inline-block; background: #fef3c7; color: #92400e; border-radius: 6px; padding: 2px 8px; font-size: 13px; font-weight: bold; }
    .event-box { border: 2px solid #fcd34d; background: #fffbeb; border-radius: 10px; padding: 14px 18px; margin: 16px 0; display: flex; align-items: center; gap: 18px; }
    .event-box .info { font-size: 15px; line-height: 1.7; }
    .comment { border-top: 1px solid #e5e7eb; padding: 10px 0; }
  `,
});

// ---- 데이터 ----
const today = new Date();
const ymd = (d) => d.toISOString().slice(0, 10);
const plusDays = (n) => ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + n, 12));
function loadPosts() {
  return store.load('posts', null) || seedPosts();
}
function seedPosts() {
  const posts = [
    { id: 1, type: '모임', title: '정보보안 스터디 12월 정기 모임', author: 'bob', createdAt: new Date().toISOString(),
      content: '이번 주제는 "SSO 와 OAuth 2.0" 입니다.\n노트북 지참해 주세요!', event: { date: plusDays(6), time: '19:00', place: '7호관 세미나실' }, comments: [] },
    { id: 2, type: '자유', title: 'Keycloak 처음 써봤는데 신기하네요', author: 'bob', createdAt: new Date().toISOString(),
      content: '로그인을 한 번만 했는데 다른 서비스도 바로 들어가져요.', comments: [{ author: 'alice', text: '저도 실습해 봤어요 👍', at: new Date().toISOString() }] },
    { id: 3, type: '모임', title: '기말 프로젝트 팀 회의', author: 'alice', createdAt: new Date().toISOString(),
      content: '발표 자료 역할 분담하겠습니다.', event: { date: plusDays(10), time: '14:00', place: '온라인 (Zoom)' }, comments: [] },
  ];
  store.save('posts', posts);
  return posts;
}
const whenText = (e) => `${e.date} ${e.time}`;

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use(auth.loadUser);
auth.routes(app); // /login, /callback, /logout (common/keycloak.js)

// 게시판 목록 (로그인 없이 볼 수 있음)
app.get('/', (req, res) => {
  const posts = loadPosts().slice().reverse();
  const rows = posts
    .map(
      (p) => `<div class="post-row">
        <span class="tag">${p.type}</span>
        <a class="title" href="/posts/${p.id}">${esc(p.title)}</a>
        ${p.event ? `<span class="when">📅 ${whenText(p.event)}</span>` : ''}
        <span class="meta muted">${esc(p.author)} · 댓글 ${p.comments.length}</span>
      </div>`
    )
    .join('');
  res.send(
    render(
      req,
      '게시판',
      `<h1>💬 게시판</h1>
    ${req.user ? '' : '<div class="note">글은 누구나 읽을 수 있고, 글쓰기·댓글·캘린더 추가는 로그인 후 이용할 수 있습니다. 로그인은 Keycloak 이 처리합니다.</div>'}
    <div style="text-align:right"><a class="btn" href="/posts/new">✏️ 글쓰기</a></div>
    ${rows}`
    )
  );
});

app.get('/me', auth.requireLogin, mePage);

// 글쓰기
app.get('/posts/new', auth.requireLogin, (req, res) => {
  res.send(
    render(
      req,
      '글쓰기',
      `<h1>✏️ 글쓰기</h1>
    <form method="post" action="/posts">
      <p><label>분류 <select name="type" id="type" onchange="document.getElementById('ev').style.display = this.value === '모임' ? 'block' : 'none'">
        <option>모임</option><option>자유</option></select></label></p>
      <p><label>제목<br><input type="text" name="title" value="Keycloak SSO 발표 리허설" required></label></p>
      <p><label>내용<br><textarea name="content" required>발표 전에 한 번 맞춰 봐요.</textarea></label></p>
      <div id="ev" class="note">모임 일정:
        <input type="date" name="date" value="${plusDays(3)}"> <input type="time" name="time" value="16:00">
        <input type="text" name="place" value="도서관 스터디룸 2" style="width:220px"></div>
      <p>작성자: <b>${esc(req.user.username)}</b></p>
      <button class="btn" type="submit">등록</button>
    </form>`
    )
  );
});

app.post('/posts', auth.requireLogin, (req, res) => {
  const posts = loadPosts();
  const b = req.body;
  const post = {
    id: Math.max(0, ...posts.map((p) => p.id)) + 1,
    type: b.type === '모임' ? '모임' : '자유',
    title: String(b.title || '').slice(0, 100),
    content: String(b.content || '').slice(0, 2000),
    author: req.user.username,
    createdAt: new Date().toISOString(),
    comments: [],
  };
  if (post.type === '모임') post.event = { date: String(b.date), time: String(b.time), place: String(b.place || '') };
  posts.push(post);
  store.save('posts', posts);
  res.redirect(`/posts/${post.id}`);
});

// 글 읽기
app.get('/posts/:id', (req, res) => {
  const p = loadPosts().find((x) => x.id === Number(req.params.id));
  if (!p) return res.status(404).send(render(req, '없음', '<h1>글을 찾을 수 없습니다</h1>'));
  const comments = p.comments
    .map((c) => `<div class="comment"><b>${esc(c.author)}</b> <span class="muted">${new Date(c.at).toLocaleString('ko-KR')}</span><br>${esc(c.text)}</div>`)
    .join('');
  res.send(
    render(
      req,
      p.title,
      `<span class="tag">${p.type}</span>
    <h1 style="margin-top:8px">${esc(p.title)}</h1>
    <p class="muted">작성자 ${esc(p.author)} · ${new Date(p.createdAt).toLocaleString('ko-KR')}</p>
    <p style="white-space:pre-wrap;font-size:16px">${esc(p.content)}</p>
    ${
      p.event
        ? `<div class="event-box">
        <div class="info">📅 <b>${whenText(p.event)}</b><br>📍 ${esc(p.event.place)}</div>
        <a class="btn" style="margin-left:auto" href="/posts/${p.id}/add-to-calendar">📅 내 캘린더에 추가</a>
      </div>`
        : ''
    }
    <h3>댓글 ${p.comments.length}</h3>
    ${comments}
    ${
      req.user
        ? `<form method="post" action="/posts/${p.id}/comments" style="margin-top:12px">
        <input type="text" name="text" placeholder="댓글을 입력하세요" required style="width:80%"> <button class="btn small" type="submit">등록</button></form>`
        : `<p class="muted"><a href="/login?returnTo=/posts/${p.id}">로그인</a> 하면 댓글을 쓸 수 있습니다.</p>`
    }`
    )
  );
});

app.post('/posts/:id/comments', auth.requireLogin, (req, res) => {
  const posts = loadPosts();
  const p = posts.find((x) => x.id === Number(req.params.id));
  if (!p) return res.status(404).end();
  p.comments.push({ author: req.user.username, text: String(req.body.text || '').slice(0, 300), at: new Date().toISOString() });
  store.save('posts', posts);
  res.redirect(`/posts/${p.id}`);
});

// 모임 일정을 캘린더(B)로 보내기: 일정 정보에 ECDSA(ES256) 서명을 붙여 B 의 /import 로 이동
app.get('/posts/:id/add-to-calendar', auth.requireLogin, (req, res) => {
  const p = loadPosts().find((x) => x.id === Number(req.params.id));
  if (!p || !p.event) return res.status(404).end();
  const token = signShareToken(
    { postId: p.id, title: p.title, date: p.event.date, time: p.event.time, place: p.event.place, url: `http://localhost:9000/posts/${p.id}` },
    req.user.username
  );
  res.redirect(`${CALENDAR}/import?token=${encodeURIComponent(token)}`);
});

app.listen(process.env.PORT, () => console.log(`커뮤니티 (서비스 A) http://localhost:${process.env.PORT}`));
