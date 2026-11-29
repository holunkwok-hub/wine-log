import { Client } from "@notionhq/client";
import OpenAI from "openai";
import { requireUser } from "../lib/auth.js";
import { decodeDataUrl, storePagePhoto } from "../lib/notion-photo.js";
import { DATABASE_ID, drinkerProperty } from "../lib/wine-records.js";

const notion = new Client({ auth: process.env.NOTION_TOKEN });

function getOpenAI() {
  return new OpenAI({
    apiKey: process.env.XAI_API_KEY,
    baseURL: "https://api.x.ai/v1",
  });
}

export default async function handler(req, res) {
  try {
    if (!requireUser(req, res)) return;
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "Method not allowed" });
    }
    const { imageBase64, analyzeOnly, notes, purchasePrice, onlinePrice, name, type, winery, vintage, grapes, region, subregion, country, drinker } = req.body || {};

    if (analyzeOnly) {
      if (!imageBase64) return res.status(400).json({ error: "Missing image for analysis" });
      const analysis = await analyzeWineLabel(imageBase64);
      return res.status(200).json({ success: true, analysis });
    }

    if (imageBase64) decodeDataUrl(imageBase64);

    let analysis = {
      name: name || "未命名酒",
      type: type || "其他",
      winery: winery || "",
      vintage: vintage ? Number(vintage) : null,
      grapes: grapes ? grapes.split(",").map(g => g.trim()).filter(Boolean) : [],
      region: region || "",
      subregion: subregion || "",
      country: country || "其他",
      notes: notes || "",
    };

    if (!name && imageBase64) {
      analysis = { ...analysis, ...(await analyzeWineLabel(imageBase64)) };
    }

    const created = await createNotionPage({
      ...analysis,
      purchasePrice: purchasePrice ? Number(purchasePrice) : null,
      onlinePrice: onlinePrice ? Number(onlinePrice) : null,
      drinker,
    });

    const photoWarning = imageBase64
      ? await storePagePhoto({
        notion,
        databaseId: DATABASE_ID,
        token: process.env.NOTION_TOKEN,
        pageId: created.page.id,
        dataUrl: imageBase64,
      })
      : "";

    return res.status(200).json({
      success: true,
      pageUrl: created.page.url,
      warning: [created.warning, photoWarning].filter(Boolean).join(" "),
      analysis,
    });
  } catch (error) {
    console.error(error);
    const status = Number.isInteger(error.status) ? error.status : 500;
    return res.status(status).json({ error: error.message || "Failed to process" });
  }
}

async function analyzeWineLabel(imageBase64) {
  const response = await getOpenAI().chat.completions.create({
    model: "grok-4-1-fast-reasoning",
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: `你是一個專業的酒標分析助手。請仔細分析這張酒標相片，抽出以下資訊，並以嚴格的 JSON 格式回傳（不要有其他文字）：

{
  "name": "酒名（盡量完整）",
  "type": "紅酒" | "白酒" | "粉紅酒" | "汽酒" | "加強酒" | "其他",
  "winery": "酒莊名稱",
  "vintage": 年份數字或 null,
  "grapes": ["葡萄品種1", "葡萄品種2"],
  "region": "大區（例如 Bordeaux, Burgundy, Champagne, Napa Valley）",
  "subregion": "細產區或村莊（例如 Beaune, Pauillac, Margaux），沒有就留空字串",
  "country": "法國" | "義大利" | "西班牙" | "德國" | "澳洲" | "美國" | "其他",
  "alcohol": 酒精含量數字或 null,
  "notes": "簡短描述（可留空）"
}

大區填主要產區，細產區填更具體地名。不確定就填最合理猜測或空字串。`,
          },
          {
            type: "image_url",
            image_url: { url: imageBase64 },
          },
        ],
      },
    ],
    max_tokens: 500,
  });

  const content = response.choices[0].message.content;
  try {
    return JSON.parse(content.replace(/```json|```/g, "").trim());
  } catch {
    return { name: "未能識別的酒", type: "其他", notes: content };
  }
}

async function createNotionPage(data) {
  const properties = {
    Name: { title: [{ text: { content: data.name || "未命名酒" } }] },
  };

  if (data.type) properties.Type = { select: { name: data.type } };
  if (data.winery) properties.Winery = { rich_text: [{ text: { content: data.winery } }] };
  if (data.vintage) properties.Vintage = { number: data.vintage };
  if (data.grapes && data.grapes.length) {
    properties["Grape Varieties"] = { multi_select: data.grapes.map(g => ({ name: g })) };
  }
  if (data.region) properties.Region = { rich_text: [{ text: { content: data.region } }] };
  if (data.subregion) properties.Subregion = { rich_text: [{ text: { content: data.subregion } }] };
  if (data.country) properties.Country = { select: { name: data.country } };
  if (data.alcohol) properties["Alcohol %"] = { number: data.alcohol };
  if (data.purchasePrice) properties["Purchase Price"] = { number: data.purchasePrice };
  if (data.onlinePrice) properties["Online Price"] = { number: data.onlinePrice };
  if (data.notes) properties.Notes = { rich_text: [{ text: { content: data.notes } }] };

  properties.Status = { select: { name: "已飲" } };

  let warning = "";
  if (String(data.drinker || "").trim()) {
    try {
      const db = await notion.databases.retrieve({ database_id: DATABASE_ID });
      const decision = drinkerProperty(data.drinker, db.properties);
      if (decision?.property) properties["飲酒人"] = decision.property;
      else if (decision?.skipped) warning = "已寫入，但 Notion 未有「飲酒人」欄位，所以冇寫入飲酒人。";
    } catch (error) {
      console.error(error);
      warning = "已寫入，但讀唔到「飲酒人」欄位，所以冇寫入飲酒人。";
    }
  }

  const page = await notion.pages.create({
    parent: { database_id: DATABASE_ID },
    properties,
    icon: { type: "emoji", emoji: "🍷" },
  });

  return { page, warning };
}
