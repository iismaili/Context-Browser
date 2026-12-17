---
trigger: model_decision
description: "Cytoscape, grafik, büyük veri, geçmiş ağacı ve performans"
---
# 40-graph-performance
docs/GRAPH_ENGINE.md ve docs/PERFORMANCE.md. Bir mount bir cy instance, batch diff, layout sadece gerektiğinde, listeners/layout/raf cleanup. Sürükleme sonu kalıcı kayıt, tek ve çift tıklama ayrımı; iki arama yok. 50 düğüm 60 FPS hedefi gerçek paketli build'de ölç. Büyük geçmiş lazy/virtual; WebGL yalnız destek ve benchmark ile, fallback Canvas/list. UI thread'de uzun senkron iş yok.
