/** Prim ekranının okuma ağırlıklı sekmeleri: ay özeti, eşleştirme, değişiklikler, mağazalar, online, bölge müdürü primi, belge ortalaması, iade, sayım. */
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import type { PrimAyi, PrimEslesmeyen, PrimKisiSatiri, PrimMagazaGirdisi, PrimMagazaSatiri, PrimSayimHareketi } from "../../../../shared/api";
import { CokluSecim } from "@/components/CokluSecim";
import { Secim } from "@/components/Secim";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hataMesaji } from "@/lib/bicim";
import { donemAdi } from "@/lib/donem";
import { cn } from "@/lib/utils";
import { DurumRozeti, KpiKart } from "../yanhaklar/YanHaklarOrtak";
import { Bos, gorevAdi, hucreBasligi, hucreDegeri, hucreMetni, Kart, KisiSec, kurusOku, MAGAZA_TURLERI, oran, PRIM_TURLERI, rotasyonGorevleriOlustur, sayiMetni, sayiOku, Tablo, tam, tdN, tdS, thN, thS, yuzde } from "./ortak";
import { useVeriTazele } from "@/lib/tazele";

export type PrimSekmesi = "ozet" | "odeme" | "mkd" | "tablo" | "kota" | "eslesme" | "degisiklik" | "magaza" | "online" | "bolge" | "iade" | "sayim" | "parametre" | "simulasyon" | "belge";
interface SekmeProps { veri: PrimAyi; yaz: boolean; yenile: () => Promise<void>; kisiAc: (id: number) => void; git: (s: PrimSekmesi) => void }
const isle = async (f: () => Promise<unknown>, tamam?: string): Promise<boolean> => { try { await f(); if (tamam) toast.success(tamam); return true; } catch (e) { toast.error(hataMesaji(e)); return false; } };

