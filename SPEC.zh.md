# dsh-format-gate — 規格

[English](SPEC.md) | 中文

本文件是 `dsh-format-gate` DSH bundle 的契約。面向模型的工具 schema 位於 [spec/tool.schema.json](spec/tool.schema.json)，由已註冊的定義產生；本文件其餘內容為規範性敘述。若本文件與程式碼不一致，應以本文件作為修正依據。

## 身分

| 項目          | 值                                                                   |
| ------------- | -------------------------------------------------------------------- |
| Package       | `dsh-format-gate`                                                    |
| Bundle row id | `format-gate`                                                        |
| Plugin name   | `format-gate`                                                        |
| 注入服務      | `tools`（另可選讀 `workingDirectory`、`agentPresets`，經 `ctx.get`） |
| 提供服務      | `ctx.formatGate`（`FormatGateRegistry`）                             |
| 工具名稱      | `format_gate`（可用 `toolName` 覆寫）                                |
| 執行器        | Prettier（格式化）與 `yaml` 套件（YAML 檢查）                        |

插件在同一個 fiber 內註冊服務、工具與最多兩個 listener；disposal 會一併解除全部註冊。

## 工具 `format_gate`

參數：

| 參數                 | 型別       | 必要 | 含義                                              |
| -------------------- | ---------- | ---- | ------------------------------------------------- |
| `paths`              | `string[]` | 是   | 要檢查的檔案。相對路徑以 session 工作目錄解析。   |
| `format`             | `boolean`  | 否   | 對有格式化器的 adapter 自動格式化。預設 `false`。 |
| `rules`              | `string[]` | 否   | 只回報這些 rule id。                              |
| `maxFindingsPerFile` | `number`   | 否   | 每檔保留的 finding 上限。預設 `20`。              |

標準輸出：

```json
{
  "ok": true,
  "truncated": false,
  "summary": { "files": 1, "errors": 0, "warnings": 1 },
  "files": [
    {
      "path": "C:\\docs\\a.md",
      "language": "markdown",
      "status": "ok",
      "findings": [
        {
          "rule": "md-crlf",
          "severity": "warn",
          "line": 1,
          "column": 1,
          "message": "CRLF line endings"
        }
      ],
      "formatted": false,
      "changed": false
    }
  ]
}
```

- `language` 為解析出的 adapter id（`markdown`、`yaml`，或已設定／程式註冊的 id）。
- `status` 為 `ok`、`missing`、`unreadable`、`too-large`、`unsupported-format` 之一。
- `formatted` 表示 adapter 格式化器已執行；`changed` 表示改寫後內容與檔案不同。
- `ok` 為 true 表示沒有 error 級 finding。
- `truncated` 為 true 表示有 finding 清單達到 `maxFindingsPerFile`。

檔案缺失、不可讀、過大或不支援格式時會轉為 finding 與 status；呼叫不會因此拋出例外。預期內的失敗使用 registry 拋出的 `HarnessError` 代碼。

## 閘門規則目錄

| 規則                     | 預設  | 含義                                                        |
| ------------------------ | ----- | ----------------------------------------------------------- |
| `yaml-parse`             | error | YAML 語法或求值錯誤，能取得時附行與列。                     |
| `yaml-duplicate-key`     | error | 同一 mapping 內重複的鍵。                                   |
| `yaml-tab-indent`        | warn  | 在 block scalar 內容以外使用 Tab 縮排。                     |
| `yaml-trailing-newline`  | warn  | 檔案結尾沒有換行。                                          |
| `md-unclosed-fence`      | error | 圍欄程式碼區塊未關閉。                                      |
| `md-heading-jump`        | warn  | 標題層級一次跳升超過一級。                                  |
| `md-crlf`                | warn  | 檔案含 CRLF 換行。                                          |
| `md-trailing-whitespace` | warn  | 行尾空白或 Tab，兩個空白的硬換行除外。                      |
| `hidden-bom`             | warn  | 檔案開頭的 U+FEFF BOM。                                     |
| `hidden-zero-width`      | error | U+200B–U+200F、U+2060–U+2064、U+00AD，或文件中段的 U+FEFF。 |
| `hidden-bidi`            | warn  | U+202A–U+202E 或 U+2066–U+2069 的雙向控制字元。             |
| `hidden-controls`        | error | C0/C1 控制字元，Tab、CR、LF 除外。                          |
| `hidden-nbsp`            | warn  | U+00A0、U+2007、U+202F 的不換行空格。                       |
| `parse`                  | error | 通用 adapter：來源無法由其 prettier parser 解析。           |
| `trailing-newline`       | warn  | 通用 adapter：檔案結尾沒有換行。                            |

