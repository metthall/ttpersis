/** Ofis, AI & Sistem grubu (9 widget). */
import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Plus, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import type { AnaWidgetOgesi } from "../../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { kisaTl } from "@/lib/grafik";
import { cn } from "@/lib/utils";
import { islemIzni } from "../../../lib/alan-izin";
import { persisAiAc } from "../../../lib/persis-ai-kopru";
import { KISAYOL_SECENEKLERI } from "../katalog";
import type { WidgetBaglami } from "../tipler";

const TABLO_ADI: Record<string, string> = {
  firma: "Firma", sube: "Şube", personel: "Personel kartı", bordro_satiri: "Bordro satırı",
  bordro_donemi: "Bordro dönemi", izin: "İzin", personel_izni: "İzin", avans: "Avans",
  lokasyon: "Lokasyon", cikis_kaydi: "İşten çıkış",
};
const ISLEM_ADI: Record<string, string> = { EKLE: "eklendi", "GÜNCELLE": "güncellendi", "SİL": "silindi" };

export function Gorevlerim({ b }: { b: WidgetBaglami }) {
  const [yeni, setYeni] = useState("");
  const [mesgul, setMesgul] = useState(false);
  const v = b.veri.gorevlerim;
  const satirlar = v?.satirlar ?? [];

  const tamamla = async (g: (typeof satirlar)[number]) => {
    if (!islemIzni("calisma.oku")) return;
    try {
      await window.api["alan:gorevKaydet"]({
        alanId: g.alanId,
        id: g.id,
        baslik: g.baslik,
        aciklama: g.aciklama ?? undefined,
        sonTarih: g.sonTarih ?? undefined,
        atananId: g.atananId ?? undefined,
        durum: "BITTI",
      });
      toast.success("Görev tamamlandı");
      b.veriyiYenile();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const ekle = async (e: FormEvent) => {
    e.preventDefault();
    if (!yeni.trim() || !v?.kisiselAlanId || mesgul || !islemIzni("calisma.oku")) return;
    setMesgul(true);
    try {
      await window.api["alan:gorevKaydet"]({ alanId: v.kisiselAlanId, baslik: yeni.trim(), durum: "YAPILACAK" });
      setYeni("");
      b.veriyiYenile();
      toast.success("Görev eklendi");
    } catch (err) {
      toast.error(hataMesaji(err));
    } finally {
      setMesgul(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5 ana-ince-kaydir">
        {satirlar.map((g) => (
          <label key={g.id} className="flex cursor-pointer items-center gap-2 rounded-lg border bg-background/60 px-2.5 py-2 hover:bg-accent/40">
            <Checkbox checked={false} onCheckedChange={() => void tamamla(g)} />
            <span className="min-w-0 flex-1 truncate text-xs font-medium">{g.baslik}</span>
            <span className="shrink-0 text-[10px] text-muted-foreground">{g.sonTarih ? g.sonTarih.slice(5) : g.alanAdi}</span>
          </label>
        ))}
        {!satirlar.length && (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Açık göreviniz yok.</div>
        )}
      </div>
      {v?.kisiselAlanId ? (
        <form onSubmit={ekle} className="flex shrink-0 gap-1.5">
          <Input value={yeni} onChange={(e) => setYeni(e.target.value)} placeholder="Yeni görev ekle…" className="h-8 text-xs" />
          <Button size="sm" type="submit" disabled={mesgul || !yeni.trim()} className="h-8 px-2.5">
            <Plus className="size-3.5" />
          </Button>
        </form>
      ) : (
        <button type="button" onClick={() => b.git("calismaAlanlari")} className="self-end text-xs font-medium text-primary hover:underline">
          Çalışma Alanları →
        </button>
      )}
    </div>
  );
}

export function TakvimYasal({ b }: { b: WidgetBaglami }) {
  const rows = b.veri.takvim ?? [];
  if (!rows.length) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Yaklaşan etkinlik yok.</div>;
  return (
    <div className="flex h-full flex-col divide-y overflow-y-auto ana-ince-kaydir">
      {rows.map((e) => {
        const renk = e.kalanGun < 0 ? "bg-muted text-muted-foreground"
          : e.kalanGun <= 5 ? "bg-destructive/15 text-destructive"
            : e.kalanGun <= 10 ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
              : "bg-primary/10 text-primary";
        return (
          <button key={e.id} type="button" onClick={() => b.git("ofisTakvim")} className="flex w-full items-center justify-between gap-2 py-2 text-left hover:bg-accent/40">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="w-12 shrink-0 rounded border bg-background/60 py-1 text-center text-[11px] font-semibold tabular">
                {e.gun.slice(8, 10)}.{e.gun.slice(5, 7)}
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold">{e.baslik}</div>
                <div className="text-[11px] text-muted-foreground">{e.tip}</div>
              </div>
            </div>
            <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] tabular", renk)}>
              {e.kalanGun < 0 ? "Geçti" : e.kalanGun === 0 ? "Bugün" : `${e.kalanGun}g`}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function HizliIslemler({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const secili = Array.isArray(oge.ayar.secili)
    ? (oge.ayar.secili as string[])
    : ["puantaj", "bordro", "personel", "normKadro", "mesai", "prim", "beyanname", "rapor"];
  const liste = KISAYOL_SECENEKLERI.filter((x) => secili.includes(x.id) && islemIzni(x.izin));

  return (
    <div className="grid h-full content-start grid-cols-2 gap-2 overflow-y-auto ana-ince-kaydir">
      {liste.map((x) => (
        <button
          key={x.id}
          type="button"
          onClick={() => b.git(x.id)}
          className="flex items-center justify-between gap-1.5 rounded-lg border bg-background/60 px-2.5 py-2 text-left text-xs font-semibold transition-colors hover:border-ring hover:bg-accent/50"
        >
          <span className="truncate">{x.ad}</span>
          <ArrowRight className="size-3 shrink-0 text-primary" />
        </button>
      ))}
      {!liste.length && <div className="col-span-2 py-4 text-center text-xs text-muted-foreground">⚙️ menüsünden kısayol seçin.</div>}
    </div>
  );
}

export function PersisAiHizli({ b }: { b: WidgetBaglami }) {
  const [soru, setSoru] = useState("");
  const cipler = [
    "Bu ay IBAN eksiği olan firmalar hangileri?",
    "Norm kadro açığı en yüksek 5 mağazayı özetle",
    `${b.ayAdi} ayı bordro kilit durumunu listele`,
  ];
  const gonder = (metin: string) => {
    const t = metin.trim();
    if (!t) { persisAiAc(); return; }
    void navigator.clipboard?.writeText(t).catch(() => undefined);
    toast.success("Soru panoya kopyalandı, Persis AI açılıyor");
    persisAiAc();
  };
  return (
    <div className="flex h-full flex-col justify-between gap-2">
      <div className="space-y-1.5">
        {cipler.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => gonder(c)}
            className="flex w-full items-center gap-2 rounded-lg border bg-background/60 px-2.5 py-1.5 text-left text-xs hover:border-ring hover:bg-accent/50"
          >
            <Sparkles className="size-3.5 shrink-0 text-primary" />
            <span className="truncate">{c}</span>
          </button>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); gonder(soru); setSoru(""); }} className="flex gap-1.5">
        <Input value={soru} onChange={(e) => setSoru(e.target.value)} placeholder="Persis AI için soru yaz…" className="h-8 text-xs" />
        <Button size="sm" type="submit" className="h-8 px-2.5 text-xs">Aç</Button>
      </form>
    </div>
  );
}

export function VeriModeliKart({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const v = b.veri.veriModeli;
  const maliyetVar = Boolean(v?.birimler.some((x) => x.maliyetKurus !== null));
  const [olcu, setOlcu] = useState<"kisi" | "maliyet">(oge.ayar.olcu === "maliyet" && maliyetVar ? "maliyet" : "kisi");
  useEffect(() => {
    setOlcu(oge.ayar.olcu === "maliyet" && maliyetVar ? "maliyet" : "kisi");
  }, [oge.ayar.olcu, maliyetVar]);
  if (!v) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Veri Modeli verisi yok.</div>;
  const aktifOlcu = olcu === "maliyet" && maliyetVar ? "maliyet" : "kisi";
  const max = Math.max(1, ...v.birimler.map((x) => (aktifOlcu === "maliyet" ? (x.maliyetKurus ?? 0) : x.kisi)));

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">Veri Modeli</span>
        <div className="flex items-center gap-0.5 rounded border bg-muted/40 p-0.5 text-[11px]">
          <button type="button" onClick={() => setOlcu("kisi")} className={cn("rounded px-1.5 py-0.5", aktifOlcu === "kisi" ? "bg-card font-semibold" : "text-muted-foreground")}>Kişi</button>
          {maliyetVar && (
            <button type="button" onClick={() => setOlcu("maliyet")} className={cn("rounded px-1.5 py-0.5", aktifOlcu === "maliyet" ? "bg-card font-semibold" : "text-muted-foreground")}>Maliyet</button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto ana-ince-kaydir">
        {v.birimler.map((r) => {
          const val = aktifOlcu === "maliyet" ? (r.maliyetKurus ?? 0) : r.kisi;
          return (
            <div key={r.ad}>
              <div className="mb-0.5 flex justify-between text-xs">
                <span className="truncate font-medium">{r.ad}</span>
                <span className="shrink-0 font-semibold tabular">{aktifOlcu === "maliyet" ? `${kisaTl(val)} ₺` : `${val} kişi`}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((val / max) * 100)}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      <button type="button" onClick={() => b.git("veriModeli")} className="self-end text-xs font-medium text-primary hover:underline">
        Veri Modeli’ni aç →
      </button>
    </div>
  );
}

export function SonDegisiklikler({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const [tablo, setTablo] = useState(String(oge.ayar.tablo ?? "Tümü"));
  useEffect(() => { setTablo(String(oge.ayar.tablo ?? "Tümü")); }, [oge.ayar.tablo]);
  const rows = tablo === "Tümü" ? b.denetimKayitlari : b.denetimKayitlari.filter((k) => k.tablo === tablo);
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">Denetim izi</span>
        <select value={tablo} onChange={(e) => setTablo(e.target.value)} className="h-6 rounded border bg-background px-1.5 text-[11px]">
          <option value="Tümü">Tümü</option>
          <option value="bordro_satiri">Bordro satırı</option>
          <option value="personel">Personel kartı</option>
          <option value="personel_izni">İzin</option>
        </select>
      </div>
      <div className="min-h-0 flex-1 divide-y overflow-y-auto ana-ince-kaydir">
        {rows.map((k) => (
          <div key={k.id} className="flex items-baseline justify-between gap-2 py-1.5 text-xs">
            <span className="truncate">
              <strong>{TABLO_ADI[k.tablo] ?? k.tablo}</strong> #{k.kayit_id} {ISLEM_ADI[k.islem] ?? k.islem}
              {k.kullanici && <span className="text-muted-foreground"> · {k.kullanici}</span>}
            </span>
            <span className="shrink-0 text-[11px] tabular text-muted-foreground">{k.zaman.slice(0, 16).replace("T", " ")}</span>
          </div>
        ))}
        {!rows.length && <div className="py-4 text-center text-xs text-muted-foreground">Henüz kayıt yok.</div>}
      </div>
    </div>
  );
}

export function HizliNot({ b }: { b: WidgetBaglami }) {
  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5">
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => b.notDegistir(`${b.notMetin}${b.notMetin ? "\n" : ""}☐ Kontrol: `.slice(0, 4000))}
          className="rounded border bg-muted/40 px-2 py-0.5 text-[11px] hover:bg-accent"
        >
          + Kontrol
        </button>
        <button
          type="button"
          onClick={() => b.notDegistir(`${b.notMetin}${b.notMetin ? "\n" : ""}• Ay sonu: `.slice(0, 4000))}
          className="rounded border bg-muted/40 px-2 py-0.5 text-[11px] hover:bg-accent"
        >
          + Ay sonu
        </button>
        <span className="ml-auto text-[11px] tabular text-muted-foreground">{b.notMetin.length}/4000</span>
      </div>
      <Textarea
        value={b.notMetin}
        maxLength={4000}
        onChange={(e) => b.notDegistir(e.target.value)}
        placeholder="Kişisel notlarınız otomatik kaydedilir…"
        className="min-h-0 flex-1 resize-none text-xs leading-relaxed"
      />
    </div>
  );
}

export function BelgeStudyo({ b }: { b: WidgetBaglami }) {
  const v = b.veri.belgeStudyo;
  if (!v) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Belge Stüdyosu verisi yok.</div>;
  return (
    <div className="flex h-full flex-col justify-between gap-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border bg-background/60 p-2.5">
          <div className="text-[11px] text-muted-foreground">Son Evrak No</div>
          <div className="mt-0.5 truncate text-xs font-bold tabular">{v.sonEvrakNo ?? "Kayıt yok"}</div>
        </div>
        <div className="rounded-lg border bg-background/60 p-2.5">
          <div className="text-[11px] text-muted-foreground">Taslak / Yayında</div>
          <div className="mt-0.5 text-sm font-bold tabular">{v.taslakSayisi} / {v.yayindaSayisi}</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {v.sablonlar.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => b.git("belgeStudyosu")}
            className="truncate rounded-lg border bg-background/60 px-2.5 py-2 text-left text-xs font-medium hover:border-ring hover:bg-accent/40"
          >
            + {s.ad}
          </button>
        ))}
        {!v.sablonlar.length && (
          <button type="button" onClick={() => b.git("belgeStudyosu")} className="col-span-2 rounded-lg border border-dashed p-2 text-xs text-muted-foreground hover:bg-accent/40">
            Belge Stüdyosu’nu aç →
          </button>
        )}
      </div>
    </div>
  );
}

export function SunucuKaynaklar({ b }: { b: WidgetBaglami }) {
  const v = b.veri.sunucuNabiz;
  if (!v) return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Sunucu durumu yükleniyor…</div>;
  const ramPct = Math.min(100, Math.round((v.bellekMb / Math.max(1, v.toplamBellekMb)) * 100));
  const diskGb = v.bosDiskMb !== null ? Math.floor(v.bosDiskMb / 1024) : null;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="grid shrink-0 grid-cols-3 gap-2 text-xs">
        <div className="rounded-lg border bg-background/60 px-2 py-1.5">
          <div className="text-[10px] text-muted-foreground">Veritabanı Yanıtı</div>
          <div className="font-bold tabular">{v.dbMs} ms</div>
        </div>
        <div className="rounded-lg border bg-background/60 px-2 py-1.5">
          <div className="text-[10px] text-muted-foreground">Bellek Kullanımı</div>
          <div className="font-bold tabular">{v.bellekMb} MB (%{ramPct})</div>
        </div>
        <div className="rounded-lg border bg-background/60 px-2 py-1.5">
          <div className="text-[10px] text-muted-foreground">Boş Disk</div>
          <div className="font-bold tabular">{diskGb !== null ? `${diskGb} GB` : "—"}</div>
        </div>
      </div>
      <div className="min-h-0 flex-1 divide-y overflow-y-auto text-xs ana-ince-kaydir">
        <div className="flex items-center justify-between py-1.5">
          <span>20:00 Otomatik Yedek</span>
          <span className={cn("rounded-full px-2 py-0.5 text-[11px]", v.yedekAcik && v.yedekTamam !== false ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300")}>
            {v.yedekAcik ? (v.yedekSonBasari ? "Tamam" : "Açık") : "Kapalı"}
          </span>
        </div>
        <div className="flex items-center justify-between py-1.5">
          <span>Google Drive Kopyası</span>
          <span className={cn("rounded-full px-2 py-0.5 text-[11px]", v.driveAcik ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" : "bg-muted text-muted-foreground")}>
            {v.driveAcik ? "Açık" : "Kapalı"}
          </span>
        </div>
        <div className="flex items-center justify-between py-1.5">
          <span>Veri Kaynakları / Bekleyen Belge</span>
          <span className="tabular font-semibold">{v.aktifKaynak} / {v.bekleyenBelge}</span>
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-end border-t pt-1">
        <button type="button" onClick={b.veriyiYenile} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
          <RefreshCw className="size-3" /> Yenile
        </button>
      </div>
    </div>
  );
}