const KONTROL_SEKMESI: Record<string, PrimSekmesi> = { eslesmeyen: "eslesme", sebep: "degisiklik", "cift-bordro": "odeme", "sayim-secimi": "tablo", "bolge-primsiz": "bolge", "kota-toplami": "kota", "kota-satis": "kota", "kasa-rotasyon": "mkd", "kotali-mudur": "tablo", "mudursuz-magaza": "mkd" };
export function Ozet({ veri, yaz, yenile, kisiAc, git }: SekmeProps) {
  const o = veri.ozet, durduran = o.kontroller.filter((k) => k.seviye === "DURDURUR" && k.adet).reduce((t, k) => t + k.adet, 0), fark = o.toplamKurus - o.kuralToplamKurus;
  const [acik, setAcik] = useState<string | null>(null);
  const [seciliMudur, setSeciliMudur] = useState<Record<number, number>>({});
  const turler = useMemo(() => {
    const h = new Map<string, number>();
    for (const k of veri.kisiler) for (const s of k.sonuc.satirlar) h.set(PRIM_TURLERI[s.tur]!, (h.get(PRIM_TURLERI[s.tur]!) ?? 0) + s.kurus);
    return [...h].filter(([, t]) => t).sort((a, b) => b[1] - a[1]);
  }, [veri.kisiler]);
  const enCok = Math.max(1, ...turler.map(([, t]) => Math.abs(t))), esik = Number(veri.parametre.magazaEsik);
  const rotasyonUyarilari = veri.kisiler.filter((k) => k.rotasyonUyarisi !== null);
  const kotaliMudurler = veri.kisiler.filter((k) => k.kotaliMudurUyarisi);
  const rotasyonUygula = (k: PrimKisiSatiri, mod: "bol" | { magazaId: number }) =>
    void isle(
      () => window.api["prim:gorev"](veri.yil, veri.ay, k.personelId, rotasyonGorevleriOlustur(k, mod)),
      `${k.adSoyad}: rotasyon prim görevi güncellendi`,
    ).then((ok) => (ok ? yenile() : undefined));
  const mudurAtaUygula = (magazaId: number, personelId: number, magazaAd: string) =>
    void isle(
      () => window.api["prim:mudurAta"](veri.yil, veri.ay, magazaId, personelId),
      `${magazaAd} için müdür atandı; Prim tablosundan çarpanını düzenleyebilirsiniz`,
    ).then((ok) => (ok ? yenile() : undefined));
  const kisiAdi = (id: number) => [...veri.kisiler.map((k) => ({ id: k.personelId, ad: k.adSoyad })), ...veri.digerKisiler].find((x) => x.id === id)?.ad ?? `#${id}`;
  return (
    <div className="space-y-3 overflow-auto">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiKart etiket="Ödenecek net toplam" deger={`${tam(o.netKurus)} TL`} alt="TEŞVİK PRİMİ, 2. ödeme" />
        <KpiKart etiket="Prim alan" deger={`${o.primliSayisi} kişi`} alt={`${o.kisiSayisi} kişiden`} />
        <KpiKart etiket="Elle değişen" deger={`${o.degisenSayisi} kişi`} alt={`kuraldan ${fark > 0 ? "+" : ""}${tam(fark)} TL`} />
        <KpiKart etiket="Gönderimi durduran eksik" deger={durduran ? String(durduran) : "Yok"} ton={durduran ? "uyari" : "yesil"} alt={durduran ? "aşağıda listeli" : "gönderime hazır"} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Kart baslik="Göndermeden önce">
          <ul className="divide-y text-sm">
            {o.kontroller.map((k) => (
              <li key={k.kod} className="px-4 py-2">
                <button type="button" className="flex w-full items-center justify-between gap-3 text-left disabled:cursor-default" disabled={!k.adet} aria-expanded={acik === k.kod} onClick={() => setAcik(acik === k.kod ? null : k.kod)}>
                  <span>{k.metin}</span>
                  <DurumRozeti ton={!k.adet ? "yesil" : k.seviye === "DURDURUR" ? "tehlike" : "uyari"}>{k.adet ? `${k.adet} · ${k.seviye === "DURDURUR" ? "durdurur" : "uyarı"}` : "Yok"}</DurumRozeti>
                </button>
                {acik === k.kod && (
                  <div className="mt-2 max-h-44 overflow-auto rounded border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                    {k.ayrinti.map((a, i) => <div key={i}>{a}</div>)}
                    {k.adet > k.ayrinti.length && <div>… ve {k.adet - k.ayrinti.length} satır daha</div>}
                    {KONTROL_SEKMESI[k.kod] && <Button size="sm" variant="outline" className="mt-2 h-7 text-xs" onClick={() => git(KONTROL_SEKMESI[k.kod]!)}>İlgili sekmeye git</Button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Kart>
        <div className="space-y-3">
          <Kart baslik="Toplamı oluşturan primler" sag={<small className="text-muted-foreground">TL</small>}>
            <div className="space-y-1.5 px-4 py-3 text-sm">
              {turler.map(([ad, t]) => <div key={ad} className="grid grid-cols-[140px_1fr_100px] items-center gap-3"><span>{ad}</span><span className="h-2 rounded bg-muted"><i className="block h-2 rounded bg-primary" style={{ width: `${(Math.max(0, t) / enCok) * 100}%` }} /></span><b className="text-right tabular">{tam(t)}</b></div>)}
              <div className="flex justify-between border-t pt-1.5"><span>Sayım kesintisi</span><b className="tabular text-red-700 dark:text-red-400">{o.sayimKurus ? `−${tam(o.sayimKurus)}` : "0"}</b></div>
            </div>
          </Kart>
          <Kart baslik="Mağaza başarısı" sag={<small className="text-muted-foreground">çizgi: {yuzde(veri.parametre.magazaEsik)} eşiği</small>}>
            <div className="max-h-72 space-y-1.5 overflow-auto px-4 py-3 text-sm">
              {veri.magazalar.filter((m) => m.kotaKurus > 0).map((m) => { const y = Number(m.yuzde); return (
                <div key={m.id} className="grid grid-cols-[140px_1fr_52px] items-center gap-3"><span className="truncate" title={m.ad}>{m.ad}</span><span className="relative h-2 rounded bg-muted"><i className={cn("block h-2 rounded", y < esik ? "bg-red-500" : "bg-emerald-600")} style={{ width: `${Math.max(0, Math.min(y / 1.3, 1)) * 100}%` }} /><s className="absolute -top-0.5 h-3 w-px bg-foreground/60" style={{ left: `${(esik / 1.3) * 100}%` }} /></span><b className="text-right tabular">{yuzde(m.yuzde)}</b></div>); })}
            </div>
          </Kart>
        </div>
      </div>

      {rotasyonUyarilari.length > 0 && (
        <Kart baslik={`Kasa / Depo %20 Rotasyon Uyarıları (${rotasyonUyarilari.length})`} sag={<small className="text-muted-foreground">Gün oranlı bölme veya tek mağaza seçebilirsiniz</small>}>
          <ul className="divide-y text-sm">
            {rotasyonUyarilari.map((k) => {
              const r = k.rotasyonUyarisi!;
              const eslesenYerler = r.yerler.filter((y) => y.magazaId !== null);
              return (
                <li key={k.personelId} className="flex flex-col gap-2 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-0.5">
                    <button type="button" className="font-medium hover:underline" onClick={() => kisiAc(k.personelId)}>{k.adSoyad}</button>
                    <div className="text-xs text-muted-foreground">
                      Kadro dışı: <b>%{Math.round(r.disOran * 100)}</b> ({r.disGun}/{r.toplamGun} gün) · {r.yerler.map((y) => `${y.ad}: ${y.gun} gün${y.magazaYuzde ? ` (${yuzde(y.magazaYuzde)})` : ""}${y.kadroMu ? " [kadro]" : ""}`).join(" · ")}
                    </div>
                  </div>
                  {yaz && eslesenYerler.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {eslesenYerler.length > 1 && <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => rotasyonUygula(k, "bol")}>Gün oranlı böl</Button>}
                      {eslesenYerler.filter((y) => !y.kadroMu).map((y) => (
                        <Button key={y.lokasyonId} size="sm" variant="outline" className="h-7 text-xs" onClick={() => rotasyonUygula(k, { magazaId: y.magazaId! })}>
                          Tümü: {y.ad}{y.magazaYuzde ? ` (${yuzde(y.magazaYuzde)})` : ""}
                        </Button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Kart>
      )}

      {veri.mudursuzMagazalar.length > 0 && (
        <Kart baslik={`Müdürü Olmayan Mağazalar (${veri.mudursuzMagazalar.length})`} sag={<small className="text-muted-foreground">Bu ay için geçici müdür atayabilirsiniz</small>}>
          <ul className="divide-y text-sm">
            {veri.mudursuzMagazalar.map((m) => {
              const secilen = seciliMudur[m.magazaId];
              return (
                <li key={m.magazaId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                  <div>
                    <span className="font-medium">{m.ad}</span>
                    <span className="ml-2 text-xs text-muted-foreground tabular">Başarı {yuzde(m.yuzde)}</span>
                  </div>
                  {yaz && (
                    <div className="flex flex-wrap items-center gap-2">
                      <KisiSec veri={veri} className="w-52" yerTutucu="Personel seçin…" sec={(pid) => setSeciliMudur((e) => ({ ...e, [m.magazaId]: pid }))} />
                      {secilen && <span className="text-xs text-muted-foreground">{kisiAdi(secilen)}</span>}
                      <Button size="sm" variant="outline" className="h-8 text-xs" disabled={!secilen} onClick={() => secilen && mudurAtaUygula(m.magazaId, secilen, m.ad)}>Bu ay müdür ata</Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Kart>
      )}

      {kotaliMudurler.length > 0 && (
        <Kart baslik={`Kotası Olan Müdürler (${kotaliMudurler.length})`}>
          <ul className="divide-y text-sm">
            {kotaliMudurler.map((k) => (
              <li key={k.personelId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                <div>
                  <span className="font-medium">{k.adSoyad}</span>
                  <span className="ml-2 text-xs text-muted-foreground tabular">Kota {tam(k.kotaKurus)} TL — Bu müdürün kotası var, çarpanını kontrol edin</span>
                </div>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => kisiAc(k.personelId)}>Tabloda aç</Button>
              </li>
            ))}
          </ul>
        </Kart>
      )}
    </div>
  );
}

const TUR_ADI = { satis: "Satış", kota: "Kota", online: "Online" } as const;
export function Eslestirme({ veri, yaz, yenile }: SekmeProps) {
  const bagla = (e: PrimEslesmeyen, s: Parameters<typeof window.api["prim:eslestir"]>[4]) => void isle(() => window.api["prim:eslestir"](veri.yil, veri.ay, e.tur, e.id, s)).then((ok) => (ok ? yenile() : undefined));
  return (
    <Kart className="flex min-h-0 flex-col" baslik={`Bekleyen satırlar: ${veri.eslesmeyenler.length}`} sag={veri.yoksayilan > 0 && <Button size="sm" variant="outline" disabled={!yaz} onClick={() => void isle(() => window.api["prim:yoksaymayiKaldir"](veri.yil, veri.ay)).then((ok) => (ok ? yenile() : undefined))}>Yok sayılan {veri.yoksayilan} satırı geri getir</Button>}>
      {veri.eslesmeyenler.length ? (
        <Tablo basliklar={<><th className={thS}>Liste</th><th className={thS}>Sicil / kod</th><th className={thS}>Dosyadaki ad</th><th className={thS}>Mağaza</th><th className={thN}>Tutar (TL)</th><th className={thS}>Eşleştir</th><th /></>}>
          {veri.eslesmeyenler.map((e) => {
            const oneri = e.oneriPersonelId ? [...veri.kisiler.map((k) => ({ id: k.personelId, ad: k.adSoyad })), ...veri.digerKisiler].find((k) => k.id === e.oneriPersonelId) : undefined;
            return (
              <tr key={`${e.tur}${e.id}`}>
                <td className={tdS}>{TUR_ADI[e.tur]}</td><td className={cn(tdS, "tabular")}>{e.sicil || "–"}</td><td className={tdS}>{e.ad || "–"}{e.durumNotu && <small className="block text-amber-700 dark:text-amber-400">{e.durumNotu}</small>}</td><td className={tdS}>{e.magazaAd || "–"}</td>
                <td className={tdN}>{e.tur === "online" && !e.kurus ? `${e.adet} ürün` : tam(e.kurus)}</td>
                <td className={tdS}>
                  <div className="flex flex-wrap items-center gap-2">
                    {e.kisiYok && oneri && <Button size="sm" variant="outline" disabled={!yaz} onClick={() => bagla(e, { personelId: oneri.id })}>{oneri.ad}</Button>}
                    {e.kisiYok && yaz && <KisiSec veri={veri} className="w-52" sec={(id) => bagla(e, { personelId: id })} />}
                    {e.magazaYok && <Secim className="w-52" deger={null} yerTutucu="Mağaza seçin" devreDisi={!yaz} degisti={(v) => v && bagla(e, { magazaId: Number(v) })} secenekler={veri.magazalar.map((m) => ({ deger: String(m.id), etiket: m.ad }))} />}
                  </div>
                </td>
                <td className={tdN}><Button size="sm" variant="ghost" disabled={!yaz} title="Bu satır prim hesabına girmesin" onClick={() => bagla(e, { yoksay: true })}>Yok say</Button></td>
              </tr>);
          })}
        </Tablo>
      ) : <Bos>Bütün satırların kişisi ve mağazası bulundu.</Bos>}
    </Kart>
  );
}

export function Degisiklikler({ veri, kisiAc }: SekmeProps) {
  const l = veri.kisiler.filter((k) => k.degisiklikler.length), ml = veri.magazalar.filter((m) => m.elleYuzde), fark = veri.kisiler.reduce((t, k) => t + k.sonuc.toplamKurus - k.sonuc.kuralToplamKurus, 0);
  return (
    <Kart className="flex min-h-0 flex-col" baslik={`Kural dışında verilen: ${fark > 0 ? "+" : ""}${tam(fark)} TL`} sag={<small className="text-muted-foreground">Kime, ne kadar, niçin</small>}>
      {ml.length > 0 && <ul className="divide-y border-b text-sm">{ml.map((m) => <li key={m.id} className="px-4 py-2"><b className="font-medium">{m.ad}</b> mağaza yüzdesi: {yuzde(m.kuralYuzde)} yerine {yuzde(m.yuzde)}. {m.elleYuzdeSebep} <small className="text-muted-foreground">({m.elleYuzdeKaydeden}, mağazadaki herkes için)</small></li>)}</ul>}
      {l.length || ml.length ? (
        <Tablo basliklar={<><th className={thS}>Kime</th><th className={thS}>Değişen</th><th className={thN}>Kural</th><th className={thN}>Verilen</th><th className={thN}>Fark (TL)</th><th className={thS}>Niçin</th><th className={thS}>Kaydeden</th></>}>
          {l.map((k) => { const d0 = k.degisiklikler.reduce((a, b) => (a.zaman > b.zaman ? a : b)), f = k.sonuc.toplamKurus - k.sonuc.kuralToplamKurus; return (
            <tr key={k.personelId} className="align-top">
              <td className={tdS}><button type="button" className="text-left font-medium hover:underline" onClick={() => kisiAc(k.personelId)}>{k.adSoyad}</button><small className="block text-muted-foreground">{k.gorevler.map((g) => gorevAdi(g.gorev)).join(", ")}</small></td>
              <td className={tdS}>{k.degisiklikler.map((d) => <div key={`${d.hucre}${d.magazaId}`}>{hucreBasligi(d.hucre)}{d.magazaId ? `, ${veri.magazalar.find((m) => m.id === d.magazaId)?.ad ?? ""}` : ""} <small className="text-muted-foreground">{hucreMetni(d.hucre, d.kural)} yerine {hucreMetni(d.hucre, d.verilen)}</small>{d.kuralDegisti && <DurumRozeti ton="uyari" className="ml-1">kural sonradan değişti</DurumRozeti>}</div>)}</td>
              <td className={tdN}>{tam(k.sonuc.kuralToplamKurus)}</td><td className={tdN}>{tam(k.sonuc.toplamKurus)}</td><td className={cn(tdN, "font-semibold")}>{f > 0 ? "+" : ""}{tam(f)}</td>
              <td className={tdS}>{d0.sebep || k.degisiklikler.find((d) => d.sebep)?.sebep || <b className="text-red-700 dark:text-red-400">Sebep yazılmadı</b>}</td>
              <td className={cn(tdS, "text-xs text-muted-foreground")}>{d0.kaydeden}<br />{new Date(d0.zaman).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</td>
            </tr>); })}
        </Tablo>
      ) : <Bos>Bu ay kural dışında verilen prim yok.</Bos>}
    </Kart>
  );
}

export function Magazalar({ veri, yaz, yenile }: SekmeProps) {
  const [duzen, setDuzen] = useState<PrimMagazaSatiri | "yeni" | null>(null);
  return (
    <Kart className="flex min-h-0 flex-col" baslik={`${veri.magazalar.length} mağaza ve satış noktası`} sag={yaz && <Button size="sm" variant="outline" onClick={() => setDuzen("yeni")}>Mağaza ekle</Button>}>
      {veri.magazalar.length ? (
        <Tablo basliklar={<><th className={thS}>Mağaza</th><th className={thS}>Bölge</th><th className={thS}>Tür</th><th className={thN}>Ciro (TL)</th><th className={thN}>Kota (TL)</th><th className={thN}>Başarı</th><th className={thN}>Müdür çarpanı</th><th className={thN}>Kasa, depo (TL)</th><th className={thN}>Belge ort.</th><th className={thN}>Belge primi (TL)</th><th /></>}>
          {veri.magazalar.map((m) => { const y = Number(m.yuzde); return (
            <tr key={m.id}>
              <td className={tdS}><b className="font-medium">{m.ad}</b>{m.franchise && <DurumRozeti ton="uyari" className="ml-1.5">Franchise</DurumRozeti>}{m.lokasyonId === null && m.tur !== "CADIR" && !m.franchise && <small className="block text-amber-700 dark:text-amber-400">Lokasyon kaydı bulunamadı, kadro bağlanmaz</small>}</td>
              <td className={tdS}>{m.bolge ?? "–"}</td><td className={tdS}>{MAGAZA_TURLERI.find(([k]) => k === m.tur)?.[1]}{m.tur === "KOTASIZ" && ` (${veri.parametre.kotasiz[m.kotasizTablo]?.ad ?? "?"})`}</td>
              <td className={tdN}>{tam(m.ciroKurus)}</td><td className={tdN}>{tam(m.kotaKurus)}</td>
              <td className={cn(tdN, "font-semibold", !m.kotaKurus ? "text-muted-foreground" : y < Number(veri.parametre.magazaEsik) ? "text-red-700 dark:text-red-400" : y >= 1 ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>{m.elleYuzde ? <span className="rounded bg-[#f5c400]/30 px-1.5 py-0.5" title={`Hesaplanan ${yuzde(m.kuralYuzde)}. ${m.elleYuzdeSebep}`}>{yuzde(m.yuzde)}</span> : m.kotaKurus ? yuzde(m.yuzde) : "–"}</td>
              <td className={tdN}>{oran(m.mudurCarpani)}</td><td className={tdN}>{tam(m.kasaKurus)}</td><td className={tdN}>{m.belge ? oran(m.belge) : "–"}</td><td className={tdN}>{tam(m.belgePrimiKurus)}</td>
              <td className={tdN}>{yaz && <Button size="sm" variant="ghost" onClick={() => setDuzen(m)}>Düzenle</Button>}</td>
            </tr>); })}
        </Tablo>
      ) : <Bos>Mağaza kotası ve satış dosyasını alınca liste dolar.</Bos>}
      {duzen && <MagazaPenceresi veri={veri} magaza={duzen === "yeni" ? null : duzen} kapat={() => setDuzen(null)} yazildi={yenile} />}
    </Kart>
  );
}

function MagazaPenceresi({ veri, magaza: m, kapat, yazildi }: { veri: PrimAyi; magaza: PrimMagazaSatiri | null; kapat: () => void; yazildi: () => Promise<void> }) {
  const [f, setF] = useState({ ad: m?.ad ?? "", bolge: m?.bolge ?? "", tur: m?.tur ?? "NORMAL", tablo: String(m?.kotasizTablo ?? 0), franchise: !!m?.franchise, ciro: tam(m?.ciroKurus ?? 0), kota: tam(m?.kotaKurus ?? 0), urun: m?.urunAdedi?.toString() ?? "", fatura: m?.faturaAdedi?.toString() ?? "", ort: m?.belgeOrt ? oran(m.belgeOrt) : "", yuzde: m?.elleYuzde ? oran(String(Number(m.elleYuzde) * 100)) : "", sebep: m?.elleYuzdeSebep ?? "", lok: m?.lokasyonId ? String(m.lokasyonId) : null as string | null });
  const [lokasyonlar, setLokasyonlar] = useState<Array<{ id: number; ad: string }>>([]);
  useEffect(() => { window.api["kayit:liste"]("lokasyon", {}, ["ad"]).then((l) => setLokasyonlar(l.map((x) => ({ id: x.id, ad: x.ad })))).catch(() => setLokasyonlar([])); }, []);
  const alan = (k: "ad" | "bolge" | "ciro" | "kota" | "urun" | "fatura" | "ort" | "yuzde" | "sebep", etiket: string, sayi = true) => <label className="text-xs">{etiket}<Input className={cn("h-8", sayi && "text-right tabular")} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} list={k === "bolge" ? "prim-bolgeler" : undefined} /></label>;
  const kaydet = async () => {
    const ok = await isle(async () => {
      const adet = (s: string) => (s.trim() ? Number(sayiOku(s)) : null);
      const g: PrimMagazaGirdisi = {
        id: m?.id ?? null, ad: f.ad, bolge: f.bolge || null, tur: f.tur, kotasizTablo: Number(f.tablo), franchise: f.franchise, lokasyonId: f.lok ? Number(f.lok) : null, urunAdedi: adet(f.urun), faturaAdedi: adet(f.fatura), belgeOrt: f.ort.trim() ? sayiOku(f.ort) : null,
        elleYuzde: hucreDegeri("myz", f.yuzde), elleYuzdeSebep: f.sebep,
        // Ekranda tam TL gösterilir; dokunulmayan tutarın kuruşu korunur
        ciroKurus: m && f.ciro === tam(m.ciroKurus) ? m.ciroKurus : kurusOku(f.ciro), kotaKurus: m && f.kota === tam(m.kotaKurus) ? m.kotaKurus : kurusOku(f.kota),
      };
      await window.api["prim:magaza"](veri.yil, veri.ay, g);
    });
    if (ok) { kapat(); await yazildi(); }
  };
  return (
    <Dialog open onOpenChange={(a) => !a && kapat()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>{m ? m.ad : "Yeni mağaza"}</DialogTitle><DialogDescription>Tür, bölge ve lokasyon sonraki aylara taşınır. Ciro, kota ve belge bilgisini sonraki dosya aktarımı yeniden yazar.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          {alan("ad", "Mağaza adı", false)}{alan("bolge", "Bölge (müdürün adı)", false)}
          <datalist id="prim-bolgeler">{veri.bolgeler.map((b) => <option key={b.bolge} value={b.bolge} />)}</datalist>
          <label className="text-xs">Tür<Secim deger={f.tur} degisti={(v) => v && setF({ ...f, tur: v as typeof f.tur })} secenekler={MAGAZA_TURLERI.map(([deger, etiket]) => ({ deger, etiket }))} /></label>
          {f.tur === "KOTASIZ" ? <label className="text-xs">Kullandığı oran tablosu<Secim deger={f.tablo} degisti={(v) => v && setF({ ...f, tablo: v })} secenekler={veri.parametre.kotasiz.map((k, i) => ({ deger: String(i), etiket: k.ad }))} /></label> : <span />}
          <label className="col-span-2 flex items-center gap-2 text-xs">
            <input type="checkbox" className="size-4 accent-primary" checked={f.franchise} onChange={(e) => setF({ ...f, franchise: e.target.checked })} />
            Franchise mağaza (eşleşmeyen satışları ayrı blokta gösterilir, müdürsüz/kotasız uyarısı vermez)
          </label>
          <label className="col-span-2 text-xs">Programdaki lokasyon (kadro buradan bağlanır)<Secim deger={f.lok} bos="Bağlı değil" degisti={(v) => setF({ ...f, lok: v })} secenekler={lokasyonlar.map((l) => ({ deger: String(l.id), etiket: l.ad }))} /></label>
          {alan("ciro", "Ciro (TL)")}{alan("kota", "Kota (TL)")}{alan("urun", "Satılan ürün adedi")}{alan("fatura", "Fatura adedi")}{alan("ort", "Belge ortalaması (adetler boşsa)")}<span />
          <div className="col-span-2 grid grid-cols-[1fr_2fr] gap-3 border-t pt-3">
            {alan("yuzde", `Mağaza yüzdesini elle ver (%)${m ? `, hesaplanan ${yuzde(m.kuralYuzde)}` : ""}`)}{alan("sebep", "Neden değiştirildi?", false)}
            <p className="col-span-2 text-xs text-muted-foreground">Mağazadaki herkesin primini etkiler, bölge müdürünün hesabını etkilemez. Boş bırakınca hesaplanan yüzde kullanılır.</p>
          </div>
        </div>
        <DialogFooter><Button variant="outline" onClick={kapat}>Vazgeç</Button><Button disabled={!f.ad.trim() || (!!f.yuzde.trim() && !f.sebep.trim())} onClick={() => void kaydet()}>Kaydet</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Online({ veri, kisiAc, git }: SekmeProps) {
  const l = veri.kisiler.filter((k) => k.onlineUrun || k.onlineKusurlu || Number(k.sonuc.hucreler.onl?.deger ?? 0)), p = veri.parametre, bekleyen = veri.eslesmeyenler.filter((e) => e.tur === "online").length;
  return (
    <Kart className="flex min-h-0 flex-col" baslik="Online paket" sag={<small className="text-muted-foreground">Çıkan ürün × {tam(p.onlineUrunKurus)} TL − kusurlu sipariş × {tam(p.onlineKusurluKurus)} TL</small>}>
      {bekleyen > 0 && <p className="border-b px-4 py-2 text-sm text-amber-700 dark:text-amber-400">{bekleyen} satırın kişisi bulunamadı. <button type="button" className="underline" onClick={() => git("eslesme")}>Eşleştir</button></p>}
      {l.length ? (
        <Tablo basliklar={<><th className={thS}>Kişi</th><th className={thN}>Ürün</th><th className={thN}>Kusurlu sipariş</th><th className={thN}>Prim (TL)</th></>}>
          {l.map((k) => <tr key={k.personelId}><td className={tdS}><button type="button" className="hover:underline" onClick={() => kisiAc(k.personelId)}>{k.adSoyad}</button></td><td className={tdN}>{k.onlineUrun}</td><td className={cn(tdN, k.onlineKusurlu && "text-amber-700 dark:text-amber-400")}>{k.onlineKusurlu}</td><td className={tdN}>{tam(Number(k.sonuc.hucreler.onl?.deger ?? 0))}</td></tr>)}
        </Tablo>
      ) : <Bos>Online listesi henüz alınmadı. E-Ticaret prim dosyasını sonradan da alabilirsiniz.</Bos>}
    </Kart>
  );
}

/** Bölge ve alan müdürü primi: her bölgenin hesabı (ücret × çarpan, mağaza farkı, sepet), reel ve destek mağaza yönetimi. */
export function BolgeMudurleri({ veri, yaz, yenile, kisiAc }: SekmeProps) {
  const [mesgul, setMesgul] = useState(false);
  const [acik, setAcik] = useState<string | null>(null);
  const [reelSecim, setReelSecim] = useState<Record<string, string[]>>({});
  const [destekSecim, setDestekSecim] = useState<Record<string, string | null>>({});
  const [destekNot, setDestekNot] = useState<Record<string, string>>({});
  const satirlar = veri.bolgeler.map((b) => ({ b, mudurler: veri.kisiler.filter((x) => x.gorevler.some((g) => g.gorev === "BOLGE" && g.bolge === b.bolge)) }));
  const toplam = satirlar.reduce((t, { mudurler }) => t + mudurler.reduce((s, k) => s + k.sonuc.netKurus, 0), 0);
  const toplamReel = veri.bolgeler.reduce((t, b) => t + b.reelMagazalar.length, 0);
  const toplamDestek = veri.bolgeler.reduce((t, b) => t + b.destekMagazalar.length, 0);
  const kalem = (k: PrimKisiSatiri, tur: string) => k.sonuc.satirlar.filter((s) => s.tur === tur).reduce((t, s) => t + s.kurus, 0);
  const esik = Number(veri.parametre.magazaEsik);

  const reelKaydet = (bolge: string, idler: string[]) =>
    void isle(
      () => window.api["prim:bolgeReelGuncelle"](veri.yil, veri.ay, bolge, idler.map(Number)),
      `${bolge}: reel mağaza listesi güncellendi`,
    ).then((ok) => (ok ? yenile() : undefined));

  const destekEkle = (bolge: string) => {
    const mid = destekSecim[bolge];
    if (!mid) return;
    void isle(
      () => window.api["prim:bolgeDestekEkle"](veri.yil, veri.ay, bolge, Number(mid), destekNot[bolge]?.trim() || ""),
      "Destek mağazası eklendi",
    ).then((ok) => {
      if (!ok) return;
      setDestekSecim((e) => ({ ...e, [bolge]: null }));
      setDestekNot((e) => ({ ...e, [bolge]: "" }));
      return yenile();
    });
  };

  const destekSil = (bolge: string, magazaId: number) =>
    void isle(
      () => window.api["prim:bolgeDestekSil"](veri.yil, veri.ay, bolge, magazaId),
      "Destek mağazası kaldırıldı",
    ).then((ok) => (ok ? yenile() : undefined));

  const acToggle = (bolge: string, reelIds: number[]) => {
    if (acik === bolge) {
      setAcik(null);
      return;
    }
    setReelSecim((e) => ({ ...e, [bolge]: reelIds.map(String) }));
    setAcik(bolge);
  };

  return (
    <div className="space-y-3 overflow-auto">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiKart etiket="Bölge sayısı" deger={String(veri.bolgeler.length)} />
        <KpiKart etiket="Reel / Destek mağaza" deger={`${toplamReel} / ${toplamDestek}`} alt="Destek mağazaları hesabı etkilemez" />
        <KpiKart etiket="Bölge müdürü net primi" deger={`${tam(toplam)} TL`} />
        <KpiKart etiket="Alan müdürü" deger={String(veri.alanMudurleri.length)} />
      </div>

      <Kart className="flex min-h-0 flex-col" baslik={`${veri.bolgeler.length} bölge, toplam net ${tam(toplam)} TL`} sag={<div className="flex flex-wrap items-center gap-2">
        {yaz && <Button size="sm" variant="outline" disabled={mesgul} onClick={() => {
          if (!window.confirm("Parametreler'deki Bölge Müdürü gruplarını ve mağazalarını yalnız bu aya kopyala? Bu grupların mevcut aylık mağaza seçimleri yenilenir.")) return;
          setMesgul(true);
          void isle(async () => { const r = await window.api["prim:bolgeGruplarindanAl"](veri.yil, veri.ay); if (r.uyarilar.length) toast.warning(r.uyarilar.join(" · "), { duration: 15000 }); }, "Bölge müdürü grupları bu aya alındı").then(ok => ok ? yenile() : undefined).finally(() => setMesgul(false));
        }}>Bölge Müdürü gruplarından al</Button>}
        <small className="text-muted-foreground">Mağazalar bu aya kopyalanır; sonraki grup değişiklikleri ayı etkilemez.</small>
      </div>}>
        {satirlar.length ? (
          <Tablo basliklar={<><th className={thS}>Bölge müdürü</th><th className={thN}>Mağaza</th><th className={thN}>Ciro (TL)</th><th className={thN}>Kota (TL)</th><th className={thN}>Başarı</th><th className={thN}>Ücret × çarpan</th><th className={thN}>Bölge primi (TL)</th><th className={thN}>Mağaza farkı (TL)</th><th className={thN}>Belge ort.</th><th className={thN}>Sepet primi (TL)</th><th className={thN}>Net prim (TL)</th></>}>
            {satirlar.map(({ b, mudurler }) => {
              const reelIds = b.reelMagazalar.map((m) => m.magazaId);
              const destekIds = new Set(b.destekMagazalar.map((m) => m.magazaId));
              const destekAdaylari = veri.magazalar.filter((m) => m.bolge !== b.bolge && !destekIds.has(m.id));
              return (
                <Fragment key={b.bolge}>
                  {(mudurler.length ? mudurler : [null]).map((k, i) => { const ucret = k?.gorevler.find((g) => g.gorev === "BOLGE" && g.bolge === b.bolge)?.ucretKurus ?? 0, hucre = k?.sonuc.hucreler.bol; return (
                    <tr key={k?.personelId ?? "yok"} data-prim-bolge={b.bolge}>
                      <td className={tdS}>
                        <button type="button" className="flex items-center gap-1.5 text-left font-medium" aria-expanded={acik === b.bolge} onClick={() => acToggle(b.bolge, reelIds)}><ChevronRight className={cn("size-3.5 transition-transform", acik === b.bolge && "rotate-90")} />{b.bolge}</button>
                        {k ? <button type="button" className="block pl-5 text-xs text-muted-foreground hover:underline" onClick={() => kisiAc(k.personelId)}>{k.adSoyad}, dökümünü aç</button> : <small className="block pl-5 text-amber-700 dark:text-amber-400">Müdür eşleşmedi: Prim tablosunda kişiyi açıp görevini ve bölgesini seçin</small>}
                      </td>
                      <td className={tdN}>{i ? "" : <>{b.magazaSayisi}{b.destekMagazalar.length > 0 && <DurumRozeti ton="bilgi" className="ml-1.5">+{b.destekMagazalar.length} destek</DurumRozeti>}</>}</td>
                      <td className={tdN}>{i ? "" : tam(b.ciroKurus)}</td><td className={tdN}>{i ? "" : tam(b.kotaKurus)}</td><td className={cn(tdN, "font-semibold")}>{i ? "" : yuzde(b.yuzde)}</td>
                      <td className={tdN}>{k ? <><span className="text-muted-foreground">{tam(ucret)} ×</span> <span className={cn(hucre?.elle && "rounded bg-[#f5c400]/30 px-1")} title={hucre?.elle ? `Kural: ${oran(hucre.kural)}` : undefined}>{oran(hucre?.deger ?? b.carpan)}</span></> : oran(b.carpan)}</td>
                      <td className={tdN}>{k ? tam(kalem(k, "BOLGE")) : "–"}</td><td className={tdN}>{tam(b.farkKurus)}</td><td className={tdN}>{Number(b.belgeOrt) ? oran(b.belgeOrt) : "–"}</td><td className={tdN} title={`${b.sepetMagaza} mağaza eşiğin üstünde`}>{tam(b.sepetKurus)}</td>
                      <td className={cn(tdN, "font-semibold")}>{k ? tam(k.sonuc.netKurus) : "–"}</td>
                    </tr>); })}
                  {acik === b.bolge && (
                    <tr className="bg-muted/20">
                      <td colSpan={11} className="px-4 py-3">
                        <div className="grid gap-3 lg:grid-cols-2">
                          <div className="rounded-lg border bg-card p-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Reel Baktığı Mağazalar ({b.reelMagazalar.length})</h3>
                              {yaz && (
                                <div className="flex items-center gap-1.5">
                                  <CokluSecim
                                    className="w-52"
                                    deger={reelSecim[b.bolge] ?? reelIds.map(String)}
                                    degisti={(v) => setReelSecim((e) => ({ ...e, [b.bolge]: v }))}
                                    bos="Mağaza seçin"
                                    secenekler={veri.magazalar.map((m) => ({ deger: String(m.id), etiket: m.ad }))}
                                  />
                                  <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => reelKaydet(b.bolge, reelSecim[b.bolge] ?? reelIds.map(String))}>Reel mağazaları kaydet</Button>
                                </div>
                              )}
                            </div>
                            {b.reelMagazalar.length ? (
                              <table className="w-full text-xs">
                                <thead><tr className="border-b text-muted-foreground"><th className="py-1 text-left font-medium">Mağaza</th><th className="py-1 text-right font-medium">Ciro</th><th className="py-1 text-right font-medium">Kota</th><th className="py-1 text-right font-medium">Başarı</th><th className="py-1 text-right font-medium">Belge ort.</th></tr></thead>
                                <tbody className="divide-y">
                                  {b.reelMagazalar.map((m) => (
                                    <tr key={m.magazaId}>
                                      <td className="py-1.5 font-medium">{m.ad}</td>
                                      <td className="py-1.5 text-right tabular">{tam(m.ciroKurus)}</td>
                                      <td className="py-1.5 text-right tabular">{m.kotaKurus ? tam(m.kotaKurus) : "–"}</td>
                                      <td className={cn("py-1.5 text-right tabular", m.kotaKurus > 0 && Number(m.yuzde) < esik && "text-red-700 dark:text-red-400")}>{m.kotaKurus ? yuzde(m.yuzde) : "–"}</td>
                                      <td className="py-1.5 text-right tabular">{m.belge ? oran(m.belge) : "–"}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : <p className="text-xs text-muted-foreground">Bu bölgede reel mağaza yok.</p>}
                          </div>

                          <div className="rounded-lg border bg-card p-3 space-y-2">
                            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Destek Mağazaları ({b.destekMagazalar.length})</h3>
                            {b.destekMagazalar.length ? (
                              <table className="w-full text-xs">
                                <thead><tr className="border-b text-muted-foreground"><th className="py-1 text-left font-medium">Mağaza</th><th className="py-1 text-left font-medium">Reel bölge</th><th className="py-1 text-right font-medium">Başarı</th><th className="py-1 text-left font-medium">Not</th>{yaz && <th />}</tr></thead>
                                <tbody className="divide-y">
                                  {b.destekMagazalar.map((m) => (
                                    <tr key={m.id}>
                                      <td className="py-1.5 font-medium">{m.ad}</td>
                                      <td className="py-1.5 text-muted-foreground">{m.reelBolge ?? "–"}</td>
                                      <td className="py-1.5 text-right tabular">{m.kotaKurus ? yuzde(m.yuzde) : "–"}</td>
                                      <td className="py-1.5 text-muted-foreground">{m.not || "–"}</td>
                                      {yaz && <td className="py-1.5 text-right"><Button size="sm" variant="ghost" className="h-6 text-xs text-destructive" onClick={() => destekSil(b.bolge, m.magazaId)}>Kaldır</Button></td>}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : <p className="text-xs text-muted-foreground">Bu ay destek mağazası eklenmedi.</p>}
                            {yaz && (
                              <div className="flex flex-wrap items-center gap-1.5 border-t pt-2">
                                <Secim className="w-48" deger={destekSecim[b.bolge] ?? null} yerTutucu="Destek mağaza seç…" degisti={(v) => setDestekSecim((e) => ({ ...e, [b.bolge]: v }))} secenekler={destekAdaylari.map((m) => ({ deger: String(m.id), etiket: m.ad }))} />
                                <Input className="h-8 min-w-36 flex-1 text-xs" placeholder="Not (isteğe bağlı)" value={destekNot[b.bolge] ?? ""} onChange={(e) => setDestekNot((prev) => ({ ...prev, [b.bolge]: e.target.value }))} />
                                <Button size="sm" variant="outline" className="h-8 text-xs" disabled={!destekSecim[b.bolge]} onClick={() => destekEkle(b.bolge)}>Destek ekle</Button>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </Tablo>
        ) : <Bos>Bölge listesi henüz yok. Mağazalar sekmesinde mağazaların bölgesini seçin.</Bos>}
        <p className="border-t px-4 py-2 text-xs text-muted-foreground">Bölge başarısı, reel mağazaların ciro toplamı ÷ kota toplamıdır. Destek mağazaları takip içindir ve reel prim hesabını değiştirmez. Çarpanı değiştirmek için Prim tablosunda kişinin "Bölge ×" hücresini kullanın.</p>
      </Kart>

      <Kart baslik={`Alan Müdürleri (${veri.alanMudurleri.length})`}>
        {veri.alanMudurleri.length ? (
          <Tablo basliklar={<><th className={thS}>Ad Soyad</th><th className={thS}>Firma</th><th className={thS}>Unvan</th><th className={thN}>Ücret (TL)</th><th className={thN}>Prim günü</th><th /></>}>
            {veri.alanMudurleri.map((a) => (
              <tr key={a.personelId}>
                <td className={cn(tdS, "font-medium")}>{a.adSoyad}</td>
                <td className={tdS}>{a.firmaAd}</td>
                <td className={tdS}>{a.unvan}</td>
                <td className={tdN}>{tam(a.ucretKurus)}</td>
                <td className={tdN}>{a.primGunu}</td>
                <td className={tdN}><Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => kisiAc(a.personelId)}>Dökümü aç</Button></td>
              </tr>
            ))}
          </Tablo>
        ) : <Bos>Bu ay kadrosunda Alan Müdürü unvanlı personel bulunamadı.</Bos>}
      </Kart>
    </div>
  );
}

/** Belge ortalaması: satılan ürün ÷ fatura, mağaza müdürünün belge primi. */
export function BelgeOrtalamasi({ veri }: SekmeProps) {
  const [bolge, setBolge] = useState<string[]>([]), [sira, setSira] = useState<string | null>("yuksek");
  const l = veri.magazalar.filter((m) => m.tur !== "CADIR" && (!bolge.length || bolge.includes(m.bolge ?? "")))
    .sort((a, b) => (sira === "ad" ? 0 : (Number(b.belge ?? -1) - Number(a.belge ?? -1)) * (sira === "dusuk" && a.belge && b.belge ? -1 : 1)) || a.ad.localeCompare(b.ad, "tr"));
  const olan = l.filter((m) => m.belge), ort = olan.length ? olan.reduce((t, m) => t + Number(m.belge), 0) / olan.length : null, eksik = l.length - olan.length;
  const mudur = (id: number) => veri.kisiler.filter((k) => k.gorevler.some((g) => g.gorev === "MUDUR" && g.magazaId === id)).map((k) => k.adSoyad).join(", ");
  return (
    <Kart className="flex min-h-0 flex-col" baslik={ort === null ? "Belge ortalaması" : `${olan.length} mağazanın ortalaması ${oran(ort.toFixed(2))}`}
      sag={<div className="flex flex-wrap items-center gap-2"><CokluSecim className="w-48" deger={bolge} degisti={setBolge} bos="Tüm bölge müdürleri" secenekler={veri.bolgeler.map((b) => b.bolge)} /><Secim className="w-48" deger={sira} degisti={(v) => v && setSira(v)} secenekler={[{ deger: "yuksek", etiket: "En yüksekten" }, { deger: "dusuk", etiket: "En düşükten" }, { deger: "ad", etiket: "Mağaza adına göre" }]} /></div>}>
      {eksik > 0 && <p className="border-b px-4 py-2 text-sm text-amber-700 dark:text-amber-400">{eksik} mağazanın belge sayısı yok. Bu ayın satış raporu Satış Geçmişi'ne eski sürümde yüklendiyse raporu yeniden yükleyip onaylayın, sonra Dosya al penceresinden satışı yeniden alın.</p>}
      {l.length ? (
        <Tablo basliklar={<><th className={thS}>Mağaza</th><th className={thS}>Bölge müdürü</th><th className={thN}>Satılan ürün</th><th className={thN}>Fatura</th><th className={thN}>Belge ort.</th><th className={thS}>Mağaza müdürü</th><th className={thN}>Belge primi (TL)</th></>}>
          {l.map((m) => <tr key={m.id}><td className={cn(tdS, "font-medium")}>{m.ad}</td><td className={tdS}>{m.bolge ?? "–"}</td><td className={tdN}>{m.urunAdedi === null ? "–" : sayiMetni(m.urunAdedi)}</td><td className={tdN}>{m.faturaAdedi === null ? "–" : sayiMetni(m.faturaAdedi)}</td><td className={cn(tdN, "font-semibold")}>{m.belge ? oran(m.belge) : "–"}</td><td className={tdS}>{mudur(m.id) || "–"}</td><td className={tdN}>{m.belge ? tam(m.belgePrimiKurus) : "–"}</td></tr>)}
        </Tablo>
      ) : <Bos>Mağaza listesi henüz yok.</Bos>}
      <p className="border-t px-4 py-2 text-xs text-muted-foreground">Ortalama = satılan ürün ÷ fatura, iki basamağa aşağı kesilir. Çorap, hediye paketi, poşet, sarf ve iadeler sayılmaz. Prim basamakları: {veri.parametre.belge.filter((b) => b.kurus).map((b) => `${oran(b.esik)} ve üstü ${tam(b.kurus)} TL`).join(", ")}.</p>
    </Kart>
  );
}

export function Iade({ veri, kisiAc }: SekmeProps) {
  const l = veri.kisiler.filter((k) => k.bordroda && k.iadeKendiKurus + k.iadeBaskaKurus > 0).map((k) => ({ k, o: k.satisKurus ? (k.iadeKendiKurus + k.iadeBaskaKurus) / k.satisKurus : null })).sort((a, b) => (b.o ?? 9) - (a.o ?? 9));
  return (
    <Kart className="flex min-h-0 flex-col" baslik="Çalışan satıcılarda iade" sag={<small className="text-muted-foreground">En yüksek orandan düşüğe</small>}>
      {l.length ? (
        <Tablo basliklar={<><th className={thS}>Kişi</th><th className={thS}>Mağaza</th><th className={thN}>Satış (TL)</th><th className={thN}>Kendi mağazasında iade</th><th className={thN}>Başka mağazada iade</th><th className={thN}>İade oranı</th></>}>
          {l.map(({ k, o }) => <tr key={k.personelId}><td className={tdS}><button type="button" className="hover:underline" onClick={() => kisiAc(k.personelId)}>{k.adSoyad}</button></td><td className={tdS}>{veri.magazalar.find((m) => m.id === k.gorevler[0]?.magazaId)?.ad ?? "–"}</td><td className={tdN}>{tam(k.satisKurus)}</td><td className={tdN}>{tam(k.iadeKendiKurus)}</td><td className={tdN}>{tam(k.iadeBaskaKurus)}</td><td className={cn(tdN, "font-semibold", (o ?? 1) > 0.1 && "text-red-700 dark:text-red-400")}>{o === null ? "satış yok" : `%${(o * 100).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`}</td></tr>)}
        </Tablo>
      ) : <Bos>Bu ay iade kaydı yok.</Bos>}
      <p className="border-t px-4 py-2 text-xs text-muted-foreground">Kendi mağazasındaki iade cirodan düşer. Başka mağazaya gelen iade primi azaltmaz, burada bilgi olarak görünür.</p>
    </Kart>
  );
}

export function Sayim({ veri, yaz, yenile }: SekmeProps) {
  const [d, setD] = useState<{ bakiyeler: Array<{ personelId: number; adSoyad: string; bakiyeKurus: number }>; hareketler: PrimSayimHareketi[] } | null>(null);
  const [secili, setSecili] = useState<{ id: number; ad: string } | null>(null);
  const [tutar, setTutar] = useState(""), [aciklama, setAciklama] = useState("");
  const yukle = useCallback(async () => { try { setD(await window.api["prim:sayim"]()); } catch (e) { toast.error(hataMesaji(e)); } }, []);
  useEffect(() => { void yukle(); }, [yukle]);
  useVeriTazele(yukle);
  const ad = (id: number) => veri.kisiler.find((k) => k.personelId === id)?.adSoyad ?? veri.digerKisiler.find((k) => k.id === id)?.ad ?? "Kişi";
  const ekle = async () => {
    if (!secili) return;
    if (await isle(() => window.api["prim:sayimEkle"](secili.id, kurusOku(tutar), aciklama), "Sayım kaydı eklendi")) { setSecili(null); setTutar(""); setAciklama(""); await Promise.all([yukle(), yenile()]); }
  };
  const borclu = d?.bakiyeler.filter((b) => b.bakiyeKurus) ?? [];
  return (
    <div className="grid min-h-0 gap-3 overflow-auto lg:grid-cols-2">
      <Kart baslik={`Güncel borç defteri: ${tam(borclu.reduce((t, b) => t + b.bakiyeKurus, 0))} TL`} sag={<small className="text-muted-foreground">{borclu.length} kişi</small>}>
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs"><p className="flex-1 text-muted-foreground">Bu defter günceldir. Ayın hesabındaki borç kopyası kendiliğinden değişmez; güncel bakiyeyi almak için ayrıca yenileyin.</p>{yaz && veri.ayModu.yalitilmis && <Button size="sm" variant="outline" onClick={() => {
          if (window.confirm("Yalnız bu ayın sayım borcu kopyası güncel bakiyeyle yenilensin mi?")) void isle(() => window.api["prim:ayBorcYenile"](veri.yil, veri.ay), "Bu ayın borç kopyası yenilendi").then(ok => ok ? yenile() : undefined);
        }}>Bu ayın borçlarını yenile</Button>}</div>
        {yaz && (
          <div className="grid gap-2 border-b px-4 py-3 text-xs sm:grid-cols-[1.4fr_90px_1.4fr_auto]">
            {secili ? <button type="button" className="h-8 truncate rounded-md border px-2 text-left text-sm" title="Kişiyi değiştir" onClick={() => setSecili(null)}>{secili.ad}</button> : <KisiSec veri={veri} sec={(id) => setSecili({ id, ad: ad(id) })} />}
            <Input className="h-8 text-right tabular" placeholder="TL" aria-label="Tutar" value={tutar} onChange={(e) => setTutar(e.target.value)} /><Input className="h-8" placeholder="Açıklama" value={aciklama} onChange={(e) => setAciklama(e.target.value)} />
            <Button size="sm" disabled={!secili || !tutar.trim() || !aciklama.trim()} onClick={() => void ekle()}>Ekle</Button>
            <p className="text-muted-foreground sm:col-span-4">Borcu azaltmak için tutarın başına eksi koyun.</p>
          </div>
        )}
        {borclu.length ? <Tablo basliklar={<><th className={thS}>Kişi</th><th className={thN}>Kalan borç (TL)</th></>}>{borclu.map((b) => <tr key={b.personelId}><td className={tdS}>{b.adSoyad}</td><td className={tdN}>{tam(b.bakiyeKurus)}</td></tr>)}</Tablo> : <Bos>Açık sayım borcu yok.</Bos>}
      </Kart>
      <Kart baslik="Hareketler">
        {d?.hareketler.length ? <Tablo basliklar={<><th className={thS}>Tarih</th><th className={thS}>Kişi</th><th className={thS}>Tür</th><th className={thN}>TL</th><th className={thS}>Açıklama</th></>}>{d.hareketler.map((h) => <tr key={h.id}><td className={cn(tdS, "text-xs")}>{new Date(h.zaman).toLocaleDateString("tr-TR")}</td><td className={tdS}>{h.adSoyad}</td><td className={tdS}>{h.tur === "BORÇ" ? "Borç" : h.tur === "KESİNTİ" ? "Kesinti" : h.tur === "GERİ ALMA" ? "Geri alma" : "Düzeltme"}{h.donem && <small className="block text-muted-foreground">{donemAdi(h.donem)}</small>}</td><td className={tdN}>{h.kurus > 0 ? "+" : ""}{tam(h.kurus)}</td><td className={cn(tdS, "text-xs")}>{h.aciklama}</td></tr>)}</Tablo> : <Bos>Hareket yok. Kesinti, prim bordroda onaylanınca yazılır.</Bos>}
      </Kart>
    </div>
  );
}
