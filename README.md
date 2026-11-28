# AirType · 相機手勢輸入

[開啟 AirType](https://cheni44.github.io/airtype/)。手機與筆電使用同一個 HTTPS 頁面。

- **訓練**依序提示 A–Z。每個字母做一次自選的短促手指動作，再回到自然姿勢。若跟前面錄過的手勢太相近，換一個動作再試。
- **使用**以已錄下的手勢辨識並輸出英文字母。可以先訓練幾個字就試用，再回到訓練繼續。
- 手勢資料儲存在目前瀏覽器。手機和筆電需各自訓練一次，重新整理會保留已錄好的手勢。

相機影像只在瀏覽器處理。預覽顯示手部附近的影像。首次啟動會從 jsDelivr 與 Google Storage 載入 MediaPipe Tasks Vision 0.10.21 和 Hand Landmarker 模型。

以手掌方向和大小為基準記錄手指移動，用回位前的動作比對已訓練的樣本。鏡頭需要看得到手掌與手指。空中姿勢的辨識效果取決於取景角度和動作差異。

GitHub Pages 由 `main` 分支根目錄發布。本機可用 `python3 -m http.server 8000`，再開啟 `http://localhost:8000`。
