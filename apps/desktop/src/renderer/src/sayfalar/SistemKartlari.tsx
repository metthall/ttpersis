/** Sistem durumu kartları (Ayarlar): veritabanı, Python işçisi, görüntüleyici kopyası. */
import { useState, type ReactNode } from "react";
import { Copy, Database, FileSpreadsheet, Loader2, Terminal } from "lucide-react";
import type { ExcelOzet, PythonPing } from "../../../shared/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { hataMesaji } from "@/lib/bicim";
import { useSaltOkunur, useUygulama } from "../uygulama";

export function SistemKartlari() {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <VeritabaniKarti />
      <PythonKarti />
      <KopyaKarti />
    </div>
  );
}

function Satir({ ad, children }: { ad: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5 text-sm">
      <span className="text-muted-foreground">{ad}</span>
      <span className="min-w-0 truncate text-right">{children}</span>
    </div>
  );
}

function VeritabaniKarti() {
  const b = useUygulama();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm"><Database className="size-4" /> Veritabanı</CardTitle>
        <CardDescription className="truncate" title={b.vtYolu}>{b.vtYolu}</CardDescription>
      </CardHeader>
      <CardContent>
        <Satir ad="Şema sürümü">{b.vtSurum}</Satir>
        <Satir ad="Mod"><Badge variant={b.mod === "duzenle" ? "default" : "secondary"}>{b.mod === "duzenle" ? "Düzenleme" : "Görüntüleme"}</Badge></Satir>
        <Satir ad="Electron / Node">{b.electron} / {b.node}</Satir>
      </CardContent>
    </Card>
  );
}

function PythonKarti() {
  const [ping, setPing] = useState<PythonPing | null>(null);
  const [ozet, setOzet] = useState<ExcelOzet | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const [hata, setHata] = useState<string | null>(null);

  const calistir = async (fn: () => Promise<void>) => {
    setMesgul(true);
    setHata(null);
    try {
      await fn();
    } catch (e) {
      setHata(hataMesaji(e));
    } finally {
      setMesgul(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm"><Terminal className="size-4" /> Python işçisi</CardTitle>
        <CardDescription>İhtiyaç anında başlar (Excel, Word, PDF işleri)</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {ping ? (
          <>
            <Satir ad="Durum"><Badge className="bg-success text-white">Bağlı</Badge></Satir>
            <Satir ad="Python">{ping.python}</Satir>
          </>
        ) : (
          <Satir ad="Durum"><Badge variant="outline">Başlatılmadı</Badge></Satir>
        )}
        {ozet && (
          <div className="rounded-md bg-muted p-2 text-xs">
            <div className="font-medium">{ozet.dosya}</div>
            {ozet.sayfalar.map((s) => (
              <div key={s.ad}>{s.ad}: {s.satir_sayisi.toLocaleString("tr-TR")} satır, {s.sutunlar.length} sütun</div>
            ))}
          </div>
        )}
        {hata && <p className="text-xs text-destructive">{hata}</p>}
        <div className="flex gap-2 pt-1">
          <Button size="sm" variant="outline" disabled={mesgul}
            onClick={() => calistir(async () => setPing(await window.api["python:ping"]()))}>
            {mesgul && <Loader2 className="animate-spin" />} Bağlan
          </Button>
          <Button size="sm" variant="outline" disabled={mesgul}
            onClick={() => calistir(async () => {
              const yol = await window.api["dosya:excelSec"]();
              if (yol) setOzet(await window.api["python:excelOzet"](yol));
            })}>
            <FileSpreadsheet /> Excel özeti
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function KopyaKarti() {
  const b = useUygulama();
  const saltOkunur = useSaltOkunur();
  const [son, setSon] = useState(b.sonKopya);
  const [hata, setHata] = useState<string | null>(null);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm"><Copy className="size-4" /> Görüntüleyici kopyası</CardTitle>
        <CardDescription className="truncate">{b.kopyaKlasoru ?? "Ortak klasör ayarlanmadı"}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <Satir ad="Son kopya">{son ? son.split(/[\\/]/).pop() : "—"}</Satir>
        {hata && <p className="text-xs text-destructive">{hata}</p>}
        {!saltOkunur && (
          <Button size="sm" variant="outline" disabled={!b.kopyaKlasoru}
            onClick={() => window.api["uygulama:kopyaAl"]().then(setSon, (e) => setHata(hataMesaji(e)))}>
            Şimdi kopya al
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
