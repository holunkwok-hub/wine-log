# Wine Log PWA - 完整版（前端 + Vercel 後端）

影相 → AI 自動分析酒標 → 寫入你的 Notion Database。

## 檔案結構
- `index.html` — 前端 PWA
- `api/analyze.js` — Vercel Serverless Function（AI 分析 + Notion 寫入）
- `package.json` / `vercel.json`
- `manifest.json`

## 部署到 Vercel（推薦）

1. 把整個資料夾上傳到 GitHub repo
2. 到 [vercel.com](https://vercel.com) 匯入該 repo
3. 在 Vercel 專案設定 → Environment Variables 加入：

   | Name | Value |
   |------|-------|
   | `NOTION_TOKEN` | 你的 Notion Integration Secret（`secret_...` 或 `ntn_...`） |
   | `OPENAI_API_KEY` | 你的 OpenAI API Key（支援 gpt-4o Vision） |
   | `NOTION_DATA_SOURCE_ID` | 可選。唔設就用 database id `425242c0-587d-81a3-8cc1-fc26daa9553e`（@notionhq/client 2.x 的 `database_id`）。唔好填 data source id。 |
   | `XAI_API_KEY` | xAI API key（酒標分析） |
   | `AUTH_SECRET` | 登入必填。一串隨機密碼，最少 16 個字元。見下面「登入」。 |
   | `AUTH_USERS` | 登入必填。可以登入的人同密碼 hash，JSON 陣列。見下面「登入」。 |

4. 改完環境變數之後要重新 Deploy，先至會生效。
5. Deploy 完成後，用手機打開你的 Vercel URL，就可以「加到主畫面」當 App 用。

`AUTH_SECRET` 或 `AUTH_USERS` 未設定、太短、或者格式錯，整個 app 會關閉登入（API 回 401，頁面顯示錯誤）。唔會變成無需登入。

## 登入（Alan 控制邊個可以入）

沒有自行註冊。每個朋友一個帳號，密碼只存 hash。

1. 產生 `AUTH_SECRET`（抄去 Vercel，唔好放進 git）：

   ```bash
   openssl rand -base64 32
   ```

2. 為每個帳號產生密碼 hash。喺終端機執行（密碼唔會顯示，亦唔好寫喺指令入面）：

   ```bash
   node scripts/hash-password.js alan
   ```

   或者：

   ```bash
   WINE_PASSWORD='你的密碼' node scripts/hash-password.js ciel
   ```

   輸出係一個 JSON object。

3. 把所有人砌成一個 JSON 陣列，放到 Vercel 的 `AUTH_USERS`。`displayName` 可改成顯示名稱：

   ```json
   [
     {"username":"alan","passwordHash":"scrypt$16384$8$1$...$...","displayName":"Alan"},
     {"username":"ciel","passwordHash":"scrypt$16384$8$1$...$...","displayName":"Ciel"}
   ]
   ```

4. `AUTH_SECRET` 同 `AUTH_USERS` 都加到 Production（如果有 Preview 都加），然後 Redeploy。
5. 登入之後 cookie 有效 30 日。頁面右上角可以登出。改密碼就重新跑 hash script，換咗 `AUTH_USERS` 再 Redeploy，舊 cookie 會失效。

## 飲酒人

Notion database 要有一個 select 欄位，名稱必須係 `飲酒人`，選項 `AK`、`Ciel`、`AK + Ciel`。拍照同編輯都可以選，可以留空。如果欄位未建立，其他資料仍然會儲存，頁面會話你飲酒人未寫入。

## 酒標相片

Database 要有一個 **Files** 欄位，名稱必須係 `Photo`。儲存新酒、或者喺編輯頁加入／更換相片，都會用 Notion 的檔案上傳寫入呢個欄。手機上會先壓縮。如果未有 `Photo` 欄，文字仍然會儲存，並提示相片未上傳。唔使加新的環境變數。酒庫會一頁一瓶顯示，相片連結大約一個鐘後會過期，重新打開酒庫就會更新。

## Notion 設定（必做）
1. 到 https://www.notion.so/my-integrations 建立 Internal Integration
2. 複製 Secret
3. 打開 Wine Log database → `...` → Connections → 加你的 Integration

## 使用方式
1. 打開網頁
2. 影酒標相或選相簿
3. 可選填個人 Notes / 買價 / 網上價
4. 按「儲存到 Notion」
5. AI 會分析標籤並自動建立記錄

## 注意
- 目前後端使用 OpenAI gpt-4o 做 Vision 分析。
- 相片本身尚未自動上傳到 Notion Files（需要額外 File Upload API 步驟，可之後加）。
- 分析結果會盡量對應你 database 的選項（類型、國家、葡萄品種等）。

## 本地測試
```bash
npm install
npx vercel dev
```

需要我再加「自動上傳相片到 Notion」或「上網查價錢」功能嗎？
