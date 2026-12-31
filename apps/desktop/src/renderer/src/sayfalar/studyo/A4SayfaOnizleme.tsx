import type { CSSProperties, ReactNode, Ref } from "react";
import type { SablonTasarimi } from "@bordro/db/tipler";
import { cn } from "@/lib/utils";

export interface FirmaGorunumBilgisi {
  unvan: string;
  eposta: string;
  adres: string;
  telefon: string;
  logo: string | null;
  altBilgi: string | null;
}

function fnvHash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function A4SayfaOnizleme({
  tasarim,
  firma,
  belgeKod,
  revizyon,
  yayinTarihi,
  evrakNo,
  onizleme,
  sayfaRef,
  olcek,
  children,
}: {
  tasarim: SablonTasarimi;
  firma: FirmaGorunumBilgisi;
  belgeKod: string;
  revizyon: string;
  yayinTarihi: string;
  evrakNo: string;
  onizleme: boolean;
  sayfaRef?: Ref<HTMLDivElement>;
  olcek?: number;
  children: ReactNode;
}) {
  const dolgu =
    tasarim.yogunluk === "compact"
      ? Math.max(8, tasarim.kenarMm - 3)
      : tasarim.yogunluk === "airy"
        ? Math.min(45, tasarim.kenarMm + 4)
        : tasarim.kenarMm;
  const satir =
    tasarim.yogunluk === "compact"
      ? Math.max(1.15, Number((tasarim.satirAraligi - 0.15).toFixed(2)))
      : tasarim.yogunluk === "airy"
        ? Number((tasarim.satirAraligi + 0.18).toFixed(2))
        : tasarim.satirAraligi;

  const siniflar = cn(
    "studyo-a4-tuval mx-auto",
    `paper-${tasarim.kagitTonu}`,
    tasarim.doku !== "none" && `tex-${tasarim.doku}`,
    tasarim.vurguSeridi !== "none" && `strip-${tasarim.vurguSeridi}`,
    onizleme && "onizleme",
  );

  const stil: CSSProperties = {
    ["--tpl-accent" as string]: tasarim.vurguRengi,
    ["--sf" as string]: `${tasarim.boyutPt}pt`,
    borderRadius: `${tasarim.koseYaricapi}px`,
    padding: `${dolgu}mm`,
    fontFamily: `'${tasarim.yazi}', sans-serif`,
    fontSize: `${tasarim.boyutPt}pt`,
    lineHeight: satir,
    ...(olcek !== undefined ? { zoom: olcek } : {}),
  };

  const kisaAd = (firma.unvan.split(/\s+/).slice(0, 2).join(" ") || "FİRMA").toLocaleUpperCase("tr");
  const hash = fnvHash(`${belgeKod}:${revizyon}:${firma.unvan}`);
  const iletisimSatiri = [firma.eposta ? `E-posta: ${firma.eposta}` : "", firma.telefon ? `Tel: ${firma.telefon}` : ""].filter(Boolean).join(" | ");

  return (
    <div ref={sayfaRef} className={siniflar} style={stil}>
      {tasarim.filigran.trim() && (
        <div className="a4-watermark"><span>{tasarim.filigran}</span></div>
      )}

      {tasarim.antetDuzeni !== "none" && (
        <div className={cn("a4-corp-head", tasarim.antetDuzeni)}>
          <div className="flex items-center gap-2.5">
            <div className="a4-corp-logo">
              {firma.logo ? (
                <img src={firma.logo} alt={firma.unvan} />
              ) : (
                <div
                  className="rounded border-2 px-2 py-0.5 text-xs font-extrabold tracking-wide"
                  style={{ borderColor: tasarim.vurguRengi, color: tasarim.vurguRengi }}
                >
                  {kisaAd}
                </div>
              )}
            </div>
            <div className="a4-corp-name" style={{ textAlign: tasarim.antetDuzeni === "centered" ? "center" : "left" }}>
              <div>{firma.unvan}</div>
              {firma.eposta && <div className="text-[8pt] font-normal normal-case opacity-75">{firma.eposta}</div>}
            </div>
          </div>
          <div className="a4-head-meta">
            {tasarim.ustRozet.trim() && <span className="a4-top-badge">{tasarim.ustRozet}</span>}
            <small>{yayinTarihi}</small>
            <small>Kod: {belgeKod}</small>
          </div>
        </div>
      )}

      <div className="a4-body">{children}</div>

      {(tasarim.qrGoster || tasarim.muhurGoster) && (
        <div className="a4-trust-row">
          {tasarim.qrGoster ? (
            <div className="a4-qr-box">
              <svg width="44" height="44" viewBox="0 0 24 24" fill="currentColor" style={{ color: tasarim.kagitTonu === "dark" ? "#F8FAFC" : "#111827" }}>
                <path d="M3 3h7v7H3V3zm2 2v3h3V5H5zm9-2h7v7h-7V3zm2 2v3h3V5h-3zM3 14h7v7H3v-7zm2 2v3h3v-3H5zm11-2h2v2h-2v-2zm2 2h3v2h-3v-2zm-4 2h2v3h-2v-3zm4 2h3v1h-3v-1zm-2-6h2v2h-2v-2z" />
              </svg>
              <div>
                <strong>DİJİTAL DOĞRULAMA</strong><br />
                Kod: {belgeKod}<br />
                Özet: #{hash}
              </div>
            </div>
          ) : <div />}
          {tasarim.muhurGoster && (
            <svg className="a4-seal-stamp" viewBox="0 0 100 100" aria-label="Kurumsal Onay Mührü">
              <circle cx="50" cy="50" r="45" fill="none" stroke={tasarim.vurguRengi} strokeWidth="3" strokeDasharray="4,2" />
              <circle cx="50" cy="50" r="38" fill="none" stroke={tasarim.vurguRengi} strokeWidth="1.5" />
              <text x="50" y="42" textAnchor="middle" fill={tasarim.vurguRengi} fontSize="8.5" fontWeight="800">KURUMSAL</text>
              <text x="50" y="55" textAnchor="middle" fill={tasarim.vurguRengi} fontSize="10.5" fontWeight="800">ONAYLI</text>
              <text x="50" y="68" textAnchor="middle" fill={tasarim.vurguRengi} fontSize="7">{belgeKod}</text>
            </svg>
          )}
        </div>
      )}

      {tasarim.isoAltbilgi && (
        <div className="a4-iso-foot">
          <div><small>Doküman Kodu</small><strong>{belgeKod}</strong></div>
          <div><small>İlk Yayın</small><strong>{yayinTarihi}</strong></div>
          <div><small>Revizyon</small><strong>{revizyon}</strong></div>
          <div><small>Sayfa No</small><strong>1 / 1</strong></div>
          <div><small>Evrak No</small><strong>{evrakNo}</strong></div>
        </div>
      )}

      {tasarim.iletisimAltbilgi && (firma.altBilgi || firma.adres || iletisimSatiri) && (
        <div className="a4-contact-foot">
          {firma.altBilgi ? <div>{firma.altBilgi}</div> : (
            <>
              {firma.adres && <div>{firma.adres}</div>}
              {iletisimSatiri && <div>{iletisimSatiri}</div>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
