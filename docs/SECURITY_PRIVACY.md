# Güvenlik, gizlilik ve sorumluluk sınırı
## Güven modeli
Local app chrome güvenilir kod; dış sayfalar, LLM çıktı, search snippets, SEO metadata, import/IPC payload güvenilmez. Renderer'dan filesystem, OS, DB, provider, key erişimi yok. UI doğrulama UX, main doğrulama gerçek sınır. Native content uygulama chrome alanına giremez.
| Tehdit | Kontrol | Kabul kanıtı |
|---|---|---|
| XSS/script injection | React text; raw HTML/eval yok; kaynak güvenilmeyen metin, JSON parse sınırı, varsa sanitize ve Trusted Types uyumu ölç | script/event/HTML fixture inert |
| Remote page -> privileged IPC | sandbox true, nodeIntegration false, contextIsolation true, webSecurity true, isolated remote partition; remote preload bridge yok; main trusted sender/frame/origin, sabit channel + schema | kötü sayfadan IPC/Node erişimi yok |
| Navigation / popup / download abuse | HTTP(S) schema, URL username/password reddi; javascript/file/data/custom blocked; redirects ve windowOpen handler; native download policy/permissions | malicious scheme, iframe, popup, permission test |
| Auth/secret leakage | BYOK safeStorage core, weak Linux storage halinde fail closed; secret ephemeral field, no console/analytics/crash; renderer cache no secret | bundle/log/IPC/export grep, secret roundtrip yok |
| Privacy | yerel SQLite; zero telemetry; açık onay ve veri gönderim özeti; only query + bounded title/snippet model verisi, TF-IDF offline fallback; üçüncü taraf site network ayrı | test adapter audit ve offline test |
| Data loss | atomic core save/delete, revision, explicit delete scopes, undo if supported; export path native dialog | cancel, error, conflict ve restore test |
| Dependency/supply chain | pinned lockfile, team supported versions, audit, licenses/SBOM önerisi, remediation | güvenlik tarama kanıtı; exploitability review |
| Resource DoS | IPC length/count/rate limits, bounded worker tasks, cancellation, lazy view, timeouts | long inputs, huge history, spam click fixture |
| SEO snapshot leak | explicit public page confirmation, no forms/cookies/body full text, nav-bound limited fields; no side crawl/cloud | P13 tests incl navigation race, private input |
## Renderer ve ortak main check
- CSP app için default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none' (HTTP header destekliyse), connect-src only explicit allowed app endpoints (ideal none production), inline/eval yok. Stil/görsel/worker istisnası minimum ve gerekçeli; prod HMR CSP'si değil. Remote site CSP'sini silme veya bypass etme. Test gerçek packaged app.
- Remote webContents site session permissions deny by default; explicit allowed permission per origin + user choice; certificate-error override yok; popup policy ve navigation URL doğrulama her redirectte; unapproved external-open engelle. App shell navigation locked. Chrome address real site origin; güvenli görünümlü sahte lock icon yok; güvenlik durumunu main'den al.
- Native auth prompt, JS dialog, file upload/download, external protocol ve incognito support ekip kararı; destek yoksa güvenli deny, UX bildirimi. URL IDN/punycode farkını kullanıcıya yanıltmadan göster, scheme/host tam.
- Key alırken UI mask/clear; clipboard otomatik yazma yok; log redact. Güvenli olmayan OS store'da kaydetme yok. Secrets dev .env commit yok; örnek yer tutucu, scanner CI. Sentry/analytics gibi telemetri varsayılan yok.
- Delete: map/history/cache ayrı kapsam; site storage (cookies/cache/session), keys ve SEO raporu ayrı seçimler; raporun tüm yerel kayıt silme beklentisini kapsamda açıkça belirt. Core tamamlanmayı raporlar; WAL/backups/files ve OS key store etkisini ekip doğrular; adli düzey silinme garantisi yok. Export öncesi hassas içerik uyarısı, secrets yok, cancelled güvenle dön.
- Erişim rolü varsa UI gizlemesi güvenlik değil, main authorization. Profil rolü yerel; harici hesap ekleme yok.
- Proje raporu KVKK/GDPR ilkelerini hedefler; burada teknik privacy-by-design tedbirleri var, yasal uygunluk sertifikası veya kesin uyum iddiası değil. Pilot gerçek tarama verisi yerine anonim görev verisi ve açık katılım onayı.
