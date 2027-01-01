/**
 * Ana süreç <-> arayüz sözleşmesi. Her anahtar bir IPC kanalıdır (ipcMain.handle / ipcRenderer.invoke).
 * Decimal değerler IPC'de metin olarak taşınır; para DB'de kuruş (tam sayı).
 */
import type { BordroGirdi, PrimParametre } from "@bordro/motor";
import type { TazminatGirdi, TazminatHesabi, TazminatBordrosu } from '@bordro/db/tazminat-tipler';
export type { TazminatGirdi, TazminatHesabi, TazminatBordrosu } from '@bordro/db/tazminat-tipler';
import type { KayitliSorgu, KayitliSorguGirdi, ModelSonucu, ModelSorgusu, OlcuTanimi, OlcuTanimiGirdi, Pano, PanoGirdi } from "@bordro/db/veri-modeli";
import type {
  AktarimOnizleme, AktarimPersonel, GecisBilgisi, KontrolSonucu, KarsilastirmaSecenekleri, KarsilastirmaSonucu, PuantajAktarimSonucu, AphbVerisi, RaporSablonu, RaporTablosu, OzlukBelgesi, OzlukTakibi, SablonBilgisi, SablonTasarimi, StudyoTarifi, StudyoBelge, StudyoBelgeDurumu, EvrakKaydi, IcKontrolRaporu, StudyoSemaOzeti, StudyoSema, CikisGirdi, MuhsgkVerisi, CikisHesabi, SemaBilgisi, SorguSonucu, YillikIzinDurumu, PersonelBaglami, AktarimSonucu, AktarimSube, BordroDonemi, BordroSatiri, PuantajGirdi, PuantajKaydi, PersonelBordroOzeti, AnaOzet, AnaOzetAyrinti, IceDenetim, IceSablon, IceSecim, IceSonuc, IceTur, MarkaAyari, PdksAktarim, PdksAlanEslesme, PdksBicim, PdksEslesme, PdksEslesmeyenLokasyon, PdksExcelDosyaOzeti, PdksGunGrubu, PdksKadroOnerisi, PdksKadroTasimaGirdi, PdksOkumaSecenegi, PdksOnizleme, PdksSablon, PdksSonuc, PuantajAyi, PuantajDuzeltme, PuantajKisiGun, MutabakatOzeti, NormKadroOzeti, NormTalep, NormTalepDurum, NormTalepOncelik, NormTrendNoktasi, NormKararKaydi, NormExcelOnizleme, NormCiktiSonuc, KadroOneriKarari, PuantajIzinOnerisi, PuantajIzinSecimi, PuantajIzinSonucu,
  ZirveEslesme, ZirveExcelDosyaOzeti, ZirveOkumaSecenegi, ZirveSablon,
  TaseronDonemHesabi, TaseronFaturaDosyasi, TaseronFaturaGirdisi, TaseronFaturaSatiri, TaseronOzeti, TaseronParametreleri,
  TaseronPuantajOnizleme, TaseronSgkMutabakati, TaseronYerEslesmesi,
} from "@bordro/db/tipler";
import type {
  ApiAnahtarGirdisi, ApiGunlukSatiri, ApiGrubu, ApiOzeti, ApiYeniAnahtar, ModulOnerisiSatiri, OneriCakismasi, SatisDosyaOkuma, SatisDosyasi, SatisDosyaTuru, SatisGunUrunu, SatisUrunGrubu, SatisUrunOzeti, SatisKisiAyi, SatisKisisi, SatisMagazasi, SatisPerformansi, PrimAktarimSonucu, PrimAlanMuduru, PrimAyi, PrimBolgeMagazaOzeti, PrimDegisenHucre, PrimDestekMagaza, PrimGecmisAyi, PrimGirisOzeti, PrimKotaDenemesi, PrimListeTuru, PrimGorevGirdisi, PrimHucreSonucu, PrimMagazaGirdisi, PrimOdemeDagitimGirdisi, PrimOdemeHedefi, PrimOdemeSatiri, PrimOnizleme, PrimOzelSatisSatiri, PrimParametreDonemi, PrimSatirTuru, PrimSayimHareketi,
  MultinetKartExcelDosya, MultinetKartExcelOnizleme, MultinetKartGecmisSatiri, MultinetKartSatiri, MultinetYuklemeKontrolu, MultinetYuklemeTuru, YemekAyrilisSatiri,
  YanHakTarifeSatiri, YemekBakiyeSatiri, YemekYuklemeOzeti,
  YemekEkSatiri, YemekEkGirdi, YemekEkTuru, MultinetSiparisGirdi, MultinetSiparisOzeti, MultinetBakiyeRaporu, YanHakTarifeGirdi,
} from "@bordro/db/tipler";
import type { BordroCiktiTasarimi, BordroKilitHedefi } from "@bordro/db/tipler";
import type { PrimDuzenlemeAlani, PrimBolgeAktarimSonucu } from "@bordro/db/tipler";
export type { PrimAyModu, PrimDuzenlemeAlani, PrimBolgeGrubu, PrimBolgeAktarimSonucu } from "@bordro/db/tipler";
import type { BelgeDenetimi, BelgeDetayi, BelgeHedef, BelgeOnaySecenegi, BelgeOnaySonucu, BelgeSablonTanimi, BelgeSablonu, BelgeSonucu, GelenBelge } from "@bordro/db/belge-okuyucu";
import type { AyrilmaSatiri, Hazirlik, KariyerAdayi, KariyerAdimGirdisi, KariyerAdimi, KritikGorev, KritikGorevGirdisi, PerformansGirdisi, PerformansSatiri } from "@bordro/db/kariyer";
import type { GorevSatiri, Tahakkuk, UcretBandi, UcretYapisi } from "@bordro/db/ucret-bant";
import type { UcretKarari, UcretKararOzeti, UcretPersoneli, ZamGirdisi } from "@bordro/db/ucret-zam";
import type { ButceHedefi, PrimCalismaGirdisi, PrimCalismaKapsami, PrimCalismaKopyaGirdisi, PrimCalismaOzeti, PrimCalismaSecenekleri, PrimCalismasi, PrimCalismaTuru, PrimCiktiSecenek, PrimExcelOnizleme, PrimMaliyetAnalizi, PrimSenaryoKiyasSonucu } from "@bordro/db/prim-calisma";
import type { YanHakAyi, YanHakExcelSonucu, YanHakExcelTuru, YanHakTablosu } from "@bordro/db/yan-hak-kayit";
import type { AkisCizimi, AkisDetayi, AkisGirdisi, AkisKarari, AkisOnerisi, AkisOzeti, AkisSecenekleri, Alan, CalismaDetayi, CalismaOzeti, DenemeSonucu, Deger, KararSonucu } from "@bordro/db/akis";
import type { Avans, Izin, KayitTablolari, TabloAdi } from "./tablolar";

export type { AnaOzet, AnaOzetAyrinti, AylikTrendSatiri, FirmaAyOzeti, SubeAyOzeti, AnaOzetHareket, AnaOzetIzinHareketi, IceTur, KontrolSonucu, KarsilastirmaSecenekleri, KarsilastirmaSonucu, PuantajAktarimSonucu, AphbVerisi, OzlukBelgesi, OzlukTakibi, OzlukTakipSatiri, SablonBilgisi, SablonTasarimi, StudyoTarifi, StudyoBelge, StudyoBelgeDurumu, StudyoBelgeGecmisOgesi, EvrakKaydi, IcKontrolBulgusu, IcKontrolRaporu, StudyoSemaOzeti, StudyoSema, RaporGrafik, RaporKolonu, RaporKpi, RaporSablonu, RaporTablosu, BordroDonemi, BordroSatiri, PersonelBordroOzeti, CikisGirdi, MuhsgkVerisi, CikisHesabi, DonemDurumu, PuantajGirdi, PuantajKaydi, SemaBilgisi, SemaNesnesi, SorguSonucu, MarkaAyari, ZirveEslesme, ZirveExcelDosyaOzeti, ZirveOkumaSecenegi, ZirveSablon } from "@bordro/db/tipler";

export type {
  ApiAnahtarGirdisi, ApiAnahtarSatiri, ApiGunlukSatiri, ApiGrubu, ApiOzeti, ApiYeniAnahtar, ModulOnerisiSatiri, OneriCakismasi, SatisDosyaOkuma, SatisDosyasi, SatisDosyaTuru, SatisGunUrunu, SatisUrunGrubu, SatisUrunOzeti, SatisKisiAyi, SatisKisisi, SatisMagazasi, SatisPerformansi, PrimAktarimSonucu, PrimAlanMuduru, PrimAyi, PrimBolgeMagazaOzeti, PrimDegisenHucre, PrimDestekMagaza, PrimGecmisAyi, PrimGirisOzeti, PrimKotaDenemesi, PrimListeTuru, PrimEslesmeyen, PrimGorevGirdisi, PrimHucreSonucu, PrimKisiMagazasi, PrimKisiSatiri, PrimMagazaGirdisi, PrimMagazaSatiri, PrimMudursuzMagaza, PrimOdemeDagitimGirdisi, PrimOdemeHedefi, PrimOdemeSatiri, PrimOnizleme, PrimOzelSatisSatiri, PrimParametreDonemi, PrimRotasyonUyarisi, PrimRotasyonYeri, PrimSayimHareketi,
} from "@bordro/db/tipler";
export type {
  YanHakTarifeSatiri, YemekBakiyeSatiri, YemekGrubu, YemekYuklemeDurumu, YemekYuklemeOzeti, YemekYuklemeSatiri, YolBolgesi,
  YemekEkSatiri, YemekEkGirdi, YemekEkTuru, MultinetSiparis, MultinetSiparisGirdi, MultinetSiparisOzeti, MultinetBakiyeRaporu, YanHakTarifeGirdi,
} from "@bordro/db/tipler";
export type {
  MesaiAyi, MesaiBicimi, MesaiExcelEslesme, MesaiExcelOnizleme, MesaiExcelOnizlemeSatiri, MesaiKaynagi,
  MesaiKurallari, MesaiOnayBilgisi, MesaiOzelKural, MesaiSatiri,
} from "@bordro/db/tipler";
export type {
  BankaOdemeTuru, EksiKararTuru, OdemeAyi, OdemeEksiKarar, OdemeKalemDurumu, OdemeSatiri, OdemeSirasi,
} from "@bordro/db/tipler";
export type {
  TaseronDonemHesabi, TaseronDonemOzeti, TaseronFaturaDosyasi, TaseronFaturaGirdisi, TaseronFaturaSatiri, TaseronFirmaSatiri, TaseronHesapBirimi,
  TaseronHesapSatiri, TaseronHesapSonucu, TaseronMesaiYuvarlama, TaseronOzeti, TaseronParametreleri, TaseronPuantajOnizleme, TaseronTeklif,
  TaseronPuantajSatiri, TaseronSgkMutabakatSatiri, TaseronSgkMutabakati, TaseronSozlesmeSatiri, TaseronSurumu, TaseronYerEslesmesi,
} from "@bordro/db/tipler";
export type {
  ArabulucuUcretPayi, ArabuluculukBordroMutabakat, ArabuluculukDurumu, ArabuluculukKalem, ArabuluculukKalemKaynagi,
  ArabuluculukKalemTuru, ArabuluculukKalemYonu, ArabuluculukKayitGirdi, ArabuluculukOneri, ArabuluculukSatiri,
  ArabuluculukVade, HukukOzeti, HukukSuresi, IcraDurumu, IcraTakipSatiri,
} from "@bordro/db/tipler";
export type {
  FinansAyAkisi, FinansFiltre, FinansHareketGirdi, FinansHareketSatiri, FinansKategoriOzeti, FinansKaynakTuru,
  FinansOdemeDurumu, FinansOdemeGirdi, FinansOdemeSatiri, FinansOdemeTuru, FinansOzeti, FinansSenkronSonucu,
  MaasListesiDurumu, MaasListesiFinansBag, MaasListesiGrupOzeti, MaasListesiIbanDurumu, MaasListesiSatiri, MaasListesiVerisi,
  BankaHesapDurumu, MaasOdemeBloke, MaasOdemeDonemVerisi, MaasOdemeEtkinBloke, MaasOdemeGrupOzeti, MaasOdemeHucre,
  MaasOdemeKaynagi, MaasOdemeSatiri, MaasOdemeSutunu, OdemeKoduGirdi, OdemeKoduSatiri,
} from "@bordro/db/tipler";
export type {
  DepartmanAyMaliyet, KesintiSatiri, KonsolideMaliyetVerisi, KonsolideMetrik, LokasyonBirim, LokasyonDurum,
  LokasyonEslesmeExcelOnizleme, LokasyonEslesmeExcelSonuc, LokasyonEslesmeSatiri, LokasyonEslesmeTablosu,
  LokasyonGrup, LokasyonGrupDetay, LokasyonGrupGirdi, LokasyonKatalogSatiri, LokasyonKaynak, LokasyonTipi, LokasyonTipiGirdi,
  MaliyetTicariGirdi, MaliyetTicariSatiri, MaliyetYanHakGirdi, MaliyetYanHakSatiri,
  ReelMaliyetDagilimi, ReelMaliyetSatiri, ReelMaliyetVerisi, TahakkukKesintiVerisi, TahakkukSatiri,
  TazminatDokumSatiri, YillikMaliyetVerisi,
} from "@bordro/db/tipler";
import type {
  ArabuluculukKayitGirdi, ArabuluculukOneri, BankaOdemeTuru, FinansFiltre, FinansHareketGirdi, FinansOdemeGirdi,
  FinansOzeti, FinansSenkronSonucu, HukukOzeti, KonsolideMaliyetVerisi, LokasyonDurum,
  LokasyonEslesmeExcelOnizleme, LokasyonEslesmeExcelSonuc, LokasyonEslesmeTablosu,
  LokasyonGrupDetay, LokasyonGrupGirdi, LokasyonKatalogSatiri, LokasyonKaynak, LokasyonTipi, LokasyonTipiGirdi, MaasListesiVerisi,
  MaasOdemeBloke, MaasOdemeDonemVerisi, MaasOdemeKaynagi, OdemeKoduGirdi, OdemeKoduSatiri,
  MaliyetTicariGirdi, MaliyetTicariSatiri, MaliyetYanHakGirdi, MaliyetYanHakSatiri, MesaiAyi, MesaiExcelEslesme,
  MesaiExcelOnizleme, MesaiKurallari, MesaiOzelKural, OdemeAyi, OdemeSirasi, ReelMaliyetDagilimi, ReelMaliyetVerisi, TahakkukKesintiVerisi,
  YillikMaliyetVerisi,
} from "@bordro/db/tipler";
export type {
  KisiDurumu, KisiGirdi, KisiIstihdamSatiri, KisiOzeti, KisiTcSonucu,
  PersonelGecmisGirdi, PersonelGecmisKaynagi, PersonelGecmisSatiri, PersonelGecmisTuru,
  PersonelIseGirisGirdi,
} from "@bordro/db/tipler";
import type {
  KisiGirdi, KisiIstihdamSatiri, KisiOzeti, KisiTcSonucu,
  PersonelGecmisGirdi, PersonelGecmisSatiri, PersonelIseGirisGirdi, PersonelNakilGirdi,
} from "@bordro/db/tipler";
export type { PdksAktarim, PdksAlanEslesme, PdksBicim, PdksEslesme, PdksEslesmeyenLokasyon, PdksExcelDosyaOzeti, PdksGunGrubu, PdksKadroOnerisi, PdksKadroTasimaGirdi, PdksOkumaSecenegi, PdksOnizleme, PdksSablon, PdksSonuc, PuantajIzinOnerisi, PuantajIzinSecimi, PuantajAyi, PuantajAyKisi, PuantajDuzeltme, PuantajGun, PuantajKisiGun } from "@bordro/db/tipler";
export type { BordroCiktiTasarimi } from "@bordro/db/tipler";
export * from "./tablolar";

export type Mod = "duzenle" | "goruntule";

export interface UygulamaBilgisi {
  surum: string;
  mod: Mod;
  vtYolu: string;
  vtSurum: number;
  kullanici: string;
  kopyaKlasoru: string | null;
  sonKopya: string | null;
  electron: string;
  node: string;
}

/** Kullanıcının bilgisayarına özel ayarlar (ayarlar.json); değişiklikler yeniden başlatınca geçerli olur. */
export interface Ayarlar {
  mod: Mod;
  kullanici: string;
  /** Görüntüleyici kopyalarının yazıldığı/okunduğu ortak klasör. */
  kopyaKlasoru: string | null;
  kopyaAraligiDk: number;
  /** Otomatik günlük yedek sayısı (en eskiler silinir). */
  yedekSayisi: number;
}

export interface YedekBilgisi {
  dosya: string;
  zaman: string;
  boyut: number;
}

export interface DenetimKaydi {
  id: number;
  zaman: string;
  kullanici: string;
  tablo: string;
  kayit_id: number;
  islem: string;
  eski: string | null;
  yeni: string | null;
}

/** Motor sonucu, Decimal alanları metne çevrilmiş. */
export type SonucJson = Record<string, string | Array<Record<string, string | boolean>>>;
export type GirdiJson = Omit<BordroGirdi, "ucret"> & { ucret: string };

/** Motorun yasal parametre seti (Decimal'ler metin). Salt okunur gösterim için. */
export interface ParametreJson {
  baslangic: string;
  asgariBrut: string;
  asgariGvMatrahi: string;
  sgkTaban: string;
  sgkTavan: string;
  gvDilimleri: Array<[string, string]>;
  damgaOrani: string;
  engelliIndirim: Record<"1" | "2" | "3", string>;
  gruplar: Record<string, { isciSgk: string; isciIssizlik: string; isverenSgk: string; isverenIssizlik: string }>;
  fmGunlukSaat: string;
  kaynak: string;
}

export interface PythonPing {
  surum: string;
  python: string;
  yontemler: string[];
}

/** Maaş Çalışmaları > Python betiği: kaynak tablolar pandas DataFrame olarak verilir; çıktı yalnız ekranda gösterilir (DB'ye yazılmaz). */
export interface BetikKaynak { ad: string; takma?: string; basliklar: string[]; satirlar: Array<Array<string | number | null>> }
export interface BetikSonuc {
  stdout: string;
  hata: string | null;
  grafikler: string[];
  /** `sonuc` ve `cikti["ad"]` ile verilen DataFrame'ler. */
  tablolar: Array<{ ad: string; basliklar: string[]; satirlar: Array<Array<string | number | null>>; kesildi: boolean }>;
  /** `yaz["Hedef Yapıt"] = df` ile istenen yazımlar: kullanıcı onaylayınca çalışma alanındaki tabloya uygulanır (kesilmez). */
  yazimlar: Array<{ ad: string; basliklar: string[]; satirlar: Array<Array<string | number | null>>; kesildi: boolean }>;
}
/** Maaş Çalışmaları > Tablo içe aktarma (xlsx/csv): dosyadaki her sayfa. */
export interface TabloDosyasi { dosya: string; sayfalar: Array<{ ad: string; basliklar: string[]; satirlar: Array<Array<string | number | null>>; kesildi: boolean }> }

export interface ExcelOzet {
  dosya: string;
  sayfalar: Array<{ ad: string; sutunlar: string[]; satir_sayisi: number }>;
}

