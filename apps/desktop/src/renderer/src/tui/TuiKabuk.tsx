/**
 * Terminal arayüzünün kabuğu: üst şerit, modül menüsü, ekran yığını, pencereler, ileti satırı ve F tuşu çubuğu.
 * Varsayılan tuşlar herkesin bildiği tuşlardır (oklar, Enter, Esc, Tab, F1–F10). Vim tuşları F10 > Seçenekler'den açılır;
 * açıkken hjkl, g/boşluk + harf ve / tuşları aynı işlevlere çevrilir.
 */
import "./tui.css";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PAKETLER, temaDegistir, useTema } from "@/lib/tema";
import { useCalisma } from "../calisma";
import { gorunenTuiMenu, modulBilgisi } from "../moduller";
import { useSaltOkunur, useUygulama } from "../uygulama";
import { arayuzDegistir, useVim, vimDegistir } from "./arayuz";
import { bugunTarih, donemMetni, eslesir } from "./bicimle";
import { gorunumDegistir, HAZIR, hazirUygula, SERITLER, useGorunum, YAZILAR } from "./gorunum";
import { useOlcu } from "./Olcu";
import { Pano } from "./Pano";
import { BilgiPenceresi, DonemPenceresi, FormPenceresi, OnayPenceresi, SecimPenceresi } from "./Pencereler";
import { EKRANLAR } from "./ekranlar";
import { klasikTuslar, vimTuslar } from "./yardimMetni";
import { enUst, imlecTusu, kaydir, yaziTusu, type Tus } from "./tuslar";
import { UstSerit } from "./UstSerit";
import type { Arac, Baglam, Ekran, Islem, Renk } from "./tipler";
import { OK_ESLEME, tustanModul } from "./vimTuslari";

interface Pencere { no: number; ciz: (bitti: (d: unknown) => void) => ReactNode; coz: (d: unknown) => void }

