// 두 서비스가 같이 쓰는 화면 틀 (헤더, 로그인 상태, "내 로그인 정보" 페이지)
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function createLayout(svc) {
  // svc = { name, icon, color, light, cookieName, nav: [[href, text]], other: { name, url } }
  function render(req, title, body) {
    const who = req.user
      ? `<span class="avatar">${esc(req.user.username[0].toUpperCase())}</span><b>${esc(req.user.username)}</b> 님
         · <a href="/me">내 로그인 정보</a> · <a href="/logout">로그아웃</a>`
      : `로그인 안 됨 · <a href="/login?returnTo=${encodeURIComponent(req.originalUrl)}">로그인</a>`;
    const nav = svc.nav.map(([href, text]) => `<a href="${href}">${text}</a>`).join('');
    return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><title>${esc(title)} - ${svc.name}</title>
<style>
  body { margin: 0; font-family: "Malgun Gothic", sans-serif; background: #f5f6f8; color: #1f2937; }
  a { color: ${svc.color}; }
  header { background: ${svc.color}; color: #fff; padding: 12px 32px; display: flex; align-items: center; gap: 26px; }
  header .logo { font-size: 20px; font-weight: bold; color: #fff; text-decoration: none; }
  header nav a { color: #fff; margin-right: 16px; text-decoration: none; opacity: .9; }
  header .who { margin-left: auto; font-size: 14px; display: flex; align-items: center; gap: 6px; }
  header .who a { color: #fff; }
  .avatar { display: inline-flex; width: 26px; height: 26px; border-radius: 50%; background: #fff; color: ${svc.color}; align-items: center; justify-content: center; font-weight: bold; }
  .switch { background: rgba(255,255,255,.18); padding: 5px 12px; border-radius: 16px; color: #fff !important; text-decoration: none; font-size: 13px; }
  main { max-width: 1000px; margin: 26px auto; background: #fff; padding: 26px 34px; border-radius: 10px; box-shadow: 0 1px 4px rgba(0,0,0,.08); }
  h1 { margin-top: 0; font-size: 24px; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; }
  th, td { border: 1px solid #e5e7eb; padding: 8px 10px; text-align: left; font-size: 14px; vertical-align: top; }
  th { background: #f3f4f6; }
  table.kv th { width: 170px; }
  code, .mono { font-family: Consolas, monospace; font-size: 13px; word-break: break-all; }
  pre { background: #111827; color: #e5e7eb; padding: 14px; border-radius: 8px; white-space: pre-wrap; word-break: break-all; font-size: 13px; }
  .btn { display: inline-block; background: ${svc.color}; color: #fff; padding: 9px 18px; border-radius: 6px; border: 0; font-size: 15px; cursor: pointer; text-decoration: none; font-family: inherit; }
  .btn.gray { background: #6b7280; } .btn.small { padding: 5px 10px; font-size: 13px; }
  input[type=text], input[type=date], input[type=time], textarea, select { box-sizing: border-box; padding: 8px; font-size: 15px; border: 1px solid #d1d5db; border-radius: 6px; font-family: inherit; }
  input[type=text], textarea { width: 100%; } textarea { height: 120px; }
  .tag { display: inline-block; font-size: 12px; padding: 2px 8px; border-radius: 10px; background: ${svc.light}; color: ${svc.color}; font-weight: bold; }
  .badge { display: inline-block; padding: 6px 14px; border-radius: 20px; font-weight: bold; color: #fff; }
  .ok { background: #047857; } .bad { background: #b91c1c; }
  .note { background: ${svc.light}; border-left: 4px solid ${svc.color}; padding: 10px 14px; margin: 14px 0; font-size: 14px; }
  .muted { color: #6b7280; font-size: 13px; }
  .jwt-h { color: #f87171; } .jwt-p { color: #c084fc; } .jwt-s { color: #38bdf8; }
  .footer { font-size: 13px; color: #6b7280; text-align: center; margin-bottom: 30px; }
  ${svc.css || ''}
</style></head>
<body>
<header>
  <a class="logo" href="/">${svc.icon} ${svc.name}</a>
  <nav>${nav}</nav>
  <div class="who">${who}</div>
  <a class="switch" href="${svc.other.url}">${svc.other.name} ↗</a>
</header>
<main>${body}</main>
<div class="footer">${svc.name} · Keycloak SSO (Realm SSO-Demo) 로 ${svc.other.name} 와 로그인이 연결되어 있습니다</div>
</body></html>`;
  }

  // 내 로그인 정보: 이 서비스의 세션 + Keycloak 이 발급한 ID Token 내용
  function mePage(req, res) {
    const u = req.user;
    const [h, p, s] = u.idTokenRaw.split('.');
    const claims = ['preferred_username', 'name', 'email', 'iss', 'aud', 'sid', 'iat', 'exp'];
    const rows = claims
      .map((k) => {
        let v = u.idToken[k];
        if (k === 'iat' || k === 'exp') v = `${v} (${new Date(v * 1000).toLocaleString('ko-KR')})`;
        return `<tr><th>${k}</th><td class="mono">${esc(v)}</td></tr>`;
      })
      .join('');
    res.send(
      render(
        req,
        '내 로그인 정보',
        `<h1>내 로그인 정보</h1>
      <div class="note">${svc.name} 는 비밀번호를 받지 않습니다. Keycloak 이 RSA 개인키로 서명한 <b>ID Token</b> 을 받아
      Keycloak 공개키로 서명을 검증(RS256)한 뒤, 자체 세션 쿠키 <code>${svc.cookieName}</code> 를 발급했습니다.</div>
      <table class="kv">
        <tr><th>서비스 세션 쿠키</th><td class="mono">${svc.cookieName} = ${esc(req.cookies[svc.cookieName].slice(0, 8))}… (HttpOnly, SameSite=Lax)</td></tr>
        <tr><th>로그인 시각</th><td>${u.loginAt.toLocaleString('ko-KR')}</td></tr>
        <tr><th>Keycloak 세션 (sid)</th><td class="mono"><b>${esc(u.keycloakSid)}</b><br><small>커뮤니티와 캘린더의 sid 가 같으면 같은 Keycloak 로그인 세션을 공유하는 것 (SSO)</small></td></tr>
      </table>
      <h3>ID Token 내용 (Keycloak 발급, RS256 서명 검증 통과)</h3>
      <table class="kv">${rows}</table>
      <h3>ID Token 원문 (헤더 . 내용 . 서명)</h3>
      <pre><span class="jwt-h">${h}</span>.<span class="jwt-p">${p}</span>.<span class="jwt-s">${s}</span></pre>`
      )
    );
  }

  return { render, mePage };
}

module.exports = { createLayout, esc };
