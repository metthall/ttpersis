import type { TaseronDonemOzeti, TaseronOzeti } from "../../../../shared/api";
import { Bilgi, Kpi, Rozet, donemMetni, iliskiEtiketi, kurusTl, type Ton } from "./ortak";

const DURUM: Record<TaseronDonemOzeti["durum"], { metin: string; ton: Ton }> = {
  UYUMLU: { metin: "Fatura puantajla uyumlu", ton: "yesil" },
  FARKLI: { metin: "Fatura ≠ puantaj", ton: "tehlike" },
  FATURA_YOK: { metin: "Fatura bekleniyor", ton: "uyari" },
  PUANTAJ_YOK: { metin: "Puantaj gelmedi", ton: "tehlike" },
  PARAMETRE_YOK: { metin: "Fiyat sürümü yok", ton: "uyari" },
};

export function GenelDurum({ ozet, git }: { ozet: TaseronOzeti; git: (sekme: string, iliskiId: number) => void }) {
  const aktif = ozet.iliskiler.filter((i) => i.aktif);
  const sorunlu = ozet.donemler.filter((d) => d.durum !== "UYUMLU");
  const matrah = ozet.donemler.reduce((t, d) => t + (d.hesapMatrahKurus ?? 0), 0);
  const yaklasan = ozet.sozlesmeler.filter((s) => s.kalanGun !== null && s.kalanGun <= 45);
  return (
    <div className="flex flex-col gap-3">
      <Bilgi>
        Taşeron personelin maaşı taşeron firmada hesaplanır; bizim bordromuza girmez. Burada <b>puantaj → fatura → SGK</b> zinciri
        kontrol edilir. Aynı firmada birden fazla taşeron çalışabilir; her biri ayrı izlenir.
      </Bilgi>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi etiket="Aktif taşeron" deger={aktif.length} alt={`${ozet.iliskiler.length - aktif.length} pasif`} />
        <Kpi etiket={`Çalışılan kişi-gün (${donemMetni(ozet.donem.bas)})`} deger={ozet.donemler.reduce((t, d) => t + d.gun, 0)} alt={`${ozet.donemler.reduce((t, d) => t + d.kisi, 0)} kişi`} />
        <Kpi etiket="Hesaplanan hizmet bedeli" deger={kurusTl(matrah)} alt="KDV hariç, dönem toplamı" />
        <Kpi etiket="Bekleyen iş" deger={sorunlu.length + yaklasan.length} alt="fatura, puantaj, sözleşme" ton={sorunlu.length + yaklasan.length ? "uyari" : undefined} />
      </div>
      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="border-b px-4 py-2 text-sm font-semibold">Dönem durumu — {donemMetni(ozet.donem.bas)}</div>
        {ozet.donemler.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">Bu firmada aktif taşeron yok. "Taşeronlar" sekmesinden ekleyin.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] text-muted-foreground">
              <tr><th className="px-4 py-2">Taşeron</th><th className="px-2 text-right">Kişi</th><th className="px-2 text-right">Kişi-gün</th><th className="px-2 text-right">Hesaplanan matrah</th><th className="px-2 text-right">Fatura matrahı</th><th className="px-2">Durum</th><th /></tr>
            </thead>
            <tbody>
              {ozet.donemler.map((d) => {
                const il = ozet.iliskiler.find((i) => i.iliskiId === d.iliskiId)!;
                return (
                  <tr key={d.iliskiId} className="border-t">
                    <td className="px-4 py-2 font-medium">{iliskiEtiketi(il)}</td>
                    <td className="px-2 text-right tabular">{d.kisi}</td>
                    <td className="px-2 text-right tabular">{d.gun}</td>
                    <td className="px-2 text-right tabular">{kurusTl(d.hesapMatrahKurus)}</td>
                    <td className="px-2 text-right tabular">{kurusTl(d.fatura?.matrahKurus)}</td>
                    <td className="px-2"><Rozet ton={DURUM[d.durum].ton}>{DURUM[d.durum].metin}</Rozet></td>
                    <td className="px-2 text-right">
                      <button className="text-xs text-primary hover:underline" onClick={() => git(d.durum === "PUANTAJ_YOK" ? "puantaj" : "fatura", d.iliskiId)}>
                        {d.durum === "PUANTAJ_YOK" ? "Puantaj yükle" : "Fatura"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {yaklasan.length > 0 && (
        <div className="rounded-lg border bg-card p-3 text-sm">
          <div className="mb-1 font-semibold">Biten / bitmek üzere olan sözleşmeler</div>
          {yaklasan.map((s) => (
            <div key={s.id} className="flex justify-between border-t py-1 text-xs first:border-0">
              <span>{iliskiEtiketi(ozet.iliskiler.find((i) => i.iliskiId === s.iliskiId)!)} — {s.ad}</span>
              <span>{s.kalanGun! < 0 ? `${-s.kalanGun!} gün önce bitti` : `${s.kalanGun} gün kaldı`}{s.otomatikUzama ? " (otomatik uzar)" : ""}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
