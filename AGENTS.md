# Agent Instructions — Context Browser

## 1. Görev sınırı
- Yalnızca `phases/phase-01-foundation/` kapsamındaki Aşama 1 işlerini yap.
- Ürün fikrinin sonraki parçalarını (not/bağlam sistemi, indeksleme, semantik arama, RAG, AI, hesap, bulut senkronizasyonu vb.) uygulama veya altyapısını erkenden kurma.
- Belirsizlikte varsayım üretmek yerine ilgili TODO'yu `BLOCKED` olarak işaretle ve tek, net soru sor.
- Var olan mimariyi veya API sözleşmesini değiştirmeden önce etkisini incele ve gerekçesini yaz.

## 2. Çalışma yöntemi
- Önce ilgili `README.md`, bu dosya ve aktif faz TODO dosyasını oku.
- Her görevden önce mevcut kodu incele; gereksiz dosya/bağımlılık üretme.
- Küçük, odaklı değişiklikler yap. Bir görev = bir mantıksal değişiklik.
- İşe başlamadan kısa plan çıkar; tamamlayınca testleri çalıştır ve sonucu raporla.
- İlgisiz refactor, toplu yeniden adlandırma veya kapsam genişletme yapma.
- Bir TODO'yu ancak kod, test ve dokümantasyon gereklilikleri tamamlanınca işaretle.
- Komutları, değişen dosyaları, test sonuçlarını ve kalan riskleri kısa biçimde bildir.
- Kullanıcı onayı olmadan paket yayınlama, GitHub'a push/merge yapma veya yıkıcı komut çalıştırma.

## 3. Token dostu çalışma
- Önce yalnızca görevle ilgili dosyaları oku; tüm depoyu tekrar tekrar özetleme.
- Büyük dosyaları komple basmak yerine ilgili fonksiyon/alanları incele.
- Planı ve raporu kısa tut; aynı bilgiyi farklı dosyalarda tekrarlama.
- Gereksiz açıklama, alternatif listesi ve bağımlılık ekleme.
- Kod üretmeden önce mevcut bağımlılıkların yeterli olup olmadığını kontrol et.

## 4. Mimari ve güvenlik zorunlulukları
- Electron `main`, `preload` ve `renderer` süreçlerini ayrı sorumluluklarda tut.
- `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true` kullan; gerekçeli teknik zorunluluk yoksa gevşetme.
- Renderer'a `ipcRenderer`, `require`, Node API'leri veya genel amaçlı IPC köprüsü açma.
- `contextBridge` üzerinden yalnızca ihtiyaç duyulan, tipli ve doğrulanan fonksiyonları aç.
- `ipcMain.handle` tarafında argümanları doğrula; renderer girdisini güvenilir kabul etme.
- IPC kanallarını sabit allowlist ile sınırla. `send(channel, ...args)` gibi keyfi kanal API'si sunma.
- Navigasyon, yeni pencere ve indirme davranışlarını main tarafında denetle.
- Varsayılan olarak yalnızca `http:` ve `https:` URL'lerine izin ver; `javascript:`, `data:`, `file:`, `ftp:` ve bilinmeyen şemaları reddet. Yerel uygulama sayfaları için ayrı, açık allowlist uygula.
- URL'yi `new URL()` ile parse et; geçerli host ve protokol kontrolünden sonra gezin.
- `will-navigate`, `will-redirect`, `setWindowOpenHandler` ve gerektiğinde `webContents` navigasyon olaylarıyla beklenmeyen gezinme/yeni pencere açılışlarını engelle.
- `WebContentsView` için her sekmeye ayrı view/webContents bağla; sekme kimliklerini renderer'ın serbestçe seçmesine izin verme.
- View yaşam döngüsünü main süreçte yönet; kapatılan sekmenin view, webContents ve event listener kaynaklarını temizle.
- Remote içerik DOM'una uygulama ayrıcalığı taşıyan preload API'si enjekte etme. Uygulama arayüzü ile ziyaret edilen web sayfasını ayrı güven sınırlarında tut.
- CSP uygula; mümkünse uygulama arayüzünde harici script ve inline script kullanımını engelle.
- Hata mesajlarında hassas yerel yol, token veya sistem ayrıntısı sızdırma.
- Electron ve bağımlılık sürümlerini sabitle/lockfile kullan; bilinen güvenlik açıklarını kontrol et.

## 5. Kod kalitesi
- TypeScript kullan; `strict` açık olsun.
- IPC istek/yanıt tipleri ortak bir sözleşmede tanımlansın.
- UI bileşenleri sekme iş mantığını doğrudan yönetmesin; komutlar preload API'si üzerinden gitsin.
- Hata durumları açıkça ele alınsın; boş `catch` kullanma.
- Loglarda ziyaret edilen URL dışında hassas veri tutma; mümkünse URL sorgu parametrelerini loglama.
- Format, lint, typecheck ve test komutları CI'da çalıştırılabilir olsun.

## 6. Tamamlama koşulu
Bir görev ancak ilgili testler başarılı, güvenlik etkisi incelenmiş ve TODO güncellenmişse tamamlanmıştır. Aşama 1 dışındaki işleri başlatma.