type Filtre = Record<string, string | number | null>;

export interface Api {
  "uygulama:bilgi": () => UygulamaBilgisi;
  "uygulama:kopyaAl": () => string | null;
  "uygulama:yedekAl": () => YedekBilgisi;
  "uygulama:yedekler": () => YedekBilgisi[];
  "ayar:oku": () => Ayarlar;
  "ayar:kaydet": (ayar: Ayarlar) => void;
  "motor:hesapla": (girdi: GirdiJson) => SonucJson;
  "motor:parametreler": () => { setler: ParametreJson[]; kidemTavani: Array<[string, string | null]> };
  "kayit:liste": <T extends TabloAdi>(tablo: T, filtre?: Filtre, sira?: string[]) => KayitTablolari[T][];
  "bordro:getir": (firmaId: number, yil: number, ay: number) => BordroDonemi;
  "bordro:gecmis": (personelId: number) => PersonelBordroOzeti[];
  "ozet:ana": (yil: number, ay: number) => AnaOzet;
  "ozet:ayrinti": (yil: number, ay: number, firmaId?: number | null) => AnaOzetAyrinti;
  "ozet:duzenGetir": () => AnaSayfaDuzen | null;
  "ozet:duzenKaydet": (duzen: AnaSayfaDuzen) => AnaSayfaDuzen;
  "ozet:widgetTamamenSil": (tasarimId: string) => AnaSayfaDuzen;
  "ozet:widgetVeri": (yil: number, ay: number, firmaId: number | null, anahtarlar: string[]) => AnaWidgetVeriPaketi;
  "bordro:puantajKaydet": (firmaId: number, yil: number, ay: number, kayitlar: PuantajKaydi[]) => BordroSatiri[];
  "bordro:yilKilidi": (firmaId: number, yil: number, kilitle: boolean) => number[];
  "bordro:kisiKilitleri": (firmaId: number, yil: number, ay: number) => number[];
  "bordro:kisiKilidi": (firmaId: number, yil: number, ay: number, hedef: BordroKilitHedefi, kilitle: boolean) => void;
  "bordro:kilitle": (firmaId: number, yil: number, ay: number) => void;
  "bordro:kilidiAc": (firmaId: number, yil: number, ay: number) => void;
  /** PDF/Excel üretir, kaydetme penceresi açar; iptalde null. */
  "bordro:cikti": (
    firmaId: number,
    yil: number,
    ay: number,
    tur: "dokum" | "pusula" | "excel",
    personelIdler?: number[],
    tasarim?: BordroCiktiTasarimi,
  ) => string | null;
  /** İkinci ödeme takibi (tek bordro, iki ödeme). */
  "odeme:ay": (firmaId: number, yil: number, ay: number) => OdemeAyi;
  "odeme:kalemSirasi": (firmaId: number, yil: number, ay: number, personelId: number, kalemAdi: string, sira: OdemeSirasi | null) => void;
  "odeme:birinciSabitle": (firmaId: number, yil: number, ay: number, kayitlar: Array<{ personelId: number; tutarKurus?: number }>) => { sabitlenen: number; toplamKurus: number };
  "odeme:birinciAc": (firmaId: number, yil: number, ay: number, personelIdler: number[]) => { acilan: number };
  "odeme:eksiCoz": (firmaId: number, yil: number, ay: number, secim: { personelId: number; tur: "AVANS"; kesintiDonemi?: string } | { personelId: number; tur: "TAMAMLA"; kalem?: string }) => void;
  "odeme:eksiGeriAl": (firmaId: number, yil: number, ay: number, personelIdler: number[]) => { geriAlinan: number };
  "kayit:ekle": <T extends TabloAdi>(tablo: T, kayit: Partial<KayitTablolari[T]>) => number;
  "kayit:guncelle": <T extends TabloAdi>(tablo: T, id: number, degisiklik: Partial<KayitTablolari[T]>) => void;
  "kayit:sil": (tablo: TabloAdi, id: number) => void;
  "denetim:son": (adet: number) => DenetimKaydi[];
  "denetim:kayit": (tablo: TabloAdi, id: number) => DenetimKaydi[];
  /** Zirve bordro Excel'ini Python ile sayfa/başlık/örnek bazında okur (yazmaz). */
  "aktarim:dosyaOku": (yol: string, sayfa?: string, baslikSatiri?: number) => ZirveExcelDosyaOzeti;
  /** Zirve bordro Excel'ini Python ile okur, firmadaki kayıtlarla karşılaştırır (yazmaz). */
  "aktarim:onizle": (firmaId: number | null, yol: string, baslangic?: string, secenek?: ZirveOkumaSecenegi) => AktarimOnizleme;
  /** Önce yedek alır, sonra seçilen personeli tek işlemde yazar. */
  "aktarim:uygula": (firmaId: number | null, baslangic: string, subeler: AktarimSube[], personeller: AktarimPersonel[]) => AktarimSonucu & { yedek: string };
  /** Zirve sütun eşleştirme şablonları. */
  "aktarim:eslesmeler": () => ZirveSablon[];
  "aktarim:eslesmeKaydet": (sablon: ZirveSablon) => void;
  "aktarim:eslesmeSil": (tur: ZirveSablon["tur"], ad: string) => void;
  /** Faz 10 sağlamlık: veri kontrolü (bütünlük + tutarlılık kuralları, yalnız okur). */
  "uygulama:veriKontrol": () => KontrolSonucu[];
  /** Uygulama günlüğünün son satırları (electron-log dosyası). */
  "uygulama:gunluk": (satir: number) => { yol: string; satirlar: string[] };
  "uygulama:gunlukGoster": () => void;
  /** Pencere başlığı ve sistem pencereleri için açık/koyu tercihi */
  "uygulama:temaModu": (mod: "acik" | "koyu" | "sistem") => void;
  /** Seçilen yerel yedeği geri yükler: önce mevcut veritabanının yedeği alınır; pencereler yenilenir. */
  "uygulama:geriYukle": (dosya: string) => { oncekiYedek: string };
  /** Yeniden işe giriş: kartın (çıkışlı) dönemi geçmişe taşınır, kart yeni girişle açılır. */
  "personel:yenidenGiris": (personelId: number, yeniGiris: string) => void;
  /** Kişi Kartı (TC ile benzersiz) ve Personel Geçmişi kanalları. */
  "kisi:liste": () => KisiOzeti[];
  "kisi:tcAra": (tc: string) => KisiTcSonucu | null;
  "kisi:kaydet": (veri: Partial<KisiGirdi>, id?: number) => number;
  "kisi:sil": (id: number) => void;
  "kisi:istihdamlar": (kisiId: number) => KisiIstihdamSatiri[];
  "kisi:ozlukListe": (kisiId: number) => OzlukBelgesi[];
  "kisi:ozlukEkle": (kisiId: number, tur: string, tarih: string) => number;
  "personel:iseGiris": (girdi: PersonelIseGirisGirdi) => { personelId: number; kisiId: number };
  "personel:nakil": (personelId: number, girdi: PersonelNakilGirdi) => { personelId: number };
  "personel:gecmis": (personelId: number) => PersonelGecmisSatiri[];
  "personel:gecis": (personelId: number) => GecisBilgisi;
  "personel:gecmisEkle": (personelId: number, girdi: PersonelGecmisGirdi) => number;
  "personel:gecmisSil": (id: number) => void;
  /** Faz 10: Zirve bordro Excel'ini sütun eşleştirme için okur (yazmaz). */
  "zirve:dosyaOku": (yol: string, sayfa?: string, baslikSatiri?: number) => ZirveExcelDosyaOzeti;
  /** Faz 10: Zirve bordro Excel'ini karşılaştırma için okur (Python), ana süreçte saklar; anahtar = dosya yolu. */
  "zirve:oku": (yol: string, secenek?: ZirveOkumaSecenegi) => ZirveDosyaOzeti;
  /** Okunan Zirve verisini programın bordrosuyla kişi-ay karşılaştırır (yazmaz). */
  "zirve:karsilastir": (firmaId: number | null, anahtar: string, secenek: KarsilastirmaSecenekleri) => KarsilastirmaSonucu;
  /** Önce yedek alır; Zirve puantajını seçilen aylara sırayla yazar (kilitli aylar atlanır). */
  "zirve:puantajAktar": (firmaId: number, anahtar: string, donemler: string[]) => PuantajAktarimSonucu & { yedek: string };
  /** Yıl içindeki izinler / avanslar (personel adı, firma, SGK şubesi ve kadro lokasyonuyla). firmaId null = tüm firmalar. */
  "izin:liste": (firmaId: number | null, yil: number) => Array<Izin & PersonelBaglami>;
  "avans:liste": (firmaId: number | null, yil: number) => Array<Avans & PersonelBaglami>;
  /** Yıllık izin hakkı / kullanılan / kalan (tarih itibarıyla; personelId verilirse yalnız o). firmaId null = tüm firmalar. */
  "izin:yillik": (firmaId: number | null, tarih: string, personelId?: number) => YillikIzinDurumu[];
  /** Önerilen izin günü (yıllıkta iş günü). */
  "izin:gunOner": (tur: string, baslangic: string, bitis: string) => number;
  /** İşten çıkış: kayıtlı hesap (yoksa null), önizleme (yazmaz), kaydet (kartı da günceller), geri al, PDF döküm. */
  "cikis:getir": (personelId: number) => CikisHesabi | null;
  "tazminat:eskiTaslak": (personelId:number,tarih:string) => TazminatBordrosu;
  "tazminat:sil": (id:number,surum:number) => null;
  "tazminat:onizle": (girdi:TazminatGirdi) => TazminatHesabi;
  "tazminat:liste": (firmaId:number|null,donem:string) => TazminatBordrosu[];
  "tazminat:getir": (id:number) => TazminatBordrosu;
  "tazminat:kaydet": (girdi:TazminatGirdi,id:number|null,surum:number|null) => TazminatBordrosu;
  "tazminat:durum": (id:number,surum:number,durum:'TASLAK'|'KESINLESEN') => TazminatBordrosu;
  "cikis:onizle": (personelId: number, girdi: CikisGirdi) => CikisHesabi;
  "cikis:kaydet": (personelId: number, girdi: CikisGirdi) => CikisHesabi;
  "cikis:sil": (personelId: number) => void;
  "cikis:dokum": (personelId: number) => string | null;
  /** Beyannameler: e-Bildirge (APHB) verisi, MuhSGK özeti; XML: klasör seçtirir, şube başına bir dosya (subeId null = tümü). */
  "beyanname:aphb": (firmaId: number, yil: number, ay: number) => AphbVerisi;
  "beyanname:muhsgk": (firmaId: number, yil: number, ay: number) => MuhsgkVerisi;
  "beyanname:aphbXml": (firmaId: number, yil: number, ay: number, subeId: number | null) => string[] | null;
  /** Raporlar (Faz 9 / 9b). Dönemler "YYYY-AA", tarihler "YYYY-AA-GG". `firmaId = null` tüm firmalar. */
  "rapor:getir": (firmaId: number | null, istek: RaporIstegi) => RaporTablosu;
  /** Rapor tablosunu Excel'e yazar (kaydetme yeri sorulur); iptal = null. */
  "rapor:excel": (firmaId: number | null, rapor: RaporTablosu, seciliKolonlar?: string[]) => string | null;
  /** Antetli PDF çıktısı; iptal = null. */
  "rapor:pdf": (firmaId: number | null, rapor: RaporTablosu, seciliKolonlar?: string[]) => string | null;
  /** Terminal çıktısını (komut + satırlar) monospace terminal biçiminde PDF yapar; kayıt penceresi açar, iptal = null. */
  "terminal:pdf": (komut: string, satirlar: Array<{ t: string; m: string }>, secenek?: { dikey?: boolean; acik?: boolean }) => string | null;
  "rapor:sablonlar": () => RaporSablonu[];
  "rapor:sablonKaydet": (sablon: RaporSablonu) => RaporSablonu[];
  "rapor:sablonSil": (id: string) => RaporSablonu[];
  /** MuhSGK GİB e-Beyanname XML'i (ISO-8859-9); kaydetme yeri sorulur. İptal = null. */
  /** Birden çok firmanın resmi XML'leri tek klasöre, firma ve işyeri başına ayrı dosyalarla (Tüm firmalar). */
  "beyanname:xmlToplu": (firmaIdler: number[], yil: number, ay: number) => { dosyalar: string[]; uyarilar: string[] } | null;
  "beyanname:muhsgkXml": (firmaId: number, yil: number, ay: number) => { yol: string; uyarilar: string[] } | null;
  /** Database bölümü: tablolar, görünümler, kolonlar, ilişkiler, indeksler. */
  "db:sema": () => SemaBilgisi;
  /** Tek okuma ifadesi, ayrı salt okunur bağlantıda; en fazla sinir satır. */
  "db:sorgu": (sql: string, parametreler?: Record<string, string>, sinir?: number) => SorguSonucu;
  /** Excel'den eşleştirmeli içe aktarma: dosyayı okur (Python), ana süreçte saklar. */
  "ice:oku": (yol: string, sayfa?: string, baslikSatiri?: number) => IceDosyaOzeti;
  /** Eşleştirmeye göre satırları denetler (yazmaz). Kişi Kartları için firmaId null olabilir. */
  "ice:denetle": (firmaId: number | null, anahtar: string, secim: IceSecim) => IceDenetim;
  /** Önce yedek alır, seçilen kayıtları tek işlemde yazar. */
  "ice:uygula": (firmaId: number | null, anahtar: string, secim: IceSecim, idler: number[]) => IceSonuc & { yedek: string };
  /** Boş Excel şablonu kaydeder; iptal = null. */
  "ice:sablonBos": (tur: IceTur) => string | null;
  /** Kayıtlı tüm personel kartlarını (çoklu kartlar dahil) Excel olarak kaydeder; iptal = null. */
  "ice:kayitliListe": (firmaId: number | null) => string | null;
  /** Kayıtlı sütun eşleştirmeleri. */
  "ice:eslesmeler": () => IceSablon[];
  "ice:eslesmeKaydet": (sablon: IceSablon) => void;
  "ice:eslesmeSil": (tur: IceTur, ad: string) => void;
  /** Firma marka kiti (antet): logo data URL olarak döner. */
  "marka:getir": (firmaId: number) => MarkaBilgisi;
  "marka:kaydet": (firmaId: number, ayar: MarkaAyari) => void;
  /** PNG/JPEG seçtirir (en çok 1 MB); iptal = false. */
  "marka:logoSec": (firmaId: number) => boolean;
  "marka:logoSil": (firmaId: number) => void;
  /** Puantaj: PDKS / puantaj Excel'ini Python ile okur, ana süreçte saklar. Sayfa seçilmediyse yalnız sayfa listesi. */
  /** Mesai Hesabı: ayın artı / eksi saati ve tutar önerisi, Excel sonucu, bordroya onay. */
  "mesai:ay": (firmaId: number, yil: number, ay: number) => MesaiAyi;
  "mesai:donemler": (firmaId: number) => string[];
  "mesai:kurallarKaydet": (kurallar: MesaiKurallari) => void;
  "mesai:depoyaYaz": (firmaId: number, yil: number, ay: number) => { yazilan: number; atlanan: number };
  /** Elle mahsup (dakika; 0 = geri al). */
  "mesai:mahsup": (firmaId: number, personelId: number, yil: number, ay: number, dk: number) => void;
  /** Mesai biçimi "Kişiye özel" olan personelin hesap kuralı; `baslangic` ayından (YYYY-AA) itibaren geçerli */
  "mesai:ozelKuralKaydet": (firmaId: number, personelId: number, kural: MesaiOzelKural) => void;
  "mesai:ozelKuralSil": (firmaId: number, personelId: number, baslangic: string) => void;
  /** Kapalı mesai ayında Excel, onay, depo ve mahsup değişmez */
  "mesai:kapat": (firmaId: number, yil: number, ay: number) => void;
  "mesai:ac": (firmaId: number, yil: number, ay: number) => void;
  "mesai:excelOku": (yol: string, sayfa?: string, baslikSatiri?: number) => MesaiExcelDosyaOzeti;
  "mesai:excelOnizle": (firmaId: number, yil: number, ay: number, anahtar: string, eslesme: MesaiExcelEslesme) => MesaiExcelOnizleme;
  "mesai:excelKaydet": (firmaId: number, yil: number, ay: number, anahtar: string, eslesme: MesaiExcelEslesme, personelIdler?: number[]) => { yazilan: number; atlanan: number };
  "mesai:excelSil": (firmaId: number, yil: number, ay: number, personelIdler?: number[]) => number;
  "mesai:onayla": (firmaId: number, yil: number, ay: number, personelIdler: number[]) => { onaylanan: number; toplamKurus: number; yedek: string };
  "mesai:onayGeriAl": (firmaId: number, yil: number, ay: number, personelIdler: number[]) => { geriAlinan: number };
  /** Yan Haklar > Multinet (izole; bordroya yazmaz): tarife, aylık yükleme önerisi, mahsup, onay, maliyete aktarım, bakiye defteri. */
  "yemek:tarife": () => YanHakTarifeSatiri[];
  "yemek:donemler": (firmaId: number) => string[];
  "yemek:yukleme": (firmaId: number, yil: number, ay: number) => YemekYuklemeOzeti;
  "yemek:mahsup": (firmaId: number, personelId: number, yil: number, ay: number, mahsupKurus: number) => void;
  "yemek:onayla": (firmaId: number, yil: number, ay: number, personelIdler: number[]) => { onaylanan: number; toplamKurus: number };
  "yemek:onayGeriAl": (firmaId: number, yil: number, ay: number, personelIdler: number[]) => number;
  "yemek:maliyeteAktar": (firmaId: number, yil: number, ay: number) => { yazilan: number };
  "yemek:defter": (firmaId: number, yil: number) => YemekBakiyeSatiri[];
  /** Multinet kart numarası (yalnız sunucu sürümü): maskeli liste, geçmiş, kayıt, Excel'den alma, yükleme Excel'i */
  "yemek:kartlar": (firmaId: number) => MultinetKartSatiri[];
  "yemek:kartGecmisi": (firmaId: number, personelId: number) => MultinetKartGecmisSatiri[];
  "yemek:kartKaydet": (firmaId: number, personelId: number, kartNo: string | null, neden?: string) => { sonuc: string };
  "yemek:kartExcelOnizle": (firmaId: number, yol: string) => { dosya: MultinetKartExcelDosya; onizleme: MultinetKartExcelOnizleme };
  "yemek:kartExcelUygula": (firmaId: number, anahtar: string) => { yeni: number; degisen: number; atlanan: number };
  "yemek:ayrilis": (firmaId: number, yil: number, ay: number) => YemekAyrilisSatiri[];
  "yemek:ayrilisKaydet": (firmaId: number, yil: number, ay: number, personelId: number, kartKalanKurus: number | null) => { tamam: true };
  "yemek:ayrilisOnayla": (firmaId: number, yil: number, ay: number, personelId: number) => { geriCekimKurus: number; kesintiKurus: number; acikKurus: number };
  "yemek:ayrilisGeriAl": (firmaId: number, yil: number, ay: number, personelId: number) => { uyari: string | null };
  "yemek:ayrilisAcikKapat": (firmaId: number, yil: number, ay: number, personelId: number, kapali: boolean, not?: string | null) => { tamam: true };
  "yemek:ekler": (firmaId: number, yil: number, ay: number) => YemekEkSatiri[];
  "yemek:ekEkle": (firmaId: number, yil: number, ay: number, girdi: YemekEkGirdi) => { eklenen: number; toplamKurus: number };
  "yemek:ekSil": (firmaId: number, idler: number[]) => number;
  "yemek:ekOnayla": (firmaId: number, idler: number[], onay: boolean) => number;
  "yemek:farkOner": (firmaId: number, yil: number, ay: number) => { eklenen: number; toplamKurus: number };
  "yemek:ekExcel": (firmaId: number, yil: number, ay: number, tur: YemekEkTuru) => string | null;
  "yemek:siparisler": (firmaId: number, yil: number) => MultinetSiparisOzeti;
  "yemek:siparisKaydet": (firmaId: number, siparis: MultinetSiparisGirdi) => number;
  "yemek:siparisSil": (firmaId: number, id: number) => void;
  "yemek:bakiyeRaporu": (firmaId: number, yil: number, yol: string) => MultinetBakiyeRaporu;
  "yemek:tarifeKaydet": (girdi: YanHakTarifeGirdi) => void;
  "yemek:yuklemeKontrol": (firmaId: number, yil: number, ay: number, tur?: MultinetYuklemeTuru) => MultinetYuklemeKontrolu;
  "yemek:yuklemeExcel": (firmaId: number, yil: number, ay: number, tur?: MultinetYuklemeTuru) => string | null;
  /** Prim / İkramiye (yalnız sunucu sürümü; bütün firmaları kapsar). */
  "prim:ozetler": () => PrimGirisOzeti;
  /** İkramiye ve Merkez – Depo prim çalışmaları (bütün firmalar). */
  "prim:calismaListe": (tur: PrimCalismaTuru) => PrimCalismaOzeti[];
  "prim:calismaGetir": (id: number) => PrimCalismasi;
  "prim:calismaKaydet": (id: number | null, girdi: PrimCalismaGirdisi) => number;
  "prim:calismaSil": (id: number) => void;
  "prim:calismaKisiEkle": (id: number, kapsam: PrimCalismaKapsami) => number;
  "prim:calismaUcretYenile": (id: number) => number;
  "prim:calismaKisiYaz": (id: number, personelIdler: number[], degisim: { performans?: number; elleKurus?: number | null; notu?: string | null }) => number;
  "prim:calismaKisiCikar": (id: number, personelIdler: number[]) => number;
  "prim:calismaGonder": (id: number) => { onerilen: number; degismeyen: number; toplamKurus: number };
  "prim:calismaGeriCek": (id: number) => number;
  "prim:calismaKopyala": (id: number, girdi: PrimCalismaKopyaGirdisi) => number;
  "prim:calismaResmilestir": (id: number) => void;
  "prim:calismaSecenekler": (id: number) => PrimCalismaSecenekleri;
  "prim:calismaMaliyet": (id: number, kiyasDonem?: { yil: number; ay: number } | null) => PrimMaliyetAnalizi;
  "prim:calismaKiyasla": (idler: number[], maliyetDahil?: boolean) => PrimSenaryoKiyasSonucu;
  "prim:calismaButceUygula": (id: number, hedef: ButceHedefi) => { olcekOnBinde: number; sonucKurus: number; uyarilar: string[] };
  "prim:calismaSablon": (id: number) => string | null;
  "prim:calismaExcelOku": (id: number, yol: string) => PrimExcelOnizleme;
  "prim:calismaExcelUygula": (id: number, anahtar: string) => { eklenen: number; guncellenen: number; hataSayisi: number };
  "prim:calismaCikti": (id: number, bicim: "xlsx" | "pdf", secenek?: PrimCiktiSecenek) => string | null;
  "prim:ay": (yil: number, ay: number) => PrimAyi;
  "prim:ayModu": (yil: number, ay: number, alanlar: PrimDuzenlemeAlani[], surum: number) => void;
  "prim:ayParametreKaydet": (yil: number, ay: number, deger: PrimParametre, surum: number) => void;
  "prim:ayBorcYenile": (yil: number, ay: number) => void;
  "prim:bolgeGruplarindanAl": (yil: number, ay: number) => PrimBolgeAktarimSonucu;
  "prim:kadroYenile": (yil: number, ay: number, lokasyonGrupId?: number | null) => { kisi: number; korunan: number; lokasyonGrupId: number | null };
  "prim:kapsamSec": (yil: number, ay: number, lokasyonGrupId: number | null) => void;
  /** `deger` null: kural değeri. Çarpan hücresinde ondalık metin, tutar hücresinde kuruş; `magazaId` yalnız "yuz" için, diğerlerinde 0. */
  "prim:hucre": (yil: number, ay: number, personelId: number, hucre: PrimDegisenHucre, magazaId: number, deger: string | null) => PrimHucreSonucu;
  "prim:sebep": (yil: number, ay: number, personelId: number, sebep: string) => PrimHucreSonucu;
  "prim:gorev": (yil: number, ay: number, personelId: number, gorevler: PrimGorevGirdisi[] | null) => PrimHucreSonucu;
  "prim:mudurAta": (yil: number, ay: number, magazaId: number, personelId: number) => PrimHucreSonucu;
  "prim:mkdAta": (yil: number, ay: number, magazaId: number, personelId: number, gorev: "MUDUR" | "KASA" | "DEPO", primGunu?: number | null, primYuzdesi?: number | null) => PrimHucreSonucu;
  "prim:mkdKaldir": (yil: number, ay: number, magazaId: number, personelId: number, gorev: "MUDUR" | "KASA" | "DEPO") => PrimHucreSonucu;
  "prim:bolgeReelGuncelle": (yil: number, ay: number, bolge: string, magazaIdler: number[]) => void;
  "prim:bolgeDestekEkle": (yil: number, ay: number, bolge: string, magazaId: number, not?: string) => void;
  "prim:bolgeDestekSil": (yil: number, ay: number, bolge: string, magazaId: number) => void;
  "prim:magaza": (yil: number, ay: number, magaza: PrimMagazaGirdisi) => number;
  "prim:eslestir": (yil: number, ay: number, tur: PrimSatirTuru, id: number, secim: { personelId?: number; magazaId?: number; yoksay?: boolean }) => number;
  "prim:yoksaymayiKaldir": (yil: number, ay: number) => number;
  "prim:sayimSecimi": (yil: number, ay: number, kes: boolean) => void;
  "prim:odemeDagitim": (yil: number, ay: number, kaynakPersonelId: number, dagitim: PrimOdemeDagitimGirdisi[] | null) => void;
  "prim:gonder": (yil: number, ay: number) => { surum: number; gonderilen: number; degismeyen: number; toplamKurus: number };
  "prim:geriCek": (yil: number, ay: number) => number;
  /** Satış Geçmişi'nde onaylı duran ayın satışını ve kotalarını alır. */
  "prim:gecmistenAl": (yil: number, ay: number) => PrimAktarimSonucu;
  /** Kota ve online paket yükleme şablonu (Excel); dönen değer indirilen dosyanın adıdır. */
  "prim:sablon": (yil: number, ay: number, tur?: PrimListeTuru) => string | null;
  /** Seçili aydan önceki üç ay, sicil bazında (Satış Geçmişi). */
  "prim:gecmis": (yil: number, ay: number) => PrimGecmisAyi[];
  "prim:dosyaAktar": (yil: number, ay: number, yol: string) => PrimAktarimSonucu;
  "prim:parametreler": () => PrimParametreDonemi[];
  /** Simülasyon: kaydedilmemiş parametrelerle hesap; hiçbir şey yazmaz. */
  "prim:onizle": (yil: number, ay: number, deger: PrimParametre, kota?: PrimKotaDenemesi) => PrimOnizleme;
  "prim:parametreKaydet": (gecerlilik: string, deger: PrimParametre, surum: number) => { etkilenen: string[] };
  "prim:sayim": () => { bakiyeler: Array<{ personelId: number; adSoyad: string; bakiyeKurus: number }>; hareketler: PrimSayimHareketi[] };
  "prim:sayimEkle": (personelId: number, kurus: number, aciklama: string) => number;
  /** Satış geçmişi (yalnız sunucu sürümü): dosya BEKLİYOR yazılır, onaylanınca ayın eskisinin yerine geçer. `donem` "YYYY-MM": ayı dosyadan anlaşılmayan kotalar için. */
  "api:ozet": () => ApiOzeti;
  "api:ac": (acik: boolean) => void;
  "api:grupAc": (grup: ApiGrubu, acik: boolean) => void;
  "api:anahtarEkle": (g: ApiAnahtarGirdisi) => ApiYeniAnahtar;
  "api:anahtarGuncelle": (id: number, g: ApiAnahtarGirdisi) => void;
  "api:anahtarYenile": (id: number) => ApiYeniAnahtar;
  "api:anahtarIptal": (id: number) => void;
  "api:gunluk": (anahtarId: number | null, yalnizHata: boolean) => ApiGunlukSatiri[];
  /** `gecmis`: çok aylı ya da aya bölünmüş geçmiş kitabı (her ay ayrı yazılır, aynı ayın başka kitaptan parçası eklenir, aynı kitap ikinci kez sayılmaz). */
  "satis:dosyaOku": (yol: string, donem: string | null, gecmis?: boolean) => SatisDosyaOkuma;
  "satis:dosyalar": () => SatisDosyasi[];
  "satis:dosyaMagazalari": (id: number) => Array<{ magaza: string; kisi: number; toplamKurus: number }>;
  "satis:onayla": (idler: number[]) => number;
  "satis:sil": (id: number) => void;
  "satis:magazaBirlestir": (kaynakId: number, hedefId: number) => void;
  "satis:performans": (bas: string | null, bit: string | null) => SatisPerformansi;
  "satis:kisi": (kisi: string) => SatisKisiAyi[];
  "satis:kisiGunleri": (kisi: string, donem: string) => SatisGunUrunu[];
  "satis:urunler": (bas: string | null, bit: string | null) => SatisUrunOzeti;
  /** Modül → bordro önerileri (yalnız sunucu sürümü): liste, onay (çakışan tutar varsa durur), red, geri alma. */
  "oneri:liste": (firmaId: number, yil: number, ay: number) => ModulOnerisiSatiri[];
  "oneri:onayla": (firmaId: number, yil: number, ay: number, idler: number[], ustuneYaz?: boolean) => { onaylanan: number; toplamKurus: number; cakisan: OneriCakismasi[]; yedek: string };
  "oneri:reddet": (firmaId: number, yil: number, ay: number, idler: number[], neden: string) => number;
  "oneri:geriAl": (firmaId: number, yil: number, ay: number, idler: number[]) => { geriAlinan: number; degisen: OneriCakismasi[] };
  "pdks:dosyaOku": (yol: string, sayfa?: string, baslikSatiri?: number, bicim?: PdksBicim) => PdksExcelDosyaOzeti;
  "pdks:oku": (yol: string, sayfa?: string, secenek?: PdksOkumaSecenegi) => PdksDosyaOzeti;
  "pdks:sablonBos": (bicim: PdksBicim) => string | null;
  "pdks:eslesmeler": () => PdksSablon[];
  "pdks:eslesmeKaydet": (sablon: PdksSablon) => void;
  "pdks:eslesmeSil": (bicim: PdksBicim, ad: string) => void;
  "pdks:kadroTasi": (firmaId: number, tasimalar: PdksKadroTasimaGirdi[]) => { tasinan: number };
  "lokasyon:katalog": () => LokasyonKatalogSatiri[];
  "lokasyon:tipListe": () => LokasyonTipi[];
  "lokasyon:tipKaydet": (girdi: LokasyonTipiGirdi, id?: number) => number;
  "lokasyon:tipSil": (id: number) => void;
  "lokasyon:grupListe": (tipId?: number) => LokasyonGrupDetay[];
  "lokasyon:grupKaydet": (girdi: LokasyonGrupGirdi, id?: number) => number;
  "lokasyon:grupSil": (id: number) => void;
  "lokasyon:grupUyeleri": (grupId: number, lokasyonIdler: number[]) => void;
  "lokasyon:kaynakListe": () => LokasyonKaynak[];
  "lokasyon:kaynakKaydet": (ad: string, id?: number) => number;
  "lokasyon:kaynakSil": (id: number) => void;
  "lokasyon:eslesmeTablo": () => LokasyonEslesmeTablosu;
  "lokasyon:eslesmeHucreKaydet": (kaynakId: number, lokasyonId: number, hariciAd: string | null, ekle?: boolean) => void;
  "lokasyon:eslesmeSablon": () => string | null;
  "lokasyon:eslesmeExcelOku": (yol: string) => LokasyonEslesmeExcelOnizleme;
  "lokasyon:eslesmeTopluKaydet": (kaynakAdVeyaId: string | number, satirlar: Array<{ kod: string; ad: string }>) => LokasyonEslesmeExcelSonuc;
  /** Yazılacakları ve kişi eşleştirme önerilerini gösterir (yazmaz). */
  "pdks:onizle": (firmaId: number | null, anahtar: string) => PdksOnizleme;
  /** Önce yedek alır; eslesme: sicil → personel id (null = eşleşmesiz). */
  "pdks:uygula": (firmaId: number | null, anahtar: string, eslesme: Record<string, number | null>) => PdksSonuc & { yedek: string };
  "pdks:aktarimlar": (firmaId: number | null) => PdksAktarim[];
  "pdks:aktarimSil": (id: number) => void;
  "pdks:eslestir": (kisiId: number, personelId: number | null) => void;
  "puantaj:ay": (firmaId: number, yil: number, ay: number) => PuantajAyi;
  "puantaj:donemler": (firmaId: number) => string[];
  "puantaj:kurallarKaydet": (kurallar: PuantajAyi["kurallar"]) => void;
  "puantaj:duzelt": (firmaId: number, duzeltme: PuantajDuzeltme) => void;
  "puantaj:duzeltmeSil": (firmaId: number, kisiId: number, tarih: string) => void;
  /** Günlük kırpma kararı (bir ya da çok gün); null = geri al. */
  "puantaj:kirpmaKarar": (firmaId: number, gunler: PuantajKisiGun[], karar: "ONAY" | "RET" | null) => number;
  /** Puantaj eksik gün kodları (R, Üİ, DZ) ile izin kayıtlarının kişi-ay karşılaştırması */
  "eksikGun:ay": (firmaId: number, yil: number, ay: number) => MutabakatOzeti;
  "puantaj:normKadro": (yil: number, ay: number) => NormKadroOzeti;
  /** Puantajdaki Yİ / Aİ günlerinden bulunan ve izin kaydı olmayan dönemler (firmaId null: erişilen tüm firmalar) */
  "puantaj:izinOnerileri": (firmaId: number | null) => PuantajIzinOnerisi[];
  /** ONAY: izin kaydı açar. RET: yok sayar. null: yok saymayı geri alır. */
  "puantaj:izinKarar": (secilenler: PuantajIzinSecimi[], karar: "ONAY" | "RET" | null) => PuantajIzinSonucu;
  "puantaj:kadroOnerileri": () => PdksKadroOnerisi[];
  "puantaj:kadroKarar": (kararlar: KadroOneriKarari[]) => { onaylanan: number; reddedilen: number };
  "puantaj:normKadroAta": (yil: number, ay: number, personelIdler: number[], lokasyonId: number | null) => number;
  "norm:hedefKaydet": (girdi: { lokasyonId: number; yil: number; ay: number; norm: number | null; kalici?: boolean; notMetni?: string | null; cokluAylar?: number[] }) => { guncellenen: number };
  "norm:donemKopyala": (girdi: { kaynakYil: number; kaynakAy: number; hedefYil: number; hedefAy: number; uzerineYaz?: boolean; gorevleriKopyala?: boolean }) => { kopyalananLokasyon: number; kopyalananGorev: number };
  "norm:gorevKaydet": (girdi: { lokasyonId: number; yil: number; ay: number; kalici?: boolean; gorevAd: string; norm: number }) => { id: number };
  "norm:gorevSil": (id: number) => void;
  "norm:trend": (girdi: { bitisYil: number; bitisAy: number; aySayisi?: number; lokasyonId?: number | null; firmaId?: number | null; bolge?: string | null; birim?: string | null }) => { ucretGorunur: boolean; noktalar: NormTrendNoktasi[] };
  "norm:talepListe": (filtre?: { durum?: NormTalepDurum | null; lokasyonId?: number | null }) => NormTalep[];
  "norm:talepKaydet": (girdi: { id?: number | null; lokasyonId: number; gorevAd: string; adet?: number; oncelik?: NormTalepOncelik; durum?: NormTalepDurum; hedefTarih?: string | null; aciklama?: string | null }) => { id: number };
  "norm:talepSil": (id: number) => void;
  "norm:kararGecmisi": (limit?: number) => NormKararKaydi[];
  "norm:excelSablon": (yil: number, ay: number) => NormCiktiSonuc;
  "norm:excelOnizle": (yol: string, yil: number, ay: number, kalici?: boolean) => NormExcelOnizleme;
  "norm:excelUygula": (yol: string, yil: number, ay: number, kalici?: boolean) => { uygulananLokasyon: number; uygulananGorev: number; yetkisiz: number; hatali: number };
  "norm:raporCikti": (girdi: { yil: number; ay: number; bicim: "xlsx" | "pdf"; bolge?: string | null; birim?: string | null; firmaKod?: string | null; yalnizSapma?: boolean }) => NormCiktiSonuc;
  "eksikGun:onayla": (firmaId: number, personelId: number, yil: number, ay: number, belgeIslendi: boolean, not: string | null) => void;
  "eksikGun:geriAl": (personelId: number, yil: number, ay: number) => void;
  "python:ping": () => PythonPing;
  "python:excelOzet": (yol: string) => ExcelOzet;
  "python:betikCalistir": (kod: string, kaynaklar: BetikKaynak[], maas: string | null) => BetikSonuc;
  /** Betik kodunu black ile biçimlendirir (Prettier benzeri). Sözdizimi hatasında kod aynı döner, `hata` dolu olur. */
  "python:betikBicimle": (kod: string, secenek: { satirUzunlugu: number; tirnakDuzenle: boolean; sondakiVirgul: boolean }) => { kod: string; hata: string | null };
  "python:tabloOku": (yol: string) => TabloDosyasi;
  "dosya:excelSec": () => string | null;
  /** Birden çok Excel seçtirir (yalnız sunucu sürümü). */
  "dosya:excellerSec": () => string[];
  "dosya:tabloSec": () => string | null;
  "dosya:icraSec": () => string | null;
  "dosya:kapamaSec": () => string | null;
  /** Belge Okuyucu için Excel, CSV, PDF ya da resim (yalnız sunucu sürümü). */
  "dosya:belgeSec": () => string[];
  /** Maaş Çalışmaları çalışma alanları: yerel JSON dosyası (userData). */
  /** Maaş Çalışmaları: diğer modüllerden salt okunur veri (şimdilik Maaş Listesi). TC ve IBAN dahil edilmez; tutarlar TL. */
  "maas:modulVeri": (tur: "maasListesi", firmaId: number, yil: number, ay: number, odeme: BankaOdemeTuru) => { basliklar: string[]; satirlar: Array<Array<string | number | null>> };
  "maas:oku": () => string | null;
  "maas:yaz": (json: string) => void;
  "alan:liste": () => CalismaAlaniOzeti[];
  "alan:kullanicilar": () => Array<{ id: number; adSoyad: string }>;
  "alan:ac": (alanId: number) => CalismaAlaniIci;
  "alan:olustur": (girdi: { tur: "KISISEL" | "EKIP"; ad: string; simge?: string | null; renk?: string | null; aciklama?: string | null; firmaId?: number | null }) => { id: number };
  "alan:guncelle": (girdi: { id: number; ad?: string; simge?: string | null; renk?: string | null; aciklama?: string | null; arsivde?: boolean }) => void;
  "alan:sil": (alanId: number) => void;
  "alan:uyeleriBelirle": (girdi: { alanId: number; uyeler: Array<{ kullaniciId: number; yetki: "GORUNTULE" | "DUZENLE" }> }) => { uyarilar: Array<{ kullaniciId: number; adSoyad: string; neden: string }> };
  "alan:kanalListe": (girdi: { alanId: number }) => CalismaKanal[];
  "alan:kanalKaydet": (girdi: { id?: number; alanId: number; ad: string; aciklama?: string | null; ozel?: boolean; arsivde?: boolean; uyeler?: number[] }) => { id: number };
  "alan:mesajListe": (girdi: { kanalId: number; sonra?: number; limit?: number }) => { kanal: { id: number; ad: string; aciklama: string | null; arsivde: boolean }; mesajlar: CalismaMesaj[] };
  "alan:mesajGonder": (girdi: { kanalId: number; metin: string }) => { id: number };
  "alan:tuvalListe": (girdi: { alanId: number }) => CalismaTuvalOzet[];
  "alan:tuvalAc": (girdi: { alanId: number; id: number }) => CalismaTuvalOzet & { icerik: string };
  "alan:tuvalKaydet": (girdi: { alanId: number; id?: number; ad?: string; ikon?: string; renk?: number; icerik?: string; surum?: number }) => { id: number; surum: number };
  "alan:tuvalSil": (girdi: { alanId: number; id: number }) => void;
  "alan:ogeListe": (girdi: { alanId: number; tur: CalismaOgeTuru }) => CalismaOge[];
  "alan:ogeKaydet": (girdi: { alanId: number; id?: number; tur: CalismaOgeTuru; baslik: string; durum?: string | null; tarih?: string | null; veri: unknown; surum?: number }) => { id: number; surum: number };
  "alan:ogeSil": (girdi: { alanId: number; id: number }) => void;
  "alan:takvim": (girdi: { alanId: number; bas: string; son: string }) => CalismaTakvimOgesi[];
  "alan:takvimKaydet": (girdi: { id?: number; alanId: number; baslik: string; baslangic: string; bitis?: string | null; tumGun: boolean; renk?: string | null; aciklama?: string | null }) => { id: number };
  "alan:takvimSil": (girdi: { alanId: number; id: number }) => void;
  "takvim:ofis": (girdi: { bas: string; son: string }) => CalismaTakvimOgesi[];
  "takvim:ofisKaydet": (girdi: { id?: number; baslik: string; baslangic: string; bitis?: string | null; tumGun: boolean; renk?: string | null; aciklama?: string | null }) => { id: number };
  "takvim:ofisSil": (girdi: { id: number }) => void;
  "alan:icerik": (girdi: { alanId: number }) => CalismaIcerik;
  "alan:kararKaydet": (girdi: { id?: number; alanId: number; baslik: string; baglam?: string; secenekler?: string; karar?: string; gerekce?: string; durum?: CalismaKararDurumu; kararTarihi?: string | null }) => { id: number };
  "alan:kararSil": (girdi: { alanId: number; id: number }) => void;
  "alan:formKaydet": (girdi: { id?: number; alanId: number; baslik: string; aciklama?: string; acik?: boolean; gorevOlustur?: boolean; sorular: CalismaFormSorusu[] }) => { id: number };
  "alan:formSil": (girdi: { alanId: number; id: number }) => void;
  "alan:formCevapla": (girdi: { alanId: number; formId: number; cevaplar: Record<string, string | number | boolean> }) => { gorevAcildi: boolean };
  "alan:formSonuc": (girdi: { alanId: number; formId: number }) => Array<{ kisi: string; cevaplar: Record<string, string | number | boolean>; guncelleme: string }>;
  "alan:gorevKaydet": (girdi: { id?: number; alanId: number; baslik: string; aciklama?: string | null; durum?: CalismaGorevDurumu; sonTarih?: string | null; atananId?: number | null }) => { id: number };
  "alan:gorevSil": (girdi: { alanId: number; id: number }) => void;
  "alan:notGetir": (girdi: { alanId: number; id: number }) => { id: number; baslik: string; icerik: string; guncelleme: string };
  "alan:notKaydet": (girdi: { id?: number; alanId: number; baslik: string; icerik: string }) => { id: number };
  "alan:notSil": (girdi: { alanId: number; id: number }) => void;
  "dokuman:liste": (firmaId: number | null) => DokumanBilgisi[];
  "dokuman:surumler": (id: number) => DokumanSurumu[];
  /** Dosya seçtirir ve yeni doküman olarak ekler (iptal = null). */
  "dokuman:yukle": (firmaId: number | null, ayar: { klasor?: string; aciklama?: string }) => number | null;
  /** Dosya seçtirir ve yeni sürüm olarak ekler (iptal = null). */
  "dokuman:surumYukle": (id: number, aciklama: string | null) => number | null;
  "dokuman:geriAl": (id: number, no: number) => number;
  "dokuman:guncelle": (id: number, ayar: { ad?: string; klasor?: string }) => void;
  "dokuman:sil": (id: number) => void;
  /** Belirtilen sürümü indirir (web: tarayıcı indirmesi). */
  "dokuman:indir": (id: number, no: number) => void;
  "alan:dosyaEkle": (girdi: { alanId: number; ad: string; icerikB64: string }) => { id: number };
  "alan:dosyaAl": (girdi: { alanId: number; id: number }) => { ad: string; icerikB64: string };
  "alan:dosyaSil": (girdi: { alanId: number; id: number }) => void;
  "model:tanim": () => { tablolar: Array<{ id: string; ad: string; olgu: boolean; alanlar: string[] }> };
  "model:sorgula": (firmaId: number | null, sorgu: ModelSorgusu) => ModelSonucu;
  "model:degerler": (firmaId: number | null, kaynak: string, alan: string) => Array<string | number>;
  "model:olculer": (firmaId: number | null) => OlcuTanimi[];
  "model:olcuKaydet": (girdi: OlcuTanimiGirdi) => number;
  "model:olcuSil": (id: number) => void;
  /** alanId verilirse o çalışma alanının sorguları; verilmezse kişisel sorgularım. */
  "model:sorgular": (firmaId: number | null, alanId?: number | null) => KayitliSorgu[];
  "model:sorguCalistir": (sorguId: number, firmaId?: number | null) => { sorgu: KayitliSorgu; sonuc: ModelSonucu };
  "model:sorguKaydet": (girdi: KayitliSorguGirdi) => number;
  "model:sorguSil": (sorguId: number) => void;
  "model:panolar": (firmaId: number | null, alanId?: number | null) => Pano[];
  "model:panoKaydet": (girdi: PanoGirdi) => number;
  "model:panoSil": (id: number) => void;
  "dosya:klasorSec": () => string | null;
  /** Belgeler (Faz 9): Word şablonları; liste ilk açılışta örnek şablonları yükler (düzenleme modunda). */
  "sablon:liste": (firmaId: number | null) => SablonBilgisi[];
  /** .docx seçtirir, şablon sözdizimini doğrular; iptal = null. firmaId null = tüm firmalar. */
  "sablon:ekle": (firmaId: number | null) => number | null;
  "sablon:guncelle": (id: number, d: { ad?: string; tur?: string; aciklama?: string | null; aktif?: number }) => void;
  /** Şablonun Word dosyasını yenisiyle değiştirir (seçtirir); iptal = false. */
  "sablon:dosyaDegistir": (id: number) => boolean;
  /** Şablonun geçici kopyasını Word'de açar (düzenledikten sonra "dosyayı değiştir" ile yüklenir). */
  "sablon:ac": (id: number) => void;
  "sablon:disaAktar": (id: number) => string | null;
  "sablon:sil": (id: number) => void;
  "sablon:alanlar": (id: number) => { degiskenler: string[]; hata: string | null };
  "belge:alanlar": () => ReadonlyArray<{ alan: string; aciklama: string }>;
  /** Belge Stüdyosu (yalnız sunucu): tüm firmalardaki + genel şablonlar, stüdyo kaynak ve tasarım meta verileriyle. */
  "studyo:liste": (firmaId: number | null) => SablonBilgisi[];
  /** Stüdyoda hazırlanmış şablonun kaynağı; `wordIcerikOku: true` ise Word şablonu da dönüştürülerek döner. */
  "studyo:ac": (id: number, secenek?: { wordIcerikOku?: boolean }) => { id: number; firmaId: number | null; ad: string; tur: string; turKodu: string; surum: number; aciklama: string | null; kaynak: unknown; tasarim: Partial<SablonTasarimi> | null; worddenAktarildi?: boolean; jinjaBasitlestirildi?: boolean };
  /** Kaynaktan Word şablonu üretip kaydeder (id yoksa yeni). `bilinmeyen` = sözlükte olmayan üst düzey alan adları (uyarı). */
  "studyo:kaydet": (girdi: { id?: number; firmaId: number | null; ad: string; tur: string; turKodu?: string; aciklama?: string | null; kaynak: unknown; sayfa?: { kenarMm?: number; yazi?: string; boyutPt?: number }; tasarim?: Partial<SablonTasarimi>; surumArtir?: boolean }) => { id: number; surum: number; degiskenler: string[]; bilinmeyen: string[] };
  "studyo:kopyala": (id: number) => number;
  "studyo:tarifListe": () => StudyoTarifi[];
  "studyo:tarifKaydet": (girdi: { id?: number; ad: string; tasarim: SablonTasarimi }) => number;
  "studyo:tarifSil": (id: number) => void;
  "studyo:veriOnizle": (girdi: { personelId: number; izinId?: number | null; avansId?: number | null; icraId?: number | null; arabuluculukId?: number | null }) => { veri: Record<string, unknown>; marka: { renk: string | null; altBilgi: string | null; logo: string | null } };
  "studyo:belgeListe": (filtre?: { firmaId?: number | null; surecKodu?: string | null; turKodu?: string | null; durum?: StudyoBelgeDurumu | null; arama?: string | null }) => StudyoBelge[];
  "studyo:belgeKaydet": (girdi: { id?: number; kod: string; turKodu: string; surecKodu: string; ad: string; durum: StudyoBelgeDurumu; firmaId: number | null; sablonId?: number | null; revizyon?: number; yayinTarihi?: string | null; duzenleyen?: string; onaylayan?: string; not?: string }) => { id: number; kod: string };
  "studyo:belgeSil": (id: number) => void;
  "studyo:belgeOnayla": (girdi: { id: number; tur: "YK" | "IC_KONTROL" }) => { id: number; kontrolOzeti: string | null; ykOnayli: boolean };
  "studyo:icKontrol": (firmaId?: number | null) => IcKontrolRaporu;
  "studyo:evrakListe": (filtre?: { firmaId?: number | null; yil?: number | null; arama?: string | null; limit?: number }) => { kayitlar: EvrakKaydi[]; sonrakiOnizleme: string };
  "studyo:evrakKaydet": (girdi: { firmaId: number | null; belgeId?: number | null; sablonId?: number | null; personelId?: number | null; belgeKodu?: string; baslik: string; muhatap?: string; birim?: string; aciklama?: string | null }) => { id: number; evrakNo: string };
  "studyo:semaListe": (firmaId?: number | null) => StudyoSemaOzeti[];
  "studyo:semaAc": (id: number) => StudyoSema;
  "studyo:semaKaydet": (girdi: { id?: number; ad: string; firmaId: number | null; aciklama?: string | null; cizim: { nodes: unknown[]; edges: unknown[] } }) => number;
  "studyo:semaSil": (id: number) => void;
  /** Otomasyon akışları (yalnız sunucu; apps/server/src/rpc/otomasyon.ts). Akış yayımlayanın, onaylanan iş onaylayanın yetkisiyle yapılır. */
  "otomasyon:akislar": () => AkisOzeti[];
  "otomasyon:akis": (id: number) => AkisDetayi;
  "otomasyon:akisSurum": (id: number, no: number) => AkisCizimi;
  "otomasyon:akisKaydet": (girdi: AkisGirdisi) => number;
  "otomasyon:akisYayimla": (id: number) => { surum: number };
  "otomasyon:akisAc": (id: number, acik: boolean) => void;
  "otomasyon:akisSil": (id: number) => void;
  "otomasyon:calistir": (id: number, girdiler?: Record<string, Deger>) => number | null;
  "otomasyon:dene": (g: { cizim: AkisCizimi; firmaId: number | null; girdiler?: Record<string, Deger>; sonra?: string }) => DenemeSonucu;
  "otomasyon:alanBul": (g: { tur: string; ayar: Record<string, unknown>; firmaId: number | null; ornek?: Record<string, string> }) => Alan[];
  "otomasyon:calismalar": (g?: { akisId?: number | null; durum?: string | null; once?: number | null }) => CalismaOzeti[];
  "otomasyon:calisma": (id: number) => CalismaDetayi;
  "otomasyon:surdur": (id: number) => void;
  "otomasyon:calismaDurdur": (id: number) => void;
  "otomasyon:listeler": () => AkisSecenekleri;
  "otomasyon:oneriler": (sadeceAcik?: boolean) => AkisOnerisi[];
  "otomasyon:acikSayisi": () => { bekliyor: number; hatali: number };
  "otomasyon:karar": (id: number, karar: AkisKarari, ek?: { secenek?: number; not?: string }) => KararSonucu;
  "otomasyon:topluKarar": (idler: number[], karar: "onayla" | "reddet") => { tamam: number; hatalar: Array<{ id: number; mesaj: string }>; baglantilar: string[] };
  /** Şablonu personel(ler) için doldurur; klasör sorar. ozluk = üretileni personelin özlük dosyasına da ekler. */
  "belge:uret": (istek: BelgeIstegi) => { klasor: string; dosyalar: string[]; hatalar: string[] } | null;
  "ozluk:liste": (personelId: number) => OzlukBelgesi[];
  /** Dosya(lar) seçtirip özlük dosyasına ekler; eklenen sayısı (iptal = 0). */
  /** Çalışanların zorunlu özlük belgelerinden eksikleri */
  "ozluk:takip": (firmaId: number) => OzlukTakibi;
  "ozluk:zorunluKaydet": (turler: string[]) => void;
  "ozluk:ekle": (personelId: number, tur: string, tarih: string) => number;
  "ozluk:guncelle": (id: number, d: { ad?: string; tur?: string; tarih?: string; aciklama?: string | null }) => void;
  "ozluk:ac": (id: number) => void;
  "ozluk:disaAktar": (id: number) => string | null;
  "ozluk:sil": (id: number) => void;
  /** PDF araçları: seçtirir ve sayfa sayılarını döndürür. */
  "pdf:sec": () => Array<{ yol: string; ad: string; sayfa: number }>;
  "pdf:birlestir": (yollar: string[]) => string | null;
  "pdf:bol": (yol: string, araliklar: string) => string[] | null;
  /** Hukuki takip (Faz 10c): firma geneli icra/nafaka, arabuluculuk ve yaklaşan süreler. */
  "isa:ozet": (firmaId?: number | null) => IsaOzet;
  "isa:rapor": (firmaId?: number | null, suzgec?: IsaSuzgec) => IsaRapor;
  "isa:surecKaydet": (girdi: IsaSurecGirdi, id?: number) => number;
  "isa:surecSil": (id: number) => void;
  "isa:threadKaydet": (girdi: IsaThreadGirdi, id?: number) => number;
  "isa:threadSil": (id: number) => void;
  "isa:pipelineKaydet": (girdi: IsaPipelineGirdi, id?: number) => number;
  "isa:pipelineSil": (id: number) => void;
  "isa:adimKaydet": (pipelineId: number, adimlar: IsaAdimGirdi[]) => void;
  "vk:liste": () => VeriKaynaklari;
  "vk:kaydet": (girdi: VeriKaynagiGirdi, id?: number) => number;
  "vk:sil": (id: number) => void;
  "vk:durum": (dosyaId: number, durum: "YENI" | "ISLENDI" | "ATLANDI") => void;
  /** Kaynaktaki dosyayı belleğe alır; dönen değer `dosya:excelSec` sonucu gibi kullanılır (yalnız web). */
  "vk:dosyaAl": (dosyaId: number) => string;
  /** Kaynaktan çekilen son veriyi Excel olarak belleğe alır (`vk:dosyaAl` gibi; yalnız web). */
  "vk:veriAl": (kaynakId: number) => string;
  "vk:ayar": (id: number) => { ayar: VeriKaynagiAyar; gizliVar: boolean };
  /** Bağlanıp okur, kaydetmez. */
  "vk:test": (girdi: VeriKaynagiGirdi, id?: number) => VeriKaynagiTest;
  /** Girdi yoksa sunucudaki ana klasörün altı; varsa NAS klasörü ya da veritabanı tabloları. */
  "vk:yapi": (girdi: VeriKaynagiGirdi, id?: number) => VeriKaynagiYapisi;
  "vk:suruculer": () => VeriKaynagiSurucu[];
  "vk:gozat": (yol: string, girdi?: VeriKaynagiGirdi, id?: number) => VeriKaynagiOge[];
  "vk:cek": (id: number) => void;
  "vk:detay": (id: number) => VeriKaynagiDetay;
  /** Dosya seçtiren ekranlardaki kaynak menüsü (web/DosyaKaynagi.tsx). */
  "vk:secilebilir": () => SecilebilirKaynak[];
  "vk:secimDosyalari": (kaynakId: number, altKlasor: string, uzantilar: string[]) => SecimListesi;
  /** Belge Okuyucu (yalnız sunucu sürümü). `biten`: aktarılan ve yok sayılan belgeler. */
  "belgeoku:liste": (biten: boolean) => GelenBelge[];
  /** `yol`: `dosya:belgeSec` sonucu. `hedef` verilirse yalnız o hedefin şablonları denenir. */
  "belgeoku:yukle": (yol: string, hedef: BelgeHedef | null) => GelenBelge;
  "belgeoku:icerik": (id: number) => BelgeDetayi;
  /** Kaydedilmemiş şablonu belgede dener, yazmaz. */
  "belgeoku:sablonDene": (id: number, tanim: BelgeSablonTanimi) => BelgeSonucu & { eksikler: string[]; toplam: number };
  "belgeoku:sablonlar": () => BelgeSablonu[];
  /** `eslesen`: yeni şablonla onaya hazır olan bekleyen belge sayısı. */
  "belgeoku:sablonKaydet": (s: { id: number | null; ad: string; tanim: BelgeSablonTanimi; aktif: boolean }) => { id: number; eslesen: number };
  "belgeoku:sablonSil": (id: number) => void;
  "belgeoku:sec": (id: number, sablonId: number) => GelenBelge;
  "belgeoku:denetle": (id: number, firmaId: number | null, secenek: BelgeOnaySecenegi) => BelgeDenetimi;
  /** `dosya.veri` ekrana `dosya:excelSec` sonucu gibi bir belirteç olarak gelir. */
  "belgeoku:uygula": (id: number, firmaId: number | null, secenek: BelgeOnaySecenegi, idler: number[], /** Denetimin `iz`i: görülen ile yazılan aynı olsun */ iz: string) => BelgeOnaySonucu;
  "belgeoku:yoksay": (id: number) => void;
  "belgeoku:yenidenAc": (id: number) => GelenBelge;
  /** Belgenin aslını açar ya da indirir. */
  "belgeoku:dosya": (id: number) => void;
  "sgkrapor:liste": (suzgec?: SgkRaporSuzgeci) => { satirlar: SgkRaporSatiri[]; kesildi: boolean };
  "sgkrapor:dosyalar": () => SgkRaporDosyasi[];
  /** Okunamayan dosyaları yeniden dener; kaç dosya sıfırlandığını döner. */
  "sgkrapor:yenidenOku": (kaynakId: number) => number;
  /** Seçilen raporları İzin & Avans'a RAPOR izni olarak ekler (onizle: yazmadan plan). */
  "sgkrapor:izneAktar": (idler: number[], onizle?: boolean) => SgkRaporAktarimSonucu;
  /** Eski kurala göre (bitiş 1 gün eksik) aktarılmış izinleri yeni kurala getirir; elle değişmiş ve kilitli aydakilere dokunmaz. */
  "sgkrapor:izinDuzelt": (idler: number[], onizle?: boolean) => SgkRaporAktarimSonucu;
  /** Yürürlük tarihinde çalışan herkes (erişilebilir firmalar) ve kart ücretleri; zam önizlemesini ekran `zamHesapla` ile yapar. */
  "ucret:personel": (yururluk: string) => UcretPersoneli;
  "ucret:kararlar": () => UcretKararOzeti[];
  "ucret:karar": (id: number) => UcretKarari;
  /** Taslak kaydeder; id ve sürüm verilirse var olan taslağı değiştirir. Tutarları sunucu yeniden hesaplar. */
  "ucret:kararKaydet": (ad: string, girdi: ZamGirdisi, id?: number, surum?: number) => { id: number; surum: number };
  "ucret:kararSil": (id: number) => void;
  /** Personel kartlarındaki ücreti değiştirir (önceki ayların bordrosu kilitli olmalı). */
  "ucret:kararUygula": (id: number, surum: number) => { kisi: number; yedek: string };
  "ucret:kararGeriAl": (id: number) => { kisi: number; yedek: string };
  /** Yan Haklar (Multinet dışı): ayın bütün kayıtları, maliyet satırları, uyarılar. Firma süzgecini ekran uygular. */
  "yanhak:ay": (yil: number, ay: number) => YanHakAyi;
  /** Alanlar `YANHAK_ALANLARI` tanımındadır; id null ise yeni kayıt. */
  "yanhak:kaydet": (tablo: YanHakTablosu, id: number | null, veri: Record<string, unknown>) => number;
  "yanhak:sil": (tablo: YanHakTablosu, id: number) => void;
  /** İşten ayrılanda açık kalanları çıkış tarihinde kapatır. */
  "yanhak:kapat": (liste: Array<{ tablo: "zimmet" | "hak"; id: number }>) => number;
  "yanhak:destekDoldur": (destekId: number) => number;
  "yanhak:destekTeslim": (destekId: number, idler: number[], tarih: string | null) => number;
  "yanhak:sablon": (tur: YanHakExcelTuru) => string | null;
  /** Yalnız ön izleme; `yanhak:excelUygula` aynı satırları yazar. */
  "yanhak:excelOku": (tur: YanHakExcelTuru, yol: string) => YanHakExcelSonucu;
  "yanhak:excelUygula": (tur: YanHakExcelTuru, anahtar: string) => YanHakExcelSonucu;
  "yanhak:maliyeteAktar": (yil: number, ay: number) => { yazilan: number; atlanan: string[] };
  /** Nakit hakları Aylık Bordro'ya önerir; bordroya yazmaz. */
  "yanhak:bordroyaOner": (yil: number, ay: number) => { onerilen: number; atlanan: string[] };
  /** Kademeler, bantlar ve görev → kademe eşlemesi (grup geneli). */
  "ucret:yapi": () => UcretYapisi;
  "ucret:kademeKaydet": (girdi: { id?: number; kod: string; ad: string; sira: number }) => { id: number };
  "ucret:kademeSil": (id: number) => void;
  /** bant null: o yürürlükteki bant silinir. */
  "ucret:bantKaydet": (kademeId: number, yururluk: string, tahakkuk: Tahakkuk, bant: UcretBandi | null) => void;
  "ucret:gorevKademe": (gorev: string, kademeId: number | null) => void;
  "kariyer:gorevler": () => Array<Omit<GorevSatiri, "kademeId">>;
  "kariyer:notlar": (yil: number) => PerformansSatiri[];
  /** harf null: not silinir. */
  "kariyer:notKaydet": (yil: number, notlar: PerformansGirdisi[]) => { degisen: number };
  "kariyer:adimlar": () => KariyerAdimi[];
  "kariyer:adimKaydet": (girdi: KariyerAdimGirdisi) => { id: number };
  "kariyer:adimSil": (id: number) => void;
  "kariyer:adaylar": () => KariyerAdayi[];
  "kariyer:yedekler": () => KritikGorev[];
  "kariyer:kritikKaydet": (girdi: KritikGorevGirdisi) => { id: number };
  "kariyer:kritikSil": (id: number) => void;
  /** hazirlik null: aday listeden çıkar. */
  "kariyer:adayKaydet": (kritikId: number, personelId: number, hazirlik: Hazirlik | null, aciklama?: string | null) => void;
  /** YYYY-AA ile biten 12 ay; firmaId boşsa bütün firmalar */
  "kariyer:ayrilma": (sonAy: string, firmaId?: number | null) => AyrilmaSatiri[];
  "org:sema": (firmaId?: number | null) => OrgAgac;
  "org:birimKaydet": (girdi: OrgBirimGirdi, id?: number) => number;
  "org:birimSil": (id: number) => void;
  "org:gorevKaydet": (girdi: OrgGorevGirdi, id?: number) => number;
  "org:gorevSil": (id: number) => void;
  "org:tanimListe": (gorevId: number) => OrgGorevTanimi[];
  "org:tanimKaydet": (girdi: OrgTanimGirdi, id?: number) => number;
  "org:tanimDurum": (id: number, durum: "ONAYLI" | "YURURLUKTE" | "ARSIV") => void;
  "org:kontrol": (firmaId?: number | null) => OrgKontrol;
  "org:personelEsle": (eslemeler: Array<{ gorevMetni: string; orgGorevId: number; tarih?: string | null }>) => { guncellenen: number };
  "org:sablon": () => string | null;
  "org:excelOnizle": (dosya: string, firmaId?: number | null) => OrgExcelSonuc;
  "org:excelUygula": (dosya: string, firmaId?: number | null) => OrgExcelSonuc;
  "isa:sablon": () => string | null;
  "isa:excelOnizle": (dosya: string, firmaId?: number | null) => OrgExcelSonuc;
  "isa:excelUygula": (dosya: string, firmaId?: number | null) => OrgExcelSonuc;
  "hukuk:ozet": (firmaId: number | null) => HukukOzeti;
  "hukuk:arabuluculukOner": (firmaId: number, personelId: number, bordroDonemi?: string | null) => ArabuluculukOneri;
  "hukuk:arabuluculukKaydet": (firmaId: number, girdi: ArabuluculukKayitGirdi) => number;
  "icra:gecmis": (personelId: number) => IcraGecmisDosya[];
  "icra:kesintiKaydet": (dosyaId: number, donem: string, tutarKurus: number, aciklama?: string | null) => number;
  "icra:kesintiSil": (id: number) => null;
  "icra:kapamaYukle": (dosyaId: number, dosya: string, yaziTarihi?: string | null, aciklama?: string | null) => number;
  "icra:kapamaSil": (id: number) => null;
  "icra:gecmisExcelOnizle": (dosya: string, secim?: IcraGecmisSecim) => IcraGecmisSonuc;
  "icra:gecmisExcelUygula": (dosya: string, secim?: IcraGecmisSecim) => IcraGecmisSonuc;
  /** Taşeron personel takibi (şema v46): puantaj → 15 günlük fatura → SGK hizmet listesi. */
  "taseron:ozet": (firmaId: number, bas: string) => TaseronOzeti;
  "taseron:donem": (iliskiId: number, bas: string) => TaseronDonemHesabi;
  "taseron:faturalar": (iliskiId: number) => TaseronFaturaSatiri[];
  "taseron:sgkMutabakat": (iliskiId: number, donem: string) => TaseronSgkMutabakati;
  "taseron:surumKaydet": (girdi: { iliskiId: number; gecerliFrom: string; parametre: TaseronParametreleri; sozlesmeId?: number | null; aciklama?: string | null }) => number;
  "taseron:surumSil": (id: number) => void;
  "taseron:personelKaydet": (girdi: TaseronPersonelGirdisi) => number;
  "taseron:puantajDosyaSec": (iliskiId: number) => TaseronPuantajDosyaOnizleme | null;
  "taseron:puantajAktar": (iliskiId: number, anahtar: string, yerler: TaseronYerEslesmesi[]) => { yazilan: number; yeniKisi: number; yeniYer: number; silinen: number };
  "taseron:sgkYukle": (taseronFirmaId: number) => TaseronSgkYuklemeSonucu[];
  "taseron:faturaDosyaOku": () => { dosya: string; fatura: TaseronFaturaDosyasi } | null;
  "taseron:faturaKaydet": (girdi: TaseronFaturaGirdisi) => number;
  "taseron:faturaSil": (id: number) => void;
  "taseron:sozlesmeDosyaSec": () => string | null;
  "taseron:dosyaAc": (yol: string) => void;
  /** Finans modülü (Faz 10e): konsolide ödeme planı, nakit akışı ve hareket takibi. */
  "finans:ozet": (filtre: FinansFiltre) => FinansOzeti;
  "finans:maasDagilimi": (odemeId:number) => Array<{personelId:number;personelAd:string;kalanKurus:number}>;
  "finans:senkronize": (firmaId: number | null, yil: number, ay: number) => FinansSenkronSonucu;
  "finans:kaydet": (girdi: FinansOdemeGirdi) => number;
  "finans:sil": (id: number) => void;
  "finans:durum": (idler: number[], durum: "PLANLANDI" | "ONAYLANDI" | "IPTAL") => number;
  "finans:hareketEkle": (odemeId: number, girdi: FinansHareketGirdi) => number;
  "finans:hareketSil": (hareketId: number) => void;
  "finans:topluOde": (idler: number[], girdi: { tarih: string; banka?: string | null; dekontNo?: string | null; aciklama?: string | null;odemeKanali?:'FINANS_TALIMATI'|'IK_MAAS_HESABI' }) => number;
  "finans:excel": (filtre: FinansFiltre) => string | null;
  "finans:maasListesi": (firmaId: number, yil: number, ay: number, odeme: BankaOdemeTuru) => MaasListesiVerisi;
  "finans:maasListesiExcel": (
    firmaId: number, yil: number, ay: number, odeme: BankaOdemeTuru,
    secenek?: { banka?: string | null; sube?: string | null; sadeceHazir?: boolean; personelIdler?: number[] },
  ) => string | null;
  /** Ödeme kodları parametresi & esnek çoklu maaş ödeme listesi (göç 0095). */
  "odemeKodu:liste": () => OdemeKoduSatiri[];
  "odemeKodu:kaydet": (girdi: OdemeKoduGirdi) => number;
  "odemeKodu:sil": (id: number) => void;
  "maasOdeme:donem": (firmaId: number, yil: number, ay: number) => MaasOdemeDonemVerisi;
  "maasOdeme:sutunEkle": (girdi: { firmaId: number; yil: number; ay: number; odemeTarihi: string; odemeKodu: string; kaynak: MaasOdemeKaynagi; aciklama?: string | null }) => { sutunId: number; kisiSayisi: number; otomatikBlokeKisi: number };
  "maasOdeme:sutunSil": (sutunId: number) => void;
  "maasOdeme:bloke": (girdi: { sutunId: number; personelIdler: number[]; bloke: MaasOdemeBloke; neden?: string | null }) => { guncellenen: number };
  "maasOdeme:donemBloke": (firmaId:number,yil:number,ay:number,personelId:number,bloke:boolean) => null;
  "maasOdeme:kilitle": (sutunId: number) => { kilitliKisi: number; toplamKurus: number; bankaEksikKisi: number };
  "maasOdeme:kilidiAc": (sutunId: number) => void;
  "maasOdeme:finansaGonder": (sutunId: number) => { finansOdemeId: number; tutarKurus: number; kisiSayisi: number };
  "maasOdeme:excel": (
    firmaId: number, yil: number, ay: number,
    secenek?: { sutunId?: number | null; banka?: string | null; sube?: string | null; sadeceHazir?: boolean; personelIdler?: number[] },
  ) => string | null;
  /** Muhasebe & Maliyet (Faz 10d): tahakkuk/kesintiler, konsolide/yıllık/reel maliyet, dış veri ve formüllü Excel. */
  "muhasebe:tahakkuk": (firmaId: number | null, yil: number, ay: number) => TahakkukKesintiVerisi;
  "muhasebe:konsolide": (firmaId: number | null, yil: number, ay: number) => KonsolideMaliyetVerisi;
  "muhasebe:yillik": (firmaId: number | null, yil: number) => YillikMaliyetVerisi;
  "muhasebe:reel": (firmaId: number | null, yil: number, ay: number, dagilim?: ReelMaliyetDagilimi) => ReelMaliyetVerisi;
  "muhasebe:yanHakListe": (firmaId: number | null, yil: number, ay?: number) => MaliyetYanHakSatiri[];
  "muhasebe:yanHakKaydet": (girdi: MaliyetYanHakGirdi) => number;
  "muhasebe:yanHakSil": (id: number) => void;
  "muhasebe:ticariListe": (firmaId: number | null, yil: number, ay: number) => MaliyetTicariSatiri[];
  "muhasebe:ticariKaydet": (girdi: MaliyetTicariGirdi) => number;
  "muhasebe:ticariToplu": (
    firmaId: number, yil: number, ay: number,
    satirlar: Array<{ kod: string; ciroKurus: number; kotaKurus: number; adet?: number; durum?: LokasyonDurum | null }>,
  ) => { yazilan: number; bulunamayan: string[] };
  "muhasebe:aylikExcel": (firmaId: number | null, yil: number, ay: number) => string | null;
  "muhasebe:yillikExcel": (firmaId: number | null, yil: number) => string | null;
  /** Kurumsal Google Workspace entegrasyonu (yalnız sunucu/web sürümü). */
  "google:durum": () => GoogleDurum;
  "google:yonetimOzet": () => GoogleYonetimOzeti;
  "google:ayarKaydet": (girdi: GoogleAyarGirdi) => { tamam: boolean };
  "google:baglantiBaslat": () => { url: string; redirectUri: string };
  "google:baglantiKes": () => { tamam: boolean };
  "google:test": () => GoogleTestSonucu;
  "google:gmailGonder": (girdi: GoogleGmailGirdi) => { id: string; threadId?: string };
  "google:driveListe": (secenek?: { klasorId?: string | null; arama?: string | null; yalnizKlasor?: boolean }) => GoogleDriveOge[];
  "google:driveDokumanAktar": (girdi: { dokumanId: number; surumNo?: number | null; klasorId?: string | null }) => { id: string; ad: string; url: string | null };
  "google:takvimListe": () => GoogleTakvimBilgisi[];
  "google:takvimEtkinlikler": (girdi: { bas: string; son: string; takvimId?: string | null }) => Array<{ id: string; baslik: string; baslangic: string; bitis: string | null; tumGun: boolean; url: string | null }>;
  "google:takvimEsitle": (girdi: GoogleTakvimEsitleGirdi) => GoogleTakvimEsitleSonucu;
  "google:sheetsAktar": (girdi: GoogleSheetsAktarGirdi) => GoogleSheetsAktarSonucu;
  "google:sheetsOku": (girdi: { url: string; sayfaAdi?: string | null }) => { sutunlar: string[]; satirlar: unknown[][]; toplam: number; bilgi: string | null } | null;
}

