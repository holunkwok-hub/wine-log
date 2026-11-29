import crypto from "node:crypto";

export const AUTH_COOKIE = "wine_session";
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

const NOT_CONFIGURED = {
  missingSecret: "未設定 AUTH_SECRET，登入已關閉。",
  shortSecret: "AUTH_SECRET 太短，登入已關閉。",
  missingUsers: "未設定 AUTH_USERS，登入已關閉。",
  badUsers: "AUTH_USERS 格式不正確，登入已關閉。",
};

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 64, scryptOptions());
  return ["scrypt", SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString("base64"), key.toString("base64")].join("$");
}

export function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (N !== SCRYPT_N || r !== SCRYPT_R || p !== SCRYPT_P) return false;
  const salt = Buffer.from(parts[4], "base64");
  const expected = Buffer.from(parts[5], "base64");
  if (salt.length < 8 || expected.length < 16) return false;
  const actual = crypto.scryptSync(String(password), salt, expected.length, scryptOptions());
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function scryptOptions() {
  return { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024 };
}

export function getAuthConfig() {
  const secret = String(process.env.AUTH_SECRET || "").trim();
  const raw = String(process.env.AUTH_USERS || "").trim();
  if (!secret) return fail(NOT_CONFIGURED.missingSecret);
  if (secret.length < 16) return fail(NOT_CONFIGURED.shortSecret);
  if (!raw) return fail(NOT_CONFIGURED.missingUsers);

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    console.error("AUTH_USERS is not valid JSON", error);
    return fail(NOT_CONFIGURED.badUsers);
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    console.error("AUTH_USERS must be a non-empty JSON array");
    return fail(NOT_CONFIGURED.badUsers);
  }

  const users = [];
  for (const entry of parsed) {
    const username = String(entry?.username || "").trim();
    const passwordHash = String(entry?.passwordHash || "");
    const displayName = String(entry?.displayName || username).trim() || username;
    if (!username || username.length > 64 || !passwordHash.startsWith("scrypt$")) {
      console.error("AUTH_USERS entry is missing a username or scrypt passwordHash");
      return fail(NOT_CONFIGURED.badUsers);
    }
    users.push({ username, passwordHash, displayName });
  }
  return { ok: true, secret, users };
}

function fail(error) {
  return { ok: false, error, code: "auth_not_configured" };
}

let dummyHash = "";
function unknownUserHash() {
  if (!dummyHash) dummyHash = hashPassword("unknown-user-timing-pad");
  return dummyHash;
}

export function authenticate(username, password) {
  const config = getAuthConfig();
  if (!config.ok) return config;
  const name = String(username || "").trim();
  const secretWord = String(password || "");
  if (!name || name.length > 64 || !secretWord || secretWord.length > 200) {
    verifyPassword("invalid", unknownUserHash());
    return { ok: false, error: "帳號或密碼不正確", code: "invalid" };
  }
  const user = config.users.find((entry) => entry.username === name);
  const matches = verifyPassword(secretWord, user ? user.passwordHash : unknownUserHash());
  if (!user || !matches) return { ok: false, error: "帳號或密碼不正確", code: "invalid" };
  return {
    ok: true,
    token: signSession({ u: user.username, exp: Date.now() + SESSION_MS }, config.secret),
    user: publicUser(user),
  };
}

export function publicUser(user) {
  return { username: user.username, displayName: user.displayName || user.username };
}

export function signSession(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readSession(token, secret) {
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig) return null;
  const expected = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  const actualBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload?.u || !payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function readCookie(req, name) {
  const header = req.headers?.cookie || req.headers?.Cookie || "";
  for (const part of String(header).split(";")) {
    const text = part.trim();
    const eq = text.indexOf("=");
    if (eq === -1) continue;
    if (text.slice(0, eq) === name) return decodeURIComponent(text.slice(eq + 1));
  }
  return "";
}

export function currentUser(req) {
  const config = getAuthConfig();
  if (!config.ok) return config;
  const payload = readSession(readCookie(req, AUTH_COOKIE), config.secret);
  if (!payload) return { ok: false, error: "請先登入", code: "unauthenticated" };
  const user = config.users.find((entry) => entry.username === payload.u);
  if (!user) return { ok: false, error: "請先登入", code: "unauthenticated" };
  return { ok: true, user: publicUser(user) };
}

export function requireUser(req, res) {
  const result = currentUser(req);
  if (!result.ok) {
    res.status(401).json({ error: result.error, code: result.code });
    return null;
  }
  return result.user;
}

export function sessionCookie(token, req, { clear = false } = {}) {
  const parts = [
    `${AUTH_COOKIE}=${clear ? "" : encodeURIComponent(token)}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    clear ? "Max-Age=0" : `Max-Age=${SESSION_MS / 1000}`,
  ];
  if (requestIsSecure(req)) parts.push("Secure");
  return parts.join("; ");
}

function requestIsSecure(req) {
  const proto = req.headers?.["x-forwarded-proto"] || req.headers?.["X-Forwarded-Proto"] || "";
  return String(proto).split(",")[0].trim() === "https";
}
