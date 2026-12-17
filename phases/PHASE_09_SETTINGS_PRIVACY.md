# P09 — Ayarlar, tema ve yerel veri yönetimi
**Dönem:** Hafta 9–11  | **Bağımlılık:** P02, P07; provider/key store/DB ready  | **İzlenebilirlik:** FR11–12, UC07
**Oku:** docs/SECURITY_PRIVACY.md, docs/IPC_CONTRACTS.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** Settings/Privacy/Theme, provider/key form, data export/delete UI ve güvenlik kanıtı.

## TODO
- [ ] P09-01 — Settings navigation: Brave/SearXNG/SerpApi, cloud LLM/Ollama/TF-IDF, daily cap and status; real supported options only, disabled reason.
- [ ] P09-02 — API key input masked, ephemeral, set/remove through allowlist; never read actual secret. Connection test explicit with cost/latency status; no fake OK; store unavailable error.
- [ ] P09-03 — Theme light/dark/system, 150% scale, reduced motion and accessibility preferences; persist safe preferences in core incl reboot and error.
- [ ] P09-04 — Privacy screen explains query and 20 title/snippet send, local vs provider; zero telemetry by design; user consent before cloud providers, no automatic enable.
- [ ] P09-05 — Cache state freshness (24h) from core and clear cache, JSON export maps, delete local data scopes and confirmation (map/history/cache/keys/site data if supported); main native dialogue.
- [ ] P09-06 — Error states: rate limit, quota, connection blocked, cancelled export, partial deletion, no active keys; retry and clear outcome. No secret logs/payloads/export.
- [ ] P09-07 — Role bindings standard/researcher/lab_admin as agreed, main authoritative rights; no hidden UI pretending authorization.
- [ ] P09-08 — Tests: key never echoes, token in renderer logs/storage search, theme restart, quota/fallback, export and destructive cancel/confirm, native overlap.

## Kabul / geçiş kapısı
- [ ] P09-G1: Settings reflect real capabilities and secure ack; export/delete verified with core; secrets never read back.
- [ ] P09-G2: No cloud without explained consent, theme/accessibility persists, user understands limits.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_09_SETTINGS_PRIVACY.md dosyalarını oku. Sadece ilk açık P09 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
