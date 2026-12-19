# 誰是臥底

**AI 出題的多人派對遊戲**：每局 AI 出一組很像的詞，平民拿一個、臥底拿另一個，而且沒有人知道自己是不是臥底。輪流描述、投票淘汰，把臥底找出來！iPhone、iPad、電腦瀏覽器都能加入同一個房間，免安裝、免註冊。

> ## 🎮 給同學玩的連結
>
> ### 👉 <https://who-is-spy-cw3r.onrender.com>
>
> - 用 Safari 或 Chrome 直接打開就能玩，**不用下載、不用註冊**。
> - 一個人按「建立房間」→ 把 4 碼房間代碼傳給大家 → 大家按「準備」→ 房主按「開始遊戲」。
> - 一間房 3–8 人。
> - 很久沒人玩時，第一次打開要等 30–60 秒（免費伺服器在叫醒中），等一下就好。

A real-time multiplayer social deduction game for 3–8 players, in Traditional Chinese (Taiwan), with the classic 誰是臥底 rules. Each game the server generates a pair of very similar words with Claude (or picks one from a built-in bank of 112 pairs). Civilians get one word, the spies the other, and nobody is told which word they hold. Players describe their word, vote someone out each turn, and roles are revealed only when the game ends.

## 怎麼玩

1. 一位玩家按「建立房間」，把 4 碼房間代碼傳給大家（3–8 人）。
2. 每局 AI 出一組很像的詞（例如「芒果冰／雪花冰」、「捷運／輕軌」）。**平民**拿到其中一個，**臥底**拿到另一個。**沒有人知道自己是不是臥底**，只看得到自己的詞。
3. 每一輪，還沒出局的人用一句話描述自己的詞，不能直接說出來。
4. 描述公開後投票，最高票的人出局（平票就沒人出局）。出局的人不能再描述或投票，而且**不會公布身分**。
5. 臥底全部出局 → 平民獲勝；臥底人數 ≥ 平民 → 臥底獲勝。一局結束才公布每個人的身分和兩個詞。
6. 計分（一局結束時才一起加分，所以分數不會洩漏身分）：
   - 每有 1 位平民被投出局，每位臥底 +2
   - 臥底獲勝：每位臥底再 +5
   - 平民獲勝：每位平民 +3
   - 每投中臥底一票 +1

## 上線（Render）

1. Render → **New → Blueprint** → 選這個 repository（`main` 分支）。Render 會讀 `render.yaml`。
2. 設定環境變數：
   - `ANTHROPIC_API_KEY`：Claude API 金鑰（選填）。有填就每局由 AI 出新的詞語組合；沒填就用內建的 112 組詞語題庫。金鑰只存在伺服器上，不會傳到瀏覽器。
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

- `server/`：Node.js + Express + Socket.IO。遊戲狀態由伺服器掌控，每位玩家只收到自己的詞（不會知道另一個詞，也不會知道自己是不是臥底）。`server/src/content/` 負責 AI 出題、驗證詞語、避免重複，以及 AI 無法使用時的備用題庫。
- `client/`：React + TypeScript + Tailwind + Vite 的響應式網頁。
- `shared/`：前後端共用的型別與常數。
- `supabase/migrations/`：選用的 PostgreSQL 資料表（保存遊戲紀錄）。

這個專案由 GUESS TOGETHER 的程式碼分出來，伺服器固定只開臥底模式（`server/src/index.ts` 的 `lockedMode: 'impostor'`）。
