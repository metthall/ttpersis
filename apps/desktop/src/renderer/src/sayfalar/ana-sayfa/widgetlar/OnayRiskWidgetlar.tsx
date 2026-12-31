/** Onay & Risk grubu (5 widget): onay-kuyrugu, dikkat-radari, deneme-suresi, aydan-aya-fark, eksik-evrak. */
import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import type { AnaWidgetOgesi } from "../../../../../shared/api";
import { kisaTl } from "@/lib/grafik";
import { cn } from "@/lib/utils";
import type { WidgetBaglami } from "../tipler";

export function OnayKuyrugu({ b }: { b: WidgetBaglami }) {
  const [sekme, setSekme] = useState<"Tümü" | "Kadro" | "Mesai" | "Prim" | "Yan Hak" | "Otomasyon">("Tümü");
  const veri = b.veri.onayKuyrugu;
  const liste = [
    ...(b.kadroOneriSayisi > 0 ? [{
      id: "kadro-oneri",
      tur: "Kadro" as const,
      baslik: `${b.kadroOneriSayisi} kadro lokasyonu değişikliği`,
      kisi: "Puantaj fiili yer farkı",
      firmaKisa: "TÜM",
      tutarKurus: null as number | null,
      tarih: "",
      hedefModul: "normKadro",
    }] : []),
    ...(veri?.satirlar ?? []),
  ];
  const filtrelenmis = sekme === "Tümü" ? liste : liste.filter((x) => x.tur === sekme);
  const sekmeler = ["Tümü", "Kadro", "Mesai", "Prim", "Yan Hak", "Otomasyon"] as const;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto pb-0.5 ana-ince-kaydir">
        {sekmeler.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSekme(s)}
            className={cn(
              "shrink-0 rounded-md px-2 py-0.5 text-xs",
              sekme === s ? "bg-primary/12 font-semibold text-primary" : "text-muted-foreground hover:bg-accent",
            )}
          >
            {s}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5 ana-ince-kaydir">
        {filtrelenmis.map((x) => (
          <button
            key={x.id}
            type="button"
            onClick={() => b.git(x.hedefModul)}
            className="flex w-full items-center justify-between gap-2 rounded-lg border bg-background/60 px-2.5 py-2 text-left transition-colors hover:border-ring hover:bg-accent/40"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">{x.tur}</span>
                <span className="truncate text-xs font-semibold">{x.baslik}</span>
              </div>
              <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                {x.kisi} · {x.firmaKisa}{x.tutarKurus !== null ? ` · ${kisaTl(x.tutarKurus)} ₺` : ""}
              </div>
            </div>
            <span className="shrink-0 text-xs font-semibold text-primary">Aç →</span>
          </button>
        ))}
        {!filtrelenmis.length && (
          <div className="flex h-full items-center justify-center rounded-lg border border-dashed p-4 text-xs text-muted-foreground">
            Bu sekmede bekleyen onay yok.
          </div>
        )}
      </div>
    </div>
  );
}

