/** Tablo / görünüm ayrıntısı: kolonlar, ilişkiler (giden + gelen), indeksler, CREATE ifadesi, veri önizleme. */
import { useEffect, useState } from "react";
import { ArrowRight, KeyRound, Link2, SquarePen } from "lucide-react";
import type { SorguSonucu } from "../../../shared/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hataMesaji } from "@/lib/bicim";
import { useDb, yeniAnahtar } from "./baglam";
import { SonucTablosu } from "./SonucTablosu";

const ONIZLEME = 500;
const tirnak = (ad: string) => `"${ad.replace(/"/g, '""')}"`;

export function TabloAyrinti({ ad }: { ad: string }) {
  const { sema, sec } = useDb();
  const t = sema?.tablolar.find((x) => x.ad === ad);
  const [veri, setVeri] = useState<SorguSonucu | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [sekme, setSekme] = useState("kolonlar");

  useEffect(() => { setVeri(null); setHata(null); }, [ad]);
  useEffect(() => {
    if (sekme !== "veri" || veri || !t) return;
    window.api["db:sorgu"](`SELECT * FROM ${tirnak(ad)}`, {}, ONIZLEME).then(setVeri, (e) => setHata(hataMesaji(e)));
  }, [sekme, veri, ad, t]);

  if (!t) return <div className="p-6 text-sm text-muted-foreground">“{ad}” şemada bulunamadı; Database başlığındaki yenile düğmesine basın.</div>;

  const gelen = (sema?.tablolar ?? []).flatMap((x) => x.iliskiler.filter((r) => r.hedefTablo === ad).map((r) => ({ ...r, tablo: x.ad })));
  const fk = new Map(t.iliskiler.map((r) => [r.kolon, r]));

  return (
    <div className="flex h-full flex-col gap-3 p-6">
      <div className="flex items-center gap-3">
        <h2 className="font-mono text-lg font-semibold">{t.ad}</h2>
        <Badge variant="secondary">{t.tur === "TABLO" ? "Tablo" : "Görünüm"}</Badge>
        {t.satirSayisi !== null && <span className="text-sm text-muted-foreground">{t.satirSayisi.toLocaleString("tr-TR")} satır</span>}
        <div className="flex-1" />
        <Button size="sm" variant="outline" onClick={() => sec({ tur: "sorgu", sql: `SELECT *\nFROM ${t.ad}\nLIMIT 100`, anahtar: yeniAnahtar() })}>
          <SquarePen className="size-4" /> Sorguda aç
        </Button>
      </div>

      <Tabs value={sekme} onValueChange={setSekme} className="flex min-h-0 flex-1 flex-col">
        <TabsList>
          <TabsTrigger value="kolonlar">Kolonlar ({t.kolonlar.length})</TabsTrigger>
          {t.tur === "TABLO" && <TabsTrigger value="iliskiler">İlişkiler ({t.iliskiler.length + gelen.length})</TabsTrigger>}
          {t.tur === "TABLO" && <TabsTrigger value="indeksler">İndeksler ({t.indeksler.length})</TabsTrigger>}
          <TabsTrigger value="sql">SQL</TabsTrigger>
          <TabsTrigger value="veri">Veri</TabsTrigger>
        </TabsList>

        <TabsContent value="kolonlar" className="min-h-0 overflow-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b"><th className="w-8 py-2" /><th>Kolon</th><th>Tip</th><th>Boş olamaz</th><th>Varsayılan</th><th>Bağlantı</th></tr>
            </thead>
            <tbody>
              {t.kolonlar.map((k) => {
                const r = fk.get(k.ad);
                return (
                  <tr key={k.ad} className="border-b last:border-0">
                    <td className="py-1.5">{k.birincilAnahtar ? <KeyRound className="size-3.5 text-amber-600" /> : r ? <Link2 className="size-3.5 text-sky-600" /> : null}</td>
                    <td className="font-mono">{k.ad}</td>
                    <td className="font-mono text-muted-foreground">{k.tip || "—"}</td>
                    <td>{k.bosOlamaz ? "evet" : ""}</td>
                    <td className="max-w-64 truncate font-mono text-xs text-muted-foreground" title={k.varsayilan ?? ""}>{k.varsayilan ?? ""}</td>
                    <td>{r && <TabloLinki ad={r.hedefTablo} ek={`.${r.hedefKolon}`} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TabsContent>

        <TabsContent value="iliskiler" className="min-h-0 space-y-4 overflow-auto text-sm">
          <section>
            <h3 className="mb-1 font-medium">Bu tablonun başvurduğu tablolar</h3>
            {t.iliskiler.length ? t.iliskiler.map((r) => (
              <div key={r.kolon} className="flex items-center gap-2 py-0.5 font-mono">
                {t.ad}.{r.kolon} <ArrowRight className="size-3.5 text-muted-foreground" /> <TabloLinki ad={r.hedefTablo} ek={`.${r.hedefKolon}`} />
                {r.silinince !== "NO ACTION" && <Badge variant="outline">silinince {r.silinince}</Badge>}
              </div>
            )) : <p className="text-muted-foreground">Yok</p>}
          </section>
          <section>
            <h3 className="mb-1 font-medium">Bu tabloya başvuran tablolar</h3>
            {gelen.length ? gelen.map((r) => (
              <div key={`${r.tablo}.${r.kolon}`} className="flex items-center gap-2 py-0.5 font-mono">
                <TabloLinki ad={r.tablo} ek={`.${r.kolon}`} /> <ArrowRight className="size-3.5 text-muted-foreground" /> {t.ad}.{r.hedefKolon}
              </div>
            )) : <p className="text-muted-foreground">Yok</p>}
          </section>
        </TabsContent>

        <TabsContent value="indeksler" className="min-h-0 overflow-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr className="border-b"><th className="py-2">Ad</th><th>Kolonlar</th><th>Tekil</th><th>Kaynak</th></tr></thead>
            <tbody>
              {t.indeksler.map((i) => (
                <tr key={i.ad} className="border-b last:border-0" title={i.sql ?? ""}>
                  <td className="py-1.5 font-mono">{i.ad}</td>
                  <td className="font-mono">{i.kolonlar.join(", ")}</td>
                  <td>{i.tekil ? "evet" : ""}</td>
                  <td className="text-muted-foreground">{{ c: "CREATE INDEX", u: "UNIQUE kısıtı", pk: "birincil anahtar" }[i.kaynak] ?? i.kaynak}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!t.indeksler.length && <p className="py-2 text-sm text-muted-foreground">İndeks yok</p>}
        </TabsContent>

        <TabsContent value="sql" className="min-h-0 overflow-auto">
          <pre className="rounded-md border bg-muted/40 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">
            {[t.sql, ...t.indeksler.map((i) => i.sql).filter(Boolean)].join(";\n\n")};
          </pre>
        </TabsContent>

        <TabsContent value="veri" className="flex min-h-0 flex-1 flex-col gap-2">
          {hata && <p className="text-sm text-destructive">{hata}</p>}
          {veri && (
            <>
              <p className="text-xs text-muted-foreground">
                {veri.kesildi ? `İlk ${ONIZLEME} satır gösteriliyor.` : `${veri.satirlar.length} satır.`} Salt okunur önizleme.
              </p>
              <div className="min-h-0 flex-1"><SonucTablosu sonuc={veri} /></div>
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function TabloLinki({ ad, ek }: { ad: string; ek?: string }) {
  const { sec } = useDb();
  return (
    <button className="font-mono text-primary hover:underline" onClick={() => sec({ tur: "tablo", ad })}>
      {ad}{ek && <span className="text-muted-foreground">{ek}</span>}
    </button>
  );
}
