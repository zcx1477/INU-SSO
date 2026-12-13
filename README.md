# Keycloak SSO 과제 — 커뮤니티(A) & 일정 캘린더(B)

가상의 **커뮤니티(A)**와 **일정 캘린더(B)**를 Keycloak SSO로 묶은 프로젝트입니다. 커뮤니티에서 한 번 로그인하면 캘린더에 다시 로그인하지 않고 바로 들어갈 수 있습니다. 커뮤니티의 모임 글은 버튼 하나로 내 캘린더에 추가되는데, 이때 일정 정보에 **ECDSA 전자서명**을 붙여서 전달합니다 (가점 #2).
구현에는 SSO, OAuth 2.0, 세션 관리, 해시 함수, 타원곡선 전자서명(ECDSA)을 사용했습니다.

| 구성 요소 | 주소 | 역할 |
|---|---|
| Keycloak 26 (IdP) | http://localhost:8080 | Realm `SSO-Demo`. 로그인을 처리하고 ID Token을 발급 |
| 서비스 A · 커뮤니티 | http://localhost:9000 | Client `community-client`. 게시판(자유/모임 글), 댓글, 모임 일정을 캘린더로 보내기 |
| 서비스 B · 일정 캘린더 | http://localhost:9001 | Client `calendar-client`. 사용자별 월간 캘린더, 일정 추가, 커뮤니티 일정 가져오기 |

```
                       ┌───────────────────────┐
                       │  Keycloak :8080       │  로그인은 여기서만 (KEYCLOAK_SESSION 쿠키)
                       │  Realm SSO-Demo       │
                       └──────────┬────────────┘
              Authorization Code → ID Token (RS256 서명)
             ┌────────────────────┴────────────────────┐
  💬 커뮤니티 :9000 (community-client)        📅 캘린더 :9001 (calendar-client)
  community.sid 세션                        calendar.sid 세션
  모임 글 ── "내 캘린더에 추가" ── ES256 서명 토큰 ──▶ 공개키로 검증 후 일정 추가
  (개인키 d)                                         (공개키 Q)
```

## 1. 서비스 기능
**💬 커뮤니티 (A)**
- 게시판 목록과 글 읽기는 로그인 없이 볼 수 있습니다. 글쓰기와 댓글은 로그인해야 쓸 수 있습니다.
- 글은 "자유" 또는 "모임"으로 분류합니다. 모임 글에는 날짜, 시간, 장소가 들어갑니다.
- 모임 글의 **📅 내 캘린더에 추가** 버튼을 누르면, 일정 정보에 ES256 서명을 붙여 캘린더로 보냅니다.

**📅 일정 캘린더 (B)**
- 로그인한 사용자만 볼 수 있는 월간 캘린더입니다. 일정은 사용자마다 따로 저장됩니다.
- 일정을 직접 추가하거나 삭제할 수 있습니다.
- **커뮤니티 일정 가져오기**: 커뮤니티의 공개키로 서명을 검증하고, 받는 사람이 맞는지 확인한 뒤에만 일정을 추가합니다. 내용을 바꾼 토큰이나 다른 사람에게 발급된 토큰은 거부합니다.

## 2. 실행 방법
### ① Keycloak 실행
```bash
docker compose up -d
```
Docker가 없으면 `keycloak-26.0.x.zip`을 받아 압축을 풀고 아래처럼 실행합니다 (Java 21 이상 필요).
```powershell
$env:KC_BOOTSTRAP_ADMIN_USERNAME="admin"; $env:KC_BOOTSTRAP_ADMIN_PASSWORD="admin"
.\bin\kc.bat start-dev --http-port 8080
```

### ② Keycloak 설정
http://localhost:8080 관리 콘솔에 admin / admin 으로 로그인해서 설정합니다.
1. **Realm 생성**: Realm 이름을 `SSO-Demo`로 만듭니다.
2. **Client 등록**: `community-client`(커뮤니티)과 `calendar-client`(캘린더)를 등록합니다.
   - Client authentication: **On**
   - Standard flow, Direct access grants: 체크
   - Valid redirect URIs: `http://localhost:9000/callback` (캘린더는 `:9001`)
   - Valid post logout redirect URIs: `http://localhost:9000/` (캘린더는 `:9001/`)
   - Web origins: `http://localhost:9000` (캘린더는 `:9001`)
3. **`.env` 작성**: Credentials 탭에서 Client Secret을 복사합니다. `community/.env.example`을 `community/.env`로 복사한 뒤 값을 채웁니다. 캘린더도 `calendar/.env`를 같은 방법으로 만듭니다.
4. **사용자 생성**: `alice` / `alice1234`, `bob` / `bob1234`를 만들고, 비밀번호 설정 시 Temporary는 Off로 둡니다.

아래 스크립트를 실행하면 위 과정을 자동으로 클릭하고 단계마다 화면을 캡처합니다. `.env` 파일도 함께 만들어집니다.
```bash
node test/keycloak-setup.js          # 캡처 결과: screenshots/keycloak/
```

### ③ 일정 공유용 서명 키 생성
```bash
openssl ecparam -genkey -name prime256v1 -noout -out keys/ec-private-key.pem
openssl ec -in keys/ec-private-key.pem -pubout -out keys/ec-public-key.pem
```

### ④ 서비스 실행
```bash
npm install
node community/server.js      # http://localhost:9000
node calendar/server.js       # http://localhost:9001  (다른 터미널에서)
```

### ⑤ 자동 검증과 화면 캡처
```bash
node test/sso-test.js         # Microsoft Edge 로 전체 시나리오를 실행하고 screenshots/ 에 저장
```

## 3. 폴더 구조
```
common/keycloak.js       Keycloak 로그인 모듈: /login, /callback, /logout, 세션 (커뮤니티와 캘린더가 같이 사용)
common/share-token.js    일정 공유 토큰: ES256 서명(커뮤니티) / 검증(캘린더) / 변조 실험
common/layout.js         화면 틀, "내 로그인 정보" 페이지
common/store.js          JSON 파일 저장소 (data/posts.json, data/events.json)
community/server.js      서비스 A · 커뮤니티   (community/.env)
calendar/server.js       서비스 B · 일정 캘린더     (calendar/.env)
keys/                    openssl 로 만든 ECDSA 키 (prime256v1)
test/keycloak-setup.js   Keycloak 관리 콘솔 설정 자동화 + 캡처
test/sso-test.js         SSO 시나리오 자동 검증 + 캡처
```

## 4. 구현 내용
### 4-1. Keycloak 로그인 (`common/keycloak.js`)
| 단계 | 코드 동작 |
|---|---|
| ① `/login` | `state = crypto.randomBytes(16)`을 만들어 쿠키에 저장하고 Keycloak `/auth`로 302 리다이렉트 |
| ② Keycloak 로그인 | 아이디와 비밀번호를 입력하면 Keycloak이 `KEYCLOAK_SESSION`을 설정하고 `/callback?code&state`로 돌려보냄 |
| ③ `/callback` | `state`가 쿠키 값과 다르면 403 (CSRF 방지) |
| ④ 토큰 교환 | `POST /token`, `Authorization: Basic base64(client_id:client_secret)` |
| ⑤ ID Token 검증 | `jwt.verify(id_token, Keycloak 공개키, { algorithms: ['RS256'], issuer, audience })` |
| ⑥ 세션 생성 | `sessions[crypto.randomBytes(16)]`, 쿠키는 `httpOnly`, `sameSite: 'lax'`, 30분 |
| ⑦ `/logout` | 서비스 세션을 지운 뒤 Keycloak `/logout?post_logout_redirect_uri&client_id`로 이동 |

localhost 쿠키는 포트를 구분하지 않습니다. 그래서 세션 쿠키 이름을 `community.sid` / `calendar.sid`로 나눴습니다.

### 4-2. 일정 공유 토큰 (가점 #2, `common/share-token.js`)
| 기술 | 사용한 곳 |
|---|---|
| ECDSA (P-256) · ES256 | 커뮤니티가 개인키 d로 일정에 서명해 (r, s)를 만들고, 캘린더가 공개키 Q로 검증 |
| openssl prime256v1 키 + `jwt.sign(…, { algorithm: 'ES256', expiresIn })` | 서명 토큰 생성 |
| SHA-256 | ES256 서명 대상인 헤더.내용을 해시 |
| RSA (RS256) | Keycloak ID Token 검증 |

- 토큰 내용은 `{ postId, title, date, time, place, url, for: 사용자, iss: 'community-service', exp: 10분 }`입니다.
- 캘린더의 검증 순서: ① 커뮤니티 공개키로 ECDSA 서명 확인 (발급자와 만료 시간 포함) → ② `for`가 지금 로그인한 사용자와 같은지 확인
- **변조 실험**: 일정 제목이나 날짜를 바꾸면 내용은 바뀌지만, 개인키가 없어 새 서명을 만들 수 없으므로 `invalid signature`로 거부됩니다.
- **다른 사용자**: alice에게 발급된 토큰을 bob이 쓰면 ②에서 거부됩니다.

## 5. 검증 결과 (`node test/sso-test.js`: 19개 중 19개 통과)
| # | 검증 항목 | 캡처 |
|---|---|
| 1 | A: 로그인 전에는 게시판은 보이지만 "로그인 안 됨" | 01 |
| 2 | A: 로그인 클릭 시 Keycloak 로그인 화면으로 이동 | 02 |
| 3 | A: alice 로그인 성공 | 03 |
| 4 | A: 쿠키 `KEYCLOAK_SESSION` + `community.sid`(HttpOnly) 생성 | – |
| 5 | A: 로그인한 사용자로 모임 글 작성 | 05, 06 |
| 6 | **B: 추가 로그인 없이 캘린더 접속 (SSO)** | 07 |
| 7 | **커뮤니티와 캘린더의 Keycloak 세션(sid)이 같음** | 04, 08, 09 |
| 8 | 연동: 커뮤니티가 서명한 일정을 캘린더가 검증하면 통과 | 10, 11 |
| 9 | 연동: 모임 일정이 캘린더에 추가됨 | 12 |
| 10 | 연동: 일정 내용을 바꾼 토큰은 서명 검증 실패 | 13 |
| 11 | B: 로그아웃하면 "로그인 안 됨" | 14, 15 |
| 12 | B: 로그아웃 후 `KEYCLOAK_SESSION`, `calendar.sid` 삭제 | – |
| 13 | **B: 로그아웃 후 캘린더에 접근하면 다시 로그인 요구** | 16 |
| 14 | A: 커뮤니티에서도 로그아웃하면 다시 로그인 요구 | 17 |
| 15 | A: 기존 브라우저에서 다시 로그인 | – |
| 16 | **새 브라우저에서 커뮤니티 글쓰기를 누르면 로그인 요구** | 18 |
| 17 | **새 브라우저에서 캘린더에 접근하면 로그인 요구** | 19 |
| 18 | 새 브라우저: bob으로 로그인하면 bob 자신의 캘린더가 보임 | 20 |
| 19 | 연동: alice에게 발급된 토큰을 bob이 쓰면 거부 | 21 |

캘린더에 접속할 때 실제로 기록된 리다이렉트 흐름입니다 (`screenshots/sso-trace.json`).
```
302 :9001/calendar  → /login
302 :9001/login     → Keycloak /auth
302 :8080/realms/SSO-Demo/protocol/openid-connect/auth ?client_id, scope, response_type, redirect_uri, state
                    → :9001/callback          ← 로그인 화면 없이 바로 code 발급 (SSO)
302 :9001/callback ?state, session_state, iss, code → /calendar
200 :9001/calendar
```

> **참고**: 캘린더에서 로그아웃하면 Keycloak 세션과 캘린더 세션은 삭제됩니다. 하지만 커뮤니티가 자기 서버에 저장한 `community.sid` 세션은 만료(30분)될 때까지 남아 있습니다 (캡처 17). 커뮤니티에서도 로그아웃하면 Keycloak 세션이 이미 없기 때문에 비밀번호를 다시 입력해야 합니다.

## 6. SSO 동작 원리
1. 커뮤니티에서 로그인하면 Keycloak 로그인 화면으로 이동합니다. 로그인에 성공하면 Keycloak은 **자기 주소(localhost:8080)에 `KEYCLOAK_SESSION` 쿠키**를 남깁니다.
2. 커뮤니티는 code를 ID Token으로 교환하고 Keycloak 공개키로 검증한 뒤 `community.sid` 세션을 만듭니다.
3. 캘린더에 접속하면 캘린더에는 세션이 없으므로 Keycloak으로 리다이렉트합니다.
4. 이때 브라우저는 **1에서 받은 `KEYCLOAK_SESSION` 쿠키를 Keycloak에 자동으로 보냅니다.** Keycloak은 이미 로그인한 사용자라는 것을 알아보고, 로그인 화면 없이 바로 code를 발급합니다. **이것이 SSO입니다.**
5. 그래서 두 서비스의 세션 쿠키는 다르지만, ID Token 안의 Keycloak 세션 번호(`sid`)는 같습니다.
6. 로그아웃하면 `KEYCLOAK_SESSION`이 지워지고, 새 브라우저 세션에는 이 쿠키가 처음부터 없습니다. 두 경우 모두 Keycloak이 사용자를 알아볼 수 없으므로 다시 로그인을 요구합니다.
