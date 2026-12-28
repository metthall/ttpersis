/**
 * Hızlı hesap: tek personelin aylık bordrosunu motorla hesaplar (kayıt yapmaz).
 * Zirve'deki gerçek bir bordroyla karşılaştırmak için ek ödeme ve kesinti girişi içerir.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Calculator, Plus, Trash2 } from "lucide-react";
import { ODEME_SIRASI } from "@bordro/motor";
import type { SonucJson } from "../../../shared/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji, sayiMetni, tl } from "@/lib/bicim";

const GRUPLAR = ["NORMAL", "EMEKLİ", "ENGELLİ", "KAPICI", "ÇIRAK", "YÖNETİM"] as const;
/** Varsayılan ödeme tanımı (Zirve 2026 verisine göre); gerçekte firma/ay bazlı ayardır. */
const SGK_SIZ_VARSAYILAN = new Set(["KASA TAZMİNATI", "HUZUR HAKKI"]);

interface OdemeSatiri {
  anahtar: number;
  ad: string;
  tutar: string;
  brutMu: boolean;
  sgkLi: boolean;
}

const secimSinifi = "h-8 w-full rounded-md border bg-transparent px-2 text-sm";

function Satir({ ad, children }: { ad: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5 text-sm">
      <span className="text-muted-foreground">{ad}</span>
      <span className="min-w-0 truncate text-right">{children}</span>
    </div>
  );
}

let sayac = 0;

