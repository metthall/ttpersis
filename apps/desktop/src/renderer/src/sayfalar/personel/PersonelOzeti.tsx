/** Personel ekranının sağ paneli: seçili kişinin salt okunur özeti. Düzenleme kart penceresinde yapılır. */
import { islemIzni } from "../../lib/alan-izin";
import { useEffect, useState, type ReactNode } from "react";
import { Briefcase, DoorOpen, History, Lock, Pencil, Receipt, Scale, SlidersHorizontal, Trash2, UserCheck, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import type { Avans, IcraDosyasi, Personel, PersonelBordroOzeti, PersonelGecmisSatiri } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { hataMesaji, tl } from "@/lib/bicim";
import { grupRozet, kanunRozet } from "@/lib/bordroEtiket";
import { kurustanSayi, tarihGoster } from "@/lib/dogrulama";
import { cn } from "@/lib/utils";

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const para = (kurus: number) => `${tl(kurustanSayi(kurus))} ₺`;
const donemAdi = (d: { yil: number; ay: number }) => `${AYLAR[d.ay - 1]} ${d.yil}`;

interface Props {
  personel: Personel;
  subeAdi: string;
  lokasyonAdi: string;
  saltOkunur: boolean;
  kartAc: () => void;
  cikisAc: () => void;
  sil: () => void;
  bordroAc: () => void;
}

interface Veri {
  id: number;
  gecmis: PersonelBordroOzeti[];
  icra: IcraDosyasi[];
  avans: Avans[];
  hareketler: PersonelGecmisSatiri[];
}

export function PersonelOzeti({ personel: p, subeAdi, lokasyonAdi, saltOkunur, kartAc, cikisAc, sil, bordroAc }: Props) {
  const [veri, setVeri] = useState<Veri | null>(null);

  // p nesnesi liste her yenilendiğinde değişir; kart/çıkış kaydından sonra özet de tazelenir
  useEffect(() => {
    let gecerli = true;
    Promise.all([
      // İzni olmayan çağrı hiç yapılmaz (arka planda 403 almasın); veri yerine boş liste gösterilir.
      islemIzni("bordro.oku") ? window.api["bordro:gecmis"](p.id) : Promise.resolve([] as Awaited<ReturnType<Window["api"]["bordro:gecmis"]>>),
      islemIzni("bordro.oku") ? window.api["kayit:liste"]("icra_dosyasi", { personel_id: p.id }) : Promise.resolve([] as IcraDosyasi[]),
      islemIzni("avans.oku") ? window.api["kayit:liste"]("avans", { personel_id: p.id }) : Promise.resolve([] as Avans[]),
      window.api["personel:gecmis"](p.id),
    ]).then(
      ([gecmis, icra, avans, hareketler]) => { if (gecerli) setVeri({ id: p.id, gecmis, icra, avans, hareketler }); },
      (e) => toast.error(hataMesaji(e)),
    );
    return () => { gecerli = false; };
  }, [p]);

  const v = veri?.id === p.id ? veri : null;
  const son = v?.gecmis[0];
  const icraSayisi = v?.icra.filter((d) => d.aktif).length ?? 0;
  const sonAvans = v?.avans.reduce((a, b) => (!a || b.kesinti_donemi > a.kesinti_donemi ? b : a), undefined as Avans | undefined);
  const bes = !p.bes_uygula ? null : p.bes_sekli === "TUTAR" && p.bes_tutar_kurus ? para(p.bes_tutar_kurus) : `%${p.bes_orani ?? "3"}`;
  const gRozet = grupRozet(p.grup, p.engelli_derece);
  const kRozet = kanunRozet(p.kanun_no);

  return (
    <div className="@container flex h-full flex-col overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-3.5 py-3 @[460px]:px-5 @[460px]:py-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="truncate text-lg font-semibold">{p.ad} {p.soyad}</h2>
            {p.sicil_no && <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs">Sicil {p.sicil_no}</span>}
            <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-semibold", gRozet.sinif)}>{gRozet.metin}</span>
            {kRozet && (
              <span title={kRozet.aciklama} className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold", kRozet.sinif)}>
                <Scale className="size-3" /> {kRozet.metin}
              </span>
            )}
          </div>
          <p className="truncate text-xs text-muted-foreground">
            {[subeAdi && `SGK: ${subeAdi}`, p.departman, p.gorev, p.tc_kimlik_no && `TC ${p.tc_kimlik_no}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!saltOkunur && islemIzni("personel.sil") && (
            <Button size="sm" variant="ghost" className="text-destructive" onClick={sil} title="Kartı sil"><Trash2 /></Button>
          )}
          {islemIzni("cikis.yaz") && <Button size="sm" variant="outline" onClick={cikisAc}><DoorOpen /> İşten çıkış</Button>}
          <Button size="sm" onClick={kartAc}><Pencil /> {saltOkunur ? "Kartı aç" : "Düzenle"}</Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3 @[460px]:px-5 @[460px]:py-4">
        {p.isten_cikis ? (
          <Serit>Fesih / işten çıkış: <b>{tarihGoster(p.isten_cikis)}</b>{p.cikis_nedeni ? ` · kod ${p.cikis_nedeni}` : ""}</Serit>
        ) : son?.durum === "KİLİTLİ" && (
          <Serit dugme={<Button size="sm" onClick={bordroAc}>Aylık bordroya git</Button>}>
            <b>{donemAdi(son)} kilitli.</b> Karttaki değişiklik kilitli aylara yansımaz.
          </Serit>
        )}

        <Baslik ikon={Briefcase}>İş ve ücret</Baslik>
        <Alanlar liste={[
          ["İşe giriş", tarihGoster(p.ise_giris)],
          ["Grup", p.grup],
          [p.tahakkuk_sekli === "NET" ? "Net ücret" : "Brüt ücret", `${para(p.ucret_kurus)}${p.ucret_sekli === "GÜNLÜK" ? " / gün" : ""}`],
          ["SGK şube", subeAdi],
          ["Kadro lokasyon", lokasyonAdi],
          ["Sözleşme", p.sozlesme_turu],
          ["Kanun no", p.kanun_no],
        ]} />

        <Baslik ikon={SlidersHorizontal}>Bordro otomasyonu</Baslik>
        <div className="flex flex-wrap gap-2">
          <Etiket ad="Asgari istisna" deger={p.asgari_istisna_uygula ? "açık" : "kapalı"} etkin={!!p.asgari_istisna_uygula} />
          <Etiket ad="BES" deger={bes ?? "yok"} etkin={!!bes} />
          <Etiket ad="İcra / nafaka" deger={!v ? "…" : icraSayisi ? `${icraSayisi} dosya` : "yok"} etkin={icraSayisi > 0} />
          <Etiket ad="Son avans" deger={!v ? "…" : sonAvans ? `${sonAvans.kesinti_donemi} · ${para(sonAvans.tutar_kurus)}` : "yok"} etkin={!!sonAvans} />
          <Etiket ad="Engellilik" deger={p.engelli_derece ? `${p.engelli_derece}. derece` : "yok"} etkin={!!p.engelli_derece} />
        </div>

        <Baslik ikon={Receipt}>Son bordrolar</Baslik>
        {v?.gecmis.length ? (
          <div className="tablo-kutu">
            <table className="tablo w-full">
              <thead>
                <tr><th>Dönem</th><th className="sag whitespace-nowrap">Gün</th><th className="sag whitespace-nowrap">Brüt toplam</th><th className="sag whitespace-nowrap">Net ödenen</th><th className="orta whitespace-nowrap">Durum</th></tr>
              </thead>
              <tbody>
                {v.gecmis.map((g) => {
                  const ad = `${donemAdi(g)}${g.istihdamId ? " · önceki dönem" : ""}`;
                  return (
                    <tr key={`${g.yil}-${g.ay}-${g.istihdamId ?? 0}`}>
                      <td className="whitespace-nowrap" title={ad}>{ad}</td>
                      <td className="sag whitespace-nowrap">{g.primGunu ?? ""}</td>
                      <td className="sag whitespace-nowrap">{para(g.brutToplamKurus)}</td>
                      <td className="sag whitespace-nowrap">{para(g.netOdenecekKurus)}</td>
                      <td className="orta whitespace-nowrap"><span className="inline-block rounded-full bg-muted px-2.5 py-0.5 text-xs">{g.durum === "KİLİTLİ" ? "Kilitli" : "Taslak"}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-muted-foreground">{v ? "Kayıtlı bordro yok." : "Yükleniyor…"}</p>}

        <Baslik ikon={History}>Son hareketler (History)</Baslik>
        {v?.hareketler.length ? (
          <div className="space-y-1.5 text-xs">
            {v.hareketler.slice(0, 5).map((h) => (
              <div key={h.id} className="flex items-center justify-between gap-2 rounded-lg border bg-background px-3 py-1.5">
                <div className="min-w-0 truncate">
                  <span className="tabular font-medium">{tarihGoster(h.tarih)}</span>{" "}
                  <span className="rounded bg-muted px-1.5 py-px text-[10px] font-medium">{h.tur}</span>{" "}
                  <span className="text-muted-foreground">{h.eski_deger ? `${h.eski_deger} → ` : ""}{h.yeni_deger ?? h.aciklama ?? ""}</span>
                </div>
                <span className="shrink-0 text-[10px] text-muted-foreground">{h.kaynak}</span>
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-muted-foreground">{v ? "Hareket kaydı yok." : "Yükleniyor…"}</p>}

        <Baslik ikon={UserCheck}>Kimlik ve iletişim</Baslik>
        <Alanlar liste={[
          ["Doğum tarihi", p.dogum_tarihi ? tarihGoster(p.dogum_tarihi) : ""],
          ["Telefon", p.telefon],
          ["Sicil no", p.sicil_no],
          ["SGK sicil", p.sgk_sicil_no],
          ["E-posta", p.eposta],
          ["Meslek kodu", p.meslek_kodu],
          ["IBAN", p.iban],
        ]} />
      </div>
    </div>
  );
}

function Baslik({ children, ikon: Ikon }: { children: ReactNode; ikon?: LucideIcon }) {
  return (
    <h3 className="mt-5 mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase first:mt-0">
      {Ikon && <Ikon className="size-3.5 text-primary/80" />}
      <span>{children}</span>
    </h3>
  );
}

function Serit({ children, dugme }: { children: ReactNode; dugme?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-ring/40 bg-accent px-3.5 py-2.5 text-sm text-accent-foreground">
      <Lock className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">{children}</span>
      {dugme}
    </div>
  );
}

function Alanlar({ liste }: { liste: Array<[string, string | null | undefined]> }) {
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm @[540px]:grid-cols-2">
      {liste.map(([ad, deger]) => (
        <div key={ad} className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-2">
          <dt className="text-xs text-muted-foreground">{ad}</dt>
          <dd className="min-w-0 truncate rounded-lg border bg-background px-2.5 py-1.5" title={deger ?? undefined}>{deger || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function Etiket({ ad, deger, etkin }: { ad: string; deger: string; etkin: boolean }) {
  return (
    <div className={cn("flex items-center gap-2 rounded-lg border py-1 pr-1.5 pl-2.5 text-sm", etkin ? "border-primary/40 bg-primary/[0.04]" : "bg-card")}>
      <span className={etkin ? "font-medium text-foreground" : "text-muted-foreground"}>{ad}</span>
      <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium", etkin ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground")}>{deger}</span>
    </div>
  );
}
