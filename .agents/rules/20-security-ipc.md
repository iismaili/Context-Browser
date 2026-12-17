---
trigger: model_decision
description: "Electron, IPC, preload, WebContentsView, güvenlik ve kişisel veri"
---
# 20-security-ipc
docs/IPC_CONTRACTS.md ve docs/SECURITY_PRIVACY.md. Yalnız allowlist metot, schema doğrulama, sender/frame/origin kontrolü main'de; sırları renderer'da saklama. Remote view ayrı sandbox; nodeIntegration:false, contextIsolation:true; uzaktaki sayfaya bridge yok. Sert CSP, izin/popup/download politikası, URL doğrulaması, sırlardan arınmış hata. Sertifika hatası bypass ve webSecurity:false yasak. Renderer page DOM veya ağ üzerinden yetki genişletmez.
