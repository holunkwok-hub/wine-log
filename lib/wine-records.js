// @notionhq/client ^2.2 (this repo resolves 2.3.0) sends Notion-Version
// 2022-06-28. databases.query and pages.create parent only accept database_id,
// and that version still addresses a single-source database by its database id.
// The other hardcoded id (425242c0-587d-81a7-b97c-000b546b91df) is the data
// source id; Notion does not accept it in the database_id field.
// NOTION_DATA_SOURCE_ID, when set, overrides this fallback for both routes.
export const DATABASE_ID =
  process.env.NOTION_DATA_SOURCE_ID || "425242c0-587d-81a3-8cc1-fc26daa9553e";

export const FALLBACK_OPTIONS = {
  type: ["紅酒", "白酒", "粉紅酒", "汽酒", "加強酒", "其他"],
  country: ["法國", "義大利", "西班牙", "德國", "澳洲", "美國", "其他"],
  status: ["已飲", "未開", "贈送", "出售"],
  drinker: ["AK", "Ciel", "AK + Ciel"],
};

export const EDIT_FIELDS = [
  { key: "name", property: "Name" },
  { key: "type", property: "Type" },
  { key: "winery", property: "Winery" },
  { key: "vintage", property: "Vintage" },
  { key: "grapes", property: "Grape Varieties" },
  { key: "country", property: "Country" },
  { key: "region", property: "Region" },
  { key: "subregion", property: "Subregion" },
  { key: "alcohol", property: "Alcohol %" },
  { key: "status", property: "Status" },
  { key: "dateDrunk", property: "Date Drunk" },
  { key: "purchaseDate", property: "Purchase Date" },
  { key: "purchasePrice", property: "Purchase Price" },
  { key: "onlinePrice", property: "Online Price" },
  { key: "store", property: "Store" },
  { key: "personalRating", property: "Personal Rating" },
  { key: "referenceUrl", property: "Reference URL" },
  { key: "notes", property: "Notes" },
  { key: "drinker", property: "飲酒人", optionalIfMissing: true },
];

export class InputError extends Error {
  constructor(message) {
    super(message);
    this.name = "InputError";
    this.status = 400;
  }
}

export function fallbackSchema() {
  return {
    type: [...FALLBACK_OPTIONS.type],
    country: [...FALLBACK_OPTIONS.country],
    status: [...FALLBACK_OPTIONS.status],
    grapes: [],
    storeType: null,
    storeOptions: [],
    personalRatingType: null,
    personalRatingOptions: [],
    referenceUrlType: null,
  };
}

export function plainText(items) {
  if (!Array.isArray(items)) return "";
  return items.map((item) => item?.plain_text || "").join("");
}

export function readProperty(prop) {
  if (!prop || !prop.type) return { type: null, value: null };
  switch (prop.type) {
    case "title":
      return { type: "title", value: plainText(prop.title) };
    case "rich_text":
      return { type: "rich_text", value: plainText(prop.rich_text) };
    case "number":
      return { type: "number", value: prop.number == null ? null : prop.number };
    case "select":
      return { type: "select", value: prop.select?.name || "" };
    case "status":
      return { type: "status", value: prop.status?.name || "" };
    case "multi_select":
      return {
        type: "multi_select",
        value: (prop.multi_select || []).map((option) => option.name),
      };
    case "date":
      return {
        type: "date",
        value: prop.date?.start ? String(prop.date.start).slice(0, 10) : "",
      };
    case "url":
      return { type: "url", value: prop.url || "" };
    case "email":
      return { type: "email", value: prop.email || "" };
    case "phone_number":
      return { type: "phone_number", value: prop.phone_number || "" };
    case "checkbox":
      return { type: "checkbox", value: Boolean(prop.checkbox) };
    default:
      return { type: prop.type, value: null };
  }
}

