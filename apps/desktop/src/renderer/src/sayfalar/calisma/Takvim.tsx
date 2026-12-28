/**
 * Alan takvimi (Bryntum Calendar, Community/MIT; arşivdeki Takvim modülünün alana süzülmüş görünümü).
 * Alanın etkinlikleri düzenlenir/sürüklenir; alandaki görevlerin son tarihleri ve resmi tatiller salt okunur görünür.
 * Ofis takvimi (alan_id boş) Ofis Araçları > Takvim'de AYNI bileşenle (`ofis` kipi): tek takvimin bütünüdür; üyesi olunan alanların
 * etkinlikleri, izin/ödeme/hukuk/personel tarihleri eklenir (hepsi salt okunur; sunucu izinlere göre süzer).
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { BryntumCalendar } from "@bryntum/calendar-react-community";
import { LocaleManager } from "@bryntum/core-community";
import "@bryntum/calendar-community/locales/calendar.locale.Tr.js";
import "@bryntum/core-community/fontawesome/css/fontawesome.css";
import "@bryntum/core-community/fontawesome/css/solid.css";
import "@bryntum/core-community/core.thin.css";
import "@bryntum/grid-community/grid.thin.css";
import "@bryntum/scheduler-community/scheduler.thin.css";
import "@bryntum/calendar-community/calendar.thin.css";
import "@bryntum/calendar-community/svalbard.css";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import type { CalismaAlaniIci, CalismaTakvimOgesi } from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { islemIzni } from "../../lib/alan-izin";
import { cn } from "@/lib/utils";

LocaleManager.applyLocale("Tr");

type Kaynak = CalismaTakvimOgesi["kaynak"];
const RENK: Record<Kaynak, string> = { etkinlik: "#6366f1", gorev: "#8b5cf6", evrak: "#d97706", tatil: "#dc2626", alan: "#0ea5e9", izin: "#16a34a", odeme: "#ca8a04", hukuk: "#db2777", personel: "#64748b" };
const KAYNAK_ADI: Record<Kaynak, string> = { etkinlik: "Etkinlikler", gorev: "Görev son tarihleri", evrak: "Evrak son tarihleri", tatil: "Resmi tatiller", alan: "Alan etkinlikleri", izin: "İzinler", odeme: "Ödeme vadeleri", hukuk: "Hukuki süreler", personel: "Personel tarihleri" };
const ALAN_KAYNAKLARI: Kaynak[] = ["etkinlik", "gorev", "evrak", "tatil"];
const OFIS_KAYNAKLARI: Kaynak[] = ["etkinlik", "alan", "gorev", "evrak", "izin", "odeme", "hukuk", "personel", "tatil"];
/** Bryntum renk adı karşılıkları (onbaltılı değer yerine paletten adlı renk verilince çubuklar boyanır). */
const AD: Record<string, string> = { "#6366f1": "indigo", "#0ea5e9": "light-blue", "#16a34a": "green", "#d97706": "orange", "#dc2626": "red", "#db2777": "pink", "#64748b": "blue-gray", "#8b5cf6": "deep-purple" };
const KAYNAKLAR = (liste: Kaynak[]) => liste.map((k) => ({ id: k, name: KAYNAK_ADI[k], eventColor: AD[RENK[k]] }));
const ETKINLIK_RENKLERI = ["#6366f1", "#0ea5e9", "#16a34a", "#d97706", "#dc2626", "#db2777", "#64748b"];

const iki = (n: number) => String(n).padStart(2, "0");
const gunMetni = (d: Date) => `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}`;
const saatMetni = (d: Date) => `${gunMetni(d)}T${iki(d.getHours())}:${iki(d.getMinutes())}`;
const gunEkle = (t: string, n: number) => { const [y, a, g] = t.slice(0, 10).split("-").map(Number) as [number, number, number]; return gunMetni(new Date(y, a - 1, g + n)); };
const ayAraligi = (d: Date) => ({ bas: gunMetni(new Date(d.getFullYear(), d.getMonth(), 1)), son: gunMetni(new Date(d.getFullYear(), d.getMonth() + 1, 0)) });
const tarihGoster = (t: string) => { const [g, s] = t.split("T"); return `${g!.split("-").reverse().join(".")}${s ? ` ${s}` : ""}`; };