export function DikkatRadari({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const izinliTurler = Array.isArray(oge.ayar.turler)
    ? new Set(oge.ayar.turler as string[])
    : new Set(["iban", "kadro", "mesai", "evrak", "sgk", "eksik", "izin", "cikis"]);
  const firmalar = b.ozet && b.ozet.yil === b.donem.yil && b.ozet.ay === b.donem.ay ? b.ozet.firmalar : [];
  const secili = firmalar.find((f) => f.firmaId === b.firma?.id) ?? null;
  const topIban = firmalar.reduce((t, f) => t + f.ibanEksik, 0);
  const ek = b.veri.riskEk;

  const maddeler: Array<{ anahtar: string; renk: string; baslik: string; aciklama: string; bag: string; git: () => void }> = [];
  if (izinliTurler.has("iban") && (secili?.ibanEksik || topIban)) {
    const adet = secili ? secili.ibanEksik : topIban;
    if (adet > 0) maddeler.push({ anahtar: "iban", renk: "bg-destructive", baslik: `${adet} kartta IBAN eksik`, aciklama: "Banka maaş listesine giremez", bag: "Personel", git: () => b.git("personel") });
  }
  if (izinliTurler.has("kadro") && b.kadroOneriSayisi > 0) {
    maddeler.push({ anahtar: "kadro", renk: "bg-warning animate-pulse", baslik: `${b.kadroOneriSayisi} kadro önerisi onay bekliyor`, aciklama: "Puantajdaki fiili yer karttakinden farklı", bag: "Norm Kadro", git: () => b.git("normKadro") });
  }
  if (izinliTurler.has("mesai") && (ek?.mesai270 ?? 0) > 0) {
    maddeler.push({ anahtar: "mesai", renk: "bg-warning", baslik: `${ek!.mesai270} kişi 240+ saat mesai`, aciklama: "Yıllık 270 saat sınırına yaklaşıyor", bag: "Mesai", git: () => b.git("mesai") });
  }
  if (izinliTurler.has("evrak") && (ek?.eksikEvrak ?? 0) > 0) {
    maddeler.push({ anahtar: "evrak", renk: "bg-warning", baslik: `${ek!.eksikEvrak} kişide sözleşme eksik`, aciklama: "Özlük evrak kontrolü önerilir", bag: "Belgeler", git: () => b.git("belge") });
  }
  if (izinliTurler.has("sgk") && (ek?.sgkPdf ?? 0) > 0) {
    maddeler.push({ anahtar: "sgk", renk: "bg-primary", baslik: `${ek!.sgkPdf} bekleyen SGK rapor PDF'i`, aciklama: "Okunup izne aktarılmayı bekliyor", bag: "SGK Rapor", git: () => b.git("sgkRapor") });
  }
  if (izinliTurler.has("eksik") && (ek?.eksikGun ?? 0) > 0) {
    maddeler.push({ anahtar: "eksik", renk: "bg-warning", baslik: `${ek!.eksikGun} eksik gün belgesi açık`, aciklama: "Eksik gün mutabakatı bekliyor", bag: "Eksik Gün", git: () => b.git("eksikGun") });
  }
  if (izinliTurler.has("izin")) {
    const izinAdet = secili ? secili.izin : firmalar.reduce((t, f) => t + f.izin, 0);
    if (izinAdet > 0) maddeler.push({ anahtar: "izin", renk: "bg-warning", baslik: `${izinAdet} izin kaydı bu ayda`, aciklama: "Prim gününü etkileyen türleri kontrol edin", bag: "İzinler", git: () => b.git("izin") });
  }
  if (izinliTurler.has("cikis")) {
    const cikisAdet = secili ? secili.cikis : firmalar.reduce((t, f) => t + f.cikis, 0);
    if (cikisAdet > 0) maddeler.push({ anahtar: "cikis", renk: "bg-warning", baslik: `${cikisAdet} işten çıkış bu ayda`, aciklama: "Kıdem ve ihbar hesabını kontrol edin", bag: "Tazminat", git: () => b.git("tazminat") });
  }

  return (
    <div className="flex h-full flex-col divide-y overflow-y-auto ana-ince-kaydir">
      {maddeler.map((d) => (
        <button
          key={d.anahtar}
          type="button"
          onClick={d.git}
          className="flex w-full items-center gap-2.5 py-2 text-left transition-colors hover:bg-accent/40"
        >
          <span className={cn("size-2 shrink-0 rounded-full", d.renk)} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold">{d.baslik}</span>
            <span className="block truncate text-[11px] text-muted-foreground">{d.aciklama}</span>
          </span>
          <span className="shrink-0 text-xs font-semibold text-primary">{d.bag} →</span>
        </button>
      ))}
      {!maddeler.length && (
        <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
          <ShieldAlert className="size-4 opacity-70" />
          <span>Bu ay için dikkat gerektiren konu yok.</span>
        </div>
      )}
    </div>
  );
}

export function DenemeSuresi({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const limit = Number(oge.ayar.limit ?? 6);
  const satirlar = (b.veri.denemeSuresi ?? []).slice(0, limit);
  if (!satirlar.length) {
    return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Yaklaşan deneme süresi veya belirli süreli kayıt yok.</div>;
  }
  return (
    <div className="flex h-full flex-col divide-y overflow-y-auto ana-ince-kaydir">
      {satirlar.map((p) => {
        const sinif = p.kalanGun <= 7
          ? "bg-destructive/15 text-destructive"
          : p.kalanGun <= 14
            ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
            : "bg-muted text-muted-foreground";
        return (
          <div key={p.id} className="flex items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold">{p.adSoyad}</div>
              <div className="truncate text-[11px] text-muted-foreground">{p.yer} · {p.tip}</div>
            </div>
            <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular", sinif)}>
              {p.kalanGun <= 0 ? "Bugün/Geçti" : `${p.kalanGun} gün`}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function AydanAyaFark({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const [mod, setMod] = useState<"brut" | "maliyet">(oge.ayar.mod === "maliyet" ? "maliyet" : "brut");
  useEffect(() => { setMod(oge.ayar.mod === "maliyet" ? "maliyet" : "brut"); }, [oge.ayar.mod]);
  const v = b.veri.aydanAyaFark;
  if (!v) {
    return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Aydan aya fark verisi yok.</div>;
  }
  const onc = mod === "maliyet" ? v.oncekiMaliyetKurus : v.oncekiBrutKurus;
  const bu = mod === "maliyet" ? v.buMaliyetKurus : v.buBrutKurus;
  const girisEtki = mod === "maliyet" ? v.girisMaliyetEtkisiKurus : v.girisEtkisiKurus;
  const cikisEtki = mod === "maliyet" ? v.cikisMaliyetEtkisiKurus : v.cikisEtkisiKurus;
  const diger = mod === "maliyet" ? v.digerMaliyetFarkKurus : v.digerBrutFarkKurus;
  const fark = bu - onc;
  const pctMetin = onc > 0 ? `%${((fark / onc) * 100).toFixed(1)}` : "—";

  const adimlar = [
    { ad: "Geçen Ay", val: onc, tip: "total" as const },
    { ad: "Girişler", val: girisEtki, tip: girisEtki >= 0 ? "pos" as const : "neg" as const },
    { ad: "Çıkışlar", val: cikisEtki, tip: cikisEtki >= 0 ? "pos" as const : "neg" as const },
    { ad: "Diğer Fark", val: diger, tip: diger >= 0 ? "pos" as const : "neg" as const },
    { ad: "Bu Ay", val: bu, tip: "total" as const },
  ];
  let tepe = Math.max(100, onc, bu);
  let iz = onc;
  for (const s of [girisEtki, cikisEtki, diger]) {
    iz += s;
    tepe = Math.max(tepe, iz);
  }
  const maxVal = tepe * 1.18;
  const W = 500, H = 162, padT = 22, padB = 24, innerH = H - padT - padB;
  const slot = W / adimlar.length;
  let yuruyen = onc;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex items-center gap-0.5 rounded-lg border bg-muted/40 p-0.5 text-xs">
          <button type="button" onClick={() => setMod("brut")} className={cn("rounded px-2 py-0.5", mod === "brut" ? "bg-card font-semibold" : "text-muted-foreground")}>Brüt</button>
          <button type="button" onClick={() => setMod("maliyet")} className={cn("rounded px-2 py-0.5", mod === "maliyet" ? "bg-card font-semibold" : "text-muted-foreground")}>Maliyet</button>
        </div>
        <span className={cn(
          "rounded-full px-2 py-0.5 text-xs font-medium tabular",
          fark >= 0 ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" : "bg-destructive/15 text-destructive",
        )}>
          {fark >= 0 ? "+" : ""}{kisaTl(fark)} ₺ ({pctMetin})
        </span>
      </div>
      <div className="flex min-h-0 flex-1 items-center">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-full max-h-[185px] w-full" preserveAspectRatio="xMidYMid meet">
          {adimlar.map((s, idx) => {
            const x = idx * slot + slot * 0.16;
            const bw = slot * 0.68;
            let y = 0, h = 6, fill = "var(--primary)";
            if (s.tip === "total") {
              h = Math.max(4, (Math.max(0, s.val) / maxVal) * innerH);
              y = padT + innerH - h;
              fill = idx === 0 ? "var(--info)" : "var(--primary)";
            } else if (s.tip === "pos") {
              const ust = yuruyen + s.val;
              h = Math.max(4, (s.val / maxVal) * innerH);
              y = padT + innerH - (Math.max(0, ust) / maxVal) * innerH;
              yuruyen = ust;
              fill = "var(--success)";
            } else {
              const ust = yuruyen;
              h = Math.max(4, (Math.abs(s.val) / maxVal) * innerH);
              y = padT + innerH - (Math.max(0, ust) / maxVal) * innerH;
              yuruyen = yuruyen + s.val;
              fill = "var(--destructive)";
            }
            const lbl = `${s.tip === "pos" && s.val > 0 ? "+" : ""}${kisaTl(s.val)}`;
            return (
              <g key={s.ad}>
                <rect x={x} y={y} width={bw} height={h} rx="4" fill={fill} opacity="0.9" />
                <text x={x + bw / 2} y={Math.max(12, y - 5)} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--foreground)">{lbl}</text>
                <text x={x + bw / 2} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--muted-foreground)">{s.ad}</text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function EksikEvrak({ oge, b }: { oge: AnaWidgetOgesi; b: WidgetBaglami }) {
  const [tur, setTur] = useState(String(oge.ayar.tur ?? "Tümü"));
  useEffect(() => { setTur(String(oge.ayar.tur ?? "Tümü")); }, [oge.ayar.tur]);
  const v = b.veri.eksikEvrak;
  if (!v) {
    return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Özlük evrak verisi yok.</div>;
  }
  const semiLen = Math.PI * 36;
  const offset = semiLen * (1 - Math.min(100, Math.max(0, v.skorYuzde)) / 100);
  const liste = tur === "Tümü" ? v.liste : v.liste.filter((x) => x.tur === tur);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center gap-3">
        <svg viewBox="0 0 92 54" className="h-14 w-24 shrink-0" aria-hidden="true">
          <path d="M 10 46 A 36 36 0 0 1 82 46" fill="none" stroke="var(--muted)" strokeWidth="8" strokeLinecap="round" />
          <path
            d="M 10 46 A 36 36 0 0 1 82 46" fill="none" stroke="var(--success)" strokeWidth="8" strokeLinecap="round"
            strokeDasharray={semiLen.toFixed(1)} strokeDashoffset={offset.toFixed(1)}
          />
          <text x="46" y="44" textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--foreground)">%{String(v.skorYuzde).replace(".", ",")}</text>
        </svg>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setTur("Tümü")}
            className={cn("rounded-full px-2 py-0.5 text-[11px]", tur === "Tümü" ? "bg-primary/12 font-semibold text-primary" : "bg-muted text-muted-foreground")}
          >
            Tümü
          </button>
          {v.turler.map((t) => (
            <button
              key={t.tur}
              type="button"
              onClick={() => setTur(t.tur)}
              className={cn("rounded-full px-2 py-0.5 text-[11px]", tur === t.tur ? "bg-primary/12 font-semibold text-primary" : "bg-muted text-muted-foreground")}
            >
              {t.tur} ({t.eksik})
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 divide-y overflow-y-auto ana-ince-kaydir">
        {liste.slice(0, 12).map((d, i) => (
          <div key={`${d.id}-${d.tur}-${i}`} className="flex items-center justify-between gap-2 py-1.5 text-xs">
            <span className="truncate">
              <strong>{d.adSoyad}</strong> · {d.yer} <span className="text-muted-foreground">({d.tur})</span>
            </span>
            <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] tabular text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              {d.girisGun}g
            </span>
          </div>
        ))}
        {!liste.length && <div className="py-4 text-center text-xs text-muted-foreground">Seçili türde eksik evrak yok.</div>}
      </div>
    </div>
  );
}
