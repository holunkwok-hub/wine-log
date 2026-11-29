import assert from "node:assert/strict";
import test from "node:test";
import { attachLabelPhoto, decodeDataUrl } from "../lib/notion-photo.js";
import { readPhoto } from "../lib/wine-records.js";

function dataUrl(bytes = 64) {
  return "data:image/jpeg;base64," + Buffer.alloc(bytes, 9).toString("base64");
}

test("reads a Notion file url and ignores an empty Photo property", () => {
  assert.deepEqual(readPhoto({ properties: {} }), { photoUrl: "", photoExpiry: "" });
  const photo = readPhoto({
    properties: {
      Photo: {
        type: "files",
        files: [{ type: "file", name: "label.jpg", file: { url: "https://notion.example/label.jpg", expiry_time: "2026-01-01T00:00:00.000Z" } }],
      },
    },
  });
  assert.equal(photo.photoUrl, "https://notion.example/label.jpg");
  assert.equal(photo.photoExpiry, "2026-01-01T00:00:00.000Z");
});

test("rejects a photo that is not an image data url", () => {
  assert.throws(() => decodeDataUrl("https://example.com/a.jpg"), /相片格式不正確/);
  assert.throws(() => decodeDataUrl("data:image/jpeg;base64,aaaa"), /相片是空的/);
});

test("uploads a label and attaches it to Photo", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), method: options.method, body: options.body, version: options.headers["Notion-Version"] });
    if (String(url).endsWith("/file_uploads")) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ id: "upload-1", status: "pending" }) };
    }
    if (String(url).endsWith("/send")) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ id: "upload-1", status: "uploaded" }) };
    }
    return { ok: true, status: 200, text: async () => "{}" };
  };

  const result = await attachLabelPhoto({
    token: "secret",
    pageId: "page-1",
    dataUrl: dataUrl(),
    hasFilesProperty: true,
    fetchImpl,
  });

  assert.equal(result.skipped, false);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].version, "2026-03-11");
  assert.equal(calls[1].body instanceof FormData, true);
  const patch = JSON.parse(calls[2].body);
  assert.equal(patch.properties.Photo.files[0].file_upload.id, "upload-1");
  assert.equal(patch.properties.Photo.files[0].name, "label.jpg");
});

test("does not upload when the Photo property is missing", async () => {
  let called = false;
  const result = await attachLabelPhoto({
    token: "secret",
    pageId: "page-1",
    dataUrl: dataUrl(),
    hasFilesProperty: false,
    fetchImpl: async () => {
      called = true;
      return { ok: true, status: 200, text: async () => "{}" };
    },
  });
  assert.equal(result.skipped, true);
  assert.equal(called, false);
  assert.match(result.warning, /Photo/);
});
