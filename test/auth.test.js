import assert from "node:assert/strict";
import test from "node:test";
import authHandler from "../api/auth.js";
import analyzeHandler from "../api/analyze.js";
import winesHandler from "../api/wines.js";
import {
  authenticate,
  currentUser,
  getAuthConfig,
  hashPassword,
  readSession,
  requireUser,
  sessionCookie,
  signSession,
  verifyPassword,
} from "../lib/auth.js";
import { drinkerProperty } from "../lib/wine-records.js";

const SECRET = "test-secret-at-least-16";

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    setHeader(name, value) {
      this.headers[name] = value;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function useUsers(extra = {}) {
  const hash = hashPassword("correct-horse");
  process.env.AUTH_SECRET = SECRET;
  process.env.AUTH_USERS = JSON.stringify([
    { username: "alan", passwordHash: hash, displayName: "Alan" },
    extra,
  ].filter((entry) => entry.username));
  return hash;
}

function clearAuth() {
  delete process.env.AUTH_SECRET;
  delete process.env.AUTH_USERS;
}

test("missing or invalid auth settings fail closed", () => {
  clearAuth();
  assert.equal(getAuthConfig().ok, false);
  assert.match(getAuthConfig().error, /AUTH_SECRET/);

  process.env.AUTH_SECRET = "short";
  assert.match(getAuthConfig().error, /太短/);

  process.env.AUTH_SECRET = SECRET;
  assert.match(getAuthConfig().error, /AUTH_USERS/);

  process.env.AUTH_USERS = "not-json";
  assert.match(getAuthConfig().error, /格式不正確/);

  process.env.AUTH_USERS = "[]";
  assert.match(getAuthConfig().error, /格式不正確/);

  process.env.AUTH_USERS = JSON.stringify([{ username: "alan", passwordHash: "plaintext" }]);
  assert.match(getAuthConfig().error, /格式不正確/);
  clearAuth();
});

test("password hash verifies only the right password", () => {
  const hash = hashPassword("correct-horse");
  assert.equal(verifyPassword("correct-horse", hash), true);
  assert.equal(verifyPassword("wrong", hash), false);
  assert.equal(verifyPassword("correct-horse", "scrypt$1$8$1$aa$bb"), false);
});

test("login rejects unknown users and signs a session for the right password", () => {
  useUsers();
  const bad = authenticate("nope", "correct-horse");
  assert.equal(bad.ok, false);
  assert.equal(bad.error, "帳號或密碼不正確");

  const good = authenticate("alan", "correct-horse");
  assert.equal(good.ok, true);
  assert.equal(good.user.displayName, "Alan");
  const session = readSession(good.token, SECRET);
  assert.equal(session.u, "alan");

  const tampered = good.token.slice(0, -3) + "xxx";
  assert.equal(readSession(tampered, SECRET), null);
  const expired = signSession({ u: "alan", exp: Date.now() - 1000 }, SECRET);
  assert.equal(readSession(expired, SECRET), null);
  clearAuth();
});

test("requireUser returns 401 until a valid cookie is present", () => {
  useUsers();
  const res = mockRes();
  assert.equal(requireUser({ headers: {} }, res), null);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.code, "unauthenticated");

  const { token } = authenticate("alan", "correct-horse");
  const authed = mockRes();
  const user = requireUser({ headers: { cookie: `wine_session=${encodeURIComponent(token)}` } }, authed);
  assert.equal(user.username, "alan");
  assert.equal(authed.body, null);
  clearAuth();
});

test("API routes reject anonymous calls before doing work", async () => {
  clearAuth();
  const wines = mockRes();
  await winesHandler({ method: "GET", headers: {}, query: {} }, wines);
  assert.equal(wines.statusCode, 401);
  assert.equal(wines.body.code, "auth_not_configured");

  const analyze = mockRes();
  await analyzeHandler({ method: "POST", headers: {}, body: { analyzeOnly: true } }, analyze);
  assert.equal(analyze.statusCode, 401);
  assert.equal(analyze.body.code, "auth_not_configured");

  const login = mockRes();
  await authHandler({ method: "POST", headers: {}, body: { username: "alan", password: "x" } }, login);
  assert.equal(login.statusCode, 401);
  assert.match(login.body.error, /AUTH_SECRET/);
});

test("login sets an httpOnly cookie and logout clears it", async () => {
  useUsers();
  const res = mockRes();
  await authHandler({
    method: "POST",
    headers: { "x-forwarded-proto": "https" },
    body: { username: "alan", password: "correct-horse" },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers["Set-Cookie"], /HttpOnly/);
  assert.match(res.headers["Set-Cookie"], /Secure/);
  assert.match(res.headers["Set-Cookie"], /SameSite=Lax/);

  const cookie = res.headers["Set-Cookie"].split(";")[0];
  const me = mockRes();
  await authHandler({ method: "GET", headers: { cookie } }, me);
  assert.equal(me.body.user.username, "alan");

  const loggedOut = mockRes();
  await authHandler({ method: "DELETE", headers: { cookie } }, loggedOut);
  assert.match(loggedOut.headers["Set-Cookie"], /Max-Age=0/);
  assert.equal(currentUser({ headers: {} }).code, "unauthenticated");

  const local = sessionCookie("token", { headers: {} });
  assert.equal(local.includes("Secure"), false);
  clearAuth();
});

test("飲酒人 is omitted when the Notion property is absent or not a select", () => {
  assert.equal(drinkerProperty("", { 飲酒人: { type: "select" } }), null);
  assert.deepEqual(drinkerProperty("AK", { 飲酒人: { type: "select" } }).property, { select: { name: "AK" } });
  assert.equal(drinkerProperty("AK", {}).skipped, true);
  assert.equal(drinkerProperty("Ciel", { 飲酒人: { type: "rich_text" } }).skipped, true);
});
