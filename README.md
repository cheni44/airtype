# AirType v0.2 — 無紙相機鍵盤 PoC

## 目標
使用 iPhone 相機及空桌面，模擬實體 QWERTY 鍵盤。不依賴印刷鍵盤、標記或雲端推論。這是實驗性原型，不是已驗證的高效輸入法。

## 部署
- GitHub Pages 測試站為 [AirType](https://cheni44.github.io/airtype/)。發布來源是 `main` 分支根目錄。
- Mac 初步測試：在資料夾執行 `python3 -m http.server 8000`，在 Mac 瀏覽器開 `http://localhost:8000`。iPhone 直接連 Mac 的 HTTP 區網 IP 通常無法取得相機權限，請使用 HTTPS 網站。
- 首次載入需可連線 jsDelivr 和 Google Storage。此版本沒有 service worker，不保證離線使用。

## 操作

1. 固定手機，讓雙手與空桌面完整入鏡。開啟網頁並允許相機權限，必要時按「啟動相機」。預覽會顯示手指與虛擬鍵盤；需要切換鏡像或相機時，開啟「設定」。
2. 按「校正」。在想像的 QWERTY 鍵位逐字敲 `This is a book`。畫面每次提示一個字元與用指。大寫 T 直接敲 T，空格用拇指。每次敲完抬起手指，等下一字出現。
3. 完成後檢查虛擬鍵盤疊圖，按「開始辨識」。若移動相機，請重新校正。可在設定中調整列距倍率及敲擊閾值。
4. 使用相機或直接在文字框編輯，再複製、分享或下載文字。

## 演算法

- 使用 MediaPipe Tasks Vision 0.10.21 與 Hand Landmarker float16 v1。GPU 初始化失敗時使用 CPU。
- 校正期間逐鍵記錄回彈前的峰值指尖位置。以各字母位置的平均值擬合 QWERTY 到相機平面的仿射投影。空格只用來練習拇指，不納入幾何擬合；列距倍率以擬合結果為基準。
- 依左右腕的位置維持手部識別。敲擊辨識使用指尖相對深度、關節彎曲及平面投影的變化，偵測回彈後才送出按鍵。
- 設定內可匯出診斷 JSON，其中包含校正參數、敲擊事件及至多 15,000 條特徵分數。敲擊事件可能包含使用者輸入的文字。

## 測試建議（尚未實機驗證）
- 先測單指 F/J 各 20 次，記錄正確、漏判、額外誤判及錯鍵。
- 然後測 `asdf jkl;`、`the quick brown fox jumps over the lazy dog`。用輸入結果計算字元錯誤率與 WPM。
- 至少比較 30°、45°、60° 俯角、不同照明及桌面震動。確認手機前景 FPS、延遲、發熱和耗電。
- 下一版優先建立個人化敲擊訓練、明確的觸碰/懸空分類模型、動態校正、注音解碼，再考慮 PWA 離線資產快取。

## 隱私
相機影像在瀏覽器中處理，程式沒有上傳影像或文字的請求。外部 CDN 仍會收到模型及程式資產下載請求。分享和複製由使用者觸發；系統剪貼簿及接收 App 有自己的資料政策。正式產品宜將模型、JS、WASM 全部自託管及做完整資安稽核。

## 參考
- https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js
- https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText
- https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share
