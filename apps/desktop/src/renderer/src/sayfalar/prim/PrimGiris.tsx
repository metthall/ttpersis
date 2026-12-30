/**
 * Prim / İkramiye karşılama ekranı: üç dikey blok (Mağaza Primleri, İkramiye Çalışmaları, Merkez – Depo Prim Çalışmaları)
 * İkramiye ve Merkez-Depo bölümleri: PrimCalismalari.tsx.
 */
import { ArrowRight, Building2, Gift, Store, Trophy, type LucideIcon } from "lucide-react";
import type { PrimGirisOzeti } from "../../../../shared/api";
import { AY_ADI } from "@/lib/donem";
import { cn } from "@/lib/utils";
import { DurumRozeti } from "../yanhaklar/YanHaklarOrtak";
import { Bos, Kart, tam } from "./ortak";

export type PrimBolumu = "giris" | "magaza" | "ikramiye" | "merkezDepo";

const donemMetni = (d: { yil: number; ay: number } | null): string => (d ? `${AY_ADI[d.ay - 1]} ${d.yil}` : "Henüz çalışma yok");

interface BlokProps {
  baslik: string;
  aciklama: string;
  ikon: LucideIcon;
  gradyan: string;
  ikonSinifi: string;
  rozet: React.ReactNode;
  satirlar: Array<[string, React.ReactNode]>;
  eylem: string;
  onClick: () => void;
}