export function wineFromPage(page) {
  const properties = page.properties || {};
  const wine = {
    id: page.id,
    url: page.url,
    propertyTypes: {},
  };

  for (const field of EDIT_FIELDS) {
    const read = readProperty(properties[field.property]);
    wine.propertyTypes[field.key] = read.type;
    if (read.type === "multi_select") {
      wine[field.key] = read.value || [];
    } else if (read.type === "number") {
      wine[field.key] = read.value;
    } else if (read.type == null) {
      wine[field.key] = field.key === "grapes" ? [] : read.value;
    } else {
      wine[field.key] = read.value;
    }
  }

  if (!wine.name) wine.name = "";
  if (!Array.isArray(wine.grapes)) wine.grapes = [];
  wine.incomplete = isMissingKeyInfo(wine);
  Object.assign(wine, readPhoto(page));
  return wine;
}

export function readPhoto(page) {
  const prop = page?.properties?.Photo;
  const files = prop?.type === "files" ? prop.files || [] : [];
  for (const file of files) {
    if (file?.type === "file" && file.file?.url) {
      return { photoUrl: file.file.url, photoExpiry: file.file.expiry_time || "" };
    }
    if (file?.type === "external" && file.external?.url) {
      return { photoUrl: file.external.url, photoExpiry: "" };
    }
  }
  return { photoUrl: "", photoExpiry: "" };
}

export function isMissingKeyInfo(wine) {
  const noVintage = wine.vintage == null || wine.vintage === "";
  const noGrapes = !Array.isArray(wine.grapes) || wine.grapes.length === 0;
  return !wine.type || !wine.winery || noVintage || noGrapes || !wine.country || !wine.region;
}

function optionNames(prop) {
  if (!prop) return [];
  if (prop.type === "select") return (prop.select?.options || []).map((option) => option.name);
  if (prop.type === "multi_select") {
    return (prop.multi_select?.options || []).map((option) => option.name);
  }
  if (prop.type === "status") return (prop.status?.options || []).map((option) => option.name);
  return [];
}

export function schemaFromDatabase(db) {
  const props = db?.properties || {};
  const type = optionNames(props.Type);
  const country = optionNames(props.Country);
  const status = optionNames(props.Status);
  return {
    type: type.length ? type : [...FALLBACK_OPTIONS.type],
    country: country.length ? country : [...FALLBACK_OPTIONS.country],
    status: status.length ? status : [...FALLBACK_OPTIONS.status],
    grapes: optionNames(props["Grape Varieties"]),
    storeType: props.Store?.type || null,
    storeOptions: optionNames(props.Store),
    personalRatingType: props["Personal Rating"]?.type || null,
    personalRatingOptions: optionNames(props["Personal Rating"]),
    referenceUrlType: props["Reference URL"]?.type || null,
    drinker: drinkerOptions(props["飲酒人"]),
    drinkerPresent: Boolean(props["飲酒人"]),
    photoPresent: props.Photo?.type === "files",
  };
}

function drinkerOptions(prop) {
  const names = optionNames(prop);
  return names.length ? names : [...FALLBACK_OPTIONS.drinker];
}

export function drinkerProperty(drinker, databaseProperties) {
  const value = String(drinker || "").trim();
  if (!value) return null;
  const prop = databaseProperties?.["飲酒人"];
  if (!prop || (prop.type && prop.type !== "select")) return { skipped: true };
  return { property: { select: { name: value } } };
}

export function buildListFilter({ query, country, region } = {}) {
  const and = [];
  const q = String(query || "").trim();
  if (q) {
    and.push({
      or: [
        { property: "Name", title: { contains: q } },
        { property: "Winery", rich_text: { contains: q } },
      ],
    });
  }
  if (country) {
    and.push({ property: "Country", select: { equals: country } });
  }
  if (region) {
    and.push({ property: "Region", rich_text: { contains: region } });
  }
  return and.length ? { and } : undefined;
}

export function buildSorts(sort = "date") {
  if (sort === "date") return [{ property: "Date Drunk", direction: "descending" }];
  if (sort === "country") return [{ property: "Country", direction: "ascending" }];
  if (sort === "region") return [{ property: "Region", direction: "ascending" }];
  return undefined;
}

