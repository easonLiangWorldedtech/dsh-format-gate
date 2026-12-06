# AGENTS.md

[English](AGENTS.md) | 中文

本檔為編輯此 repo 的 agent 工作約定。插件契約見 [SPEC.zh.md](SPEC.zh.md)；本檔說明如何安全地修改程式碼。

## 指令

```sh
npm ci                 # install the lockfile exactly
npm run build          # tsc -> lib/, then the client bundle
npm test               # pretest gates, then vitest
npm run typecheck      # host and test programs

npm run visual         # previews in docs/assets must match the components
npm run preview:update # regenerate previews and PNG screenshots
npm run style:check    # colours and fonts must come from DSH tokens
npm run build:fresh    # lib/ must be newer than src/
npm run docs:check     # English/Chinese pairs must stay aligned
```

`pretest` 會在測試套件前依序執行 `visual`、`style:check`、`build:fresh`、`docs:check`，因此任何閘門失敗，`npm test` 都會失敗。

## 程式碼地圖

| 路徑                  | 角色                                                                |
| --------------------- | ------------------------------------------------------------------- |
| `src/index.ts`        | 插件入口：`name`、`inject`、`Config`、`apply`。                     |
| `src/config.ts`       | Schemastery schema、預設值、`fieldValue` 即時讀取、快照。           |
| `src/runtime.ts`      | Adapter registry、模式與 agent 預設追蹤、作用域解析、adapter 同步。 |
| `src/rules.ts`        | Markdown／YAML 規則、`FindingCollector`、通用 prettier 閘門。       |
| `src/shell.ts`        | 手寫 shell、PowerShell、批次檔語法掃描器。                          |
| `src/hidden-chars.ts` | BOM、零寬、雙向控制、控制字元、不換行空格檢查。                     |
| `src/gate-tool.ts`    | `format_gate` 工具：解析、閘門、格式化、狀態 finding。              |
| `src/tool-gate.ts`    | `tools/pre-execute` 閘門與 `tools/post-execute` 格式化器。          |
| `src/catalog.ts`      | 規則 id、分組、標籤、預設值，與 Web 表單共用。                      |
| `src/client.ts`       | 瀏覽器部分：工具卡片、設定頁、slot 註冊、locale 綁定。              |
| `src/locales.ts`      | 客戶端的 `en`、`zh`、`zh-HK` 文案。                                 |

## 規則

1. **不使用 shell，不啟動子程序。** 閘門與格式化全部經 `node:fs`、Prettier 與 `yaml` 套件在程序內完成；shell 掃描器為手寫實作。
2. **只用 token 著色。** 客戶端只可使用帶 fallback 的 `--dsw-` token；`npm run style:check` 會拒絕字面顏色、未知 token，以及繞過 `--dsw-font-*` 的字型堆疊。
3. **雙語文件。** `README`、`SPEC`、`ROADMAP`、`AGENTS` 均保留 `.zh.md` 對應版本，標題、圍欄、表格數量必須一致；`npm run docs:check` 負責執行。
4. **先建置再宣告通過。** `lib/` 由磁碟直接提供，過期建置會顯示舊介面；當 `src/` 較新時 `npm run build:fresh` 會失敗。
5. **註冊即 effect。** slot、工具與 listener 貢獻須經 `ctx.effect` 或註冊回傳的 disposer，確保解除時一併清理。
6. **Prettier 設定逐檔解析。** 格式化會讀取最近的 `.prettierrc`；不要把 repo 風格硬編碼進插件。
7. **volatile 欄位即時生效。** `maxFileBytes`、`rules`、`formats`、`format`、`gate`、`scopes` 可即時編輯，無需重新掛載；`enabled` 與 `toolName` 屬掛載時欄位。
8. **發佈流程。** 遞增 `version`、新增 `docs/releases/v<version>.md` 與結構對應的 `v<version>.zh.md`（標題與項目數一致）、執行 `npm run build && npm test`、commit、push，然後 `npm run release:body v<version>`，最後 `gh release create v<version> --notes-file tmp/release-notes/v<version>.md`（中文在前、英文在後）。

## 完成定義

- 最後一次修改後，本機 `npm run build` 與 `npm test` 均通過。
- 行為改動會更新對應測試；契約有變時同步更新 SPEC。
- 介面改動以 `npm run preview:update` 重新產生 `docs/assets`，並保持 token 閘門通過。
- 為即將標記的版本準備好 release notes。
