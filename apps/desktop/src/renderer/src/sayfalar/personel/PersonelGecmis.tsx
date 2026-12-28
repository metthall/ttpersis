/**
 * Personel Geçmiş (History) sekmesi: işe giriş, puantajdan lokasyon değişimi, şube, görev, ücret, çıkış kronolojisi.
 * İsteğe bağlı olarak ham denetim izi satırları da görüntülenebilir.
 */
import { islemIzni } from "../../lib/alan-izin";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Save, Trash2, X } from "lucide-react";
import type {
  DenetimKaydi, Lokasyon, OrgAgac, PersonelGecmisSatiri, PersonelGecmisTuru, Sube,
} from "../../../../shared/api";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hataMesaji, tl } from "@/lib/bicim";
import { kurustanSayi, metindenKurus, tarihGoster } from "@/lib/dogrulama";
import { cn } from "@/lib/utils";
import { useVeriTazele } from "@/lib/tazele";

const TUR_ROZETI: Record<PersonelGecmisTuru, string> = {
  "GİRİŞ": "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  LOKASYON: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  "ŞUBE": "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
  "GÖREV": "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  "ÜCRET": "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  "ÇIKIŞ": "bg-destructive/15 text-destructive",
  "DİĞER": "bg-muted text-muted-foreground",
};

const KAYNAK_ETIKETI: Record<string, string> = {
  PUANTAJ: "Puantaj",
  ELLE: "Elle",
  AKTARIM: "Aktarım",
  "SİSTEM": "Sistem",
};

const bugun = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

interface Props {
  personelId: number;
  subeler: Sube[];
  lokasyonlar: Lokasyon[];
  orgAgac?: OrgAgac | null;
  saltOkunur: boolean;
  acik: boolean;
  degisti: () => void;
  /** Her artışta "lokasyon rotasyonu" ekleme formu açılır. */
  rotasyonIste?: number;
  /** Her artışta "görev değişikliği" ekleme formu açılır. */
  gorevDegistirIste?: number;
}