/** Takvim öğesi → Bryntum olayı (tüm gün olaylarda bitiş ertesi günün başıdır). */
function olay(o: CalismaTakvimOgesi, salt: boolean) {
  const duzen = o.duzenlenebilir && !salt;
  const bitis = o.tumGun ? gunEkle(o.bitis ?? o.baslangic, 1) : o.bitis ?? saatMetni(new Date(new Date(o.baslangic).getTime() + 3_600_000));
  return { id: o.id, name: o.baslik, startDate: o.baslangic, endDate: bitis, allDay: o.tumGun, resourceId: o.kaynak, eventColor: AD[o.renk ?? RENK[o.kaynak]] ?? "indigo", draggable: duzen, resizable: duzen, cls: o.durum === "BITTI" ? "takvim-bitti" : "" };
}

interface Form { id?: number; baslik: string; tumGun: boolean; baslangic: string; bitis: string; renk: string; aciklama: string }
const bosForm = (bas: string, bit = "", tumGun = true): Form => ({ baslik: "", tumGun, baslangic: bas, bitis: bit, renk: ETKINLIK_RENKLERI[0]!, aciklama: "" });

export default function Takvim({ ic, ofis = false }: { ic?: CalismaAlaniIci; ofis?: boolean }) {
  const alanId = ic?.alan.id ?? 0;
  const salt = ofis ? !islemIzni("takvim.yaz") : !ic?.duzenle;
  const kaynaklar = ofis ? OFIS_KAYNAKLARI : ALAN_KAYNAKLARI;
  const takvim = useRef<BryntumCalendar>(null);
  const [aralik, setAralik] = useState(() => { const b = ayAraligi(new Date()); return { bas: gunEkle(b.bas, -7), son: gunEkle(b.son, 14) }; });
  const [yenile, setYenile] = useState(0);
  const [form, setForm] = useState<Form | null>(null);
  const [ayrinti, setAyrinti] = useState<CalismaTakvimOgesi | null>(null);
  const [silOnay, setSilOnay] = useState(false);
  const ogeler = useRef(new Map<string, CalismaTakvimOgesi>());
  const guncel = useRef({ salt, setForm, setAyrinti, setYenile, alanId, ofis });
  guncel.current = { salt, setForm, setAyrinti, setYenile, alanId, ofis };
  const koyu = document.documentElement.classList.contains("dark");

  useEffect(() => {
    let iptal = false;
    (ofis ? window.api["takvim:ofis"]({ bas: aralik.bas, son: aralik.son }) : window.api["alan:takvim"]({ alanId, bas: aralik.bas, son: aralik.son })).then((liste) => {
      if (iptal) return;
      ogeler.current = new Map(liste.map((o) => [o.id, o]));
      const c = takvim.current?.instance;
      if (c) c.eventStore.data = liste.map((o) => olay(o, salt));
    }, (e) => toast.error(hataMesaji(e)));
    return () => { iptal = true; };
  }, [alanId, ofis, aralik, yenile, salt]);

  const kaydet = async () => {
    if (!form) return;
    try {
      const g = { id: form.id, baslik: form.baslik, baslangic: form.baslangic, bitis: form.bitis || null, tumGun: form.tumGun, renk: form.renk, aciklama: form.aciklama || null };
      await (ofis ? window.api["takvim:ofisKaydet"](g) : window.api["alan:takvimKaydet"]({ ...g, alanId }));
      toast.success(form.id ? "Etkinlik güncellendi" : "Etkinlik eklendi");
      setForm(null); setYenile((n) => n + 1);
    } catch (e) { toast.error(hataMesaji(e)); }
  };
  const sil = async () => {
    if (!form?.id) return;
    try { await (ofis ? window.api["takvim:ofisSil"]({ id: form.id }) : window.api["alan:takvimSil"]({ alanId, id: form.id })); toast.success("Etkinlik silindi"); setForm(null); setYenile((n) => n + 1); } catch (e) { toast.error(hataMesaji(e)); }
  };
  const tumGunDegis = (v: boolean) => setForm((f) => f && ({
    ...f, tumGun: v, baslangic: v ? f.baslangic.slice(0, 10) : `${f.baslangic.slice(0, 10)}T09:00`,
    bitis: f.bitis ? (v ? f.bitis.slice(0, 10) : `${f.bitis.slice(0, 10)}T10:00`) : v ? "" : `${f.baslangic.slice(0, 10)}T10:00`,
  }));

  /** Sürükleme/boyutlandırma sonrası etkinliği kaydeder; hata olursa takvimi yeniden yükler. */
  const tasi = async (kayit: { id: unknown; startDate: Date; endDate: Date; allDay: boolean }) => {
    const o = ogeler.current.get(String(kayit.id));
    if (!o || o.kaynak !== "etkinlik") return;
    const tumGun = kayit.allDay;
    const bas = tumGun ? gunMetni(kayit.startDate) : saatMetni(kayit.startDate);
    const bit = tumGun ? gunEkle(gunMetni(kayit.endDate), -1) : saatMetni(kayit.endDate);
    try { const g = { id: o.kayitId!, baslik: o.baslik, baslangic: bas, bitis: bit !== bas ? bit : null, tumGun, renk: o.renk, aciklama: o.aciklama }; await (guncel.current.ofis ? window.api["takvim:ofisKaydet"](g) : window.api["alan:takvimKaydet"]({ ...g, alanId })); }
    catch (e) { toast.error(hataMesaji(e)); }
    guncel.current.setYenile((n) => n + 1);
  };

  const ayarlar = useMemo(() => ({
    date: new Date(), mode: "month", weekStartDay: 1, eventStyle: "colored", readOnly: salt, resources: KAYNAKLAR(kaynaklar),
    modes: { day: true, week: true, month: true, year: true, agenda: true },
    eventEditFeature: false, eventMenuFeature: false, scheduleMenuFeature: false, eventTooltipFeature: false,
    dragFeature: { creatable: !salt },
  }), [salt, kaynaklar]);
  const tema = { "--b-primary": "var(--primary)", colorScheme: koyu ? "dark" : "light", fontFamily: "inherit" } as CSSProperties;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        {kaynaklar.map((k) => <span key={k} className="flex items-center gap-1"><span className="size-2.5 rounded-full" style={{ background: RENK[k] }} />{KAYNAK_ADI[k]}</span>)}
        {!salt && <Button size="sm" className="ml-auto" onClick={() => setForm(bosForm(gunMetni(new Date())))}><Plus /> Etkinlik</Button>}
      </div>
      <div className="takvim h-[calc(100vh-17rem)] min-h-96 overflow-hidden rounded border bg-card" style={tema}>
        <BryntumCalendar
          ref={takvim}
          {...ayarlar}
          onDateRangeChange={({ new: y }) => {
            const r = { bas: gunMetni(y.startDate), son: gunEkle(gunMetni(y.endDate), -1) };
            setAralik((e) => (e.bas === r.bas && e.son === r.son ? e : r));
          }}
          onEventClick={({ eventRecord }) => {
            const o = ogeler.current.get(String(eventRecord.id));
            if (!o) return;
            if (o.kaynak === "etkinlik" && !guncel.current.salt) guncel.current.setForm({ id: o.kayitId!, baslik: o.baslik, tumGun: o.tumGun, baslangic: o.baslangic, bitis: o.bitis ?? "", renk: o.renk ?? ETKINLIK_RENKLERI[0]!, aciklama: o.aciklama ?? "" });
            else guncel.current.setAyrinti(o);
          }}
          onBeforeEventEdit={() => false}
          onBeforeEventDelete={() => false}
          onBeforeAutoCreate={({ startDate, endDate, view }) => {
            if (guncel.current.salt) return false;
            const tip = (view as { type?: string }).type;
            const tumGun = tip !== "dayview" && tip !== "weekview";
            guncel.current.setForm(bosForm(tumGun ? gunMetni(startDate) : saatMetni(startDate), tumGun ? "" : saatMetni(endDate), tumGun));
            return false;
          }}
          onDragCreateEnd={({ eventRecord }) => {
            const tumGun = eventRecord.allDay;
            const bas = tumGun ? gunMetni(eventRecord.startDate as Date) : saatMetni(eventRecord.startDate as Date);
            const bit = tumGun ? gunEkle(gunMetni(eventRecord.endDate as Date), -1) : saatMetni(eventRecord.endDate as Date);
            eventRecord.remove();
            guncel.current.setForm(bosForm(bas, bit === bas ? "" : bit, tumGun));
          }}
          onDragMoveEnd={({ eventRecord }) => void tasi(eventRecord as never)}
          onDragResizeEnd={({ eventRecord }) => void tasi(eventRecord as never)}
        />
      </div>

      <Dialog open={!!form} onOpenChange={(a) => !a && setForm(null)}>
        <DialogContent aria-describedby={undefined} className="sm:max-w-md">
          <DialogHeader><DialogTitle>{form?.id ? "Etkinliği düzenle" : "Yeni etkinlik"}</DialogTitle></DialogHeader>
          {form && (
            <div className="space-y-3 text-sm">
              <div className="space-y-1"><Label htmlFor="tk-baslik">Başlık</Label>
                <Input id="tk-baslik" autoFocus value={form.baslik} onChange={(e) => setForm({ ...form, baslik: e.target.value })} onKeyDown={(e) => e.key === "Enter" && void kaydet()} /></div>
              <label className="flex items-center gap-2 text-xs"><Checkbox checked={form.tumGun} onCheckedChange={(v) => tumGunDegis(v === true)} /> Tüm gün</label>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1"><Label>Başlangıç</Label><Input type={form.tumGun ? "date" : "datetime-local"} value={form.baslangic} onChange={(e) => setForm({ ...form, baslangic: e.target.value })} /></div>
                <div className="space-y-1"><Label>Bitiş {form.tumGun && <span className="text-muted-foreground">(boş = tek gün)</span>}</Label><Input type={form.tumGun ? "date" : "datetime-local"} value={form.bitis} onChange={(e) => setForm({ ...form, bitis: e.target.value })} /></div>
              </div>
              <div className="flex items-center gap-2"><Label className="mr-1">Renk</Label>
                {ETKINLIK_RENKLERI.map((r) => <button key={r} type="button" aria-label={r} onClick={() => setForm({ ...form, renk: r })} className={cn("size-5 rounded-full border-2", form.renk === r ? "border-foreground" : "border-transparent")} style={{ background: r }} />)}
              </div>
              <div className="space-y-1"><Label>Açıklama</Label><Textarea rows={3} value={form.aciklama} onChange={(e) => setForm({ ...form, aciklama: e.target.value })} /></div>
            </div>
          )}
          <DialogFooter className="gap-2 sm:justify-between">
            {form?.id ? <Button variant="outline" onClick={() => setSilOnay(true)}><Trash2 /> Sil</Button> : <span />}
            <div className="flex gap-2"><Button variant="outline" onClick={() => setForm(null)}>Vazgeç</Button><Button onClick={() => void kaydet()}>Kaydet</Button></div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!ayrinti} onOpenChange={(a) => !a && setAyrinti(null)}>
        <DialogContent aria-describedby={undefined} className="sm:max-w-md">
          {ayrinti && (<>
            <DialogHeader>
              <div className="flex items-center gap-2 text-xs text-muted-foreground"><span className="size-2.5 rounded-full" style={{ background: ayrinti.renk ?? RENK[ayrinti.kaynak] }} />{KAYNAK_ADI[ayrinti.kaynak]}</div>
              <DialogTitle>{ayrinti.baslik}</DialogTitle>
            </DialogHeader>
            <div className="space-y-1 text-sm">
              <div>{tarihGoster(ayrinti.baslangic)}{ayrinti.bitis && ` – ${tarihGoster(ayrinti.bitis)}`}</div>
              {ayrinti.alanAdi && <div className="text-xs text-muted-foreground">Çalışma alanı: {ayrinti.alanAdi}</div>}
              {ayrinti.aciklama && <div className="text-muted-foreground">{ayrinti.aciklama}</div>}
              {ayrinti.durum && <div className="text-xs text-muted-foreground">Durum: {ayrinti.durum}</div>}
              {ayrinti.kaynak === "gorev" && <div className="text-xs text-muted-foreground">Görev tarihini Görevler ya da Pano sekmesinden değiştirirsiniz.</div>}
              {ayrinti.kaynak === "alan" && <div className="text-xs text-muted-foreground">Etkinliği ilgili çalışma alanının Takvim sekmesinden değiştirirsiniz.</div>}
              {["izin", "odeme", "hukuk", "personel"].includes(ayrinti.kaynak) && <div className="text-xs text-muted-foreground">Bu tarih ilgili ekrandan gelir (İzin & Avans, Finans, Hukuki Takip, Personel); orada değiştirilir.</div>}
            </div>
          </>)}
        </DialogContent>
      </Dialog>
      <Onay acik={silOnay} kapat={() => setSilOnay(false)} baslik="Etkinlik silinsin mi?" aciklama={`"${form?.baslik ?? ""}" takvimden silinecek.`} onayla={sil} />
    </div>
  );
}
