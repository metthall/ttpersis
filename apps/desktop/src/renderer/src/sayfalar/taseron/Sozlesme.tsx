/** Sözleşme kayıtları ve parametrik hesap sürümleri (birim fiyat, mesai, KDV, tevkifat; her zam yeni sürümdür). */
import { useState } from "react";
import { toast } from "sonner";
import { ExternalLink, FileText, Pencil, Plus, Trash2 } from "lucide-react";
import { VARSAYILAN_TASERON_PARAMETRELERI, taseronTeklifHesapla } from "@bordro/db/taseron-hesap";
import type { TaseronFirmaSatiri, TaseronOzeti, TaseronParametreleri, TaseronSozlesmeSatiri, TaseronSurumu, TaseronTeklif } from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { kurustanMetin, metindenKurus, tarihGoster } from "@/lib/dogrulama";
import { useSaltOkunur } from "../../uygulama";
import { Alan, Bilgi, IliskiSecici, Rozet, bugunIstanbul, kurusTl } from "./ortak";

const BIRIM_ETIKET = { GUN: "Kişi / gün", SAAT: "Kişi / saat", AYLIK_SABIT: "Kişi / dönem (sabit)" } as const;
const TEVKIFAT = ["yok", "9/10", "7/10", "5/10", "2/10", "3/10", "4/10"];

/** Teklifi olan grupta kayıtlı fiyat teklifin hesabından farklıysa uyarı metni (yoksa null). */
export const teklifFarki = (p: TaseronParametreleri): string | null => {
  const f = Object.entries(p.teklif ?? {}).filter(([g, t]) => g in p.fiyatlarKurus && taseronTeklifHesapla(t).gunlukFaturaKurus !== p.fiyatlarKurus[g]).map(([g]) => g);
  return f.length ? `Teklif hesabı ile birim fiyat farklı: grup ${f.join(", ")}` : null;
};

const sayiMetni = (m: string): number | undefined => {
  const t = m.trim().replace(",", ".");
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
};

export const parametreOzeti = (p: TaseronParametreleri) =>
  `${BIRIM_ETIKET[p.hesapBirimi]} · ${Object.entries(p.fiyatlarKurus).map(([g, k]) => `${g}: ${kurusTl(k)}`).join(", ")}` +
  `${p.mesai.acik ? ` · mesai ${kurusTl(p.mesai.saatUcretiKurus)}/sa (${p.mesai.esikCikis} sonrası)` : ""} · KDV %${p.kdvOrani}${p.tevkifat ? ` · tevkifat ${p.tevkifat.pay}/${p.tevkifat.payda}` : ""}`;

const TEKLIF_BOS: TaseronTeklif = {
  netKurus: 0, yolKurus: 0, yemekKurus: 0, kiyafetKurus: 0, isgKurus: 0, digerPersonelKurus: 0, sgkIsciKurus: 0, issizlikIsciKurus: 0, gvKurus: 0,
  damgaKurus: 0, sgkIsverenKurus: 0, issizlikIsverenKurus: 0, digerGiderKurus: 0, hizmetBedeliYuzde: 0,
};
const TEKLIF_SATIRLARI: { ad: keyof TaseronTeklif; etiket: string; grup: "personel" | "yasal" | "diger" }[] = [
  { ad: "netKurus", etiket: "Personel net ödenen", grup: "personel" }, { ad: "yolKurus", etiket: "Yol ücreti", grup: "personel" },
  { ad: "yemekKurus", etiket: "Yemek", grup: "personel" }, { ad: "kiyafetKurus", etiket: "Kıyafet ve iş ayakkabısı", grup: "personel" },
  { ad: "isgKurus", etiket: "İş sağlığı güvenliği eğitimi", grup: "personel" }, { ad: "digerPersonelKurus", etiket: "Diğer personel gideri", grup: "personel" },
  { ad: "sgkIsciKurus", etiket: "SGK primi işçi hissesi", grup: "yasal" }, { ad: "issizlikIsciKurus", etiket: "İşsizlik işçi hissesi", grup: "yasal" },
  { ad: "gvKurus", etiket: "Gelir vergisi", grup: "yasal" }, { ad: "damgaKurus", etiket: "Damga vergisi", grup: "yasal" },
  { ad: "sgkIsverenKurus", etiket: "SGK primi işveren hissesi", grup: "yasal" }, { ad: "issizlikIsverenKurus", etiket: "İşsizlik işveren hissesi", grup: "yasal" },
  { ad: "digerGiderKurus", etiket: "Diğer giderler (ör. İŞKUR istihdam)", grup: "diger" },
];