export function PersonelGecmis({ personelId, subeler, lokasyonlar, orgAgac, saltOkunur, acik, degisti, rotasyonIste = 0, gorevDegistirIste = 0 }: Props) {
  const [gecmis, setGecmis] = useState<PersonelGecmisSatiri[]>([]);
  const [denetim, setDenetim] = useState<DenetimKaydi[]>([]);
  const [denetimAcik, setDenetimAcik] = useState(false);
  const [ekleAcik, setEkleAcik] = useState(false);
  const [tarih, setTarih] = useState(bugun);
  const [tur, setTur] = useState<PersonelGecmisTuru>("LOKASYON");
  const [lokasyonId, setLokasyonId] = useState<string | null>(null);
  const [subeId, setSubeId] = useState<string | null>(null);
  const [orgGorevId, setOrgGorevId] = useState<string | null>(null);
  const [ucret, setUcret] = useState("");
  const [yeniDeger, setYeniDeger] = useState("");
  const [aciklama, setAciklama] = useState("");
  const [kartiGuncelle, setKartiGuncelle] = useState(true);
  const orgGorevler = orgAgac?.gorevler.filter((g) => g.aktif === 1) ?? [];

  const yukle = useCallback(async () => {
    const [g, d] = await Promise.all([
      window.api["personel:gecmis"](personelId),
      islemIzni("denetim.oku") ? window.api["denetim:kayit"]("personel", personelId) : Promise.resolve([] as Awaited<ReturnType<Window["api"]["denetim:kayit"]>>),
    ]);
    setGecmis(g);
    setDenetim(d);
  }, [personelId]);

  useEffect(() => {
    if (rotasyonIste > 0) { setTur("LOKASYON"); setEkleAcik(true); }
  }, [rotasyonIste]);

  useEffect(() => {
    if (gorevDegistirIste > 0) { setTur("GÖREV"); setEkleAcik(true); }
  }, [gorevDegistirIste]);

  useEffect(() => {
    if (acik) void yukle().catch((e) => toast.error(hataMesaji(e)));
  }, [acik, yukle]);
  useVeriTazele(() => (acik ? yukle() : undefined), { pencerede: true });

  const kaydet = async () => {
    try {
      const seciliOrg = tur === "GÖREV" && orgGorevId ? orgGorevler.find((g) => String(g.id) === orgGorevId) : undefined;
      await window.api["personel:gecmisEkle"](personelId, {
        tarih,
        tur,
        lokasyon_id: tur === "LOKASYON" && lokasyonId ? Number(lokasyonId) : null,
        sube_id: tur === "ŞUBE" && subeId ? Number(subeId) : null,
        ucret_kurus: tur === "ÜCRET" && ucret.trim() ? metindenKurus(ucret) : null,
        org_gorev_id: seciliOrg ? seciliOrg.id : null,
        org_birim_id: seciliOrg ? seciliOrg.birim_id : null,
        yeni_deger: tur === "GÖREV" ? (yeniDeger.trim() || seciliOrg?.ad || null) : tur === "DİĞER" ? (yeniDeger.trim() || null) : null,
        aciklama: aciklama.trim() || null,
        kartiGuncelle,
      });
      toast.success("Hareket geçmişe eklendi");
      setEkleAcik(false);
      setOrgGorevId(null);
      setYeniDeger("");
      setUcret("");
      setAciklama("");
      await yukle();
      if (kartiGuncelle) degisti();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const sil = async (id: number) => {
    try {
      await window.api["personel:gecmisSil"](id);
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const gosterDeger = (alan: string, v: unknown) =>
    v === null || v === undefined ? "—" : alan.endsWith("_kurus") && typeof v === "number" ? tl(kurustanSayi(v)) : String(v);

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-muted-foreground">
          İşe giriş, puantajdan çalışma lokasyonu değişimleri, şube/görev/ücret değişiklikleri ve fesih kronolojisi
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={() => setDenetimAcik((x) => !x)}>
            {denetimAcik ? "Zaman çizelgesi" : `Ham denetim izi (${denetim.length})`}
          </Button>
          {!saltOkunur && !denetimAcik && !ekleAcik && (
            <Button type="button" size="sm" variant="outline" onClick={() => setEkleAcik(true)}>
              <Plus className="size-3.5" /> Hareket ekle
            </Button>
          )}
        </div>
      </div>

      {ekleAcik && !denetimAcik && (
        <div className="space-y-3 rounded-lg border bg-muted/30 p-3 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label className="text-xs">Tarih</Label>
              <Input type="date" className="h-8" value={tarih} onChange={(e) => setTarih(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Hareket türü</Label>
              <Secim deger={tur} degisti={(v) => v && setTur(v as PersonelGecmisTuru)}
                secenekler={["LOKASYON", "ŞUBE", "GÖREV", "ÜCRET", "DİĞER"]} />
            </div>
            <div className="space-y-1">
              {tur === "LOKASYON" ? (
                <>
                  <Label className="text-xs">Yeni lokasyon</Label>
                  <Secim deger={lokasyonId} degisti={setLokasyonId} bos="Seçin"
                    secenekler={lokasyonlar.map((l) => ({ deger: String(l.id), etiket: l.ad }))} />
                </>
              ) : tur === "ŞUBE" ? (
                <>
                  <Label className="text-xs">Yeni şube</Label>
                  <Secim deger={subeId} degisti={setSubeId} bos="Seçin"
                    secenekler={subeler.map((s) => ({ deger: String(s.id), etiket: s.ad }))} />
                </>
              ) : tur === "ÜCRET" ? (
                <>
                  <Label className="text-xs">Yeni ücret (TL)</Label>
                  <Input className="tabular h-8 text-right" placeholder="40.000,00" value={ucret} onChange={(e) => setUcret(e.target.value)} />
                </>
              ) : tur === "GÖREV" && orgGorevler.length > 0 ? (
                <>
                  <Label className="text-xs">Yeni görev (Organizasyon)</Label>
                  <Secim deger={orgGorevId} degisti={(v) => {
                    setOrgGorevId(v);
                    const g = orgGorevler.find((x) => String(x.id) === v);
                    if (g) setYeniDeger(g.ad);
                  }} bos="Seçin"
                    secenekler={orgGorevler.map((g) => ({ deger: String(g.id), etiket: `${g.kod} — ${g.ad}` }))} />
                </>
              ) : (
                <>
                  <Label className="text-xs">Yeni değer</Label>
                  <Input className="h-8" value={yeniDeger} onChange={(e) => setYeniDeger(e.target.value)} />
                </>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {tur === "GÖREV" && orgGorevler.length > 0 && (
              <Input className="h-8 w-52" placeholder="Özel görev adı (isteğe bağlı)" value={yeniDeger} onChange={(e) => setYeniDeger(e.target.value)} />
            )}
            <Input className="h-8 min-w-48 flex-1" placeholder="Açıklama (isteğe bağlı)" value={aciklama} onChange={(e) => setAciklama(e.target.value)} />
            {(tur === "LOKASYON" || tur === "ŞUBE" || tur === "ÜCRET" || tur === "GÖREV") && (
              <label className="flex items-center gap-1.5">
                <Checkbox checked={kartiGuncelle} onCheckedChange={(c) => setKartiGuncelle(c === true)} />
                Personel kartındaki güncel değeri de değiştir
              </label>
            )}
            <Button type="button" size="sm" onClick={() => void kaydet()}><Save className="size-3.5" /> Kaydet</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEkleAcik(false)}><X className="size-3.5" /></Button>
          </div>
        </div>
      )}

      {denetimAcik ? (
        !denetim.length ? (
          <p className="text-xs text-muted-foreground">Değişiklik kaydı yok.</p>
        ) : (
          <div className="space-y-2 text-xs">
            {denetim.map((k) => {
              const eski = k.eski ? (JSON.parse(k.eski) as Record<string, unknown>) : {};
              const yeni = k.yeni ? (JSON.parse(k.yeni) as Record<string, unknown>) : {};
              const alanlar = k.islem === "GÜNCELLE" ? Object.keys(yeni) : [];
              return (
                <div key={k.id} className="rounded border p-2.5">
                  <div className="flex justify-between text-muted-foreground">
                    <span>{k.islem} · {k.kullanici}</span>
                    <span>{k.zaman.slice(0, 16).replace("T", " ")}</span>
                  </div>
                  {alanlar.length > 0 && (
                    <div className="mt-1 space-y-0.5">
                      {alanlar.map((a) => (
                        <div key={a}><b>{a}</b>: {gosterDeger(a, eski[a])} → {gosterDeger(a, yeni[a])}</div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : gecmis.length === 0 ? (
        <p className="text-xs text-muted-foreground">Henüz hareket geçmişi yok.</p>
      ) : (
        <div className="relative ml-2 space-y-2 border-l-2 border-border pl-4">
          {gecmis.map((g) => (
            <div key={g.id} className="relative flex items-start justify-between gap-3 rounded-lg border bg-background/60 px-3 py-2 text-xs">
              <span className="absolute top-3 -left-[1.35rem] size-2.5 rounded-full border-2 border-background bg-primary/70" />
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="tabular font-semibold">{tarihGoster(g.tarih)}</span>
                  <span className={cn("rounded-full px-2 py-px text-[10px] font-semibold", TUR_ROZETI[g.tur])}>{g.tur === "LOKASYON" ? "ROTASYON" : g.tur}</span>
                  {g.org_gorev_kod && <span className="rounded bg-primary/10 px-1.5 py-px font-mono text-[10px] text-primary">{g.org_gorev_kod}</span>}
                  <span className="rounded bg-muted px-1.5 py-px text-[10px] text-muted-foreground">{KAYNAK_ETIKETI[g.kaynak] ?? g.kaynak}</span>
                </div>
                {(g.eski_deger || g.yeni_deger) && (
                  <div className="text-foreground">
                    {g.tur === "LOKASYON" && g.eski_deger ? <span className="text-muted-foreground">Rotasyon çıkış {g.eski_deger} · Rotasyon giriş </span> : g.eski_deger ? <span className="text-muted-foreground">{g.eski_deger} → </span> : null}
                    <span className="font-medium">{g.yeni_deger ?? "—"}</span>
                  </div>
                )}
                {g.aciklama && <div className="text-muted-foreground">{g.aciklama}</div>}
              </div>
              {!saltOkunur && g.tur !== "GİRİŞ" && (
                <Button type="button" size="icon" variant="ghost" className="size-6 shrink-0 text-muted-foreground hover:text-destructive"
                  title="Geçmiş satırını sil" onClick={() => void sil(g.id)}>
                  <Trash2 className="size-3.5" />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
