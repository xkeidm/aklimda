# Hafıza protokolü

[English](BEYIN.en.md)

1. Oturum başında çalışılan proje dizininden Aklımda CLI'ını `--hafiza <dizin> context` ile çağır. Proje kodu gerekirse `--proje <kod>` ver.
2. Yanıt için gerektiği kadar kayıt oku. `ara "sorgu" --proje <kod>` ile kapsamı daralt.
3. Kayda değer bir oturum sonunda [oturum şablonunu](sablonlar/oturum.md) kullan. Tarih, araç, proje, sonuç ve kaynakları doldur. Açık iş varsa `durum: devam` ve tek cümlelik `sonraki_adim` yaz. Tamamlanan işte `durum: tamam` kullan. Bir önceki açık işi kapatırken dosya adını `kapatir` listesine ekle.
4. Yeni karar için [karar şablonunu](sablonlar/karar.md) kullan. Geçersiz olan eski kararları dosya adıyla `yerine_gecer` alanına yaz. Proje durumu değiştiğinde [proje kartını](sablonlar/proje-karti.md) ve gözden geçirme tarihini güncelle.
5. `kaydet --kuru` ile planı incele ve `kaydet` ile kaydı yerel Git'e al. `DURUM.md` komutla üretilir.

Markdown üst bilgisi, düz YAML anahtarları ve listeleri kullanır. `kaynaklar` hafızanın kendi köküne göre dosya yolları içermeli. Başka bir depodaki kaynakları notun gövdesinde depo adıyla birlikte belirt.

Şifreler, anahtarlar ve ham sohbetler kalıcı notlara girmez. `gelen/` ham yakalamaların yerel kutusudur. `.calisma/` kilit, arama indeksi ve yedekleri tutar. İkisi de Git dışındadır.
