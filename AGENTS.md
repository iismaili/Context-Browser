# Context Browser — Agent çalışma sözleşmesi
- Önce TODO.md ve yalnızca aktif phases/PHASE_XX dosyasını oku; gerekli dokümana koşullu git. Tüm repo taraması/paket yükleme yok.
- Yusuf: renderer UI/UX, Cytoscape, frontend testleri. Main/preload, DB, API, LLM ve paketleme ekip arayüzleridir; sözleşme değişimini onaylat.
- Önce mevcut repo, branch, lockfile, scripts ve tipleri incele. Var olan kodu gereksiz değiştirme. Gerçek bağımlılık seçimini ekipçe yap.
- Her seferinde tek görev; önce kısa plan, sonra küçük diff, ilgili test, sonuç. Başarısız test/ölçüm gizlenmez; DONE yalnız kanıtla.
- TypeScript strict; unsafe any, @ts-ignore, secrets, raw HTML, doğrudan renderer Node/IPC yok. Kişisel veriler/telemetri varsayılan kapalı.
- Güvenlik, veri kaybı, belirgin erişilebilirlik regresyonu ve kritik test hataları release blocker. Güvenlik kontrolünü performans uğruna kaldırma.
- Yeni dependency, sözleşme değişimi, veri silme, ağ/masraf ve kapsam dışı değişiklikler için onay gerekir.
- Her faz sonunda templates/PHASE_REPORT.md ile kayıt üret, TODO ilerlemesini güncelle, PR açmaya hazır hale getir; sonraki faza otomatik geçme. Gerçek takım incelemesi olmadıkça onay var sayma.
