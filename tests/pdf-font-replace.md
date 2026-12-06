# PDF 字型替換試用版驗證

以靜態 HTTP 伺服器開啟 `tests/pdf-font-replace.html`，結果應顯示 PASS。
伺服器必須把 `.mjs` 傳送為 JavaScript MIME 類型。

驗證範圍：ToUnicode 的 bfchar、bfrange 與陣列解析、不支援編碼拒絕、缺字阻擋、qpdf 分析與匯出、實際字形改變、中文文字擷取、原始座標與文件屬性保留。

介面流程：選擇「PDF 字型替換」，上傳 PDF，分析字型，選擇來源字型，上傳 TTF，產生 PDF，預覽後下載。可使用現有的自動／淺色／深色外觀。

支援 Identity-H Type0、Type1 與 TrueType 單位元組字型。缺少 ToUnicode 的 Adobe CNS1／GB1／Japan1／Korea1 字元集由本機 PDF.js CMap 還原。PDF.js 以字型物件 ref 回報實際使用字元，不依名稱合併；只檢查實際使用字元，未使用字型略過。Type1 轉為單位元組 CMap 的 Type0，保留內容流與字寬，維持 Tw 空白與 TJ 位移。ToUnicode 以原 Unicode 字串重建；ff、fi、fl、ffi、ffl 要求新字型具對應連字字形。

直排新增支援有 ToUnicode 的 Identity-V Type0 字型，保留原始 DW2／W2、W／DW 與 Identity-V；每個直排目標字型使用獨立描述物件，避免閱讀器快取合併不同垂直度量。新 TTF 以繁中／預設 script language 的 vrt2（優先）或 vert SingleSubst／Extension 選擇直排字形，並遵守 GDEF IgnoreMarks 等基本篩選；無對應時只使用字型已有的 Unicode 垂直呈現字形。缺少可靠標點字形時依模式保留原字型／字元或停止，不默默套用橫排標點。複雜情境式 lookup、MarkFilteringSet、可變 FeatureVariations 暫不支援。

v1.7.20 同時允許 Adobe CNS1／GB1／Japan1／Korea1 的 Identity-V 由本機 CMap 補回對應，不再要求一定有 ToUnicode。仍不支援同時缺少 ToUnicode 及可靠字元集資訊的直排、掃描或無文字對應的輪廓、缺少可靠對應的 Adobe Identity、自訂複雜 CMap，以及增補平面字形。文字流與原始寬度設定保持原樣，不進行重排，新字型字形可能擠字。加密輸入仍使用原密碼開啟輸出；簽章文件拒絕處理。

Type3 有 ToUnicode、有效字寬與軸向 FontMatrix 時可以選取；實際替換僅限 d1 單色字形，並逐碼核對 ToUnicode，無法確認者保留原樣。保留外層 Type3 字型、Widths、Encoding 與 FontMatrix，只更新已驗證字形的 CharProcs；以共用的嵌入 Unicode TTF 畫出新字形，保留初始 per-glyph GS（例如透明度），負向 Y 矩陣在字形內補正。字形邊界取新 TTF 的 glyf／loca／head，避免過大的字框；不修改頁面 Tf、Tc、Tw、Tz 或 TJ，因此原始 Type3 字距計算不變。缺表、d0、複雜矩陣或不一致字寬依模式保留／停止。

額外開啟 `tests/pdf-font-encodings.html` 驗證 Type1、Differences、字型物件辨識、缺少 ToUnicode 的 CNS1、Tw/TJ 位置、搜尋文字與渲染。PDF.js 的兩處 opt-in 擴充記錄於 `vendor/pdfjs/STUDIO-PATCH.md`。

缺字處理提供「停止」或「保留有缺字的整個原字型，其餘繼續」。保留模式不修改該字型物件，回報名稱、物件 ref 與原因；若全部保留，會明確告知沒有可替換字型，避免宣稱成功。`tests/pdf-font-encodings.html` 同時驗證混合替換、保留字形像素與嚴格模式。

「只替換常用字元」另外支援同段文字逐字保留：ASCII 可列印字元（0–9、A–Z/a–z、一般符號）、CJK 基本漢字／擴充 A、CJK／全形標點及常用引號、破折號、刪節號。連字、emoji、私用區、其他特殊字元與新字型缺字均保留原字型。此模式保持來源字型物件，另加目標字型，依來源碼分段切換 Tf；保留原文字碼、Tw/Tc、TJ 數字、換行、矩陣與來源字寬。支援分段 Contents、Form、Pattern、SMask 與註解外觀資源；inline image 與實際循環資源會保守停止。以 `node tests/pdf-font-content.mjs` 執行局部解析／資源測試。

實際樣本：經貿透視雙周刊第 707 期，123 頁，986 個來源字型物件，其中 916 個可選（405 個 Type1、511 個 CJK）；61 個缺少可靠對應、9 個直排仍停用。全文件字元分析已通過；使用內建 reading-ming.ttf 替換全部時會正確阻擋其缺少的 U+FB03 連字。尚未驗證其他 PDF 編輯器。

實際樣本選取 `58 0 R`（Type1）及 `73 0 R`（缺少 ToUnicode 的 CNS1）替換後，qpdf 結構檢查、下載及第 1 頁比較預覽通過；輸出仍為 123 頁，第 1、5、61、123 頁的非空文字、座標與字寬比較一致。未聲稱整份 916 字型已成功替換。

