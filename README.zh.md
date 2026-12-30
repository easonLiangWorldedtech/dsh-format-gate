# dsh-format-gate

[English](README.md) | 中文

[![CI](https://github.com/easonLiangWorldedtech/dsh-format-gate/actions/workflows/ci.yml/badge.svg)](https://github.com/easonLiangWorldedtech/dsh-format-gate/actions/workflows/ci.yml)

一個 DSH bundle 插件，為 Markdown、YAML 及任何已設定的格式提供閘門檢查與自動格式化，並包含隱藏字元偵測。模型透過 `format_gate` 工具執行閘門與格式化，不需要執行 shell 命令。

## 截圖

### 執行時卡片

<table>
  <tr><th></th><th>淺色</th><th>深色</th></tr>
  <tr>
    <td>已阻止：1 個錯誤、1 個警告</td>
    <td><img src="docs/assets/preview-runtime-blocked-light-v10.zh.png" width="360" alt="已阻止：1 個錯誤、1 個警告, light"></td>
    <td><img src="docs/assets/preview-runtime-blocked-dark-v10.zh.png" width="360" alt="已阻止：1 個錯誤、1 個警告, dark"></td>
  </tr>
  <tr>
    <td>僅警告：0 個錯誤、1 個警告</td>
    <td><img src="docs/assets/preview-runtime-warn-light-v10.zh.png" width="360" alt="僅警告：0 個錯誤、1 個警告, light"></td>
    <td><img src="docs/assets/preview-runtime-warn-dark-v10.zh.png" width="360" alt="僅警告：0 個錯誤、1 個警告, dark"></td>
  </tr>
  <tr>
    <td>全部通過</td>
    <td><img src="docs/assets/preview-runtime-ok-light-v10.zh.png" width="360" alt="全部通過, light"></td>
    <td><img src="docs/assets/preview-runtime-ok-dark-v10.zh.png" width="360" alt="全部通過, dark"></td>
  </tr>
</table>

### 回合摘要卡片

<table>
  <tr><th></th><th>淺色</th><th>深色</th></tr>
  <tr>
    <td>已阻止：1 個錯誤、1 個警告</td>
    <td><img src="docs/assets/preview-summary-blocked-light-v10.zh.png" width="360" alt="已阻止：1 個錯誤、1 個警告, light"></td>
    <td><img src="docs/assets/preview-summary-blocked-dark-v10.zh.png" width="360" alt="已阻止：1 個錯誤、1 個警告, dark"></td>
  </tr>
  <tr>
    <td>僅警告：0 個錯誤、1 個警告</td>
    <td><img src="docs/assets/preview-summary-warn-light-v10.zh.png" width="360" alt="僅警告：0 個錯誤、1 個警告, light"></td>
    <td><img src="docs/assets/preview-summary-warn-dark-v10.zh.png" width="360" alt="僅警告：0 個錯誤、1 個警告, dark"></td>
  </tr>
  <tr>
    <td>全部通過</td>
    <td><img src="docs/assets/preview-summary-ok-light-v10.zh.png" width="360" alt="全部通過, light"></td>
    <td><img src="docs/assets/preview-summary-ok-dark-v10.zh.png" width="360" alt="全部通過, dark"></td>
  </tr>
</table>

## 功能

- **`format_gate` 工具**：檢查檔案，並可選擇以 Prettier 在程序內改寫。
- **隱藏字元檢查**：BOM、零寬字元、雙向控制字元、控制字元、不換行空格。
- **工具呼叫閘門**：可拒絕 `write`／`edit` 呼叫，以及任何列於 `gate.tools` 的工具（MCP `write_file`、`str_replace_editor`、以 `kind: virtual` 處理的 `run_code`，或自訂參數映射），只要內容不符合規則就不執行。內嵌原始碼會在執行前解析，語法錯誤不會進入執行階段。
- **寫入後格式化**：`write`／`edit` 成功後自動格式化已寫入的檔案，不需要 agent 另行操作。
- **可擴充格式**：在 profile patch 的 `formats` 宣告自訂格式，或由其他插件註冊 adapter；內建格式包括 Markdown、YAML、JavaScript、TypeScript、JSON、JSONC、CSS、SCSS、Less、HTML、shell（`.sh`、`.bash`、`.zsh`）、PowerShell（`.ps1`、`.psm1`、`.psd1`）、批次檔（`.cmd`、`.bat`）。
- **回合摘要卡片** — 使用過 `format_gate` 的一輪結束後，最後回覆下方會出現一張精簡卡片，列出檔案、錯誤與警告數量，以及被改寫的檔案；每列可展開顯示 finding 及高亮問題程式碼行，懸停顯示完整清單，點擊路徑可開啟檔案。
- **可設定開關**：執行時預設值，以及按 agent 預設、按模式（`plan`／`execute`）、按工作區的覆蓋。

## DSH 版本相容性

插件同時支援 0.2 與 0.3 系列：`engines.dsh` 為 `>=0.2.2-0 <0.4.0`。實測覆蓋最舊支援版本、0.2 alpha 系列與目前 0.3 release candidate：

- `0.2.2-rc.5`：原始碼型別檢查與 bundle 建置通過；工具註冊表仍提供 `schemas()`。
- `0.2.3-alpha.4`：完整測試、建置、e2e 截圖，以及以 0.2.3 服務組合（`systemPrompt`、session data、projection、native registry）完成真實工具註冊啟動。
- `0.3.0-rc.4`：完整測試、建置、e2e 截圖與工具註冊啟動，於 Cordis 4.2.0 與 Schemastery 3.20.0 下通過；`ConversationNodeDefinition`、`TurnTailOwnerProps`、`presentationMeta` 與 `conversation.chat.turnTail` 插槽均無變動。

插件只用該範圍內穩定的介面：`ctx.tools.register`、帶 `parameters` 與 `output.schema` 的 `defineTool`、`tools/pre-execute` 與 `tools/post-execute` waterfall、`tool.call.toolview`、`settings.section`、`plugins.row.config` 插槽、`conversation.chat.turnTail` 與 `ConversationNodeDefinition`，以及 `window.__ModuleLoader__.load({ id, factory })` 客戶端契約。測試會偵測工具註冊表投影差異（`schemas()` 與 `get()`），一套測試同時覆蓋兩個版本。

若某個 DSH minor 改動這些介面，修正會以新版本發佈；插件不會在破壞性變更之上靜默退化。
## 安裝

```sh
dsh plugin --profile <name> add dsh-format-gate
dsh --profile <name> --dump-config   # shows the "# == dsh-format-gate" layer
```

如使用原始碼 checkout，可改為 `dsh plugin --profile <name> add <path-to-this-checkout>` 或 `dsh plugin --profile <name> add git+https://github.com/easonLiangWorldedtech/dsh-format-gate`。

bundle 會插入 `format-gate` 一列。它需要 DSH 的 tools 服務，並在存在時讀取 `workingDirectory` 與 `agentPresets`。

## 設定

```yaml
- id: format-gate
  config:
    format:
      exclude: ['**/*.anchor.md']
    gate:
      onToolCalls: true
      formatOnWrite: true
      formatOnEdit: range # range | file | off
      formatTiming: on-write # on-write | on-turn-end
      on: { error: deny, warn: ask }
    rules:
      md-crlf: error
      md-trailing-whitespace: off
```

完整設定、規則目錄、adapter 契約與作用域優先次序見 [SPEC.zh.md](SPEC.zh.md)。面向模型的 schema 位於 [spec/tool.schema.json](spec/tool.schema.json)，建置後以 `npm run gen-spec` 重新產生。

## 自訂格式

設定宣告的格式（profile patch 的 `formats`）沿用 Prettier parser；設定頁的編輯器暫時隱藏，直至能驗證 parser 與副檔名：

```yaml
- id: format-gate
  config:
    formats:
      - { id: toml, extensions: [toml], parser: toml }
    format:
      plugins: [!!js(import('prettier-plugin-toml')) ]
```

其他插件亦可註冊完整自訂 adapter：

```js
export function apply(ctx) {
  ctx.effect(() =>
    ctx.formatGate.registerAdapter({
      id: 'ini',
      match: { extensions: ['ini'] },
      gate: (source) =>
        source.includes('\u200b')
          ? [
              {
                rule: 'ini-hidden',
                severity: 'error',
                message: 'hidden character',
              },
            ]
          : [],
      // omit format to stay gate-only
    }),
  )
}
```

## 作用域預設

```yaml
- id: format-gate
  config:
    scopes:
      presets: [{ name: creator, config: { gate: { formatOnWrite: true } } }]
      modes: [{ mode: plan, config: { gate: { onToolCalls: false } } }]
      workspaces: [{ root: C:/work/site, config: { rules: { md-crlf: error } } }]
```

優先次序：預設 < agent 預設 < 模式 < 工作區。

## 設定表單

`maxFileBytes`、`rules`、`formats`、`format`、`gate`、`scopes` 均為 volatile 設定欄位。瀏覽器部分在側欄設定面板註冊一頁標題為 **Format gate** 的 `settings.section`，並註冊 `plugins.row.config` 的 `dsh-format-gate#format-gate`，供外掛頁的列使用。

該頁由多張卡片組成：檔案、格式化、工具呼叫閘門、規則（每條規則一個選擇，按 Markdown、YAML、JavaScript / TypeScript、JSON、CSS、HTML、Shell、隱藏字元、自訂格式分組，可選 `default`／`off`／`warn`／`error`），以及進階（`scopes` 覆蓋）。自訂格式編輯器已隱藏，直至它能驗證 parser 與 extension；設定檔層級的 `formats` 仍然有效。詳見 [ROADMAP.zh.md](ROADMAP.zh.md)。勾選框與下拉選單即時寫入；數字與 JSON 欄位於失焦時寫入。每次儲存都在下一次工具呼叫生效，無需重新掛載插件。`enabled`、`toolName`、`formats` 屬掛載時欄位：請在 profile patch 修改，HMR 會重新掛載插件。

shell adapter 只做檢查：檢查引號、heredoc、here-string 及括號平衡，並報告 `sh-parse`、`ps-parse` 或 `cmd-parse`，因此不會執行格式化。

## Web 卡片

bundle 附帶瀏覽器部分（`dsh.client`、`./client` 匯出），以 `format gate` 卡片取代通用工具列：通過／失敗徽章（其顏色同時決定卡片邊框：通過為綠色、被阻止為紅色、執行中為灰色）、每檔狀態標籤、非零時著色的錯誤與警告數量、綠色的 `formatted, changed` 標記，以及每檔首幾個 finding。卡片讀取已持久化的 `presentationMeta`（每檔狀態、計數、最多 20 個 finding），在呼叫早於該 metadata 時回退到渲染後結果文字。

設定卡與工具卡只使用 DSH 設計 token（`--dsw-alias-*`、`--dsw-radius-*`、`--dsw-font-*`），因此重繪 DSH 的主題或 UI 插件亦會重繪本插件。`npm run style:check` 會在出現字面顏色、未知 token，或繞過 `--dsw-font-*` 的字型堆疊時失敗；`npm run visual`（由 `pretest` 執行）會在 `docs/assets` 內已提交的預覽與元件不一致時失敗；`npm run preview:update` 會重新產生，包括在安裝 Edge 或 Chrome 時產生 PNG 截圖。

以 `npm run build` 重新建置：tsc 產生型別，esbuild 打包 `src/client.ts` 並包入 client-module factory（`window.__ModuleLoader__.load({ id, factory })`）；React 由 shell 經 `require` 提供。若 wrapper 未註冊 package id，或 factory 未匯出 `apply`，建置會失敗。

## 開發

```sh
npm install
npm run build        # tsc -> lib/
npm test             # vitest
npm run typecheck
npm run gen-spec     # regenerate spec/tool.schema.json (after build)
npm run visual       # compare the README previews with docs/assets
npm run preview:update  # rewrite docs/assets HTML and PNG screenshots
npm run style:check  # reject colours and fonts outside the DSH design tokens
npm run tokens:sync  # refresh scripts/dsh-tokens.json from a DSH checkout
npm run docs:check   # 驗證中英文件對是否保持一致
npm run preview:live  # 從執行中的頁面截取真實卡片（需 --url）
npm run e2e:card     # 端到端檢查測試檔並截取渲染後的卡片
```

## CI

GitHub Actions 每次推送 `main` 或提交 pull request，都會在 Ubuntu 與 Windows 執行 `npm ci`、`npm run build`、`npm test`（四個閘門加測試）及 `npm run typecheck`。發佈 release 時，`Publish` 工作流程會執行 `npm publish --provenance`，並讀取 `NPM_TOKEN`。

## 參與貢獻

任何人皆可建立 issue 與 pull request：fork 本 repo、提交 pull request，等待 CI（四個閘門、78 個測試與 e2e 卡片截圖）完成。`main` 已受保護：合併需要 pull request 且 `check (ubuntu-latest)` 與 `check (windows-latest)` 通過，禁止強制推送與刪除分支，只有具寫入權限的協作者可以合併。

## 授權

MIT
