// 일정 공유 토큰 (가점 #2: 암호 기술 적용)
//
// 커뮤니티(A)의 모임 글을 캘린더(B)에 추가할 때, A 가 일정 정보를 ECDSA 로 서명해서 넘긴다.
// B 는 A 의 공개키로 서명을 확인한 뒤에만 일정을 추가한다.
//
//   - openssl 로 만든 prime256v1 키 + jwt.sign(payload, PRIVATE_KEY, { algorithm: "ES256", expiresIn })
//   - ECDSA : ECDSA 서명 (r, s) 생성(개인키 d) / 검증(공개키 Q)
//   - 해시  : ES256 = SHA-256 해시 + ECDSA 서명
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');

const KEY_DIR = path.join(__dirname, '..', 'keys');

// 커뮤니티(A): 개인키로 서명 (개인키는 A 만 사용)
function signShareToken(event, username) {
  const privateKey = fs.readFileSync(path.join(KEY_DIR, 'ec-private-key.pem'));
  const payload = { ...event, for: username }; // for: 이 토큰을 받은 사용자 (다른 사람이 쓰지 못하게)
  return jwt.sign(payload, privateKey, { algorithm: 'ES256', issuer: 'community-service', expiresIn: '10m' });
}

// 캘린더(B): 공개키로 검증
function verifyShareToken(token, username) {
  const publicKey = fs.readFileSync(path.join(KEY_DIR, 'ec-public-key.pem'));
  const result = { payload: jwt.decode(token), signatureOk: false, userOk: false, error: null };
  try {
    jwt.verify(token, publicKey, { algorithms: ['ES256'], issuer: 'community-service' }); // 서명 + 발급자 + 만료 확인
    result.signatureOk = true;
  } catch (e) {
    result.error = e.message; // 예: invalid signature, jwt expired
  }
  result.userOk = !!result.payload && result.payload.for === username;
  result.valid = result.signatureOk && result.userOk;
  return result;
}

// 서명값 (r, s) 를 보여주기 위해 분리 (ES256 서명 = r 32바이트 || s 32바이트)
function explainToken(token) {
  const [header, payload, signature] = token.split('.');
  const sig = Buffer.from(signature, 'base64url');
  return { header, payload, signature, r: sig.subarray(0, 32).toString('hex'), s: sig.subarray(32).toString('hex') };
}

// 변조 실험: 내용(payload)만 바꾸고 서명은 그대로 둔 토큰
function forgeToken(token, changes) {
  const [header, payload, signature] = token.split('.');
  const body = { ...JSON.parse(Buffer.from(payload, 'base64url').toString()), ...changes };
  return `${header}.${Buffer.from(JSON.stringify(body)).toString('base64url')}.${signature}`;
}

module.exports = { signShareToken, verifyShareToken, explainToken, forgeToken };
