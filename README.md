<h1 align="center">Aklımda</h1>

<p align="center">
  <img src="assets/aklimda-icon.png" alt="Aklımda simgesi" width="96" height="96">
</p>

<p align="center">
  <a href="README.md">Türkçe</a> · <a href="README.en.md">English</a>
</p>

Aklımda, yapay zekâ araçlarıyla yürüttüğün projeler için yerel bir Markdown hafızası. Oturum sonuçlarını, kararları ve açık işleri kendi klasöründe tutarsın. Yeni bir oturumda ajan `context` ile kaldığın yeri okuyabilir, `ara` ile geçmişi tarayabilir ve oturum sonunda `kaydet` ile yerel bir Git commit'i oluşturabilir.

## 1. Kendi hafızanı kur

Node.js 22 veya üzeri ve Git gerekir. npm paketi veya API anahtarı kurman gerekmez.

Bu kaynak depoyu klonla veya ZIP olarak aç. Terminalde kaynak klasörüne geç ve çalıştır:

```sh
node araclar/kurulum.mjs ../hafizam
node araclar/aklimda.mjs --hafiza ../hafizam dogrula
```

Kurulum, mevcut Git depolarının dışında yeni bir klasör ve bağımsız bir yerel Git deposu oluşturur. Aynı klasöre yeniden kurulum eski dosyaları koruyarak durur. Komutları Aklımda kaynak klasöründen çalıştır ve her seferinde `--hafiza` ile hedefi seç. Aynı Aklımda kopyası, farklı dizinlerdeki birden fazla hafızayı yönetebilir. Motor güncellemelerini kaynak klasörüne uygula. Mevcut bir hafızada `BEYIN.md` ve `kayitlar/` varsa yeniden kurulum yapmadan `--hafiza <mevcut-dizin> context` ile bağlamını okuyabilirsin.

Örnekle denemek için kaynak klasöründen `node araclar/kurulum.mjs ../aklimda-demo --demo` çalıştır. Kaynak klasöründen `node araclar/aklimda.mjs --hafiza ../aklimda-demo context --proje reading-room` ile kurgusal okuma grubunun kararını, son oturumunu ve açık işini gör.

## 2. İlk proje ve oturumu kaydet

Aşağıdaki dosyaları `../hafizam` klasöründe düzenle.

1. `sablonlar/proje-karti.md` dosyasını `projeler/ornek-proje.md` olarak kopyala. Tarihi, amacı ve mevcut durumu doldur.
2. `sablonlar/oturum.md` dosyasını `kayitlar/oturumlar/YYYY-MM-DD-HHMM-ornek-proje-diger.md` olarak kopyala. Tarih ve saati kendi değerlerinle değiştir. `projeler: [ornek-proje]` alanını, sonucu ve varsa sıradaki işi yaz. `kaynaklar` yalnızca hafıza klasörüne göre dosya yolları içerir.
3. Git kimliğin daha önce ayarlanmamışsa Aklımda kaynak klasöründe `git -C ../hafizam config user.name "Ad Soyad"` ve `git -C ../hafizam config user.email "adresin@example.com"` çalıştır. Sonra kaydı doğrula ve commit et:

```sh
node araclar/aklimda.mjs --hafiza ../hafizam kaydet --kuru
node araclar/aklimda.mjs --hafiza ../hafizam kaydet
node araclar/aklimda.mjs --hafiza ../hafizam context --proje ornek-proje
```

## 3. Ajanına bağla

Aklımda kaynak klasöründe `node araclar/aklimda.mjs --hafiza ../hafizam kur` çalıştır. İngilizce talimatlar için `kur --en` kullan. Çıktıyı yalnızca kendi kullanıcı ayarlarına veya özel ajan talimatlarına yapıştır. Komut ayar dosyalarını değiştirmeden talimatı üretir. İlk oturumda ajandan çıktıda verilen `context` komutunu çalıştırmasını iste.

`context`, komutu hangi projede çalıştırdığını Git çalışma dizinine göre seçer. Klasör adı veya GitHub depo adı proje kartının dosya adıyla eşleşmiyorsa `context --proje ornek-proje` ile projeyi seçebilirsin. Kalıcı eşleştirme için ilgili Git deposundayken Aklımda CLI'ını `--hafiza <hafıza-dizini> bagla ornek-proje` ile çağır.

## Günlük komutlar

