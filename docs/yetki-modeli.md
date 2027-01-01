# Yetki modeli

Sunucuda uygulandı (`apps/server/src/yetki/`: `katalog.ts`, `cozucu.ts`, `kanal-izin.ts`).

## Kurallar
1. **Katalog** kodda sabittir: modül > ekran > izin. Her izin Türkçe ad ve kısa açıklama taşır.
2. **Alanlar iki ayrı izindir:** "X görme" (`alan.ucret`) ve "X değiştirme" (`alan.ucret.degistir`). Değiştirme, görme açık değilse geçersizdir.
3. **İzin grubu:** yöneticinin serbest adla oluşturduğu kümedir. Gruptaki her izin **verir** ya da **yasaklar**; "belirtmez" satır olarak saklanmaz.
4. **Rol = bir veya daha çok izin grubu. Kullanıcı = bir rol + isteğe bağlı kişiye özel ek gruplar.** Firma yetkisi (tüm firmalar / liste) bundan bağımsız ayrı sınırdır.
5. **Çözüm kuralı** (tek saf fonksiyon): herhangi bir kaynaktan yasak varsa **KAPALI**; yoksa en az bir kaynak veriyorsa **AÇIK**; hiçbiri yoksa **KAPALI**. Sıra ve kaynak önceliği yoktur; kişiye özel "ver", yasağı ezmez. Sonuçla birlikte neden (hangi grup) döner.
6. Katalogda olmayan ya da hiçbir grupça verilmeyen anahtar **KAPALIDIR.** Kodda anahtar kalkarsa `izin.aktif = false` olur.
7. **Sistem grubu** `G_YONETICI`: açılışta tüm etkin izinleri alır, arayüzden değişmez.
8. **Sunucuda zorlanır:** her RPC kanalının `kanal-izin.ts` içinde izin kaydı vardır; kapı işleyiciden önce çalışır, kaydı olmayan kanal kapalıdır. Gizli alan yanıta konmaz; değiştirme izni olmayan alana yazma 403 döner. Test: kanal/HTTP ucu/tablo/çıktı türü izinlerinin tamamı katalogda aranır.
9. Değişiklikler **denetim izine** yazılır (`YETKI_GRUBU_DEGISTI`, `YETKI_ROLU_DEGISTI`, `YETKI_KISIYE_OZEL_DEGISTI`, `YETKI_DEGISTI`). İzinler her istekte veritabanından çözülür, açık oturumlara hemen yansır.
10. **Son yönetici koruması:** etkin `kullanici.yonet` + `yetki.yonet` sahibi en az bir aktif kullanıcı kalmıyorsa değişiklik reddedilir (409 `son-yonetici`).
11. Yeni ince taneli izin eklerken `ima` ile ilgili genel anahtarı verilmiş gruplara bir kez eklenir; var olan davranış değişmez. Alan "değiştirme" izni yalnız `personel.yaz` verilmiş gruplara kopyalanır.
12. **Rapor şablon izni** `rapor.sablon`: ortak rapor sütun şablonlarını kaydetme/silme. Şablonu kullanmak için gerekmez; bilerek `ima`sızdır.
13. **Yan haklar:** `yanhak.oku` (görme), `yanhak.yaz` (kayıt ve Excel), `yanhak.aktar` (maliyete aktarma ve bordroya öneri). Bu ekranlar kişiye ödenen tutarı gösterdiği için hepsi ayrıca `alan.ucret` ister (yalnız boş Excel şablonu istemez). Ücreti göremeyen kullanıcı aynı tutarları denetim izinde de göremez. İkramiye ve Merkez–Depo primi var olan `prim.oku/yaz/gonder` + `alan.ucret` ile, mesai ayını kapatma `mesai.onayla`, açma ayrıca `mesai.geriAl` ile çalışır. Zorunlu özlük belgelerini `parametre.yaz` sahibi seçer.
14. **Parametre çift onayı:** yalnız `parametre_seti` için; ikinci onaylayan şirketin müdürüdür. İkinci yönetici yoksa parametre değişmez (güvenli taraf).
15. **Kişisel widget kalıcı silme:** `ozet:widgetTamamenSil`, `anasayfa.widgetSil` ister; sahiplik sınırı ayrıca korunur. Hazır Müdür, Bordro girişi ve Muhasebe rollerinde vardır, salt okunur rollerde yoktur. Özel gruplara kendiliğinden verilmez; yönetici ayrıca açar. Kişisel yerleşim/not tercihini kaydetmek bu izni gerektirmez; tuvalden kaldırmak kütüphane tasarımını silmez. Arayüzdeki kalıcı silme düğmeleri de bu izni izler.

## Uçlar (izin `yetki.yonet`; okuma `kullanici.yonet` ile de)
`GET /api/yetki/katalog` · `GET/POST /api/izin-gruplari` · `PUT/DELETE /api/izin-gruplari/:id` · `GET /api/roller-gruplu` · `POST /api/roller` · `PUT /api/roller/:kod` · `GET/PUT /api/kullanicilar/:id/gruplar` · `GET /api/kullanicilar/:id/etkin-izinler` · `GET /api/yetki/karsilastir?a=&b=`

## Yönetim sayfası
Yalnız `kullanici.yonet` sahibine açılır. Sol menülü sekmeler: **Kullanıcılar** (kart: rol, firmalar, "Bu kişi ne görüyor?", kişiye özel yetkiler, parola/oturum işlemleri), **Roller** (modül × işlem tablosu, kopyala, yeni rol), **Firmalar**, **Denetim izi**, **Parametre onayı**, **Sistem**. Grup kavramı yalnız Gelişmiş'te görünür. Yönetici rolü verilirken ek onay sorulur.

## Sızıntı güvencesi
Testli: tüm RPC/kayıt/GET uçları (`sizinti.pg.test.ts`) ve Rapor Merkezi türleri ile PDF/Excel/XML/zip çıktılarının içi (`dosya-sizinti.pg.test.ts`). Daha önce bulunup kapatılanlar: denetim izi eski/yeni değer, Kişi Kartı listesi, hukuk özeti, maaş listesi, rapor tablosunda TC/IBAN/banka, Word belge verisinde iletişim/doğum/icra. Bordro/muhasebe sonuçlarındaki BES kesintisi `alan.bes` ile gizlenmez (bordro verisi sayılır).

## AÇIK
İzin grubu düzenleme ve etkin izin/neden ekranlarının tamamlanması; arayüzde düğme ve alanların katalog anahtarına bağlanması (`useIzin(kod)`); yeni kanallar sunucuya taşındıkça `KANAL_IZIN`'e eklenmesi (test eksiği yakalar). Çok faktörlü doğrulama yok.