export default function HizliHesap() {
  const [f, setF] = useState({
    yil: "2026", ay: "11", ucret: "28076", gun: "30", grup: "NORMAL", engelli: "",
    fm1: "0", fm2: "0", devir: "0", auDevir: "0", kesinti: "0", istisna: "0.02",
  });
  const [odemeler, setOdemeler] = useState<OdemeSatiri[]>([]);
  const [sonuc, setSonuc] = useState<SonucJson | null>(null);
  const [hata, setHata] = useState<string | null>(null);

  const hesapla = useCallback(() => {
    setHata(null);
    let girdi;
    try {
      const n = sayiMetni;
      girdi = {
        yil: Number(f.yil), ay: Number(f.ay), ucret: n(f.ucret), grup: f.grup, primGunu: Number(f.gun),
        engelliDerece: f.grup === "ENGELLİ" && f.engelli ? (Number(f.engelli) as 1 | 2 | 3) : null,
        fm1Saat: n(f.fm1), fm2Saat: n(f.fm2), devirMatrah: n(f.devir), auDevirMatrah: n(f.auDevir),
        sairKesinti: n(f.kesinti), isverenIstisnaOrani: f.istisna,
        odemeler: odemeler.map(({ ad, tutar, brutMu, sgkLi }) => ({ ad, tutar: n(tutar), brutMu, sgkLi }))
          .filter((o) => Number(o.tutar) > 0),
      };
    } catch (e) {
      setHata(hataMesaji(e));
      return;
    }
    window.api["motor:hesapla"](girdi).then(setSonuc, (e) => setHata(hataMesaji(e)));
  }, [f, odemeler]);

  useEffect(hesapla, []); // eslint-disable-line react-hooks/exhaustive-deps

  const enter = (e: React.KeyboardEvent) => e.key === "Enter" && hesapla();

  const alan = (ad: keyof typeof f, etiket: string) => (
    <div className="space-y-1">
      <Label htmlFor={ad} className="text-xs">{etiket}</Label>
      <Input id={ad} value={f[ad]} className="h-8 tabular" onKeyDown={enter}
        onChange={(e) => setF({ ...f, [ad]: e.target.value })} />
    </div>
  );

  const odemeDegistir = (anahtar: number, d: Partial<OdemeSatiri>) =>
    setOdemeler((l) => l.map((o) => (o.anahtar === anahtar ? { ...o, ...d } : o)));

  const odemeEkle = () => {
    const kullanilan = new Set(odemeler.map((o) => o.ad));
    const ad = ODEME_SIRASI.find((x) => !kullanilan.has(x)) ?? ODEME_SIRASI[0];
    setOdemeler((l) => [...l, { anahtar: ++sayac, ad, tutar: "", brutMu: false, sgkLi: !SGK_SIZ_VARSAYILAN.has(ad) }]);
  };

  const s = (k: string) => (sonuc?.[k] as string | undefined) ?? "";
  const kalemler = (sonuc?.kalemler as Array<Record<string, string | boolean>> | undefined) ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm"><Calculator className="size-4" /> Hızlı hesap (NET → BRÜT)</CardTitle>
        <CardDescription>TS motoru, kayıt yapmaz. Zirve'deki bir bordroyla karşılaştırmak için devreden matrahları da girin.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-4 gap-3">
          {alan("yil", "Yıl")}
          {alan("ay", "Ay")}
          {alan("ucret", "Net ücret")}
          {alan("gun", "Prim günü")}
          <div className="space-y-1">
            <Label htmlFor="grup" className="text-xs">Grup</Label>
            <select id="grup" value={f.grup} onChange={(e) => setF({ ...f, grup: e.target.value })} className={secimSinifi}>
              {GRUPLAR.map((g) => <option key={g}>{g}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="engelli" className="text-xs">Engelli derecesi</Label>
            <select id="engelli" value={f.engelli} disabled={f.grup !== "ENGELLİ"}
              onChange={(e) => setF({ ...f, engelli: e.target.value })} className={secimSinifi}>
              <option value="">—</option>
              <option value="1">1. derece</option>
              <option value="2">2. derece</option>
              <option value="3">3. derece</option>
            </select>
          </div>
          {alan("fm1", "F.Mesai 1 (saat, ×1,5)")}
          {alan("fm2", "F.Mesai 2 (saat, ×1,0)")}
          {alan("devir", "Devir GV matrahı")}
          {alan("auDevir", "Devir asgari matrah")}
          <div className="space-y-1">
            <Label htmlFor="istisna" className="text-xs">İşveren SGK istisnası</Label>
            <select id="istisna" value={f.istisna} onChange={(e) => setF({ ...f, istisna: e.target.value })} className={secimSinifi}>
              <option value="0">Yok</option>
              <option value="0.02">%2</option>
              <option value="0.05">%5</option>
            </select>
          </div>
          {alan("kesinti", "Sair kesinti (avans, icra…)")}
        </div>

        <div className="space-y-2 rounded-lg border p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Ek ödemeler</span>
            <Button size="sm" variant="outline" onClick={odemeEkle}><Plus /> Ödeme ekle</Button>
          </div>
          {odemeler.length === 0 ? (
            <p className="text-xs text-muted-foreground">Ek ödeme yok. Zirve'nin brütleştirme sırası otomatik uygulanır.</p>
          ) : (
            <div className="space-y-1.5">
              <div className="grid grid-cols-[1fr_8rem_6rem_6rem_2rem] gap-2 text-xs text-muted-foreground">
                <span>Ödeme</span><span>Tutar</span><span>Tutar türü</span><span>SGK'lı</span><span />
              </div>
              {odemeler.map((o) => (
                <div key={o.anahtar} className="grid grid-cols-[1fr_8rem_6rem_6rem_2rem] items-center gap-2">
                  <select value={o.ad} className={secimSinifi}
                    onChange={(e) => odemeDegistir(o.anahtar, { ad: e.target.value, sgkLi: !SGK_SIZ_VARSAYILAN.has(e.target.value) })}>
                    {ODEME_SIRASI.map((x) => <option key={x}>{x}</option>)}
                  </select>
                  <Input value={o.tutar} placeholder="0,00" className="h-8 tabular" onKeyDown={enter}
                    onChange={(e) => odemeDegistir(o.anahtar, { tutar: e.target.value })} />
                  <select value={o.brutMu ? "B" : "N"} className={secimSinifi}
                    onChange={(e) => odemeDegistir(o.anahtar, { brutMu: e.target.value === "B" })}>
                    <option value="N">Net</option>
                    <option value="B">Brüt</option>
                  </select>
                  <label className="flex items-center gap-1.5 text-sm">
                    <input type="checkbox" checked={o.sgkLi} onChange={(e) => odemeDegistir(o.anahtar, { sgkLi: e.target.checked })} />
                    {o.sgkLi ? "Evet" : "Hayır"}
                  </label>
                  <Button size="icon" variant="ghost" className="size-8" aria-label="Ödemeyi sil"
                    onClick={() => setOdemeler((l) => l.filter((x) => x.anahtar !== o.anahtar))}>
                    <Trash2 />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <Button size="sm" onClick={hesapla}><Calculator /> Hesapla</Button>
        {hata && <p className="text-sm text-destructive">{hata}</p>}

        {sonuc && (
          <div className="space-y-3">
            {kalemler.length > 0 && (
              <table className="w-full text-sm tabular">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b"><th className="py-1 text-left font-normal">Kalem</th><th className="text-right font-normal">Net</th><th className="text-right font-normal">Brüt</th><th className="text-right font-normal">SGK'lı</th></tr>
                </thead>
                <tbody>
                  <tr className="border-b"><td className="py-1">MAAŞ</td><td /><td className="text-right">{tl(s("aylikBrut"))}</td><td className="text-right">Evet</td></tr>
                  {kalemler.map((k, i) => (
                    <tr key={i} className="border-b last:border-0">
                      <td className="py-1">{String(k.ad)}</td>
                      <td className="text-right">{tl(k.net as string)}</td>
                      <td className="text-right">{tl(k.brut as string)}</td>
                      <td className="text-right">{k.sgkLi ? "Evet" : "Hayır"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="grid grid-cols-2 gap-x-8 rounded-lg border p-3 tabular">
              <Satir ad="Aylık brüt">{tl(s("aylikBrut"))}</Satir>
              <Satir ad="Brüt toplam">{tl(s("brutToplam"))}</Satir>
              <Satir ad="SGK matrahı">{tl(s("sgkMatrahi"))}</Satir>
              <Satir ad="GV matrahı">{tl(s("gvMatrahi"))}</Satir>
              <Satir ad="SGK işçi + işsizlik">{tl(Number(s("isciSgk")) + Number(s("isciIssizlik")))}</Satir>
              <Satir ad="Gelir vergisi (hesaplanan)">{tl(s("gelirVergisi"))}</Satir>
              <Satir ad="Vergi indirimi (engelli)">{tl(s("vergiIndirimi"))}</Satir>
              <Satir ad="Asgari ücret istisnası">{tl(s("asgariIstisna"))}</Satir>
              <Satir ad="Damga">{tl(s("damga"))}</Satir>
              <Satir ad="Gelir vergisi (ödenecek)">{tl(s("odenecekGv"))}</Satir>
              <Satir ad="Sair kesinti">{tl(s("sairKesinti"))}</Satir>
              <Satir ad="Net ödenecek"><span className="font-semibold">{tl(s("netOdenecek"))}</span></Satir>
              <Satir ad="İşveren SGK + işsizlik">{tl(Number(s("isverenSgk")) + Number(s("isverenIssizlik")))}</Satir>
              <Satir ad="İşveren SGK istisnası">{tl(s("isverenIstisna"))}</Satir>
              <Satir ad="Net ödenecek SGK primi">{tl(s("netOdenecekSgkPrimi"))}</Satir>
              <Satir ad="Toplam maliyet"><span className="font-semibold">{tl(s("toplamMaliyet"))}</span></Satir>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
