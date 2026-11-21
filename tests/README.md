# 測試資料

`node tests/epub-limits.cjs`：以合成檔案大小驗證兩個 EPUB 工作區的 1 GB 上傳／2 GB 解壓邊界，確認超過舊 250 MB 的檔案能進入 ZIP 讀取；不配置大型檔案記憶體，不代表實際大書已完成轉換。

本目錄只保留 `sample.epub`，供人工快速檢查 EPUB 匯入與基本轉檔流程。它是小型手工樣本，包含兩個 XHTML 章節、一張封面 JPEG 與一張 PNG 內文圖片；沒有導覽目錄或 NCX，可用來檢查從章節標題建立書籤的備援流程。它不是自動化測試套件。

## 使用方式

在網站選取 `sample.epub`，確認章節順序、封面與內文圖片、PDF 文字可搜尋，以及章節書籤是否出現。其他功能可依 README 的「測試資料與手動檢查」清單，以適當的本機文件驗證。

## 維護原則

- 只加入能重現功能或回歸問題的小型測試素材，並確認素材可合法散布。
- 大型 EPUB／PDF、個人書籍、轉換輸出、截圖、日誌與暫存檔留在 repository 外。
- 若測試素材不再對應現有功能，先確認沒有文件或人工驗證流程依賴它，再移除或替換。

## PDF 中繼資料局部測試

`node tests/metadata.cjs`：使用 bundled qpdf WASM 驗證 EPUB PDF writer 的六欄與空值、最佳化保留／修改／清空、缺少 Info、文件 XMP 移除及加密輸出的屬性。只產生記憶體內合成單頁 PDF，不使用實際書籍。

## PDF 整頁轉圖局部測試

以本機 HTTP 伺服器開啟 `tests/pdf-rasterization.html`，頁面應顯示 PASS。使用記憶體內合成的原生文字與圖片頁，驗證 Flate／JPEG、旋轉與裁切後尺寸、像素、六欄中的標題與作者保留、一般模式保留文字、DPI 驗證，以及開始前／轉圖中的取消。

## 可編輯浮水印局部測試

`node tests/editable-watermark.cjs`：使用隨附字型模擬上傳，驗證中文／英文、字型嵌入、XML 跳脫、頁面浮水印標記、首頁排除、繼承資源及命名衝突、文件屬性與加密；不啟動 PDF-XChange。

以本機 HTTP 開啟 `tests/editable-watermark.html`：在真正的瀏覽器載入內建中文字型、產生可編輯文字浮水印，以 PDF.js 讀回中英文並繪製頁面，應顯示 PASS。這是簡易驗證，不代表 PDF-XChange 完整編修流程已驗證。

## 浮水印輸出模式局部測試

本機 HTTP 開啟 `tests/security-finishing.html`：透過 iframe 的實際浮水印 UI，處理記憶體內兩頁 PDF，驗證合併圖層模式移除新增浮水印文字／設定且保留原生文字、首頁排除、先加浮水印後整頁轉圖、先轉圖後保留可編修的中文浮水印、轉圖後加密、六欄中繼資料中的標題／作者、單獨轉圖與 JPEG、旋轉來源頁及轉圖取消。應顯示 PASS；不啟動 PDF-XChange。
