/**
 * Veri Modeli > Ölçüler: kayıtlı ölçüler (kaynağa bağlı formül) ve kullanıcı fonksiyonları (parametreli formül).
 * Solda liste, ortada editör (CodeMirror, tamamlama/ipucu/hata) + önizleme, sağda fonksiyon kataloğu ve alanlar.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Calculator, FunctionSquare, Plus, Save, Search, Sigma, Tag, Trash2 } from "lucide-react";
import { FONKSIYONLAR, FONKSIYON_GRUPLARI, buyukHarf, fonksiyonDenetle, imzaMetni } from "@bordro/db/olcu-dili";
import {
  MODEL_TABLOLARI, OlcuHatasi, ifadeDerle, kullanilabilirAlanlar, olcuOrtami, type ModelSonucu, type OlcuKutuphanesi, type OlcuTanimi,
  type OlcuTanimiGirdi, type VeriTuru,
} from "@bordro/db/veri-modeli";
import { FormulEditoru, type EditorBaglami } from "@/components/FormulEditoru";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { useSaltOkunur } from "../../uygulama";

export const BICIMLER: Array<{ deger: VeriTuru; etiket: string }> = [
  { deger: "sayi", etiket: "Sayı" }, { deger: "para", etiket: "Para (TL)" }, { deger: "yuzde", etiket: "Yüzde (%)" }, { deger: "metin", etiket: "Metin" },
];

export const kutuphane = (t: OlcuTanimi[], haric?: number): OlcuKutuphanesi => ({
  olculer: t.filter((x) => x.tur === "OLCU" && x.id !== haric).map((x) => ({ ad: x.ad, kaynak: x.kaynak, ifade: x.ifade })),
  fonksiyonlar: t.filter((x) => x.tur === "FONKSIYON" && x.id !== haric).map((x) => ({ ad: x.ad, parametreler: x.parametreler, ifade: x.ifade })),
});

/** Editör bağlamı: kaynak alanları, aynı kaynağın kayıtlı ölçüleri, kullanıcı fonksiyonları, değer tamamlaması ve doğrulama. */
export function editorBaglami(kaynak: string, tanimlar: OlcuTanimi[], firmaId: number | null, haric?: number,
  dogrula?: EditorBaglami["dogrula"], yereller?: string[]): EditorBaglami {
  const k = kutuphane(tanimlar, haric);
  return {
    alanlar: kullanilabilirAlanlar(kaynak).map((a) => ({ id: a.id, ad: a.ad, tur: a.tur, aciklama: a.aciklama })),
    olculer: tanimlar.filter((t) => t.tur === "OLCU" && t.kaynak === kaynak && t.id !== haric).map((t) => ({ ad: t.ad, aciklama: t.aciklama })),
    fonksiyonlar: tanimlar.filter((t) => t.tur === "FONKSIYON" && t.id !== haric)
      .map((t) => ({ ad: t.ad, parametreler: t.parametreler, aciklama: t.aciklama })),
    yereller,
    degerler: (alan) => window.api["model:degerler"](firmaId, kaynak, alan),
    dogrula: dogrula ?? ((ifade) => {
      try { ifadeDerle(ifade, kaynak, k); return null; } catch (e) {
        return e instanceof OlcuHatasi ? { mesaj: e.message, bas: e.bas, son: e.son } : { mesaj: String((e as Error).message ?? e), bas: 0, son: ifade.length };
      }
    }),
  };
}

const bosTanim = (tur: "OLCU" | "FONKSIYON", firmaId: number | null): OlcuTanimiGirdi => ({
  firmaId, tur, ad: "", kaynak: tur === "OLCU" ? "bordro" : null, parametreler: tur === "FONKSIYON" ? ["x"] : [], ifade: "",
  veriTuru: "sayi", aciklama: null,
});