可設定的狀態規則：`file-missing`、`file-unreadable`、`file-too-large`、`unsupported-format`、`formatter-unsupported`、`formatting-disabled`、`format-write-failed`。

每條規則接受 `rules` 提供的 `off`、`warn`、`error`，亦可經作用域覆蓋設定。隱藏字元規則與語言無關，會在每個 adapter 閘門之後執行，包括程式註冊的 adapter。

隱藏字元的 finding 會在訊息中附上碼位，例如 `U+200B zero-width character`。

## 格式 adapter

```ts
interface FormatAdapter {
  readonly id: string
  readonly match: {
    readonly extensions: readonly string[]
    readonly globs?: readonly string[]
  }
  gate(source: string, options: GateOptions): Finding[] | Promise<Finding[]>
  format?(source: string, options: FormatOptions): string | Promise<string>
  readonly prettierPlugin?: { readonly parsers: Record<string, unknown> }
}
```

- Registry（`ctx.formatGate`）以副檔名解析 adapter；最長副檔名優先，重複宣告會在註冊時失敗。
- 內建 adapter：`markdown`（`.md`、`.markdown`）、`yaml`（`.yaml`、`.yml`）、`javascript`（`.js`、`.mjs`、`.cjs`、`.jsx`，prettier `babel`）、`typescript`（`.ts`、`.mts`、`.cts`、`.tsx`，prettier `typescript`）、`json`（`.json`、`.webmanifest`，prettier `json`）、`jsonc`（`.jsonc`，prettier `jsonc`）、`css`（`.css`）、`scss`（`.scss`）、`less`（`.less`）、`html`（`.html`、`.htm`）、`shell`（`.sh`、`.bash`、`.zsh`）、`powershell`（`.ps1`、`.psm1`、`.psd1`）、`batch`（`.cmd`、`.bat`）。每者回報 `<prefix>-parse` 與 `<prefix>-trailing-newline`，其中 prefix 為 `js`、`json`、`css`、`html`、`sh`、`ps` 或 `cmd`。shell adapter 只做檢查且為手寫實作：檢查未關閉引號、heredoc、here-string、反引號替換與括號平衡。
- 設定宣告的 adapter（`formats`）：`id`、`extensions`、可選 `parser`（預設為 `id`）、可選 `gateRules`（預設 `parse` 與 `trailing-newline`）。其格式化器為指定的 prettier parser。編輯器隱藏期間，設定頁不會編輯 `formats`；請在 profile patch 宣告。
- 程式註冊的 adapter：由其他插件呼叫 `ctx.formatGate.registerAdapter(adapter)`；回傳的 disposer 會移除該 adapter。沒有 `format` 的程式註冊 adapter 只做檢查。
- 自訂 prettier parser 經 `format.plugins` 載入（支援 cordis.yml 的 `!!js(import('prettier-plugin-x'))` 運算式），或由 adapter 的 `prettierPlugin` 提供。
- 自訂 adapter 的 finding 會經已設定的嚴重度重新映射，因此可由設定關閉某個 rule id。

## 自動格式化

兩條獨立路徑：

1. **Agent 觸發：** `format_gate` 帶 `format: true` 時，改寫每個具有格式化器的 adapter 對應檔案。只檢查的 adapter 會回報 `formatter-unsupported`；`format.enabled: false` 會回報 `formatting-disabled`。兩者皆為警告，檔案保持不變。
2. **寫入後（無需 agent 操作）：** 當 `gate.formatOnWrite: true`，且 `gate.tools` 內的 `write`／`edit` 呼叫成功，插件會格式化磁碟上已寫入的檔案，內容有變動時在下一個請求附加包含行數變化與帶行號精簡 diff（超過 25 行變動時改為重讀警告）的 `additionalContexts` 提示，協助模型追蹤行號與原文。局部 `edit` 呼叫依 `gate.formatOnEdit`（預設 `range`，另可選 `file` 或 `off`）決定排版範圍，`gate.formatTiming: 'on-turn-end'` 會延遲至 `agent/turn-stopping` 統一排版以避免 turn 中途漂移，而 `format.exclude` glob 可略過自動排版並保留 pre-execute 閘門。寫回失敗會在該提示中說明，並保留原本工具結果。

格式化器會先讓 `tools/post-execute` waterfall 其餘插件處理，遇到已否決（`block`）的決定不會覆蓋；自己的提示會與其他插件附加的 context 合併。虛擬映射與 `str_replace_editor` 的 `view` 不會格式化，超過 `maxFileBytes` 的檔案亦會跳過。寫回使用每次呼叫獨立的暫存檔名，並保留原有檔案權限。

