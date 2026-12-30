/** Shown in the control center; keep in step with src/main/browser/shortcuts.ts. */
export const SHORTCUT_GROUPS: readonly {
  title: string;
  items: readonly (readonly [keys: string, action: string])[];
}[] = [
  {
    title: 'Sekmeler',
    items: [
      ['Ctrl + T', 'Yeni sekme aç'],
      ['Ctrl + W', 'Sekmeyi kapat'],
      ['Ctrl + Shift + T', 'Kapatılan sekmeyi geri aç'],
      ['Ctrl + Tab', 'Sonraki sekme'],
      ['Ctrl + Shift + Tab', 'Önceki sekme'],
      ['Ctrl + 1 … 8', 'O sıradaki sekme'],
      ['Ctrl + 9', 'Son sekme'],
      ['Sağ tık', 'Sekme menüsü: çoğalt, sesi kapat, diğerlerini kapat'],
    ],
  },
  {
    title: 'Sayfa',
    items: [
      ['Ctrl + L', 'Adres çubuğuna geç'],
      ['Ctrl + F', 'Sayfada veya sonuçlarda ara'],
      ['F9', 'Okuma modu: sayfanın yalnızca yazısını göster'],
      ['Ctrl + D', 'Yer imlerine ekle veya kaldır'],
      ['Metin seç + sağ tık', 'Seçilen metni araştırma defterine ekle'],
      ['Ctrl + P', 'Web sayfasını PDF olarak kaydet'],
      ['Ctrl + R', 'Sayfayı yenile veya aramayı yeniden yap'],
      ['Esc', 'Büyütülmüş grafiği küçült'],
      ['Alt + Sol / Sağ', 'Geri / ileri'],
    ],
  },
  {
    title: 'Görünüm',
    items: [
      ['Ctrl + + / -', 'Yakınlaştır / uzaklaştır'],
      ['Ctrl + 0', 'Yakınlaştırmayı sıfırla'],
      ['F11', 'Tam ekran'],
      ['F1', 'Bu listeyi aç'],
    ],
  },
];
