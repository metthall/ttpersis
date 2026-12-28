/** Terminal pencereleri: form, seçim listesi, onay, bilgi ve dönem seçici. Hepsi klavyeyle, fareyle de kullanılabilir. */
import { useEffect, useMemo, useRef, useState } from "react";
import { hataMesaji } from "@/lib/bicim";
import { AY_ADI } from "@/lib/donem";
import { alanMetni, eslesir, formCoz, secenekleri } from "./bicimle";
import { Bolumler } from "./Pano";
import { SATIR } from "./Olcu";
import { imlecTusu, kaydir, useTus, yaziTusu, type TusIsleyici } from "./tuslar";
import type { Alan, Bolum, FormDegeri, FormSecenegi, Secenek } from "./tipler";

function Kutu({ baslik, en, alt, tus, children }: { baslik: string; en: number; alt: string; tus: TusIsleyici; children: React.ReactNode }) {
  useTus(tus, true);
  return (
    <div className="tui-perde">
      <div role="dialog" aria-modal="true" aria-label={baslik} className="tui-kutu tui-pencere" data-odak="true" style={{ width: `min(${en}ch, 96vw)` }}>
        <h2 className="tui-baslik">{baslik}</h2>
        {children}
        <div className="tui-altbilgi"><span>{` ${alt} `}</span></div>
      </div>
    </div>
  );
}

export function SecimPenceresi({ baslik, secenekler, ilk, ilkArama = "", gez, bitti }: { baslik: string; secenekler: readonly Secenek[]; ilk?: string | null; ilkArama?: string; gez?: (d: string) => void; bitti: (d: string | null) => void }) {
  const [arama, setArama] = useState(ilkArama);
  const gor = useMemo(() => secenekler.filter((s) => eslesir([s.etiket], arama)), [secenekler, arama]);
  const [imlec, setImlec] = useState(() => (ilkArama ? 0 : Math.max(0, secenekler.findIndex((s) => s.deger === ilk))));
  const [ilkSatir, setIlkSatir] = useState(0);
  const boy = Math.max(3, Math.min(secenekler.length, 18, Math.floor(window.innerHeight / SATIR) - 8));
  const sec = Math.min(imlec, Math.max(0, gor.length - 1));
  const bas = kaydir(ilkSatir, sec, boy, gor.length);
  useEffect(() => setIlkSatir(bas), [bas]);
  const uzerinde = gor[sec]?.deger;
  // İlk açılıştaki satır zaten geçerli olandır; yalnız gezinince önizlenir
  const gezilen = useRef(uzerinde);
  useEffect(() => { if (uzerinde !== undefined && uzerinde !== gezilen.current) { gezilen.current = uzerinde; gez?.(uzerinde); } }, [uzerinde, gez]);
  return (
    <Kutu baslik={baslik} en={Math.max(44, Math.min(92, ...[Math.max(baslik.length, ...secenekler.map((s) => s.etiket.length)) + 8]))}
      alt={arama ? `Ara: ${arama}█  ${gor.length} kayıt` : "↑↓ seç   Enter tamam   Esc vazgeç   harf yaz: ara"}
      tus={(t) => {
        const y = imlecTusu(t, sec, gor.length, boy);
        if (y !== null) setImlec(y);
        else if (t.key === "Enter") { if (gor[sec]) bitti(gor[sec].deger); }
        else if (t.key === "Escape") { if (arama) setArama(""); else bitti(null); }
        else if (t.key === "Backspace") setArama(arama.slice(0, -1));
        else if (yaziTusu(t)) { setArama(arama + t.key); setImlec(0); }
        return true;
      }}>
      <div style={{ height: boy * SATIR }} role="listbox" onWheel={(e) => setImlec(Math.max(0, Math.min(gor.length - 1, sec + Math.sign(e.deltaY) * 3)))}>
        {gor.slice(bas, bas + boy).map((s, j) => (
          <div key={s.deger} role="option" aria-selected={bas + j === sec} className="tui-satir tui-veri" data-imlec={bas + j === sec ? "1" : undefined}
            onMouseMove={() => setImlec(bas + j)} onClick={() => bitti(s.deger)}>{` ${s.etiket}`}</div>
        ))}
        {!gor.length && <div className="tui-satir" data-renk="soluk"> Eşleşen yok</div>}
      </div>
    </Kutu>
  );
}

