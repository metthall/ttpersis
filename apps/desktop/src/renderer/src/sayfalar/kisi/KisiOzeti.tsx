/**
 * Kişi Kartı Detayı: sol sütunda tekil TCKN kaydı ve kalıcı özlük bilgileri,
 * sağ sütunda tüm giriş-çıkış / bordro kayıtları zaman çizelgesi (kullanıcının paylaştığı tasarım düzeni).
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle, Building2, Calendar, CheckCircle2, FileText, FolderOpen,
  Info, LogIn, Mail, MapPin, Pencil, Phone, Plus, Trash2, UserCheck,
} from "lucide-react";
import { CIKIS_KODLARI } from "@bordro/db/tipler";
import type { KisiDurumu, KisiIstihdamSatiri, KisiOzeti } from "../../../../shared/api";
import { Button } from "@/components/ui/button";
import { hataMesaji, tl } from "@/lib/bicim";
import { ibanBicimle, kurustanSayi, tarihGoster } from "@/lib/dogrulama";
import { cn } from "@/lib/utils";

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

function donemBicim(donem: string | null): string {
  if (!donem) return "—";
  const [y, a] = donem.split("-").map(Number);
  return y && a ? `${AYLAR[a - 1]} ${y}` : donem;
}

function gunFarki(bas: string, bit: string): number {
  const d1 = new Date(`${bas}T12:00:00Z`).getTime();
  const d2 = new Date(`${bit}T12:00:00Z`).getTime();
  return Math.max(1, Math.round((d2 - d1) / 86_400_000) + 1);
}

function cikisAciklamasi(kod: string | null): string {
  if (!kod) return "İşten çıkış";
  const c = CIKIS_KODLARI.find((x) => x.kod === kod);
  return c ? `${kod} — ${c.ad}` : `Kod ${kod}`;
}

export function kisiDurumEtiketi(durum: KisiDurumu): { metin: string; sinif: string } {
  if (durum === "AKTİF") return { metin: "Aktif", sinif: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" };
  if (durum === "KARA_LİSTE") return { metin: "Kara Liste", sinif: "bg-destructive/15 text-destructive" };
  return { metin: "Pasif", sinif: "bg-muted text-muted-foreground" };
}

interface Props {
  kisi: KisiOzeti;
  saltOkunur: boolean;
  duzenleAc: (sekme?: string) => void;
  silAc: () => void;
  yeniGirisAc: () => void;
  istihdamAc: (s: KisiIstihdamSatiri) => void;
}

export function KisiOzetiPaneli({ kisi, saltOkunur, duzenleAc, silAc, yeniGirisAc, istihdamAc }: Props) {
  const [istihdamlar, setIstihdamlar] = useState<KisiIstihdamSatiri[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);

  useEffect(() => {
    let gecerli = true;
    setYukleniyor(true);
    window.api["kisi:istihdamlar"](kisi.id).then(
      (r) => {
        if (gecerli) {
          setIstihdamlar(r);
          setYukleniyor(false);
        }
      },
      (e) => {
        if (gecerli) setYukleniyor(false);
        toast.error(hataMesaji(e));
      },
    );
    return () => { gecerli = false; };
  }, [kisi]);

  const durum = kisiDurumEtiketi(kisi.durum);
  const basHarfler = `${kisi.ad.slice(0, 1)}${kisi.soyad.slice(0, 1)}`.toUpperCase();
  const aktifCalisma = istihdamlar.some((x) => !x.isten_cikis);

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-4 overflow-y-auto xl:grid-cols-[22rem_1fr]">
      {/* Sol sütun: Tekil Kişi Kartı */}
      <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <div className="flex items-start justify-between gap-2 border-b pb-3">
          <div>
            <h2 className="text-xs font-bold tracking-wider uppercase">Kişi Kartı</h2>
            <p className="text-[11px] text-muted-foreground">Tekil TCKN Kaydı ve Kalıcı Özlük Bilgileri</p>
          </div>
          <div className="flex items-center gap-1">
            <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-medium", durum.sinif)}>
              {durum.metin}
            </span>
            {!saltOkunur && kisi.toplam_personel_sayisi === 0 && (
              <Button size="icon" variant="ghost" className="size-7 text-destructive" title="Kişi kartını sil" onClick={silAc}>
                <Trash2 className="size-3.5" />
              </Button>
            )}
            <Button size="icon" variant="ghost" className="size-7" title={saltOkunur ? "Kartı aç" : "Düzenle"} onClick={() => duzenleAc("kimlik")}>
              <Pencil className="size-3.5" />
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-3.5 py-1">
          <div className="flex size-14 shrink-0 items-center justify-center rounded-full bg-primary/12 text-lg font-bold text-primary">
            {basHarfler}
          </div>
          <div className="min-w-0">
            <div className="truncate text-base font-bold tracking-tight uppercase">{kisi.ad} {kisi.soyad}</div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              TC Kimlik No: <span className="tabular font-medium text-foreground">{kisi.tc_kimlik_no}</span> (Benzersiz)
            </div>
            {kisi.dogum_tarihi && (
              <div className="text-xs text-muted-foreground">Doğum Tarihi: {tarihGoster(kisi.dogum_tarihi)}</div>
            )}
            {kisi.kan_grubu && (
              <div className="text-xs text-muted-foreground">Kan Grubu: {kisi.kan_grubu}</div>
            )}
          </div>
        </div>

        {kisi.durum === "KARA_LİSTE" && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
            <div className="flex items-center gap-1.5 font-semibold"><AlertTriangle className="size-3.5" /> Kara Liste Kaydı</div>
            <p className="mt-1">{kisi.kara_liste_nedeni || "Neden belirtilmemiş."}</p>
          </div>
        )}

        <div className="space-y-2 rounded-lg border bg-background/60 p-3 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-foreground">
            <UserCheck className="size-3.5 text-primary" /> Özlük ve İletişim
          </div>
          <div className="space-y-1.5 text-muted-foreground">
            <div className="flex items-center gap-2"><Mail className="size-3.5 shrink-0" /> <span className="truncate">{kisi.eposta || "E-posta girilmemiş"}</span></div>
            <div className="flex items-center gap-2"><Phone className="size-3.5 shrink-0" /> <span className="tabular">{kisi.telefon || "Telefon girilmemiş"}</span></div>
            <div className="flex items-start gap-2"><MapPin className="mt-0.5 size-3.5 shrink-0" /> <span>{kisi.adres || "Adres girilmemiş"}</span></div>
          </div>
          <div className="grid grid-cols-2 gap-2 border-t pt-2 text-[11px]">
            <div><span className="text-muted-foreground">Aile: </span>{kisi.evli ? "Evli" : "Bekâr"}{kisi.cocuk_sayisi ? `, ${kisi.cocuk_sayisi} çocuk` : ""}</div>
            <div className="truncate"><span className="text-muted-foreground">Banka: </span>{kisi.banka_adi || "—"}</div>
            {(kisi.banka_sube_kodu || kisi.banka_hesap_no) && (
              <div className="col-span-2 truncate font-mono text-[11px]">
                <span className="font-sans text-muted-foreground">Şube / Hesap: </span>
                {kisi.banka_sube_kodu || "—"} / {kisi.banka_hesap_no || "—"}
              </div>
            )}
            {kisi.iban && <div className="col-span-2 truncate font-mono text-[11px]">{ibanBicimle(kisi.iban)}</div>}
          </div>
        </div>

        <div className="flex items-center justify-between rounded-lg border bg-background/60 p-3 text-xs">
          <div className="flex items-center gap-2">
            <FolderOpen className="size-4 text-primary" />
            <div>
              <div className="font-semibold">Özlük Dosyası</div>
              <div className="text-[11px] text-muted-foreground">{kisi.belge_sayisi} belge kayıtlı</div>
            </div>
          </div>
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => duzenleAc("ozluk")}>
            Belgeleri aç
          </Button>
        </div>

        <div className="mt-auto flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-[11px] text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0 text-primary" />
          <span>
            <strong className="text-foreground">Önemli:</strong> Personel işten ayrılsa dahi bu Kişi Kartı kalıcıdır; yeni girişte geçmişe bağlanır.
          </span>
        </div>
      </section>

      {/* Sağ sütun: İstihdam Geçmişi & Bordro Kayıtları */}
      <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
          <div>
            <h2 className="text-xs font-bold tracking-wider uppercase">İstihdam Geçmişi &amp; Bordro Kayıtları</h2>
            <p className="text-[11px] text-muted-foreground">Aynı Ay İçindeki Giriş-Çıkışlar ve Çalışma Dönemleri</p>
          </div>
          {!saltOkunur && (
            <Button size="sm" onClick={yeniGirisAc}>
              <Plus className="size-3.5" /> Yeni Giriş Yap (Bordro Girişi)
            </Button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="flex items-center gap-3 rounded-lg border bg-background/60 px-3 py-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><LogIn className="size-4" /></div>
            <div>
              <div className="text-[11px] text-muted-foreground">Toplam Giriş-Çıkış</div>
              <div className="tabular text-lg font-bold">{istihdamlar.length}</div>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-lg border bg-background/60 px-3 py-2.5">
            <div className={cn("flex size-8 items-center justify-center rounded-lg", aktifCalisma ? "bg-emerald-500/15 text-emerald-600" : "bg-muted text-muted-foreground")}>
              <CheckCircle2 className="size-4" />
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">Aktif Çalışma</div>
              <div className="text-lg font-bold">{aktifCalisma ? "Evet" : "Hayır"}</div>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-lg border bg-background/60 px-3 py-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground"><Calendar className="size-4" /></div>
            <div>
              <div className="text-[11px] text-muted-foreground">Son Bordro Dönemi</div>
              <div className="text-sm font-bold">{donemBicim(kisi.son_bordro_donemi)}</div>
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {yukleniyor ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Yükleniyor…</p>
          ) : istihdamlar.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
              <Building2 className="size-6" />
              <p>Bu kişi için henüz işe giriş / bordro kaydı oluşturulmamış.</p>
              {!saltOkunur && (
                <Button size="sm" variant="outline" onClick={yeniGirisAc}><Plus className="size-3.5" /> Personel Olarak İşe Al</Button>
              )}
            </div>
          ) : (
            <div className="relative ml-2.5 space-y-3 border-l-2 border-border pl-5">
              {istihdamlar.map((s) => {
                const aktif = !s.isten_cikis;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => istihdamAc(s)}
                    className={cn(
                      "relative block w-full rounded-xl border bg-background/70 p-3.5 text-left transition-colors hover:bg-accent/50",
                      aktif && "border-primary/60 bg-accent/25",
                    )}
                  >
                    <span className={cn(
                      "absolute top-4 -left-[1.68rem] size-3 rounded-full border-2 border-background",
                      aktif ? "bg-primary ring-4 ring-primary/20" : "bg-muted-foreground/50",
                    )} />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-sm font-semibold">
                        {tarihGoster(s.ise_giris)} - {aktif ? "Devam Ediyor (Aktif Dönem)" : `${tarihGoster(s.isten_cikis)} (Tamamlandı)`}
                      </div>
                      <span className={cn(
                        "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                        aktif ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-destructive/15 text-destructive",
                      )}>
                        {aktif ? "ÇALIŞIYOR" : `İŞTEN AYRILDI (${gunFarki(s.ise_giris, s.isten_cikis!)} Gün)`}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
                      <div className="space-y-0.5">
                        <div><span className="text-muted-foreground">Pozisyon: </span>{s.gorev || s.departman || "—"}</div>
                        <div><span className="text-muted-foreground">Firma / Şube: </span>{s.firma_kod} · {s.sube_kod} {s.sube_ad}</div>
                        {aktif ? (
                          <div><span className="text-muted-foreground">Lokasyon: </span>{s.lokasyon_ad || "Şube ile aynı"}</div>
                        ) : (
                          <div><span className="text-muted-foreground">Çıkış Nedeni: </span>{cikisAciklamasi(s.cikis_nedeni)}</div>
                        )}
                      </div>
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <FileText className="size-3 text-muted-foreground" />
                          <span className="text-muted-foreground">Sicil: </span>
                          <span className="font-mono font-medium">{s.sicil_no ?? `#${s.id}`}</span>
                        </div>
                        <div><span className="text-muted-foreground">Grup: </span>{s.grup}{s.sgk_sicil_no ? ` · SGK ${s.sgk_sicil_no}` : ""}</div>
                        <div><span className="text-muted-foreground">Ücret: </span><span className="tabular font-medium">{tl(kurustanSayi(s.ucret_kurus))} ₺</span> ({s.tahakkuk_sekli})</div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