export type GoogleServis = "gmail" | "drive" | "takvim" | "sheets" | "gmailOku";
export type GoogleBaglantiDurumu = "BAGLI_DEGIL" | "BAGLI" | "SURESI_DOLDU" | "HATA";
export type GoogleEtkinServisler = Record<GoogleServis, boolean>;
export interface GoogleDurum { durum: GoogleBaglantiDurumu; hesapEposta: string | null; etkinServisler: GoogleEtkinServisler }
export interface GoogleIslemKaydi {
  id: number; zaman: string; kullanici: string; servis: "AUTH" | "GMAIL" | "DRIVE" | "TAKVIM" | "SHEETS";
  islem: string; ozet: string; durum: "BASARILI" | "HATA"; hata: string | null; disId: string | null; disUrl: string | null;
}
export interface GoogleYonetimOzeti {
  durum: GoogleBaglantiDurumu; hesapEposta: string | null; hesapAd: string | null; kapsamlar: string[];
  baglayanKullanici: string | null; baglantiZamani: string | null; tokenBitis: string | null; sonHata: string | null;
  clientId: string; clientSecretKayitli: boolean; izinliAlanAdi: string; redirectUri: string;
  envClientId: boolean; envClientSecret: boolean; envAlanAdi: boolean; envRedirectUri: boolean;
  etkinServisler: GoogleEtkinServisler;
  varsayilanDriveKlasorId: string | null; varsayilanDriveKlasorAd: string | null;
  varsayilanTakvimId: string; varsayilanTakvimAd: string | null;
  gunluk: GoogleIslemKaydi[];
}
export interface GoogleAyarGirdi {
  clientId?: string | null; clientSecret?: string | null; izinliAlanAdi?: string | null;
  etkinServisler?: GoogleEtkinServisler;
  varsayilanDriveKlasorId?: string | null; varsayilanDriveKlasorAd?: string | null;
  varsayilanTakvimId?: string | null; varsayilanTakvimAd?: string | null;
}
export interface GoogleTestSonucu {
  tamam: boolean; hesap: string | null;
  servisler: Record<GoogleServis, { tamam: boolean; mesaj: string }>;
}
export interface GoogleGmailGirdi {
  kime: string[]; cc?: string[]; konu: string; metin: string;
  dokumanId?: number | null; surumNo?: number | null;
}
export interface GoogleDriveOge {
  id: string; ad: string; mimeType: string; klasor: boolean;
  boyut: number | null; guncelleme: string | null; url: string | null;
}
export interface GoogleTakvimBilgisi { id: string; ad: string; birincil: boolean; erisim: string }
export interface GoogleTakvimEsitleGirdi {
  bas: string; son: string;
  kaynaklar?: Array<"etkinlik" | "alan" | "gorev" | "evrak" | "tatil" | "izin" | "odeme" | "hukuk" | "personel">;
  takvimId?: string | null;
}
export interface GoogleTakvimEsitleSonucu { eklenen: number; guncellenen: number; degismeyen: number; toplam: number; takvimId: string }
export interface GoogleSheetsAktarGirdi {
  baslik: string; sayfaAdi?: string; sutunlar: string[];
  satirlar: Array<Array<string | number | boolean | null>>;
  klasorId?: string | null;
}
export interface GoogleSheetsAktarSonucu { id: string; ad: string; url: string; satirSayisi: number }

