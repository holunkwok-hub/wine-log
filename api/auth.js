import { authenticate, currentUser, requireUser, sessionCookie } from "../lib/auth.js";

export default async function handler(req, res) {
  try {
    if (req.method === "GET") {
      const user = requireUser(req, res);
      if (!user) return;
      return res.status(200).json({ success: true, user });
    }

    if (req.method === "POST") {
      const body = await readBody(req);
      const result = authenticate(body.username, body.password);
      if (!result.ok) {
        return res.status(401).json({ error: result.error, code: result.code });
      }
      res.setHeader("Set-Cookie", sessionCookie(result.token, req));
      return res.status(200).json({ success: true, user: result.user });
    }

    if (req.method === "DELETE") {
      res.setHeader("Set-Cookie", sessionCookie("", req, { clear: true }));
      const session = currentUser(req);
      return res.status(200).json({ success: true, user: session.ok ? session.user : null });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    console.error(error);
    const status = Number.isInteger(error.status) ? error.status : 500;
    return res.status(status).json({ error: error.message || "Failed" });
  }
}

async function readBody(req) {
  try {
    if (req.body != null && req.body !== "") {
      if (typeof req.body === "string") return JSON.parse(req.body);
      if (Buffer.isBuffer(req.body)) return JSON.parse(req.body.toString("utf8"));
      return req.body;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    if (!chunks.length) return {};
    const raw = Buffer.concat(chunks).toString("utf8");
    return raw ? JSON.parse(raw) : {};
  } catch {
    const error = new Error("請求內容唔係有效 JSON");
    error.status = 400;
    throw error;
  }
}
