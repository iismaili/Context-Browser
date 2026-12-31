# PR #13 denemesi

Yerel dal `codex/pr13-selective` temel olarak `877c608` kullanıyor. Asıl çalışma klasöründeki `4743c2d` aynı dosya ağacına sahip. Yusuf’un `751e252` sürümünden Türkçe sözcük varyantları, takip parametrelerinden bağımsız kaynak kimliği, TF-IDF ağırlıkları, ortak kaynak bağlantıları ve ölçüm araçları taşındı. Mevcut konu adları, çift sorgu, sayfa analiz servisi ve arayüz korundu. Yeni bir IPC yetkisi veya dış servis eklenmedi. Adres kimliği gezinme adresini değiştirmez.

## Deneme ve geri dönüş

Kurulu uygulama açıkken bu klasörde `sh scripts/try-pr13.sh` çalıştırın. Her açılışta yeni bir geçici profil kullanılır. Profil kapatınca otomatik silinmez. Paket, arama ve yanıt servislerini sağlar. Deneme penceresini kapatıp kurulu Context Browser 0.6.0 penceresine dönmek yeterli. Git işlemi veya yeniden kurulum gerekmez. Bu bilgisayardaki deneme klasörü bağımlılıkları ana klasördeki node_modules bağlantısından okur. Ayrı bir kopyada derleme için önce npm ci ve npm run build:release gerekir.

## Bartın'da ne yenir?

İlk denemede tam ifade eşleşmeleri alternatif sorgu sonuçlarını geriye itti. Yöresel mutfak kayboldu. Çift sorguda önce mevcut konu sıralamasına göre en fazla 20 benzersiz kaynak seçiliyor, ardından yeni puanlama uygulanıyor. İzmir örneği bu davranışı sınar.

Son karşılaştırmada iki sorgunun 64 ve 41 ham kaydı bir defa alınarak iki sürüme aynı yanıtlar verildi. İkisinde de 18 alan adından aynı 20 URL, 7 dal ve sıfır ortak dal bağlantısı çıktı. İlk beş içinde restoran veya mekân başlıklı sayfa sayısı 0'dan 3'e yükseldi. Bu gözlem genel doğruluğu ölçmez.

| Dal | Eski | Deneme |
| --- | ---: | ---: |
| Yöresel mutfak | 5 | 5 |
| Restoranlar ve mekânlar | 4 | 4 |
| Neyi meşhur | 4 | 4 |
| Yemek tarifleri | 2 | 2 |
| Yerel ürünler ve hediyelikler | 1 | 1 |
| Hizmet ve şirketler | 1 | 1 |
| Diğer sonuçlar | 3 | 3 |

Ayrı canlı Electron koşusunda ilk sonuçlar 1,37 sn, grafik 1,43 sn, ayıklama sonrası gözlem 12,1 sn sürdü. Üç sayfa gizlendi. Restoran dalı tıklamadan yaklaşık 14,2 sn sonra 2 sayfadan 8 cevap gösterdi. Görünen sekiz etiket de nelerimeshur.com kaynağındandı. Çakraz ve Mugada Sahili işletme adı değil. Sayfa yanıtlarının tür kontrolü hâlâ gerekli. Ölçümler tek koşudan, yerel servis önbellekleri temizlenmedi.

## Kontroller

- npm run release:check — 306 test, tip, lint, biçim, derleme ve paket içeriği kontrolü geçti.
- CONTEXT_BROWSER_QA_HEADLESS=1 CONTEXT_BROWSER_SERVICES=off npm run test:electron — yerel arayüz ve entegrasyon geçti.
- Node 24 ile npm run test:search-quality — 19 test geçti. Sentetik köprü örneği, uygulamanın belge olarak sınıflandırdığı /doc/ yerine nötr /p/ yolunu kullanıyor. Canlı ölçüm aracı mevcut 8888 portuna uyarlandı.
