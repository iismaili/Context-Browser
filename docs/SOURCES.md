# Dayanaklar ve proje kararı
Tarih: 17.12.2026. Birincil kaynak: Context_Browser_Proje_Raporu.docx, Bölüm 1 ekip/yetki; 5 kapsam; 6 FR; 7 NFR; 9 UC; 10 mockup; 13 teknoloji; 14 iş paketleri; 16 risk; 17 privacy; 18 başarı hedefleri. Raporda SEO/GEO yok: yeni talep, panel tasarımı ve ek fazlar öneridir. Sürüm/runtime ve bağımlılıkları P01'de gerçek repo/official support ile yeniden doğrula.
- Google Antigravity Rules: https://antigravity.google/docs/rules/ — .agents/rules/*.md, trigger always_on/model_decision/glob/manual. Geçerli YAML; uzun kuralları context'e inline etme. Güncel resmi dokümanda dosya başına 24 KB ve always-on/global toplam kural bütçesi 20k token; bu kitin kuralları bunun çok altında. Token tüketimini azaltmayı hedefler, belirli tasarruf garantisi yok.
- Electron security: https://www.electronjs.org/docs/latest/tutorial/security — izolasyon, remote node erişimini kapatma, izin, IPC sender, navigation/CSP.
- Electron context isolation: https://www.electronjs.org/docs/latest/tutorial/context-isolation
- Electron native view: https://www.electronjs.org/docs/latest/api/web-contents-view
- Cytoscape docs: https://js.cytoscape.org/ — graf yaşam döngüsü/layout/style/performance; WebGL uyumluluğunu kullanılan sürümde doğrula.
- W3C WCAG 2.1: https://www.w3.org/TR/WCAG21/ (raporun kabul standardı)
- Google Search Central generative AI: https://developers.google.com/search/docs/fundamentals/ai-optimization-guide — temel SEO yararlı, AI görünürlüğü özel bir puanla garanti edilmez.
- Google Search appearance: https://developers.google.com/search/docs/appearance/ — structured data sinyalleri ve görünüm. SEO/GEO internal rubric proje önerisidir, Google/LLM resmi skoru değildir.
