import { Client } from "@notionhq/client";
import { requireUser } from "../lib/auth.js";
import { decodeDataUrl, storePagePhoto } from "../lib/notion-photo.js";
import {
  DATABASE_ID,
  buildListFilter,
  buildPropertyUpdates,
  buildSorts,
  fallbackSchema,
  optionalFieldWarning,
  schemaFromDatabase,
  wineFromPage,
} from "../lib/wine-records.js";

const notion = new Client({ auth: process.env.NOTION_TOKEN });

export default async function handler(req, res) {
  try {
    if (!requireUser(req, res)) return;
    if (req.method === "GET") return await listWines(req, res);
    if (req.method === "PATCH") return await updateWine(req, res);
    res.setHeader("Allow", "GET, PATCH");
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    console.error(error);
    const status = Number.isInteger(error.status) ? error.status : 500;
    return res.status(status).json({ error: error.message || "Failed" });
  }
}

async function listWines(req, res) {
  const { query, country, region, sort = "date" } = req.query || {};
  const filter = buildListFilter({ query, country, region });
  const sorts = buildSorts(sort);

  const [response, schema] = await Promise.all([
    notion.databases.query({
      database_id: DATABASE_ID,
      filter,
      sorts,
      page_size: 50,
    }),
    notion.databases
      .retrieve({ database_id: DATABASE_ID })
      .then(schemaFromDatabase)
      .catch((error) => {
        console.error(error);
        return fallbackSchema();
      }),
  ]);

  const wines = response.results.map(wineFromPage);
  return res.status(200).json({ success: true, wines, schema });
}

async function updateWine(req, res) {
  const body = await readBody(req);
  const id = String(body.id || "").trim();
  const compact = id.replace(/-/g, "");
  if (!/^[0-9a-fA-F]{32}$/.test(compact)) {
    const error = new Error("缺少有效嘅酒頁 id");
    error.status = 400;
    throw error;
  }

  if (body.imageBase64) decodeDataUrl(body.imageBase64);

  const page = await notion.pages.retrieve({ page_id: id });
  const warnings = [optionalFieldWarning(page, body)];
  const properties = buildPropertyUpdates(page, body);
  const saved = Object.keys(properties).length
    ? await notion.pages.update({ page_id: id, properties })
    : page;
  if (body.imageBase64) {
    warnings.push(await storePagePhoto({
      notion,
      databaseId: DATABASE_ID,
      token: process.env.NOTION_TOKEN,
      pageId: id,
      dataUrl: body.imageBase64,
    }));
  }
  const warning = warnings.filter(Boolean).join(" ");
  return res.status(200).json({ success: true, warning, wine: wineFromPage(saved) });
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
