/**
 * Ayarlar > Google Workspace (yalnız sunucu/web sürümü, `google.yonet` izni).
 * Tek kurumsal Google Workspace hesabının OAuth 2.0 + PKCE bağlantısı, servis ayarları,
 * varsayılan Drive klasörü / Takvim seçimi, hızlı Gmail / Drive testi ve işlem günlüğü.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2, Cloud, Copy, ExternalLink, Folder, Mail, PlugZap, RefreshCw, Save, Send, Unplug, XCircle,
} from "lucide-react";
import type {
  GoogleDriveOge, GoogleEtkinServisler, GoogleTakvimBilgisi, GoogleTestSonucu, GoogleYonetimOzeti,
} from "../../../../shared/api";
import { Onay } from "@/components/Onay";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hataMesaji } from "@/lib/bicim";
import { islemIzni } from "@/lib/alan-izin";
import { cn } from "@/lib/utils";

const DURUM_BILGI = {
  BAGLI: { metin: "Bağlı", sinif: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
  BAGLI_DEGIL: { metin: "Bağlı değil", sinif: "bg-muted text-muted-foreground" },
  SURESI_DOLDU: { metin: "Süresi doldu", sinif: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200" },
  HATA: { metin: "Hata", sinif: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200" },
} as const;

const SERVIS_ETIKET: Array<{ kod: keyof GoogleEtkinServisler; ad: string; aciklama: string }> = [
  { kod: "gmail", ad: "Gmail", aciklama: "Kurumsal hesaptan e-posta ve doküman eki gönderme" },
  { kod: "drive", ad: "Google Drive", aciklama: "Klasör/dosya listeleme ve Dokümanlar'dan aktarma" },
  { kod: "takvim", ad: "Google Takvim", aciklama: "Ofis takvimini kurumsal takvimle idempotent eşitleme" },
  { kod: "sheets", ad: "Google Sheets", aciklama: "Raporları aktarma ve özel kurumsal tabloları okuma" },
  { kod: "gmailOku", ad: "Gelen e-postaları okuma", aciklama: "Gelen kutusunu akışlara, asistana ve agentlara açar. Açtıktan sonra hesabı yeniden bağlayın" },
];

export default function GoogleAyarlari() {
  const yonetir = islemIzni("google.yonet");
  const gmailIzni = islemIzni("google.gmail");
  const driveIzni = islemIzni("google.drive");
  const takvimIzni = islemIzni("google.takvim");

  const [ozet, setOzet] = useState<GoogleYonetimOzeti | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [izinliAlanAdi, setIzinliAlanAdi] = useState("");
  const [servisler, setServisler] = useState<GoogleEtkinServisler>({ gmail: true, drive: true, takvim: true, sheets: true, gmailOku: false });
  const [driveKlasorId, setDriveKlasorId] = useState<string>("");
  const [driveKlasorAd, setDriveKlasorAd] = useState<string>("");
  const [takvimId, setTakvimId] = useState<string>("primary");
  const [takvimAd, setTakvimAd] = useState<string>("");

  const [klasorler, setKlasorler] = useState<GoogleDriveOge[]>([]);
  const [sonDosyalar, setSonDosyalar] = useState<GoogleDriveOge[]>([]);
  const [takvimler, setTakvimler] = useState<GoogleTakvimBilgisi[]>([]);

  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [baglaniyor, setBaglaniyor] = useState(false);
  const [testEdiliyor, setTestEdiliyor] = useState(false);
  const [testSonucu, setTestSonucu] = useState<GoogleTestSonucu | null>(null);
  const [kesOnay, setKesOnay] = useState(false);

  const [gmailAcik, setGmailAcik] = useState(false);
  const [kime, setKime] = useState("");
  const [konu, setKonu] = useState("");
  const [metin, setMetin] = useState("");
  const [gonderiliyor, setGonderiliyor] = useState(false);

  const yukle = useCallback(async () => {
    if (!yonetir) return;
    try {
      const o = await window.api["google:yonetimOzet"]();
      setOzet(o);
      setClientId(o.clientId);
      setIzinliAlanAdi(o.izinliAlanAdi);
      setServisler(o.etkinServisler);
      setDriveKlasorId(o.varsayilanDriveKlasorId ?? "");
      setDriveKlasorAd(o.varsayilanDriveKlasorAd ?? "");
      setTakvimId(o.varsayilanTakvimId || "primary");
      setTakvimAd(o.varsayilanTakvimAd ?? "");
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  }, [yonetir]);

  useEffect(() => { void yukle(); }, [yukle]);

  // OAuth popup dönüş mesajını dinle
  useEffect(() => {
    const dinle = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      const d = ev.data as { tur?: string; basarili?: boolean; mesaj?: string } | null;
      if (d?.tur !== "google-oauth") return;
      if (d.basarili) toast.success(d.mesaj || "Google Workspace bağlandı");
      else toast.error(d.mesaj || "Google bağlantısı başarısız");
      void yukle();
    };
    window.addEventListener("message", dinle);
    return () => window.removeEventListener("message", dinle);
  }, [yukle]);

  const kaynaklariYukle = useCallback(async () => {
    if (!ozet || ozet.durum !== "BAGLI") return;
    if (driveIzni && ozet.etkinServisler.drive) {
      window.api["google:driveListe"]({ yalnizKlasor: true }).then(setKlasorler, () => undefined);
      window.api["google:driveListe"]({}).then((l) => setSonDosyalar(l.slice(0, 10)), () => undefined);
    }
    if (takvimIzni && ozet.etkinServisler.takvim) {
      window.api["google:takvimListe"]().then(setTakvimler, () => undefined);
    }
  }, [ozet, driveIzni, takvimIzni]);

  useEffect(() => { void kaynaklariYukle(); }, [kaynaklariYukle]);

  if (!yonetir || !ozet) return null;

  const durum = DURUM_BILGI[ozet.durum];

  const ayarKaydet = async () => {
    setKaydediliyor(true);
    try {
      await window.api["google:ayarKaydet"]({
        ...(ozet.envClientId ? {} : { clientId: clientId.trim() || null }),
        ...(ozet.envClientSecret || !clientSecret.trim() ? {} : { clientSecret: clientSecret.trim() }),
        ...(ozet.envAlanAdi ? {} : { izinliAlanAdi: izinliAlanAdi.trim() || null }),
        etkinServisler: servisler,
        varsayilanDriveKlasorId: driveKlasorId || null,
        varsayilanDriveKlasorAd: driveKlasorAd || null,
        varsayilanTakvimId: takvimId || "primary",
        varsayilanTakvimAd: takvimAd || null,
      });
      setClientSecret("");
      toast.success("Google Workspace ayarları kaydedildi");
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setKaydediliyor(false);
    }
  };

  const baglan = async (ayniSekme = false) => {
    setBaglaniyor(true);
    try {
      const { url } = await window.api["google:baglantiBaslat"]();
      if (ayniSekme) {
        window.location.assign(url);
        return;
      }
      const pencere = window.open(url, "hr-google-oauth", "width=540,height=700,noopener=no");
      if (!pencere) {
        toast.info("Açılır pencere engellendi; aynı sekmede açmak için bağlantıyı kullanabilirsiniz.", {
          action: { label: "Aynı sekmede aç", onClick: () => window.location.assign(url) },
        });
      }
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setBaglaniyor(false);
    }
  };

  const testEt = async () => {
    setTestEdiliyor(true);
    try {
      const r = await window.api["google:test"]();
      setTestSonucu(r);
      if (r.tamam) toast.success("Google Workspace bağlantısı sağlıklı");
      else toast.warning("Bazı Google servislerinde uyarı var");
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setTestEdiliyor(false);
    }
  };

  const baglantiKes = async () => {
    try {
      await window.api["google:baglantiKes"]();
      setTestSonucu(null);
      setKlasorler([]);
      setSonDosyalar([]);
      setTakvimler([]);
      toast.success("Google Workspace bağlantısı kesildi");
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    }
  };

  const hizliGonder = async () => {
    const alicilar = kime.split(/[;,]+/).map((s) => s.trim()).filter(Boolean);
    if (!alicilar.length || !konu.trim() || !metin.trim()) return;
    setGonderiliyor(true);
    try {
      await window.api["google:gmailGonder"]({ kime: alicilar, konu: konu.trim(), metin });
      toast.success("E-posta gönderildi");
      setGmailAcik(false);
      setKime(""); setKonu(""); setMetin("");
      await yukle();
    } catch (e) {
      toast.error(hataMesaji(e));
    } finally {
      setGonderiliyor(false);
    }
  };

  const kopyala = async (deger: string) => {
    try { await navigator.clipboard.writeText(deger); toast.success("Panoya kopyalandı"); }
    catch { toast.error("Kopyalanamadı"); }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Bağlantı Durumu */}
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Cloud className="size-4" /> Kurumsal Bağlantı
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", durum.sinif)}>{durum.metin}</span>
              </CardTitle>
              <CardDescription>
                Şirketin tek Google Workspace hesabı sunucuya bağlanır; personeller uygulamaya kendi şifreleriyle giriş yapmaya devam eder.
              </CardDescription>
            </div>
            <Button size="icon" variant="ghost" title="Yenile" onClick={() => void yukle()}>
              <RefreshCw className="size-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-2 text-sm">
            <span className="text-muted-foreground">Bağlı hesap</span>
            <span className="font-mono text-xs">{ozet.hesapEposta ? `${ozet.hesapEposta}${ozet.hesapAd ? ` (${ozet.hesapAd})` : ""}` : "—"}</span>
            <span className="text-muted-foreground">Bağlayan kullanıcı</span>
            <span>{ozet.baglayanKullanici ?? "—"}</span>
            <span className="text-muted-foreground">Bağlantı zamanı</span>
            <span>{ozet.baglantiZamani ? new Date(ozet.baglantiZamani).toLocaleString("tr-TR") : "—"}</span>
            <span className="text-muted-foreground">Verilen kapsam</span>
            <span>{ozet.kapsamlar.length} izin kapsamı</span>
          </div>
          {ozet.sonHata && (
            <p className="rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
              {ozet.sonHata}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void baglan(false)} disabled={baglaniyor}>
              <PlugZap /> {ozet.durum === "BAGLI" ? "Yeniden Bağlan" : "Google Workspace'e Bağlan"}
            </Button>
            {ozet.durum === "BAGLI" && (
              <>
                <Button size="sm" variant="outline" onClick={() => void testEt()} disabled={testEdiliyor}>
                  <CheckCircle2 /> {testEdiliyor ? "Test ediliyor…" : "Bağlantıyı Test Et"}
                </Button>
                {gmailIzni && ozet.etkinServisler.gmail && (
                  <Button size="sm" variant="outline" onClick={() => setGmailAcik(true)}>
                    <Mail /> Hızlı Gmail Gönder
                  </Button>
                )}
                <Button size="sm" variant="destructive" onClick={() => setKesOnay(true)}>
                  <Unplug /> Bağlantıyı Kes
                </Button>
              </>
            )}
          </div>
          {testSonucu && (
            <div className="grid gap-1 rounded-md border p-3 text-xs sm:grid-cols-2">
              {SERVIS_ETIKET.map((s) => {
                const r = testSonucu.servisler[s.kod];
                return (
                  <div key={s.kod} className="flex items-center gap-2">
                    {r.tamam ? <CheckCircle2 className="size-3.5 text-emerald-600" /> : <XCircle className="size-3.5 text-muted-foreground" />}
                    <span className="font-medium">{s.ad}:</span>
                    <span className="text-muted-foreground">{r.mesaj}</span>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* OAuth Uygulama Ayarları */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">OAuth Uygulama Ayarları</CardTitle>
          <CardDescription>
            Google Cloud Console'da <b>Internal</b> OAuth 2.0 istemcisi oluşturup bilgileri aşağıya girin (ya da sunucu ortam değişkenleriyle tanımlayın).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">Client ID {ozet.envClientId && <span className="text-muted-foreground">(ortam değişkeninden)</span>}</Label>
              <Input
                className="h-8 font-mono text-xs"
                value={clientId}
                disabled={ozet.envClientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="xxx.apps.googleusercontent.com"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">
                Client Secret {ozet.envClientSecret ? <span className="text-muted-foreground">(ortam değişkeninden)</span> : ozet.clientSecretKayitli ? <span className="text-emerald-700 dark:text-emerald-300">(kayıtlı)</span> : null}
              </Label>
              <Input
                className="h-8 font-mono text-xs"
                type="password"
                value={clientSecret}
                disabled={ozet.envClientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={ozet.clientSecretKayitli ? "Değiştirmek için yeni değer girin" : "GOCSPX-..."}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">İzinli Workspace alan adı {ozet.envAlanAdi && <span className="text-muted-foreground">(ortam değişkeninden)</span>}</Label>
              <Input
                className="h-8 font-mono text-xs"
                value={izinliAlanAdi}
                disabled={ozet.envAlanAdi}
                onChange={(e) => setIzinliAlanAdi(e.target.value)}
                placeholder="sirketiniz.com"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Redirect URI (Google Cloud'a ekleyin)</Label>
              <div className="flex gap-1.5">
                <Input className="h-8 font-mono text-xs" readOnly value={ozet.redirectUri} />
                <Button size="icon" variant="outline" className="size-8 shrink-0" title="Kopyala" disabled={!ozet.redirectUri} onClick={() => void kopyala(ozet.redirectUri)}>
                  <Copy className="size-3.5" />
                </Button>
              </div>
            </div>
          </div>
          <details className="rounded-md bg-muted/40 p-2.5 text-xs text-muted-foreground">
            <summary className="cursor-pointer font-medium text-foreground">Kurulum adımları (4 adım)</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-4">
              <li>Google Cloud Console'da yeni proje açın ve <b>Gmail API</b>, <b>Google Drive API</b>, <b>Google Calendar API</b>, <b>Google Sheets API</b>'lerini etkinleştirin.</li>
              <li>OAuth onay ekranını <b>Internal (Dahili)</b> olarak ayarlayın.</li>
              <li><b>Web uygulaması</b> türünde OAuth Client ID oluşturup yukarıdaki <b>Redirect URI</b> adresini ekleyin.</li>
              <li>Client ID ve Client Secret bilgilerini kaydedip <b>Google Workspace'e Bağlan</b> düğmesine basın. Ayrıntı: <code>docs/google-workspace-kurulum.md</code>.</li>
            </ol>
          </details>
        </CardContent>
      </Card>

      {/* Servisler ve Varsayılanlar */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Servisler ve Varsayılanlar</CardTitle>
          <CardDescription>Hangi Google servislerinin açık olacağını ve varsayılan hedef klasör/takvimi seçin.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {SERVIS_ETIKET.map((s) => (
              <label key={s.kod} className="flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5 text-sm">
                <Checkbox
                  checked={servisler[s.kod]}
                  onCheckedChange={(ok) => setServisler((e) => ({ ...e, [s.kod]: Boolean(ok) }))}
                />
                <span>
                  <span className="block font-medium">{s.ad}</span>
                  <span className="block text-xs text-muted-foreground">{s.aciklama}</span>
                </span>
              </label>
            ))}
          </div>
          {ozet.durum === "BAGLI" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">Varsayılan Drive klasörü</Label>
                <select
                  className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                  value={driveKlasorId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setDriveKlasorId(id);
                    setDriveKlasorAd(klasorler.find((k) => k.id === id)?.ad ?? "");
                  }}
                >
                  <option value="">Kök klasör (seçilmedi)</option>
                  {driveKlasorId && !klasorler.some((k) => k.id === driveKlasorId) && (
                    <option value={driveKlasorId}>{driveKlasorAd || driveKlasorId}</option>
                  )}
                  {klasorler.map((k) => <option key={k.id} value={k.id}>{k.ad}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Varsayılan Google Takvim</Label>
                <select
                  className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                  value={takvimId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setTakvimId(id);
                    setTakvimAd(takvimler.find((t) => t.id === id)?.ad ?? "");
                  }}
                >
                  <option value="primary">Birincil takvim (primary)</option>
                  {takvimId && takvimId !== "primary" && !takvimler.some((t) => t.id === takvimId) && (
                    <option value={takvimId}>{takvimAd || takvimId}</option>
                  )}
                  {takvimler.map((t) => <option key={t.id} value={t.id}>{t.ad}{t.birincil ? " (birincil)" : ""}</option>)}
                </select>
              </div>
            </div>
          )}
          <Button size="sm" onClick={() => void ayarKaydet()} disabled={kaydediliyor}>
            <Save /> {kaydediliyor ? "Kaydediliyor…" : "Ayarları Kaydet"}
          </Button>
        </CardContent>
      </Card>

      {/* Varsayılan Drive klasöründeki son dosyalar */}
      {ozet.durum === "BAGLI" && sonDosyalar.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base"><Folder className="size-4" /> Drive'daki Son Öğeler</CardTitle>
          </CardHeader>
          <CardContent className="divide-y text-xs">
            {sonDosyalar.map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-2 py-1.5">
                <span className="truncate">{d.klasor ? "📁 " : ""}{d.ad}</span>
                {d.url && (
                  <a href={d.url} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 text-primary hover:underline">
                    Aç <ExternalLink className="size-3" />
                  </a>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* İşlem Günlüğü */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Son Google İşlemleri</CardTitle>
          <CardDescription>Gmail, Drive, Takvim ve Sheets işlemlerinin son 40 kaydı (e-posta gövdesi ve sırlar saklanmaz).</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="max-h-64 overflow-auto rounded-md border text-xs">
            <table className="w-full">
              <thead className="sticky top-0 bg-muted/60 text-left">
                <tr>
                  <th className="px-2 py-1.5">Zaman</th>
                  <th className="px-2 py-1.5">Servis</th>
                  <th className="px-2 py-1.5">Kullanıcı</th>
                  <th className="px-2 py-1.5">Özet</th>
                  <th className="px-2 py-1.5">Durum</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {ozet.gunluk.map((g) => (
                  <tr key={g.id}>
                    <td className="whitespace-nowrap px-2 py-1 text-muted-foreground">{new Date(g.zaman).toLocaleString("tr-TR")}</td>
                    <td className="px-2 py-1 font-mono">{g.servis}</td>
                    <td className="px-2 py-1">{g.kullanici}</td>
                    <td className="px-2 py-1">
                      <span>{g.ozet}</span>
                      {g.hata && <span className="ml-1 text-destructive">({g.hata})</span>}
                      {g.disUrl && (
                        <a href={g.disUrl} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-0.5 text-primary hover:underline">
                          Bağlantı <ExternalLink className="size-3" />
                        </a>
                      )}
                    </td>
                    <td className="px-2 py-1">
                      <span className={g.durum === "BASARILI" ? "text-emerald-700 dark:text-emerald-300" : "text-destructive"}>
                        {g.durum === "BASARILI" ? "Tamam" : "Hata"}
                      </span>
                    </td>
                  </tr>
                ))}
                {!ozet.gunluk.length && (
                  <tr><td colSpan={5} className="px-3 py-4 text-center text-muted-foreground">Henüz işlem kaydı yok.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Onay
        acik={kesOnay}
        kapat={() => setKesOnay(false)}
        baslik="Google Workspace bağlantısı kesilsin mi?"
        aciklama="Kayıtlı erişim belirteçleri silinecek ve Gmail, Drive, Takvim, Sheets işlemleri yeniden bağlanana kadar çalışmayacaktır."
        onayMetni="Bağlantıyı kes"
        onayla={baglantiKes}
      />

      <Dialog open={gmailAcik} onOpenChange={setGmailAcik}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Hızlı Gmail Gönder</DialogTitle>
            <DialogDescription>Kurumsal hesaptan ({ozet.hesapEposta}) test veya bildirim e-postası gönderir.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Alıcı (birden fazlaysa virgülle ayırın)</Label>
              <Input value={kime} onChange={(e) => setKime(e.target.value)} placeholder="ornek@sirketiniz.com" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Konu</Label>
              <Input value={konu} onChange={(e) => setKonu(e.target.value)} placeholder="Test e-postası" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Mesaj</Label>
              <Textarea rows={4} value={metin} onChange={(e) => setMetin(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setGmailAcik(false)}>Vazgeç</Button>
            <Button onClick={() => void hizliGonder()} disabled={gonderiliyor || !kime.trim() || !konu.trim() || !metin.trim()}>
              <Send /> {gonderiliyor ? "Gönderiliyor…" : "Gönder"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
