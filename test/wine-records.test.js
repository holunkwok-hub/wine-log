import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  DATABASE_ID,
  buildListFilter,
  buildPropertyUpdates,
  buildSorts,
  isMissingKeyInfo,
  optionalFieldWarning,
  schemaFromDatabase,
  wineFromPage,
} from "../lib/wine-records.js";

const DATABASE_UUID = "425242c0-587d-81a3-8cc1-fc26daa9553e";
const DATA_SOURCE_UUID = "425242c0-587d-81a7-b97c-000b546b91df";

function page(properties) {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    url: "https://www.notion.so/example",
    properties,
  };
}

const fullProperties = {
  Name: { type: "title", title: [{ plain_text: "Clos" }, { plain_text: " Vougeot" }] },
  Type: { type: "select", select: { name: "紅酒" } },
  Winery: { type: "rich_text", rich_text: [{ plain_text: "Domaine" }] },
  Vintage: { type: "number", number: 2019 },
  "Grape Varieties": { type: "multi_select", multi_select: [{ name: "Pinot Noir" }] },
  Country: { type: "select", select: { name: "法國" } },
  Region: { type: "rich_text", rich_text: [{ plain_text: "Burgundy" }] },
  Subregion: { type: "rich_text", rich_text: [{ plain_text: "Vougeot" }] },
  "Alcohol %": { type: "number", number: 13.5 },
  Status: { type: "select", select: { name: "未開" } },
  "Date Drunk": { type: "date", date: { start: "2024-05-01T15:00:00.000+08:00" } },
  "Purchase Date": { type: "date", date: { start: "2024-01-02" } },
  "Purchase Price": { type: "number", number: 800 },
  "Online Price": { type: "number", number: null },
  Store: { type: "rich_text", rich_text: [{ plain_text: "Watson" }] },
  "Personal Rating": { type: "number", number: 4.5 },
  "Reference URL": { type: "url", url: "https://example.com/wine" },
  Notes: { type: "rich_text", rich_text: [{ plain_text: "好飲" }] },
};

test("fallback database id is shared and is not the data source id", () => {
  assert.equal(DATABASE_ID, DATABASE_UUID);
  for (const file of ["api/wines.js", "api/analyze.js"]) {
    const source = fs.readFileSync(file, "utf8");
    assert.match(source, /DATABASE_ID/);
    assert.doesNotMatch(source, new RegExp(DATA_SOURCE_UUID));
  }
});

test("list search matches Name or Winery and keeps the other filters", () => {
  const filter = buildListFilter({ query: "Margaux", country: "法國", region: "Bordeaux" });
  assert.deepEqual(filter.and[0], {
    or: [
      { property: "Name", title: { contains: "Margaux" } },
      { property: "Winery", rich_text: { contains: "Margaux" } },
    ],
  });
  assert.deepEqual(filter.and[1], { property: "Country", select: { equals: "法國" } });
  assert.equal(buildListFilter({ query: "  " }), undefined);
  assert.deepEqual(buildSorts("date")[0].property, "Date Drunk");
  assert.equal(buildSorts("nope"), undefined);
});

test("wine payload includes the fields the edit form needs", () => {
  const wine = wineFromPage(page(fullProperties));
  assert.equal(wine.name, "Clos Vougeot");
  assert.equal(wine.dateDrunk, "2024-05-01");
  assert.equal(wine.purchaseDate, "2024-01-02");
  assert.equal(wine.store, "Watson");
  assert.equal(wine.personalRating, 4.5);
  assert.equal(wine.referenceUrl, "https://example.com/wine");
  assert.equal(wine.alcohol, 13.5);
  assert.equal(wine.onlinePrice, null);
  assert.equal(wine.incomplete, false);
  assert.equal(wine.photoUrl, "");
  assert.equal(isMissingKeyInfo({ ...wine, winery: "" }), true);
});

test("update sends only changed properties", () => {
  const current = wineFromPage(page(fullProperties));
  const updates = buildPropertyUpdates(page(fullProperties), {
    ...current,
    grapes: ["Pinot Noir"],
    notes: "更好飲",
  });
  assert.deepEqual(Object.keys(updates), ["Notes"]);
  assert.deepEqual(updates.Notes, { rich_text: [{ text: { content: "更好飲" } }] });
});