export interface TaseronPersonelGirdisi {
  id?: number;
  taseronFirmaId: number;
  adSoyad: string;
  tc?: string | null;
  iseGiris?: string | null;
  cikis?: string | null;
  aktif?: boolean;
  aciklama?: string | null;
}
export interface TaseronPuantajDosyaOnizleme {
  anahtar: string;
  dosya: string;
  onizleme: TaseronPuantajOnizleme;
}
export interface TaseronSgkYuklemeSonucu {
  dosya: string;
  donem?: string;
  belgeCesidi?: string | null;
  satir?: number;
  hata?: string;
}

/** Haciz geçmişi (göç 0073): dosya bazında ay ay kesintiler ve kapama yazıları. */
export interface IcraGecmisKesinti { id: number | null; donem: string; tutarKurus: number; kaynak: "BORDRO" | "ELLE" | "EXCEL"; aciklama: string | null }
export interface IcraKapamaYazisi { id: number; dosyaAdi: string; boyut: number; yaziTarihi: string | null; aciklama: string | null; olusturma: string }
export interface IcraGecmisDosya {
  id: number; sira: number; tur: "HACİZ" | "NAFAKA"; icraDairesi: string | null; dosyaNo: string | null; alacakli: string | null;
  toplamBorcKurus: number | null; kesilenKurus: number; kalanKurus: number | null; durum: "AÇIK" | "CEVAPLANDI" | "KAPANDI"; aktif: boolean;
  baslangic: string; bitis: string | null; kesintiler: IcraGecmisKesinti[]; yazilar: IcraKapamaYazisi[];
}
export interface IcraGecmisSatir {
  anahtar: string; sayfa: string; satir: number; durum: "YENI" | "GUNCELLE" | "AYNI" | "HATA";
  kisi: string; eslesme: "SICIL" | "AD" | null; dosyaNo: string | null; tur: "HACİZ" | "NAFAKA"; kapali: boolean;
  sira: number | null; toplamBorcKurus: number | null; kesintiAdet: number; kesintiToplamKurus: number; ilkDonem: string | null; sonDonem: string | null;
  mesaj: string; uyarilar: string[];
}
export interface IcraGecmisSonuc {
  dosya: string; uygulandi: boolean;
  ozet: { yeni: number; guncellenen: number; ayni: number; hata: number; kesinti: number };
  satirlar: IcraGecmisSatir[]; genel: string[];
}
export interface IcraGecmisSecim { sayfalar?: Record<string, "ACIK" | "KAPALI">; aktifYap?: boolean; yilsizYil?: number; secilen?: string[] }

