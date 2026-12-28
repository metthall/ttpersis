/**
 * MKD (Müdür - Kasa - Depo) sekmesi: o ay satışı/kotası olan mağazaların Müdür, Kasa ve Depo sorumlularını
 * gösterir ve düzenler. Yapılan her değişiklik `prim_gorev` üzerinden anında Prim Tablosu'na akar.
 */
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Search, Store, X } from "lucide-react";
import { toast } from "sonner";
import type { PrimAyi, PrimKisiSatiri, PrimMagazaSatiri } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { Bos, GorevRozeti, Kart, KisiSec, tam, yuzde } from "./ortak";

type MkdRol = "MUDUR" | "KASA" | "DEPO";
type FiltreModu = "hepsi" | "uyari" | "mudursuz";

const ROLLER: ReadonlyArray<{ rol: MkdRol; baslik: string; kisa: "M" | "K" | "D" }> = [
  { rol: "MUDUR", baslik: "Müdür", kisa: "M" },
  { rol: "KASA", baslik: "Kasa Sorumluları", kisa: "K" },
  { rol: "DEPO", baslik: "Depo Sorumluları", kisa: "D" },
];

interface MkdAtama {
  kisi: PrimKisiSatiri;
  rol: MkdRol;
  unvan: string;
  primGunu: number;
  primYuzdesi: number;
  primKurus: number;
  elle: boolean;
  kotali: boolean;
  rozet: "M" | "M/S" | "K" | "K/S" | "D" | "D/S";
}

interface MagazaMkdKaydi {
  magaza: PrimMagazaSatiri;
  mudurler: MkdAtama[];
  kasalar: MkdAtama[];
  depolar: MkdAtama[];
  mudursuz: boolean;
  uyariVar: boolean;
}

const rozetKodu = (rol: MkdRol, kotali: boolean): MkdAtama["rozet"] => {
  if (rol === "MUDUR") return kotali ? "M/S" : "M";
  if (rol === "KASA") return kotali ? "K/S" : "K";
  return kotali ? "D/S" : "D";
};