/** Taşeronun günlük fiyat teklifi: maliyet kalemleri + hizmet bedeli = günlük fatura. Yasal kesintiler teklifte yazıldığı gibi girilir. */
function TeklifPenceresi({ grup, teklif, kapat, uygula }: { grup: string; teklif: TaseronTeklif | undefined; kapat: () => void; uygula: (t: TaseronTeklif, fiyatKurus: number) => void }) {
  const t0 = teklif ?? TEKLIF_BOS;
  const [d, setD] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(TEKLIF_SATIRLARI.map((s) => [s.ad, kurustanMetin(t0[s.ad] as number)])), hizmetBedeliYuzde: String(t0.hizmetBedeliYuzde).replace(".", ","),
  }));
  const gecerli = (): TaseronTeklif | null => {
    try {
      const t = { ...TEKLIF_BOS } as Record<string, number>;
      for (const s of TEKLIF_SATIRLARI) t[s.ad] = metindenKurus(d[s.ad] || "0");
      t.hizmetBedeliYuzde = Number((d.hizmetBedeliYuzde || "0").replace(",", "."));
      return Number.isFinite(t.hizmetBedeliYuzde) ? (t as unknown as TaseronTeklif) : null;
    } catch { return null; }
  };
  const t = gecerli();
  const s = t ? taseronTeklifHesapla(t) : null;
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle>Teklif hesabı — grup {grup}</DialogTitle><DialogDescription>Günlük, kişi başı. Teklifteki tutarları olduğu gibi girin; günlük fatura bedeli hesaplanır ve istenirse birim fiyata aktarılır.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2">
          {(["personel", "yasal", "diger"] as const).map((g) => (
            <div key={g} className="col-span-2 grid grid-cols-2 gap-2 rounded-md border p-3">
              <div className="col-span-2 text-xs font-medium text-muted-foreground">{g === "personel" ? "Personele ödenecek" : g === "yasal" ? "Yasal kesintiler (işçi + işveren)" : "Diğer"}</div>
              {TEKLIF_SATIRLARI.filter((x) => x.grup === g).map((x) => (
                <Alan key={x.ad} etiket={x.etiket}><Input className="text-right tabular" value={d[x.ad]} onChange={(e) => setD({ ...d, [x.ad]: e.target.value })} /></Alan>
              ))}
            </div>
          ))}
          <Alan etiket="Hizmet bedeli %"><Input className="text-right" value={d.hizmetBedeliYuzde} onChange={(e) => setD({ ...d, hizmetBedeliYuzde: e.target.value })} /></Alan>
          <div className="rounded-md bg-muted/40 p-2 text-xs tabular">
            {s ? <>
              <div className="flex justify-between"><span>Personele ödenecek</span><span>{kurusTl(s.personelToplamKurus)}</span></div>
              <div className="flex justify-between"><span>Yasal kesintiler</span><span>{kurusTl(s.yasalToplamKurus)}</span></div>
              <div className="flex justify-between"><span>Günlük maliyet</span><span>{kurusTl(s.gunlukMaliyetKurus)}</span></div>
              <div className="flex justify-between"><span>Hizmet bedeli</span><span>{kurusTl(s.hizmetBedeliKurus)}</span></div>
              <div className="flex justify-between font-semibold"><span>Günlük fatura</span><span>{kurusTl(s.gunlukFaturaKurus)}</span></div>
            </> : "Tutarları kontrol edin"}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={kapat}>Vazgeç</Button>
          <Button disabled={!t || !s} onClick={() => t && s && uygula(t, s.gunlukFaturaKurus)}>Birim fiyata aktar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SurumPenceresi({ il, surum, kapat, yenile }: { il: TaseronFirmaSatiri; surum: TaseronSurumu | null; kapat: () => void; yenile: () => Promise<void> }) {
  const p0 = surum?.parametre ?? VARSAYILAN_TASERON_PARAMETRELERI;
  const gruplar0 = Object.keys(p0.fiyatlarKurus);
  const yerGruplari = [...new Set(il.yerler.map((y) => y.grup))];
  const [gecerli, setGecerli] = useState(surum?.gecerliFrom ?? bugunIstanbul());
  const [birim, setBirim] = useState<TaseronParametreleri["hesapBirimi"]>(p0.hesapBirimi);
  const [fiyatlar, setFiyatlar] = useState<{ grup: string; tutar: string }[]>(
    [...new Set([...gruplar0, ...yerGruplari])].map((g) => ({ grup: g, tutar: kurustanMetin(p0.fiyatlarKurus[g] ?? 0) })));
  const [mesaiAcik, setMesaiAcik] = useState(p0.mesai.acik);
  const [esik, setEsik] = useState(p0.mesai.esikCikis);
  const [saatUcret, setSaatUcret] = useState(kurustanMetin(p0.mesai.saatUcretiKurus));
  const [yuvarlama, setYuvarlama] = useState(p0.mesai.yuvarlama);
  const [pazar, setPazar] = useState(String(p0.mesai.pazarCarpan ?? 1).replace(".", ","));
  const [tatilC, setTatilC] = useState(String(p0.mesai.tatilCarpan ?? 1).replace(".", ","));
  const [tatiller, setTatiller] = useState((p0.resmiTatiller ?? []).join("\n"));
  const [grupMesai, setGrupMesai] = useState<Record<string, { esik: string; saat: string; pazar: string; tatil: string }>>(
    Object.fromEntries(Object.entries(p0.mesaiGrup ?? {}).map(([g, m]) => [g, {
      esik: m.esikCikis ?? "", saat: m.saatUcretiKurus === undefined ? "" : kurustanMetin(m.saatUcretiKurus),
      pazar: m.pazarCarpan === undefined ? "" : String(m.pazarCarpan).replace(".", ","), tatil: m.tatilCarpan === undefined ? "" : String(m.tatilCarpan).replace(".", ","),
    }])));
  const [carpan, setCarpan] = useState(String(p0.haftaSonuCarpan).replace(".", ","));
  const [kdv, setKdv] = useState(String(p0.kdvOrani));
  const [tev, setTev] = useState(p0.tevkifat ? `${p0.tevkifat.pay}/${p0.tevkifat.payda}` : "yok");
  const [aciklama, setAciklama] = useState(surum?.aciklama ?? "");
  const [teklifler, setTeklifler] = useState<Record<string, TaseronTeklif>>(p0.teklif ?? {});
  const [teklifGrup, setTeklifGrup] = useState<string | null>(null);

  const kaydet = async () => {
    try {
      const fiyatlarKurus: Record<string, number> = {};
      for (const f of fiyatlar) if (f.grup.trim()) fiyatlarKurus[f.grup.trim()] = metindenKurus(f.tutar || "0");
      const mesaiGrupKayit: NonNullable<TaseronParametreleri["mesaiGrup"]> = {};
      for (const [g, m] of Object.entries(grupMesai)) {
        if (!(g in fiyatlarKurus)) continue;
        const o: NonNullable<TaseronParametreleri["mesaiGrup"]>[string] = {};
        if (m.esik.trim()) o.esikCikis = m.esik.trim();
        if (m.saat.trim()) o.saatUcretiKurus = metindenKurus(m.saat);
        if (sayiMetni(m.pazar) !== undefined) o.pazarCarpan = sayiMetni(m.pazar);
        if (sayiMetni(m.tatil) !== undefined) o.tatilCarpan = sayiMetni(m.tatil);
        if (Object.keys(o).length) mesaiGrupKayit[g] = o;
      }
      const tatilListesi = [...new Set(tatiller.split(/[\s,;]+/).filter(Boolean))].sort();
      const [pay, payda] = tev === "yok" ? [0, 0] : tev.split("/").map(Number) as [number, number];
      const parametre: TaseronParametreleri = {
        hesapBirimi: birim, fiyatlarKurus,
        mesai: { acik: mesaiAcik, esikCikis: esik, saatUcretiKurus: metindenKurus(saatUcret || "0"), yuvarlama, pazarCarpan: sayiMetni(pazar) ?? 1, tatilCarpan: sayiMetni(tatilC) ?? 1 },
        ...(Object.keys(mesaiGrupKayit).length ? { mesaiGrup: mesaiGrupKayit } : {}),
        ...(tatilListesi.length ? { resmiTatiller: tatilListesi } : {}),
        haftaSonuCarpan: Number(carpan.replace(",", ".")), kdvOrani: Number(kdv.replace(",", ".")),
        tevkifat: tev === "yok" ? null : { pay, payda },
        ...(Object.keys(teklifler).length ? { teklif: Object.fromEntries(Object.entries(teklifler).filter(([g]) => g in fiyatlarKurus)) } : {}),
      };
      await window.api["taseron:surumKaydet"]({ iliskiId: il.iliskiId, gecerliFrom: gecerli, parametre, aciklama });
      toast.success("Fiyat sürümü kaydedildi");
      await yenile();
      kapat();
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{surum ? "Fiyat sürümünü düzenle" : "Yeni fiyat sürümü"} — {il.taseron}</DialogTitle>
          <DialogDescription>Seçilen tarihten sonra başlayan fatura dönemleri bu parametrelerle hesaplanır. Zam olursa yeni tarihli sürüm ekleyin; eski dönemler değişmez.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <Alan etiket="Geçerlilik başlangıcı"><Input type="date" value={gecerli} onChange={(e) => setGecerli(e.target.value)} disabled={!!surum} /></Alan>
          <Alan etiket="Hesap birimi"><Secim deger={birim} degisti={(v) => v && setBirim(v as typeof birim)} secenekler={Object.entries(BIRIM_ETIKET).map(([d, e]) => ({ deger: d, etiket: e }))} /></Alan>
          <div className="col-span-2 rounded-md border p-3">
            <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
              <span>Birim fiyat (₺) — fiyat grubuna göre; yerler gruba bağlanır</span>
              <button className="text-primary hover:underline" onClick={() => setFiyatlar([...fiyatlar, { grup: "", tutar: "" }])}>+ grup</button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {fiyatlar.map((f, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <Input className="w-20" placeholder="Grup" value={f.grup} onChange={(e) => setFiyatlar(fiyatlar.map((x, j) => (j === i ? { ...x, grup: e.target.value } : x)))} />
                  <Input className="text-right tabular" placeholder="0,00" value={f.tutar} onChange={(e) => setFiyatlar(fiyatlar.map((x, j) => (j === i ? { ...x, tutar: e.target.value } : x)))} />
                  <button className="text-xs text-primary hover:underline" disabled={!f.grup.trim()} onClick={() => setTeklifGrup(f.grup.trim())}>teklif</button>
                  <button className="opacity-50 hover:opacity-100" onClick={() => setFiyatlar(fiyatlar.filter((_, j) => j !== i))}><Trash2 className="size-3.5" /></button>
                </div>
              ))}
            </div>
          </div>
          <div className="col-span-2 grid grid-cols-4 gap-3 rounded-md border p-3">
            <label className="col-span-4 flex items-center gap-2 text-xs"><Checkbox checked={mesaiAcik} onCheckedChange={(v) => setMesaiAcik(v === true)} /> Mesai ayrıca ücretlendirilir</label>
            <Alan etiket="Eşik (çıkış saati)"><Input value={esik} onChange={(e) => setEsik(e.target.value)} disabled={!mesaiAcik} placeholder="18:00" /></Alan>
            <Alan etiket="Saat ücreti (₺)"><Input className="text-right" value={saatUcret} onChange={(e) => setSaatUcret(e.target.value)} disabled={!mesaiAcik} /></Alan>
            <Alan etiket="Saat yuvarlama" className="col-span-2">
              <Secim deger={yuvarlama} degisti={(v) => v && setYuvarlama(v as typeof yuvarlama)} devreDisi={!mesaiAcik}
                secenekler={[{ deger: "TAM", etiket: "Tam saate aşağı (2:45 → 2)" }, { deger: "YARIM", etiket: "Yarım saate aşağı (2:45 → 2,5)" }, { deger: "YOK", etiket: "Yuvarlama yok (2:45 → 2,75)" }]} />
            </Alan>
          </div>
          <div className="col-span-2 grid grid-cols-4 gap-3 rounded-md border p-3">
            <div className="col-span-4 text-xs text-muted-foreground">Mesai çarpanları: saat ücreti × çarpan (ör. "%100 ek ücret" = 2, fark yoksa 1). Resmî tatiller her yıl elle güncellenir.</div>
            <Alan etiket="Pazar mesaisi çarpanı"><Input value={pazar} onChange={(e) => setPazar(e.target.value)} disabled={!mesaiAcik} /></Alan>
            <Alan etiket="Resmî tatil mesaisi çarpanı"><Input value={tatilC} onChange={(e) => setTatilC(e.target.value)} disabled={!mesaiAcik} /></Alan>
            <Alan etiket="Resmî tatil günleri (YYYY-AA-GG, satır/virgül ile)" className="col-span-2"><textarea className="min-h-16 w-full rounded-md border bg-background p-2 text-xs" value={tatiller} onChange={(e) => setTatiller(e.target.value)} placeholder="2026-12-31" /></Alan>
            {fiyatlar.filter((f) => f.grup.trim()).length > 0 && (
              <div className="col-span-4 space-y-1">
                <div className="text-xs text-muted-foreground">Fiyat grubuna özel mesai (boş bırakılan alan yukarıdaki varsayılanı kullanır)</div>
                <div className="grid grid-cols-[1fr_5rem_6rem_4rem_4rem] items-center gap-2 text-[11px] text-muted-foreground"><span>Grup</span><span>Eşik</span><span>Saat ücreti</span><span>Pazar ×</span><span>Tatil ×</span></div>
                {fiyatlar.filter((f) => f.grup.trim()).map((f) => {
                  const g = f.grup.trim(); const m = grupMesai[g] ?? { esik: "", saat: "", pazar: "", tatil: "" };
                  const set = (k: keyof typeof m, v: string) => setGrupMesai({ ...grupMesai, [g]: { ...m, [k]: v } });
                  return (
                    <div key={g} className="grid grid-cols-[1fr_5rem_6rem_4rem_4rem] items-center gap-2">
                      <span className="truncate text-xs">{g}</span>
                      <Input value={m.esik} onChange={(e) => set("esik", e.target.value)} disabled={!mesaiAcik} placeholder={esik} />
                      <Input className="text-right" value={m.saat} onChange={(e) => set("saat", e.target.value)} disabled={!mesaiAcik} placeholder={saatUcret} />
                      <Input value={m.pazar} onChange={(e) => set("pazar", e.target.value)} disabled={!mesaiAcik} placeholder={pazar} />
                      <Input value={m.tatil} onChange={(e) => set("tatil", e.target.value)} disabled={!mesaiAcik} placeholder={tatilC} />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <Alan etiket="Hafta sonu çarpanı (1 = fark yok)"><Input value={carpan} onChange={(e) => setCarpan(e.target.value)} /></Alan>
          <Alan etiket="KDV %"><Input value={kdv} onChange={(e) => setKdv(e.target.value)} /></Alan>
          <Alan etiket="KDV tevkifatı (606 İşgücü temin: 9/10)"><Secim deger={tev} degisti={(v) => v && setTev(v)} secenekler={TEVKIFAT} /></Alan>
          <Alan etiket="Not"><Input value={aciklama} onChange={(e) => setAciklama(e.target.value)} placeholder="Ör. Temmuz zammı" /></Alan>
        </div>
        <DialogFooter><Button variant="outline" onClick={kapat}>Vazgeç</Button><Button onClick={() => void kaydet()}>Kaydet</Button></DialogFooter>
        {teklifGrup && <TeklifPenceresi grup={teklifGrup} teklif={teklifler[teklifGrup]} kapat={() => setTeklifGrup(null)}
          uygula={(t, fiyat) => { setTeklifler({ ...teklifler, [teklifGrup]: t }); setFiyatlar(fiyatlar.map((f) => (f.grup.trim() === teklifGrup ? { ...f, tutar: kurustanMetin(fiyat) } : f))); setTeklifGrup(null); }} />}
      </DialogContent>
    </Dialog>
  );
}

function SozlesmePenceresi({ il, kayit, kapat, yenile }: { il: TaseronFirmaSatiri; kayit: TaseronSozlesmeSatiri | null; kapat: () => void; yenile: () => Promise<void> }) {
  const [ad, setAd] = useState(kayit?.ad ?? "");
  const [baslangic, setBaslangic] = useState(kayit?.baslangic ?? "");
  const [bitis, setBitis] = useState(kayit?.bitis ?? "");
  const [uzama, setUzama] = useState(kayit?.otomatikUzama ?? false);
  const [dosya, setDosya] = useState(kayit?.dosyaYolu ?? "");
  const [aciklama, setAciklama] = useState(kayit?.aciklama ?? "");
  const kaydet = async () => {
    try {
      const v = { ad: ad.trim(), baslangic: baslangic || null, bitis: bitis || null, otomatik_uzama: uzama ? 1 : 0, dosya_yolu: dosya || null, aciklama: aciklama.trim() || null };
      if (kayit) await window.api["kayit:guncelle"]("taseron_sozlesme", kayit.id, v);
      else await window.api["kayit:ekle"]("taseron_sozlesme", { ...v, iliski_id: il.iliskiId });
      await yenile();
      kapat();
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>{kayit ? "Sözleşmeyi düzenle" : "Sözleşme ekle"} — {il.taseron}</DialogTitle><DialogDescription>Sözleşme dosyasının yolu saklanır (dosya kopyalanmaz); fiyatlar ayrıca "fiyat sürümü" olarak girilir.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <Alan etiket="Ad" className="col-span-2"><Input value={ad} onChange={(e) => setAd(e.target.value)} placeholder="2026 hizmet sözleşmesi" /></Alan>
          <Alan etiket="Başlangıç"><Input type="date" value={baslangic} onChange={(e) => setBaslangic(e.target.value)} /></Alan>
          <Alan etiket="Bitiş"><Input type="date" value={bitis} onChange={(e) => setBitis(e.target.value)} /></Alan>
          <label className="col-span-2 flex items-center gap-2 text-xs"><Checkbox checked={uzama} onCheckedChange={(v) => setUzama(v === true)} /> Süre sonunda otomatik uzar</label>
          <Alan etiket="Sözleşme dosyası" className="col-span-2">
            <div className="flex gap-2"><Input value={dosya} readOnly placeholder="Seçilmedi" /><Button variant="outline" onClick={() => void window.api["taseron:sozlesmeDosyaSec"]().then((y) => y && setDosya(y))}>Seç</Button></div>
          </Alan>
          <Alan etiket="Not" className="col-span-2"><Input value={aciklama} onChange={(e) => setAciklama(e.target.value)} /></Alan>
        </div>
        <DialogFooter><Button variant="outline" onClick={kapat}>Vazgeç</Button><Button onClick={() => void kaydet()}>Kaydet</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Sozlesme({ ozet, iliskiId, iliskiSec, yenile }: { ozet: TaseronOzeti; iliskiId: number | null; iliskiSec: (id: number) => void; yenile: () => Promise<void> }) {
  const saltOkunur = useSaltOkunur();
  const il = ozet.iliskiler.find((i) => i.iliskiId === iliskiId) ?? null;
  const [surumModal, setSurumModal] = useState<{ surum: TaseronSurumu | null } | null>(null);
  const [sozModal, setSozModal] = useState<{ kayit: TaseronSozlesmeSatiri | null } | null>(null);
  const [sil, setSil] = useState<{ tur: "surum" | "sozlesme"; id: number; ad: string } | null>(null);
  const surumler = ozet.surumler.filter((s) => s.iliskiId === iliskiId);
  const sozlesmeler = ozet.sozlesmeler.filter((s) => s.iliskiId === iliskiId);
  const silOnay = async () => {
    if (!sil) return;
    try {
      if (sil.tur === "surum") await window.api["taseron:surumSil"](sil.id); else await window.api["kayit:sil"]("taseron_sozlesme", sil.id);
      await yenile();
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <IliskiSecici ozet={ozet} deger={iliskiId} degisti={iliskiSec} />
        <Bilgi>Hesap parametriktir: birim fiyat, mesai, KDV ve tevkifat sürümlerde tutulur; kod değişmez. Sözleşmeyi bulunca dosyasını ve fiyatlarını buraya girin.</Bilgi>
      </div>
      {!il ? <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">Önce bir taşeron seçin.</div> : (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-lg border bg-card">
            <div className="flex items-center justify-between border-b px-4 py-2"><div className="text-sm font-semibold">Fiyat sürümleri</div><Button size="sm" disabled={saltOkunur} onClick={() => setSurumModal({ surum: null })}><Plus className="size-3.5" /> Yeni sürüm</Button></div>
            {surumler.length === 0 && <div className="p-4 text-xs text-red-600">Fiyat sürümü yok — puantaj hesaplanamaz.</div>}
            {surumler.map((s, i) => (
              <div key={s.id} className="flex items-start justify-between gap-2 border-b p-3 last:border-0">
                <div>
                  <div className="flex items-center gap-2 text-sm font-medium">{tarihGoster(s.gecerliFrom)} itibarıyla {i === 0 && <Rozet ton="yesil">en güncel</Rozet>}</div>
                  <div className="text-xs text-muted-foreground">{parametreOzeti(s.parametre)}</div>
                  {teklifFarki(s.parametre) && <div className="text-xs text-amber-600">{teklifFarki(s.parametre)}</div>}
                  {s.aciklama && <div className="text-xs italic text-muted-foreground">{s.aciklama}</div>}
                </div>
                <div className="flex shrink-0">
                  <Button size="icon" variant="ghost" className="size-7" disabled={saltOkunur} onClick={() => setSurumModal({ surum: s })}><Pencil className="size-3.5" /></Button>
                  <Button size="icon" variant="ghost" className="size-7" disabled={saltOkunur} onClick={() => setSil({ tur: "surum", id: s.id, ad: tarihGoster(s.gecerliFrom) })}><Trash2 className="size-3.5" /></Button>
                </div>
              </div>
            ))}
          </div>
          <div className="rounded-lg border bg-card">
            <div className="flex items-center justify-between border-b px-4 py-2"><div className="text-sm font-semibold">Sözleşmeler</div><Button size="sm" variant="outline" disabled={saltOkunur} onClick={() => setSozModal({ kayit: null })}><Plus className="size-3.5" /> Sözleşme</Button></div>
            {sozlesmeler.length === 0 && <div className="p-4 text-xs text-muted-foreground">Sözleşme kaydı yok.</div>}
            {sozlesmeler.map((s) => (
              <div key={s.id} className="flex items-start justify-between gap-2 border-b p-3 last:border-0">
                <div>
                  <div className="flex items-center gap-2 text-sm font-medium"><FileText className="size-3.5" /> {s.ad}
                    {s.kalanGun !== null && s.kalanGun <= 45 && <Rozet ton={s.kalanGun < 0 ? "tehlike" : "uyari"}>{s.kalanGun < 0 ? "süresi doldu" : `${s.kalanGun} gün kaldı`}</Rozet>}</div>
                  <div className="text-xs text-muted-foreground">{tarihGoster(s.baslangic) || "?"} – {tarihGoster(s.bitis) || "süresiz"}{s.otomatikUzama ? " · otomatik uzar" : ""}</div>
                  {s.dosyaYolu && <button className="flex items-center gap-1 text-xs text-primary hover:underline" onClick={() => void window.api["taseron:dosyaAc"](s.dosyaYolu!).catch((e) => toast.error(hataMesaji(e)))}><ExternalLink className="size-3" /> Dosyayı aç</button>}
                </div>
                <div className="flex shrink-0">
                  <Button size="icon" variant="ghost" className="size-7" disabled={saltOkunur} onClick={() => setSozModal({ kayit: s })}><Pencil className="size-3.5" /></Button>
                  <Button size="icon" variant="ghost" className="size-7" disabled={saltOkunur} onClick={() => setSil({ tur: "sozlesme", id: s.id, ad: s.ad })}><Trash2 className="size-3.5" /></Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {il && surumModal && <SurumPenceresi il={il} surum={surumModal.surum} kapat={() => setSurumModal(null)} yenile={yenile} />}
      {il && sozModal && <SozlesmePenceresi il={il} kayit={sozModal.kayit} kapat={() => setSozModal(null)} yenile={yenile} />}
      <Onay acik={!!sil} kapat={() => setSil(null)} baslik="Silinsin mi?" aciklama={`"${sil?.ad}" silinir. Fiyat sürümü silinirse o tarihten sonraki dönemler önceki sürümle hesaplanır.`} onayla={silOnay} />
    </div>
  );
}
