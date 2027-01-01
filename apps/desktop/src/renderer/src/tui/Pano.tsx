/**
 * Bir ekran tanımını (tipler.ts) metin tablosu olarak çizer: tam satır imleci, sütun imleci, yazarak arama, işaretleme,
 * yerinde düzenleme, alt toplam ve ayrıntı bölmesi. Yalnız ekrana sığan satırlar çizilir.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hataMesaji } from "@/lib/bicim";
import { useVeriTazele } from "@/lib/tazele";
import { eslesir, genislikler, gorunenKolonlar, hucreMetni, kaymaAyarla, sagaYasli, sayiMetni } from "./bicimle";
import { SATIR, useOlcu } from "./Olcu";
import { imlecTusu, kaydir, useTus, yaziTusu, type Tus } from "./tuslar";
import type { Baglam, Bolum, Ekran, Islem, Kolon, Sekme, Yukleme } from "./tipler";

const AYRINTI_EN = 46;
const AYRINTI_ESIK = 132;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type R = any;

export function Pano({ ekran, b, odakta, gorunur, geri, odakAl, genelIslemler }: {
  ekran: Ekran; b: Baglam; odakta: boolean; gorunur: boolean; geri: () => void; odakAl: () => void; genelIslemler: Islem[];
}) {
  const [no, setNo] = useState(0);
  const [veri, setVeri] = useState<Yukleme<R> | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [imlec, setImlec] = useState(0);
  const [ilk, setIlk] = useState(0);
  const [kolon, setKolon] = useState(0);
  const [kayma, setKayma] = useState(0);
  const [arama, setArama] = useState("");
  const [aramaAcik, setAramaAcik] = useState(false);
  const [isaret, setIsaret] = useState<ReadonlySet<string>>(new Set());
  const [sira, setSira] = useState<{ b: string; ters: boolean } | null>(null);
  const [bolme, setBolme] = useState<"tablo" | "sekme" | "ayrinti">("tablo");
  const [duzen, setDuzen] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const [disRef, dis] = useOlcu();
  const [govdeRef, govde] = useOlcu();
  const ayrintiRef = useRef<HTMLDivElement>(null);

  const s = ekran.sekmeler[no]! as Sekme<R>;
  const firmaEksik = ekran.firma === "tek" && !b.firmaId;

  // ── Veri ──
  const sonB = useRef(b);
  useEffect(() => { sonB.current = b; });
  const istek = useRef(0);
  const veriRef = useRef<Yukleme<R> | null>(null);
  const yukle = useCallback(async () => {
    const n = ++istek.current;
    if (firmaEksik) { veriRef.current = null; setVeri(null); setYukleniyor(false); return; }
    setYukleniyor(true);
    try {
      const v = await s.yukle(sonB.current);
      if (n !== istek.current) return;
      veriRef.current = v; setVeri(v); setHata(null);
    } catch (e) {
      if (n !== istek.current) return;
      veriRef.current = null; setVeri(null); setHata(hataMesaji(e));
    } finally {
      if (n === istek.current) setYukleniyor(false);
    }
    // Dönem ve firma değişince yeniden yüklenir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, firmaEksik, ekran.firma ? b.firmaId : 0, ekran.donem ? b.yil : 0, ekran.donem === "ay" ? b.ay : 0]);
  useEffect(() => { void yukle(); return () => { istek.current++; }; }, [yukle]);
  useVeriTazele(yukle);

  const satirlar = useMemo<R[]>(() => veri?.satirlar ?? [], [veri]);
  const kolonlar = useMemo<Kolon<R>[]>(() => (typeof s.kolonlar === "function" ? s.kolonlar(veri?.ek, satirlar) : s.kolonlar), [s, veri, satirlar]);
  const hucreler = useMemo(() => satirlar.map((r) => kolonlar.map((k) => hucreMetni(k.d(r), k.t))), [satirlar, kolonlar]);
  const gor = useMemo(() => {
    const l = satirlar.map((_, i) => i).filter((i) => eslesir(hucreler[i]!, arama));
    const ki = sira ? kolonlar.findIndex((k) => k.b === sira.b) : -1;
    if (ki < 0) return l;
    const k = kolonlar[ki]!;
    const sayisal = sagaYasli(k.t);
    const yon = sira!.ters ? -1 : 1;
    const sayi = (d: unknown) => (k.t === "sag" ? sayiMetni(d) : Number(d ?? 0));
    return l.sort((x, y) => yon * (sayisal
      ? sayi(k.d(satirlar[x])) - sayi(k.d(satirlar[y]))
      : String(k.d(satirlar[x]) ?? "").localeCompare(String(k.d(satirlar[y]) ?? ""), "tr", { numeric: true })));
  }, [satirlar, hucreler, arama, sira, kolonlar]);

  const sec = Math.min(imlec, Math.max(0, gor.length - 1));
  const satir: R | null = gor.length ? satirlar[gor[sec]!] : null;
  const isaretli = useMemo(() => satirlar.filter((r) => isaret.has(s.anahtar(r))), [satirlar, isaret, s]);
  const secili = isaretli.length ? isaretli : satir ? [satir] : [];

  const toplam = useMemo(() => {
    if (!kolonlar.some((k) => k.top)) return [];
    const kaynak = isaretli.length ? isaretli : gor.map((i) => satirlar[i]);
    return kolonlar.map((k) => (k.top ? hucreMetni(kaynak.reduce((t: number, r) => t + Number(k.d(r) ?? 0), 0), k.t) : ""));
  }, [kolonlar, isaretli, gor, satirlar]);

  // ── Yerleşim ──
  const gen = useMemo(() => genislikler(kolonlar, hucreler, toplam), [kolonlar, hucreler, toplam]);
  const ayrintiVar = !!s.ayrinti && dis.en >= AYRINTI_ESIK && !!satir;
  const sabit = Math.min(s.sabit ?? 1, kolonlar.length);
  const en = govde.en - 2;
  const kol = Math.min(kolon, Math.max(0, kolonlar.length - 1));
  const etkinKayma = kaymaAyarla(gen, sabit, kayma, en, kol);
  const cizilen = gorunenKolonlar(gen, sabit, etkinKayma, en);
  const sagdaVar = cizilen.length > 0 && cizilen[cizilen.length - 1]! < kolonlar.length - 1;
  const sayfa = govde.boy;
  const bas = kaydir(ilk, sec, sayfa, gor.length);
  useEffect(() => { if (bas !== ilk) setIlk(bas); }, [bas, ilk]);
  useEffect(() => { if (etkinKayma !== kayma) setKayma(etkinKayma); }, [etkinKayma, kayma]);

  const sekmeSec = (n: number) => {
    const y = (n + ekran.sekmeler.length) % ekran.sekmeler.length;
    if (y === no) return;
    setNo(y); veriRef.current = null; setVeri(null); setHata(null); setImlec(0); setIlk(0); setKolon(0); setKayma(0); setArama(""); setAramaAcik(false); setIsaret(new Set()); setSira(null); setDuzen(null);
  };

  // ── İşlemler ──
  const calistir = useCallback(async (i: Islem) => {
    setMesgul(true);
    try {
      const sonuc = await i.calis();
      if (sonuc === true || (i.yazma && sonuc !== false && sonuc !== null)) { setIsaret(new Set()); await yukle(); }
    } catch (e) {
      sonB.current.arac.ileti(hataMesaji(e), "hata");
    } finally {
      setMesgul(false);
    }
  }, [yukle]);
  const islemler = (): Islem[] => (veri ? s.islemler?.(satir, secili, b, veri.ek, kol) ?? [] : []).filter((i) => !i.yazma || !b.salt);
  const fn = (ad: Islem["fn"]) => {
    const i = islemler().find((x) => x.fn === ad);
    if (i) void calistir(i);
    else b.arac.ileti(b.salt ? "Bu ekranda yalnız görüntüleme yetkiniz var." : { yeni: "Bu ekranda yeni kayıt açılmaz.", duzenle: "Bu satırda düzenleme yok.", sil: "Bu satır silinemez." }[ad!], "uyari");
  };
  const ayrintiPenceresi = () => {
    const l: Bolum[] = satir ? s.ayrinti?.(satir, veri?.ek) ?? [{ b: "Satır", s: kolonlar.map((k, i) => [k.b, hucreler[gor[sec]!]![i]!]) }] : [];
    if (l.length) void b.arac.bilgi(satir ? hucreler[gor[sec]!]![0]! : ekran.baslik, l);
  };
  const islemMenusu = async () => {
    const l = islemler();
    const ek: Islem[] = [
      ...(satir ? [{ ad: "Satırın ayrıntısı", calis: ayrintiPenceresi }] : []),
      ...(satirlar.length ? [
        { ad: "Sütuna göre sırala", calis: async () => {
          const k = await b.arac.sec("Hangi sütuna göre?", [{ deger: "", etiket: "(özgün sıra)" }, ...kolonlar.map((x) => ({ deger: x.b, etiket: x.b }))], sira?.b ?? "");
          if (k !== null) sirala(k);
        } },
        { ad: isaretli.length ? "İşaretleri kaldır" : "Görünen satırların hepsini işaretle", calis: () => setIsaret(isaretli.length ? new Set() : new Set(gor.map((i) => s.anahtar(satirlar[i])))) },
        { ad: "Tabloyu panoya kopyala (Excel'e yapıştırılır)", calis: () => kopyala(gor) },
      ] : []),
      ...genelIslemler,
    ];
    const hepsi = [...l, ...ek];
    const n = await b.arac.sec("İşlemler", hepsi.map((i, j) => ({ deger: String(j), etiket: i.ad + (i.fn ? { yeni: "  [F8]", duzenle: "  [F4]", sil: "  [Del]" }[i.fn] : "") })));
    if (n !== null) await calistir(hepsi[Number(n)]!);
  };
  const sirala = (ad: string) => setSira((o) => (ad ? { b: ad, ters: o?.b === ad && !o.ters } : null));
  const kopyala = (idx: number[]) => {
    const metin = [kolonlar.map((k) => k.b), ...idx.map((i) => hucreler[i]!)].map((h) => h.join("\t")).join("\n");
    void navigator.clipboard.writeText(metin).then(() => b.arac.ileti(`${idx.length} satır panoya kopyalandı.`, "iyi"), () => b.arac.ileti("Panoya erişilemedi.", "hata"));
  };

  // ── Hücre düzenleme: yazmalar sıraya girer, her biri satırın en güncel hâlini kullanır ──
  const zincir = useRef<Promise<unknown>>(Promise.resolve());
  const duzBasla = (metin?: string) => {
    const k = kolonlar[kol];
    if (!k?.duz || !satir || b.salt || k.duzAcik?.(satir) === false) return false;
    setDuzen(metin ?? k.duzMetin?.(satir) ?? hucreMetni(k.d(satir), k.t).replace(/^-$/, ""));
    return true;
  };
  const duzBitir = (metin: string) => {
    const ad = kolonlar[kol]!.b;
    const anahtar = s.anahtar(satir);
    const once = kolonlar[kol]!.duzMetin?.(satir) ?? hucreMetni(kolonlar[kol]!.d(satir), kolonlar[kol]!.t).replace(/^-$/, "");
    setDuzen(null);
    if (metin.trim() === once) return;
    zincir.current = zincir.current.then(async () => {
      const v = veriRef.current;
      const r = v?.satirlar.find((x) => s.anahtar(x) === anahtar);
      const k = (typeof s.kolonlar === "function" ? s.kolonlar(v?.ek, v?.satirlar ?? []) : s.kolonlar).find((x) => x.b === ad);
      if (!r || !k?.duz || k.duzAcik?.(r) === false) return;
      setMesgul(true);
      try { await k.duz(r, metin.trim()); await yukle(); b.arac.ileti(`${ad} kaydedildi.`, "iyi"); } catch (e) { b.arac.ileti(hataMesaji(e), "hata"); await yukle(); } finally { setMesgul(false); }
    });
  };

  const tus = (t: Tus): boolean => {
    if (duzen !== null) {
      const giris = document.activeElement as HTMLInputElement | null;
      if (t.key === "Escape") { setDuzen(null); return true; }
      if (["Enter", "Tab", "ArrowUp", "ArrowDown"].includes(t.key)) {
        duzBitir(giris?.value ?? duzen);
        if (t.key === "Tab") setKolon(Math.max(0, Math.min(kolonlar.length - 1, kol + (t.shift ? -1 : 1))));
        else setImlec(Math.max(0, Math.min(gor.length - 1, sec + (t.key === "ArrowUp" ? -1 : 1))));
        return true;
      }
      return false;
    }
    if (firmaEksik) return t.key === "Escape" ? (geri(), true) : false;
    if (t.ctrl) {
      if (t.key === "ArrowRight" || t.key === "ArrowLeft") { sekmeSec(no + (t.key === "ArrowRight" ? 1 : -1)); return true; }
      if (t.key.toLowerCase() === "c" && !window.getSelection()?.toString() && satir) { kopyala(isaretli.length ? satirlar.map((_, i) => i).filter((i) => isaret.has(s.anahtar(satirlar[i]))) : [gor[sec]!]); return true; }
      if (t.key.toLowerCase() === "a") { setIsaret(new Set(gor.map((i) => s.anahtar(satirlar[i])))); return true; }
      return false;
    }
    switch (t.key) {
      case "F2": if (!mesgul) void islemMenusu(); return true;
      case "F3": setAramaAcik(true); setBolme("tablo"); return true;
      case "F4": if (!duzBasla()) fn("duzenle"); return true;
      case "F5": void yukle().then(() => b.arac.ileti("Yenilendi.", "soluk")); return true;
      case "F8": case "Insert": fn("yeni"); return true;
      case "Escape":
        if (aramaAcik || arama) { setArama(""); setAramaAcik(false); }
        else if (bolme !== "tablo") setBolme("tablo");
        else if (isaret.size) setIsaret(new Set());
        else geri();
        return true;
      case "Tab": {
        const sirali = (["tablo", ...(ayrintiVar ? ["ayrinti" as const] : [])] as const);
        const i = sirali.indexOf(bolme as "tablo") + (t.shift ? -1 : 1);
        if (i < 0 || i >= sirali.length) { setBolme("tablo"); return false; }   // kabuk menüye geçirir
        setBolme(sirali[i]!); return true;
      }
    }
    if (bolme === "sekme") {
      if (t.key === "ArrowRight" || t.key === "ArrowLeft") { sekmeSec(no + (t.key === "ArrowRight" ? 1 : -1)); return true; }
      if (t.key === "ArrowDown" || t.key === "Enter") { setBolme("tablo"); return true; }
      if (t.key === "ArrowUp") return true;
    }
    if (bolme === "ayrinti") {
      const e = ayrintiRef.current;
      const adim = { ArrowUp: -1, ArrowDown: 1, PageUp: -15, PageDown: 15 }[t.key];
      if (adim && e) { e.scrollTop += adim * SATIR; return true; }
      if (t.key === "ArrowLeft") { setBolme("tablo"); return true; }
    }
    if (t.key === "ArrowUp" && sec === 0 && ekran.sekmeler.length > 1) { setBolme("sekme"); return true; }
    const y = imlecTusu(t, sec, gor.length, sayfa);
    if (y !== null) {
      if (t.shift && satir) setIsaret((o) => new Set([...o, s.anahtar(satir), ...(gor.length ? [s.anahtar(satirlar[gor[y]!])] : [])]));
      setImlec(y); return true;
    }
    switch (t.key) {
      case "ArrowRight": setKolon(Math.min(kolonlar.length - 1, kol + 1)); return true;
      case "ArrowLeft": if (kol === 0) return false; setKolon(kol - 1); return true;
      case "Enter":
        if (!satir || mesgul) return true;
        if (kolonlar[kol]?.duz && duzBasla()) return true;
        if (s.ac) void calistir({ ad: "", calis: () => s.ac!(satir, b, kol) });
        else if (islemler().some((i) => i.fn === "duzenle")) fn("duzenle");
        else ayrintiPenceresi();
        return true;
      case "Delete": if (!(kolonlar[kol]?.duz && duzBasla(""))) fn("sil"); return true;
      case "Backspace": setArama((a) => a.slice(0, -1)); return true;
      case " ":
        if (!aramaAcik) {
          if (satir) {
            const a = s.anahtar(satir);
            setIsaret((o) => { const n = new Set(o); if (!n.delete(a)) n.add(a); return n; });
            setImlec(Math.min(gor.length - 1, sec + 1));
          }
          return true;
        }
    }
    if (yaziTusu(t)) {
      if (!aramaAcik && /[\d,.=-]/.test(t.key) && duzBasla(t.key)) return true;
      setAramaAcik(true); setArama((a) => a + t.key); setImlec(0); setBolme("tablo");
      return true;
    }
    return false;
  };
  useTus(tus);

  const ayrinti = ayrintiVar ? s.ayrinti!(satir, veri?.ek) : null;
  const odak = (x: typeof bolme) => odakta && bolme === x;
  const ust = [ekran.baslik, ekran.firma ? (b.firma ? b.firma.unvan : ekran.firma === "hepsi" ? "Tüm firmalar" : "firma seçilmedi") : "", ekran.donem === "ay" ? `${String(b.ay).padStart(2, "0")}.${b.yil}` : ekran.donem === "yil" ? String(b.yil) : ""].filter(Boolean).join(" ─ ");
  const uyarilar = veri?.uyarilar?.filter(Boolean) ?? [];

  return (
    <div ref={disRef} className="tui-pano" style={gorunur ? undefined : { display: "none" }} onMouseDown={odakAl}>
      <section className="tui-kutu" data-odak={odak("tablo") || odak("sekme")} aria-label={ekran.baslik}>
        <h1 className="tui-baslik">{ust}{b.salt ? " ─ salt okunur" : ""}</h1>
        {ekran.sekmeler.length > 1 && (
          <div className="tui-satir tui-sekmeler" data-odak={odak("sekme")} role="tablist">
            {ekran.sekmeler.map((x, i) => <span key={x.ad} role="tab" aria-selected={i === no} onClick={() => sekmeSec(i)}>{` ${x.ad} `}</span>)}
          </div>
        )}
        {veri?.ozet && veri.ozet.length > 0 && (
          <div className="tui-ozet">{veri.ozet.map(([e, d, r]) => <span key={e}><i>{e}</i> <b data-renk={r}>{d}</b></span>)}</div>
        )}
        {uyarilar.length > 0 && (
          <div className="tui-satir" data-renk="uyari" title={uyarilar.join("\n")} onClick={() => void b.arac.bilgi("Uyarılar", [{ b: "", s: uyarilar.map((u) => ["!", u, "uyari"]) }])}>
            {`! ${uyarilar[0]}${uyarilar.length > 1 ? `  (+${uyarilar.length - 1} uyarı daha: tıkla)` : ""}`}
          </div>
        )}
        <div className="tui-satir tui-basliklar">
          {"  "}{cizilen.map((i) => (
            <span key={i} data-kol={i === kol || undefined} onClick={() => { setKolon(i); sirala(kolonlar[i]!.b); }}
              style={{ width: `${gen[i]}ch`, textAlign: sagaYasli(kolonlar[i]!.t) ? "right" : "left" }}>
              {(kolonlar[i]!.b + (sira?.b === kolonlar[i]!.b ? (sira.ters ? "▼" : "▲") : "")).slice(0, gen[i])}
            </span>
          ))}
          {sagdaVar && <em>►</em>}
        </div>
        <div ref={govdeRef} className="tui-govde" role="grid" aria-rowcount={gor.length}
          onWheel={(e) => { const n = Math.sign(e.deltaY) * 3; if (gor.length) setImlec(Math.max(0, Math.min(gor.length - 1, sec + n))); }}>
          {firmaEksik ? <Bilgi metin={["Bu ekran tek bir firmayla çalışır.", "", "Enter ile bu ekran için firma seçin (genel seçim Tüm firmalar kalır)."]} />
            : hata ? <Bilgi renk="hata" metin={["Veri alınamadı:", "", hata, "", "F5 ile yeniden deneyin."]} />
            : !veri ? <Bilgi metin={["Yükleniyor…"]} />
            : !gor.length ? <Bilgi metin={[arama ? `"${arama}" ile eşleşen satır yok. Esc aramayı temizler.` : s.bos ?? "Kayıt yok."]} />
            : gor.slice(bas, bas + sayfa).map((ri, j) => {
              const i = bas + j;
              const r = satirlar[ri];
              const a = s.anahtar(r);
              const im = i === sec;
              return (
                <div key={a + ":" + ri} className="tui-satir tui-veri" role="row" aria-selected={im} data-imlec={im ? (odak("tablo") ? "1" : "0") : undefined} data-isaret={isaret.has(a) || undefined}
                  onMouseDown={() => { if (!im || duzen === null) { setDuzen(null); setImlec(i); setBolme("tablo"); } }}
                  onDoubleClick={() => tus({ key: "Enter", ctrl: false, shift: false })}
                  onContextMenu={(e) => { e.preventDefault(); void islemMenusu(); }}>
                  {isaret.has(a) ? "√ " : "  "}
                  {cizilen.map((c) => {
                    const k = kolonlar[c]!;
                    const stil = { width: `${gen[c]}ch`, textAlign: sagaYasli(k.t) ? "right" : "left" } as const;
                    if (im && c === kol && duzen !== null) return <Giris key={c} stil={stil} ilk={duzen} />;
                    return <span key={c} role="gridcell" style={stil} data-renk={k.renk?.(r)} data-kol={(im && c === kol) || undefined} data-duz={(k.duz && !b.salt && k.duzAcik?.(r) !== false) || undefined} onMouseDown={() => setKolon(c)}>{hucreler[ri]![c]}</span>;
                  })}
                </div>
              );
            })}
        </div>
        {toplam.length > 0 && gor.length > 0 && (
          <div className="tui-satir tui-toplam">{"  "}{cizilen.map((i) => <span key={i} style={{ width: `${gen[i]}ch`, textAlign: sagaYasli(kolonlar[i]!.t) ? "right" : "left" }}>{i === 0 && !toplam[0] ? (gen[0]! < 6 ? "Σ" : (isaretli.length ? `İşaretli ${isaretli.length}` : "Toplam").slice(0, gen[0])) : toplam[i]}</span>)}</div>
        )}
        <div className="tui-altbilgi">
          {(aramaAcik || arama) && <span data-renk="vurgu">{` Ara: ${arama}█ `}</span>}
          {isaretli.length > 0 && <span data-renk="iyi">{` ${isaretli.length} işaretli `}</span>}
          {(yukleniyor || mesgul) && <span data-renk="uyari"> bekleyin… </span>}
          <span>{` ${gor.length ? sec + 1 : 0}/${gor.length}${arama ? ` (${satirlar.length})` : ""} `}</span>
        </div>
      </section>
      {ayrinti && (
        <aside className="tui-kutu tui-ayrinti" style={{ width: `${AYRINTI_EN}ch` }} data-odak={odak("ayrinti")} onMouseDown={() => setBolme("ayrinti")}>
          <h2 className="tui-baslik">Ayrıntı</h2>
          <div ref={ayrintiRef} className="tui-kaydir"><Bolumler l={ayrinti} /></div>
        </aside>
      )}
    </div>
  );
}

const Bilgi = ({ metin, renk }: { metin: string[]; renk?: string }) => <div className="tui-bilgi" data-renk={renk}>{metin.join("\n")}</div>;

function Giris({ stil, ilk }: { stil: React.CSSProperties; ilk: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { const e = ref.current!; e.focus(); if (ilk.length > 1) e.select(); else e.setSelectionRange(1, 1); }, [ilk]);
  return <input ref={ref} className="tui-giris" style={stil} defaultValue={ilk} spellCheck={false} aria-label="Hücre değeri" />;
}

export const Bolumler = ({ l }: { l: Bolum[] }) => (
  <>{l.map((x, i) => (
    <div key={x.b + i} className="tui-bolum">
      {x.b && <div className="tui-ara">{x.b}</div>}
      {x.s.map(([e, d, r], j) => <div key={e + j} className="tui-cift"><span>{e}</span><b data-renk={r}>{d || " "}</b></div>)}
    </div>
  ))}</>
);
