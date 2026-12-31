# Blood arama deneyi

Aklımda'nın varsayılan `ara` komutunu Blood 0.0.28 ile deneyen bağımsız CLI. Markdown indeksleme, Türkçe kökler ve BM25 sıralamasının yanında `--proje`, `--tur` ve `--limit` alanlarını destekler. JSON olarak belge ve eşleşme sayılarını, sıralı yolları, puanları, eşleşen kökleri ve kısa alıntıları verir. Eşit puanda Node 22.18.0 ile aynı ICU 77.1 Türkçe karşılaştırıcısını kullanır.

Sonuç biçimi JSON'dur. İndeks değişiklikleri boyut ve değişiklik zamanıyla algılanır. Node, değişiklik zamanı tek başına farklıysa içerik özeti de kullanır. İlk prototipten gelen Blood Unicode sözcük sınıfları Node'un düzenli ifade sınıflarından bazı Unicode karakterlerde ayrılabilir. Alıntı kısaltması bir Unicode karakterini ortasından bölmez.

## Windows'ta derleme

[Blood 0.0.28](https://github.com/anomalyco/blood/releases/tag/v0.0.28), Clang ve [ICU 77.1 Win64 MSVC paketi](https://github.com/unicode-org/icu/releases/tag/release-77-1) gerekir. ICU arşivini açın ve bir **x64 Native Tools PowerShell** oturumunda bu klasöre geçin.

```powershell
$icuDir = 'C:/path/to/icu-77.1'
$env:LIB = "$icuDir/lib64;$env:LIB"
$env:PATH = "$icuDir/bin64;$env:PATH"
$env:BLOOD_TEST_VM = '1'
blood check
blood lint
blood test
blood build --release -o aklimda_ara.exe
```

`BLOOD_TEST_VM` saf testleri sanal makinede, ICU kullanan testi yerel olarak çalıştırır. Yürütülebilir dosya çalışırken ICU DLL'lerinin `PATH` üzerinde olması gerekir.

## Ölçümü tekrarlama

```powershell
node benchmark.mjs ./aklimda_ara.exe ../../araclar/aklimda.mjs "<hafıza-dizini>"
./aklimda_ara.exe "<hafıza-dizini>" "$env:TEMP/aklimda-blood-demo.json" "oturum kayıtları" --proje aklimda --tur oturum
```

Kıyaslama betiği notların geçici bir kopyasını oluşturur, iki CLI'yı aynı kopyada çalıştırır ve sonunda kopyayı temizler. Proje takma adları, tür filtreleri, eşit puanlı Türkçe dosya adları ve Markdown alıntıları için sentetik bir doğrulama da çalıştırır. Her sorguyu beş kez ölçer. Süreler süreç başlatmayı, indeks kontrolünü, sıralamayı, alıntıları ve çıktı üretmeyi içerir. Puanlar Node CLI'nın gösterdiği iki ondalık basamakta kıyaslanır.

İndeks, notlardan çıkarılan sözcükleri içerdiği için kişisel notlarla aynı gizlilikte tutulmalıdır.

## Aklımda `ara` komutuyla kullanım

Aklımda'nın normal `ara` ve `bul` çağrıları hazır indeksi Node ile kullanır. `--yenile` ile çağrıldığında Aklımda bu klasördeki Blood yürütülebilirini kullanır ve tamamlanan indeksi `.calisma/indeks.json` olarak devreye alır. Sonraki Node aramaları bu indeksi kullanır. ICU DLL'lerini Windows yürütülebilir dosyasının yanında veya `PATH` üzerinde bulundurun.

Blood yürütülebiliri veya çalışma zamanı eksikse, çalışmazsa ya da sonuç ve indeks uyumlu değilse yenilemeyi Node tamamlar. `AKLIMDA_BLOOD_ARA` özel bir yürütülebilir dosya yolu seçer. `AKLIMDA_BLOOD_ARA=0` yenilemede de Node seçer.