test("reordered grapes are not treated as a change", () => {
  const properties = {
    ...fullProperties,
    "Grape Varieties": {
      type: "multi_select",
      multi_select: [{ name: "Merlot" }, { name: "Cabernet" }],
    },
  };
  const updates = buildPropertyUpdates(page(properties), { grapes: ["Cabernet", "Merlot"] });
  assert.deepEqual(updates, {});
});

test("clearing a field writes an empty Notion value", () => {
  const updates = buildPropertyUpdates(page(fullProperties), {
    winery: "",
    vintage: "",
    grapes: [],
    type: "",
    dateDrunk: "",
    referenceUrl: "  ",
    personalRating: "",
    notes: "",
  });
  assert.deepEqual(updates.Winery, { rich_text: [] });
  assert.deepEqual(updates.Vintage, { number: null });
  assert.deepEqual(updates["Grape Varieties"], { multi_select: [] });
  assert.deepEqual(updates.Type, { select: null });
  assert.deepEqual(updates["Date Drunk"], { date: null });
  assert.deepEqual(updates["Reference URL"], { url: null });
  assert.deepEqual(updates["Personal Rating"], { number: null });
  assert.deepEqual(updates.Notes, { rich_text: [] });
  assert.equal(updates.Name, undefined);
});

test("status property uses the status type when that is the schema", () => {
  const properties = {
    ...fullProperties,
    Status: { type: "status", status: { name: "已飲" } },
  };
  const updates = buildPropertyUpdates(page(properties), { status: "" });
  assert.deepEqual(updates.Status, { status: null });
});

test("empty name is rejected and a missing property is reported", () => {
  assert.throws(
    () => buildPropertyUpdates(page(fullProperties), { name: "  " }),
    /酒名不能留空/,
  );
  assert.throws(
    () => buildPropertyUpdates(page({ Name: fullProperties.Name }), { store: "A" }),
    /沒有「Store」/,
  );
  const updates = buildPropertyUpdates(page({ Name: fullProperties.Name }), { store: "" });
  assert.deepEqual(updates, {});
});

test("long notes are split into 2000-character rich text items", () => {
  const updates = buildPropertyUpdates(page(fullProperties), { notes: "酒".repeat(2001) });
  assert.equal(updates.Notes.rich_text.length, 2);
  assert.equal(updates.Notes.rich_text[0].text.content.length, 2000);
});

test("schema options come from Notion, with the known fallbacks", () => {
  const schema = schemaFromDatabase({
    properties: {
      Type: { type: "select", select: { options: [{ name: "紅酒" }, { name: "橙酒" }] } },
      Country: { type: "select", select: { options: [] } },
      Status: { type: "select", select: { options: [{ name: "已飲" }] } },
      "Grape Varieties": {
        type: "multi_select",
        multi_select: { options: [{ name: "Pinot Noir" }] },
      },
      Store: { type: "select", select: { options: [{ name: "Watson" }] } },
      "Personal Rating": { type: "number", number: { format: "number" } },
      "Reference URL": { type: "url", url: {} },
    },
  });
  assert.deepEqual(schema.type, ["紅酒", "橙酒"]);
  assert.ok(schema.country.includes("法國"));
  assert.deepEqual(schema.status, ["已飲"]);
  assert.deepEqual(schema.grapes, ["Pinot Noir"]);
  assert.equal(schema.storeType, "select");
  assert.equal(schema.personalRatingType, "number");
  assert.equal(schema.referenceUrlType, "url");
  assert.deepEqual(schema.drinker, ["AK", "Ciel", "AK + Ciel"]);
  assert.equal(schema.drinkerPresent, false);
});

test("飲酒人 is written when the select exists and skipped when it does not", () => {
  const withDrinker = {
    ...fullProperties,
    飲酒人: { type: "select", select: { name: "AK" } },
  };
  const changed = buildPropertyUpdates(page(withDrinker), { drinker: "Ciel" });
  assert.deepEqual(changed["飲酒人"], { select: { name: "Ciel" } });
  const cleared = buildPropertyUpdates(page(withDrinker), { drinker: "" });
  assert.deepEqual(cleared["飲酒人"], { select: null });
  const missing = buildPropertyUpdates(page(fullProperties), { drinker: "AK + Ciel" });
  assert.equal(missing["飲酒人"], undefined);
  assert.match(optionalFieldWarning(page(fullProperties), { drinker: "AK" }), /飲酒人/);
  assert.equal(optionalFieldWarning(page(withDrinker), { drinker: "Ciel" }), "");
  assert.equal(wineFromPage(page(withDrinker)).drinker, "AK");
});
