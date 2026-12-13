// Keycloak 로그인 모듈 (커뮤니티 A, 캘린더 B 가 같이 사용)
//
// 인증 흐름:
//   - SSO   : /login → Keycloak /auth → /callback → 서비스 세션 생성 → /logout
//   - OAuth2: state 로 CSRF 방지, Authorization Code 를 토큰으로 교환 (Basic 인증)
//   - 세션  : 세션 ID = crypto.randomBytes(16), 쿠키 httpOnly / sameSite=lax
//   - 검증  : ID Token(JWT) 서명을 공개키로 검증
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

function createKeycloakAuth({ issuer, clientId, clientSecret, callbackUrl, cookieName }) {
  const baseUrl = new URL(callbackUrl).origin; // http://localhost:9000
  const authEndpoint = `${issuer}/protocol/openid-connect/auth`;
  const tokenEndpoint = `${issuer}/protocol/openid-connect/token`;
  const logoutEndpoint = `${issuer}/protocol/openid-connect/logout`;
  const stateCookie = `${cookieName}.state`;

  // 세션 저장소: 서버 메모리
  const sessions = {};
  const pendingReturnTo = {}; // state → 로그인 후 돌아갈 주소

  // Keycloak Realm 의 RSA 공개키 (ID Token 서명 검증용)
  let keycloakPublicKey = null;
  async function getKeycloakPublicKey() {
    if (!keycloakPublicKey) {
      const realm = await fetch(issuer).then((r) => r.json()); // GET /realms/SSO-Demo → { public_key }
      keycloakPublicKey = `-----BEGIN PUBLIC KEY-----\n${realm.public_key}\n-----END PUBLIC KEY-----`;
    }
    return keycloakPublicKey;
  }

  // 요청 쿠키의 세션 ID 로 세션 찾기
  function getSession(req) {
    const sid = req.cookies[cookieName];
    return sid ? sessions[sid] : undefined;
  }

  // 로그인이 필요한 페이지에 붙이는 미들웨어
  function requireLogin(req, res, next) {
    req.user = getSession(req);
    if (req.user) return next();
    res.redirect(`/login?returnTo=${encodeURIComponent(req.originalUrl)}`);
  }

  // 모든 페이지에서 로그인 상태를 알 수 있게 함
  function loadUser(req, res, next) {
    req.user = getSession(req);
    next();
  }

  function routes(app) {
    // ① 로그인 시작: Keycloak 인증 화면으로 302 리다이렉트
    app.get('/login', (req, res) => {
      const state = crypto.randomBytes(16).toString('hex'); // CSRF 방지용 랜덤 값
      const returnTo = String(req.query.returnTo || '/');
      pendingReturnTo[state] = returnTo.startsWith('/') ? returnTo : '/';
      res.cookie(stateCookie, state, { httpOnly: true, sameSite: 'lax', maxAge: 5 * 60 * 1000 });

      const url = new URL(authEndpoint);
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('scope', 'openid profile email');
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('redirect_uri', callbackUrl);
      url.searchParams.set('state', state);
      res.redirect(url.toString());
    });

    // ② Keycloak 이 Authorization Code 를 들고 돌려보내는 곳
    app.get('/callback', async (req, res) => {
      const { code, state } = req.query;

      // state 확인 (CSRF 방지)
      if (!state || state !== req.cookies[stateCookie]) {
        return res.status(403).send('state 값이 일치하지 않습니다. (CSRF 의심)');
      }
      res.clearCookie(stateCookie);
      const returnTo = pendingReturnTo[state] || '/';
      delete pendingReturnTo[state];

      // ③ Authorization Code → 토큰 교환 (서버 ↔ Keycloak 직접 통신, 브라우저에 노출되지 않음)
      //    Authorization: Basic base64(client_id:client_secret)
      const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
      const tokenRes = await fetch(tokenEndpoint, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basic}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: callbackUrl }),
      });
      const tokens = await tokenRes.json();
      if (!tokenRes.ok) return res.status(401).send(`토큰 교환 실패: ${tokens.error_description || tokens.error}`);

      // ④ ID Token 검증: Keycloak 의 RSA 공개키로 RS256 서명 확인 + 발급자/대상/만료 확인
      const idToken = jwt.verify(tokens.id_token, await getKeycloakPublicKey(), {
        algorithms: ['RS256'],
        issuer,
        audience: clientId,
      });

      // ⑤ 서비스 자체 세션 생성
      const sessionId = crypto.randomBytes(16).toString('hex');
      sessions[sessionId] = {
        username: idToken.preferred_username,
        name: idToken.name,
        email: idToken.email,
        keycloakSid: idToken.sid, // Keycloak 세션 ID (A 와 B 가 같은 값이면 같은 SSO 세션)
        idTokenRaw: tokens.id_token,
        idToken,
        loginAt: new Date(),
      };
      res.cookie(cookieName, sessionId, {
        httpOnly: true, // JavaScript 로 읽을 수 없음 → XSS 대응
        sameSite: 'lax', // 다른 사이트에서 오는 POST 요청에는 쿠키 안 보냄 → CSRF 대응
        maxAge: 30 * 60 * 1000, // 30분
      });
      res.redirect(returnTo);
    });

    // ⑥ 로그아웃: 서비스 세션 삭제 → Keycloak 로그아웃으로 리다이렉트
    app.get('/logout', (req, res) => {
      const sid = req.cookies[cookieName];
      if (sid) delete sessions[sid];
      res.clearCookie(cookieName);

      const url = new URL(logoutEndpoint);
      url.searchParams.set('post_logout_redirect_uri', `${baseUrl}/`);
      url.searchParams.set('client_id', clientId);
      res.redirect(url.toString());
    });
  }

  return { routes, requireLogin, loadUser };
}

module.exports = { createKeycloakAuth };
