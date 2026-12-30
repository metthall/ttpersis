/**
 * RPC kapısı: masaüstü `api.ts` kanal adlarıyla aynı (`kayit:liste` vb.). İstemci `ipcRenderer.invoke(kanal, ...args)` yerine
 * `POST /api/rpc/<kanal>` gövde `{ "a": [...argümanlar] }` çağırır; yanıt `{ "sonuc": ... }`.
 * Kanal başına izin/firma kapsamı işleyicide zorlanır; kayıtlı olmayan kanal 404.
 */
import { istihdamKanallari } from "../rpc/istihdam.js";
import { kadroKanallari } from "../rpc/kadro.js";
import { markaKanallari } from "../rpc/marka.js";
import { iceKanallari } from "../rpc/ice.js";
import { zirveKanallari } from "../rpc/zirve.js";
import { raporCikti } from "../rpc/rapor-cikti.js";
import { jsonYanit } from "../http.js";
import { HttpHatasi, izinVar } from "../kimlik.js";
import { KANAL_IZIN } from "../yetki/kanal-izin.js";
import { ciktiKanallari } from "./cikti.js";
import { bordroKanallari } from "../rpc/bordro.js";
import { personelOzelKanallari } from "../rpc/personel-ozel.js";
import { personelGecisKanali } from "../rpc/firma-gecisi.js";
import { izinOzelKanallari } from "../rpc/izin-ozel.js";
import { kisiKanallari } from "../rpc/kisi.js";
import { genelKanallar } from "../rpc/genel.js";
import { anaOzet, anaOzetAyrinti } from "../rpc/ozet.js";
import { lokasyonKanallari } from "../rpc/lokasyon.js";
import { veriKaynagiKanallari } from "../rpc/veri-kaynagi.js";
import { belgeOkuKanallari } from "../rpc/belge-oku.js";
import { sgkRaporKanallari } from "../rpc/sgk-rapor.js";
import { organizasyonKanallari } from "../rpc/organizasyon.js";
import { isaKanallari } from "../rpc/isa.js";
import { orgExcelCalistir, orgSablonKanali } from "../rpc/org-excel.js";
import { kayitKanallari } from "../rpc/kayit.js";
import { puantajKanallari } from "../rpc/puantaj.js";
import { puantajIzinKanallari } from "../rpc/puantaj-izin.js";
import { multinetAyrilisKanallari } from "../rpc/multinet-ayrilis.js";
import { multinetKartKanallari } from "../rpc/multinet-kart.js";
import { multinetSiparisKanallari } from "../rpc/multinet-siparis.js";
import { yemekKanallari } from "../rpc/yemek.js";
import { maasKanallari } from "../rpc/maas.js";
import { primKanallari } from "../rpc/prim.js";
import { disApiKanallari } from "../rpc/dis-api.js";
import { satisKanallari } from "../rpc/satis.js";
import { oneriKanallari } from "../rpc/oneri.js";
import { dbKanallari } from "../rpc/db.js";
import { mesaiKanallari } from "../rpc/mesai.js";
import { pdksKanallari } from "../rpc/pdks.js";
import { hukukKanallari } from "../rpc/hukuk.js";
import { icraGecmisKanallari } from "../rpc/icra-gecmis.js";
import { finansKanallari } from "../rpc/finans.js";
import { muhasebeKanallari } from "../rpc/muhasebe.js";
import { pdfKanallari } from "../rpc/pdf.js";
import { sistemKanallari } from "../rpc/sistem.js";
import { muhasebeRaporKanallari } from "../rpc/muhasebe-rapor.js";
import { raporKanallari } from "../rpc/rapor.js";
import { belgeKanallari } from "../rpc/belge.js";
import { mesaiExcelKanallari } from "../rpc/mesai-excel.js";
import { ucretKanallari } from "../rpc/ucret.js";
import { taseronKanallari } from "../rpc/taseron.js";
import { dokumanKanallari } from "../rpc/dokuman.js";
import { takvimKanallari } from "../rpc/calisma-takvim.js";
import { ofisTakvimKanallari } from "../rpc/ofis-takvim.js";
import { belgeStudyoKanallari } from "../rpc/belge-studyo.js";
import { OTOMASYON_KANCALARI, otomasyonKanallari, otomasyonOlayi } from "../rpc/otomasyon.js";
import { kanalKanallari } from "../rpc/calisma-kanal.js";
import { icerikKanallari } from "../rpc/calisma-icerik.js";
import { tuvalKanallari } from "../rpc/calisma-tuval.js";
import { ogeKanallari } from "../rpc/calisma-oge.js";
import { alanKanallari } from "../rpc/calisma-alani.js";
import { modelKanallari } from "../rpc/model.js";
import { googleKanallari } from "../rpc/google.js";
import type { Ctx, Rota } from "../sunucu.js";

type Kanal = (c: Ctx, args: unknown[]) => Promise<unknown>;