閘門與寫入後格式化都會以呼叫自身的路徑解析設定，因此 workspace 條目可以為該檔案開啟、關閉或擴充 `gate.tools`；workspace 可加入普通工具名或虛擬工具，帶 `old_string`／`new_string` 的工具即使不叫 `edit` 亦會被識別。

內嵌閘門與 shell 掃描器屬盡力而為的靜態檢查：掃描器出錯時會放行該次呼叫，不會令整條工具管線失敗；引號內的 shell 文字不會當作語法。

格式化會解析檔案最近的 prettier 設定（`.prettierrc`），套用於已設定的寬度設定之上，讓每個 repo 保留自身風格；只有當 repo 設定沒有指定 `endOfLine` 時才預設為 `lf`。改寫以同目錄的暫存檔加 rename 完成；rename 失敗會回報，不會靜默忽略。

## 工具呼叫閘門

當 `gate.onToolCalls: true`，`tools/pre-execute` 會檢查 `gate.tools` 內每個工具的 payload：

- `write`：檢查其 `content` 參數。
- `edit`：模擬唯一 `old_string` → `new_string` 替換後檢查結果；檔案缺失或找不到 `old_string` 時跳過。
- 其他純名稱：目標路徑取 `file_path`、`path`、`filePath` 或 `target_file`，內文取 `content`、`file_text` 或 `text`。此規則涵蓋 MCP `write_file` 工具與 `str_replace_editor` 的 create；`str_replace_editor` 的 `str_replace` 使用 `old_str`／`new_str`。
- 物件映射自行宣告參數名稱（`name`、`kind`、`path`、`content`、`old`、`new`）。
- `kind: virtual` 檢查內嵌原始碼而非檔案：`arg` 指定參數名（預設 `code`），`parser` 指定 prettier parser（預設 `typescript`）。此規則涵蓋 `run_code` 及其他執行原始碼的工具，語法錯誤會在程式執行前被拒：

```yaml
- id: format-gate
  config:
    gate:
      tools:
        - write
        - edit
        - name: run_code
          kind: virtual
          arg: code
          parser: typescript
        - name: pwsh
          kind: virtual
          arg: command
          parser: ps
        - name: bash
          kind: virtual
          arg: command
          parser: sh
```

- 未宣告的副檔名會跳過。

Error 級 finding 會拒絕呼叫，若 `gate.on.error: 'ask'` 則改為詢問；警告 finding 只在 `gate.on.warn: 'ask'` 時詢問。理由會列出最多十條 finding 及其 rule id 與行號。當大小達 `gate.draftBackup.minBytes`（預設 `1500`）以上的 `write` 被拒且非敏感檔名（`.env`、`*secret*`、`*.key`、`*.pem`、SSH 金鑰）時，插件會把草稿以 `0600` 權限暫存於系統暫存目錄 `gate.draftBackup.ttlMs`（預設 `300000`，5 分鐘）並回傳 `draft_id`；模型只需呼叫 `format_gate({ draft_id, edits })` 局部修補錯誤行，無須重新生成整份檔案。

pre-execute 決策不能改寫參數（已記錄輸入的契約），因此工具呼叫路徑不做格式化；寫入時格式化屬寫入後路徑。

## 作用域解析

有效設定 = 預設值依序合併 agent 預設、模式、工作區覆蓋（後者優先）：

```ts
effectiveConfig = defaults < preset < mode < workspace
```

- `preset`：由 `ctx.agentPresets.presetForSession(session)` 取得 session 的 agent 預設名稱；服務不存在時此軸不生效。
- `mode`：`plan` 或 `execute`，按 session 從 `plan/mode` session 事件追蹤；未知 session 視為 `execute`。
- `workspace`：包含檔案 git root（找不到 `.git` 時為其目錄）的最長 `scopes.workspaces[].root` 設定。

解析在每次工具呼叫與每個 listener 決策時執行，因此模式切換無需重新掛載即可生效。

## 設定

