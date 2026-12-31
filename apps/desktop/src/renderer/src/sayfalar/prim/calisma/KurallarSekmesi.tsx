/** İkramiye / Merkez – Depo: görsel dağıtım kuralları düzenleyici ve canlı önizleme. */
import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  KIST_IZIN_TURLERI,
  PRIM_DONEM_AYLARI,
  PRIM_YUVARLAMA_ADIMLARI,
  primCalismaTutari,
  type KidemBasamagi,
  type KistIzinTuru,
  type PrimCalismaKurallari,
  type PrimCalismaSecenekleri,
  type PrimCalismasi,
  type PrimYuvarlamaAdimi,
} from "@bordro/db/prim-calisma";
import { YANHAK_BIRIMLERI } from "@bordro/db/yan-hak-kayit";
import type { LokasyonBirim } from "@bordro/db/tipler";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin, metindenKurus } from "@/lib/dogrulama";
import { cn } from "@/lib/utils";
import { Kart } from "../ortak";

const YUV_ETIKET: Record<PrimYuvarlamaAdimi, string> = {
  0: "Yuvarlama yok",
  100: "1 ₺",
  1000: "10 ₺",
  5000: "50 ₺",
  10000: "100 ₺",
  50000: "500 ₺",
  100000: "1.000 ₺",
};

const HAZIR_KIDEM: Array<[string, KidemBasamagi[]]> = [
  ["Kademeli (3/6/12 ay)", [{ minAy: 0, yuzde: 0 }, { minAy: 3, yuzde: 50 }, { minAy: 6, yuzde: 75 }, { minAy: 12, yuzde: 100 }]],
  ["6 ay barajı", [{ minAy: 0, yuzde: 0 }, { minAy: 6, yuzde: 100 }]],
  ["1 yıl barajı", [{ minAy: 0, yuzde: 0 }, { minAy: 12, yuzde: 100 }]],
];

function kuralAnahtari(k: PrimCalismaKurallari | undefined): string {
  const x = k ?? {};
  return JSON.stringify({
    brutUcretliNetCevir: Boolean(x.brutUcretliNetCevir),
    kist: x.kist?.etkin ? x.kist : null,
    kidemBasamaklari: x.kidemBasamaklari?.length ? x.kidemBasamaklari : null,
    performansNotu: x.performansNotu?.etkin ? x.performansNotu : null,
    birimOranlari: Object.fromEntries(Object.entries(x.birimOranlari ?? {}).filter(([, v]) => v !== 100).sort()),
    kademeCarpanlari: Object.fromEntries(Object.entries(x.kademeCarpanlari ?? {}).filter(([, v]) => v !== 100).sort()),
    tabanKurus: x.tabanKurus ?? null,
    tavanKurus: x.tavanKurus ?? null,
    yuvarlamaKurus: x.yuvarlamaKurus ?? 0,
  });
}

