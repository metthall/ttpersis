/** Primler sağ paneli: ana tabloya sığmayan ayrıntılar (seçili kişinin dökümü, kontroller, geçerli kurallar, ay durumu). Yalnız okur; değişiklik ilgili sekmeden yapılır. */
import { CalendarCheck, FlaskConical, ShieldAlert, SlidersHorizontal, UserRound } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { PrimAyi, PrimKisiSatiri, PrimOnizleme, PrimParametreDonemi } from "../../../../shared/api";
import type { PanelSekme } from "@/components/SagPanel";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { gorevAdi, hucreBasligi, kurusOku, oran, PRIM_TURLERI, sayiOku, tam, yuzde } from "./ortak";
import type { PrimSekmesi } from "./PrimSekmeleri";
import { sonAylar, type GecmisAy, type PrimGecmisi } from "./tabloSuzgec";
import { donemAdi } from "@/lib/donem";

const Satir = ({ a, b, kalin }: { a: ReactNode; b: ReactNode; kalin?: boolean }) => (
  <div className="flex items-baseline justify-between gap-3 py-0.5"><span className="text-muted-foreground">{a}</span><span className={cn("text-right tabular", kalin && "font-semibold")}>{b}</span></div>
);
const Baslik = ({ children }: { children: ReactNode }) => <div className="mt-1 border-t border-dotted pt-2 font-mono text-[11px] tracking-wide text-muted-foreground uppercase first:mt-0 first:border-0 first:pt-0">{children}</div>;
const Uyari = ({ children, ton = "uyari" }: { children: ReactNode; ton?: "uyari" | "tehlike" }) => (
  <div className={cn("rounded border px-2 py-1.5 leading-snug", ton === "tehlike" ? "border-red-300 bg-red-50 text-red-800 dark:bg-red-950/30 dark:text-red-300" : "border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300")}>{children}</div>
);

/** Seçili aydan önceki üç ayın satışı ve kota başarısı (Satış Geçmişi'nden). Kaydı olmayan ay boş yazılır. */
function SonUcAy({ l }: { l: GecmisAy[] }) {
  return (
    <div className="space-y-2" data-prim-gecmis>
      {l.map(({ donem, kayit: k }) => (
        <div key={donem}>
          <Satir a={donemAdi(donem)} b={!k ? "kayıt yok" : k.basari === null ? "kota yok" : yuzde(String(k.basari))} kalin={!!k} />
          {k && <>
            {k.basari !== null && <div className="h-1.5 overflow-hidden rounded bg-muted"><div className={cn("h-full", k.basari >= 1 ? "bg-emerald-600" : k.basari >= 0.8 ? "bg-amber-500" : "bg-red-600")} style={{ width: `${Math.max(0, Math.min(100, k.basari * 100))}%` }} /></div>}
            <div className="text-muted-foreground tabular">Net {tam(k.netKurus)}{k.kotaKurus > 0 && ` / kota ${tam(k.kotaKurus)}`}{k.iadeKurus > 0 && ` · iade ${tam(k.iadeKurus)}`}</div>
            <div className="text-muted-foreground">{k.magazalar.join(", ")}</div>
          </>}
        </div>
      ))}
    </div>
  );
}