| Komut | İşlev |
| --- | --- |
| `context --proje <kod>` | Ajan için en fazla 2.000 karakterlik proje özeti |
| `ara "kelime" --proje <kod>` | Hafızada BM25 araması ve Türkçe kelime kökü eşleştirmesi |
| `recap --gun 7` | Son yedi günün sonuçları |
| `yakala "not metni"` | Ham içeriği Git dışındaki `gelen/` klasörüne alır |
| `dogrula` | Kayıt alanlarını, bağlantıları ve yaygın sır desenlerini denetler |
| `kontrol` | Eski açık işler, proje kartları ve bekleyen yakalamalar hakkında rapor verir |
| `kaydet` | `DURUM.md` dosyasını üretir, denetler ve yerel commit oluşturur |

Her komutu `node araclar/aklimda.mjs --hafiza ../hafizam` ile çağır. Komut adları ve çıktı başlıkları Türkçe. İngilizce kayıt yazmak için `sablonlar/*.en.md` dosyalarını kullanabilirsin.

### Arama motorları

Normal `ara` ve `bul` çağrıları Node.js ile çalışır. Windows'ta isteğe bağlı Blood derlemesi hazırsa `ara --yenile` tam indeksi Blood ile kurar ve sonraki Node aramalarına devreder. Blood kullanılamazsa Node.js yenilemeyi tamamlar. [Blood derleme ve kullanım kılavuzu](deneyler/blood-ara/README.md)

## Gizlilik ve eşitleme

`kaydet` çekme veya gönderme yapmaz. Cihazlar arasında eşitlemek istersen kendine ait özel bir Git uzak deposu kullan ve Git komutlarını açıkça çalıştır. Şifreleri ve ham sohbet dökümlerini kayıtlara koyma. `gizli: true` bazı özetlerde ayrıntıları maskeler. Dosyaya, Git geçmişine ve ajana verilen yerel bağlama erişim yine kullandığın araçların izinlerine bağlıdır.

## İlham ve incelenen projeler

- **Andrej Karpathy’nin LLM Wiki deseni** kaynakları saklayıp ajanla bağlantılı Markdown konu sayfaları oluşturmayı tarif ediyor. Kaynağı nottan ayırma ve oturumlar arasında tekrar kullanılabilir bilgi biriktirme yaklaşımı için tasarım referansı. [LLM Wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f/ac46de1ad27f92b28ac95459c782c07f6b8c964a)
- **AvenoxBeyin** yerel Markdown notlarını ajanlar arasında taşınabilir oturum hafızası olarak kullanıyor. Kaynaklı oturum kaydı, gelen kutusu ve sonraki oturuma bağlam aktarma akışları tasarım incelemesinde ele alındı. [AvenoxBeyin](https://github.com/avenoxai/avenoxbeyin)
- **Basic Memory** yerel proje klasörlerinde arama ve bağlam sunuyor. Proje kapsamı ve sonucun dosya yoluna bağlanması açısından karşılaştırma örneği. [Basic Memory yerel araçları](https://docs.basicmemory.com/local/mcp-tools-local)
- **soou** bir kaydın dayanağını ve hangi kararın hangisinin yerini aldığını açıkça saklıyor. Aklımda’da ilgili alanlar `kaynaklar` ve `yerine_gecer`. [soou](https://github.com/LucasAlvarezS/soou#provenance-and-validity)
- **Global Agent Memory** proje kapsamlı Markdown hafızası ve kullanıcı incelemesi için bir karşılaştırma örneği. Aklımda’da kullanıcı, dosyaları doğrudan inceler ve `kaydet --kuru` ile commit planına bakabilir. [Global Agent Memory](https://github.com/ozankasikci/global-agent-memory#readme)

Hafıza klasörünü düz metin editöründe veya Obsidian’da açabilirsin. `dogrula`, Markdown bağlantılarının yanı sıra `[[wikilink]]` bağlantılarını da denetler. [Obsidian bağlantı biçimleri](https://obsidian.md/help/links)

`kaydet`, notların sonuna `kaynaklar` ve kararların `yerine_gecer` alanlarında belirtilen mevcut dosyalar için Obsidian bağlantıları ekler. Alanlar değişince üretilen bağlantılar da güncellenir. `kaydet --kuru` değişecek notları listeler. Bu bağlantı listeleri `context` özetine girmez.

Kayıt biçimi ve ajan akışı için [hafıza protokolü](BEYIN.md). Kaynak depoda testler `npm test` ile çalışır. Kod [MIT lisanslıdır](LICENSE).
