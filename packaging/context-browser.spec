# Built by scripts/package-rpm.mjs, which passes app_version and stage.
%global debug_package %{nil}
%global _build_id_links none
# The files are finished programs: do not strip, compile or rewrite them.
%global __os_install_post %{nil}
%global _binary_payload w3.zstdio
# Libraries that travel with Electron are neither offered to nor asked from the system.
%global __provides_exclude_from ^/opt/context-browser/.*$
%global __requires_exclude ^(libffmpeg|libEGL|libGLESv2|libvk_swiftshader|libvulkan)\\.so.*$

Name:           context-browser
Version:        %{app_version}
Release:        2
Summary:        Aramayı konulara ayıran yerel araştırma tarayıcısı
License:        LicenseRef-Proprietary
Requires:       python3, python3-beautifulsoup4, python3-numpy, curl, poppler-utils, util-linux, python3.12, python-pip-wheel, tar, zstd

%description
Arama sonuçlarını konulara ayırır, sayfaları bu bilgisayarda okur ve kaynaklı cevap çıkarır.
İlk açılışta yerel arama ve model bileşenlerini kurmayı önerir.

%install
cp -a %{stage}/. %{buildroot}/

%files
%defattr(-,root,root,-)
/opt/context-browser
%attr(4755,root,root) /opt/context-browser/chrome-sandbox
/usr/share/applications/context-browser.desktop
/usr/share/icons/hicolor/scalable/apps/context-browser.svg