export function OlcuStudyosu({ firmaId, tanimlar, yenile }: { firmaId: number | null; tanimlar: OlcuTanimi[]; yenile: () => void }) {
  const salt = useSaltOkunur();
  const [secili, setSecili] = useState<OlcuTanimiGirdi>(() => bosTanim("OLCU", firmaId));
  const [parametreMetni, setParametreMetni] = useState("x");
  const [ara, setAra] = useState("");
  const [katalogAra, setKatalogAra] = useState("");
  const [silinecek, setSilinecek] = useState<OlcuTanimi | null>(null);
  const [onizleme, setOnizleme] = useState<{ sonuc?: ModelSonucu; hata?: string } | null>(null);
  const [onizBoyut, setOnizBoyut] = useState<string | null>(null);
  const editor = useRef<{ ekle: (m: string) => void } | null>(null);

  const sec = (t: OlcuTanimiGirdi) => {
    setSecili(t);
    setParametreMetni(t.parametreler.join("; "));
    setOnizleme(null);
  };
  const parametreler = useMemo(() => parametreMetni.split(/[;,]/).map((p) => p.trim()).filter(Boolean), [parametreMetni]);
  const kaynak = secili.tur === "OLCU" ? secili.kaynak ?? "bordro" : "bordro";

  useEffect(() => {
    const zaman = kullanilabilirAlanlar(kaynak).find((a) => a.tur === "boyut" && /\.(donem|vadeDonem)$/.test(a.id));
    setOnizBoyut(zaman?.id ?? null);
  }, [kaynak]);

  const dogrula = useMemo<EditorBaglami["dogrula"]>(() => {
    if (secili.tur === "OLCU") return undefined; // varsayılan: ölçü olarak derle
    return (ifade) => {
      try {
        fonksiyonDenetle({ ad: buyukHarf(secili.ad.trim() || "YENI"), parametreler, ifade }, olcuOrtami("bordro", kutuphane(tanimlar, secili.id)));
        return null;
      } catch (e) { return e instanceof OlcuHatasi ? { mesaj: e.message, bas: e.bas, son: e.son } : { mesaj: String(e), bas: 0, son: ifade.length }; }
    };
  }, [secili.tur, secili.ad, secili.id, parametreler, tanimlar]);
  const baglam = useMemo(() => editorBaglami(kaynak, tanimlar, firmaId, secili.id, dogrula, secili.tur === "FONKSIYON" ? parametreler : undefined),
    [kaynak, tanimlar, firmaId, secili.id, secili.tur, dogrula, parametreler]);
  const hata = useMemo(() => (secili.ifade.trim() ? baglam.dogrula?.(secili.ifade) ?? null : null), [baglam, secili.ifade]);

  // Önizleme (ölçü): seçilen boyuta göre ilk satırlar.
  useEffect(() => {
    if (secili.tur !== "OLCU" || !secili.ifade.trim() || hata) { setOnizleme(null); return; }
    const z = setTimeout(() => {
      window.api["model:sorgula"](firmaId, {
        kaynak, boyutlar: onizBoyut ? [onizBoyut] : [], olculer: [], limit: 24,
        hesaplananlar: [{ ad: secili.ad || "Önizleme", ifade: secili.ifade, veriTuru: secili.veriTuru }],
      }).then((s) => setOnizleme({ sonuc: s }), (e) => setOnizleme({ hata: hataMesaji(e) }));
    }, 400);
    return () => clearTimeout(z);
  }, [secili.tur, secili.ifade, secili.ad, secili.veriTuru, kaynak, onizBoyut, firmaId, hata]);

  const kaydet = async () => {
    try {
      const id = await window.api["model:olcuKaydet"]({ ...secili, parametreler, kaynak: secili.tur === "OLCU" ? kaynak : null });
      toast.success(`${secili.tur === "OLCU" ? "Ölçü" : "Fonksiyon"} kaydedildi.`);
      setSecili((s) => ({ ...s, id, ad: s.tur === "FONKSIYON" ? buyukHarf(s.ad.trim()) : s.ad.trim() }));
      yenile();
    } catch (e) { toast.error(hataMesaji(e)); }
  };

  const liste = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase("tr");
    return tanimlar.filter((t) => !q || t.ad.toLocaleLowerCase("tr").includes(q) || t.ifade.toLocaleLowerCase("tr").includes(q));
  }, [tanimlar, ara]);
  const katalog = useMemo(() => {
    const q = katalogAra.trim().toLocaleLowerCase("tr");
    const uy = (ad: string, ac: string) => !q || ad.toLocaleLowerCase("tr").includes(q) || ac.toLocaleLowerCase("tr").includes(q);
    return FONKSIYON_GRUPLARI.map((g) => ({ grup: g, liste: FONKSIYONLAR.filter((f) => f.grup === g && uy(f.ad, f.aciklama)) }))
      .filter((g) => g.liste.length);
  }, [katalogAra]);
  const kaynakAlanlari = useMemo(() => kullanilabilirAlanlar(kaynak), [kaynak]);

  const degerYaz = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "number"
    ? `${secili.veriTuru === "yuzde" ? "%" : ""}${v.toLocaleString("tr-TR", { minimumFractionDigits: secili.veriTuru === "para" ? 2 : 0, maximumFractionDigits: 2 })}${secili.veriTuru === "para" ? " TL" : ""}`
    : String(v));

  return (
    <div className="flex min-h-0 flex-1 gap-3">
      {/* Sol: liste */}
      <aside className="flex w-64 shrink-0 flex-col gap-2 rounded-lg border bg-card p-2">
        <div className="flex gap-1">
          <Button size="sm" variant="outline" className="flex-1" disabled={salt} onClick={() => sec(bosTanim("OLCU", firmaId))}><Plus /> Ölçü</Button>
          <Button size="sm" variant="outline" className="flex-1" disabled={salt} onClick={() => sec(bosTanim("FONKSIYON", null))}><Plus /> Fonksiyon</Button>
        </div>
        <div className="relative">
          <Search className="absolute left-2 top-2 size-3.5 text-muted-foreground" />
          <Input value={ara} onChange={(e) => setAra(e.target.value)} placeholder="Ara" className="h-8 pl-7 text-xs" />
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
          {(["OLCU", "FONKSIYON"] as const).map((tur) => (
            <div key={tur}>
              <div className="px-1.5 text-[11px] font-semibold">{tur === "OLCU" ? "Ölçülerim" : "Fonksiyonlarım"}</div>
              {liste.filter((t) => t.tur === tur).map((t) => (
                <button key={t.id} type="button" onClick={() => sec(t)}
                  className={cn("flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs hover:bg-accent", secili.id === t.id && "bg-accent")}>
                  {tur === "OLCU" ? <Calculator className="size-3.5 shrink-0 text-violet-600" /> : <FunctionSquare className="size-3.5 shrink-0 text-fuchsia-600" />}
                  <span className="truncate">{t.ad}</span>
                  <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                    {tur === "OLCU" ? MODEL_TABLOLARI.find((m) => m.id === t.kaynak)?.ad : `${t.parametreler.length} prm.`}{t.firmaId === null ? " · genel" : ""}
                  </span>
                </button>
              ))}
              {!liste.some((t) => t.tur === tur) && <div className="px-1.5 py-1 text-[11px] text-muted-foreground">Henüz yok.</div>}
            </div>
          ))}
        </div>
      </aside>

      {/* Orta: editör */}
      <div className="flex min-w-0 flex-1 flex-col gap-2 overflow-y-auto rounded-lg border bg-card p-3">
        <div className="flex items-center gap-2">
          <Badge variant="outline">{secili.tur === "OLCU" ? "Ölçü" : "Fonksiyon"}</Badge>
          <span className="text-sm font-semibold">{secili.id ? secili.ad : secili.tur === "OLCU" ? "Yeni ölçü" : "Yeni fonksiyon"}</span>
          <div className="ml-auto flex gap-1">
            {secili.id && <Button size="sm" variant="ghost" disabled={salt}
              onClick={() => setSilinecek(tanimlar.find((t) => t.id === secili.id) ?? null)}><Trash2 /> Sil</Button>}
            <Button size="sm" disabled={salt || !!hata || !secili.ad.trim() || !secili.ifade.trim()} onClick={() => void kaydet()}><Save /> Kaydet</Button>
          </div>
        </div>
        <div className={cn("grid gap-2", secili.tur === "OLCU" ? "grid-cols-[1fr_9rem_9rem_9rem]" : "grid-cols-[1fr_1fr_9rem_9rem]")}>
          <div className="space-y-1"><Label className="text-xs">Ad</Label>
            <Input value={secili.ad} onChange={(e) => setSecili({ ...secili, ad: e.target.value })}
              placeholder={secili.tur === "OLCU" ? "ör. Kişi başı maliyet" : "ör. ZAM_ETKİSİ"} className="h-8" /></div>
          {secili.tur === "OLCU" ? (
            <div className="space-y-1"><Label className="text-xs">Kaynak</Label>
              <Secim deger={kaynak} degisti={(v) => v && setSecili({ ...secili, kaynak: v })}
                secenekler={MODEL_TABLOLARI.filter((t) => t.olgu).map((t) => ({ deger: t.id, etiket: t.ad }))} /></div>
          ) : (
            <div className="space-y-1"><Label className="text-xs">Parametreler (; ile)</Label>
              <Input value={parametreMetni} onChange={(e) => setParametreMetni(e.target.value)} placeholder="tutar; oran" className="h-8 font-mono text-xs" /></div>
          )}
          <div className="space-y-1"><Label className="text-xs">Biçim</Label>
            <Secim deger={secili.veriTuru} degisti={(v) => setSecili({ ...secili, veriTuru: (v ?? "sayi") as VeriTuru })} secenekler={BICIMLER} /></div>
          <div className="space-y-1"><Label className="text-xs">Geçerli</Label>
            <Secim deger={secili.firmaId === null ? "genel" : "firma"} devreDisi={firmaId === null}
              degisti={(v) => setSecili({ ...secili, firmaId: v === "firma" ? firmaId : null })}
              secenekler={[{ deger: "firma", etiket: "Bu firmada" }, { deger: "genel", etiket: "Tüm firmalarda" }]} /></div>
        </div>
        <div className="space-y-1"><Label className="text-xs">Açıklama</Label>
          <Input value={secili.aciklama ?? ""} onChange={(e) => setSecili({ ...secili, aciklama: e.target.value })} className="h-8" placeholder="İsteğe bağlı" /></div>
        <div className="space-y-1">
          <Label className="text-xs">
            {secili.tur === "OLCU" ? "Formül" : <>Gövde — <span className="font-mono">{imzaMetni(buyukHarf(secili.ad.trim() || "AD"), parametreler)}</span> =</>}
          </Label>
          <FormulEditoru key={`${secili.tur}-${secili.id ?? "yeni"}`} deger={secili.ifade} degisti={(v) => setSecili((s) => ({ ...s, ifade: v }))}
            baglam={baglam} salt={salt} odak={editor} minYukseklik={110}
            yerTutucu={secili.tur === "OLCU" ? "ör. BÖL(TOPLAM([bordro.maliyet]); TEKİL([bordro.kisi]); 0)" : "ör. tutar * (1 + oran / 100)"} />
          <div className={cn("text-xs", hata ? "text-destructive" : "text-emerald-600")}>
            {!secili.ifade.trim() ? <span className="text-muted-foreground">Yazmaya başlayın: fonksiyon adı, [ ile alan, " ile değer önerilir. Ctrl+Boşluk listeyi açar.</span>
              : hata ? hata.mesaj : "Formül geçerli."}
          </div>
        </div>

        {secili.tur === "OLCU" ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Label className="text-xs">Önizleme</Label>
              <Secim deger={onizBoyut} bos="Tek satır (toplam)" degisti={setOnizBoyut} className="h-7 w-56"
                secenekler={kaynakAlanlari.filter((a) => a.tur === "boyut").map((a) => ({ deger: a.id, etiket: a.ad }))} />
            </div>
            {onizleme?.hata && <div className="rounded border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive">{onizleme.hata}</div>}
            {onizleme?.sonuc && (
              <div className="max-h-64 overflow-auto rounded border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted"><tr>{onizleme.sonuc.kolonlar.map((k) => <th key={k.anahtar} className={cn("px-2 py-1 font-medium", k.tur === "boyut" ? "text-left" : "text-right")}>{k.ad}</th>)}</tr></thead>
                  <tbody>
                    {onizleme.sonuc.satirlar.map((r, i) => (
                      <tr key={i} className="border-t">
                        {onizleme.sonuc!.kolonlar.map((k) => <td key={k.anahtar} className={cn("px-2 py-0.5", k.tur === "boyut" ? "" : "text-right tabular-nums text-violet-700 dark:text-violet-400")}>{k.tur === "boyut" ? String(r[k.anahtar] ?? "") : degerYaz(r[k.anahtar])}</td>)}
                      </tr>
                    ))}
                    {!onizleme.sonuc.satirlar.length && <tr><td className="px-2 py-2 text-muted-foreground">Veri yok.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            Fonksiyonu kaydettikten sonra her formülde <span className="font-mono">{imzaMetni(buyukHarf(secili.ad.trim() || "AD"), parametreler)}</span> diye
            kullanabilirsiniz; otomatik tamamlamada "kullanıcı" etiketiyle çıkar. Gövde yalnız parametreleri, alanları ve fonksiyonları kullanabilir; kendini çağıramaz.
          </p>
        )}
      </div>

      {/* Sağ: katalog */}
      <aside className="flex w-72 shrink-0 flex-col gap-2 rounded-lg border bg-card p-2">
        <div className="text-xs font-semibold">Fonksiyonlar ({FONKSIYONLAR.length} hazır)</div>
        <div className="relative">
          <Search className="absolute left-2 top-2 size-3.5 text-muted-foreground" />
          <Input value={katalogAra} onChange={(e) => setKatalogAra(e.target.value)} placeholder="Fonksiyon ara" className="h-8 pl-7 text-xs" />
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
          {katalog.map((g) => (
            <div key={g.grup}>
              <div className="px-1 text-[11px] font-semibold text-muted-foreground">{g.grup}</div>
              {g.liste.map((f) => (
                <button key={f.ad} type="button" title={`${imzaMetni(f.ad, f.parametreler)}\n${f.aciklama}\nÖrnek: ${f.ornek}`}
                  onClick={() => editor.current?.ekle(`${f.ad}(`)}
                  className="block w-full rounded px-1 py-0.5 text-left hover:bg-accent">
                  <span className="font-mono text-[11px] font-semibold text-primary">{f.ad}</span>
                  <span className="ml-1 text-[10px] text-muted-foreground">{f.aciklama}</span>
                </button>
              ))}
            </div>
          ))}
          {secili.tur === "OLCU" && (
            <div>
              <div className="px-1 text-[11px] font-semibold text-muted-foreground">Alanlar ({MODEL_TABLOLARI.find((t) => t.id === kaynak)?.ad})</div>
              {kaynakAlanlari.map((a) => (
                <button key={a.id} type="button" onClick={() => editor.current?.ekle(`[${a.id}]`)}
                  className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-[11px] hover:bg-accent">
                  {a.tur === "olcu" ? <Sigma className="size-3 text-emerald-600" /> : <Tag className="size-3 text-sky-600" />}{a.ad}
                  <span className="ml-auto font-mono text-[10px] text-muted-foreground">{a.id}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      <Onay acik={!!silinecek} kapat={() => setSilinecek(null)} baslik={`"${silinecek?.ad}" silinsin mi?`}
        aciklama="Bu tanımı kullanan ölçüler ve sorgular hata verir. Silme denetim izine yazılır."
        onayla={async () => {
          try { await window.api["model:olcuSil"](silinecek!.id); toast.success("Silindi."); sec(bosTanim("OLCU", firmaId)); yenile(); }
          catch (e) { toast.error(hataMesaji(e)); }
        }} />
    </div>
  );
}
