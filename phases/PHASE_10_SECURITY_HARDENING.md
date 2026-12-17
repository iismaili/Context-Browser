# P10 — Frontend ve Electron güvenlik denetimi
**Dönem:** Hafta 11–12  | **Bağımlılık:** P06–P09  | **İzlenebilirlik:** NFR-SEC01–04
**Oku:** docs/SECURITY_PRIVACY.md, docs/IPC_CONTRACTS.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** Threat model, runtime flag/sender/CSP kanıtı, dependency audit ve düzeltme/regresyon raporu.

## TODO
- [ ] P10-01 — Threat model and data flow refresh: trusted app vs remote site, IPC, key, DB; review new surface and role boundaries.
- [ ] P10-02 — Inspect actual packaged security flags, trusted origin/sender/frame/channel allowlist, schema/rate/size limits and events cleanup; malicious sender and cross-origin tests.
- [ ] P10-03 — Review navigation scheme, redirects, popup, external open, downloads/permission decisions; certificate failure hard-stop, no webSecurity bypass.
- [ ] P10-04 — CSP production including no unsafe-eval, minimal allowlist, no production HMR; test injected HTML/script/event and malicious title/snippet.
- [ ] P10-05 — Secret scan dist/source/log/crash exports; safeStorage fail-closed if weak OS mode; check privacy config no telemetry and bounded data flow.
- [ ] P10-06 — Dependency audit and Electron security patch review, lockfile integrity, licenses/SBOM as available; triage actual exploitable high/critical, no ignored critical.
- [ ] P10-07 — Attack simulation safe fixtures only (no public target): malformed DTO, oversized labels, spam click, invalid nav or unauthorized snapshot; test app shell stays usable.
- [ ] P10-08 — Review security findings with İsmail/Muharrem; fix/retest, documented residual risk and release blockers.

## Kabul / geçiş kapısı
- [ ] P10-G1: No known unremediated critical/high exploitable findings; actual runtime proof and negative cases pass.
- [ ] P10-G2: All core protections verified or BLOCKED; no safety claims from test-only renderer.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_10_SECURITY_HARDENING.md dosyalarını oku. Sadece ilk açık P10 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
