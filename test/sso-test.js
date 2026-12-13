// SSO 동작 자동 검증 + 화면 캡처
//   준비: Keycloak(8080) 실행 + node test/keycloak-setup.js, 커뮤니티(9000) · 캘린더(9001) 실행
//   실행: node test/sso-test.js  → screenshots/*.png, screenshots/test-results.json, screenshots/sso-trace.json
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const A = 'http://localhost:9000'; // 커뮤니티
const B = 'http://localhost:9001'; // 캘린더
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const newPage = async () => (await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ko-KR' })).newPage();
  let page = await newPage();
  const shot = async (name, fullPage = false) => {
    await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage });
    console.log(`      capture ${name}`);
  };
  const who = () => page.textContent('header .who');
  const loginFormShown = async () => (await page.locator('#kc-login').count()) > 0;
  const login = async (u, p) => {
    await page.fill('#username', u);
    await page.fill('#password', p);
    await page.click('#kc-login');
  };

  // ───────── 1. 커뮤니티(A) 로그인 ─────────
  await page.goto(A);
  await shot('01_A_board_before_login');
  check('[A] 로그인 전: 게시판은 보이지만 "로그인 안 됨"', (await who()).includes('로그인 안 됨'));

  await page.click('header .who a:has-text("로그인")');
  await page.waitForSelector('#kc-login');
  check('[A] 로그인 클릭 → Keycloak 로그인 화면', page.url().startsWith('http://localhost:8080/realms/SSO-Demo/protocol/openid-connect/auth'), page.url().split('?')[0]);
  await page.fill('#username', 'alice');
  await page.fill('#password', 'alice1234');
  await shot('02_keycloak_login_page');
  await page.click('#kc-login');
  await page.waitForURL(`${A}/`);
  await shot('03_A_logged_in');
  check('[A] alice 로그인 성공', (await who()).includes('alice'));
  const c1 = await page.context().cookies();
  check('[A] 쿠키: KEYCLOAK_SESSION(Keycloak) + community.sid(HttpOnly)', c1.some((c) => c.name === 'KEYCLOAK_SESSION') && c1.some((c) => c.name === 'community.sid' && c.httpOnly), c1.map((c) => c.name).join(', '));

  await page.goto(`${A}/me`);
  await shot('04_A_my_login_info', true);
  const sidA = (await page.textContent('td.mono b')).trim();

  // 글쓰기 (로그인 필요 기능)
  await page.goto(`${A}/posts/new`);
  await shot('05_A_write_post');
  await page.click('button[type=submit]');
  await page.waitForSelector('h1:has-text("Keycloak SSO 발표 리허설")');
  await shot('06_A_post_detail', true);
  check('[A] 로그인 사용자로 모임 글 작성', (await page.textContent('main')).includes('작성자 alice'));

  // ───────── 2. 캘린더(B) 접속 → SSO ─────────
  const trace = [];
  const onResponse = (r) => {
    if (r.request().resourceType() !== 'document') return;
    const u = new URL(r.url());
    const loc = r.headers()['location'];
    trace.push({ status: r.status(), url: u.origin + u.pathname, params: [...u.searchParams.keys()].join(', '), location: loc ? ((l) => l.origin + l.pathname)(new URL(loc, r.url())) : '' });
  };
  page.on('response', onResponse);
  await page.goto(`${B}/calendar`);
  await page.waitForURL(`${B}/calendar`);
  page.off('response', onResponse);
  fs.writeFileSync(path.join(OUT, 'sso-trace.json'), JSON.stringify(trace, null, 2));
  console.log('      캘린더 접속 리다이렉트 흐름:');
  trace.forEach((t) => console.log(`        ${t.status} ${t.url}${t.params ? ' ?' + t.params : ''}${t.location ? ' → ' + t.location : ''}`));
  check('[B] 추가 로그인 없이 캘린더 접속 (Keycloak 을 거쳤지만 로그인 화면 없음) ★SSO',
    trace.some((t) => t.url.startsWith('http://localhost:8080')) && !(await loginFormShown()) && (await who()).includes('alice'));
  await shot('07_B_calendar_sso', true);

  await page.goto(`${B}/me`);
  await shot('08_B_my_login_info', true);
  const sidB = (await page.textContent('td.mono b')).trim();
  check('[B] 커뮤니티와 캘린더의 Keycloak 세션(sid) 이 같음', sidA === sidB, sidA);

  const admin = await newPage();
  await admin.goto('http://localhost:8080/admin/master/console/#/SSO-Demo/sessions');
  await admin.fill('#username', 'admin');
  await admin.fill('#password', 'admin');
  await admin.click('#kc-login');
  await admin.waitForSelector('text=calendar-client', { timeout: 30000 });
  await admin.waitForTimeout(1000);
  await admin.screenshot({ path: path.join(OUT, '09_keycloak_session_two_clients.png') });
  console.log('      capture 09_keycloak_session_two_clients');
  await admin.context().close();

  // ───────── 3. 서비스 연동: 커뮤니티 모임 → 캘린더 (ECDSA 서명 토큰) ─────────
  await page.goto(`${A}/posts/1`);
  await shot('10_A_meetup_post', true);
  await page.click('a:has-text("내 캘린더에 추가")');
  await page.waitForURL(/localhost:9001\/import/);
  const importUrl = page.url();
  await shot('11_B_import_verified', true);
  check('[연동] 커뮤니티가 서명한 일정 → 캘린더가 공개키로 검증 통과', (await page.textContent('main')).includes('✔ 서명 확인'));
  await page.click('button:has-text("내 캘린더에 추가")');
  await page.waitForURL(/\/calendar/);
  await shot('12_B_calendar_with_meetup', true);
  check('[연동] 모임 일정이 캘린더에 추가됨', (await page.textContent('.cal')).includes('정보보안 스터디'));

  await page.goto(importUrl);
  await page.fill('form[action="/import/check"] input[name=title]', '정보보안 스터디 (취소됨)');
  await page.click('button:has-text("바꾼 내용으로 검증")');
  await shot('13_B_import_tampered', true);
  check('[연동] 일정 내용을 바꾼 토큰 → 서명 검증 실패', (await page.textContent('main')).includes('✘ 검증 실패') && (await page.textContent('main')).includes('invalid signature'));

  // ───────── 4. 로그아웃 (캘린더에서) ─────────
  await page.goto(`${B}/calendar`);
  await page.click('header .who a:has-text("로그아웃")');
  await page.waitForSelector('#kc-logout');
  await shot('14_keycloak_logout_confirm');
  await page.click('#kc-logout');
  await page.waitForURL(`${B}/`);
  await shot('15_B_after_logout');
  check('[B] 로그아웃 → "로그인 안 됨"', (await who()).includes('로그인 안 됨'));
  const c2 = await page.context().cookies();
  check('[B] 로그아웃 후 KEYCLOAK_SESSION, calendar.sid 삭제', !c2.some((c) => c.name === 'KEYCLOAK_SESSION' || c.name === 'calendar.sid'), c2.map((c) => c.name).join(', ') || '(없음)');
  await page.goto(`${B}/calendar`);
  await page.waitForSelector('#kc-login');
  await shot('16_B_requires_login_again');
  check('[B] 로그아웃 후 캘린더 접근 → 다시 로그인 요구', await loginFormShown());

  // Keycloak 세션은 끝났지만 커뮤니티 자체 세션은 남아 있음
  await page.goto(`${A}/`);
  await shot('17_A_session_still_alive');
  console.log(`      참고: 캘린더 로그아웃 후 커뮤니티 자체 세션 ${(await who()).includes('alice') ? '남아 있음' : '없음'}`);
  await page.click('header .who a:has-text("로그아웃")');
  await page.waitForURL(`${A}/`);
  await page.goto(`${A}/posts/new`);
  await page.waitForSelector('#kc-login');
  check('[A] 커뮤니티에서도 로그아웃 → 글쓰기 시 다시 로그인 요구', await loginFormShown());
  await login('alice', 'alice1234');
  await page.waitForURL(`${A}/posts/new`);
  check('[A] 기존 브라우저에서 다시 로그인', (await who()).includes('alice'));

  // ───────── 5. 새 브라우저 세션 ─────────
  page = await newPage();
  await page.goto(`${A}/posts/new`);
  await page.waitForSelector('#kc-login');
  await shot('18_new_browser_A_requires_login');
  check('[새 브라우저] 커뮤니티 글쓰기 → 로그인 요구', await loginFormShown());
  await page.goto(`${B}/calendar`);
  await page.waitForSelector('#kc-login');
  await shot('19_new_browser_B_requires_login');
  check('[새 브라우저] 캘린더 → 로그인 요구', await loginFormShown());

  await login('bob', 'bob1234');
  await page.waitForURL(`${B}/calendar`);
  await shot('20_new_browser_bob_calendar', true);
  check('[새 브라우저] bob 로그인 → bob 자신의 캘린더 (alice 일정 안 보임)', (await who()).includes('bob') && !(await page.textContent('.cal')).includes('정보보안 스터디'));
  await page.goto(importUrl); // alice 에게 발급된 공유 토큰을 bob 이 사용
  await shot('21_bob_uses_alice_token', true);
  check('[연동] alice 에게 발급된 토큰을 bob 이 쓰면 거부 (받는 사람 불일치)', (await page.textContent('main')).includes('✘ 검증 실패'));

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n총 ${results.length}개 중 ${results.length - failed}개 통과, ${failed}개 실패`);
  fs.writeFileSync(path.join(OUT, 'test-results.json'), JSON.stringify(results, null, 2));
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