export const KANALLAR: Record<string, Kanal> = {
  ...Object.fromEntries(Object.entries(belgeOkuKanallari).map(([ad, fn]): [string, Kanal] => [`belgeoku:${ad}`, fn])),
  "kayit:liste": (c, a) => kayitKanallari.liste(c.db, c.kimlik!, a),
  "kayit:getir": (c, a) => kayitKanallari.getir(c.db, c.kimlik!, a),
  "kayit:ekle": (c, a) => kayitKanallari.ekle(c.db, c.kimlik!, a, c.ip),
  "kayit:guncelle": (c, a) => kayitKanallari.guncelle(c.db, c.kimlik!, a, c.ip),
  "kayit:sil": (c, a) => kayitKanallari.sil(c.db, c.kimlik!, a, c.ip),
  "puantaj:ay": (c, a) => puantajKanallari.ay(c.db, c.kimlik!, a),
  "puantaj:donemler": (c, a) => puantajKanallari.donemler(c.db, c.kimlik!, a),
  "puantaj:kurallarKaydet": (c, a) => puantajKanallari.kurallarKaydet(c.db, c.kimlik!, a, c.ip),
  "puantaj:duzelt": (c, a) => puantajKanallari.duzelt(c.db, c.kimlik!, a, c.ip),
  "puantaj:duzeltmeSil": (c, a) => puantajKanallari.duzeltmeSil(c.db, c.kimlik!, a, c.ip),
  "puantaj:kirpmaKarar": (c, a) => puantajKanallari.kirpmaKarar(c.db, c.kimlik!, a, c.ip),
  "pdks:aktarimlar": (c, a) => puantajKanallari.aktarimlar(c.db, c.kimlik!, a),
  "pdks:eslestir": (c, a) => puantajKanallari.eslestir(c.db, c.kimlik!, a, c.ip),
  "pdks:eslesmeler": (c) => pdksKanallari.eslesmeler(c), "pdks:eslesmeKaydet": (c, a) => pdksKanallari.eslesmeKaydet(c, a).then(() => null), "pdks:eslesmeSil": (c, a) => pdksKanallari.eslesmeSil(c, a).then(() => null),
  "yemek:tarife": (c) => yemekKanallari.tarife(c.db), "yemek:donemler": (c, a) => yemekKanallari.donemler(c.db, c.kimlik!, a),
  "yemek:yukleme": (c, a) => yemekKanallari.yukleme(c.db, c.kimlik!, a), "yemek:defter": (c, a) => yemekKanallari.defter(c.db, c.kimlik!, a),
  "yemek:mahsup": (c, a) => yemekKanallari.mahsup(c.db, c.kimlik!, a, c.ip), "yemek:onayla": (c, a) => yemekKanallari.onayla(c.db, c.kimlik!, a, c.ip),
  "yemek:onayGeriAl": (c, a) => yemekKanallari.onayGeriAl(c.db, c.kimlik!, a, c.ip), "yemek:maliyeteAktar": (c, a) => yemekKanallari.maliyeteAktar(c.db, c.kimlik!, a, c.ip),
  "yemek:kartlar": (c, a) => multinetKartKanallari.kartlar(c, a), "yemek:kartGecmisi": (c, a) => multinetKartKanallari.kartGecmisi(c, a), "yemek:kartKaydet": (c, a) => multinetKartKanallari.kartKaydet(c, a),
  "yemek:kartExcelOnizle": (c, a) => multinetKartKanallari.kartExcelOnizle(c, a), "yemek:kartExcelUygula": (c, a) => multinetKartKanallari.kartExcelUygula(c, a),
  "yemek:ayrilis": (c, a) => multinetAyrilisKanallari.ayrilis(c, a), "yemek:ayrilisKaydet": (c, a) => multinetAyrilisKanallari.ayrilisKaydet(c, a),
  "yemek:ayrilisOnayla": (c, a) => multinetAyrilisKanallari.ayrilisOnayla(c, a), "yemek:ayrilisGeriAl": (c, a) => multinetAyrilisKanallari.ayrilisGeriAl(c, a),
  "yemek:ayrilisAcikKapat": (c, a) => multinetAyrilisKanallari.ayrilisAcikKapat(c, a),
  "yemek:ekler": (c, a) => multinetSiparisKanallari.ekler(c, a),
  "yemek:ekEkle": (c, a) => multinetSiparisKanallari.ekEkle(c, a),
  "yemek:ekSil": (c, a) => multinetSiparisKanallari.ekSil(c, a),
  "yemek:ekOnayla": (c, a) => multinetSiparisKanallari.ekOnayla(c, a),
  "yemek:farkOner": (c, a) => multinetSiparisKanallari.farkOner(c, a),
  "yemek:ekExcel": (c, a) => multinetSiparisKanallari.ekExcel(c, a),
  "yemek:siparisler": (c, a) => multinetSiparisKanallari.siparisler(c, a),
  "yemek:siparisKaydet": (c, a) => multinetSiparisKanallari.siparisKaydet(c, a),
  "yemek:siparisSil": (c, a) => multinetSiparisKanallari.siparisSil(c, a),
  "yemek:bakiyeRaporu": (c, a) => multinetSiparisKanallari.bakiyeRaporu(c, a),
  "yemek:tarifeKaydet": (c, a) => multinetSiparisKanallari.tarifeKaydet(c, a),
  "yemek:yuklemeKontrol": (c, a) => multinetKartKanallari.yuklemeKontrol(c, a), "yemek:yuklemeExcel": (c, a) => multinetKartKanallari.yuklemeExcel(c, a),
  "prim:ozetler": (c) => primKanallari.ozetler(c),
  "prim:ay": (c, a) => primKanallari.ay(c, a),
  "prim:sablon": (c, a) => primKanallari.sablon(c, a),
  "prim:gecmis": (c, a) => primKanallari.gecmis(c, a),
  "prim:kadroYenile": (c, a) => primKanallari.kadroYenile(c, a),
  "prim:kapsamSec": (c, a) => primKanallari.kapsamSec(c, a),
  "prim:gecmistenAl": (c, a) => primKanallari.gecmistenAl(c, a),
  "prim:hucre": (c, a) => primKanallari.hucre(c, a),
  "prim:sebep": (c, a) => primKanallari.sebep(c, a),
  "prim:gorev": (c, a) => primKanallari.gorev(c, a),
  "prim:mudurAta": (c, a) => primKanallari.mudurAta(c, a),
  "prim:mkdAta": (c, a) => primKanallari.mkdAta(c, a),
  "prim:mkdKaldir": (c, a) => primKanallari.mkdKaldir(c, a),
  "prim:bolgeReelGuncelle": (c, a) => primKanallari.bolgeReelGuncelle(c, a),
  "prim:bolgeDestekEkle": (c, a) => primKanallari.bolgeDestekEkle(c, a),
  "prim:bolgeDestekSil": (c, a) => primKanallari.bolgeDestekSil(c, a),
  "prim:magaza": (c, a) => primKanallari.magaza(c, a),
  "prim:eslestir": (c, a) => primKanallari.eslestir(c, a),
  "prim:yoksaymayiKaldir": (c, a) => primKanallari.yoksaymayiKaldir(c, a),
  "prim:sayimSecimi": (c, a) => primKanallari.sayimSecimi(c, a),
  "prim:odemeDagitim": (c, a) => primKanallari.odemeDagitim(c, a),
  "prim:gonder": (c, a) => primKanallari.gonder(c, a),
  "prim:geriCek": (c, a) => primKanallari.geriCek(c, a),
  "prim:dosyaAktar": (c, a) => primKanallari.dosyaAktar(c, a),
  "prim:onizle": (c, a) => primKanallari.onizle(c, a),
  "prim:parametreler": (c) => primKanallari.parametreler(c),
  "prim:parametreKaydet": (c, a) => primKanallari.parametreKaydet(c, a),
  "prim:sayim": (c) => primKanallari.sayim(c),
  "prim:sayimEkle": (c, a) => primKanallari.sayimEkle(c, a),
  "api:ozet": (c) => disApiKanallari.ozet(c), "api:ac": (c, a) => disApiKanallari.ac(c, a), "api:grupAc": (c, a) => disApiKanallari.grupAc(c, a), "api:anahtarEkle": (c, a) => disApiKanallari.anahtarEkle(c, a), "api:anahtarGuncelle": (c, a) => disApiKanallari.anahtarGuncelle(c, a), "api:anahtarYenile": (c, a) => disApiKanallari.anahtarYenile(c, a), "api:anahtarIptal": (c, a) => disApiKanallari.anahtarIptal(c, a), "api:gunluk": (c, a) => disApiKanallari.gunluk(c, a),
  "satis:dosyaOku": (c, a) => satisKanallari.dosyaOku(c, a), "satis:dosyalar": (c) => satisKanallari.dosyalar(c), "satis:dosyaMagazalari": (c, a) => satisKanallari.dosyaMagazalari(c, a), "satis:onayla": (c, a) => satisKanallari.onayla(c, a), "satis:sil": (c, a) => satisKanallari.sil(c, a), "satis:magazaBirlestir": (c, a) => satisKanallari.magazaBirlestir(c, a), "satis:performans": (c, a) => satisKanallari.performans(c, a), "satis:kisi": (c, a) => satisKanallari.kisi(c, a), "satis:kisiGunleri": (c, a) => satisKanallari.kisiGunleri(c, a), "satis:urunler": (c, a) => satisKanallari.urunler(c, a),
  "oneri:liste": (c, a) => oneriKanallari.liste(c, a), "oneri:onayla": (c, a) => oneriKanallari.onayla(c, a),
  "oneri:reddet": (c, a) => oneriKanallari.reddet(c, a), "oneri:geriAl": (c, a) => oneriKanallari.geriAl(c, a),
  "db:sema": (c) => dbKanallari.sema(c.db, c.kimlik!), "db:sorgu": (c, a) => dbKanallari.sorgu(c.db, c.kimlik!, a, c.ip),
  "maas:oku": (c) => maasKanallari.oku(c.db, c.kimlik!), "maas:yaz": (c, a) => maasKanallari.yaz(c.db, c.kimlik!, a, c.ip), "maas:modulVeri": (c, a) => maasKanallari.modulVeri(c.db, c.kimlik!, a),
  "pdks:sablonBos": (c, a) => pdksKanallari.sablonBos(c, a), "lokasyon:eslesmeSablon": (c) => lokasyonKanallari.eslesmeSablon(c.db, c.kimlik!),
  "pdks:kadroTasi": (c, a) => kadroKanallari.kadroTasi(c, a),
  "pdks:dosyaOku": (c, a) => pdksKanallari.dosyaOku(c, a),
  "pdks:oku": (c, a) => pdksKanallari.oku(c, a),
  "pdks:onizle": (c, a) => pdksKanallari.onizle(c, a),
  "pdks:uygula": (c, a) => pdksKanallari.uygula(c, a),
  "pdks:aktarimSil": (c, a) => pdksKanallari.aktarimSil(c, a),
  "alan:liste": (c) => alanKanallari.liste(c.db, c.kimlik!), "alan:kullanicilar": (c) => alanKanallari.kullanicilar(c.db), "alan:ac": (c, a) => alanKanallari.ac(c.db, c.kimlik!, a),
  "alan:olustur": (c, a) => alanKanallari.olustur(c.db, c.kimlik!, a, c.ip), "alan:guncelle": (c, a) => alanKanallari.guncelle(c.db, c.kimlik!, a, c.ip), "alan:sil": (c, a) => alanKanallari.sil(c.db, c.kimlik!, a, c.ip),
  "alan:uyeleriBelirle": (c, a) => alanKanallari.uyeleriBelirle(c.db, c.kimlik!, a, c.ip),
  "alan:kanalListe": (c, a) => kanalKanallari.kanalListe(c.db, c.kimlik!, a),
  "alan:kanalKaydet": (c, a) => kanalKanallari.kanalKaydet(c.db, c.kimlik!, a, c.ip),
  "alan:mesajListe": (c, a) => kanalKanallari.mesajListe(c.db, c.kimlik!, a),
  "alan:mesajGonder": (c, a) => kanalKanallari.mesajGonder(c.db, c.kimlik!, a),
  "alan:takvim": (c, a) => takvimKanallari.takvim(c.db, c.kimlik!, a),
  "alan:takvimKaydet": (c, a) => takvimKanallari.takvimKaydet(c.db, c.kimlik!, a),
  "alan:takvimSil": (c, a) => takvimKanallari.takvimSil(c.db, c.kimlik!, a),
  "studyo:ac": (c, a) => belgeStudyoKanallari.ac(c, a),
  "studyo:kaydet": (c, a) => belgeStudyoKanallari.kaydet(c, a),
  "otomasyon:akislar": (c) => otomasyonKanallari.akislar(c),
  "otomasyon:akis": (c, a) => otomasyonKanallari.akis(c, a),
  "otomasyon:akisSurum": (c, a) => otomasyonKanallari.akisSurum(c, a),
  "otomasyon:akisKaydet": (c, a) => otomasyonKanallari.akisKaydet(c, a),
  "otomasyon:akisYayimla": (c, a) => otomasyonKanallari.akisYayimla(c, a),
  "otomasyon:akisAc": (c, a) => otomasyonKanallari.akisAc(c, a),
  "otomasyon:akisSil": (c, a) => otomasyonKanallari.akisSil(c, a),
  "otomasyon:calistir": (c, a) => otomasyonKanallari.calistir(c, a),
  "otomasyon:dene": (c, a) => otomasyonKanallari.dene(c, a),
  "otomasyon:alanBul": (c, a) => otomasyonKanallari.alanBul(c, a),
  "otomasyon:calismalar": (c, a) => otomasyonKanallari.calismalar(c, a),
  "otomasyon:calisma": (c, a) => otomasyonKanallari.calisma(c, a),
  "otomasyon:surdur": (c, a) => otomasyonKanallari.surdur(c, a),
  "otomasyon:calismaDurdur": (c, a) => otomasyonKanallari.calismaDurdur(c, a),
  "otomasyon:listeler": (c) => otomasyonKanallari.listeler(c),
  "otomasyon:oneriler": (c, a) => otomasyonKanallari.oneriler(c, a),
  "otomasyon:acikSayisi": (c) => otomasyonKanallari.acikSayisi(c),
  "otomasyon:karar": (c, a) => otomasyonKanallari.karar(c, a),
  "otomasyon:topluKarar": (c, a) => otomasyonKanallari.topluKarar(c, a),
  "takvim:ofis": (c, a) => ofisTakvimKanallari.ofis(c.db, c.kimlik!, a),
  "takvim:ofisKaydet": (c, a) => ofisTakvimKanallari.ofisKaydet(c.db, c.kimlik!, a),
  "takvim:ofisSil": (c, a) => ofisTakvimKanallari.ofisSil(c.db, c.kimlik!, a),
  "alan:tuvalListe": (c, a) => tuvalKanallari.tuvalListe(c.db, c.kimlik!, a),
  "alan:tuvalAc": (c, a) => tuvalKanallari.tuvalAc(c.db, c.kimlik!, a),
  "alan:tuvalKaydet": (c, a) => tuvalKanallari.tuvalKaydet(c.db, c.kimlik!, a, c.ip),
  "alan:tuvalSil": (c, a) => tuvalKanallari.tuvalSil(c.db, c.kimlik!, a, c.ip),
  "alan:ogeListe": (c, a) => ogeKanallari.ogeListe(c.db, c.kimlik!, a),
  "alan:ogeKaydet": (c, a) => ogeKanallari.ogeKaydet(c.db, c.kimlik!, a, c.ip),
  "alan:ogeSil": (c, a) => ogeKanallari.ogeSil(c.db, c.kimlik!, a, c.ip),
  "alan:icerik": (c, a) => icerikKanallari.icerik(c.db, c.kimlik!, a),
  "alan:kararKaydet": (c, a) => icerikKanallari.kararKaydet(c.db, c.kimlik!, a),
  "alan:kararSil": (c, a) => icerikKanallari.kararSil(c.db, c.kimlik!, a),
  "alan:formKaydet": (c, a) => icerikKanallari.formKaydet(c.db, c.kimlik!, a),
  "alan:formSil": (c, a) => icerikKanallari.formSil(c.db, c.kimlik!, a),
  "alan:formCevapla": (c, a) => icerikKanallari.formCevapla(c.db, c.kimlik!, a),
  "alan:formSonuc": (c, a) => icerikKanallari.formSonuc(c.db, c.kimlik!, a),
  "alan:gorevKaydet": (c, a) => alanKanallari.gorevKaydet(c.db, c.kimlik!, a, c.ip), "alan:gorevSil": (c, a) => alanKanallari.gorevSil(c.db, c.kimlik!, a),
  "alan:notGetir": (c, a) => alanKanallari.notGetir(c.db, c.kimlik!, a), "alan:notKaydet": (c, a) => alanKanallari.notKaydet(c.db, c.kimlik!, a), "alan:notSil": (c, a) => alanKanallari.notSil(c.db, c.kimlik!, a),
  "alan:dosyaEkle": (c, a) => alanKanallari.dosyaEkle(c.db, c.kimlik!, a, c.ip), "alan:dosyaAl": (c, a) => alanKanallari.dosyaAl(c.db, c.kimlik!, a, c.ip), "alan:dosyaSil": (c, a) => alanKanallari.dosyaSil(c.db, c.kimlik!, a),
  "model:tanim": (c) => modelKanallari.tanim(c.kimlik!), "model:sorgula": (c, a) => modelKanallari.sorgula(c.db, c.kimlik!, a), "model:degerler": (c, a) => modelKanallari.degerler(c.db, c.kimlik!, a),
  "model:olculer": (c, a) => modelKanallari.olculer(c.db, c.kimlik!, a), "model:olcuKaydet": (c, a) => modelKanallari.olcuKaydet(c.db, c.kimlik!, a, c.ip), "model:olcuSil": (c, a) => modelKanallari.olcuSil(c.db, c.kimlik!, a, c.ip),
  "model:sorgular": (c, a) => modelKanallari.sorgular(c.db, c.kimlik!, a), "model:sorguCalistir": (c, a) => modelKanallari.sorguCalistir(c.db, c.kimlik!, a),
  "model:sorguKaydet": (c, a) => modelKanallari.sorguKaydet(c.db, c.kimlik!, a, c.ip), "model:sorguSil": (c, a) => modelKanallari.sorguSil(c.db, c.kimlik!, a, c.ip),
  "dokuman:liste": (c, a) => dokumanKanallari.liste(c, a),
  "dokuman:surumler": (c, a) => dokumanKanallari.surumler(c, a),
  "dokuman:ekle": (c, a) => dokumanKanallari.ekle(c, a),
  "dokuman:surumEkle": (c, a) => dokumanKanallari.surumEkle(c, a),
  "dokuman:geriAl": (c, a) => dokumanKanallari.geriAl(c, a),
  "dokuman:guncelle": (c, a) => dokumanKanallari.guncelle(c, a),
  "dokuman:sil": (c, a) => dokumanKanallari.sil(c, a),
  "model:panolar": (c, a) => modelKanallari.panolar(c.db, c.kimlik!, a), "model:panoKaydet": (c, a) => modelKanallari.panoKaydet(c.db, c.kimlik!, a, c.ip), "model:panoSil": (c, a) => modelKanallari.panoSil(c.db, c.kimlik!, a, c.ip),
  "taseron:ozet": (c, a) => taseronKanallari.ozet(c, a),
  "taseron:donem": (c, a) => taseronKanallari.donem(c, a),
  "taseron:faturalar": (c, a) => taseronKanallari.faturalar(c, a),
  "taseron:sgkMutabakat": (c, a) => taseronKanallari.sgkMutabakat(c, a),
  "taseron:surumKaydet": (c, a) => taseronKanallari.surumKaydet(c, a),
  "taseron:surumSil": (c, a) => taseronKanallari.surumSil(c, a),
  "taseron:personelKaydet": (c, a) => taseronKanallari.personelKaydet(c, a),
  "taseron:puantajOku": (c, a) => taseronKanallari.puantajOku(c, a),
  "taseron:puantajAktar": (c, a) => taseronKanallari.puantajAktar(c, a),
  "taseron:sgkOku": (c, a) => taseronKanallari.sgkOku(c, a),
  "taseron:faturaOku": (c, a) => taseronKanallari.faturaOku(c, a),
  "taseron:faturaKaydet": (c, a) => taseronKanallari.faturaKaydet(c, a),
  "taseron:faturaSil": (c, a) => taseronKanallari.faturaSil(c, a),
  "mesai:excelOku": (c, a) => mesaiExcelKanallari.excelOku(c, a),
  "mesai:excelOnizle": (c, a) => mesaiExcelKanallari.excelOnizle(c, a),
  "mesai:excelKaydet": (c, a) => mesaiExcelKanallari.excelKaydet(c, a),
  "mesai:excelSil": (c, a) => mesaiExcelKanallari.excelSil(c, a),
  "mesai:onayla": (c, a) => mesaiExcelKanallari.onayla(c, a),
  "mesai:onayGeriAl": (c, a) => mesaiExcelKanallari.onayGeriAl(c, a),
  "isa:ozet": (c, a) => isaKanallari.ozet(c.db, c.kimlik!, a),
  "isa:rapor": (c, a) => isaKanallari.rapor(c.db, c.kimlik!, a),
  "isa:surecKaydet": (c, a) => isaKanallari.surecKaydet(c.db, c.kimlik!, a, c.ip),
  "isa:surecSil": (c, a) => isaKanallari.surecSil(c.db, c.kimlik!, a, c.ip),
  "isa:threadKaydet": (c, a) => isaKanallari.threadKaydet(c.db, c.kimlik!, a, c.ip),
  "isa:threadSil": (c, a) => isaKanallari.threadSil(c.db, c.kimlik!, a, c.ip),
  "isa:pipelineKaydet": (c, a) => isaKanallari.pipelineKaydet(c.db, c.kimlik!, a, c.ip),
  "isa:pipelineSil": (c, a) => isaKanallari.pipelineSil(c.db, c.kimlik!, a, c.ip),
  "isa:adimKaydet": (c, a) => isaKanallari.adimKaydet(c.db, c.kimlik!, a, c.ip),
  "sgkrapor:liste": (c, a) => sgkRaporKanallari.liste(c.db, c.kimlik!, a),
  "sgkrapor:dosyalar": (c) => sgkRaporKanallari.dosyalar(c.db, c.kimlik!),
  "sgkrapor:yenidenOku": (c, a) => sgkRaporKanallari.yenidenOku(c.db, c.kimlik!, a, c.ip),
  "sgkrapor:izneAktar": (c, a) => sgkRaporKanallari.izneAktar(c.db, c.kimlik!, a, c.ip),
  "sgkrapor:izinDuzelt": (c, a) => sgkRaporKanallari.izinDuzelt(c.db, c.kimlik!, a, c.ip),
  "vk:liste": (c) => veriKaynagiKanallari.liste(c.db, c.kimlik!),
  "vk:kaydet": (c, a) => veriKaynagiKanallari.kaydet(c.db, c.kimlik!, a, c.ip),
  "vk:sil": (c, a) => veriKaynagiKanallari.sil(c.db, c.kimlik!, a, c.ip),
  "vk:ayar": (c, a) => veriKaynagiKanallari.ayar(c.db, c.kimlik!, a),
  "vk:test": (c, a) => veriKaynagiKanallari.test(c.db, c.kimlik!, a),
  "vk:suruculer": (c) => veriKaynagiKanallari.suruculer(c.kimlik!),
  "vk:yapi": (c, a) => veriKaynagiKanallari.yapi(c.db, c.kimlik!, a),
  "vk:gozat": (c, a) => veriKaynagiKanallari.gozat(c.db, c.kimlik!, a),
  "vk:cek": (c, a) => veriKaynagiKanallari.cek(c.db, c.kimlik!, a),
  "vk:detay": (c, a) => veriKaynagiKanallari.detay(c.db, c.kimlik!, a),
  "vk:durum": (c, a) => veriKaynagiKanallari.durum(c.db, c.kimlik!, a, c.ip),
  "ucret:personel": (c, a) => ucretKanallari.personel(c, a),
  "ucret:kararlar": (c) => ucretKanallari.kararlar(c),
  "ucret:karar": (c, a) => ucretKanallari.karar(c, a),
  "ucret:kararKaydet": (c, a) => ucretKanallari.kararKaydet(c, a),
  "ucret:kararSil": (c, a) => ucretKanallari.kararSil(c, a),
  "ucret:kararUygula": (c, a) => ucretKanallari.kararUygula(c, a),
  "ucret:kararGeriAl": (c, a) => ucretKanallari.kararGeriAl(c, a),
  "org:sema": (c, a) => organizasyonKanallari.sema(c.db, c.kimlik!, a),
  "org:birimKaydet": (c, a) => organizasyonKanallari.birimKaydet(c.db, c.kimlik!, a, c.ip),
  "org:birimSil": (c, a) => organizasyonKanallari.birimSil(c.db, c.kimlik!, a, c.ip),
  "org:gorevKaydet": (c, a) => organizasyonKanallari.gorevKaydet(c.db, c.kimlik!, a, c.ip),
  "org:gorevSil": (c, a) => organizasyonKanallari.gorevSil(c.db, c.kimlik!, a, c.ip),
  "org:tanimListe": (c, a) => organizasyonKanallari.tanimListe(c.db, c.kimlik!, a),
  "org:tanimKaydet": (c, a) => organizasyonKanallari.tanimKaydet(c.db, c.kimlik!, a, c.ip),
  "org:tanimDurum": (c, a) => organizasyonKanallari.tanimDurum(c.db, c.kimlik!, a, c.ip),
  "org:kontrol": (c, a) => organizasyonKanallari.kontrol(c.db, c.kimlik!, a),
  "org:personelEsle": (c, a) => organizasyonKanallari.personelEsle(c.db, c.kimlik!, a, c.ip),
  "org:sablon": (c) => orgSablonKanali(c.kimlik!, "org"),
  "org:excelOnizle": (c, a) => orgExcelCalistir(c, "org", a, false),
  "org:excelUygula": (c, a) => orgExcelCalistir(c, "org", a, true),
  "isa:sablon": (c) => orgSablonKanali(c.kimlik!, "isa"),
  "isa:excelOnizle": (c, a) => orgExcelCalistir(c, "isa", a, false),
  "isa:excelUygula": (c, a) => orgExcelCalistir(c, "isa", a, true),
  "hukuk:ozet": (c, a) => hukukKanallari.ozet(c.db, c.kimlik!, a),
  "hukuk:arabuluculukOner": (c, a) => hukukKanallari.arabuluculukOner(c.db, c.kimlik!, a),
  "hukuk:arabuluculukKaydet": (c, a) => hukukKanallari.arabuluculukKaydet(c.db, c.kimlik!, a, c.ip),
  "icra:gecmis": (c, a) => icraGecmisKanallari.gecmis(c.db, c.kimlik!, a),
  "icra:kesintiKaydet": (c, a) => icraGecmisKanallari.kesintiKaydet(c.db, c.kimlik!, a, c.ip),
  "icra:kesintiSil": (c, a) => icraGecmisKanallari.kesintiSil(c.db, c.kimlik!, a, c.ip),
  "icra:kapamaYukle": (c, a) => icraGecmisKanallari.kapamaYukle(c, a),
  "icra:kapamaSil": (c, a) => icraGecmisKanallari.kapamaSil(c.db, c.kimlik!, a, c.ip),
  "icra:gecmisExcelOnizle": (c, a) => icraGecmisKanallari.gecmisExcelOnizle(c, a),
  "icra:gecmisExcelUygula": (c, a) => icraGecmisKanallari.gecmisExcelUygula(c, a),
  "finans:ozet": (c, a) => finansKanallari.ozet(c.db, c.kimlik!, a),
  "finans:senkronize": (c, a) => finansKanallari.senkronize(c.db, c.kimlik!, a, c.ip),
  "finans:kaydet": (c, a) => finansKanallari.kaydet(c.db, c.kimlik!, a, c.ip),
  "finans:sil": (c, a) => finansKanallari.sil(c.db, c.kimlik!, a, c.ip),
  "finans:durum": (c, a) => finansKanallari.durum(c.db, c.kimlik!, a, c.ip),
  "finans:hareketEkle": (c, a) => finansKanallari.hareketEkle(c.db, c.kimlik!, a, c.ip),
  "finans:hareketSil": (c, a) => finansKanallari.hareketSil(c.db, c.kimlik!, a, c.ip),
  "finans:topluOde": (c, a) => finansKanallari.topluOde(c.db, c.kimlik!, a, c.ip),
  "finans:maasListesi": (c, a) => finansKanallari.maasListesi(c.db, c.kimlik!, a),
  "muhasebe:tahakkuk": (c, a) => muhasebeKanallari.tahakkuk(c.db, c.kimlik!, a),
  "muhasebe:yanHakListe": (c, a) => muhasebeKanallari.yanHakListe(c.db, c.kimlik!, a),
  "muhasebe:yanHakKaydet": (c, a) => muhasebeKanallari.yanHakKaydet(c.db, c.kimlik!, a, c.ip),
  "muhasebe:yanHakSil": (c, a) => muhasebeKanallari.yanHakSil(c.db, c.kimlik!, a, c.ip),
  "muhasebe:ticariListe": (c, a) => muhasebeKanallari.ticariListe(c.db, c.kimlik!, a),
  "muhasebe:ticariKaydet": (c, a) => muhasebeKanallari.ticariKaydet(c.db, c.kimlik!, a, c.ip),
  "muhasebe:konsolide": (c, a) => muhasebeRaporKanallari.konsolide(c, a),
  "muhasebe:yillik": (c, a) => muhasebeRaporKanallari.yillik(c, a),
  "muhasebe:reel": (c, a) => muhasebeRaporKanallari.reel(c, a),
  "muhasebe:aylikExcel": (c, a) => muhasebeRaporKanallari.aylikExcel(c, a),
  "muhasebe:yillikExcel": (c, a) => muhasebeRaporKanallari.yillikExcel(c, a),
  "muhasebe:ticariToplu": (c, a) => muhasebeKanallari.ticariToplu(c.db, c.kimlik!, a, c.ip),
  "sablon:liste": (c, a) => belgeKanallari.sablonListe(c, a),
  "sablon:ekle": (c, a) => belgeKanallari.sablonEkle(c, a),
  "sablon:guncelle": (c, a) => belgeKanallari.sablonGuncelle(c, a),
  "sablon:dosyaDegistir": (c, a) => belgeKanallari.sablonDosyaDegistir(c, a),
  "sablon:sil": (c, a) => belgeKanallari.sablonSil(c, a),
  "sablon:alanlar": (c, a) => belgeKanallari.sablonAlanlar(c, a),
  "belge:alanlar": async () => belgeKanallari.belgeAlanlar(),
  "pdf:bilgi": (c, a) => pdfKanallari.bilgi(c, a),
  "pdf:birlestir": (c, a) => pdfKanallari.birlestir(c, a),
  "pdf:bol": (c, a) => pdfKanallari.bol(c, a),
  "belge:uret": (c, a) => belgeKanallari.belgeUret(c, a),
  "ozluk:liste": (c, a) => belgeKanallari.ozlukListe(c, a),
  "ozluk:ekle": (c, a) => belgeKanallari.ozlukEkle(c, a, false),
  "kisi:ozlukListe": (c, a) => belgeKanallari.kisiOzlukListe(c, a),
  "kisi:ozlukEkle": (c, a) => belgeKanallari.ozlukEkle(c, a, true),
  "ozluk:guncelle": (c, a) => belgeKanallari.ozlukGuncelle(c, a),
  "ozluk:sil": (c, a) => belgeKanallari.ozlukSil(c, a),
  "rapor:getir": (c, a) => raporKanallari.getir(c.db, c.kimlik!, a),
  "eksikGun:ay": (c, a) => kadroKanallari.eksikGunAy(c, a),
  "eksikGun:onayla": (c, a) => kadroKanallari.eksikGunOnayla(c, a),
  "eksikGun:geriAl": (c, a) => kadroKanallari.eksikGunGeriAl(c, a),
  "puantaj:normKadro": (c, a) => kadroKanallari.normKadro(c, a),
  "puantaj:normKadroAta": (c, a) => kadroKanallari.normKadroAta(c, a),
  "puantaj:izinOnerileri": (c, a) => puantajIzinKanallari.oneriler(c, a),
  "puantaj:izinKarar": (c, a) => puantajIzinKanallari.karar(c, a),
  "puantaj:kadroOnerileri": (c) => kadroKanallari.kadroOnerileri(c),
  "puantaj:kadroKarar": (c, a) => kadroKanallari.kadroKarar(c, a),
  "marka:getir": (c, a) => markaKanallari.getir(c, a),
  "marka:kaydet": (c, a) => markaKanallari.kaydet(c, a),
  "marka:logoKaydet": (c, a) => markaKanallari.logoKaydet(c, a),
  "marka:logoSil": (c, a) => markaKanallari.logoSil(c, a),
  "zirve:dosyaOku": (c, a) => zirveKanallari.dosyaOku(c, a, "karsilastirma"), "zirve:oku": (c, a) => zirveKanallari.oku(c, a),
  "zirve:karsilastir": (c, a) => zirveKanallari.karsilastir(c, a), "zirve:puantajAktar": (c, a) => zirveKanallari.puantajAktar(c, a),
  "aktarim:dosyaOku": (c, a) => zirveKanallari.dosyaOku(c, a, "aktarim"), "aktarim:onizle": (c, a) => zirveKanallari.aktarimOnizle(c, a),
  "aktarim:uygula": (c, a) => zirveKanallari.aktarimUygula(c, a), "aktarim:eslesmeler": (c) => zirveKanallari.eslesmeler(c),
  "aktarim:eslesmeKaydet": (c, a) => zirveKanallari.eslesmeKaydet(c, a), "aktarim:eslesmeSil": (c, a) => zirveKanallari.eslesmeSil(c, a),
  "ice:oku": (c, a) => iceKanallari.oku(c, a),
  "ice:denetle": (c, a) => iceKanallari.denetle(c, a),
  "ice:uygula": (c, a) => iceKanallari.uygula(c, a),
  "ice:sablonBos": (c, a) => iceKanallari.sablonBos(c, a),
  "ice:kayitliListe": (c, a) => iceKanallari.kayitliListe(c, a),
  "ice:eslesmeler": (c) => iceKanallari.eslesmeler(c),
  "ice:eslesmeKaydet": (c, a) => iceKanallari.eslesmeKaydet(c, a),
  "ice:eslesmeSil": (c, a) => iceKanallari.eslesmeSil(c, a),
  "rapor:excel": (c, a) => raporCikti(c, a, "xlsx"),
  "rapor:pdf": (c, a) => raporCikti(c, a, "pdf"),
  "rapor:sablonlar": (c) => raporKanallari.sablonlar(c.db),
  "rapor:sablonKaydet": (c, a) => raporKanallari.sablonKaydet(c.db, c.kimlik!, a, c.ip),
  "rapor:sablonSil": (c, a) => raporKanallari.sablonSil(c.db, c.kimlik!, a, c.ip),
  "mesai:ay": (c, a) => mesaiKanallari.ay(c.db, c.kimlik!, a),
  "mesai:donemler": (c, a) => mesaiKanallari.donemler(c.db, c.kimlik!, a),
  "mesai:kurallarKaydet": (c, a) => mesaiKanallari.kurallarKaydet(c.db, c.kimlik!, a, c.ip),
  "mesai:depoyaYaz": (c, a) => mesaiKanallari.depoyaYaz(c.db, c.kimlik!, a, c.ip),
  "mesai:mahsup": (c, a) => mesaiKanallari.mahsup(c.db, c.kimlik!, a, c.ip),
  "bordro:getir": (c, a) => bordroKanallari.getir(c.db, c.kimlik!, a),
  "bordro:gecmis": (c, a) => bordroKanallari.gecmis(c.db, c.kimlik!, a),
  "bordro:donemAc": (c, a) => bordroKanallari.donemAc(c.db, c.kimlik!, a, c.ip),
  "bordro:puantajKaydet": (c, a) => bordroKanallari.puantajKaydet(c.db, c.kimlik!, a, c.ip),
  "bordro:kisiKilitleri": (c, a) => bordroKanallari.kisiKilitleri(c.db, c.kimlik!, a),
  "bordro:kisiKilidi": (c, a) => bordroKanallari.kisiKilidi(c.db, c.kimlik!, a, c.ip),
  "bordro:kilitle": (c, a) => bordroKanallari.kilitle(c.db, c.kimlik!, a, c.ip),
  "bordro:kilidiAc": (c, a) => bordroKanallari.kilidiAc(c.db, c.kimlik!, a, c.ip),
  "odeme:ay": (c, a) => bordroKanallari.odemeAyi(c.db, c.kimlik!, a),
  "odeme:birinciSabitle": (c, a) => bordroKanallari.odemeBirinciSabitle(c.db, c.kimlik!, a, c.ip),
  "odeme:birinciAc": (c, a) => bordroKanallari.odemeBirinciAc(c.db, c.kimlik!, a, c.ip),
  "cikis:getir": (c, a) => bordroKanallari.cikisGetir(c.db, c.kimlik!, a),
  "cikis:onizle": (c, a) => bordroKanallari.cikisOnizle(c.db, c.kimlik!, a),
  "cikis:kaydet": (c, a) => bordroKanallari.cikisKaydet(c.db, c.kimlik!, a, c.ip),
  "cikis:sil": (c, a) => bordroKanallari.cikisSil(c.db, c.kimlik!, a, c.ip),
  "beyanname:aphb": (c, a) => ciktiKanallari.aphb(c, a),
  "beyanname:muhsgk": (c, a) => ciktiKanallari.muhsgk(c, a),
  "izin:liste": (c, a) => izinOzelKanallari.izinListe(c.db, c.kimlik!, a),
  "avans:liste": (c, a) => izinOzelKanallari.avansListe(c.db, c.kimlik!, a),
  "izin:yillik": (c, a) => izinOzelKanallari.izinYillik(c.db, c.kimlik!, a),
  "izin:gunOner": async (c, a) => izinOzelKanallari.izinGunOner(c.kimlik!, a),
  "personel:yenidenGiris": (c, a) => istihdamKanallari.yenidenGiris(c.db, c.kimlik!, a, c.ip),
  "personel:iseGiris": (c, a) => personelOzelKanallari.iseGiris(c.db, c.kimlik!, a, c.ip),
  "personel:nakil": (c, a) => personelOzelKanallari.nakil(c.db, c.kimlik!, a, c.ip),
  "personel:gecmis": (c, a) => personelOzelKanallari.gecmis(c.db, c.kimlik!, a),
  "personel:gecis": (c, a) => personelGecisKanali(c.db, c.kimlik!, a),
  "personel:gecmisEkle": (c, a) => personelOzelKanallari.gecmisEkle(c.db, c.kimlik!, a, c.ip),
  "personel:gecmisSil": (c, a) => personelOzelKanallari.gecmisSil(c.db, c.kimlik!, a, c.ip).then(() => null),
  "lokasyon:katalog": (c) => lokasyonKanallari.katalog(c.db, c.kimlik!),
  "lokasyon:tipListe": (c) => lokasyonKanallari.tipListe(c.db, c.kimlik!),
  "lokasyon:tipKaydet": (c, a) => lokasyonKanallari.tipKaydet(c.db, c.kimlik!, a, c.ip),
  "lokasyon:tipSil": (c, a) => lokasyonKanallari.tipSil(c.db, c.kimlik!, a, c.ip),
  "lokasyon:grupListe": (c, a) => lokasyonKanallari.grupListe(c.db, c.kimlik!, a),
  "lokasyon:grupKaydet": (c, a) => lokasyonKanallari.grupKaydet(c.db, c.kimlik!, a, c.ip),
  "lokasyon:grupSil": (c, a) => lokasyonKanallari.grupSil(c.db, c.kimlik!, a, c.ip),
  "lokasyon:grupUyeleri": (c, a) => lokasyonKanallari.grupUyeleri(c.db, c.kimlik!, a, c.ip),
  "lokasyon:kaynakListe": (c) => lokasyonKanallari.kaynakListe(c.db, c.kimlik!),
  "lokasyon:kaynakKaydet": (c, a) => lokasyonKanallari.kaynakKaydet(c.db, c.kimlik!, a, c.ip),
  "lokasyon:kaynakSil": (c, a) => lokasyonKanallari.kaynakSil(c.db, c.kimlik!, a, c.ip),
  "lokasyon:eslesmeTablo": (c) => lokasyonKanallari.eslesmeTablo(c.db, c.kimlik!),
  "lokasyon:eslesmeHucreKaydet": (c, a) => lokasyonKanallari.eslesmeHucreKaydet(c.db, c.kimlik!, a, c.ip),
  "lokasyon:eslesmeExcelOku": (c, a) => lokasyonKanallari.eslesmeExcelOku(c, a),
  "lokasyon:eslesmeTopluKaydet": (c, a) => lokasyonKanallari.eslesmeTopluKaydet(c.db, c.kimlik!, a, c.ip),
  "motor:hesapla": async (c, a) => genelKanallar.motorHesapla(c.kimlik!, a),
  "motor:parametreler": async (c) => genelKanallar.motorParametreler(c.kimlik!),
  "denetim:son": (c, a) => genelKanallar.denetimSon(c.db, c.kimlik!, a),
  "denetim:kayit": (c, a) => genelKanallar.denetimKayit(c.db, c.kimlik!, a),
  "bordro:yilKilidi": (c, a) => genelKanallar.yilKilidi(c.db, c.kimlik!, a, c.ip),
  "ozet:ana": (c, a) => anaOzet(c.db, c.kimlik!, a),
  "ozet:ayrinti": (c, a) => anaOzetAyrinti(c.db, c.kimlik!, a),
  "kisi:liste": (c) => kisiKanallari.liste(c.db, c.kimlik!),
  "kisi:tcAra": (c, a) => kisiKanallari.tcAra(c.db, c.kimlik!, a),
  "kisi:istihdamlar": (c, a) => kisiKanallari.istihdamlar(c.db, c.kimlik!, a),
  "kisi:kaydet": (c, a) => kisiKanallari.kaydet(c.db, c.kimlik!, a, c.ip),
  "kisi:sil": (c, a) => kisiKanallari.sil(c.db, c.kimlik!, a, c.ip),
  "cikti:baslat": (c, a) => ciktiKanallari.baslat(c, a),
  "cikti:durum": (c, a) => ciktiKanallari.durum(c, a),
  "cikti:liste": (c) => ciktiKanallari.liste(c),
  "google:durum": (c) => googleKanallari.durum(c),
  "google:yonetimOzet": (c) => googleKanallari.yonetimOzet(c),
  "google:ayarKaydet": (c, a) => googleKanallari.ayarKaydet(c, a),
  "google:baglantiBaslat": (c) => googleKanallari.baglantiBaslat(c),
  "google:baglantiKes": (c) => googleKanallari.baglantiKes(c),
  "google:test": (c) => googleKanallari.test(c),
  "google:gmailGonder": (c, a) => googleKanallari.gmailGonder(c, a),
  "google:driveListe": (c, a) => googleKanallari.driveListe(c, a),
  "google:driveDokumanAktar": (c, a) => googleKanallari.driveDokumanAktar(c, a),
  "google:takvimListe": (c) => googleKanallari.takvimListe(c),
  "google:takvimEtkinlikler": (c, a) => googleKanallari.takvimEtkinlikler(c, a),
  "google:takvimEsitle": (c, a) => googleKanallari.takvimEsitle(c, a),
  "google:sheetsAktar": (c, a) => googleKanallari.sheetsAktar(c, a),
  "google:sheetsOku": (c, a) => googleKanallari.sheetsOku(c, a),
  "python:tabloOku": (c, a) => sistemKanallari.tabloOku(c, a),
  "python:excelOzet": (c, a) => sistemKanallari.excelOzet(c, a),
  "uygulama:veriKontrol": (c) => sistemKanallari.veriKontrol(c),
  "uygulama:gunluk": (c, a) => sistemKanallari.gunluk(c, a),
  "uygulama:yedekler": () => sistemKanallari.yedekler(),
  "uygulama:yedekAl": (c) => sistemKanallari.yedekAl(c),
  "odeme:kalemSirasi": (c, a) => bordroKanallari.odemeKalemSirasi(c.db, c.kimlik!, a, c.ip),
  "odeme:eksiGeriAl": (c, a) => bordroKanallari.odemeEksiGeriAl(c.db, c.kimlik!, a, c.ip),
  "odeme:eksiCoz": (c, a) => bordroKanallari.odemeEksiCoz(c.db, c.kimlik!, a, c.ip),
};