export type Kanal = keyof Api;
type Genel = "kayit:liste" | "kayit:ekle" | "kayit:guncelle";
/** Arayüzün gördüğü API: her kanal Promise döner; tablo-genel kanallar tipini korur (infer generic'i siler). */
export type ApiIstemci = {
  [K in Exclude<Kanal, Genel>]: Api[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<Awaited<R>> : never;
} & {
  "kayit:liste": <T extends TabloAdi>(tablo: T, filtre?: Filtre, sira?: string[]) => Promise<KayitTablolari[T][]>;
  "kayit:ekle": <T extends TabloAdi>(tablo: T, kayit: Partial<KayitTablolari[T]>) => Promise<number>;
  "kayit:guncelle": <T extends TabloAdi>(tablo: T, id: number, degisiklik: Partial<KayitTablolari[T]>) => Promise<void>;
};

/** İş analizi (yalnız sunucu/web sürümü). */
export type IsaSinif = "KD" | "IG" | "KDS";
export type IsaOtomasyon = "DUSUK" | "ORTA" | "YUKSEK";
export interface IsaSurec { id: number; firma_id: number | null; birim_id: number; kod: string; ad: string; grup: string | null; sahip_gorev_id: number | null; aktif: number }
export interface IsaThread {
  id: number; firma_id: number | null; surec_id: number; gorev_id: number; alici_gorev_id: number | null; madde_id: number | null; kod: string; ad: string;
  cikti_birimi: string; std_dk: string | number; aylik_hacim: string | number; sinif: IsaSinif; otomasyon: IsaOtomasyon; aktif: number; saat: number; golge: boolean;
}
export interface IsaPipelineAdim { id: number; sira: number; thread_id: number | null; etiket: string; birim_id: number | null; bekleme_saat: string | number }
export interface IsaPipeline {
  id: number; firma_id: number | null; kod: string; ad: string; baslangic_tetigi: string | null; bitis_ciktisi: string | null; adimlar: IsaPipelineAdim[];
  hesap: { adimSayisi: number; devirSayisi: number; toplamBeklemeSaat: number; enUzunBeklemeler: { sira: number; etiket: string; beklemeSaat: number }[] };
}
export interface IsaOzet { surecler: IsaSurec[]; threadler: IsaThread[]; pipelineler: IsaPipeline[] }
export interface IsaSuzgec { birimId?: number | null; surecId?: number | null; gorevId?: number | null; kapasite?: number | null }
export interface IsaRapor {
  kapasite: number;
  ozet: { thread: number; saat: number; fte: number; golgeSayi: number; golgeSaat: number; kdsSaat: number; kdsPay: number; yuksekOtomasyonSaat: number; yuksekOtomasyonPay: number };
  gorevler: { id: number; kod: string; ad: string; kisi: number; thread: number; saat: number; fte: number; doluluk: number | null }[];
  siniflar: Record<IsaSinif, { saat: number; pay: number }>;
  otomasyon: Record<IsaOtomasyon, { saat: number; pay: number }>;
  golge: { id: number; kod: string; ad: string; gorev: string; saat: number }[];
}
export interface IsaSurecGirdi { birimId: number; ad: string; grup?: string | null; sahipGorevId?: number | null; aktif?: boolean }
export interface IsaThreadGirdi {
  surecId: number; gorevId: number; aliciGorevId?: number | null; maddeId?: number | null; ad: string; ciktiBirimi: string;
  stdDk: number; aylikHacim: number; sinif: IsaSinif; otomasyon: IsaOtomasyon; aktif?: boolean;
}
export interface IsaPipelineGirdi { firmaId?: number | null; ad: string; baslangicTetigi?: string | null; bitisCiktisi?: string | null }
export interface IsaAdimGirdi { etiket: string; threadId?: number | null; birimId?: number | null; beklemeSaat: number }

/** Organizasyon modülü (yalnız sunucu/web sürümü; masaüstünde karşılığı yok). */
export type OrgPrimRolu = "SATIS" | "MUDUR" | "KASA" | "DEPO" | "BOLGE" | "DIGER";
export type OrgSeviye = "UST_YONETIM" | "MUDUR" | "YONETICI" | "SEF_SORUMLU" | "KIDEMLI_UZMAN" | "UZMAN" | "UZMAN_YRD" | "OPERASYON" | "DESTEK" | "OZEL";
export interface OrgBirim {
  id: number; firma_id: number | null; ust_id: number | null; tip: "DEPARTMAN" | "BIRIM"; kod: string; kisaltma: string; ad: string;
  maliyet_merkezi_kodu: string | null; aciklama: string | null; amir_gorev_id: number | null; aktif: number;
}
export interface OrgGorev {
  id: number; firma_id: number | null; birim_id: number; bagli_gorev_id: number | null; kod: string; kisaltma: string; ad: string;
  gorev_ailesi: string | null; seviye: OrgSeviye | null; prim_rolu?: OrgPrimRolu | null;
  sgk_meslek_kodu: string | null; sgk_yeterli: number | null; sgk_notu: string | null; aktif: number;
  personel_sayisi: number; yururluk_surum: number | null; tanim_sayisi: number;
}
/** Veri Kaynakları (yalnız sunucu sürümü): bağlanılan kaynaktan sunucu veriyi kendiliğinden çeker. */
export type VeriKaynagiHedefi = "excel" | "pdks" | "zirve" | "sgk_rapor" | "belge";
export type VeriKaynagiTuru = "KLASOR" | "EXCEL_DOSYA" | "HARICI_SQL" | "GOOGLE_SHEETS" | "REST_API" | "EPOSTA_IMAP" | "SYNOLOGY_DSM";
/** Türüne göre bağlantı ayarı; alanları ve kuralları sunucuda (`kaynak/baglayici.ts` AYAR_SEMALARI). Parola burada DEĞİL, `gizli` alanındadır. */
export type VeriKaynagiAyar = Record<string, string | number | boolean | string[] | null>;
export interface VeriKaynagiDosyasi { id: number; ad: string; boyut: number; degisim: string; durum: "YENI" | "ACILDI" | "ISLENDI" | "ATLANDI"; durumKullanici: string | null; durumZaman: string | null }
export interface VeriKaynagiTanimi { ad: string; tur: VeriKaynagiTuru; hedef: VeriKaynagiHedefi | null; klasor: string | null; desen: string; firmaId: number | null; aciklama: string | null; aktif: boolean; /** 0: yalnız elle */ siklikDk: number }
export interface VeriKaynagiGirdi extends VeriKaynagiTanimi { ayar: VeriKaynagiAyar; /** Boşsa kayıtlı parola korunur. */ gizli?: string | null }
export interface VeriKaynagi extends VeriKaynagiTanimi {
  id: number; durum: "BEKLIYOR" | "BAGLI" | "CEKIYOR" | "HATA" | "PASIF"; sonDeneme: string | null; sonBasari: string | null; sonDegisim: string | null; satir: number; bilgi: string | null; hata: string | null;
  sonTarama: string | null; sonHata: string | null; acabilir: boolean; gorebilir: boolean; dosyalar: VeriKaynagiDosyasi[]; /** Seçilen birden çok dosya tek tabloda. */ cokDosya: boolean;
}
export interface VeriKaynagiTest { tamam: boolean; mesaj: string | null; sutunlar: string[]; satir: number }
/** Sunucu PC'de oturum açmış kullanıcının ağ sürücüsü (X: → paylaşım adresi). */
export interface VeriKaynagiSurucu { harf: string; yol: string }
export interface VeriKaynagiYapisi { dosyalar: Array<{ ad: string; boyut: number; degisim: string }>; sayfalar: string[]; sayfa: string | null; sutunlar: string[] }
export interface VeriKaynagiOge { ad: string; yol: string; klasor: boolean }
/** `dosyali`: içinden dosya seçilir; değilse son çekilen tablo Excel olarak alınır. */
export interface SecilebilirKaynak { id: number; ad: string; tur: VeriKaynagiTuru; durum: VeriKaynagi["durum"]; dosyali: boolean; sonVeri: string | null }
export interface SecimListesi { klasorler: string[]; dosyalar: Array<{ ad: string; boyut: number; degisim: string }>; /** Yalnız en yeni 500 dosya gösterildi. */ kisaltildi: boolean }
export interface VeriKaynagiDetay {
  veri: { sutunlar: string[]; satirlar: unknown[][]; toplam: number; zaman: string } | null;
  gecmis: Array<{ zaman: string; sureMs: number; sonuc: "DEGISTI" | "AYNI" | "HATA"; satir: number; aciklama: string | null }>;
}
export interface VeriKaynaklari { kok: string | null; kaynaklar: VeriKaynagi[] }

/** SGK iş göremezlik raporları (hedefi "sgk_rapor" olan klasörlerden okunur). Bordroya/izne yazılmaz. */
export interface SgkRaporSuzgeci { bas?: string | null; bit?: string | null; tc?: string | null; firmaId?: number | null; eslesmeyen?: boolean | null }
export interface SgkRaporSatiri {
  id: number; tc: string; adSoyad: string | null; takipNo: string; siraNo: number | null; tesisKodu: string | null; bransKodu: string | null; vaka: string | null; raporDurumu: string | null;
  poliklinik: string | null; ekranaDustugu: string | null; yatis: string | null; cikis: string | null; baslama: string | null; bitis: string | null;
  gun: number | null; dosya: string; okuma: "METIN" | "OCR"; personel: Array<{ id: number; firmaId: number; ad: string; subeAd?: string | null; lokasyonAd?: string | null }>;
  izinBaslangic: string | null; izinBitis: string | null; izinGun: number | null; izinId: number | null;
  izinKayitBaslangic: string | null; izinKayitBitis: string | null; izinDurum: "GUNCEL" | "ESKI_KURAL" | "ELLE" | null;
}
export interface SgkRaporAktarimSatiri { id: number; durum: "HAZIR" | "EKLENDI" | "ZATEN" | "ATLANDI" | "HATA" | "DUZELTILECEK" | "DUZELTILDI" | "GUNCEL" | "ELLE" | "KILITLI"; mesaj: string | null; personel: string | null; baslangic: string | null; bitis: string | null; gun: number | null; eskiBitis?: string | null }
export interface SgkRaporAktarimSonucu { satirlar: SgkRaporAktarimSatiri[]; eklenen: number; atlanan: number }
export interface SgkRaporDosyasi { id: number; kaynakId: number; kaynak: string; ad: string; okundu: string | null; not: string | null; rapor: number }

export interface OrgAgac { birimler: OrgBirim[]; gorevler: OrgGorev[] }
export interface OrgBirimGirdi {
  firmaId?: number | null; ustId?: number | null; kisaltma: string; ad: string; maliyetMerkeziKodu?: string | null; aciklama?: string | null; amirGorevId?: number | null; aktif?: boolean;
}
export interface OrgGorevGirdi {
  birimId: number; kisaltma: string; ad: string; bagliGorevId?: number | null; gorevAilesi?: string | null; seviye?: OrgGorev["seviye"]; primRolu?: OrgPrimRolu | null;
  sgkMeslekKodu?: string | null; sgkYeterli?: boolean | null; sgkNotu?: string | null; aktif?: boolean;
}
export interface OrgGorevMadde { id?: number; kod: string | null; tur: "GOREV" | "SORUMLULUK" | "YETKI"; metin: string; surec_kodu?: string | null; sira?: number }
export interface OrgGorevTanimi {
  id: number; gorev_id: number; surum: number; surum_kodu: string; gorev_kod: string; belge_kodu: string | null; revizyon: string | null;
  durum: "TASLAK" | "ONAYLI" | "YURURLUKTE" | "ARSIV"; amac: string | null; nitelikler: string | null; calisma_kosullari: string | null;
  yururluk_tarihi: string | null; hazirlayan: string | null; onaylayan: string | null; maddeler: OrgGorevMadde[];
}
export interface OrgTanimGirdi {
  gorevId: number; amac?: string | null; nitelikler?: string | null; calismaKosullari?: string | null; hazirlayan?: string | null;
  maddeler: { kod?: string | null; tur: OrgGorevMadde["tur"]; metin: string; surecKodu?: string | null }[];
}
/** Organizasyon / İş analizi Excel içe aktarma (yalnız web): önizleme ve uygulama aynı sonucu biçimi döner. */
export interface OrgExcelSatir { sayfa: string; satir: number; durum: "YENI" | "GUNCELLE" | "AYNI" | "HATA"; kod: string; ad: string; mesaj: string }
export interface OrgExcelSonuc {
  dosya: string; uygulandi: boolean;
  ozet: { yeni: number; guncellenen: number; ayni: number; hata: number };
  satirlar: OrgExcelSatir[]; uyarilar: string[];
}
export interface OrgKontrol {
  gorevsizPersonel: number;
  eslesme: { gorev: string; personelSayisi: number; bagli: number; oneriGorevId: number | null; oneriKod: string | null }[];
  tanimsizGorevler: { id: number; kod: string; ad: string }[];
  sgkKodsuzGorevler: { id: number; kod: string; ad: string }[];
}

export interface MarkaBilgisi extends MarkaAyari {
  logo: string | null;
}

export interface IceDosyaOzeti {
  anahtar: string;
  dosya: string;
  sayfalar: string[];
  sayfa: string;
  baslikSatiri: number;
  basliklar: string[];
  /** Sütun başına en çok 3 dolu örnek değer */
  ornekler: string[][];
  satirSayisi: number;
}

export interface MesaiExcelDosyaOzeti extends IceDosyaOzeti {
  oneri: MesaiExcelEslesme;
}

export interface PdksDosyaOzeti {
  anahtar: string;
  dosya: string;
  sayfalar: Array<{ ad: string; bicim: PdksBicim }>;
  sayfa: string | null;
  bicim: PdksBicim | null;
  gunSayisi: number;
  uyarilar: string[];
}

export interface ZirveDosyaOzeti {
  anahtar: string;
  dosya: string;
  donemler: string[];
  alanlar: string[];
  puantajli: boolean;
  satirSayisi: number;
  kisiSayisi: number;
  uyarilar: string[];
}

export const KANALLAR: readonly Kanal[] = [
  "uygulama:bilgi", "uygulama:kopyaAl", "uygulama:yedekAl", "uygulama:yedekler", "ayar:oku", "ayar:kaydet",
  "motor:hesapla", "motor:parametreler", "kayit:liste", "kayit:ekle", "kayit:guncelle", "kayit:sil", "bordro:getir", "bordro:gecmis", "ozet:ana", "ozet:ayrinti", "ozet:duzenGetir", "ozet:duzenKaydet", "ozet:widgetTamamenSil", "ozet:widgetVeri", "bordro:puantajKaydet", "bordro:kilitle", "bordro:kilidiAc", "bordro:yilKilidi", "bordro:kisiKilitleri", "bordro:kisiKilidi", "bordro:cikti", "denetim:son", "denetim:kayit",
  "aktarim:dosyaOku", "aktarim:onizle", "aktarim:uygula", "aktarim:eslesmeler", "aktarim:eslesmeKaydet", "aktarim:eslesmeSil",
  "zirve:dosyaOku", "zirve:oku", "zirve:karsilastir", "zirve:puantajAktar", "personel:yenidenGiris",
  "takvim:ofisKaydet", "takvim:ofisSil", "studyo:kaydet", "studyo:kopyala", "studyo:tarifKaydet", "studyo:tarifSil", "otomasyon:akisKaydet", "otomasyon:akisYayimla", "otomasyon:akisAc", "otomasyon:akisSil", "otomasyon:calistir", "otomasyon:surdur", "otomasyon:calismaDurdur", "otomasyon:karar", "otomasyon:topluKarar", "alan:olustur", "alan:guncelle", "alan:sil", "alan:uyeleriBelirle", "alan:gorevKaydet", "alan:gorevSil", "alan:notKaydet", "alan:notSil", "alan:dosyaEkle", "alan:dosyaSil", "alan:kararKaydet", "alan:kararSil", "alan:formKaydet", "alan:formSil", "alan:formCevapla", "alan:kanalKaydet", "alan:mesajGonder", "alan:takvimKaydet", "alan:takvimSil", "alan:tuvalKaydet", "alan:tuvalSil", "alan:ogeKaydet", "alan:ogeSil",
  "kisi:liste", "kisi:tcAra", "kisi:kaydet", "kisi:sil", "kisi:istihdamlar", "kisi:ozlukListe", "kisi:ozlukEkle",
  "personel:iseGiris", "personel:nakil", "personel:gecmis", "personel:gecis", "personel:gecmisEkle", "personel:gecmisSil",
  "uygulama:veriKontrol", "uygulama:gunluk", "uygulama:gunlukGoster", "uygulama:temaModu", "uygulama:geriYukle", "izin:liste", "avans:liste", "izin:yillik", "izin:gunOner", "db:sema", "db:sorgu",
  "tazminat:eskiTaslak", "tazminat:sil", "tazminat:onizle", "tazminat:liste", "tazminat:getir", "tazminat:kaydet", "tazminat:durum",
  "cikis:getir", "cikis:onizle", "cikis:kaydet", "cikis:sil", "cikis:dokum", "beyanname:aphb", "beyanname:muhsgk", "beyanname:aphbXml", "beyanname:muhsgkXml", "beyanname:xmlToplu",
  "rapor:getir", "rapor:excel", "rapor:pdf", "terminal:pdf", "rapor:sablonlar", "rapor:sablonKaydet", "rapor:sablonSil",
  "sablon:liste", "sablon:ekle", "sablon:guncelle", "sablon:dosyaDegistir", "sablon:ac", "sablon:disaAktar", "sablon:sil", "sablon:alanlar",
  "belge:alanlar", "belge:uret", "ozluk:liste", "ozluk:takip", "ozluk:zorunluKaydet", "ozluk:ekle", "ozluk:guncelle", "ozluk:ac", "ozluk:disaAktar", "ozluk:sil",
  "pdf:sec", "pdf:birlestir", "pdf:bol",
  "ice:oku", "ice:denetle", "ice:uygula", "ice:sablonBos", "ice:kayitliListe", "ice:eslesmeler", "ice:eslesmeKaydet", "ice:eslesmeSil",
  "marka:getir", "marka:kaydet", "marka:logoSec", "marka:logoSil",
  "pdks:dosyaOku", "pdks:oku", "pdks:onizle", "pdks:uygula", "pdks:aktarimlar", "pdks:aktarimSil", "pdks:eslestir", "pdks:sablonBos", "pdks:eslesmeler", "pdks:eslesmeKaydet", "pdks:eslesmeSil", "pdks:kadroTasi",
  "lokasyon:katalog", "lokasyon:tipListe", "lokasyon:tipKaydet", "lokasyon:tipSil", "lokasyon:grupListe", "lokasyon:grupKaydet", "lokasyon:grupSil", "lokasyon:grupUyeleri",
  "lokasyon:kaynakListe", "lokasyon:kaynakKaydet", "lokasyon:kaynakSil", "lokasyon:eslesmeTablo", "lokasyon:eslesmeHucreKaydet", "lokasyon:eslesmeSablon", "lokasyon:eslesmeExcelOku", "lokasyon:eslesmeTopluKaydet",
  "puantaj:ay", "puantaj:donemler", "puantaj:kurallarKaydet", "puantaj:duzelt", "puantaj:duzeltmeSil", "puantaj:kirpmaKarar", "eksikGun:ay", "puantaj:normKadro", "puantaj:normKadroAta", "puantaj:izinOnerileri", "puantaj:izinKarar", "puantaj:kadroOnerileri", "puantaj:kadroKarar", "eksikGun:onayla", "eksikGun:geriAl",
  "norm:hedefKaydet", "norm:donemKopyala", "norm:gorevKaydet", "norm:gorevSil", "norm:trend", "norm:talepListe", "norm:talepKaydet", "norm:talepSil", "norm:kararGecmisi", "norm:excelSablon", "norm:excelOnizle", "norm:excelUygula", "norm:raporCikti",
  "mesai:ay", "mesai:donemler", "mesai:kurallarKaydet", "mesai:depoyaYaz", "mesai:mahsup", "mesai:ozelKuralKaydet", "mesai:ozelKuralSil", "mesai:kapat", "mesai:ac",
  "mesai:excelOku", "mesai:excelOnizle", "mesai:excelKaydet", "mesai:excelSil", "mesai:onayla", "mesai:onayGeriAl",
  "yemek:tarife", "yemek:donemler", "yemek:yukleme", "yemek:mahsup", "yemek:onayla", "yemek:onayGeriAl", "yemek:maliyeteAktar", "yemek:defter",
  "yemek:ekler", "yemek:ekEkle", "yemek:ekSil", "yemek:ekOnayla", "yemek:farkOner", "yemek:ekExcel", "yemek:siparisler", "yemek:siparisKaydet", "yemek:siparisSil", "yemek:bakiyeRaporu", "yemek:tarifeKaydet",
  "yemek:kartlar", "yemek:kartGecmisi", "yemek:kartKaydet", "yemek:kartExcelOnizle", "yemek:kartExcelUygula", "yemek:yuklemeKontrol", "yemek:yuklemeExcel", "yemek:ayrilis",
  "prim:calismaListe", "prim:calismaGetir", "prim:calismaKaydet", "prim:calismaSil", "prim:calismaKisiEkle", "prim:calismaKisiYaz", "prim:calismaKisiCikar", "prim:calismaGonder", "prim:calismaGeriCek",
  "prim:calismaKopyala", "prim:calismaResmilestir", "prim:calismaSecenekler", "prim:calismaMaliyet", "prim:calismaKiyasla", "prim:calismaButceUygula", "prim:calismaSablon", "prim:calismaExcelOku", "prim:calismaExcelUygula", "prim:calismaCikti",
  "prim:ayModu", "prim:ayParametreKaydet", "prim:ayBorcYenile", "prim:bolgeGruplarindanAl", "prim:ozetler", "prim:ay", "prim:gecmis", "prim:sablon", "prim:kadroYenile", "prim:kapsamSec", "prim:hucre", "prim:sebep", "prim:gorev", "prim:mudurAta", "prim:mkdAta", "prim:mkdKaldir", "prim:bolgeReelGuncelle", "prim:bolgeDestekEkle", "prim:bolgeDestekSil", "prim:magaza", "prim:eslestir", "prim:yoksaymayiKaldir", "prim:sayimSecimi", "prim:odemeDagitim", "prim:gonder", "prim:geriCek", "prim:gecmistenAl", "prim:dosyaAktar", "prim:parametreler", "prim:onizle", "prim:parametreKaydet", "prim:sayim", "prim:sayimEkle",
  "api:ozet", "api:ac", "api:grupAc", "api:anahtarEkle", "api:anahtarGuncelle", "api:anahtarYenile", "api:anahtarIptal", "api:gunluk",
  "satis:dosyaOku", "satis:dosyalar", "satis:dosyaMagazalari", "satis:onayla", "satis:sil", "satis:magazaBirlestir", "satis:performans", "satis:kisi", "satis:kisiGunleri", "satis:urunler",
  "oneri:liste", "oneri:onayla", "oneri:reddet", "oneri:geriAl",
  "odeme:ay", "odeme:kalemSirasi", "odeme:birinciSabitle", "odeme:birinciAc", "odeme:eksiCoz", "odeme:eksiGeriAl",
  "isa:ozet", "isa:rapor", "isa:surecKaydet", "isa:surecSil", "isa:threadKaydet", "isa:threadSil", "isa:pipelineKaydet", "isa:pipelineSil", "isa:adimKaydet",
  "belgeoku:liste", "belgeoku:yukle", "belgeoku:icerik", "belgeoku:sablonDene", "belgeoku:sablonlar", "belgeoku:sablonKaydet", "belgeoku:sablonSil", "belgeoku:sec", "belgeoku:denetle", "belgeoku:uygula", "belgeoku:yoksay", "belgeoku:yenidenAc", "belgeoku:dosya", "dosya:belgeSec",
  "vk:liste", "vk:kaydet", "vk:sil", "vk:durum", "vk:dosyaAl", "vk:veriAl", "vk:ayar", "vk:test", "vk:gozat", "vk:suruculer", "vk:yapi", "vk:cek", "vk:detay", "vk:secilebilir", "vk:secimDosyalari", "sgkrapor:liste", "sgkrapor:dosyalar", "sgkrapor:yenidenOku", "sgkrapor:izneAktar", "sgkrapor:izinDuzelt",
  "ucret:yapi", "ucret:kademeKaydet", "ucret:kademeSil", "ucret:bantKaydet", "ucret:gorevKademe",
  "kariyer:gorevler", "kariyer:notlar", "kariyer:adimlar", "kariyer:adaylar", "kariyer:yedekler", "kariyer:ayrilma", "kariyer:notKaydet", "kariyer:adimKaydet", "kariyer:adimSil", "kariyer:kritikKaydet", "kariyer:kritikSil", "kariyer:adayKaydet",
  "ucret:personel", "ucret:kararlar", "ucret:karar", "ucret:kararKaydet", "ucret:kararSil", "ucret:kararUygula", "ucret:kararGeriAl",
  "yanhak:ay", "yanhak:kaydet", "yanhak:sil", "yanhak:kapat", "yanhak:destekDoldur", "yanhak:destekTeslim", "yanhak:sablon", "yanhak:excelOku", "yanhak:excelUygula", "yanhak:maliyeteAktar", "yanhak:bordroyaOner",
  "org:sema", "org:birimKaydet", "org:birimSil", "org:gorevKaydet", "org:gorevSil", "org:tanimListe", "org:tanimKaydet", "org:tanimDurum", "org:kontrol", "org:personelEsle", "org:sablon", "org:excelOnizle", "org:excelUygula", "isa:sablon", "isa:excelOnizle", "isa:excelUygula",
  "hukuk:ozet", "hukuk:arabuluculukOner", "hukuk:arabuluculukKaydet",
  "icra:gecmis", "icra:kesintiKaydet", "icra:kesintiSil", "icra:kapamaYukle", "icra:kapamaSil", "icra:gecmisExcelOnizle", "icra:gecmisExcelUygula",
  "taseron:ozet", "taseron:donem", "taseron:faturalar", "taseron:sgkMutabakat", "taseron:surumKaydet", "taseron:surumSil", "taseron:personelKaydet",
  "taseron:puantajDosyaSec", "taseron:puantajAktar", "taseron:sgkYukle", "taseron:faturaDosyaOku", "taseron:faturaKaydet", "taseron:faturaSil",
  "taseron:sozlesmeDosyaSec", "taseron:dosyaAc",
  "finans:ozet", "finans:senkronize", "finans:kaydet", "finans:sil", "finans:durum", "finans:hareketEkle", "finans:hareketSil", "finans:topluOde", "finans:excel",
  "finans:maasListesi", "finans:maasListesiExcel",
  "finans:maasDagilimi",
  "odemeKodu:liste", "odemeKodu:kaydet", "odemeKodu:sil",
  "maasOdeme:donem", "maasOdeme:sutunEkle", "maasOdeme:sutunSil", "maasOdeme:bloke",
  "maasOdeme:donemBloke",
  "maasOdeme:kilitle", "maasOdeme:kilidiAc", "maasOdeme:finansaGonder", "maasOdeme:excel",
  "muhasebe:tahakkuk", "muhasebe:konsolide", "muhasebe:yillik", "muhasebe:reel",
  "muhasebe:yanHakListe", "muhasebe:yanHakKaydet", "muhasebe:yanHakSil",
  "muhasebe:ticariListe", "muhasebe:ticariKaydet", "muhasebe:ticariToplu",
  "muhasebe:aylikExcel", "muhasebe:yillikExcel",
  "python:ping", "python:excelOzet", "python:betikCalistir", "python:betikBicimle", "python:tabloOku", "dosya:excelSec", "dosya:excellerSec", "dosya:tabloSec", "dosya:icraSec", "dosya:kapamaSec", "dosya:klasorSec", "maas:oku", "maas:yaz", "maas:modulVeri",
  "dokuman:liste", "dokuman:surumler", "dokuman:yukle", "dokuman:surumYukle", "dokuman:geriAl", "dokuman:guncelle", "dokuman:sil", "dokuman:indir",
  "takvim:ofis", "takvim:ofisKaydet", "takvim:ofisSil", "studyo:liste", "studyo:ac", "studyo:kaydet", "studyo:kopyala", "studyo:tarifListe", "studyo:tarifKaydet", "studyo:tarifSil", "studyo:veriOnizle",
  "studyo:belgeListe", "studyo:belgeKaydet", "studyo:belgeSil", "studyo:belgeOnayla", "studyo:icKontrol", "studyo:evrakListe", "studyo:evrakKaydet", "studyo:semaListe", "studyo:semaAc", "studyo:semaKaydet", "studyo:semaSil", "otomasyon:akislar", "otomasyon:akis", "otomasyon:akisSurum", "otomasyon:akisKaydet", "otomasyon:akisYayimla", "otomasyon:akisAc", "otomasyon:akisSil", "otomasyon:calistir", "otomasyon:dene", "otomasyon:alanBul", "otomasyon:calismalar", "otomasyon:calisma", "otomasyon:surdur", "otomasyon:calismaDurdur", "otomasyon:listeler", "otomasyon:oneriler", "otomasyon:acikSayisi", "otomasyon:karar", "otomasyon:topluKarar", "alan:liste", "alan:kullanicilar", "alan:ac", "alan:olustur", "alan:guncelle", "alan:sil", "alan:uyeleriBelirle", "alan:gorevKaydet", "alan:gorevSil", "alan:notGetir", "alan:notKaydet", "alan:notSil", "alan:dosyaEkle", "alan:dosyaAl", "alan:dosyaSil", "alan:icerik", "alan:formSonuc", "alan:takvimKaydet", "alan:takvimSil", "alan:kanalListe", "alan:mesajListe", "alan:takvim", "alan:kanalKaydet", "alan:mesajGonder", "alan:kararKaydet", "alan:kararSil", "alan:formKaydet", "alan:formSil", "alan:formCevapla", "alan:tuvalListe", "alan:tuvalAc", "alan:ogeListe", "alan:ogeKaydet", "alan:ogeSil", "alan:tuvalKaydet", "alan:tuvalSil",
  "model:tanim", "model:sorgula", "model:degerler", "model:olculer", "model:olcuKaydet", "model:olcuSil", "model:sorgular", "model:sorguCalistir", "model:sorguKaydet", "model:sorguSil", "model:panolar", "model:panoKaydet", "model:panoSil",
  "google:durum", "google:yonetimOzet", "google:ayarKaydet", "google:baglantiBaslat", "google:baglantiKes", "google:test",
  "google:gmailGonder", "google:driveListe", "google:driveDokumanAktar", "google:takvimListe", "google:takvimEtkinlikler",
  "google:takvimEsitle", "google:sheetsAktar", "google:sheetsOku",
];

/** Görüntüleme modunda reddedilen kanallar (ayar:kaydet yerel dosyadır, izinli). */
export const YAZMA_KANALLARI: ReadonlySet<Kanal> = new Set([
  "ozet:widgetTamamenSil",
  "otomasyon:akisKaydet", "otomasyon:akisYayimla", "otomasyon:akisAc", "otomasyon:akisSil", "otomasyon:calistir", "otomasyon:surdur", "otomasyon:calismaDurdur", "otomasyon:karar", "otomasyon:topluKarar",
  "dokuman:yukle", "dokuman:surumYukle", "dokuman:geriAl", "dokuman:guncelle", "dokuman:sil",
  "model:sorguKaydet", "model:sorguSil", "model:olcuKaydet", "model:olcuSil", "model:panoKaydet", "model:panoSil",
  "kayit:ekle", "kayit:guncelle", "kayit:sil", "uygulama:kopyaAl", "uygulama:yedekAl",
  "bordro:puantajKaydet", "bordro:kilitle", "bordro:kilidiAc", "bordro:yilKilidi", "bordro:kisiKilidi", "aktarim:uygula", "aktarim:eslesmeKaydet", "aktarim:eslesmeSil",
  "zirve:puantajAktar", "personel:yenidenGiris",
  "kisi:kaydet", "kisi:sil", "kisi:ozlukEkle", "personel:iseGiris", "personel:nakil", "personel:gecmisEkle", "personel:gecmisSil",
  "uygulama:geriYukle", "cikis:kaydet", "cikis:sil",
  "tazminat:eskiTaslak", "tazminat:sil", "tazminat:kaydet", "tazminat:durum",
  "sablon:ekle", "sablon:guncelle", "sablon:dosyaDegistir", "sablon:sil", "belge:uret", "ozluk:ekle", "ozluk:guncelle", "ozluk:sil", "ozluk:zorunluKaydet",
  "studyo:kaydet", "studyo:kopyala", "studyo:tarifKaydet", "studyo:tarifSil", "studyo:belgeKaydet", "studyo:belgeSil", "studyo:belgeOnayla", "studyo:evrakKaydet", "studyo:semaKaydet", "studyo:semaSil",
  "ice:uygula", "ice:eslesmeKaydet", "ice:eslesmeSil",
  "marka:kaydet", "marka:logoSec", "marka:logoSil",
  "pdks:uygula", "pdks:aktarimSil", "pdks:eslestir", "pdks:eslesmeKaydet", "pdks:eslesmeSil", "pdks:kadroTasi", "puantaj:normKadroAta", "puantaj:kadroKarar", "puantaj:izinKarar",
  "norm:hedefKaydet", "norm:donemKopyala", "norm:gorevKaydet", "norm:gorevSil", "norm:talepKaydet", "norm:talepSil", "norm:excelUygula",
  "lokasyon:tipKaydet", "lokasyon:tipSil", "lokasyon:grupKaydet", "lokasyon:grupSil", "lokasyon:grupUyeleri",
  "lokasyon:kaynakKaydet", "lokasyon:kaynakSil", "lokasyon:eslesmeHucreKaydet", "lokasyon:eslesmeTopluKaydet",
  "puantaj:kurallarKaydet",
  "puantaj:duzelt", "puantaj:duzeltmeSil", "puantaj:kirpmaKarar", "eksikGun:onayla", "eksikGun:geriAl",
  "mesai:kurallarKaydet", "mesai:depoyaYaz", "mesai:mahsup", "mesai:ozelKuralKaydet", "mesai:ozelKuralSil", "mesai:kapat", "mesai:ac", "mesai:excelKaydet", "mesai:excelSil", "mesai:onayla", "mesai:onayGeriAl",
  "yemek:ekEkle", "yemek:ekSil", "yemek:ekOnayla", "yemek:farkOner", "yemek:siparisKaydet", "yemek:siparisSil", "yemek:tarifeKaydet",
  "yemek:mahsup", "yemek:onayla", "yemek:onayGeriAl", "yemek:maliyeteAktar", "yemek:kartKaydet", "yemek:kartExcelUygula", "yemek:ayrilisKaydet", "yemek:ayrilisOnayla", "yemek:ayrilisGeriAl", "yemek:ayrilisAcikKapat",
  "prim:ayModu", "prim:ayParametreKaydet", "prim:ayBorcYenile", "prim:bolgeGruplarindanAl", "prim:kadroYenile", "prim:kapsamSec", "prim:hucre", "prim:sebep", "prim:gorev", "prim:mudurAta", "prim:mkdAta", "prim:mkdKaldir", "prim:bolgeReelGuncelle", "prim:bolgeDestekEkle", "prim:bolgeDestekSil", "prim:magaza", "prim:eslestir", "prim:yoksaymayiKaldir", "prim:sayimSecimi", "prim:odemeDagitim", "prim:gonder", "prim:geriCek", "prim:gecmistenAl", "prim:dosyaAktar", "prim:parametreKaydet", "prim:sayimEkle",
  "api:ac", "api:grupAc", "api:anahtarEkle", "api:anahtarGuncelle", "api:anahtarYenile", "api:anahtarIptal",
  "satis:dosyaOku", "satis:onayla", "satis:sil", "satis:magazaBirlestir",
  "oneri:onayla", "oneri:reddet", "oneri:geriAl",
  "odeme:kalemSirasi", "odeme:birinciSabitle", "odeme:birinciAc", "odeme:eksiCoz", "odeme:eksiGeriAl",
  "hukuk:arabuluculukKaydet",
  "icra:kesintiKaydet", "icra:kesintiSil", "icra:kapamaYukle", "icra:kapamaSil", "icra:gecmisExcelUygula",
  "belgeoku:yukle", "belgeoku:sablonKaydet", "belgeoku:sablonSil", "belgeoku:sec", "belgeoku:uygula", "belgeoku:yoksay", "belgeoku:yenidenAc",
  "vk:kaydet", "vk:sil", "vk:durum", "vk:cek", "sgkrapor:yenidenOku", "sgkrapor:izneAktar", "sgkrapor:izinDuzelt",
  "ucret:kararKaydet", "ucret:kararSil", "ucret:kararUygula", "ucret:kararGeriAl", "ucret:kademeKaydet", "ucret:kademeSil", "ucret:bantKaydet", "ucret:gorevKademe",
  "kariyer:notKaydet", "kariyer:adimKaydet", "kariyer:adimSil", "kariyer:kritikKaydet", "kariyer:kritikSil", "kariyer:adayKaydet",
  "prim:calismaKaydet", "prim:calismaSil", "prim:calismaKisiEkle", "prim:calismaKisiYaz", "prim:calismaKisiCikar", "prim:calismaGonder", "prim:calismaGeriCek",
  "prim:calismaKopyala", "prim:calismaResmilestir", "prim:calismaButceUygula", "prim:calismaExcelUygula",
  "yanhak:kaydet", "yanhak:sil", "yanhak:kapat", "yanhak:destekDoldur", "yanhak:destekTeslim", "yanhak:excelUygula", "yanhak:maliyeteAktar", "yanhak:bordroyaOner",
  "org:birimKaydet", "org:birimSil", "org:gorevKaydet", "org:gorevSil", "org:tanimKaydet", "org:tanimDurum", "org:personelEsle",
  "isa:surecKaydet", "isa:surecSil", "isa:threadKaydet", "isa:threadSil", "isa:pipelineKaydet", "isa:pipelineSil", "isa:adimKaydet", "org:excelUygula", "isa:excelUygula",
  "taseron:surumKaydet", "taseron:surumSil", "taseron:personelKaydet", "taseron:puantajAktar", "taseron:sgkYukle", "taseron:faturaKaydet", "taseron:faturaSil",
  "finans:senkronize", "finans:kaydet", "finans:sil", "finans:durum", "finans:hareketEkle", "finans:hareketSil", "finans:topluOde",
  "odemeKodu:kaydet", "odemeKodu:sil",
  "maasOdeme:sutunEkle", "maasOdeme:sutunSil", "maasOdeme:bloke", "maasOdeme:kilitle", "maasOdeme:kilidiAc", "maasOdeme:finansaGonder",
  "maasOdeme:donemBloke",
  "muhasebe:yanHakKaydet", "muhasebe:yanHakSil", "muhasebe:ticariKaydet", "muhasebe:ticariToplu",
  "rapor:sablonKaydet", "rapor:sablonSil",
  "google:ayarKaydet", "google:baglantiBaslat", "google:baglantiKes", "google:test",
  "google:gmailGonder", "google:driveDokumanAktar", "google:takvimEsitle", "google:sheetsAktar",
]);

/** Rapor isteği (Raporlar ekranı). */
export type RaporIstegi =
  | { tur: "maliyet"; bas: string; son: string; grup: "AY" | "SUBE" | "LOKASYON" | "LOKASYON_GRUP" | "PERSONEL"; lokasyonTipId?: number | null; lokasyonGrupId?: number | null }
  | { tur: "personel"; tarih: string | null; lokasyonGrupId?: number | null }
  | { tur: "ucret"; bas: string | null; son: string | null; lokasyonGrupId?: number | null }
  | { tur: "izin"; bas: string; son: string; lokasyonGrupId?: number | null }
  | { tur: "avans"; bas: string; son: string; lokasyonGrupId?: number | null }
  | { tur: "banka"; yil: number; ay: number; odeme?: BankaOdemeTuru; lokasyonGrupId?: number | null }
  | { tur: "fis"; yil: number; ay: number; lokasyonGrupId?: number | null }
  | { tur: "karsilastirma"; yil1: number; ay1: number; yil2: number; ay2: number; lokasyonGrupId?: number | null }
  | { tur: "turnover"; bas: string; son: string; grup: "AY" | "SUBE" | "LOKASYON" | "LOKASYON_GRUP" | "NEDEN" | "DETAY"; lokasyonTipId?: number | null; lokasyonGrupId?: number | null }
  | { tur: "tazminat"; yil: number; ay: number; lokasyonGrupId?: number | null }
  | { tur: "karsilik"; tarih: string; lokasyonGrupId?: number | null }
  | { tur: "demografi"; tarih: string; lokasyonGrupId?: number | null }
  | { tur: "tesvik"; bas: string; son: string; grup: "KANUN" | "SUBE" | "LOKASYON" | "LOKASYON_GRUP" | "AY"; lokasyonTipId?: number | null; lokasyonGrupId?: number | null }
  | { tur: "kalem"; bas: string; son: string; altTur: "ODEME" | "KESINTI"; lokasyonGrupId?: number | null }
  | { tur: "mesaiDevamsizlik"; yil: number; basAy: number; sonAy: number; lokasyonGrupId?: number | null }
  | { tur: "karne"; personelId: number; yil: number };

/** Belge üretme isteği. izinId/avansId/icraId/arabuluculukId seçilen kayıt için (tek personelde). */
export interface BelgeIstegi {
  sablonId: number;
  personelIdler: number[];
  izinId?: number | null;
  avansId?: number | null;
  icraId?: number | null;
  arabuluculukId?: number | null;
  pdf: boolean;
  ozluk: boolean;
  evrakKayit?: boolean;
  belgeId?: number | null;
  muhatap?: string;
  birim?: string;
}

export const BELGE_TURLERI = ["İŞ SÖZLEŞMESİ", "İZİN FORMU", "AVANS MAKBUZU", "İBRANAME", "İŞTEN ÇIKIŞ", "HUKUKİ", "DİĞER"] as const;
export const OZLUK_TURLERI = ["SÖZLEŞME", "KİMLİK", "DİPLOMA / SERTİFİKA", "SAĞLIK RAPORU", "İZİN", "AVANS", "ÇIKIŞ", "HUKUKİ", "ÜRETİLEN BELGE", "DİĞER"] as const;

/** Ofis Araçları > Dokümanlar (yalnız sunucu/web sürümü). rpc/dokuman.ts ile aynı alanlar. */
export interface DokumanBilgisi {
  id: number; firma_id: number | null; klasor: string; ad: string; tur: "DOCX" | "XLSX" | "PDF"; guncel_no: number;
  olusturan: string; guncelleme: string; boyut: number; son_kullanici: string; son_aciklama: string | null;
}
export interface DokumanSurumu { id: number; no: number; dosya_adi: string; boyut: number; aciklama: string | null; kullanici: string; olusturma: string; guncel: boolean }

/** Çalışma alanları (yalnız sunucu/web sürümü). */
export type CalismaGorevDurumu = "YAPILACAK" | "SURUYOR" | "BEKLIYOR" | "BITTI";
export interface CalismaAlaniOzeti { id: number; tur: "KISISEL" | "EKIP"; ad: string; simge: string | null; renk: string | null; aciklama: string | null; firmaId: number | null; arsivde: boolean; uyeSayisi: number; acikGorev: number; uye: boolean }
export interface CalismaAlaniIci {
  alan: { id: number; tur: "KISISEL" | "EKIP"; ad: string; simge: string | null; renk: string | null; aciklama: string | null; firmaId: number | null; arsivde: boolean };
  yetki: "SAHIP" | "DUZENLE" | "GORUNTULE" | "YONETICI"; duzenle: boolean; yonet: boolean;
  gorevler: Array<{ id: number; baslik: string; aciklama: string | null; durum: CalismaGorevDurumu; sonTarih: string | null; atananId: number | null; atanan: string | null }>;
  notlar: Array<{ id: number; baslik: string; guncelleme: string }>;
  dosyalar: Array<{ id: number; ad: string; boyut: number; olusturma: string }>;
  uyeler: Array<{ kullaniciId: number; adSoyad: string; yetki: "GORUNTULE" | "DUZENLE" }>;
}

export type CalismaKararDurumu = "ONERILDI" | "KABUL" | "RED" | "GECERSIZ";
export interface CalismaFormSorusu { id: string; etiket: string; tur: "METIN" | "UZUN" | "SAYI" | "SECIM" | "EVET_HAYIR"; secenekler?: string[]; zorunlu: boolean }
export interface CalismaIcerik {
  kararlar: Array<{ id: number; baslik: string; baglam: string; secenekler: string; karar: string; gerekce: string; durum: CalismaKararDurumu; kararTarihi: string | null; yazan: string }>;
  formlar: Array<{ id: number; baslik: string; aciklama: string; sorular: CalismaFormSorusu[]; acik: boolean; gorevOlustur: boolean; benimCevabim: Record<string, string | number | boolean> | null; cevapSayisi: number | null }>;
}

export interface CalismaKanal { id: number; ad: string; aciklama: string | null; ozel: boolean; arsivde: boolean; okunmamis: number; sonMesaj: string | null; uyeler: number[] | null }
export interface CalismaMesaj { id: number; gonderenId: number; gonderen: string; metin: string; olusturma: string }
export type CalismaOgeTuru = "EVRAK" | "ADAY" | "TOPLANTI" | "SEMA" | "SUNUM";
export interface CalismaOge { id: number; tur: CalismaOgeTuru; baslik: string; durum: string | null; tarih: string | null; veri: any; surum: number; yazan: string | null; guncelleme: string }
export interface CalismaTuvalOzet { id: number; ad: string; ikon: string; renk: number; yapitSayisi: number; guncelleme: string; surum: number; maasli: boolean; kilitli: boolean }
export interface CalismaTakvimOgesi {
  id: string; kaynak: "etkinlik" | "gorev" | "evrak" | "tatil" | "alan" | "izin" | "odeme" | "hukuk" | "personel"; baslik: string; baslangic: string; bitis: string | null; tumGun: boolean;
  kayitId: number | null; aciklama: string | null; durum: string | null; renk: string | null; duzenlenebilir: boolean;
  /** Öğenin geldiği çalışma alanı (ofis takviminde kaynak = alan | gorev). */
  alanAdi?: string | null;
}

/* ---------- Ana Sayfa Widget Sistemi ---------- */
export interface AnaWidgetOgesi {
  oid: string;
  wid: string;
  w: number;
  h: number;
  /** 1-tabanlı 24 sütunlu ızgara başlangıç sütunu (1..24, x + w - 1 <= 24). */
  x?: number;
  /** 1-tabanlı ızgara başlangıç satırı (1..3200). */
  y?: number;
  ayar: Record<string, unknown>;
}
export interface AnaSayfaTuvali {
  id: string;
  ad: string;
  duzen: AnaWidgetOgesi[];
  notMetin: string;
}
export interface AnaSayfaDuzen {
  profil: string;
  duzen: AnaWidgetOgesi[];
  notMetin: string;
  /** Yanıtta tüm tuval anlık görüntüleri; kayıtta yalnız değişenler gönderilir. Eski istemciler göndermeyebilir. */
  tuvaller?: AnaSayfaTuvali[];
  /** Sunucudan gelen kişisel kütüphane; düzen kaydıyla silinmez. */
  kutuphane?: AnaWidgetKutuphaneKaydi[];
  /** Yalnız açık editör kaydında gönderilir; yerleşim kaydı tasarımı değiştirmez. */
  tasarimKaydi?: AnaWidgetKutuphaneKaydi;
  guncelleme?: string | null;
}
export interface AnaWidgetKutuphaneKaydi {
  id: string;
  w: number;
  h: number;
  tasarim: import("./widget-tasarim").WidgetTasarimi;
}
export interface AnaWidgetVeriPaketi {
  onayKuyrugu?: {
    toplam: number;
    satirlar: Array<{ id: string; tur: "Kadro" | "Mesai" | "Prim" | "Yan Hak" | "Otomasyon"; baslik: string; kisi: string; firmaKisa: string; tutarKurus: number | null; tarih: string; hedefModul: string }>;
  } | null;
  riskEk?: {
    mesai270: number | null;
    eksikEvrak: number | null;
    sgkPdf: number | null;
    eksikGun: number | null;
  } | null;
  denemeSuresi?: Array<{ id: number; adSoyad: string; yer: string; firmaKisa: string; tip: "Deneme süresi" | "Belirli süreli"; kalanGun: number; tarih: string }> | null;
  aydanAyaFark?: {
    oncekiBrutKurus: number;
    buBrutKurus: number;
    oncekiMaliyetKurus: number;
    buMaliyetKurus: number;
    girisEtkisiKurus: number;
    cikisEtkisiKurus: number;
    girisMaliyetEtkisiKurus: number;
    cikisMaliyetEtkisiKurus: number;
    digerBrutFarkKurus: number;
    digerMaliyetFarkKurus: number;
  } | null;
  eksikEvrak?: {
    skorYuzde: number;
    toplamKisi: number;
    tamKisi: number;
    turler: Array<{ tur: string; eksik: number }>;
    liste: Array<{ id: number; adSoyad: string; yer: string; tur: string; girisGun: number }>;
  } | null;
  tesvik?: {
    ayToplamKurus: number;
    yilToplamKurus: number;
    ayKalemler: Array<{ kod: string; tutarKurus: number }>;
    yilKalemler: Array<{ kod: string; tutarKurus: number }>;
  } | null;
  magazaReel?: Array<{ lokasyonId: number; ad: string; maliyetKurus: number; ciroKurus: number; oranYuzde: number }> | null;
  kidemYuku?: {
    toplamKidemKurus: number | null;
    toplamIzinGun: number;
    aktifKisi: number;
    dilimler: Array<{ etiket: string; kisi: number; oranYuzde: number }>;
  } | null;
  beyanname?: Array<{ firmaId: number; kod: string; unvan: string; eBildirge: "Hazır" | "Kontrol" | "Eksik"; muhsgk: "Hazır" | "Kontrol" | "Eksik"; karsilastirma: "Hazır" | "Kontrol" | "Eksik"; banka: "Hazır" | "Kontrol" | "Eksik" }> | null;
  normKadro?: {
    acikTalep: number;
    satirlar: Array<{ lokasyonId: number; kod: string; ad: string; norm: number; fiili: number; fark: number }>;
  } | null;
  primKota?: Array<{ magazaId: number; ad: string; satisKurus: number; kotaKurus: number; oranYuzde: number }> | null;
  puantajIsi?: Array<{ gun: number; yillik: number; rapor: number; devamsiz: number; diger: number; toplam: number }> | null;
  pdksDurum?: {
    sonAktarim: string | null;
    dosyaAdi: string | null;
    eslesmeyenKisi: number;
    eksikCikis: number;
    toplamBasim: number;
    lokasyonSayisi: number;
  } | null;
  hukukIcra?: {
    arabuluculuk: Array<{ id: number; tip: string; baslik: string; tarih: string; durum: string; tutarKurus: number | null }>;
    icraDosyaSayisi: number | null;
    icraAylikKurus: number | null;
  } | null;
  demografi?: {
    firmalar: Array<{ firmaId: number; kod: string; unvan: string; calisan: number; gerekliEngelli: number; mevcutEngelli: number | null }>;
    belirsiz: number;
    kismi: number;
    belirli: number;
  } | null;
  taseron?: Array<{ id: number; ad: string; hizmet: string; kisi: number; tutarKurus: number | null; puantaj: "tamam" | "eksik"; fatura: "tamam" | "eksik"; sgk: "tamam" | "eksik" }> | null;
  kutlamalar?: {
    dogum: Array<{ id: number; adSoyad: string; yer: string; tarih: string; kalanGun: number }> | null;
    kidem: Array<{ id: number; adSoyad: string; yer: string; tarih: string; yil: number }>;
  } | null;
  yanhak?: {
    multinet: { kisi: number; tutarKurus: number | null; onayli: number; oneri: number } | null;
    yol: { kisi: number; tutarKurus: number | null } | null;
    saglik: { kisi: number; tutarKurus: number | null; yakinBitis: number } | null;
    aracGsm: { adet: number; tutarKurus: number | null } | null;
  } | null;
  ucretBant?: Array<{ kademe: string; altKurus: number; ortaKurus: number; ustKurus: number; ortKurus: number; kisi: number; altinda: number; ustunde: number }> | null;
  kariyer?: {
    roller: Array<{ ad: string; kritikSayisi: number; yedekliSayisi: number; oranYuzde: number }>;
    dagilim: Array<{ harf: string; adet: number; oranYuzde: number }>;
    yil: number;
  } | null;
  gorevlerim?: {
    kisiselAlanId: number | null;
    satirlar: Array<{ id: number; alanId: number; baslik: string; aciklama: string | null; atananId: number | null; durum: CalismaGorevDurumu; sonTarih: string | null; alanAdi: string }>;
  } | null;
  takvim?: Array<{ id: string; gun: string; baslik: string; tip: "Yasal" | "Ekip" | "Finans"; kalanGun: number }> | null;
  belgeStudyo?: {
    sonEvrakNo: string | null;
    taslakSayisi: number;
    yayindaSayisi: number;
    sablonlar: Array<{ id: number; ad: string; turKodu: string }>;
  } | null;
  sunucuNabiz?: {
    dbMs: number;
    bellekMb: number;
    toplamBellekMb: number;
    bosDiskMb: number | null;
    yedekAcik: boolean;
    yedekSonBasari: string | null;
    yedekTamam: boolean | null;
    driveAcik: boolean;
    driveSonBasari: string | null;
    aktifKaynak: number;
    bekleyenBelge: number;
  } | null;
  veriModeli?: {
    birimler: Array<{ ad: string; kisi: number; maliyetKurus: number | null }>;
    kayitliSorgular: Array<{ id: number; ad: string; gorunum: string }>;
  } | null;
  trendUzun?: Array<{ yil: number; ay: number; kisi: number; brutToplamKurus: number | null; netOdenecekKurus: number | null; maliyetKurus: number | null }> | null;
  subelerTumu?: Array<{ subeId: number; firmaKisa: string; kod: string; ad: string; kisi: number; kayitli: number; durum: "BAŞLANMADI" | "TASLAK" | "KİLİTLİ" }> | null;
  odemeTakvimi?: Array<{ tur: string; baslik: string; tutarKurus: number; odenenKurus: number; vadeTarihi: string }> | null;
}