function Blok({ baslik, aciklama, ikon: Ikon, gradyan, ikonSinifi, rozet, satirlar, eylem, onClick }: BlokProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative flex h-full min-h-[26rem] flex-col justify-between overflow-hidden rounded-2xl border bg-card p-6 text-left transition-all hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className={cn("pointer-events-none absolute inset-0 bg-gradient-to-b opacity-60 dark:opacity-40", gradyan)} />
      <Ikon className="pointer-events-none absolute -right-6 -bottom-6 size-44 text-foreground opacity-[0.06] transition-transform duration-300 group-hover:scale-105 dark:opacity-[0.08]" strokeWidth={1.5} />

      <div className="relative space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className={cn("flex size-12 items-center justify-center rounded-xl border", ikonSinifi)}>
            <Ikon className="size-6" />
          </div>
          {rozet}
        </div>

        <div className="space-y-1.5">
          <h2 className="text-xl font-semibold tracking-tight">{baslik}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">{aciklama}</p>
        </div>

        <div className="space-y-2.5 rounded-xl border bg-background/60 p-4 text-sm backdrop-blur-[2px]">
          {satirlar.map(([etiket, deger]) => (
            <div key={etiket} className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">{etiket}</span>
              <span className="tabular font-medium text-right">{deger}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="relative mt-6 flex items-center justify-between border-t border-border/60 pt-4 text-sm font-medium text-primary">
        <span>{eylem}</span>
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
      </div>
    </button>
  );
}

interface GirisProps {
  ozet: PrimGirisOzeti | null;
  yukleniyor: boolean;
  hata: string;
  ac: (bolum: Exclude<PrimBolumu, "giris">, donem?: { yil: number; ay: number }) => void;
}

export function PrimGiris({ ozet, yukleniyor, hata, ac }: GirisProps) {
  const m = ozet?.magaza;
  const ik = ozet?.ikramiye;
  const md = ozet?.merkezDepo;
  const magazaTon = m?.durum === "GÖNDERİLDİ" ? "bilgi" : m?.durum === "TASLAK" ? "uyari" : "notr";
  const magazaDurum = m?.durum === "GÖNDERİLDİ" ? "Bordroya gönderildi" : m?.durum === "TASLAK" ? "Taslak" : "Veri yok";

  return (
    <div className="flex h-full min-h-0 flex-col gap-5 overflow-auto p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Trophy className="size-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold leading-tight">Prim / İkramiye</h1>
            <p className="text-xs text-muted-foreground">Çalışma alanını seçin; her blok kendi güncel özetini gösterir.</p>
          </div>
        </div>
        {yukleniyor && !ozet && <span className="text-xs text-muted-foreground">Özet yükleniyor…</span>}
      </div>

      {hata ? (
        <Kart><Bos>{hata}</Bos></Kart>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-3">
          <Blok
            baslik="Mağaza Primleri"
            aciklama="Satış, kota, belge ortalaması, online paket, bölge müdürü primi, sayım kesintisi ve bordro öneri süreci."
            ikon={Store}
            gradyan="from-amber-500/15 via-amber-500/5 to-transparent"
            ikonSinifi="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
            rozet={<DurumRozeti ton={magazaTon}>{ozet ? magazaDurum : "…"}</DurumRozeti>}
            satirlar={[
              ["Son dönem", m ? donemMetni(m.sonDonem) : "—"],
              ["Kapsam", m ? (m.kapsamAd ?? "Tüm lokasyonlar") : "—"],
              ["Kişi / primli", m ? `${m.kisiSayisi} / ${m.primliSayisi}` : "—"],
              ["Toplam net prim", m ? `${tam(m.netKurus)} TL` : "—"],
              ["Bordro onayı", m ? `${m.onayliSayisi} onaylı · ${m.bekleyenOnay} bekleyen` : "—"],
              ["Toplam çalışma", m ? `${m.toplamCalisma} ay` : "—"],
            ]}
            eylem="Mağaza primlerine gir"
            onClick={() => ac("magaza", m?.sonDonem ?? undefined)}
          />

          <Blok
            baslik="İkramiye Çalışmaları"
            aciklama="Dönemsel ve özel ikramiye hesapları, kişi kapsamı ve onaylı bordro aktarımlarının merkezi çalışma alanı."
            ikon={Gift}
            gradyan="from-emerald-500/15 via-emerald-500/5 to-transparent"
            ikonSinifi="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            rozet={<DurumRozeti ton={ik?.calismaSayisi ? "yesil" : "notr"}>{ik ? (ik.calismaSayisi ? `${ik.calismaSayisi} çalışma` : "Hazır") : "…"}</DurumRozeti>}
            satirlar={[
              ["Son dönem", ik ? donemMetni(ik.sonDonem) : "—"],
              ["Çalışma sayısı", ik ? `${ik.calismaSayisi} çalışma` : "—"],
              ["Kapsanan kişi", ik ? `${ik.kisiSayisi} kişi` : "—"],
              ["Son dönem toplamı", ik ? `${tam(ik.toplamKurus)} TL` : "—"],
              ["Durum", ik ? (ik.calismaSayisi ? "Kayıt var" : "Henüz yok") : "—"],
            ]}
            eylem="İkramiye alanını aç"
            onClick={() => ac("ikramiye")}
          />

          <Blok
            baslik="Merkez – Depo Prim Çalışmaları"
            aciklama="Merkez ofis ve lojistik/depo lokasyonlarına yönelik performans primi ve ekip çalışması alanı."
            ikon={Building2}
            gradyan="from-sky-500/15 via-sky-500/5 to-transparent"
            ikonSinifi="border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300"
            rozet={<DurumRozeti ton={md?.calismaSayisi ? "bilgi" : "notr"}>{md ? (md.calismaSayisi ? `${md.calismaSayisi} çalışma` : "Hazır") : "…"}</DurumRozeti>}
            satirlar={[
              ["Kapsam lokasyonu", md ? `${md.lokasyonSayisi} lokasyon` : "—"],
              ["Aktif personel", md ? `${md.personelSayisi} kişi` : "—"],
              ["Çalışma sayısı", md ? `${md.calismaSayisi} çalışma` : "—"],
              ["Son dönem", md ? donemMetni(md.sonDonem) : "—"],
              ["Toplam tutar", md ? `${tam(md.toplamKurus)} TL` : "—"],
            ]}
            eylem="Merkez – Depo alanını aç"
            onClick={() => ac("merkezDepo")}
          />
        </div>
      )}
    </div>
  );
}
