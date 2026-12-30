/** Metin ekranı yazılmış modüller. Listede olmayan modül kabuğun içinde klasik görünümüyle açılır. */
import type { Ekran } from "../tipler";
import { aktarim, iceaktar, karsilastirma } from "./aktarim";
import { bordro, satisGecmisi } from "./bordro";
import { ana, ayarlar, db, firmalar, parametreler, tanimlar, yardim } from "./genel";
import { beyanname, finans, hukuk, konsolide, maasListesi, reelMaliyet, tahakkuk } from "./odeme";
import { organizasyon } from "./organizasyon";
import { izin, kisiler, personel } from "./personel";
import { ucretlendirme } from "./onizleme";
import { yhAracGsm, yhHediye, yhKurallar, yhOzet, yhSaglik, yhYolYakit } from "./yanhak";
import { eksikGun, mesai, normKadro, pdks, puantaj } from "./puantaj";
import { yhMultinet } from "./multinet";
import { prim } from "./prim";
import { belge, rapor, tazminat } from "./rapor";
import { taseron } from "./taseron";
import { disApi, kullaniciYetki } from "./yonetim";

export const EKRANLAR: Record<string, Ekran | undefined> = {
  ana, firmalar, tanimlar, parametreler, db, ayarlar, yardim, personel, kisiler, izin, taseron, bordro, tazminat, prim, satisGecmisi, puantaj, mesai, eksikGun, normKadro, pdks,
  hukuk, finans, maasListesi, tahakkuk, konsolide, reelMaliyet, beyanname, yhMultinet, yhYolYakit, yhSaglik, yhHediye, yhAracGsm, yhOzet, yhKurallar, ucretlendirme, rapor, belge, iceaktar, aktarim, karsilastirma, kullaniciYetki, disApi, organizasyon,
};
