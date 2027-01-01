import { useId, useRef, useState, type ReactNode, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { KAYNAKLAR, PARCA_RENKLERI, PARCA_TURLERI, yeniParca, parcaCakisiyor, type Kaynak, type WidgetParcasi } from "../../../../shared/widget-tasarim";
import { ornekParcalar } from "../../../../shared/widget-parcalar";
import { islemIzni } from "../../lib/alan-izin";
import { kaynakIzinli, metrikIzinli } from "./tasarim-veri";
import { ParcaTuvali } from "./ParcaTuvali";
import type { WidgetBaglami } from "./tipler";

const sinif = "h-9 w-full rounded-md border bg-card px-2 text-xs";
function Alan({ ad, children }: { ad: string; children: (id: string) => ReactNode }) { const id = useId(); return <label className="block space-y-1 text-xs" htmlFor={id}><span>{ad}</span>{children(id)}</label>; }
export function ParcaEditoru({ parcalar, degistir, b }: { parcalar: WidgetParcasi[]; degistir: (p: WidgetParcasi[]) => void; b: WidgetBaglami }) {
  const [secili, setSecili] = useState(parcalar[0]?.id ?? ""), [tur, setTur] = useState<WidgetParcasi["tur"]>("deger"), [hata, setHata] = useState("");
  const grid = useRef<HTMLDivElement>(null);
  const [ornek, setOrnek] = useState<"kilit" | "giris" | null>(null);
  const hareket = useRef<{ x: number; y: number; p: WidgetParcasi; gen: number; yuk: number; boyut: boolean } | null>(null);
  const p = parcalar.find((a) => a.id === secili);
  const guncelle = (id: string, yama: Partial<WidgetParcasi>) => {
    const yeni = parcalar.map((a) => a.id === id ? { ...a, ...yama } : a), degisen = yeni.find((a) => a.id === id)!;
    if ([degisen.x, degisen.y, degisen.w, degisen.h].some((v) => !Number.isInteger(v)) || degisen.x < 0 || degisen.y < 0 || degisen.w < 1 || degisen.h < 1 || degisen.x + degisen.w > 12 || degisen.y + degisen.h > 12 || yeni.some((a) => a.id !== id && parcaCakisiyor(a, degisen))) { setHata("Yerleşim kartın içinde olmalı; başka parçayla çakışamaz."); return; }
    setHata(""); degistir(yeni);
  };
  const ekle = (kopya = false) => {
    if (parcalar.length >= 24) { setHata("Bir sekmeye en fazla 24 parça eklenebilir."); return; }
    const a = kopya && p ? { ...p, id: crypto.randomUUID() } : yeniParca(tur);
    for (let y = 0; y <= 12 - a.h; y++) for (let x = 0; x <= 12 - a.w; x++) {
      const aday = { ...a, x, y };
      if (!parcalar.some((b) => parcaCakisiyor(aday, b))) { degistir([...parcalar, aday]); setSecili(aday.id); setHata(""); return; }
    }
    setHata("Bu boyutta parça için boş yer yok. Mevcut parçaları küçültün.");
  };
  const basla = (e: PointerEvent<HTMLButtonElement>, p: WidgetParcasi, boyut = false) => {
    if (e.button !== 0) return;
    setSecili(p.id); const r = grid.current!.getBoundingClientRect();
    hareket.current = { x: e.clientX, y: e.clientY, p, gen: r.width / 12, yuk: r.height / 12, boyut };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const tasi = (e: PointerEvent<HTMLButtonElement>) => {
    const a = hareket.current; if (!a) return;
    const x = Math.round((e.clientX - a.x) / a.gen), y = Math.round((e.clientY - a.y) / a.yuk);
    guncelle(a.p.id, a.boyut ? { w: a.p.w + x, h: a.p.h + y } : { x: a.p.x + x, y: a.p.y + y });
  };
  return <div className="space-y-3">
    <p className="text-xs text-muted-foreground">12 × 12 kart alanında parçayı seçip sürükleyin. Sağ alt tutamaçla boyutlandırın. Ok tuşlarıyla da taşıyabilirsiniz; kesin ölçüler aşağıdadır.</p>
    <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" onClick={() => setOrnek("kilit")}>Kilitlenen Firma örneği</Button><Button type="button" variant="outline" size="sm" onClick={() => setOrnek("giris")}>Giriş / Çıkış örneği</Button></div>
    {ornek && <div className="space-y-2 rounded border p-2 text-xs"><p>Bu sekmedeki parçalar seçtiğiniz örnekle değiştirilecek.</p><div className="flex gap-2"><Button type="button" size="sm" onClick={() => { const yeni = ornekParcalar(ornek); degistir(yeni); setSecili(yeni[0]!.id); setOrnek(null); setHata(""); }}>Parçaları değiştir</Button><Button type="button" size="sm" variant="outline" onClick={() => setOrnek(null)}>Vazgeç</Button></div></div>}
    <div className="flex gap-2"><select aria-label="Eklenecek parça türü" className={sinif} value={tur} onChange={(e) => setTur(e.target.value as typeof tur)}>{Object.entries(PARCA_TURLERI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><Button type="button" size="sm" onClick={() => ekle()}>Parça ekle</Button></div>
    <div ref={grid} className="relative h-52 rounded border bg-background" style={{ backgroundSize: "calc(100% / 12) calc(100% / 12)", backgroundImage: "linear-gradient(to right, var(--border) 1px, transparent 1px), linear-gradient(to bottom, var(--border) 1px, transparent 1px)" }}>
      <ParcaTuvali parcalar={parcalar} b={b} />
      {parcalar.map((a, i) => <div key={a.id} className="absolute" style={{ left: `${a.x / 12 * 100}%`, top: `${a.y / 12 * 100}%`, width: `${a.w / 12 * 100}%`, height: `${a.h / 12 * 100}%` }}>
        <button type="button" className={`absolute inset-0 cursor-move border focus-visible:outline-2 focus-visible:outline-primary ${secili === a.id ? "border-primary bg-primary/10" : "border-transparent hover:border-primary/50"}`} style={{ touchAction: "none" }} aria-label={`${i + 1}. ${PARCA_TURLERI[a.tur]} parçasını seç ve taşı`} aria-pressed={secili === a.id} onFocus={() => setSecili(a.id)} onPointerDown={(e) => basla(e, a)} onPointerMove={tasi} onPointerUp={() => { hareket.current = null; }} onPointerCancel={() => { hareket.current = null; }} onKeyDown={(e) => { const v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (v) { e.preventDefault(); guncelle(a.id, { x: a.x + v[0]!, y: a.y + v[1]! }); } }} />
        {secili === a.id && <button type="button" className="absolute bottom-0 right-0 size-4 cursor-se-resize border bg-primary" style={{ touchAction: "none" }} aria-label="Parçayı boyutlandır" onPointerDown={(e) => basla(e, a, true)} onPointerMove={tasi} onPointerUp={() => { hareket.current = null; }} onPointerCancel={() => { hareket.current = null; }} onKeyDown={(e) => { const v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (v) { e.preventDefault(); guncelle(a.id, { w: a.w + v[0]!, h: a.h + v[1]! }); } }} />}
      </div>)}
    </div>
    <select aria-label="Düzenlenecek parça" className={sinif} value={p?.id ?? ""} onChange={(e) => setSecili(e.target.value)}><option value="">Parça seçin</option>{parcalar.map((a, i) => <option key={a.id} value={a.id}>{i + 1}. {PARCA_TURLERI[a.tur]} · {a.metin || a.metrik}</option>)}</select>
    {p && <div className="space-y-3 rounded border p-3">
      <div className="flex gap-2"><Button type="button" variant="outline" size="sm" onClick={() => ekle(true)}>Çoğalt</Button><Button type="button" variant="outline" size="sm" onClick={() => { degistir(parcalar.filter((a) => a.id !== p.id)); setSecili(""); }}>Parçayı kaldır</Button></div>
      <Alan ad="Parça türü">{(id) => <select id={id} className={sinif} value={p.tur} onChange={(e) => guncelle(p.id, { tur: e.target.value as WidgetParcasi["tur"] })}>{Object.entries(PARCA_TURLERI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Alan>
      <Alan ad={p.tur === "metin" ? "Metin" : "Açıklama / erişilebilir etiket"}>{(id) => <Input id={id} maxLength={200} value={p.metin} onChange={(e) => guncelle(p.id, { metin: e.target.value })} />}</Alan>
      {p.tur !== "metin" && <>
        <Alan ad="Veri kaynağı">{(id) => <select id={id} className={sinif} value={p.kaynak} onChange={(e) => { const kaynak = e.target.value as Kaynak; guncelle(p.id, { kaynak, metrik: Object.keys(KAYNAKLAR[kaynak].alanlar).find((m) => metrikIzinli(m, islemIzni)) ?? "", payda: "" }); }}>{(Object.keys(KAYNAKLAR) as Kaynak[]).filter((k) => kaynakIzinli(k, islemIzni)).map((k) => <option key={k} value={k}>{KAYNAKLAR[k].ad}</option>)}</select>}</Alan>
        {(["metrik", ...(["oran", "halka", "cubuk"].includes(p.tur) ? ["payda"] : [])] as ("metrik" | "payda")[]).map((alan) => <Alan key={alan} ad={alan === "metrik" ? "Değer alanı" : "Toplam / payda alanı"}>{(id) => <select id={id} className={sinif} value={p[alan]} onChange={(e) => guncelle(p.id, { [alan]: e.target.value })}>{alan === "payda" && <option value="">Sabit hedef kullan</option>}{Object.entries(KAYNAKLAR[p.kaynak].alanlar).filter(([m]) => metrikIzinli(m, islemIzni)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Alan>)}
        {["oran", "halka", "cubuk"].includes(p.tur) && !p.payda && <Alan ad="Sabit hedef (para alanında kuruş)">{(id) => <Input id={id} type="number" min={1} max={1000000000} value={p.hedef} onChange={(e) => guncelle(p.id, { hedef: Number(e.target.value) })} />}</Alan>}
        {["deger", "oran", "rozet"].includes(p.tur) && <><div className="grid grid-cols-2 gap-2"><Alan ad="Ön ek">{(id) => <Input id={id} maxLength={40} value={p.onEk} onChange={(e) => guncelle(p.id, { onEk: e.target.value })} />}</Alan><Alan ad="Son ek">{(id) => <Input id={id} maxLength={40} value={p.sonEk} onChange={(e) => guncelle(p.id, { sonEk: e.target.value })} />}</Alan></div>
        <label className="flex gap-2 text-xs"><input type="checkbox" checked={p.isaret} onChange={(e) => guncelle(p.id, { isaret: e.target.checked })} />Pozitif değerde + göster</label></>}
      </>}
      <div className="grid grid-cols-2 gap-2"><Alan ad="Renk">{(id) => <select id={id} className={sinif} value={p.renk} onChange={(e) => guncelle(p.id, { renk: e.target.value as WidgetParcasi["renk"] })}>{Object.entries(PARCA_RENKLERI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Alan><Alan ad="Yazı boyutu (px)">{(id) => <Input id={id} type="number" min={10} max={64} value={p.boyut} onChange={(e) => guncelle(p.id, { boyut: Number(e.target.value) })} />}</Alan></div>
      <Alan ad="Hizalama">{(id) => <select id={id} className={sinif} value={p.hizalama} onChange={(e) => guncelle(p.id, { hizalama: e.target.value as WidgetParcasi["hizalama"] })}><option value="sol">Sol</option><option value="orta">Orta</option><option value="sag">Sağ</option></select>}</Alan>
      <div className="grid grid-cols-2 gap-2">{(["x", "y", "w", "h"] as const).map((alan) => <Alan key={alan} ad={{ x: "Sütun (1–12)", y: "Satır (1–12)", w: "Genişlik", h: "Yükseklik" }[alan]}>{(id) => <Input id={id} type="number" min={1} max={12} value={p[alan] + (alan === "x" || alan === "y" ? 1 : 0)} onChange={(e) => guncelle(p.id, { [alan]: Number(e.target.value) - (alan === "x" || alan === "y" ? 1 : 0) })} />}</Alan>)}</div>
    </div>}
    {hata && <p role="alert" className="text-xs text-destructive">{hata}</p>}
  </div>;
}
