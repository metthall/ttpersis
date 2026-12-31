/**
 * Ofis Araçları > Belge Stüdyosu Pro (Faz 1-3):
 * - Şablon Stüdyosu (Template Creator + modüler bloklar + canlı A4)
 * - Pro A4 Editör (Ribbon + Bul/Değiştir + Outline + gerçek personel verisiyle canlı önizleme & üretim)
 * - Marka Kiti & Firmalar (PostgreSQL `firma_marka` entegrasyonu)
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import { BookOpen, Building2, FileText, FolderTree, LayoutTemplate, Network, Search, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import type { EvrakKaydi, IcKontrolRaporu, SablonBilgisi, SablonTasarimi, StudyoBelge, StudyoSemaOzeti, StudyoTarifi } from "@bordro/db/tipler";
import { Onay } from "@/components/Onay";
import { hataMesaji } from "@/lib/bicim";
import { cn } from "@/lib/utils";
import { useCalisma } from "../calisma";
import { islemIzni } from "../lib/alan-izin";
import { AlanDugumu, studyoCanliVeriAyarla, studyoDegerBul } from "./studyo/AlanDugumu";
import { alanlariAc } from "./studyo/alanlar";
import type { FirmaGorunumBilgisi } from "./studyo/A4SayfaOnizleme";
import { EnvanterSekmesi } from "./studyo/EnvanterSekmesi";
import { IcKontrolSekmesi } from "./studyo/IcKontrolSekmesi";
import { EvrakKayitDialog, KayitDefteriSekmesi } from "./studyo/KayitDefteriSekmesi";
import { KomutPaleti } from "./studyo/KomutPaleti";
import { MarkaKitiSekmesi, type MarkaKayit } from "./studyo/MarkaKitiSekmesi";
import { ProA4EditorSekmesi } from "./studyo/ProA4EditorSekmesi";
import { SablonStudyosuSekmesi } from "./studyo/SablonStudyosuSekmesi";
import { WhiteboardSekmesi } from "./studyo/WhiteboardSekmesi";
import { blokUret, HAZIR_SABLONLAR, tasarimBirlestir, turBilgisi, turIcinBaslangicBelgesi, VARSAYILAN_TASARIM, type HazirSablon } from "./studyo/tipler";
import { CalloutDugumu, MetinBicimMark, SayfaSonuDugumu, StudyoBlokDugumu } from "./studyo/uzantilar";
import "./studyo/a4-stil.css";

const ORNEK_FIRMA: FirmaGorunumBilgisi = {
  unvan: "Örnek Ticaret A.Ş.",
  eposta: "ik@ornek.test",
  adres: "Deneme Mah. 1. Cad. No: 1 İstanbul",
  telefon: "0 212 000 00 00",
  logo: null,
  altBilgi: null,
};

export default function BelgeStudyosu() {
  const { firma, firmalar } = useCalisma();
  const yazar = islemIzni("parametre.yaz");
  const evrakYazar = islemIzni("personel.yaz");
  const kaydediliyorRef = useRef(false);
  const [sekme, setSekme] = useState<"envanter" | "studyo" | "editor" | "whiteboard" | "kayit" | "kontrol" | "marka">("studyo");
  const [sablonlar, setSablonlar] = useState<SablonBilgisi[]>([]);
  const [tarifler, setTarifler] = useState<StudyoTarifi[]>([]);
  const [belgeler, setBelgeler] = useState<StudyoBelge[]>([]);
  const [evraklar, setEvraklar] = useState<EvrakKaydi[]>([]);
  const [sonrakiEvrakNo, setSonrakiEvrakNo] = useState<string>("—");
  const [evrakFiltre, setEvrakFiltre] = useState<{ firmaId: number | null; yil: number | null; arama: string }>({ firmaId: null, yil: new Date().getFullYear(), arama: "" });
  const [icKontrol, setIcKontrol] = useState<IcKontrolRaporu>({ ozet: { toplamBelge: 0, hata: 0, eksik: 0, kontrol: 0, uyumlu: 0 }, bulgular: [] });
  const [semalar, setSemalar] = useState<StudyoSemaOzeti[]>([]);
  const [seciliBelgeId, setSeciliBelgeId] = useState<number | null>(null);
  const [aktifBelge, setAktifBelge] = useState<StudyoBelge | null>(null);
  const [aktifEvrakNo, setAktifEvrakNo] = useState<string | null>(null);
  const [bekleyenWbBelge, setBekleyenWbBelge] = useState<StudyoBelge | null>(null);
  const [paletAcik, setPaletAcik] = useState(false);
  const [evrakModal, setEvrakModal] = useState<{ belge?: StudyoBelge | null; sablonId?: number | null; baslik?: string } | null>(null);
  const [alanlar, setAlanlar] = useState<ReturnType<typeof alanlariAc>>([]);
  const [markalar, setMarkalar] = useState<Record<number, MarkaKayit>>({});

  const [aktifId, setAktifId] = useState<number | null>(null);
  const [ad, setAd] = useState("Yeni Kurumsal Şablon");
  const [turKodu, setTurKodu] = useState("FRM");
  const [aciklama, setAciklama] = useState("");
  const [surum, setSurum] = useState(1);
  const [kapsamFirmaId, setKapsamFirmaId] = useState<number | null>(() => firma?.id ?? null);
  const [tasarim, setTasarim] = useState<SablonTasarimi>(VARSAYILAN_TASARIM);
  const [bilinmeyen, setBilinmeyen] = useState<string[]>([]);
  const [kirli, setKirli] = useState(false);
  const [icerikDegisti, setIcerikDegisti] = useState(false);
  const [hazirYukleniyor, setHazirYukleniyor] = useState(false);
  const [onizlemeKip, setOnizlemeKip] = useState(false);
  const [silinecek, setSilinecek] = useState<SablonBilgisi | null>(null);
  const [bekleyenGecis, setBekleyenGecis] = useState<(() => void) | null>(null);
  const [, setCanliTik] = useState(0);

  const editor = useEditor({
    extensions: [
      StarterKit,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      StudyoBlokDugumu,
      CalloutDugumu,
      SayfaSonuDugumu,
      MetinBicimMark,
      AlanDugumu,
    ],
    content: turIcinBaslangicBelgesi("FRM", "Yeni Kurumsal Şablon"),
    editable: yazar,
    onUpdate: () => { setKirli(true); setIcerikDegisti(true); },
  });

  useEffect(() => {
    editor?.setEditable(yazar && !onizlemeKip);
  }, [editor, yazar, onizlemeKip]);

  useEffect(() => {
    if (!kirli) return;
    const uyar = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", uyar);
    return () => window.removeEventListener("beforeunload", uyar);
  }, [kirli]);

  useEffect(() => {
    return () => studyoCanliVeriAyarla(null);
  }, []);

  useEffect(() => {
    if (sekme !== "editor") studyoCanliVeriAyarla(null);
  }, [sekme]);

  const yukleListe = useCallback(
    () => window.api["studyo:liste"](firma?.id ?? null).then(setSablonlar, (e) => toast.error(hataMesaji(e))),
    [firma?.id],
  );
  const yukleTarifler = useCallback(
    () => window.api["studyo:tarifListe"]().then(setTarifler, (e) => toast.error(hataMesaji(e))),
    [],
  );
  const yukleBelgeler = useCallback(async () => {
    try {
      const [bl, ik] = await Promise.all([
        window.api["studyo:belgeListe"](firma?.id ? { firmaId: firma.id } : undefined),
        window.api["studyo:icKontrol"](firma?.id ?? null),
      ]);
      setBelgeler(bl);
      setIcKontrol(ik);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }, [firma?.id]);
  const yukleEvraklar = useCallback(async (ozelFiltre?: { firmaId: number | null; yil: number | null; arama: string }) => {
    const f = ozelFiltre ?? evrakFiltre;
    try {
      const r = await window.api["studyo:evrakListe"]({
        firmaId: f.firmaId,
        yil: f.yil,
        arama: f.arama || null,
      });
      setEvraklar(r.kayitlar);
      setSonrakiEvrakNo(r.sonrakiOnizleme);
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }, [evrakFiltre]);
  const yukleSemalar = useCallback(
    async () => {
      try {
        setSemalar(await window.api["studyo:semaListe"](firma?.id ?? null));
      } catch (e) {
        toast.error(hataMesaji(e));
      }
    },
    [firma?.id],
  );
  const yukleMarkalar = useCallback(async () => {
    const sonuc: Record<number, MarkaKayit> = {};
    await Promise.all(
      firmalar.map(async (f) => {
        try {
          sonuc[f.id] = await window.api["marka:getir"](f.id);
        } catch {
          sonuc[f.id] = { renk: null, altBilgi: null, logo: null };
        }
      }),
    );
    setMarkalar(sonuc);
  }, [firmalar]);

  useEffect(() => { void yukleListe(); }, [yukleListe]);
  useEffect(() => { void yukleTarifler(); }, [yukleTarifler]);
  useEffect(() => { void yukleBelgeler(); }, [yukleBelgeler]);
  useEffect(() => { void yukleEvraklar(); }, [yukleEvraklar]);
  useEffect(() => { void yukleSemalar(); }, [yukleSemalar]);
  useEffect(() => { void yukleMarkalar(); }, [yukleMarkalar]);
  useEffect(() => { window.api["belge:alanlar"]().then((l) => setAlanlar(alanlariAc(l)), (e) => toast.error(hataMesaji(e))); }, []);

  // Ctrl+K / Cmd+K hızlı komut paleti
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletAcik((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Firma görünüm bilgisi (gerçek firma + marka kiti; yoksa uydurma örnek)
  const firmaGorunum = useMemo<FirmaGorunumBilgisi>(() => {
    const secili = firmalar.find((f) => f.id === (kapsamFirmaId ?? firma?.id)) ?? null;
    if (!secili) return ORNEK_FIRMA;
    const m = markalar[secili.id];
    return {
      unvan: secili.unvan,
      eposta: secili.eposta ?? "",
      adres: secili.adres ?? "",
      telefon: secili.telefon ?? "",
      logo: m?.logo ?? null,
      altBilgi: m?.altBilgi ?? null,
    };
  }, [firmalar, kapsamFirmaId, firma?.id, markalar]);

  const tasarimDegistir = useCallback((kismi: Partial<SablonTasarimi>) => {
    setTasarim((eski) => ({ ...eski, ...kismi }));
    setKirli(true);
  }, []);

  const sablonAc = useCallback(async (s: SablonBilgisi) => {
    try {
      const r = await window.api["studyo:ac"](s.id, { wordIcerikOku: true });
      if (!r.kaynak) {
        toast.error("Şablon içeriği okunamadı.");
        return;
      }
      setAktifId(r.id);
      setKapsamFirmaId(r.firmaId);
      setAd(r.ad);
      setTurKodu(r.turKodu || "FRM");
      setSurum(r.surum || 1);
      setAciklama(r.aciklama ?? "");
      setTasarim(tasarimBirlestir(r.tasarim));
      editor?.commands.setContent(r.kaynak as never, { emitUpdate: false });
      setBilinmeyen([]);
      setKirli(false);
      setIcerikDegisti(false);
      if (r.worddenAktarildi) {
        toast.info(
          r.jinjaBasitlestirildi
            ? "Word (.docx) şablonu aktarıldı (koşullu ifadeler düzenlenebilir metne çevrildi). Kaydet dediğinizde stüdyo şablonu olarak saklanır."
            : "Word (.docx) şablonu düzenleyiciye aktarıldı. Kaydet dediğinizde stüdyo şablonu olarak saklanır.",
        );
      }
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }, [editor]);

  const yeniSablon = useCallback((kod = turKodu) => {
    const tur = turBilgisi(kod);
    const yeniAd = `${tur.etiket} Şablonu`;
    setAktifId(null);
    setAktifBelge(null);
    setAktifEvrakNo(null);
    setAd(yeniAd);
    setTurKodu(kod);
    setSurum(1);
    setAciklama("");
    setKapsamFirmaId(firma?.id ?? null);
    setTasarim(tasarimBirlestir({ vurguRengi: tur.renk }));
    editor?.commands.setContent(turIcinBaslangicBelgesi(kod, yeniAd), { emitUpdate: false });
    setBilinmeyen([]);
    setKirli(false);
    setIcerikDegisti(false);
  }, [editor, firma?.id, turKodu]);

  const bosSablon = useCallback((kod = turKodu) => {
    setAktifId(null);
    setAktifBelge(null);
    setAktifEvrakNo(null);
    setAd("Yeni Şablon");
    setTurKodu(kod);
    setSurum(1);
    setAciklama("");
    setKapsamFirmaId(firma?.id ?? null);
    setTasarim(tasarimBirlestir({
      kagitTonu: "white",
      doku: "none",
      vurguSeridi: "none",
      koseYaricapi: 0,
      filigran: "",
      qrGoster: false,
      muhurGoster: false,
      antetDuzeni: "classic",
      isoAltbilgi: false,
      iletisimAltbilgi: true,
      vurguRengi: "#1E3A5F",
    }));
    editor?.commands.setContent({ type: "doc", content: [{ type: "paragraph" }] }, { emitUpdate: false });
    editor?.commands.focus("start");
    setBilinmeyen([]);
    setKirli(false);
    setIcerikDegisti(true);
    toast.success("Sıfırdan boş A4 şablonu açıldı. Doğrudan yazabilir veya blok ekleyebilirsiniz.");
  }, [editor, firma?.id, turKodu]);

  const hazirSablonYukle = useCallback((h: HazirSablon) => {
    setAktifId(null);
    setAd(h.ad);
    setTurKodu(h.turKodu);
    setSurum(1);
    setAciklama(h.aciklama);
    setTasarim(tasarimBirlestir(h.tasarim));
    editor?.commands.setContent(h.belge, { emitUpdate: false });
    setBilinmeyen([]);
    setKirli(false);
    setIcerikDegisti(false);
    toast.success(`"${h.ad}" yüklendi. Düzenleyip Kaydet ile veritabanına ekleyebilirsiniz.`);
  }, [editor]);

  const taslagiTureGoreSifirla = useCallback(() => {
    const tur = turBilgisi(turKodu);
    const yeniAd = ad.trim() || `${tur.etiket} Şablonu`;
    editor?.commands.setContent(turIcinBaslangicBelgesi(turKodu, yeniAd), { emitUpdate: false });
    setIcerikDegisti(false);
    setKirli(true);
    toast.success(`${tur.etiket} (${turKodu}) başlangıç blokları yüklendi.`);
  }, [editor, turKodu, ad]);

  const hazirlariVeritabaninaEkle = useCallback(async () => {
    setHazirYukleniyor(true);
    try {
      let ilkId: number | null = null;
      for (const h of HAZIR_SABLONLAR) {
        const tur = turBilgisi(h.turKodu);
        const ts = tasarimBirlestir(h.tasarim);
        const r = await window.api["studyo:kaydet"]({
          firmaId: kapsamFirmaId,
          ad: h.ad,
          tur: tur.belgeTuru,
          turKodu: h.turKodu,
          aciklama: h.aciklama,
          kaynak: h.belge,
          sayfa: { kenarMm: ts.kenarMm, yazi: ts.yazi, boyutPt: ts.boyutPt },
          tasarim: ts,
        });
        if (ilkId === null) ilkId = r.id;
      }
      await yukleListe();
      if (ilkId !== null) {
        const r = await window.api["studyo:ac"](ilkId);
        if (r.kaynak) {
          setAktifId(r.id);
          setKapsamFirmaId(r.firmaId);
          setAd(r.ad);
          setTurKodu(r.turKodu || "FRM");
          setSurum(r.surum || 1);
          setAciklama(r.aciklama ?? "");
          setTasarim(tasarimBirlestir(r.tasarim));
          editor?.commands.setContent(r.kaynak as never, { emitUpdate: false });
          setBilinmeyen([]);
          setKirli(false);
          setIcerikDegisti(false);
        }
      }
      toast.success(`${HAZIR_SABLONLAR.length} hazır İK şablonu eklendi.`);
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setHazirYukleniyor(false);
    }
  }, [kapsamFirmaId, yukleListe, editor]);

  const turKoduSec = useCallback((kod: string) => {
    const mevcut = sablonlar.find((s) => s.studyo && (s.tur_kodu ?? "FRM") === kod);
    if (mevcut && !kirli) {
      void sablonAc(mevcut);
      return;
    }
    const tur = turBilgisi(kod);
    setTurKodu(kod);
    setTasarim((eski) => ({ ...eski, vurguRengi: tur.renk }));
    if (aktifId === null && !icerikDegisti) {
      const yeniAd = `${tur.etiket} Şablonu`;
      setAd(yeniAd);
      editor?.commands.setContent(turIcinBaslangicBelgesi(kod, yeniAd), { emitUpdate: false });
      setBilinmeyen([]);
      setKirli(false);
      return;
    }
    setKirli(true);
  }, [sablonlar, kirli, sablonAc, aktifId, icerikDegisti, editor]);

  const kaydet = useCallback(async (surumArtir = false) => {
    if (!editor || kaydediliyorRef.current) return;
    if (!ad.trim()) { toast.error("Şablon adı yazın."); return; }
    kaydediliyorRef.current = true;
    try {
      const tur = turBilgisi(turKodu);
      const r = await window.api["studyo:kaydet"]({
        id: aktifId ?? undefined,
        firmaId: kapsamFirmaId,
        ad: ad.trim(),
        tur: tur.belgeTuru,
        turKodu,
        aciklama: aciklama.trim() || null,
        kaynak: editor.getJSON(),
        sayfa: { kenarMm: tasarim.kenarMm, yazi: tasarim.yazi, boyutPt: tasarim.boyutPt },
        tasarim,
        surumArtir,
      });
      setAktifId(r.id);
      setSurum(r.surum);
      setBilinmeyen(r.bilinmeyen);
      setKirli(false);
      setIcerikDegisti(false);
      toast.success(surumArtir ? `Şablon v${r.surum} olarak kaydedildi.` : aktifId ? "Şablon güncellendi." : "Şablon kaydedildi.");
      await yukleListe();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      kaydediliyorRef.current = false;
    }
  }, [editor, ad, turKodu, aktifId, kapsamFirmaId, aciklama, tasarim, yukleListe]);

  const farkliKaydet = useCallback(async () => {
    if (!editor || kaydediliyorRef.current) return;
    kaydediliyorRef.current = true;
    try {
      const tur = turBilgisi(turKodu);
      const yeniAd = `${ad.trim() || tur.etiket} (Kopya)`.slice(0, 200);
      const r = await window.api["studyo:kaydet"]({
        firmaId: kapsamFirmaId,
        ad: yeniAd,
        tur: tur.belgeTuru,
        turKodu,
        aciklama: aciklama.trim() || null,
        kaynak: editor.getJSON(),
        sayfa: { kenarMm: tasarim.kenarMm, yazi: tasarim.yazi, boyutPt: tasarim.boyutPt },
        tasarim,
      });
      setAktifId(r.id);
      setAd(yeniAd);
      setSurum(r.surum);
      setBilinmeyen(r.bilinmeyen);
      setKirli(false);
      toast.success(`"${yeniAd}" olarak kaydedildi.`);
      await yukleListe();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      kaydediliyorRef.current = false;
    }
  }, [editor, turKodu, ad, kapsamFirmaId, aciklama, tasarim, yukleListe]);

  const kopyala = useCallback(async (id: number) => {
    try {
      const yeniId = await window.api["studyo:kopyala"](id);
      await yukleListe();
      toast.success("Şablon kopyalandı.");
      const r = await window.api["studyo:ac"](yeniId);
      if (r.kaynak) {
        setAktifId(r.id);
        setAd(r.ad);
        setTurKodu(r.turKodu || "FRM");
        setSurum(r.surum || 1);
        setKapsamFirmaId(r.firmaId);
        setTasarim(tasarimBirlestir(r.tasarim));
        editor?.commands.setContent(r.kaynak as never, { emitUpdate: false });
        setKirli(false);
      }
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }, [yukleListe, editor]);

  const silOnayla = async () => {
    if (!silinecek) return;
    try {
      await window.api["sablon:sil"](silinecek.id);
      toast.success(`"${silinecek.ad}" silindi.`);
      if (aktifId === silinecek.id) yeniSablon();
      setSilinecek(null);
      await yukleListe();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const tarifKaydet = useCallback(async (tarifAd: string) => {
    try {
      const id = await window.api["studyo:tarifKaydet"]({ ad: tarifAd, tasarim });
      await yukleTarifler();
      setTasarim((eski) => ({ ...eski, tarifId: `db-${id}` }));
      toast.success(`"${tarifAd}" tasarım tariflerine kaydedildi.`);
    } catch (e) {
      toast.error(hataMesaji(e));
      throw e;
    }
  }, [tasarim, yukleTarifler]);

  const tarifSil = useCallback(async (id: number) => {
    try {
      await window.api["studyo:tarifSil"](id);
      await yukleTarifler();
      toast.success("Tarif silindi.");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }, [yukleTarifler]);

  const blokEkle = useCallback((tip: string) => {
    if (!editor) return;
    editor.chain().focus().insertContentAt(editor.state.doc.content.size, blokUret(tip, ad)).run();
    setKirli(true);
    toast.success("Blok eklendi.");
  }, [editor, ad]);

  const alanEkle = useCallback((alanAd: string) => {
    editor?.chain().focus().insertContent({ type: "alan", attrs: { ad: alanAd } }).insertContent(" ").run();
  }, [editor]);

  const canliYenile = useCallback(() => {
    setCanliTik((n) => n + 1);
    if (editor?.view?.dom) {
      editor.view.dom.querySelectorAll<HTMLElement>(".alan-cip[data-alan]").forEach((el) => {
        el.dataset.ornek = studyoDegerBul(el.dataset.alan ?? "");
      });
    }
  }, [editor]);

  const kirliKoru = useCallback((islemFn: () => void) => {
    if (!kirli) { islemFn(); return; }
    setBekleyenGecis(() => islemFn);
  }, [kirli]);

  const belgeEditordeAc = useCallback(async (b: StudyoBelge, evrakNo?: string | null) => {
    setAktifBelge(b);
    setSeciliBelgeId(b.id);
    setAktifEvrakNo(evrakNo ?? null);
    if (b.sablonId) {
      const sb = sablonlar.find((x) => x.id === b.sablonId);
      if (sb) await sablonAc(sb);
    }
    setSekme("editor");
  }, [sablonlar, sablonAc]);

  const evrakA4Ac = useCallback(async (ev: EvrakKaydi) => {
    setAktifEvrakNo(ev.evrakNo);
    const b = ev.belgeId ? belgeler.find((x) => x.id === ev.belgeId) ?? null : null;
    if (b) {
      await belgeEditordeAc(b, ev.evrakNo);
      return;
    }
    setAktifBelge(null);
    if (ev.sablonId) {
      const sb = sablonlar.find((x) => x.id === ev.sablonId);
      if (sb) await sablonAc(sb);
    }
    setSekme("editor");
  }, [belgeler, sablonlar, belgeEditordeAc, sablonAc]);

  const firmaMarkaRenk = useMemo(() => {
    if (!kapsamFirmaId) return null;
    return markalar[kapsamFirmaId]?.renk ?? null;
  }, [kapsamFirmaId, markalar]);

  return (
    <div className="studyo-kapsayici flex h-full min-h-[34rem] w-full max-w-full min-w-0 flex-col overflow-hidden bg-background">
      {/* İç sekme çubuğu */}
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b bg-card px-2 py-1">
        {([
          ["envanter", "Envanter", FolderTree, belgeler.length || null, false],
          ["studyo", "Şablon Stüdyosu", LayoutTemplate, sablonlar.length || null, false],
          ["editor", "Pro A4 Editör", FileText, null, false],
          ["whiteboard", "Whiteboard", Network, semalar.length || null, false],
          ["kayit", "Kayıt Defteri", BookOpen, evraklar.length || null, false],
          ["kontrol", "İç Kontrol", ShieldCheck, icKontrol.ozet.hata || icKontrol.ozet.kontrol || null, icKontrol.ozet.hata > 0],
          ["marka", "Marka Kiti", Building2, null, false],
        ] as const).map(([id, et, Ikon, rozet, kirmizi]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSekme(id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
              sekme === id ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            <Ikon className="size-3.5" /> {et}
            {rozet !== null && (
              <span className={cn("rounded-full px-1.5 py-0 text-[10px] font-bold", kirmizi ? "bg-destructive text-white" : "bg-secondary text-muted-foreground")}>
                {rozet}
              </span>
            )}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPaletAcik(true)}
            className="inline-flex h-6 items-center gap-1.5 rounded-md border bg-secondary/70 px-2 text-[11px] text-muted-foreground hover:border-primary hover:text-foreground"
            title="Hızlı Arama (Ctrl+K)"
          >
            <Search className="size-3" /> Ara
            <kbd className="rounded bg-card px-1 font-mono text-[9px]">Ctrl+K</kbd>
          </button>
          <span className="hidden text-[11px] text-muted-foreground xl:inline">
            Kapsam: <b>{kapsamFirmaId ? firmalar.find((f) => f.id === kapsamFirmaId)?.kod ?? "Firma" : "Tüm firmalar (Genel)"}</b>
          </span>
        </div>
      </div>

      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
        {sekme === "envanter" && (
          <EnvanterSekmesi
            belgeler={belgeler}
            sablonlar={sablonlar}
            firmalar={firmalar}
            seciliBelgeId={seciliBelgeId}
            onSec={setSeciliBelgeId}
            onYenile={yukleBelgeler}
            onEditordeAc={(b) => kirliKoru(() => { void belgeEditordeAc(b); })}
            onWhiteboardaEkle={(b) => { setBekleyenWbBelge(b); setSekme("whiteboard"); }}
            onEvrakModalAc={(b) => setEvrakModal({ belge: b, sablonId: b.sablonId, baslik: b.ad })}
          />
        )}
        {sekme === "studyo" && (
          <SablonStudyosuSekmesi
            editor={editor}
            yazar={yazar}
            sablonlar={sablonlar}
            aktifId={aktifId}
            ad={ad}
            turKodu={turKodu}
            aciklama={aciklama}
            surum={surum}
            kapsamFirmaId={kapsamFirmaId}
            tasarim={tasarim}
            tarifler={tarifler}
            alanlar={alanlar}
            firmalar={firmalar}
            firmaGorunum={firmaGorunum}
            firmaMarkaRenk={firmaMarkaRenk}
            bilinmeyen={bilinmeyen}
            kirli={kirli}
            onOnizlemeDegis={setOnizlemeKip}
            onAdDegis={(v) => { setAd(v); setKirli(true); }}
            onAciklamaDegis={(v) => { setAciklama(v); setKirli(true); }}
            onTurKoduSec={turKoduSec}
            onKapsamDegis={(fid) => { setKapsamFirmaId(fid); setKirli(true); }}
            onTasarimDegis={tasarimDegistir}
            onSablonAc={(s) => kirliKoru(() => { void sablonAc(s); })}
            onHazirYukle={(h) => kirliKoru(() => hazirSablonYukle(h))}
            onHazirlariEkle={hazirlariVeritabaninaEkle}
            hazirYukleniyor={hazirYukleniyor}
            onTaslagiSifirla={() => kirliKoru(taslagiTureGoreSifirla)}
            onBosYeni={() => kirliKoru(() => bosSablon())}
            onYeni={() => kirliKoru(() => yeniSablon())}
            onKaydet={kaydet}
            onKopyala={(id) => new Promise<void>((res) => kirliKoru(() => { void kopyala(id).finally(res); }))}
            onSil={setSilinecek}
            onTarifKaydet={tarifKaydet}
            onTarifSil={tarifSil}
            onEditoreGec={() => setSekme("editor")}
            onBlokEkle={blokEkle}
            onAlanEkle={alanEkle}
            onMarkaYenile={yukleMarkalar}
            onMarkaSekmesineGit={() => setSekme("marka")}
          />
        )}
        {sekme === "editor" && (
          <ProA4EditorSekmesi
            editor={editor}
            yazar={yazar}
            sablonlar={sablonlar}
            aktifId={aktifId}
            ad={ad}
            turKodu={turKodu}
            surum={surum}
            tasarim={tasarim}
            alanlar={alanlar}
            firmaGorunum={firmaGorunum}
            kapsamFirmaId={kapsamFirmaId}
            kirli={kirli}
            aktifBelgeId={aktifBelge?.id ?? null}
            aktifBelgeKod={aktifBelge?.kod ?? null}
            aktifRevizyon={aktifBelge ? `Rev ${String(aktifBelge.revizyon).padStart(2, "0")}` : null}
            aktifEvrakNo={aktifEvrakNo}
            onEvrakModalAc={() => setEvrakModal({ belge: aktifBelge, sablonId: aktifId, baslik: aktifBelge?.ad ?? ad })}
            onEvrakYenile={() => void Promise.all([yukleEvraklar(), yukleBelgeler()])}
            onBosYeni={() => kirliKoru(() => bosSablon())}
            onSablonAc={(s) => kirliKoru(() => { setAktifBelge(null); setAktifEvrakNo(null); void sablonAc(s); })}
            onKaydet={kaydet}
            onFarkliKaydet={farkliKaydet}
            onStudyoyaDon={() => setSekme("studyo")}
            onBlokEkle={blokEkle}
            onAlanEkle={alanEkle}
            onCanliYenile={canliYenile}
            onOnizlemeDegis={setOnizlemeKip}
          />
        )}
        {sekme === "whiteboard" && (
          <WhiteboardSekmesi
            semalar={semalar}
            belgeler={belgeler}
            firmalar={firmalar}
            bekleyenBelge={bekleyenWbBelge}
            onBekleyenTuketildi={() => setBekleyenWbBelge(null)}
            onYenile={yukleSemalar}
            onBelgeAc={(kod) => {
              const b = belgeler.find((x) => x.kod === kod);
              if (b) kirliKoru(() => { void belgeEditordeAc(b); });
            }}
          />
        )}
        {sekme === "kayit" && (
          <KayitDefteriSekmesi
            kayitlar={evraklar}
            sonrakiOnizleme={sonrakiEvrakNo}
            firmalar={firmalar}
            belgeler={belgeler}
            sablonlar={sablonlar}
            onFiltreDegis={(f) => { setEvrakFiltre(f); void yukleEvraklar(f); }}
            onYeniEvrakAc={() => setEvrakModal({ belge: aktifBelge, sablonId: aktifId, baslik: aktifBelge?.ad ?? "" })}
            onEvrakA4Ac={(ev) => kirliKoru(() => { void evrakA4Ac(ev); })}
          />
        )}
        {sekme === "kontrol" && (
          <IcKontrolSekmesi
            rapor={icKontrol}
            onYenile={yukleBelgeler}
            onIncele={(bulgu) => {
              const b = belgeler.find((x) => x.id === bulgu.belgeId);
              if (b) {
                setSeciliBelgeId(b.id);
                setSekme("envanter");
              }
            }}
          />
        )}
        {sekme === "marka" && (
          <MarkaKitiSekmesi firmalar={firmalar} markalar={markalar} yazar={yazar} yenile={yukleMarkalar} />
        )}
      </div>

      <EvrakKayitDialog
        acik={evrakModal !== null}
        kapat={() => setEvrakModal(null)}
        firmalar={firmalar}
        belgeler={belgeler}
        sablonlar={sablonlar}
        varsayilanFirmaId={kapsamFirmaId ?? firma?.id ?? null}
        varsayilanBelge={evrakModal?.belge ?? null}
        varsayilanSablonId={evrakModal?.sablonId ?? null}
        varsayilanBaslik={evrakModal?.baslik ?? ""}
        onKaydedildi={async (evrakNo) => {
          setAktifEvrakNo(evrakNo);
          await Promise.all([yukleEvraklar(), yukleBelgeler()]);
        }}
      />

      <KomutPaleti
        acik={paletAcik}
        kapat={() => setPaletAcik(false)}
        belgeler={belgeler}
        sablonlar={sablonlar}
        semalar={semalar}
        onSekmeSec={setSekme}
        onBelgeSec={(b) => kirliKoru(() => { void belgeEditordeAc(b); })}
        onSablonSec={(s) => kirliKoru(() => { setAktifBelge(null); setAktifEvrakNo(null); void sablonAc(s); setSekme("studyo"); })}
        onBosSablon={yazar ? () => kirliKoru(() => { bosSablon(); setSekme("editor"); }) : undefined}
        onYeniEvrak={evrakYazar ? () => setEvrakModal({ belge: aktifBelge, sablonId: aktifId, baslik: aktifBelge?.ad ?? "" }) : undefined}
      />

      <Onay
        acik={silinecek !== null}
        kapat={() => setSilinecek(null)}
        baslik="Şablonu Sil"
        aciklama={<span><strong>{silinecek?.ad}</strong> (v{silinecek?.surum ?? 1}) şablonunu kalıcı olarak silmek istediğinize emin misiniz?</span>}
        onayMetni="Evet, Sil"
        onayla={() => silOnayla()}
      />

      <Onay
        acik={bekleyenGecis !== null}
        kapat={() => setBekleyenGecis(null)}
        baslik="Kaydedilmemiş Değişiklikler"
        aciklama="Şablondaki kaydedilmemiş değişiklikler kaybolacak. Devam etmek istediğinize emin misiniz?"
        onayMetni="Devam Et"
        onayla={() => { const fn = bekleyenGecis; setBekleyenGecis(null); fn?.(); }}
      />
    </div>
  );
}