export function OnayPenceresi({ soru, aciklama, tehlike, bitti }: { soru: string; aciklama?: string; tehlike?: boolean; bitti: (e: boolean) => void }) {
  // Geri alınamayan işlemde imleç "Hayır"da başlar
  const [evet, setEvet] = useState(!tehlike);
  return (
    <Kutu baslik="Onay" en={64} alt="←→ seç   Enter tamam   E evet   H / Esc hayır"
      tus={(t) => {
        const k = t.key.toLocaleLowerCase("tr");
        if (["arrowleft", "arrowright", "tab"].includes(t.key.toLowerCase())) setEvet(!evet);
        else if (k === "e") bitti(true);
        else if (k === "h" || t.key === "Escape") bitti(false);
        else if (t.key === "Enter") bitti(evet);
        return true;
      }}>
      <div className="tui-metin" data-renk={tehlike ? "hata" : undefined}>{soru}</div>
      {aciklama && <div className="tui-metin" data-renk="soluk">{aciklama}</div>}
      <div className="tui-dugmeler">
        <span role="button" data-secili={evet} onClick={() => bitti(true)}>{" Evet "}</span>
        <span role="button" data-secili={!evet} onClick={() => bitti(false)}>{" Hayır "}</span>
      </div>
    </Kutu>
  );
}