export function PrimMkd({ veri, yaz, yenile, kisiAc }: { veri: PrimAyi; yaz: boolean; yenile: () => Promise<void>; kisiAc: (id: number) => void }) {
  const [ara, setAra] = useState("");
  const [filtre, setFiltre] = useState<FiltreModu>("hepsi");
  const [mesgul, setMesgul] = useState<string | null>(null);

  const kayitlar = useMemo<MagazaMkdKaydi[]>(() => {
    const aktifMagazalar = veri.magazalar
      .filter((m) => !m.franchise && !/online/i.test(m.ad) && (m.ciroKurus !== 0 || m.kotaKurus > 0))
      .sort((a, b) => a.ad.localeCompare(b.ad, "tr"));
    return aktifMagazalar.map((magaza) => {
      const topla = (rol: MkdRol): MkdAtama[] => {
        const l: MkdAtama[] = [];
        for (const kisi of veri.kisiler) {
          const eslesen = kisi.gorevler.filter((g) => g.gorev === rol && g.magazaId === magaza.id);
          if (!eslesen.length) continue;
          const kotali = kisi.magazalar.some((x) => x.kotaKurus > 0);
          const primYuzdesi = eslesen[0]!.primYuzdesi ?? 100;
          const primKurus = rol === "MUDUR"
            ? kisi.sonuc.satirlar.filter((x) => x.tur === "MUDUR" && x.magazaId === magaza.id).reduce((t, x) => t + x.kurus, 0)
              + (kisi.gorevler.filter((g) => g.gorev === "MUDUR").length === 1
                ? kisi.sonuc.satirlar.filter((x) => x.tur === "BELGE").reduce((t, x) => t + x.kurus, 0)
                : Math.round((magaza.belgePrimiKurus * primYuzdesi) / 100))
            : kisi.sonuc.satirlar.filter((x) => x.tur === "KASA_DEPO" && x.magazaId === magaza.id).reduce((t, x) => t + x.kurus, 0);
          l.push({
            kisi,
            rol,
            unvan: eslesen[0]!.unvan,
            primGunu: Math.min(30, eslesen.reduce((t, g) => t + g.primGunu, 0)),
            primYuzdesi,
            primKurus,
            elle: eslesen.some((g) => g.elle),
            kotali,
            rozet: rozetKodu(rol, kotali),
          });
        }
        return l.sort((a, b) => a.kisi.adSoyad.localeCompare(b.kisi.adSoyad, "tr"));
      };
      const mudurler = topla("MUDUR");
      const kasalar = topla("KASA");
      const depolar = topla("DEPO");
      const mudursuz = magaza.tur !== "CADIR" && mudurler.length === 0;
      const uyariVar =
        mudursuz
        || [...mudurler, ...kasalar, ...depolar].some((x) => x.kisi.rotasyonUyarisi !== null || x.kisi.kotaliMudurUyarisi);
      return { magaza, mudurler, kasalar, depolar, mudursuz, uyariVar };
    });
  }, [veri]);

  const suzulmus = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr");
    return kayitlar.filter((k) => {
      if (filtre === "mudursuz" && !k.mudursuz) return false;
      if (filtre === "uyari" && !k.uyariVar) return false;
      if (!q) return true;
      const metin = [
        k.magaza.ad,
        k.magaza.bolge ?? "",
        ...k.mudurler.map((x) => x.kisi.adSoyad),
        ...k.kasalar.map((x) => x.kisi.adSoyad),
        ...k.depolar.map((x) => x.kisi.adSoyad),
      ].join(" ").toLocaleLowerCase("tr");
      return metin.includes(q);
    });
  }, [kayitlar, ara, filtre]);

  const mudursuzSayisi = kayitlar.filter((k) => k.mudursuz).length;
  const rotasyonKisiSayisi = new Set(
    kayitlar.flatMap((k) => [...k.mudurler, ...k.kasalar, ...k.depolar]).filter((x) => x.kisi.rotasyonUyarisi !== null).map((x) => x.kisi.personelId),
  ).size;

  const islemYap = async (anahtar: string, f: () => Promise<unknown>, tamam: string) => {
    setMesgul(anahtar);
    try {
      await f();
      toast.success(tamam);
      await yenile();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(null);
    }
  };

  const ata = (magazaId: number, magazaAd: string, personelId: number, rol: MkdRol, primGunu: number | null = null, primYuzdesi: number | null = null) =>
    void islemYap(
      `ata:${magazaId}:${rol}:${personelId}`,
      () => window.api["prim:mkdAta"](veri.yil, veri.ay, magazaId, personelId, rol, primGunu, primYuzdesi),
      `${magazaAd}: ${rol === "MUDUR" ? "müdür" : rol === "KASA" ? "kasa sorumlusu" : "depo sorumlusu"} güncellendi`,
    );

  const kaldir = (magazaId: number, magazaAd: string, personelId: number, kisiAd: string, rol: MkdRol) =>
    void islemYap(
      `sil:${magazaId}:${rol}:${personelId}`,
      () => window.api["prim:mkdKaldir"](veri.yil, veri.ay, magazaId, personelId, rol),
      `${magazaAd}: ${kisiAd} kaldırıldı`,
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground" />
            <Input
              className="h-8 pl-8 text-xs"
              placeholder="Mağaza, bölge veya kişi ara…"
              value={ara}
              onChange={(e) => setAra(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-1 rounded-md border p-0.5">
            {([["hepsi", `Tümü (${kayitlar.length})`], ["uyari", `Uyarı olanlar (${kayitlar.filter((k) => k.uyariVar).length})`], ["mudursuz", `Müdürsüz (${mudursuzSayisi})`]] as const).map(([kod, etiket]) => (
              <button
                key={kod}
                type="button"
                className={cn(
                  "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                  filtre === kod ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => setFiltre(kod)}
              >
                {etiket}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
          <span><b className="text-foreground">{kayitlar.length}</b> mağaza</span>
          <span className={cn(mudursuzSayisi > 0 && "text-amber-700 dark:text-amber-400")}>
            <b>{mudursuzSayisi}</b> müdürsüz
          </span>
          <span className={cn(rotasyonKisiSayisi > 0 && "text-amber-700 dark:text-amber-400")}>
            <b>{rotasyonKisiSayisi}</b> rotasyon uyarılı kişi
          </span>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-2.5 overflow-auto pr-0.5">
        {suzulmus.length === 0 ? (
          <Kart><Bos>Bu süzgece uyan mağaza yok.</Bos></Kart>
        ) : (
          suzulmus.map((k) => (
            <Kart
              key={k.magaza.id}
              className={cn(k.mudursuz && "border-amber-500/50")}
              baslik={
                <span className="flex flex-wrap items-center gap-2">
                  <Store className="size-4 text-muted-foreground" />
                  <span>{k.magaza.ad}</span>
                  {k.magaza.bolge && <span className="text-xs font-normal text-muted-foreground">· {k.magaza.bolge}</span>}
                  {k.magaza.kotaKurus > 0 && (
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium tabular">
                      {yuzde(k.magaza.yuzde)}
                    </span>
                  )}
                  {k.mudursuz && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="size-3" /> Müdür Atanmamış
                    </span>
                  )}
                </span>
              }
            >
              <div className="grid divide-y md:grid-cols-3 md:divide-x md:divide-y-0">
                {ROLLER.map(({ rol, baslik, kisa }) => {
                  const liste = rol === "MUDUR" ? k.mudurler : rol === "KASA" ? k.kasalar : k.depolar;
                  return (
                    <div key={rol} className="flex flex-col gap-2 p-3">
                      <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                        <span className="flex items-center gap-1.5">
                          <GorevRozeti kod={kisa} />
                          <span>{baslik}</span>
                        </span>
                        <span className="tabular font-normal">{liste.length}</span>
                      </div>
                      {liste.length === 0 ? (
                        <p className={cn("text-xs", rol === "MUDUR" && k.mudursuz ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
                          {rol === "MUDUR" && k.mudursuz ? "Müdür atanmamış" : "Atanmış kişi yok"}
                        </p>
                      ) : (
                        <ul className="space-y-1.5">
                          {liste.map((a) => (
                            <MkdSatiri
                              key={`${rol}:${a.kisi.personelId}`}
                              atama={a}
                              yaz={yaz}
                              devreDisi={mesgul !== null}
                              kisiAc={kisiAc}
                              gunDegistir={(gun) => ata(k.magaza.id, k.magaza.ad, a.kisi.personelId, rol, gun, null)}
                              yuzdeDegistir={(yz) => ata(k.magaza.id, k.magaza.ad, a.kisi.personelId, rol, null, yz)}
                              kaldir={() => kaldir(k.magaza.id, k.magaza.ad, a.kisi.personelId, a.kisi.adSoyad, rol)}
                            />
                          ))}
                        </ul>
                      )}
                      {yaz && (
                        <div className="mt-auto pt-1">
                          <KisiSec
                            veri={veri}
                            className="w-full"
                            yerTutucu={`+ ${baslik} ekle…`}
                            sec={(pid) => ata(k.magaza.id, k.magaza.ad, pid, rol, null)}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Kart>
          ))
        )}
      </div>
    </div>
  );
}

function MkdSatiri({
  atama: a,
  yaz,
  devreDisi,
  kisiAc,
  gunDegistir,
  yuzdeDegistir,
  kaldir,
}: {
  atama: MkdAtama;
  yaz: boolean;
  devreDisi: boolean;
  kisiAc: (id: number) => void;
  gunDegistir: (gun: number) => void;
  yuzdeDegistir: (yuzde: number) => void;
  kaldir: () => void;
}) {
  const [gun, setGun] = useState(String(a.primGunu));
  const [yzMetin, setYzMetin] = useState(String(a.primYuzdesi));
  useEffect(() => setGun(String(a.primGunu)), [a.primGunu]);
  useEffect(() => setYzMetin(String(a.primYuzdesi)), [a.primYuzdesi]);
  const kaydet = () => {
    const sayi = Number(gun.trim());
    if (!Number.isInteger(sayi) || sayi < 0 || sayi > 30) {
      setGun(String(a.primGunu));
      toast.error("Prim günü 0 ile 30 arasında tam sayı olmalı");
      return;
    }
    if (sayi !== a.primGunu) gunDegistir(sayi);
  };
  const yuzdeKaydet = () => {
    const sayi = Number(yzMetin.trim().replace(",", "."));
    if (!Number.isFinite(sayi) || sayi < 0 || sayi > 200) {
      setYzMetin(String(a.primYuzdesi));
      toast.error("Prim yüzdesi 0 ile 200 arasında olmalı");
      return;
    }
    if (sayi !== a.primYuzdesi) yuzdeDegistir(sayi);
  };
  return (
    <li className={cn("rounded-lg border p-2 text-xs", (a.kisi.rotasyonUyarisi || a.kisi.kotaliMudurUyarisi) && "border-amber-500/50 bg-amber-500/5")}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <GorevRozeti kod={a.rozet} />
          <div className="min-w-0">
            <button type="button" className="truncate font-medium hover:underline" onClick={() => kisiAc(a.kisi.personelId)}>
              {a.kisi.adSoyad}
            </button>
            <p className="truncate text-[11px] text-muted-foreground">
              {a.unvan || "–"}{a.elle ? " · elle" : ""}
              {a.primKurus > 0 && <span className="ml-1 font-medium text-foreground tabular">· {tam(a.primKurus)} TL</span>}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <label className="flex items-center gap-0.5 text-[11px] text-muted-foreground" title="Kök primin yüzde kaçı verilecek (0–200, varsayılan 100)">
            %
            <Input
              className={cn("h-6 w-11 px-1 text-right text-xs tabular", a.primYuzdesi !== 100 && "border-amber-500 bg-amber-500/10 font-semibold text-foreground")}
              inputMode="decimal"
              disabled={!yaz || devreDisi}
              value={yzMetin}
              onChange={(e) => setYzMetin(e.target.value)}
              onBlur={yuzdeKaydet}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          </label>
          <label className="flex items-center gap-0.5 text-[11px] text-muted-foreground" title="Bu görev için prim günü (0-30)">
            <Input
              className="h-6 w-10 px-1 text-right text-xs tabular"
              inputMode="numeric"
              disabled={!yaz || devreDisi}
              value={gun}
              onChange={(e) => setGun(e.target.value)}
              onBlur={kaydet}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            g
          </label>
          {yaz && (
            <Button
              size="icon"
              variant="ghost"
              className="size-6 text-muted-foreground hover:text-destructive"
              title="Bu görevden kaldır"
              disabled={devreDisi}
              onClick={kaldir}
            >
              <X className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
      <p className="mt-1.5 text-[11px] text-muted-foreground">
        {a.kisi.rotasyonlar.length > 0 ? a.kisi.rotasyonlar.map((r, i) => (
          <span key={r.lokasyonId}>
            {i > 0 && " · "}
            <span className={cn(!r.kadroMu && "font-medium text-amber-700 dark:text-amber-400")}>
              {r.ad} ({r.gun}g)
            </span>
          </span>
        )) : <span>PDKS kaydı yok</span>}
      </p>
      {a.kisi.rotasyonUyarisi && (
        <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
          %20+ farklı mağazada çalıştı ({Math.round(a.kisi.rotasyonUyarisi.disOran * 100)}%)
        </p>
      )}
      {a.kisi.kotaliMudurUyarisi && (
        <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
          Kotası var — çarpanını kontrol edin
        </p>
      )}
    </li>
  );
}