function KisiIcerik({ veri, kisi, gecmis, git }: { veri: PrimAyi; kisi?: PrimKisiSatiri; gecmis: PrimGecmisi | null; git: (s: PrimSekmesi) => void }) {
  if (!kisi) return <p className="text-muted-foreground">Tabloda bir kişiye basınca prim dökümü burada görünür.</p>;
  const s = kisi.sonuc;
  return (
    <>
      <Satir a="Firma" b={kisi.firmaAd} />
      {kisi.sicil && <Satir a="Sicil no" b={kisi.sicil} />}
      {kisi.gorevler.map((g, i) => <Satir key={i} a={gorevAdi(g.gorev)} b={`${g.magazaId ? (veri.magazalar.find((m) => m.id === g.magazaId)?.ad ?? "") : (g.bolge ?? "")}${g.primGunu < 30 ? ` · ${g.primGunu} gün` : ""}${g.elle ? " · elle" : ""}`} />)}
      <Baslik>Prim kalemleri</Baslik>
      {s.satirlar.length ? s.satirlar.map((r, i) => <Satir key={i} a={PRIM_TURLERI[r.tur] ?? r.tur} b={`${tam(r.kurus)} TL`} />) : <p className="text-muted-foreground">Bu ay prim satırı yok.</p>}
      {s.sayimKurus > 0 && <Satir a="Sayım kesintisi" b={`−${tam(s.sayimKurus)} TL`} />}
      <Satir a="Net prim" b={`${tam(s.netKurus)} TL`} kalin />
      {kisi.onayliKurus !== null && <Satir a="Bordroda onaylı" b={`${tam(kisi.onayliKurus)} TL`} />}
      {kisi.magazalar.length > 0 && <>
        <Baslik>Kişisel satış</Baslik>
        {kisi.magazalar.map((m) => <Satir key={m.magazaId} a={veri.magazalar.find((x) => x.id === m.magazaId)?.ad ?? "Mağaza"} b={m.yuzde ? `${tam(m.netKurus)} / ${tam(m.kotaKurus)} · ${yuzde(m.yuzde)}` : `${tam(m.netKurus)} TL`} />)}
      </>}
      {kisi.rotasyonlar.length > 0 && <>
        <Baslik>Fiili çalışma (PDKS)</Baslik>
        {kisi.rotasyonlar.map((r) => (
          <Satir
            key={r.lokasyonId}
            a={`${r.ad}${r.kadroMu ? " (kadro)" : ""}`}
            b={`${r.gun} gün${r.magazaYuzde ? ` · ${yuzde(r.magazaYuzde)}` : ""}`}
          />
        ))}
      </>}
      <Baslik>Önceki 3 ay</Baslik>
      {kisi.sicil ? (gecmis ? <SonUcAy l={sonAylar(gecmis, kisi.sicil, veri.yil, veri.ay)} /> : <p className="text-muted-foreground">Yükleniyor…</p>) : <p className="text-muted-foreground">Kişinin sicil numarası yok, geçmişi bulunamıyor.</p>}
      {s.uyarilar.map((u) => <Uyari key={u}>{u}</Uyari>)}
      {kisi.degisiklikler.length > 0 && <>
        <Baslik>Elle değişenler ({kisi.degisiklikler.length})</Baslik>
        {kisi.degisiklikler.map((d, i) => <Satir key={i} a={hucreBasligi(d.hucre)} b={d.kuralDegisti ? "kural değişti" : oran(d.verilen)} />)}
        {!kisi.degisiklikler.some((d) => d.sebep) && <Uyari ton="tehlike">Sebep yazılmadan bordroya gönderilmez.</Uyari>}
      </>}
      <button type="button" className="self-start text-primary underline-offset-2 hover:underline" onClick={() => git("tablo")}>Prim tablosunda aç</button>
    </>
  );
}

function KontrolIcerik({ veri, git }: { veri: PrimAyi; git: (s: PrimSekmesi) => void }) {
  const liste = veri.ozet.kontroller.filter((k) => k.adet);
  return (
    <>
      {!liste.length && <p className="text-muted-foreground">Bu ay için bekleyen kontrol yok.</p>}
      {liste.map((k) => (
        <div key={k.kod} className="space-y-1">
          <Uyari ton={k.seviye === "DURDURUR" ? "tehlike" : "uyari"}><b>{k.adet}</b> · {k.metin}</Uyari>
          {k.ayrinti.slice(0, 5).map((a) => <div key={a} className="pl-2 text-muted-foreground">{a}</div>)}
          {k.ayrinti.length > 5 && <div className="pl-2 text-muted-foreground">+{k.ayrinti.length - 5} satır daha</div>}
        </div>
      ))}
      {veri.eslesmeyenler.length > 0 && <button type="button" className="self-start text-primary underline-offset-2 hover:underline" onClick={() => git("eslesme")}>{veri.eslesmeyenler.length} eşleşmeyen satırı aç</button>}
    </>
  );
}

type P = PrimParametreDonemi["deger"];
export interface PrimTaslagi { taslak: P | null; degistir: (x: P | null) => void; yazabilir: boolean }

/** Tek sayı alanı: yazılan metin odak çıkınca okunur; geçersizse eski değere döner. */
function Alan({ etiket, deger, tur, taslak, kaydet }: { etiket: string; deger: string | number; tur: "oran" | "tl"; taslak: boolean; kaydet: (v: string | number) => void }) {
  const goster = tur === "tl" ? tam(Number(deger)) : oran(String(deger));
  const [m, setM] = useState(goster);
  useEffect(() => setM(goster), [goster]);
  const bitir = () => {
    if (m === goster) return;
    try { const v = tur === "tl" ? kurusOku(m) : sayiOku(m); if (Number(v) < 0) throw new Error(); kaydet(v); } catch { setM(goster); }
  };
  return (
    <label className="flex items-center justify-between gap-3 py-0.5"><span className="text-muted-foreground">{etiket}</span>
      <Input className={cn("h-7 w-24 text-right tabular", taslak && "border-primary")} value={m} aria-label={etiket} onChange={(e) => setM(e.target.value)} onBlur={bitir} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
    </label>
  );
}

