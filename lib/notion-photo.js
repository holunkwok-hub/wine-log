import { InputError } from "./wine-records.js";

const NOTION_VERSION = "2026-03-11";
const MAX_BYTES = 4 * 1024 * 1024;

export function decodeDataUrl(dataUrl) {
  const match = String(dataUrl || "").match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) throw new InputError("相片格式不正確");
  const contentType = match[1].toLowerCase() === "image/png" ? "image/png" : "image/jpeg";
  const buffer = Buffer.from(match[2].replace(/\s/g, ""), "base64");
  if (buffer.length < 32) throw new InputError("相片是空的");
  if (buffer.length > MAX_BYTES) throw new InputError("相片太大，請再影一張近一點的");
  return {
    buffer,
    contentType,
    filename: contentType === "image/png" ? "label.png" : "label.jpg",
  };
}

export function photoFilesProperty(uploadId, filename) {
  return {
    Photo: {
      type: "files",
      files: [
        {
          type: "file_upload",
          name: filename,
          file_upload: { id: uploadId },
        },
      ],
    },
  };
}

export async function storePagePhoto({ notion, databaseId, token, pageId, dataUrl, fetchImpl }) {
  if (!dataUrl) return "";
  try {
    const db = await notion.databases.retrieve({ database_id: databaseId });
    const result = await attachLabelPhoto({
      token,
      pageId,
      dataUrl,
      hasFilesProperty: db.properties?.Photo?.type === "files",
      fetchImpl,
    });
    return result.warning || "";
  } catch (error) {
    console.error(error);
    return "已儲存文字，但相片上傳失敗：" + (error.message || "未知錯誤");
  }
}

export async function attachLabelPhoto({ token, pageId, dataUrl, hasFilesProperty, fetchImpl = fetch }) {
  if (!hasFilesProperty) {
    return { skipped: true, warning: "已儲存，但 Notion 未有「Photo」檔案欄，所以冇上傳相片。" };
  }
  const image = decodeDataUrl(dataUrl);
  const created = await notionRequest(fetchImpl, token, "POST", "https://api.notion.com/v1/file_uploads", {
    mode: "single_part",
    filename: image.filename,
    content_type: image.contentType,
  });
  if (!created.id) throw new Error("Notion 冇交返相片上傳編號");

  const form = new FormData();
  form.append("file", new Blob([image.buffer], { type: image.contentType }), image.filename);
  const sent = await notionRequest(
    fetchImpl,
    token,
    "POST",
    `https://api.notion.com/v1/file_uploads/${created.id}/send`,
    form,
  );
  if (sent.status && sent.status !== "uploaded") {
    throw new Error("相片上傳未完成");
  }

  await notionRequest(fetchImpl, token, "PATCH", `https://api.notion.com/v1/pages/${pageId}`, {
    properties: photoFilesProperty(created.id, image.filename),
  });
  return { skipped: false, warning: "" };
}

async function notionRequest(fetchImpl, token, method, url, body) {
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const response = await fetchImpl(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Notion-Version": NOTION_VERSION,
      ...(body && !isForm ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text };
  }
  if (!response.ok) {
    const error = new Error(data.message || `Notion 相片上傳失敗（${response.status}）`);
    error.status = response.status >= 500 ? 502 : 400;
    throw error;
  }
  return data;
}