export function TuiKabuk({ aktif, git: modulGit, sayfa, alt }: { aktif: string; git: (m: string) => void; sayfa: ReactNode; alt: ReactNode }) {
  const { firma, firmalar, firmaSec } = useCalisma();
  const uyg = useUygulama();
  const salt = useSaltOkunur(aktif);
  const vim = useVim();
  const tema = useTema();
  const gorunum = useGorunum();
  const [donem, setDonem] = useState(() => ({ yil: Number(bugunTarih().slice(0, 4)), ay: Number(bugunTarih().slice(5, 7)) }));
  const [odak, setOdak] = useState<"menu" | "ekran">("menu");
  const [yigin, setYigin] = useState<{ no: number; ekran: Ekran }[]>([]);
  const [klasik, setKlasik] = useState(false);
  const [pencereler, setPencereler] = useState<Pencere[]>([]);
  const [ileti, setIleti] = useState<{ metin: string; renk?: Renk } | null>(null);
  const sayac = useRef(0);

  const kok = EKRANLAR[aktif];
  // Tek firma isteyen ekranda "Tüm firmalar" seçiliyken firma yalnız o ekran için sorulur; genel seçim değişmez
  const [ekranFirmaId, setEkranFirmaId] = useState<number | null>(null);
  // Modül değişince alt ekranlar kapanır
  useEffect(() => { setYigin([]); setKlasik(false); setEkranFirmaId(null); }, [aktif]);

  const git = useCallback((m: string) => { setYigin([]); setKlasik(false); modulGit(m); setOdak("ekran"); }, [modulGit]);
  const pencere = useCallback(<T,>(ciz: (bitti: (d: T) => void) => ReactNode): Promise<T> => new Promise<T>((coz) => {
    setPencereler((l) => [...l, { no: ++sayac.current, ciz: ciz as Pencere["ciz"], coz: coz as Pencere["coz"] }]);
  }), []);

  const arac = useMemo<Arac>(() => {
    const sec: Arac["sec"] = (baslik, secenekler, ilk, arama) => pencere((bitti) => <SecimPenceresi baslik={baslik} secenekler={secenekler} ilk={ilk} ilkArama={arama} bitti={bitti} />);
    return {
      sec,
      form: (baslik, alanlar, ilk, secenek) => pencere((bitti) => <FormPenceresi baslik={baslik} alanlar={alanlar} ilk={ilk} secenek={secenek} secimAc={sec} bitti={bitti} />),
      onay: (soru, s) => pencere((bitti) => <OnayPenceresi soru={soru} aciklama={s?.aciklama} tehlike={s?.tehlike} bitti={bitti} />),
      bilgi: (baslik, bolumler) => pencere<void>((bitti) => <BilgiPenceresi baslik={baslik} bolumler={bolumler} bitti={() => bitti()} />),
      ileti: (metin, renk) => setIleti({ metin, renk }),
      ac: (ekran) => { setYigin((y) => [...y, { no: ++sayac.current, ekran }]); setOdak("ekran"); },
      git,
      klasikAc: (m) => { git(m); setTimeout(() => setKlasik(true)); },
    };
  }, [pencere, git]);
  useEffect(() => { if (!ileti) return; const z = setTimeout(() => setIleti(null), 8000); return () => clearTimeout(z); }, [ileti]);

  const ekranFirma = !firma && ekranFirmaId !== null ? firmalar.find((f) => f.id === ekranFirmaId) ?? null : null;
  const b = useMemo<Baglam>(() => ({
    firma: firma ?? ekranFirma, firmaId: (firma ?? ekranFirma)?.id ?? null, firmalar, yil: donem.yil, ay: donem.ay, donem: donemMetni(donem.yil, donem.ay), bugun: bugunTarih(), salt, firmaSec,
    donemSec: (yil, ay) => setDonem({ yil, ay }), arac,
  }), [firma, ekranFirma, firmalar, donem, salt, firmaSec, arac]);

  const ustEkran = yigin[yigin.length - 1]?.ekran ?? kok;

  // ── Kabuk komutları ──
  const firmaPenceresi = async () => {
    const tek = ustEkran?.firma === "tek";
    const d = await arac.sec(tek && !firma ? "Bu ekran için firma seç" : "Firma seç", [{ deger: "", etiket: "Tüm firmalar" }, ...firmalar.map((f) => ({ deger: String(f.id), etiket: `${f.kod}  ${f.unvan}` }))], String(firma?.id ?? ekranFirmaId ?? ""));
    if (d === null) return;
    if (tek && !firma && d) setEkranFirmaId(Number(d));   // yalnız bu ekran için; genel seçim Tüm firmalar kalır
    else { setEkranFirmaId(null); firmaSec(d ? Number(d) : null); }
  };
  const donemPenceresi = async () => {
    const d = await pencere<{ yil: number; ay: number } | null>((bitti) => <DonemPenceresi yil={donem.yil} ay={donem.ay} aylik={ustEkran?.donem !== "yil"} bitti={bitti} />);
    if (d) setDonem(d);
  };
  /** Gezdikçe ekranda önizlenir; Esc eskisine döner. */
  const onizlemeli = async (baslik: string, secenekler: { deger: string; etiket: string }[], ilk: string | null, uygula: (d: string) => void, geriAl: () => void) => {
    const d = await pencere<string | null>((bitti) => <SecimPenceresi baslik={baslik} secenekler={secenekler} ilk={ilk} gez={uygula} bitti={bitti} />);
    if (d === null) geriAl(); else uygula(d);
  };
  const temaGeri = () => temaDegistir({ mod: tema.mod, renk: tema.renk, paket: tema.paket });
  const gorunumPenceresi = (tur: string) => {
    if (tur === "hazir") return onizlemeli("Hazır görünümler (oh-my-zsh)", HAZIR.map((h) => ({ deger: h.id, etiket: `${h.ad.padEnd(15)}${h.not}` })), HAZIR.find((h) => h.serit === gorunum.serit && h.yazi === gorunum.yazi && h.paket === tema.paket)?.id ?? null, hazirUygula, () => { gorunumDegistir(gorunum); temaGeri(); });
    if (tur === "yazi") return onizlemeli("Yazı tipi", YAZILAR.map((y) => ({ deger: y.id, etiket: y.ad })), gorunum.yazi, (d) => gorunumDegistir({ yazi: d as typeof gorunum.yazi }), () => gorunumDegistir(gorunum));
    if (tur === "serit") return onizlemeli("Üst şerit biçimi", SERITLER.map((y) => ({ deger: y.id, etiket: y.ad })), gorunum.serit, (d) => gorunumDegistir({ serit: d as typeof gorunum.serit }), () => gorunumDegistir(gorunum));
    return onizlemeli("Renk teması", PAKETLER.map((p) => ({ deger: p.id, etiket: `${p.ad}${p.koyu ? "" : "  (açık)"}` })), tema.paket, (d) => temaDegistir({ paket: d }), temaGeri);
  };
  const secenekPenceresi = async () => {
    const d = await arac.sec("Seçenekler", [
      { deger: "hazir", etiket: "Hazır görünümler (Powerlevel10k, Agnoster…)" },
      { deger: "tema", etiket: "Renk teması" },
      { deger: "yazi", etiket: `Yazı tipi: ${YAZILAR.find((y) => y.id === gorunum.yazi)!.ad}` },
      { deger: "serit", etiket: "Üst şerit biçimi" },
      { deger: "vim", etiket: `Vim tuşları: ${vim ? "AÇIK (kapat)" : "KAPALI (aç)"}` },
      { deger: "sayfa", etiket: klasik ? "Metin ekranına dön" : `"${modulBilgisi(aktif).baslik}" ekranını klasik görünümde aç` },
      { deger: "klasik", etiket: "Klasik arayüze geç (Ctrl Alt V)" },
    ]);
    if (d && ["hazir", "tema", "yazi", "serit"].includes(d)) await gorunumPenceresi(d);
    else if (d === "vim") { vimDegistir(!vim); arac.ileti(vim ? "Vim tuşları kapandı." : "Vim tuşları açıldı: hjkl, g + harf, / arama. F1 listeyi gösterir."); }
    else if (d === "sayfa") setKlasik(kok ? !klasik : true);
    else if (d === "klasik") arayuzDegistir("klasik");
  };
  const yardim = () => void arac.bilgi("Yardım", vim ? [...klasikTuslar, ...vimTuslar()] : klasikTuslar);

  // ── Menü ──
  const [menuRef, menuOlcu] = useOlcu();
  const [acikGrup, setAcikGrup] = useState<ReadonlySet<string>>(new Set());
  const [menuImlec, setMenuImlec] = useState(0);
  const [menuIlk, setMenuIlk] = useState(0);
  const [menuArama, setMenuArama] = useState("");
  const menu = useMemo(() => gorunenTuiMenu(), []);
  useEffect(() => { const g = menu.find((x) => x.moduller.includes(aktif)); if (g && !g.tek) setAcikGrup(new Set([g.baslik])); }, [aktif, menu]);
  const satirlar = useMemo(() => menu.flatMap((g) => {
    const uyan = g.moduller.map((id) => ({ id, ad: modulBilgisi(id).baslik })).filter((m) => eslesir([m.ad, g.baslik], menuArama));
    if (menuArama) return uyan.map((m) => ({ ...m, grup: null as string | null, ic: false }));
    if (g.tek) return uyan.map((m) => ({ ...m, grup: null as string | null, ic: false }));
    return [{ id: "", ad: g.baslik, grup: g.baslik as string | null, ic: false }, ...(acikGrup.has(g.baslik) ? uyan.map((m) => ({ ...m, grup: null as string | null, ic: true })) : [])];
  }), [menu, menuArama, acikGrup]);
  // Menü imlecinin gideceği satır: modül değişince modül, grup açılıp kapanınca o grup (satır numaraları kaydığı için ada göre)
  const menuHedef = useRef<string | null>(null);
  useEffect(() => { menuHedef.current = aktif; }, [aktif]);
  useEffect(() => {
    if (!menuHedef.current) return;
    const i = satirlar.findIndex((s) => (s.grup ? "g:" + s.grup : s.id) === menuHedef.current);
    if (i >= 0) { menuHedef.current = null; setMenuImlec(i); }
  }, [aktif, satirlar]);
  const mi = Math.min(menuImlec, Math.max(0, satirlar.length - 1));
  const mb = kaydir(menuIlk, mi, menuOlcu.boy, satirlar.length);
  useEffect(() => setMenuIlk(mb), [mb]);
  const menuAc = (i: number) => {
    const s = satirlar[i];
    if (!s) return;
    if (s.grup) { menuHedef.current = "g:" + s.grup; setAcikGrup((o) => (o.has(s.grup!) ? new Set() : new Set([s.grup!]))); }
    else { setMenuArama(""); git(s.id); }
  };
  const menuTus = (t: Tus): boolean => {
    if (t.ctrl) return false;
    const s = satirlar[mi];
    const y = imlecTusu(t, mi, satirlar.length, menuOlcu.boy);
    if (y !== null) { setMenuImlec(y); return true; }
    switch (t.key) {
      case "Enter": menuAc(mi); return true;
      case "ArrowRight": if (s?.grup) { if (!acikGrup.has(s.grup)) menuAc(mi); else setMenuImlec(mi + 1); } else if (s?.id === aktif) setOdak("ekran"); else menuAc(mi); return true;
      case "ArrowLeft": if (s?.ic) { for (let i = mi; i >= 0; i--) if (satirlar[i]!.grup) { setMenuImlec(i); break; } } else if (s?.grup && acikGrup.has(s.grup)) menuAc(mi); return true;
      case "Tab": setOdak("ekran"); return true;
      case "Escape": if (menuArama) setMenuArama(""); else setOdak("ekran"); return true;
      case "Backspace": setMenuArama(menuArama.slice(0, -1)); return true;
    }
    if (yaziTusu(t) && (t.key !== " " || menuArama)) { setMenuArama(menuArama + t.key); setMenuImlec(0); return true; }
    return false;
  };

  // ── Klavye ──
  const vimOnek = useRef<"" | "g" | " ">("");
  /** Vim tuşunu bilinen tuşa çevirir; null = tuş burada kullanıldı. */
  const vimCevir = (t: Tus): Tus | null => {
    if (t.ctrl) {
      const k = t.key.toLowerCase();
      return k === "d" ? { ...t, ctrl: false, key: "PageDown" } : k === "u" ? { ...t, ctrl: false, key: "PageUp" } : t;
    }
    if (vimOnek.current) {
      const onek = vimOnek.current;
      vimOnek.current = "";
      setIleti(null);
      if (t.key === "g" && onek === "g") return { ...t, key: "Home" };
      if (t.key === "t" && onek === "g" || t.key === "T" && onek === "g") return { key: t.key === "t" ? "ArrowRight" : "ArrowLeft", ctrl: true, shift: false };
      const m = tustanModul(t.key);
      if (m && menu.some((g) => g.moduller.includes(m))) git(m);
      else if (t.key !== "Escape") arac.ileti(`"${t.key}" tuşuna bağlı modül yok. F1 listeyi gösterir.`, "uyari");
      return null;
    }
    if (t.key === "g" || t.key === " ") { vimOnek.current = t.key; arac.ileti(`${t.key === "g" ? "g" : "boşluk"} + harf: modül aç (F1 liste)`, "vurgu"); return null; }
    if (OK_ESLEME[t.key]) return { ...t, key: OK_ESLEME[t.key]! };
    if (t.key === "G") return { ...t, shift: false, key: "End" };
    if (t.key === "/") return { ...t, key: "F3" };
    if (t.key === "?") return { ...t, key: "F1" };
    if (t.key === "i" || t.key === "e") return { ...t, key: "F4" };
    if (t.key === "o") return { ...t, key: "F8" };
    if (t.key === "x") return { ...t, key: "Delete" };
    if (t.key === "v") return { ...t, key: "MarkRow" };
    if (t.key === "H") { setOdak("menu"); return null; }
    if (t.key === "L") { setOdak("ekran"); return null; }
    if (t.key === ":") { setOdak("menu"); setMenuArama(""); arac.ileti("Modül adını yazın, Enter açar.", "vurgu"); vimYazi.current = true; return null; }
    return t;
  };
  /** Arama satırına yazılırken vim tuşları harf olarak kalır. */
  const vimYazi = useRef(false);

  const tus = (t: Tus): boolean => {
    const ust = enUst();
    if (ust?.pencere) return ust.isle.current(t);
    if (vim && !(odak === "ekran" && document.activeElement instanceof HTMLInputElement)) {
      if (vimYazi.current) { if (["Escape", "Enter"].includes(t.key)) vimYazi.current = false; } else {
        const c = vimCevir(t);
        if (!c) return true;
        t = c.key === "MarkRow" ? { ...c, key: " " } : c;
        if (t.key === "F3") vimYazi.current = true;
      }
    }
    switch (t.key) {
      case "F1": yardim(); return true;
      case "F6": void firmaPenceresi(); return true;
      case "F7": void donemPenceresi(); return true;
      case "F9": setOdak(odak === "menu" ? "ekran" : "menu"); return true;
      case "F10": void secenekPenceresi(); return true;
    }
    if (odak === "menu") return menuTus(t);
    if (!kok || klasik) {
      if (t.key === "Enter" && !klasik) { setKlasik(true); return true; }
      if (t.key === "Escape" || t.key === "ArrowLeft") { setOdak("menu"); return true; }
      return false;
    }
    if (ustEkran?.firma === "tek" && !firma && t.key === "Enter") { void firmaPenceresi(); return true; }
    if (ust?.isle.current(t)) return true;
    if (t.key === "ArrowLeft" || t.key === "Tab") { setOdak("menu"); return true; }
    return /^F\d$/.test(t.key);
  };
  const tusRef = useRef(tus);
  useEffect(() => { tusRef.current = tus; });
  const klasikRef = useRef(klasik);
  useEffect(() => { klasikRef.current = klasik && odak === "ekran"; });
  useEffect(() => {
    const dinle = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || ["Shift", "Control", "Alt", "AltGraph", "CapsLock"].includes(e.key)) return;
      const altGr = e.ctrlKey && e.altKey;
      if (e.altKey && !altGr) return;
      // Ctrl Alt V (klasik ↔ terminal) App.tsx'e kalır
      if (altGr && (e.key.length > 1 || e.code === "KeyV")) return;
      const h = e.target as HTMLElement | null;
      // Eski terminal paneli açıkken yazı ona gider
      if (h?.closest?.("[data-terminal-panel]")) return;
      // Dosya kaynağı menüsü (web/DosyaKaynagi.tsx) açıkken tuşlar onundur
      if (document.querySelector("[data-dosya-kaynagi]")) return;
      // Klasik görünümdeyken yalnız kabuğun kendi tuşları alınır
      if (klasikRef.current && !enUst()?.pencere && !["F1", "F6", "F9", "F10"].includes(e.key)) return;
      if (tusRef.current({ key: e.key, ctrl: e.ctrlKey && !altGr, shift: e.shiftKey })) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener("keydown", dinle, true);
    return () => window.removeEventListener("keydown", dinle, true);
  }, []);
  const bas = (key: string) => { tusRef.current({ key, ctrl: false, shift: false }); };

  const [saat, setSaat] = useState("");
  useEffect(() => { const y = () => setSaat(new Date().toLocaleTimeString("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" })); y(); const z = setInterval(y, 10_000); return () => clearInterval(z); }, []);

  const oturum = (window as unknown as { __oturum?: { ad: string } }).__oturum;
  const genel: Islem[] = [{ ad: `Klasik görünümde aç: ${modulBilgisi(aktif).baslik}`, calis: () => setKlasik(true) }];
  const geri = () => { if (yigin.length) setYigin((y) => y.slice(0, -1)); else setOdak("menu"); };
  const katmanlar = kok ? [{ no: 0, ekran: kok }, ...yigin] : [];
  const pencerede = pencereler.length > 0;

  return (
    <div className="tui" style={{ "--tui-yazi": YAZILAR.find((y) => y.id === gorunum.yazi)!.css } as CSSProperties}>
      <UstSerit serit={gorunum.serit} b={{ firma: firma ? `${firma.kod} ${firma.unvan}` : "Tüm firmalar", donem: `${String(donem.ay).padStart(2, "0")}.${donem.yil}`, yol: [modulBilgisi(aktif).baslik, ...yigin.map((y) => y.ekran.baslik)].join(" › "),
        kullanici: `${oturum?.ad ?? uyg.kullanici}${vim ? "  VIM" : ""}`, saat, firmaAc: () => void firmaPenceresi(), donemAc: () => void donemPenceresi() }} />
      <div className="tui-orta">
        <nav className="tui-kutu tui-menu" data-odak={odak === "menu" && !pencerede} aria-label="Modüller" onMouseDown={() => setOdak("menu")}>
          <div className="tui-baslik">Menü</div>
          <div ref={menuRef} className="tui-govde" onWheel={(e) => setMenuImlec(Math.max(0, Math.min(satirlar.length - 1, mi + Math.sign(e.deltaY) * 2)))}>
            {satirlar.slice(mb, mb + menuOlcu.boy).map((s, j) => (
              <div key={s.id || "g:" + s.grup} className={`tui-satir tui-veri${s.grup ? " tui-grup" : ""}`} data-acik={s.id === aktif || undefined} data-imlec={mb + j === mi && odak === "menu" ? "1" : undefined}
                onClick={() => { setMenuImlec(mb + j); menuAc(mb + j); }}>
                {s.grup ? ` ${acikGrup.has(s.grup) ? "-" : "+"} ${s.ad}` : s.ic ? `   ${s.id === aktif ? ">" : " "} ${s.ad}` : ` ${s.id === aktif ? ">" : " "} ${s.ad}`}
              </div>
            ))}
            {!satirlar.length && <div className="tui-satir" data-renk="soluk">  Eşleşen modül yok</div>}
          </div>
          <div className="tui-altbilgi">{menuArama ? <span data-renk="vurgu">{` Ara: ${menuArama}█ `}</span> : <span>{" harf yaz: ara "}</span>}</div>
        </nav>
        <main className="tui-ekranlar">
          {klasik ? <div className="tui-klasik" onMouseDown={() => setOdak("ekran")}>{sayfa}</div>
            : kok ? katmanlar.map((k, i) => (
              <Pano key={`${aktif}:${k.no}`} ekran={k.ekran} b={b} odakta={odak === "ekran" && !pencerede && i === katmanlar.length - 1} gorunur={i === katmanlar.length - 1}
                geri={geri} odakAl={() => setOdak("ekran")} genelIslemler={genel} />
            )) : (
              <section className="tui-kutu" style={{ flex: 1 }} data-odak={odak === "ekran" && !pencerede} onMouseDown={() => setOdak("ekran")}>
                <h1 className="tui-baslik">{modulBilgisi(aktif).baslik}</h1>
                <div className="tui-bilgi">{"Bu modülün metin ekranı henüz yok.\n\nEnter: klasik görünümünü burada aç\nEsc: menüye dön"}</div>
              </section>
            )}
        </main>
      </div>
      {alt}
      <div className="tui-ileti" role="status" data-renk={ileti?.renk}><b data-renk="iyi">{`${SERITLER.find((x) => x.id === gorunum.serit)!.imge} `}</b>{ileti?.metin ?? ipucu(odak, klasik)}</div>
      <footer className="tui-ftus">
        {([["F1", "Yardım"], ["F2", "İşlemler"], ["F3", "Ara"], ["F4", "Düzenle"], ["F5", "Yenile"], ["F6", "Firma"], ["F7", "Dönem"], ["F8", "Yeni"], ["F9", odak === "menu" ? "Ekran" : "Menü"], ["F10", "Seçenek"]] as const).map(([t, ad]) => (
          <span key={t} role="button" data-kapali={(odak === "menu" && ["F2", "F3", "F4", "F5", "F8"].includes(t)) || undefined}
            onClick={() => { if (["F2", "F3", "F4", "F5", "F8"].includes(t)) setOdak("ekran"); setTimeout(() => bas(t)); }}><b>{t}</b>{` ${ad}`}</span>
        ))}
      </footer>
      {pencereler.map((p) => (
        <div key={p.no}>{p.ciz((d) => { setPencereler((l) => l.filter((x) => x.no !== p.no)); p.coz(d); })}</div>
      ))}
    </div>
  );
}

const ipucu = (odak: "menu" | "ekran", klasik: boolean): string =>
  klasik ? "Klasik görünüm: F10 > Metin ekranına dön, F9 menü"
  : odak === "menu" ? "↑↓ gez   Enter aç   → ekrana geç   harf yaz: modül ara"
  : "↑↓←→ gez   Enter aç/düzenle   Boşluk işaretle   F2 işlemler   harf yaz: ara   Esc geri";

