import { useMemo, useState } from "react";
import { CheckCircle2, FileText, Network, Pencil, Plus, Search, Stamp, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  belgeKoduCoz,
  STUDYO_BELGE_DURUMLARI,
  STUDYO_DURUM_ETIKET,
  STUDYO_SURECLERI,
  STUDYO_TURLERI,
} from "@bordro/db/belge-saf";
import type { SablonBilgisi, StudyoBelge, StudyoBelgeDurumu } from "@bordro/db/tipler";
import type { Firma } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Onay } from "@/components/Onay";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { islemIzni } from "../../lib/alan-izin";
import { ORNEK_ENVANTER, turBilgisi } from "./tipler";

export interface EnvanterSekmesiProps {
  belgeler: StudyoBelge[];
  sablonlar: SablonBilgisi[];
  firmalar: Firma[];
  seciliBelgeId: number | null;
  onSec: (id: number | null) => void;
  onYenile: () => Promise<void>;
  onEditordeAc: (b: StudyoBelge) => void;
  onWhiteboardaEkle: (b: StudyoBelge) => void;
  onEvrakModalAc: (b: StudyoBelge) => void;
}

const DURUM_SINIF: Record<StudyoBelgeDurumu, string> = {
  YAYINDA: "bg-success/15 text-success border-success/30",
  TASLAK: "bg-warning/15 text-warning border-warning/30",
  ONAY_BEKLIYOR: "bg-info/15 text-info border-info/30",
  INCELEMEDE: "bg-info/15 text-info border-info/30",
  REZERV: "bg-secondary text-muted-foreground border-border",
  ARSIV: "bg-secondary text-muted-foreground border-border",
};

interface FormDurumu {
  id?: number;
  turKodu: string;
  surecKodu: string;
  sira: string;
  alt: string;
  ad: string;
  durum: StudyoBelgeDurumu;
  firmaId: number | null;
  sablonId: number | null;
  revizyon: number;
  yayinTarihi: string;
  duzenleyen: string;
  onaylayan: string;
}

function siradakiSira(belgeler: StudyoBelge[], surecKodu: string): string {
  let max = 0;
  for (const b of belgeler) {
    const p = belgeKoduCoz(b.kod);
    if (p.surec === surecKodu) max = Math.max(max, Number(p.sira) || 0);
  }
  return String(max + 1).padStart(3, "0");
}