```yaml
enabled: true # master switch; changing it remounts the plugin
toolName: format_gate # changing it remounts the plugin
maxFileBytes: 1048576 # volatile
rules: { <ruleId>: off | warn | error }
formats:
  - { id: toml, extensions: [toml], parser: toml, gateRules: [parse, trailing-newline] }
format:
  enabled: true # auto-format master switch
  printWidth: 80
  tabWidth: 2
  plugins: [] # prettier plugins, usually !!js(import(...))
  exclude: [] # glob patterns skipped by post-write auto-formatting
gate:
  onToolCalls: false # mount the pre-execute gate
  formatOnWrite: true # mount the post-write formatter (default)
  formatOnEdit: range # range | file | off
  formatTiming: on-write # on-write | on-turn-end
  draftBackup: { enabled: true, ttlMs: 300000, minBytes: 1500 }
  tools: [write, edit]
  on: { error: deny, warn: ignore }
scopes:
  presets: [{ name: creator, config: { gate: { formatOnWrite: true } } }]
  modes: [{ mode: plan, config: { gate: { onToolCalls: false } } }]
  workspaces: [{ root: C:/work/site, config: { rules: { md-crlf: error } } }]
```

只有根層欄位由 loader schema 驗證；作用域 `config` 物件逐欄位合併，未知鍵會被忽略。根層欄位拼錯會被 schema 拒絕。

### 設定表單

`maxFileBytes`、`rules`、`format`、`gate`、`scopes` 宣告為 `.volatile()`，因此 Web 設定頁會為它們渲染 `format-gate` 表單，每次儲存都會在下一次工具呼叫或 listener 決策時讀取，無需重新掛載。`enabled`、`toolName`、`formats` 仍屬掛載時欄位：請在 profile patch 修改（HMR 會重新掛載插件）。

## 回合摘要卡片

客戶端定義（`kind: 'formatGate'`）會匹配 `turn/start`、每個 `tool/result`，以及每個 metadata 帶 `gate: 'format-gate'` 的 `tool/ptc-dispatch`；PTC 派發事件沿用其父呼叫所屬回合，按路徑折疊該輪的檔案，並發佈 turn 範圍資料。插件註冊一個 `conversation.chat.turnTail` 項目，聊天介面因此會在該輪最後一則 assistant 回覆下方顯示精簡摘要；沒有格式化活動的回合不會顯示任何內容。摘要只取自已持久化結果，不新增 session 事件；聊天服務不存在時會跳過註冊。

## Web 卡片

套件宣告 `dsh.client`（`platform: 'web'`）並匯出 `./client`。瀏覽器部分為 `format_gate` wire name 註冊 keyed 的 `tool.call.toolview` 項目，因此 Web 列會取代通用後備顯示。

卡片資料來自兩處：呼叫參數（尚無結果時的 `paths`）與已持久化的 `presentationMeta`，後者包含 `ok`，以及每檔的 `path`、`language`、`status`、`errors`、`warnings`、`formatted`、`changed`，最多 20 個 finding（`rule`、`severity`、`line`、`message`）。metadata 缺失或格式錯誤時，回退到渲染後的結果文字。

bundle 以 client-module factory 形式建置：`window.__ModuleLoader__.load({ id: 'dsh-format-gate', factory: (require) => … })`。factory 於 materialization 時執行，經 shell 提供的 `require` 取得 React，並匯出 `name`、`inject`、`apply`；契約任何一半缺失都會令建置失敗。

## 不使用 shell

工具、閘門與寫入後格式化器全部在程序內執行：`node:fs`（工具遵循 `exec.signal`）、Prettier 與 `yaml` 套件。不使用 `ctx.shell`、`ctx.subprocess` 或子程序。呼叫者無需 shell 即可檢查或格式化檔案。

## 失敗行為

| 情況                                      | 結果                                                          |
| ----------------------------------------- | ------------------------------------------------------------- |
| 檔案缺失或不可讀                          | `missing`／`unreadable` 狀態並附 error finding；呼叫繼續      |
| 檔案超過 `maxFileBytes`                   | `too-large` 狀態並附 warn finding；不讀取內容                 |
| 副檔名沒有 adapter                        | `unsupported-format` 狀態並附 warn finding                    |
| adapter 無格式化器且 `format: true`       | `formatter-unsupported` 警告；檔案不變                        |
| `format.enabled: false` 且 `format: true` | `formatting-disabled` 警告；檔案不變                          |
| adapter 閘門拋出例外                      | `gate-failed` error finding；呼叫繼續                         |
| adapter 格式化器拋出例外                  | `format-failed` error finding 並附格式化器訊息；檔案不變      |
| 改寫失敗                                  | `format-write-failed` error finding；`ok: false`              |
| 寫入後改寫失敗                            | 保留原工具結果；提示說明寫回失敗                              |
| 重複的副檔名宣告                          | 註冊時拋出（`registerAdapter`），或插件載入失敗（內建／設定） |

## 相容性

`engines.dsh: ">=0.2.2-0 <0.4.0"`；peer 依賴 `@deepseek-ai/cordis`、`@deepseek-ai/dsh-tools`、`@deepseek-ai/dsh-llm`。
