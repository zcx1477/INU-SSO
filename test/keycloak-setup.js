// Keycloak 관리 콘솔 설정 자동화 + 단계별 화면 캡처
//   Keycloak 관리 콘솔 설정 순서를 그대로 따라 클릭한다.
//   1) Realm 생성  2) Client 2개 등록  3) Client Secret 확인 → .env 작성  4) 테스트 사용자 생성
//   실행: node test/keycloak-setup.js   (Keycloak 이 http://localhost:8080 에서 실행 중이어야 함)
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'keycloak');
fs.mkdirSync(OUT, { recursive: true });
const CONSOLE = 'http://localhost:8080/admin/master/console/#';
const REALM = 'SSO-Demo';

const CLIENTS = [
  { id: 'community-client', port: 9000, dir: 'community' },
  { id: 'calendar-client', port: 9001, dir: 'calendar' },
];
const USERS = [
  { username: 'alice', password: 'alice1234', email: 'alice@example.com', firstName: 'Alice', lastName: 'Kim' },
  { username: 'bob', password: 'bob1234', email: 'bob@example.com', firstName: 'Bob', lastName: 'Lee' },
];

// 다시 실행할 때를 위해 기존 Realm 이 있으면 삭제 (관리자 REST API)
async function deleteRealmIfExists() {
  const tok = await fetch('http://localhost:8080/realms/master/protocol/openid-connect/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: 'admin-cli', username: 'admin', password: 'admin', grant_type: 'password' }),
  }).then((r) => r.json());
  const r = await fetch(`http://localhost:8080/admin/realms/${REALM}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tok.access_token}` },
  });
  if (r.status === 204) console.log(`기존 ${REALM} realm 삭제`);
}

(async () => {
  await deleteRealmIfExists();
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const shot = async (name) => {
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    console.log('capture', name);
  };

  // 관리자 로그인 (docker-compose.yml 의 KC_BOOTSTRAP_ADMIN_USERNAME / PASSWORD)
  await page.goto(`${CONSOLE}/`);
  await page.fill('#username', 'admin');
  await page.fill('#password', 'admin');
  await page.click('#kc-login');
  await page.waitForSelector('[data-testid="realmSelector"]');

  // 1. Realm 생성
  await page.goto(`${CONSOLE}/master/add-realm`);
  await page.fill('#realm', REALM);
  await shot('01_create_realm');
  await page.click('button:has-text("Create")');
  await page.waitForSelector(`text=${REALM}`);
  await page.waitForTimeout(1500);

  // 2. Client 등록
  for (const [i, c] of CLIENTS.entries()) {
    const n = i + 1;
    await page.goto(`${CONSOLE}/${REALM}/clients/add-client`);
    await page.fill('#clientId', c.id);
    await shot(`0${n + 1}a_client${n}_general`);
    await page.click('button:has-text("Next")');

    // Capability config: Client authentication ON (confidential client)
    await page.locator('#kc-authentication-switch').check({ force: true });
    await shot(`0${n + 1}b_client${n}_capability`);
    await page.click('button:has-text("Next")');

    // Login settings: Redirect URI / Post logout redirect URI / Web origins
    const base = `http://localhost:${c.port}`;
    await page.fill('[data-testid="redirectUris0"]', `${base}/callback`);
    await page.fill('[data-testid="attributes.post🍺logout🍺redirect🍺uris0"]', `${base}/`);
    await page.fill('[data-testid="webOrigins0"]', base);
    await shot(`0${n + 1}c_client${n}_login_settings`);
    await page.click('button:has-text("Save")');
    await page.waitForSelector('text=Client created successfully');

    // 3. Credentials 탭에서 Client Secret 확인 → .env 작성
    await page.click('[role="tab"]:has-text("Credentials")');
    await page.waitForSelector('#kc-client-secret');
    await shot(`0${n + 1}d_client${n}_credentials`);
    const secret = await page.inputValue('#kc-client-secret');
    const env = [
      `KEYCLOAK_ISSUER=http://localhost:8080/realms/${REALM}`,
      `KEYCLOAK_CLIENT_ID=${c.id}`,
      `KEYCLOAK_CLIENT_SECRET=${secret}`,
      `KEYCLOAK_CALLBACK_URL=${base}/callback`,
      `PORT=${c.port}`,
      '',
    ].join('\n');
    fs.writeFileSync(path.join(ROOT, c.dir, '.env'), env);
    console.log(`${c.dir}/.env 작성 완료`);
  }

  // 두 Client 등록 완료 화면
  await page.goto(`${CONSOLE}/${REALM}/clients`);
  await page.waitForSelector('text=calendar-client');
  await shot('04_clients_list');

  // 4. 테스트 사용자 생성 + 비밀번호 설정
  for (const u of USERS) {
    await page.goto(`${CONSOLE}/${REALM}/users/add-user`);
    await page.fill('#username', u.username);
    await page.fill('#email', u.email);
    await page.fill('#firstName', u.firstName);
    await page.fill('#lastName', u.lastName);
    if (u.username === 'alice') await shot('05a_create_user');
    await page.click('button:has-text("Create")');
    await page.waitForSelector('text=The user has been created');
    await page.click('[data-testid="credentials"]');
    await page.click('button:has-text("Set password")');
    await page.fill('#password', u.password);
    await page.fill('#passwordConfirmation', u.password);
    await page.locator('#temporaryPassword').uncheck({ force: true });
    if (u.username === 'alice') await shot('05b_set_password');
    await page.click('#modal-confirm');                 // Save
    await page.click('button:has-text("Save password")'); // "Set password?" 확인 창
    await page.waitForSelector('text=The password has been set successfully');
    console.log(`사용자 ${u.username} 생성 완료`);
  }
  await page.goto(`${CONSOLE}/${REALM}/users`);
  await page.waitForSelector('text=bob');
  await shot('06_users_list');

  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