export function EnvanterSekmesi(p: EnvanterSekmesiProps) {
  const yazar = islemIzni("parametre.yaz");
  const evrakYazar = islemIzni("personel.yaz");
  const [gruplama, setGruplama] = useState<"surec" | "tur">("surec");
  const [arama, setArama] = useState("");
  const [firmaFiltre, setFirmaFiltre] = useState<string>("");
  const [durumFiltre, setDurumFiltre] = useState<string>("");
  const [modal, setModal] = useState<FormDurumu | null>(null);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [silinecek, setSilinecek] = useState<StudyoBelge | null>(null);
  const [ornekYukleniyor, setOrnekYukleniyor] = useState(false);

  const suzulmus = useMemo(() => {
    const q = arama.trim().toLocaleLowerCase("tr");
    return p.belgeler.filter((b) => {
      if (firmaFiltre === "GENEL" && b.firmaId !== null) return false;
      if (firmaFiltre && firmaFiltre !== "GENEL" && String(b.firmaId ?? "") !== firmaFiltre) return false;
      if (durumFiltre && b.durum !== durumFiltre) return false;
      if (q && !`${b.kod} ${b.ad} ${b.duzenleyen}`.toLocaleLowerCase("tr").includes(q)) return false;
      return true;
    });
  }, [p.belgeler, arama, firmaFiltre, durumFiltre]);

  const secili = useMemo(
    () => suzulmus.find((x) => x.id === p.seciliBelgeId) ?? suzulmus[0] ?? null,
    [suzulmus, p.seciliBelgeId],
  );

  const yeniAc = () => {
    const surecKodu = "01";
    setModal({
      turKodu: "FRM",
      surecKodu,
      sira: siradakiSira(p.belgeler, surecKodu),
      alt: "",
      ad: "",
      durum: "TASLAK",
      firmaId: null,
      sablonId: p.sablonlar[0]?.id ?? null,
      revizyon: 0,
      yayinTarihi: "",
      duzenleyen: "",
      onaylayan: "",
    });
  };

  const duzenleAc = (b: StudyoBelge) => {
    const c = belgeKoduCoz(b.kod);
    setModal({
      id: b.id,
      turKodu: b.turKodu,
      surecKodu: b.surecKodu,
      sira: c.sira,
      alt: c.alt,
      ad: b.ad,
      durum: b.durum,
      firmaId: b.firmaId,
      sablonId: b.sablonId,
      revizyon: b.revizyon,
      yayinTarihi: b.yayinTarihi ?? "",
      duzenleyen: b.duzenleyen,
      onaylayan: b.onaylayan,
    });
  };

  const formKaydet = async () => {
    if (!modal) return;
    const siraTemiz = modal.sira.replace(/\D/g, "").padStart(3, "0").slice(-3);
    const altTemiz = modal.alt.replace(/\D/g, "").slice(0, 2);
    const kod = `İK-${modal.turKodu}-${modal.surecKodu}${siraTemiz}${altTemiz ? `.${altTemiz.padStart(2, "0")}` : ""}`;
    if (!modal.ad.trim()) { toast.error("Belge adı yazın."); return; }
    setKaydediliyor(true);
    try {
      const r = await window.api["studyo:belgeKaydet"]({
        id: modal.id,
        kod,
        turKodu: modal.turKodu,
        surecKodu: modal.surecKodu,
        ad: modal.ad.trim(),
        durum: modal.durum,
        firmaId: modal.firmaId,
        sablonId: modal.sablonId,
        revizyon: modal.revizyon,
        yayinTarihi: modal.yayinTarihi || null,
        duzenleyen: modal.duzenleyen,
        onaylayan: modal.onaylayan,
      });
      await p.onYenile();
      p.onSec(r.id);
      setModal(null);
      toast.success(modal.id ? `${r.kod} güncellendi.` : `${r.kod} envantere eklendi.`);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setKaydediliyor(false);
    }
  };

  const durumDegistir = async (b: StudyoBelge, durum: StudyoBelgeDurumu) => {
    try {
      await window.api["studyo:belgeKaydet"]({
        id: b.id,
        kod: b.kod,
        turKodu: b.turKodu,
        surecKodu: b.surecKodu,
        ad: b.ad,
        durum,
        firmaId: b.firmaId,
        sablonId: b.sablonId,
        revizyon: b.revizyon,
        yayinTarihi: b.yayinTarihi,
        duzenleyen: b.duzenleyen,
        onaylayan: b.onaylayan,
      });
      await p.onYenile();
      toast.success(`${b.kod} → ${STUDYO_DURUM_ETIKET[durum]}`);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const onayla = async (b: StudyoBelge, tur: "YK" | "IC_KONTROL") => {
    try {
      await window.api["studyo:belgeOnayla"]({ id: b.id, tur });
      await p.onYenile();
      toast.success(tur === "YK" ? "Yönetim Kurulu onayı kaydedildi." : "İç kontrol onayı kaydedildi.");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const ornekleriYukle = async () => {
    setOrnekYukleniyor(true);
    try {
      for (const o of ORNEK_ENVANTER) {
        const eslesenSablon = p.sablonlar.find((s) => (s.tur_kodu ?? "") === o.turKodu) ?? p.sablonlar[0] ?? null;
        await window.api["studyo:belgeKaydet"]({
          kod: o.kod,
          turKodu: o.turKodu,
          surecKodu: o.surecKodu,
          ad: o.ad,
          durum: o.durum,
          firmaId: null,
          sablonId: eslesenSablon?.id ?? null,
          revizyon: o.revizyon,
          duzenleyen: o.duzenleyen,
          onaylayan: o.onaylayan,
        });
      }
      toast.success(`${ORNEK_ENVANTER.length} örnek belge envantere eklendi.`);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      await p.onYenile();
      setOrnekYukleniyor(false);
    }
  };

  const satirCiz = (b: StudyoBelge) => {
    const altMi = b.kod.includes(".");
    return (
      <button
        key={b.id}
        type="button"
        onClick={() => p.onSec(b.id)}
        className={cn(
          "flex w-full items-center justify-between gap-2 border-t px-3 py-2 text-left transition-colors",
          altMi && "pl-7",
          secili?.id === b.id ? "bg-primary/10" : "hover:bg-secondary/70",
        )}
      >
        <div className="min-w-0">
          <div className="font-mono text-[11px] font-semibold text-primary">{b.kod}</div>
          <div className="truncate text-xs font-medium">{b.ad}</div>
        </div>
        <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium", DURUM_SINIF[b.durum])}>
          {STUDYO_DURUM_ETIKET[b.durum]}
        </span>
      </button>
    );
  };

  return (
    <div className="flex h-full min-h-0 w-full max-w-full min-w-0 flex-col overflow-hidden bg-background p-3">
      <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-bold tracking-tight">Kurumsal Belge Envanteri</h1>
          <p className="text-xs text-muted-foreground">
            Kod standardı: <span className="font-mono font-semibold text-primary">İK-TÜR-SSNNN[.ALT]</span> · 00–13 süreç ağacı
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {yazar && p.belgeler.length === 0 && (
            <Button size="sm" variant="outline" className="h-8 text-xs" disabled={ornekYukleniyor} onClick={() => void ornekleriYukle()}>
              <Upload className="size-3.5" /> {ornekYukleniyor ? "Yükleniyor..." : "Örnek Envanteri Yükle"}
            </Button>
          )}
          {yazar && (
            <Button size="sm" className="h-8 text-xs" onClick={yeniAc}>
              <Plus className="size-3.5" /> Yeni Belge Kodu
            </Button>
          )}
        </div>
      </div>

      <div className="grid min-h-0 min-w-0 flex-1 gap-3 lg:grid-cols-[minmax(320px,1.05fr)_minmax(320px,1fr)]">
        {/* Sol Ağaç */}
        <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-card">
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b p-2.5">
            <div className="relative min-w-[160px] flex-1">
              <Search className="absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
              <Input className="h-7 pl-8 text-xs" placeholder="Kod veya belge adı ara..." value={arama} onChange={(e) => setArama(e.target.value)} />
            </div>
            <select className="h-7 rounded-md border bg-secondary px-2 text-xs" value={gruplama} onChange={(e) => setGruplama(e.target.value as "surec" | "tur")}>
              <option value="surec">Sürece Göre</option>
              <option value="tur">Türe Göre</option>
            </select>
            <select className="h-7 rounded-md border bg-secondary px-2 text-xs" value={firmaFiltre} onChange={(e) => setFirmaFiltre(e.target.value)}>
              <option value="">Tüm Firmalar</option>
              <option value="GENEL">Ortak / Genel</option>
              {p.firmalar.map((f) => <option key={f.id} value={f.id}>{f.kod}</option>)}
            </select>
            <select className="h-7 rounded-md border bg-secondary px-2 text-xs" value={durumFiltre} onChange={(e) => setDurumFiltre(e.target.value)}>
              <option value="">Tüm Durumlar</option>
              {STUDYO_BELGE_DURUMLARI.map((st) => <option key={st} value={st}>{STUDYO_DURUM_ETIKET[st]}</option>)}
            </select>
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
            {gruplama === "surec"
              ? STUDYO_SURECLERI.map((s) => {
                  const ogeler = suzulmus.filter((b) => b.surecKodu === s.kod);
                  if (!ogeler.length && (arama || firmaFiltre || durumFiltre)) return null;
                  return (
                    <details key={s.kod} className="overflow-hidden rounded-md border bg-background" open={ogeler.some((x) => x.id === secili?.id) || Boolean(arama)}>
                      <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-xs font-semibold hover:bg-secondary/70">
                        <span className="font-mono text-primary">{s.kod}</span>
                        <span className="truncate">{s.ad}</span>
                        <span className="ml-auto rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">{ogeler.length}</span>
                      </summary>
                      {ogeler.length ? ogeler.map(satirCiz) : <div className="border-t px-3 py-2 text-[11px] text-muted-foreground">Kayıt yok.</div>}
                    </details>
                  );
                })
              : STUDYO_TURLERI.map((t) => {
                  const ogeler = suzulmus.filter((b) => b.turKodu === t.kod);
                  if (!ogeler.length) return null;
                  return (
                    <details key={t.kod} className="overflow-hidden rounded-md border bg-background" open>
                      <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-xs font-semibold hover:bg-secondary/70">
                        <span className="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold text-white" style={{ backgroundColor: t.renk }}>{t.kod}</span>
                        <span>{t.etiket}</span>
                        <span className="ml-auto rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">{ogeler.length}</span>
                      </summary>
                      {ogeler.map(satirCiz)}
                    </details>
                  );
                })}
            {!suzulmus.length && (
              <div className="py-10 text-center text-xs text-muted-foreground">
                {p.belgeler.length ? "Süzgece uygun belge bulunamadı." : "Henüz envanter belgesi yok. Üstten yeni belge kodu açabilir veya örnek envanteri yükleyebilirsiniz."}
              </div>
            )}
          </div>
        </section>

        {/* Sağ Denetçi */}
        <aside className="flex min-h-0 min-w-0 flex-col overflow-y-auto rounded-lg border bg-card p-4 text-xs">
          {secili ? (() => {
            const c = belgeKoduCoz(secili.kod);
            const tInfo = turBilgisi(secili.turKodu);
            const kural = STUDYO_TURLERI.find((x) => x.kod === secili.turKodu);
            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded px-2 py-0.5 font-mono text-[11px] font-bold text-white" style={{ backgroundColor: tInfo.renk }}>
                    {secili.turKodu} · {tInfo.etiket}
                  </span>
                  <select
                    disabled={!yazar}
                    className="h-7 rounded-md border bg-secondary px-2 text-xs font-medium disabled:opacity-70"
                    value={secili.durum}
                    onChange={(e) => void durumDegistir(secili, e.target.value as StudyoBelgeDurumu)}
                  >
                    {STUDYO_BELGE_DURUMLARI.map((st) => <option key={st} value={st}>{STUDYO_DURUM_ETIKET[st]}</option>)}
                  </select>
                </div>

                <div>
                  <div className="font-mono text-sm font-bold text-primary">{secili.kod}</div>
                  <h2 className="mt-0.5 text-lg font-bold tracking-tight">{secili.ad}</h2>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" className="h-8 text-xs" onClick={() => p.onEditordeAc(secili)}>
                    <FileText className="size-3.5" /> Pro A4 Editörde Aç
                  </Button>
                  {yazar && (
                    <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => p.onWhiteboardaEkle(secili)}>
                      <Network className="size-3.5" /> Whiteboard&apos;a Ekle
                    </Button>
                  )}
                  {evrakYazar && (
                    <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => p.onEvrakModalAc(secili)}>
                      <Stamp className="size-3.5" /> Evrak Sayısı Ver
                    </Button>
                  )}
                  {yazar && (
                    <>
                      <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => duzenleAc(secili)}>
                        <Pencil className="size-3.5" /> Düzenle
                      </Button>
                      <Button size="sm" variant="destructive" className="h-8 text-xs" onClick={() => setSilinecek(secili)}>
                        <Trash2 className="size-3.5" /> Sil
                      </Button>
                    </>
                  )}
                </div>

                {/* 5 parçalı kod anatomisi */}
                <div className="grid grid-cols-5 gap-1.5 rounded-lg border bg-secondary/40 p-2.5 text-center">
                  {([
                    [c.birim, "Birim"],
                    [c.tur, "Tür"],
                    [c.surec, "Süreç"],
                    [c.sira, "Sıra"],
                    [c.alt || "—", "Alt"],
                  ] as const).map(([v, et]) => (
                    <div key={et} className="rounded bg-card p-1.5">
                      <div className="font-mono text-xs font-bold text-primary">{v}</div>
                      <div className="text-[10px] text-muted-foreground">{et}</div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-md border bg-secondary/30 p-2.5">
                    <div className="text-[10px] text-muted-foreground">Firma Kapsamı</div>
                    <div className="mt-0.5 font-semibold">{secili.firmaKod ? `${secili.firmaKod} — ${secili.firmaUnvan ?? ""}` : "Ortak / Tüm Firmalar"}</div>
                  </div>
                  <div className="rounded-md border bg-secondary/30 p-2.5">
                    <div className="text-[10px] text-muted-foreground">Bağlı Şablon</div>
                    <div className="mt-0.5 truncate font-semibold">{secili.sablonAd ? `${secili.sablonAd} (v${secili.sablonSurum ?? 1})` : "Bağlı şablon yok"}</div>
                  </div>
                  <div className="rounded-md border bg-secondary/30 p-2.5">
                    <div className="text-[10px] text-muted-foreground">Revizyon / İlk Yayın</div>
                    <div className="mt-0.5 font-semibold">Rev {String(secili.revizyon).padStart(2, "0")} · {secili.yayinTarihi ?? "Taslak"}</div>
                  </div>
                  <div className="rounded-md border bg-secondary/30 p-2.5">
                    <div className="text-[10px] text-muted-foreground">Düzenleyen / Onaylayan</div>
                    <div className="mt-0.5 truncate font-semibold">{secili.duzenleyen || "—"} / {secili.onaylayan || "—"}</div>
                  </div>
                </div>

                {/* Yönetişim onayları */}
                {(kural?.ykOnay || kural?.icKontrol) && (
                  <div className="space-y-2 rounded-lg border bg-secondary/30 p-3">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Yönetişim ve Onaylar</div>
                    {kural?.ykOnay && (
                      <div className="flex items-center justify-between gap-2">
                        <span>Yönetim Kurulu Onayı: <b className={secili.ykOnayli ? "text-success" : "text-warning"}>{secili.ykOnayli ? `Onaylı (${secili.ykOnaylayan ?? ""})` : "Bekliyor"}</b></span>
                        {yazar && !secili.ykOnayli && (
                          <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => void onayla(secili, "YK")}>
                            <CheckCircle2 className="size-3" /> YK Onayı Ver
                          </Button>
                        )}
                      </div>
                    )}
                    {kural?.icKontrol && (
                      <div className="flex items-center justify-between gap-2">
                        <span>İç Kontrol Parmak İzi: <b className={secili.kontrolOzeti === secili.mevcutOzet ? "text-success" : "text-warning"}>{secili.kontrolOzeti === secili.mevcutOzet ? `Güncel (#${secili.mevcutOzet})` : `Onay bekliyor (#${secili.mevcutOzet})`}</b></span>
                        {yazar && secili.kontrolOzeti !== secili.mevcutOzet && (
                          <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => void onayla(secili, "IC_KONTROL")}>
                            <CheckCircle2 className="size-3" /> Onayla
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Yaşam Döngüsü</div>
                  {secili.gecmis.length ? secili.gecmis.slice().reverse().map((g, i) => (
                    <div key={`${g.zaman}-${i}`} className="rounded-md bg-secondary/50 px-3 py-2">
                      <div className="text-[10px] text-muted-foreground">{new Date(g.zaman).toLocaleString("tr-TR")} · {g.kullanici}</div>
                      <div className="mt-0.5">{g.mesaj}</div>
                    </div>
                  )) : <p className="text-muted-foreground">Geçmiş kaydı yok.</p>}
                </div>
              </div>
            );
          })() : (
            <div className="flex h-full items-center justify-center text-muted-foreground">Soldan bir belge seçin.</div>
          )}
        </aside>
      </div>

      {/* Yeni / Düzenle Belge Modalı */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setModal(null)}>
          <div className="max-h-[90vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-xl border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold">{modal.id ? "Belge Kodunu Düzenle" : "Yeni Belge Kodu Oluştur"}</h3>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="space-y-1">
                <Label>Belge Türü</Label>
                <select className="h-8 w-full rounded-md border bg-secondary px-2 text-xs" value={modal.turKodu} onChange={(e) => setModal({ ...modal, turKodu: e.target.value })}>
                  {STUDYO_TURLERI.map((t) => <option key={t.kod} value={t.kod}>{t.kod} — {t.etiket}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Süreç (00–13)</Label>
                <select
                  className="h-8 w-full rounded-md border bg-secondary px-2 text-xs"
                  value={modal.surecKodu}
                  onChange={(e) => setModal({ ...modal, surecKodu: e.target.value, sira: modal.id ? modal.sira : siradakiSira(p.belgeler, e.target.value) })}
                >
                  {STUDYO_SURECLERI.map((s) => <option key={s.kod} value={s.kod}>{s.kod} — {s.ad}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Sıra No (3 hane)</Label>
                <Input className="h-8 font-mono text-xs" maxLength={3} value={modal.sira} onChange={(e) => setModal({ ...modal, sira: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Alt Kod (opsiyonel, 2 hane)</Label>
                <Input className="h-8 font-mono text-xs" maxLength={2} placeholder="01" value={modal.alt} onChange={(e) => setModal({ ...modal, alt: e.target.value })} />
              </div>
            </div>
            <div className="rounded-md bg-secondary/60 px-3 py-1.5 font-mono text-xs">
              Kod Önizleme: <b className="text-primary">İK-{modal.turKodu}-{modal.surecKodu}{modal.sira.replace(/\D/g, "").padStart(3, "0").slice(-3)}{modal.alt.replace(/\D/g, "") ? `.${modal.alt.replace(/\D/g, "").padStart(2, "0").slice(-2)}` : ""}</b>
            </div>
            <div className="space-y-1">
              <Label>Belge Adı</Label>
              <Input className="h-8 text-xs" placeholder="Örn: Uzaktan Çalışma Protokolü" value={modal.ad} onChange={(e) => setModal({ ...modal, ad: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="space-y-1">
                <Label>Firma Kapsamı</Label>
                <select className="h-8 w-full rounded-md border bg-secondary px-2 text-xs" value={modal.firmaId ?? ""} onChange={(e) => setModal({ ...modal, firmaId: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Ortak / Tüm Firmalar</option>
                  {p.firmalar.map((f) => <option key={f.id} value={f.id}>{f.kod} — {f.unvan}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Bağlı Şablon</Label>
                <select className="h-8 w-full rounded-md border bg-secondary px-2 text-xs" value={modal.sablonId ?? ""} onChange={(e) => setModal({ ...modal, sablonId: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">— Şablon bağlı değil —</option>
                  {p.sablonlar.map((s) => <option key={s.id} value={s.id}>{s.tur_kodu ?? "FRM"} · {s.ad}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Durum</Label>
                <select className="h-8 w-full rounded-md border bg-secondary px-2 text-xs" value={modal.durum} onChange={(e) => setModal({ ...modal, durum: e.target.value as StudyoBelgeDurumu })}>
                  {STUDYO_BELGE_DURUMLARI.map((st) => <option key={st} value={st}>{STUDYO_DURUM_ETIKET[st]}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Revizyon No</Label>
                <Input type="number" min={0} max={999} className="h-8 text-xs" value={modal.revizyon} onChange={(e) => setModal({ ...modal, revizyon: Math.max(0, Number(e.target.value) || 0) })} />
              </div>
              <div className="space-y-1">
                <Label>Düzenleyen</Label>
                <Input className="h-8 text-xs" value={modal.duzenleyen} onChange={(e) => setModal({ ...modal, duzenleyen: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Onaylayan</Label>
                <Input className="h-8 text-xs" value={modal.onaylayan} onChange={(e) => setModal({ ...modal, onaylayan: e.target.value })} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setModal(null)}>Vazgeç</Button>
              <Button size="sm" disabled={kaydediliyor} onClick={() => void formKaydet()}>{kaydediliyor ? "Kaydediliyor..." : "Kaydet"}</Button>
            </div>
          </div>
        </div>
      )}

      <Onay
        acik={silinecek !== null}
        kapat={() => setSilinecek(null)}
        baslik="Envanter Belgesini Sil"
        aciklama={<span><strong>{silinecek?.kod}</strong> — {silinecek?.ad} kaydını envanterden silmek istediğinize emin misiniz? Önceden verilmiş evrak kayıtları korunur.</span>}
        onayMetni="Evet, Sil"
        onayla={async () => {
          if (!silinecek) return;
          try {
            await window.api["studyo:belgeSil"](silinecek.id);
            toast.success(`${silinecek.kod} silindi.`);
            setSilinecek(null);
            await p.onYenile();
          } catch (e) {
            toast.error(hataMesaji(e));
          }
        }}
      />
    </div>
  );
}