function splitList(raw) {
  if (Array.isArray(raw)) return raw;
  return String(raw || "").split(/[,，、]/);
}

export function normalizeIncoming(raw, propertyType, label = "欄位") {
  if (propertyType === "multi_select") {
    return splitList(raw)
      .map((item) => String(item).trim())
      .filter(Boolean);
  }
  if (propertyType === "number") {
    if (raw === "" || raw == null) return null;
    const n = typeof raw === "number" ? raw : Number(String(raw).trim());
    if (!Number.isFinite(n)) throw new InputError(`${label}必須係數字`);
    return n;
  }
  if (propertyType === "checkbox") {
    return raw === true || raw === "true" || raw === "1" || raw === 1;
  }
  if (propertyType === "date") {
    const value = raw == null ? "" : String(raw).trim();
    if (!value) return "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new InputError(`${label}日期格式要係 YYYY-MM-DD`);
    }
    return value;
  }
  if (raw == null) return "";
  return String(raw).trim();
}

export function valuesEqual(type, current, next) {
  if (type === "multi_select") {
    const a = [...(current || [])].map(String).sort();
    const b = [...(next || [])].map(String).sort();
    return a.length === b.length && a.every((value, index) => value === b[index]);
  }
  if (type === "number") {
    return current === next;
  }
  if (type === "checkbox") return Boolean(current) === Boolean(next);
  const left = current == null ? "" : String(current);
  const right = next == null ? "" : String(next);
  return left === right;
}

function richTextChunks(content) {
  if (!content) return [];
  const chunks = [];
  for (let i = 0; i < content.length; i += 2000) {
    chunks.push({ text: { content: content.slice(i, i + 2000) } });
  }
  return chunks;
}

export function propertyUpdate(type, value) {
  switch (type) {
    case "title":
      if (!value) throw new InputError("酒名不能留空");
      return { title: [{ text: { content: value } }] };
    case "rich_text":
      return { rich_text: richTextChunks(value) };
    case "number":
      return { number: value == null ? null : value };
    case "select":
      return { select: value ? { name: value } : null };
    case "status":
      return { status: value ? { name: value } : null };
    case "multi_select":
      return { multi_select: (value || []).map((name) => ({ name })) };
    case "date":
      return { date: value ? { start: value } : null };
    case "url":
      return { url: value || null };
    case "email":
      return { email: value || null };
    case "phone_number":
      return { phone_number: value || null };
    case "checkbox":
      return { checkbox: Boolean(value) };
    default:
      throw new InputError(`未支援嘅欄位類型：${type}`);
  }
}

function hasIncomingValue(raw) {
  if (Array.isArray(raw)) return raw.some((item) => String(item || "").trim());
  if (raw == null) return false;
  return String(raw).trim() !== "";
}

export function buildPropertyUpdates(page, body) {
  const properties = page?.properties || {};
  const updates = {};

  for (const field of EDIT_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(body || {}, field.key)) continue;
    const current = readProperty(properties[field.property]);
    if (!current.type) {
      if (field.optionalIfMissing || !hasIncomingValue(body[field.key])) continue;
      throw new InputError(`Notion 沒有「${field.property}」欄位`);
    }
    const next = normalizeIncoming(body[field.key], current.type, field.property);
    if (valuesEqual(current.type, current.value, next)) continue;
    updates[field.property] = propertyUpdate(current.type, next);
  }

  return updates;
}

export function optionalFieldWarning(page, body) {
  for (const field of EDIT_FIELDS) {
    if (!field.optionalIfMissing || !hasIncomingValue(body?.[field.key])) continue;
    if (!readProperty(page?.properties?.[field.property]).type) {
      return `已儲存其他欄位，但 Notion 未有「${field.property}」欄位，所以冇寫入。`;
    }
  }
  return "";
}
