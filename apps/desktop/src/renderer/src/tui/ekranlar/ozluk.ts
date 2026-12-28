/** Özlük dosyası: personelin ya da kişinin belgeleri. Dosyayı seçme penceresini kanal kendisi açar. */
import { OZLUK_TURLERI, type OzlukBelgesi } from "../../../../shared/api";
import { bosNull } from "../bicimle";
import { sekme, type Ekran } from "../tipler";
import { api, dosya, formKaydet, silIslemi } from "./ortak";

export const ozlukDosyasi = (ad: string, k: { kisiId: number } | { personelId: number }): Ekran => ({
  baslik: `Özlük dosyası: ${ad}`,
  sekmeler: [sekme<OzlukBelgesi>({
    ad: "Belgeler", anahtar: (r) => String(r.id), bos: "Özlük dosyasında belge yok. F8 ile ekleyin.",
    yukle: async () => ({ satirlar: "kisiId" in k ? await api()["kisi:ozlukListe"](k.kisiId) : await api()["ozluk:liste"](k.personelId) }),
    kolonlar: [{ b: "Belge", d: (r) => r.ad, g: 44 }, { b: "Tür", d: (r) => r.tur }, { b: "Tarih", d: (r) => r.tarih, t: "tarih" }, { b: "Dosya", d: (r) => r.dosya_adi, g: 40 }, { b: "KB", d: (r) => Math.ceil(r.boyut / 1024), t: "sayi" }, { b: "Açıklama", d: (r) => r.aciklama, g: 40 }],
    ac: (r) => api()["ozluk:ac"](r.id),
    islemler: (r, _s, b) => [
      { ad: "Belge ekle", fn: "yeni", yazma: true, calis: async () => {
        const d = await b.arac.form("Belge ekle", [{ ad: "tur", etiket: "Tür", t: "secim", secenekler: OZLUK_TURLERI }, { ad: "tarih", etiket: "Belge tarihi", t: "tarih", zorunlu: true }], { tur: "SÖZLEŞME", tarih: b.bugun }, { aciklama: "PDF, resim veya Word; dosya başına en çok 25 MB.", dugme: "Dosya seç" });
        if (!d) return;
        const n = "kisiId" in k ? await api()["kisi:ozlukEkle"](k.kisiId, d.tur!, d.tarih!) : await api()["ozluk:ekle"](k.personelId, d.tur!, d.tarih!);
        b.arac.ileti(n ? `${n} belge eklendi.` : "Dosya seçilmedi.", n ? "iyi" : "soluk");
      } },
      ...(r ? [
        { ad: `Aç: ${r.ad}`, calis: () => api()["ozluk:ac"](r.id) }, { ad: "Farklı kaydet", calis: () => dosya(b, () => api()["ozluk:disaAktar"](r.id)) },
        { ad: "Belge bilgilerini düzenle", fn: "duzenle" as const, yazma: true, calis: () => formKaydet(b, r.ad, [{ ad: "ad", etiket: "Belge adı", zorunlu: true }, { ad: "tur", etiket: "Tür", t: "secim", secenekler: OZLUK_TURLERI }, { ad: "tarih", etiket: "Belge tarihi", t: "tarih", zorunlu: true }, { ad: "aciklama", etiket: "Açıklama" }], { ad: r.ad, tur: r.tur, tarih: r.tarih, aciklama: r.aciklama ?? "" }, (d) => api()["ozluk:guncelle"](r.id, { ad: d.ad, tur: d.tur, tarih: d.tarih, aciklama: bosNull(d.aciklama) })) },
        silIslemi(b, "Belgeyi sil", `${r.ad} özlük dosyasından kalıcı olarak silinsin mi?`, () => api()["ozluk:sil"](r.id)),
      ] : []),
    ],
  })],
});