export function KurallarSekmesi({
  c,
  yaz,
  bitti,
  onKirliDegisti,
}: {
  c: PrimCalismasi;
  yaz: boolean;
  bitti: () => unknown;
  onKirliDegisti?: (kirli: boolean) => void;
}) {
  const [kr, setKr] = useState<PrimCalismaKurallari>(() => structuredClone(c.kurallar ?? {}));
  const [tabanMetin, setTabanMetin] = useState(kurustanMetin(c.kurallar?.tabanKurus));
  const [tavanMetin, setTavanMetin] = useState(kurustanMetin(c.kurallar?.tavanKurus));
  const [secenekler, setSecenekler] = useState<PrimCalismaSecenekleri | null>(null);
  const [secenekHatasi, setSecenekHatasi] = useState("");
  const [mesgul, setMesgul] = useState(false);
  const sonCalismaId = useRef(c.id);

  const tabanCozum = useMemo<{ deger: number | null; hata: string }>(() => {
    if (!tabanMetin.trim()) return { deger: null, hata: "" };
    try { return { deger: metindenKurus(tabanMetin), hata: "" }; }
    catch (e) { return { deger: null, hata: hataMesaji(e) }; }
  }, [tabanMetin]);

  const tavanCozum = useMemo<{ deger: number | null; hata: string }>(() => {
    if (!tavanMetin.trim()) return { deger: null, hata: "" };
    try { return { deger: metindenKurus(tavanMetin), hata: "" }; }
    catch (e) { return { deger: null, hata: hataMesaji(e) }; }
  }, [tavanMetin]);

  const guncelKurallar = useMemo<PrimCalismaKurallari>(() => ({
    ...kr,
    tabanKurus: tabanCozum.deger,
    tavanKurus: tavanCozum.deger,
  }), [kr, tabanCozum.deger, tavanCozum.deger]);

  const kirli = useMemo(
    () => kuralAnahtari(guncelKurallar) !== kuralAnahtari(c.kurallar) || !!tabanCozum.hata || !!tavanCozum.hata,
    [guncelKurallar, c.kurallar, tabanCozum.hata, tavanCozum.hata],
  );

  useEffect(() => {
    onKirliDegisti?.(kirli);
  }, [kirli, onKirliDegisti]);

  useEffect(() => () => { onKirliDegisti?.(false); }, [onKirliDegisti]);

  // Arka plan tazelemesinde (useVeriTazele) kaydedilmemiş düzenlemeleri ezme; yalnız çalışma değiştiğinde veya temizken yenile
  useEffect(() => {
    if (sonCalismaId.current !== c.id || !kirli) {
      sonCalismaId.current = c.id;
      setKr(structuredClone(c.kurallar ?? {}));
      setTabanMetin(kurustanMetin(c.kurallar?.tabanKurus));
      setTavanMetin(kurustanMetin(c.kurallar?.tavanKurus));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id, c.kurallar]);

  useEffect(() => {
    setSecenekHatasi("");
    window.api["prim:calismaSecenekler"](c.id)
      .then(setSecenekler)
      .catch((e) => {
        const m = hataMesaji(e);
        setSecenekHatasi(m);
        toast.error(`Seçenekler alınamadı: ${m}`);
      });
  }, [c.id]);

  // Sunucuda tazeleme gerektiren alanlar değiştiyse önizleme şeridinde açıkça belirt
  const sunucuGerekli = useMemo(() => {
    const eski = c.kurallar ?? {};
    return (
      Boolean(kr.brutUcretliNetCevir) !== Boolean(eski.brutUcretliNetCevir) ||
      JSON.stringify(kr.kist?.etkin ? kr.kist : null) !== JSON.stringify(eski.kist?.etkin ? eski.kist : null) ||
      (kr.performansNotu?.etkin ? kr.performansNotu.yil : null) !== (eski.performansNotu?.etkin ? eski.performansNotu.yil : null)
    );
  }, [kr, c.kurallar]);

  const onizleme = useMemo(() => {
    const mevcut = c.toplamKurus;
    const yeni = c.kisiler.reduce((t, k) => t + (primCalismaTutari({ ...c, kurallar: guncelKurallar }, k) ?? 0), 0);
    return { mevcut, yeni, fark: yeni - mevcut };
  }, [c, guncelKurallar]);

  const kariyerIzni = secenekler?.kariyerIzni ?? false;
  const kist = kr.kist ?? { etkin: false, donemAy: 6 as const, izinDus: false, izinTurleri: ["ÜCRETSİZ" as KistIzinTuru] };
  const pNot = kr.performansNotu ?? { etkin: false, yil: c.yil - 1, carpanlar: { A: 120, B: 100, C: 80, D: 0, YOK: 100 } };
  const basamaklar = kr.kidemBasamaklari ?? [];

  const birimDegistir = (b: LokasyonBirim, ham: string) => {
    const yeni = { ...(kr.birimOranlari ?? {}) };
    if (ham.trim() === "") delete yeni[b];
    else yeni[b] = Number(ham);
    setKr({ ...kr, birimOranlari: yeni });
  };

  const kademeDegistir = (kod: string, ham: string) => {
    const yeni = { ...(kr.kademeCarpanlari ?? {}) };
    if (ham.trim() === "") delete yeni[kod];
    else yeni[kod] = Number(ham);
    setKr({ ...kr, kademeCarpanlari: yeni });
  };

  const geriAl = () => {
    setKr(structuredClone(c.kurallar ?? {}));
    setTabanMetin(kurustanMetin(c.kurallar?.tabanKurus));
    setTavanMetin(kurustanMetin(c.kurallar?.tavanKurus));
  };

  const kaydet = async () => {
    if (tabanCozum.hata || tavanCozum.hata) {
      toast.error(tabanCozum.hata || tavanCozum.hata);
      return;
    }
    setMesgul(true);
    try {
      const temizKademe: Record<string, number> = {};
      for (const [kod, v] of Object.entries(kr.kademeCarpanlari ?? {})) if (v !== 100 && Number.isFinite(v)) temizKademe[kod] = v;
      const temizBirim: Partial<Record<LokasyonBirim, number>> = {};
      for (const [b, v] of Object.entries(kr.birimOranlari ?? {})) if (v !== 100 && Number.isFinite(v)) temizBirim[b as LokasyonBirim] = v;

      const payload: PrimCalismaKurallari = {
        ...(kr.brutUcretliNetCevir ? { brutUcretliNetCevir: true } : {}),
        ...(kist.etkin ? { kist } : {}),
        ...(basamaklar.length ? { kidemBasamaklari: basamaklar } : {}),
        ...(pNot.etkin ? { performansNotu: pNot } : {}),
        ...(Object.keys(temizBirim).length ? { birimOranlari: temizBirim } : {}),
        ...(Object.keys(temizKademe).length ? { kademeCarpanlari: temizKademe } : {}),
        tabanKurus: tabanCozum.deger,
        tavanKurus: tavanCozum.deger,
        ...(kr.yuvarlamaKurus ? { yuvarlamaKurus: kr.yuvarlamaKurus } : {}),
        ...(kr.olcekOnBinde != null ? { olcekOnBinde: kr.olcekOnBinde } : {}),
        ...(kr.butceHedef ? { butceHedef: kr.butceHedef } : {}),
      };
      await window.api["prim:calismaKaydet"](c.id, {
        tur: c.tur,
        ad: c.ad,
        yil: c.yil,
        ay: c.ay,
        yontem: c.yontem,
        sabitKurus: c.sabitKurus,
        maasYuzde: c.maasYuzde,
        aciklama: c.aciklama,
        senaryo: c.senaryo,
        kurallar: payload,
      });
      toast.success("Kurallar kaydedildi");
      onKirliDegisti?.(false);
      await bitti();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-auto pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <div><span className="text-muted-foreground">Mevcut Net: </span><b className="tabular">{kurustanMetin(onizleme.mevcut)} ₺</b></div>
          <div><span className="text-muted-foreground">Önizleme Net: </span><b className="tabular text-primary">{kurustanMetin(onizleme.yeni)} ₺</b></div>
          <div>
            <span className="text-muted-foreground">Fark: </span>
            <b className={cn("tabular", onizleme.fark > 0 ? "text-emerald-700 dark:text-emerald-400" : onizleme.fark < 0 ? "text-red-700 dark:text-red-400" : "")}>
              {onizleme.fark > 0 ? "+" : onizleme.fark < 0 ? "−" : ""}{kurustanMetin(Math.abs(onizleme.fark))} ₺
            </b>
          </div>
          {kirli && <span className="text-amber-700 dark:text-amber-400">Kaydedilmemiş değişiklik var</span>}
          {sunucuGerekli && <span className="text-muted-foreground">(Bazı değişiklikler kaydettikten sonra sunucuda yeniden hesaplanır)</span>}
          {c.oneri.bekleyen > 0 && <span className="text-amber-700 dark:text-amber-400">Kaydedince bekleyen bordro önerisi düşer.</span>}
        </div>
        {yaz && (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" className="h-7" disabled={!kirli} onClick={geriAl}>
              <RotateCcw className="size-3.5" /> Geri al
            </Button>
            <Button size="sm" className="h-7" disabled={mesgul || !!tabanCozum.hata || !!tavanCozum.hata} onClick={() => void kaydet()}>
              <Save className="size-3.5" /> Kuralları kaydet
            </Button>
          </div>
        )}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Kart baslik="Genel, Brüt→Net, Alt/Üst Sınır ve Yuvarlama">
          <div className="space-y-3 p-4 text-xs">
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                disabled={!yaz}
                className="mt-0.5 size-4 accent-primary"
                checked={Boolean(kr.brutUcretliNetCevir)}
                onChange={(e) => setKr({ ...kr, brutUcretliNetCevir: e.target.checked })}
              />
              <span>
                <b>Brüt / günlük ücretlileri net karşılığına çevir</b>
                <div className="text-muted-foreground">Açıkken brüt ve günlük ücretli personelin aylık baz net ücreti gerçek bordro motoruyla hesaplanır.</div>
              </span>
            </label>
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="kr-taban" className="text-xs">Alt sınır / Taban (₺)</Label>
                <Input id="kr-taban" disabled={!yaz} inputMode="decimal" className="h-8 tabular" placeholder="Yok" value={tabanMetin} onChange={(e) => setTabanMetin(e.target.value)} />
                {tabanCozum.hata && <p className="text-[11px] text-destructive">{tabanCozum.hata}</p>}
              </div>
              <div className="space-y-1">
                <Label htmlFor="kr-tavan" className="text-xs">Üst sınır / Tavan (₺)</Label>
                <Input id="kr-tavan" disabled={!yaz} inputMode="decimal" className="h-8 tabular" placeholder="Yok" value={tavanMetin} onChange={(e) => setTavanMetin(e.target.value)} />
                {tavanCozum.hata && <p className="text-[11px] text-destructive">{tavanCozum.hata}</p>}
              </div>
              <div className="space-y-1">
                <Label htmlFor="kr-yuv" className="text-xs">Yuvarlama adımı</Label>
                <select
                  id="kr-yuv"
                  disabled={!yaz}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  value={kr.yuvarlamaKurus ?? 0}
                  onChange={(e) => setKr({ ...kr, yuvarlamaKurus: Number(e.target.value) as PrimYuvarlamaAdimi })}
                >
                  {PRIM_YUVARLAMA_ADIMLARI.map((a) => <option key={a} value={a}>{YUV_ETIKET[a]}</option>)}
                </select>
              </div>
            </div>
          </div>
        </Kart>

        <Kart baslik="Kıstelyevm (Çalışılan Süreye Oranla)">
          <div className="space-y-3 p-4 text-xs">
            <label className="flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                disabled={!yaz}
                className="size-4 accent-primary"
                checked={kist.etkin}
                onChange={(e) => setKr({ ...kr, kist: { ...kist, etkin: e.target.checked } })}
              />
              <span>Hak ediş süresine göre kıstelyevm uygula</span>
            </label>
            {kist.etkin && (
              <>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium">Hak ediş dönemi:</span>
                  <div className="flex gap-1">
                    {PRIM_DONEM_AYLARI.map((ay) => (
                      <Button
                        key={ay}
                        size="sm"
                        type="button"
                        aria-pressed={kist.donemAy === ay}
                        disabled={!yaz}
                        variant={kist.donemAy === ay ? "default" : "outline"}
                        className="h-7 px-2.5 text-xs"
                        onClick={() => setKr({ ...kr, kist: { ...kist, donemAy: ay } })}
                      >
                        {ay} ay
                      </Button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!yaz}
                    className="size-4 accent-primary"
                    checked={kist.izinDus}
                    onChange={(e) => setKr({ ...kr, kist: { ...kist, izinDus: e.target.checked } })}
                  />
                  <span>Seçili izin günlerini çalışılan süreden düş</span>
                </label>
                {kist.izinDus && (
                  <div className="flex flex-wrap gap-3 pl-6">
                    {KIST_IZIN_TURLERI.map((tur) => (
                      <label key={tur} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          disabled={!yaz}
                          className="size-3.5 accent-primary"
                          checked={kist.izinTurleri.includes(tur)}
                          onChange={(e) => {
                            const yeni = e.target.checked ? [...kist.izinTurleri, tur] : kist.izinTurleri.filter((x) => x !== tur);
                            setKr({ ...kr, kist: { ...kist, izinTurleri: yeni } });
                          }}
                        />
                        <span>{tur}</span>
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </Kart>

        <Kart
          baslik="Kıdem Basamakları"
          sag={yaz && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => setKr({ ...kr, kidemBasamaklari: [...basamaklar, { minAy: (basamaklar.at(-1)?.minAy ?? 0) + 6, yuzde: 100 }] })}
            >
              <Plus className="size-3" /> Basamak ekle
            </Button>
          )}
        >
          <div className="space-y-2.5 p-4 text-xs">
            {yaz && (
              <div className="flex flex-wrap gap-1.5">
                {HAZIR_KIDEM.map(([etiket, liste]) => (
                  <Button key={etiket} size="sm" variant="ghost" className="h-6 border px-2 text-[11px]" onClick={() => setKr({ ...kr, kidemBasamaklari: liste })}>
                    {etiket}
                  </Button>
                ))}
                {!!basamaklar.length && (
                  <Button size="sm" variant="ghost" className="h-6 px-2 text-[11px] text-destructive" onClick={() => setKr({ ...kr, kidemBasamaklari: [] })}>
                    Temizle
                  </Button>
                )}
              </div>
            )}
            {!basamaklar.length && <p className="text-muted-foreground">Basamak tanımlı değil (kıdeme göre oran değişmez).</p>}
            {basamaklar.map((b, i) => (
              <div key={i} className="flex items-center gap-2">
                <Label htmlFor={`kr-km-${i}`} className="text-muted-foreground">En az</Label>
                <Input
                  id={`kr-km-${i}`}
                  disabled={!yaz}
                  type="number"
                  min={0}
                  max={600}
                  className="h-7 w-20 tabular"
                  value={b.minAy}
                  onChange={(e) => {
                    const l = [...basamaklar];
                    l[i] = { ...b, minAy: Number(e.target.value) || 0 };
                    setKr({ ...kr, kidemBasamaklari: l });
                  }}
                />
                <Label htmlFor={`kr-ky-${i}`} className="text-muted-foreground">ay → %</Label>
                <Input
                  id={`kr-ky-${i}`}
                  disabled={!yaz}
                  type="number"
                  min={0}
                  max={500}
                  className="h-7 w-20 tabular"
                  value={b.yuzde}
                  onChange={(e) => {
                    const l = [...basamaklar];
                    l[i] = { ...b, yuzde: e.target.value.trim() === "" ? 0 : Number(e.target.value) };
                    setKr({ ...kr, kidemBasamaklari: l });
                  }}
                />
                {yaz && (
                  <Button size="icon" variant="ghost" aria-label="Basamağı sil" title="Basamağı sil" className="size-7 text-muted-foreground hover:text-destructive" onClick={() => setKr({ ...kr, kidemBasamaklari: basamaklar.filter((_, j) => j !== i) })}>
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Kart>

        <Kart baslik="Kariyer Performans Notu Çarpanı">
          <div className="space-y-3 p-4 text-xs">
            {secenekHatasi ? (
              <p className="text-destructive">Seçenekler alınamadı: {secenekHatasi}</p>
            ) : !secenekler ? (
              <p className="text-muted-foreground">Yükleniyor…</p>
            ) : !kariyerIzni ? (
              <p className="text-muted-foreground">Bu kuralı kullanmak için Kariyer görme izni gerekir.</p>
            ) : (
              <>
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    disabled={!yaz}
                    className="size-4 accent-primary"
                    checked={pNot.etkin}
                    onChange={(e) => setKr({ ...kr, performansNotu: { ...pNot, etkin: e.target.checked } })}
                  />
                  <span>Kariyer modülündeki performans notuyla çarp</span>
                </label>
                {pNot.etkin && (
                  <>
                    <div className="flex items-center gap-2">
                      <Label htmlFor="kr-not-yil" className="text-xs">Not yılı:</Label>
                      <Input
                        id="kr-not-yil"
                        disabled={!yaz}
                        type="number"
                        min={2000}
                        max={2100}
                        className="h-7 w-24 tabular"
                        value={pNot.yil}
                        onChange={(e) => setKr({ ...kr, performansNotu: { ...pNot, yil: Number(e.target.value) || c.yil - 1 } })}
                      />
                    </div>
                    <div className="grid grid-cols-5 gap-2">
                      {(["A", "B", "C", "D", "YOK"] as const).map((h) => (
                        <div key={h} className="space-y-1">
                          <Label htmlFor={`kr-not-${h}`} className="text-[11px]">{h === "YOK" ? "Notsuz" : `Not ${h}`} (%)</Label>
                          <Input
                            id={`kr-not-${h}`}
                            disabled={!yaz}
                            type="number"
                            min={0}
                            max={500}
                            className="h-7 tabular"
                            value={pNot.carpanlar[h]}
                            onChange={(e) => setKr({ ...kr, performansNotu: { ...pNot, carpanlar: { ...pNot.carpanlar, [h]: e.target.value.trim() === "" ? 100 : Number(e.target.value) } } })}
                          />
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </Kart>

        <Kart baslik="Birim ve Ücret Kademesi Çarpanları (%)">
          <div className="grid gap-4 p-4 text-xs sm:grid-cols-2">
            <div className="space-y-2">
              <div className="font-medium text-muted-foreground">Birimler (boş = 100, etkisiz)</div>
              {YANHAK_BIRIMLERI.map((b) => (
                <div key={b} className="flex items-center justify-between gap-2">
                  <Label htmlFor={`kr-birim-${b}`} className="font-normal">{b}</Label>
                  <Input
                    id={`kr-birim-${b}`}
                    disabled={!yaz}
                    type="number"
                    min={0}
                    max={500}
                    placeholder="100"
                    className="h-7 w-20 tabular"
                    value={kr.birimOranlari?.[b] ?? ""}
                    onChange={(e) => birimDegistir(b, e.target.value)}
                  />
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <div className="font-medium text-muted-foreground">Ücret kademeleri (boş = 100, etkisiz)</div>
              {!secenekler?.kademeler.length && <p className="text-muted-foreground">Tanımlı ücret kademesi yok.</p>}
              {secenekler?.kademeler.map((k) => (
                <div key={k.kod} className="flex items-center justify-between gap-2">
                  <Label htmlFor={`kr-kad-${k.kod}`} className="truncate font-normal" title={k.ad}>{k.kod} · {k.ad}</Label>
                  <Input
                    id={`kr-kad-${k.kod}`}
                    disabled={!yaz}
                    type="number"
                    min={0}
                    max={500}
                    placeholder="100"
                    className="h-7 w-20 shrink-0 tabular"
                    value={kr.kademeCarpanlari?.[k.kod] ?? ""}
                    onChange={(e) => kademeDegistir(k.kod, e.target.value)}
                  />
                </div>
              ))}
            </div>
          </div>
        </Kart>
      </div>
    </div>
  );
}
