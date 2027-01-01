/** 40 Widget ID → React bileşen eşleme tablosu. */
import { TasarimWidget } from "../TasarimWidget";
import type { ReactNode } from "react";
import type { AnaWidgetOgesi } from "../../../../../shared/api";
import type { WidgetBaglami, WidgetId } from "../tipler";
import { KpiDevir, KpiKilit, KpiMaliyet, KpiPersonel } from "./OzetKpiWidgetlar";
import { AydanAyaFark, DenemeSuresi, DikkatRadari, EksikEvrak, OnayKuyrugu } from "./OnayRiskWidgetlar";
import { AylikAkis, BeyannameDurum, GomuluHizliHesap, KidemYuku, MagazaReelMaliyet, OdemeTakvimi, TesvikKazanci, TrendGrafik } from "./BordroFinansWidgetlar";
import { FirmalarTablo, NormKadroWidget, PdksCanli, PrimKota, PuantajIsiHaritasi, SubeDurumlari } from "./MagazaOpWidgetlar";
import { DemografiKadro, Hareketler, HukukIcra, KariyerYedekleme, Kutlamalar, MultinetYanHak, TaseronMutabakat, UcretBant } from "./IkHukukYanHakWidgetlar";
import { BelgeStudyo, Gorevlerim, HizliIslemler, HizliNot, PersisAiHizli, SonDegisiklikler, SunucuKaynaklar, TakvimYasal, VeriModeliKart } from "./OfisSistemWidgetlar";

export function widgetIcerik(oge: AnaWidgetOgesi, b: WidgetBaglami): ReactNode {
  switch (oge.wid as WidgetId) {
    case "tasarim": return <TasarimWidget oge={oge} b={b} />;
    case "kpi-personel": return <KpiPersonel oge={oge} b={b} />;
    case "kpi-maliyet": return <KpiMaliyet oge={oge} b={b} />;
    case "kpi-kilit": return <KpiKilit b={b} />;
    case "kpi-devir": return <KpiDevir b={b} />;
    case "onay-kuyrugu": return <OnayKuyrugu b={b} />;
    case "dikkat-radari": return <DikkatRadari oge={oge} b={b} />;
    case "deneme-suresi": return <DenemeSuresi oge={oge} b={b} />;
    case "aydan-aya-fark": return <AydanAyaFark oge={oge} b={b} />;
    case "eksik-evrak": return <EksikEvrak oge={oge} b={b} />;
    case "aylik-akis": return <AylikAkis b={b} />;
    case "trend-grafik": return <TrendGrafik oge={oge} b={b} />;
    case "hizli-hesap": return <GomuluHizliHesap b={b} />;
    case "odeme-takvimi": return <OdemeTakvimi b={b} />;
    case "tesvik-kazanci": return <TesvikKazanci oge={oge} b={b} />;
    case "magaza-reel-maliyet": return <MagazaReelMaliyet oge={oge} b={b} />;
    case "kidem-yuku": return <KidemYuku b={b} />;
    case "beyanname-durum": return <BeyannameDurum b={b} />;
    case "firmalar-tablo": return <FirmalarTablo b={b} />;
    case "norm-kadro": return <NormKadroWidget oge={oge} b={b} />;
    case "prim-kota": return <PrimKota oge={oge} b={b} />;
    case "puantaj-isi-haritasi": return <PuantajIsiHaritasi b={b} />;
    case "sube-durumlari": return <SubeDurumlari oge={oge} b={b} />;
    case "pdks-canli": return <PdksCanli b={b} />;
    case "hareketler": return <Hareketler oge={oge} b={b} />;
    case "hukuk-icra": return <HukukIcra b={b} />;
    case "demografi-kadro": return <DemografiKadro b={b} />;
    case "taseron-mutabakat": return <TaseronMutabakat b={b} />;
    case "kutlamalar": return <Kutlamalar oge={oge} b={b} />;
    case "multinet-yanhak": return <MultinetYanHak oge={oge} b={b} />;
    case "ucret-bant": return <UcretBant b={b} />;
    case "kariyer-yedekleme": return <KariyerYedekleme b={b} />;
    case "gorevlerim": return <Gorevlerim b={b} />;
    case "takvim-yasal": return <TakvimYasal b={b} />;
    case "hizli-islemler": return <HizliIslemler oge={oge} b={b} />;
    case "persis-ai": return <PersisAiHizli b={b} />;
    case "veri-modeli-kart": return <VeriModeliKart oge={oge} b={b} />;
    case "son-degisiklikler": return <SonDegisiklikler oge={oge} b={b} />;
    case "hizli-not": return <HizliNot b={b} />;
    case "belge-studyosu": return <BelgeStudyo b={b} />;
    case "sunucu-kaynaklar": return <SunucuKaynaklar b={b} />;
    default:
      return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Bilinmeyen widget</div>;
  }
}