常用字元模式實檔測試：916 個可支援來源字型中，912 個有可替換的常用字元；71 筆來源碼對應保留原字型，4 個字型全數保留。整份輸出通過 qpdf 檢查與下載，頁數維持 123 頁；逐頁比對非空白文字全部一致。PDF.js 在 60 頁的字型分段處有擷取空白差異，不能宣稱逐字串完全相同；其他閱讀器的搜尋／擷取空白亦可能不同。合成檔已驗證混合段落的特殊字形像素不變，以及原始 Tw／TJ 字距保留。

直排驗證：`node tests/pdf-font-vertical.mjs` 檢查 GSUB 格式、繁中 script 選擇、GDEF、直排呈現字形 fallback 與不安全資料拒絕。開啟 `tests/pdf-font-vertical.html` 檢查四頁合成檔的 Identity-V／ToUnicode 支援判定、DW2、W2 陣列與範圍寫法、預設垂直度量、TJ/Tc/Tz、標點方向、文字擷取及兩種模式的像素一致性。包含缺少直排字形與私用字元逐字保留測試。`dev-artifacts/font-analysis/vertical-demo.pdf` 為同一個合成測試檔；實際有 ToUnicode 的直排文件仍待驗證，v1.7.20 另以三份 TNML 雜誌驗證缺表但有標準 Adobe CJK 資訊的直排。

Type3／標準 CJK 直排：`node tests/pdf-font-type3.mjs` 與 `tests/pdf-font-cjk-type3.html` 檢查明確對應、負 Y 矩陣、寬度、透明度、未知字元保留，以及原／新字形相同時的像素一致性。`node tests/qpdf-repeated-calls.mjs` 驗證 WASM 重複呼叫與堆疊釋放；內容流擷取分批進行。第三方執行器的局部修正記錄於 `vendor/qpdf/STUDIO-PATCH.md`。

v1.7.20 三份 TNML 實測僅選取這次新增的候選，使用內建 reading-ming.ttf 與常用字元模式：今周刊新增 457 個候選，替換 444 個（含 114 個 Type3）、保留 5 個、8 個未使用／未引用；商業周刊新增 251 個候選，替換 249 個、保留 2 個；鏡週刊新增 95 個候選，替換 95 個。三份共 437 頁，輸出頁數一致，逐頁非空白文字皆一致；仍有字型分段造成的擷取空白差異。今周刊 Type3 位於第 95 頁，32 個可比對文字錨點均維持位置，並完成頁面渲染。詳細結果：`dev-artifacts/font-analysis/tnml-v1.7.20-validation.json`。原始三份檔案未改動。

v1.7.21「從同份 PDF 補回對應」自動在分析階段執行，沒有本機字型庫。第一版限定缺少 ToUnicode 的 Type0 Identity-H／Identity-V：內嵌字型串流解碼後的 SHA-256、FontFile3 subtype、CIDFont subtype、Registry／Ordering 與 CIDToGIDMap 必須相同，才借用其他物件的 ToUnicode。相同物件 ref 或不同 ref 但完全相同內容均可；不根據名稱、子集前綴或輪廓相似度猜字。不支援 WebCrypto 的 HTTP 來源僅允許相同物件 ref。任一同組來源表衝突或無法嚴格解析，整組不補回；既有 Adobe CJK 支援不受補回影響。補回結果會在來源清單顯示來源 ref，替換以已證實的 Unicode 覆蓋 PDF.js 猜測並保留原字寬；未涵蓋的使用碼在常用字元模式保留，在整字型模式依設定保留整個字型或停止。

局部測試：`node tests/pdf-font-recovery.mjs` 與 `node tests/pdf-font-recovery-worker.mjs`。後者使用正式 worker 邏輯與 qpdf WASM，驗證不同串流但相同資料、來源 Unicode 優先、未對應碼保留、嚴格模式停止與輸出結構檢查；不包含視覺渲染驗證。`node tests/pdf-font-recovery-worker.mjs --real` 重新分析三份 TNML：皆無符合這一版安全條件的額外字型，因此新增數皆為 0；報告為 `dev-artifacts/font-analysis/tnml-v1.7.21-recovery.json`，沒有轉換或修改原檔。

鏡週刊主要內文限制：重新逐頁統計原始文字運算子與實際使用的字型，129 頁使用 NotoSansCJKtc-Light-Identity-H，120 頁以它的使用字元數最多。這些物件缺少 ToUnicode，CIDSystemInfo 為 Adobe／Identity，目前不能可靠替換；視覺上的直排不代表使用 Identity-V。例：PDF 第 20 頁主要字型為 1262 0 R（NotoSansCJKtc-Light，838 字）；第 25 頁主要字型則為 1550 0 R（DFHeiStd-W3、Identity-V、CNS1，701 字），屬可支援範圍。先前 95 個新增替換物件與非空白文字比對，只證明候選物件處理及文字保留，不能當成主要內文外觀已替換的證據。詳細原始字型使用統計：`dev-artifacts/font-analysis/mirror-body-fonts.json`；未修改或轉換原始 PDF。
