# 路線圖

[English](ROADMAP.md) | 中文

尚未發佈的計劃項目。每項列出它會改變的已發佈狀態，以及驗收檢查。

## 自訂格式編輯器

狀態：**已隱藏**。設定頁不再渲染自訂格式卡片；設定檔層級的 `formats` 仍會經 runtime 同步建立 adapter。

隱藏原因：

- 編輯器接受任何 parser 名稱，拼錯或需要 prettier 插件的 parser 只會在下一次呼叫以 `parse` finding 或 `format-failed` 報告失敗。
- 重複的副檔名在 runtime 由 registry 拒絕，而非在編輯時。
- 儲存前無法用樣本檔案驗證已宣告的格式。

重新啟用條件：

1. parser 名稱對照 prettier 回報的 parser 驗證，包括 `format.plugins`。
2. 與內建格式及項目之間重複的副檔名在寫入前拒絕。
3. 卡片提供檢查動作：以已宣告格式檢查一個樣本路徑並顯示 finding。
4. 測試覆蓋無效 parser、重複副檔名，以及成功 round trip。

## 插件共用與發佈

狀態：僅限 repo。未發佈至 npm。

- 以填妥的 `repository`、`homepage`、`keywords` 發佈 `dsh-format-gate`。
- 首次發佈前，對照穩定的 DSH 版本確認 `engines.dsh` 範圍。
- 新增 Plugin Market index 條目（format 1 JSON），並以 `@deepseek-ai/dsh-plugin-market-index` 驗證。