export function BilgiPenceresi({ baslik, bolumler, bitti }: { baslik: string; bolumler: Bolum[]; bitti: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const kay = (n: number) => { ref.current!.scrollTop += n * SATIR; };
  return (
    <Kutu baslik={baslik} en={96} alt="↑↓ kaydır   Esc kapat"
      tus={(t) => {
        const n = { ArrowUp: -1, ArrowDown: 1, PageUp: -15, PageDown: 15, " ": 15, Home: -9999, End: 9999 }[t.key];
        if (n) kay(n);
        else if (["Escape", "Enter", "F1", "F10"].includes(t.key)) bitti();
        return true;
      }}>
      <div ref={ref} className="tui-kaydir tui-bilgi-govde"><Bolumler l={bolumler} /></div>
    </Kutu>
  );
}

export function DonemPenceresi({ yil, ay, aylik, bitti }: { yil: number; ay: number; aylik: boolean; bitti: (d: { yil: number; ay: number } | null) => void }) {
  const [y, setY] = useState(yil);
  const [a, setA] = useState(ay);
  return (
    <Kutu baslik="Dönem" en={50} alt={aylik ? "PgUp/PgDn yıl   oklar ay   Enter tamam   Esc" : "PgUp/PgDn yıl   Enter tamam   Esc"}
      tus={(t) => {
        const adim = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[t.key];
        if (adim && aylik) { const n = a + adim; if (n < 1) { setY(y - 1); setA(n + 12); } else if (n > 12) { setY(y + 1); setA(n - 12); } else setA(n); }
        else if (t.key === "PageUp" || (adim ?? 0) < 0) setY(y - 1);
        else if (t.key === "PageDown" || (adim ?? 0) > 0) setY(y + 1);
        else if (t.key === "Enter") bitti({ yil: y, ay: a });
        else if (t.key === "Escape") bitti(null);
        return true;
      }}>
      <div className="tui-donem">
        <div className="tui-yil"><span role="button" onClick={() => setY(y - 1)}>{"◄ "}</span><b>{y}</b><span role="button" onClick={() => setY(y + 1)}>{" ►"}</span></div>
        {aylik && <div className="tui-aylar">{AY_ADI.map((ad, i) => <span key={ad} role="button" data-secili={i + 1 === a} onClick={() => bitti({ yil: y, ay: i + 1 })}>{ad}</span>)}</div>}
      </div>
    </Kutu>
  );
}

export function FormPenceresi({ baslik, alanlar, ilk, secenek, secimAc, bitti }: {
  baslik: string; alanlar: Alan[]; ilk: FormDegeri; secenek?: FormSecenegi;
  secimAc: (baslik: string, s: readonly Secenek[], ilk: string, arama?: string) => Promise<string | null>; bitti: (d: FormDegeri | null) => void;
}) {
  const [ham, setHamDurum] = useState<FormDegeri>(() => Object.fromEntries(alanlar.map((a) => [a.ad, alanMetni(a, ilk[a.ad] ?? "")])));
  // Kaydet, süren bağlı alan hesabını (ör. izin günü) bekleyip en son değerleri okur
  const son = useRef(ham);
  const setHam = (y: FormDegeri) => { son.current = y; setHamDurum(y); };
  const bekleyen = useRef<Promise<void>>(Promise.resolve());
  const [imlec, setImlec] = useState(() => Math.max(0, alanlar.findIndex((a) => !a.salt)));
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const govde = useRef<HTMLDivElement>(null);
  const kaydetSira = alanlar.length;
  const alan = alanlar[imlec];
  const etiketEn = Math.min(34, Math.max(...alanlar.map((a) => a.etiket.length)) + 2);
  const degisti = () => alanlar.some((a) => (ham[a.ad] ?? "") !== alanMetni(a, ilk[a.ad] ?? ""));

  useEffect(() => {
    const e = govde.current?.querySelector<HTMLElement>(`[data-alan="${imlec}"]`);
    e?.scrollIntoView({ block: "nearest" });
    const g = e?.querySelector<HTMLInputElement>("input,textarea");
    if (g) { g.focus(); if (g instanceof HTMLInputElement) g.select(); } else (document.activeElement as HTMLElement | null)?.blur();
  }, [imlec]);

  const degis = (a: Alan, metin: string) => { setHam({ ...son.current, [a.ad]: metin }); setHata(null); };
  /** Alandan çıkınca bağlı alanlar doldurulur (ör. bitiş tarihi, gün sayısı). */
  const bagli = useRef<FormDegeri>({});
  const bagliHesapla = async (a: Alan | undefined) => {
    const deger = son.current;
    // Değeri değişmeyen alandan geçmek bağlı alanları ezmez
    if (!a?.degisince || (bagli.current[a.ad] ?? alanMetni(a, ilk[a.ad] ?? "")) === (deger[a.ad] ?? "")) return;
    bagli.current[a.ad] = deger[a.ad] ?? "";
    const c = formCoz([{ ...a, zorunlu: false }], deger);
    if ("hata" in c) return;
    const tumu = Object.fromEntries(alanlar.map((x) => { const s = formCoz([{ ...x, zorunlu: false, denetle: undefined }], deger); return [x.ad, "deger" in s ? s.deger[x.ad]! : ""]; }));
    const y = await Promise.resolve(a.degisince(c.deger[a.ad]!, tumu)).catch(() => undefined);
    if (y) setHam({ ...son.current, ...Object.fromEntries(Object.entries(y).map(([k, v]) => [k, alanMetni(alanlar.find((x) => x.ad === k)!, v ?? "")])) });
  };
  const bagliDoldur = (a: Alan | undefined) => { bekleyen.current = bekleyen.current.then(() => bagliHesapla(a)); return bekleyen.current; };
  const git = (n: number) => { void bagliDoldur(alan); setImlec(Math.max(0, Math.min(kaydetSira + 1, n))); };
  const kaydet = async () => {
    if (mesgul) return;
    setMesgul(true);
    await bagliDoldur(alan);
    const c = formCoz(alanlar, son.current);
    if ("hata" in c) { setMesgul(false); setHata(c.hata); setImlec(alanlar.findIndex((a) => a.ad === c.alan)); return; }
    try { await secenek?.kaydet?.(c.deger); bitti(c.deger); } catch (e) { setHata(hataMesaji(e)); setMesgul(false); }
  };
  const secimler = (a: Alan): Secenek[] => [...(a.bosOlur ? [{ deger: "", etiket: "(boş)" }] : []), ...secenekleri(a.secenekler)];
  const secimYaz = (a: Alan, deger: string) => { setHam({ ...son.current, [a.ad]: deger }); setHata(null); void bagliDoldur(a); };
  const listeAc = async (a: Alan, arama?: string) => {
    const d = await secimAc(a.etiket, secimler(a), ham[a.ad] ?? "", arama);
    if (d !== null) { secimYaz(a, d); setImlec((n) => Math.min(kaydetSira, n + 1)); }
  };
  const kapat = async () => { if (!degisti() || await secimAc("Değişiklikler kaydedilmedi", [{ deger: "don", etiket: "Forma dön" }, { deger: "cik", etiket: "Kaydetmeden çık" }], "don") === "cik") bitti(null); };

  return (
    <Kutu baslik={baslik} en={84} alt={mesgul ? "Kaydediliyor…" : alan && !alan.salt && alan.t === "secim" ? "←→ değiştir   Enter liste   F10 kaydet   Esc vazgeç" : alan?.t === "evet" ? "Boşluk değiştir   F10 kaydet   Esc vazgeç" : "↑↓ Tab alan   Enter sonraki   F10 kaydet   Esc vazgeç"}
      tus={(t) => {
        if (mesgul) return true;
        if (t.key === "F10" || (t.ctrl && (t.key === "Enter" || t.key.toLowerCase() === "s"))) { void kaydet(); return true; }
        if (t.key === "Escape") { void kapat(); return true; }
        if (t.key === "Tab") { git(imlec + (t.shift ? -1 : 1)); return true; }
        if (alan?.t === "uzun" && document.activeElement instanceof HTMLTextAreaElement && ["Enter", "ArrowUp", "ArrowDown"].includes(t.key)) return false;
        if (t.key === "ArrowUp" || t.key === "ArrowDown") { git(imlec + (t.key === "ArrowUp" ? -1 : 1)); return true; }
        if (t.key === "PageDown") { git(imlec + 10); return true; }
        if (t.key === "PageUp") { git(imlec - 10); return true; }
        if (imlec >= kaydetSira) {
          if (t.key === "ArrowLeft") setImlec(kaydetSira);
          else if (t.key === "ArrowRight") setImlec(kaydetSira + 1);
          else if (t.key === "Enter" || t.key === " ") { if (imlec === kaydetSira) void kaydet(); else void kapat(); }
          return true;
        }
        if (alan!.salt) { if (t.key === "Enter") git(imlec + 1); return true; }
        if (alan!.t === "secim") {
          const l = secimler(alan!);
          if (t.key === "Enter" || t.key === "F4" || yaziTusu(t)) { void listeAc(alan!, t.key !== " " && yaziTusu(t) ? t.key : undefined); return true; }
          if (t.key === "ArrowLeft" || t.key === "ArrowRight") {
            const i = l.findIndex((x) => x.deger === (ham[alan!.ad] ?? ""));
            const y = l[(i + (t.key === "ArrowRight" ? 1 : -1) + l.length) % l.length];
            if (y) secimYaz(alan!, y.deger);
          }
          return true;
        }
        if (alan!.t === "evet") {
          if (t.key === "Enter") git(imlec + 1);
          else if ([" ", "ArrowLeft", "ArrowRight"].includes(t.key)) secimYaz(alan!, ham[alan!.ad] === "1" ? "0" : "1");
          else if (/^[eh]$/i.test(t.key)) secimYaz(alan!, t.key.toLowerCase() === "e" ? "1" : "0");
          return true;
        }
        if (t.key === "Enter") { git(imlec + 1); return true; }
        return false;
      }}>
      {secenek?.aciklama && <div className="tui-metin" data-renk="soluk">{secenek.aciklama}</div>}
      <div ref={govde} className="tui-kaydir tui-form">
        {alanlar.map((a, i) => {
          const deger = ham[a.ad] ?? "";
          const im = i === imlec;
          return (
            <div key={a.ad}>
              {a.bolum && <div className="tui-ara">{a.bolum}</div>}
              <div className="tui-alan" data-alan={i} data-secili={im} data-salt={a.salt || undefined} onMouseDown={() => { if (i !== imlec) git(i); }}>
                <label style={{ width: `${etiketEn}ch` }}>{a.etiket}{a.zorunlu ? "*" : ""}</label>
                {a.salt ? <b>{a.t === "secim" ? secimler(a).find((x) => x.deger === deger)?.etiket ?? deger : deger}</b>
                  : a.t === "secim" ? <b onClick={() => { if (im) void listeAc(a); }}>{im ? "◄ " : "  "}{secimler(a).find((x) => x.deger === deger)?.etiket ?? (deger || "seçin")}{im ? " ►" : ""}</b>
                  : a.t === "evet" ? <b onClick={() => secimYaz(a, deger === "1" ? "0" : "1")}>{deger === "1" ? "[x] evet" : "[ ] hayır"}</b>
                  : a.t === "uzun" ? <textarea aria-label={a.etiket} rows={8} spellCheck={false} value={deger} onChange={(e) => degis(a, e.target.value)} />
                  : <input aria-label={a.etiket} spellCheck={false} autoComplete="off" value={deger} onChange={(e) => degis(a, e.target.value)}
                      placeholder={im ? { tarih: "GG.AA.YYYY", ay: "AA.YYYY", kurus: "0,00" }[a.t as string] : undefined} />}
                {im && a.ipucu && <i>{a.ipucu}</i>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="tui-satir" data-renk="hata" role="alert">{hata ? ` ${hata}` : " "}</div>
      <div className="tui-dugmeler">
        <span role="button" data-secili={imlec === kaydetSira} onClick={() => void kaydet()}>{` ${secenek?.dugme ?? "Kaydet"} `}</span>
        <span role="button" data-secili={imlec === kaydetSira + 1} onClick={() => void kapat()}>{" Vazgeç "}</span>
      </div>
    </Kutu>
  );
}
