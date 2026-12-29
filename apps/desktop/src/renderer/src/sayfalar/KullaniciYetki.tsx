/**
 * Kullanıcılar ve yetkiler (yalnız sunucu sürümü, yalnız "kullanici.yonet" izni olanlar): kullanıcı, rol, firma yetkisi, denetim izi ve
 * parametre onayı sunucunun yönetim sayfasındadır; buradan açılır (oturum aynıdır, ayrıca giriş istemez).
 */
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function KullaniciYetki() {
  return (
    <div className="max-w-xl space-y-3 pt-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck className="size-5" /> Kullanıcılar ve yetkiler</h2>
      <p className="text-sm text-muted-foreground">
        Kullanıcı ekleme, rol ve yetki ayarı, firma yetkisi, denetim izi ve parametre onayı yönetim sayfasında yapılır. Sayfa yeni sekmede açılır.
      </p>
      <Button onClick={() => window.open("/admin/#kullanicilar", "_blank", "noopener")}>Sunucu Yönetimi'ni aç</Button>
    </div>
  );
}