// Otomasyon kancası: asıl işlem başarıyla bitince olayı bekleyen akışlar başlar (hata yutulur, asıl işlem etkilenmez).
for (const kanal of OTOMASYON_KANCALARI) {
  const asil = KANALLAR[kanal];
  if (asil) KANALLAR[kanal] = async (c, a) => { const s = await asil(c, a); await otomasyonOlayi(c, kanal, a, s); return s; };
}

export const rpcRotasi: Rota = {
  yontem: "POST",
  desen: "/api/rpc/:kanal",
  async yurut(c) {
    const kanal = c.params.kanal!;
    if (!Object.hasOwn(KANALLAR, kanal)) throw new HttpHatasi(404, "kanal-yok", `Bilinmeyen kanal: ${kanal}`);
    // Merkezî izin kapısı: kanalın katalogdaki tüm izinleri AÇIK olmalı; kaydı olmayan kanal kapalıdır.
    const kanalIzni = KANAL_IZIN[kanal];
    if (!kanalIzni) throw new HttpHatasi(403, "izin-yok", `Bu kanal için yetki tanımı yok (${kanal})`);
    for (const iz of kanalIzni.gerek) if (!izinVar(c.kimlik!, iz)) throw new HttpHatasi(403, "izin-yok", `Bu işlem için izniniz yok (${iz})`);
    const g = await c.govde<{ a?: unknown }>();
    if (g.a !== undefined && !Array.isArray(g.a)) throw new HttpHatasi(400, "gecersiz-govde", "a bir dizi olmalı");
    const sonuc = await KANALLAR[kanal]!(c, (g.a as unknown[]) ?? []);
    jsonYanit(c.yanit, 200, { sonuc: sonuc ?? null });
  },
};