function KuralIcerik({ veri, t, git }: { veri: PrimAyi; t: PrimTaslagi; git: (s: PrimSekmesi) => void }) {
  const p = t.taslak ?? veri.parametre, acik = t.yazabilir;
  const degis = (f: (x: P) => void) => { const x = structuredClone(p); f(x); t.degistir(x); };
  const tek = (k: "rotasyonYuzde" | "cadirYuzde" | "onlineUrunKurus" | "onlineKusurluKurus" | "sayimUstKurus", etiket: string, tur: "oran" | "tl") => (
    <Alan key={k} etiket={etiket} deger={p[k] as string | number} tur={tur} taslak={!!t.taslak} kaydet={(v) => degis((x) => { (x as unknown as Record<string, unknown>)[k] = v; })} />
  );
  return (
    <>
      <Satir a="Hesabın ait olduğu ay" b={donemAdi(`${veri.yil}-${String(veri.ay).padStart(2, "0")}`)} />
      {!acik && <p className="text-muted-foreground">Bu değerleri değiştirme yetkiniz yok; yalnız Simülasyon için deneyebilirsiniz.</p>}
      <Baslik>Satış çarpanı (başarıya göre, %)</Baslik>
      {p.basamaklar.map((b, i) => <Alan key={b.esik} etiket={i === 0 ? "En düşük" : `${yuzde(b.esik)}${i === p.basamaklar.length - 1 ? " ve üstü" : ""}`} deger={b.satis} tur="oran" taslak={!!t.taslak} kaydet={(v) => degis((x) => { x.basamaklar[i]!.satis = String(v); })} />)}
      <Baslik>Eşik ve tek değerler</Baslik>
      <Alan etiket="Mağaza eşiği (%)" deger={String(Math.round(Number(p.magazaEsik) * 10000) / 100)} tur="oran" taslak={!!t.taslak} kaydet={(v) => degis((x) => { x.magazaEsik = String(Math.round(Number(v) * 100) / 10000); })} />
      {tek("rotasyonYuzde", "Diğer mağaza satışı (%)", "oran")}
      {tek("cadirYuzde", "Çadır, garaj (%)", "oran")}
      {tek("onlineUrunKurus", "Online ürün başına (TL)", "tl")}
      {tek("onlineKusurluKurus", "Kusurlu sipariş (TL)", "tl")}
      {tek("sayimUstKurus", "Sayım kesintisi tavanı (TL)", "tl")}
      {t.taslak && <Uyari>Değişiklikler henüz kaydedilmedi. Etkisi için Simülasyon sekmesine bakın; kalıcı yapmak için alttaki Kaydet’e basın.</Uyari>}
      <button type="button" className="self-start text-primary underline-offset-2 hover:underline" onClick={() => git("parametre")}>Tüm kuralları aç (bölge, belge, kotasız…)</button>
    </>
  );
}

function SimulasyonIcerik({ veri, t }: { veri: PrimAyi; t: PrimTaslagi }) {
  const [s, setS] = useState<PrimOnizleme | null>(null);
  const [hata, setHata] = useState("");
  useEffect(() => {
    if (!t.taslak) { setS(null); setHata(""); return; }
    let iptal = false;
    const z = setTimeout(() => { window.api["prim:onizle"](veri.yil, veri.ay, t.taslak!).then((r) => { if (!iptal) { setS(r); setHata(""); } }).catch((e) => { if (!iptal) { setS(null); setHata(hataMesaji(e)); } }); }, 400);
    return () => { iptal = true; clearTimeout(z); };
  }, [t.taslak, veri.yil, veri.ay]);
  const olcekle = (c: number) => { const x = structuredClone(t.taslak ?? veri.parametre); for (const b of x.basamaklar) b.satis = String(Math.round(Number(b.satis) * c * 10000) / 10000); t.degistir(x); };
  const simdi = new Map(veri.kisiler.map((k) => [k.personelId, k.sonuc.netKurus]));
  const adlar = new Map(veri.kisiler.map((k) => [k.personelId, k.adSoyad]));
  const farklar = s ? s.kisiler.map((k) => ({ id: k.personelId, f: k.netKurus - (simdi.get(k.personelId) ?? 0) })).filter((x) => x.f !== 0).sort((a, b) => Math.abs(b.f) - Math.abs(a.f)) : [];
  const fark = s ? s.netKurus - veri.ozet.netKurus : 0;
  return (
    <>
      <p className="text-muted-foreground">Kurallar sekmesinde bir değeri değiştirin ya da hazır senaryoyu seçin. Sonuç yalnız önizlemedir; Kaydet’e basana kadar hiçbir şey değişmez.</p>
      <div className="flex flex-wrap gap-1.5">
        {([["Satış % −10", 0.9], ["Satış % +10", 1.1]] as const).map(([a, c]) => <button key={a} type="button" className="h-7 rounded-md border bg-card px-2.5 hover:bg-accent" onClick={() => olcekle(c)}>{a}</button>)}
        {t.taslak && <button type="button" className="h-7 rounded-md border bg-card px-2.5 hover:bg-accent" onClick={() => t.degistir(null)}>Taslağı at</button>}
      </div>
      {hata && <Uyari ton="tehlike">{hata}</Uyari>}
      {t.taslak && !s && !hata && <p className="text-muted-foreground">Hesaplanıyor…</p>}
      {s && <>
        <Baslik>Ay toplamı</Baslik>
        <Satir a="Şimdi" b={`${tam(veri.ozet.netKurus)} TL`} />
        <Satir a="Simülasyon" b={`${tam(s.netKurus)} TL`} kalin />
        <Satir a="Fark" b={`${fark > 0 ? "+" : ""}${tam(fark)} TL`} kalin />
        <Satir a="Primli kişi" b={`${veri.ozet.primliSayisi} → ${s.primliSayisi}`} />
        <Baslik>En çok değişen kişiler ({farklar.length})</Baslik>
        {!farklar.length && <p className="text-muted-foreground">Hiçbir kişinin primi değişmedi.</p>}
        {farklar.slice(0, 8).map((x) => <Satir key={x.id} a={adlar.get(x.id) ?? `#${x.id}`} b={`${x.f > 0 ? "+" : ""}${tam(x.f)} TL`} />)}
        {farklar.length > 8 && <p className="text-muted-foreground">+{farklar.length - 8} kişi daha</p>}
      </>}
    </>
  );
}

