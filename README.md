# 誰是臥底

**AI 出題的多人派對遊戲**：每回合 AI 出一個新題目，只有臥底不知道答案。聽大家怎麼回答，把臥底找出來！iPhone、iPad、電腦瀏覽器都能加入同一個房間，免安裝、免註冊。

> ## 🎮 給同學玩的連結
>
> ### 👉 <https://who-is-spy-cw3r.onrender.com>
>
> - 用 Safari 或 Chrome 直接打開就能玩，**不用下載、不用註冊**。
> - 一個人按「建立房間」→ 把 4 碼房間代碼傳給大家 → 大家按「準備」→ 房主按「開始遊戲」。
> - 一間房 3–8 人。
> - 很久沒人玩時，第一次打開要等 30–60 秒（免費伺服器在叫醒中），等一下就好。

A real-time multiplayer social deduction game for 3–8 players, in Traditional Chinese (Taiwan). Each round the server generates a fresh secret answer with Claude (or picks one from a built-in question bank), and the impostors only see a category hint.

## 怎麼玩

1. 一位玩家按「建立房間」，把 4 碼房間代碼傳給大家（3–8 人）。
2. 每回合 AI 出一個秘密答案：**平民**看得到答案，**臥底**只看得到類別提示（例如「冰品」）。
3. 大家回答同一個公開問題（例如「你覺得什麼季節最適合吃它？」）。平民要讓夥伴認出你，又不能說得太白；臥底要想辦法混進去。
4. 回答公開後投票抓臥底。被抓到的臥底還有 30 秒猜答案，猜中就反敗為勝。
5. 計分：投中臥底的平民 +3、沒被抓的臥底 +10、被抓但猜中答案的臥底 +8。

## 上線（Render）

1. Render → **New → Blueprint** → 選這個 repository（`main` 分支）。Render 會讀 `render.yaml`。
2. 設定環境變數：
   - `ANTHROPIC_API_KEY`：Claude API 金鑰（選填）。有填就每回合由 AI 出新題目；沒填就用內建的 112 題題庫。金鑰只存在伺服器上，不會傳到瀏覽器。
   - `CLIENT_ORIGIN`、`DATABASE_URL`：留空即可。
3. Deploy。打開 `https://<服務名稱>.onrender.com` 就能玩；`/health` 會顯示 `"game": "impostor"` 和 AI 是否啟用。

免費方案閒置約 15 分鐘會休眠，之後第一次打開要等 30–60 秒。

更多部署方式（Docker、Supabase 保存紀錄）見 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)；AI 出題的設計見 [docs/AI_CONTENT.md](docs/AI_CONTENT.md)。

## 本機開發

需要 Node.js 20 以上。

```bash
npm install
npm run dev        # http://localhost:5173（同一個 Wi-Fi 的手機也能連）
```

| 指令 | 用途 |
|---|---|
| `npm run build` | 建置網頁與伺服器 |
| `npm start` | 啟動伺服器（同時提供網頁），預設 http://localhost:3001 |
| `npm test` | 伺服器單元與多人連線測試 |
| `npm run typecheck` | TypeScript 型別檢查 |
| `npm run test:e2e` | 瀏覽器端到端測試（需先啟動伺服器，使用 Playwright） |

## 架構

- `server/`：Node.js + Express + Socket.IO。遊戲狀態由伺服器掌控，每位玩家只收到自己能看的畫面（臥底永遠收不到答案）。`server/src/content/` 負責 AI 出題、驗證題目、避免重複，以及 AI 無法使用時的備用題庫。
- `client/`：React + TypeScript + Tailwind + Vite 的響應式網頁。
- `shared/`：前後端共用的型別與常數。
- `supabase/migrations/`：選用的 PostgreSQL 資料表（保存遊戲紀錄）。

這個專案由 GUESS TOGETHER 的程式碼分出來，伺服器固定只開臥底模式（`server/src/index.ts` 的 `lockedMode: 'impostor'`）。