function AyIcerik({ veri }: { veri: PrimAyi }) {
  const o = veri.ozet;
  return (
    <>
      <Satir a="Durum" b={o.durum === "GÖNDERİLDİ" ? "Bordroya gönderildi" : o.durum === "TASLAK" ? "Taslak" : "Veri yok"} />
      <Satir a="Kişi / primli" b={`${o.kisiSayisi} / ${o.primliSayisi}`} />
      <Satir a="Elle değişen" b={o.degisenSayisi} />
      <Satir a="Toplam net prim" b={`${tam(o.toplamKurus)} TL`} kalin />
      {o.toplamKurus !== o.kuralToplamKurus && <Satir a="Kurala göre" b={`${tam(o.kuralToplamKurus)} TL`} />}
      {o.sayimKurus > 0 && <Satir a="Sayım kesintisi" b={`−${tam(o.sayimKurus)} TL`} />}
      <Baslik>Bordro onayı</Baslik>
      <Satir a="Bekleyen" b={o.oneri.bekleyen} />
      <Satir a="Onaylanan" b={o.oneri.onayli} />
      <Satir a="Reddedilen" b={o.oneri.reddedilen} />
      <Satir a="Geri alınan" b={o.oneri.geriAlinan} />
      <Baslik>Kadro</Baslik>
      <Satir a="Kapsam" b={o.lokasyonGrupId ? veri.lokasyonGruplari.find((g) => g.id === o.lokasyonGrupId)?.ad ?? `#${o.lokasyonGrupId}` : "Tüm lokasyonlar"} />
      <Satir a="Son alınma" b={o.kadroZamani ? new Date(o.kadroZamani).toLocaleString("tr-TR") : "Henüz alınmadı"} />
      {o.sayimKesintisi === null && <Uyari>Bu ay için sayım kesintisi seçilmedi.</Uyari>}
    </>
  );
}

export function primPanelSekmeleri(veri: PrimAyi | null, gecmis: PrimGecmisi | null, secili: number | null, git: (s: PrimSekmesi) => void, t: PrimTaslagi): PanelSekme[] {
  if (!veri) return [{ id: "kisi", ikon: UserRound, ad: "Kişi", icerik: <p className="text-muted-foreground">Hesaplanıyor…</p> }];
  const kisi = secili === null ? undefined : veri.kisiler.find((k) => k.personelId === secili);
  const kontrol = veri.ozet.kontroller.reduce((n, k) => n + (k.adet ? 1 : 0), 0);
  return [
    { id: "kisi", ikon: UserRound, ad: "Kişi dökümü", icerik: <KisiIcerik veri={veri} kisi={kisi} gecmis={gecmis} git={git} /> },
    { id: "kontrol", ikon: ShieldAlert, ad: "Kontroller", rozet: kontrol || undefined, icerik: <KontrolIcerik veri={veri} git={git} /> },
    { id: "kural", ikon: SlidersHorizontal, ad: "Kurallar", rozet: t.taslak ? "•" : undefined, icerik: <KuralIcerik veri={veri} t={t} git={git} /> },
    { id: "simul", ikon: FlaskConical, ad: "Simülasyon", icerik: <SimulasyonIcerik veri={veri} t={t} /> },
    { id: "ay", ikon: CalendarCheck, ad: "Ay durumu", icerik: <AyIcerik veri={veri} /> },
  ];
}
