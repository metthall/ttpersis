/**
 * Motor sonucu belleği. Kilitlenmemiş aylar her okumada yeniden hesaplanır; raporlar yılın bütün aylarını okuduğundan
 * aynı girdi defalarca çözülüyordu. `hesapla` saf olduğu için (aynı girdi + aynı parametre seti = aynı sonuç) sonuç,
 * girdinin tamamıyla anahtarlanıp saklanır: kart, puantaj, izin ya da devir değişince girdi değişir ve yeniden hesaplanır;
 * ayrıca geçersizleştirme gerekmez. Sonuç ortak kullanıldığından dondurulur.
 */
import { hesapla, parametre, type BordroGirdi } from "@bordro/motor";

type Sonuc = ReturnType<typeof hesapla>;
const EN_COK = 20_000;
let bellek = new WeakMap<object, Map<string, Sonuc>>();

export function hesaplaBellekli(girdi: BordroGirdi): Sonuc {
  const p = parametre(girdi.yil, girdi.ay);
  let m = bellek.get(p);
  if (!m) bellek.set(p, (m = new Map()));
  const anahtar = JSON.stringify(girdi);
  const var_ = m.get(anahtar);
  if (var_) {
    m.delete(anahtar); m.set(anahtar, var_); // en son kullanılan sona
    return var_;
  }
  const s = Object.freeze(hesapla(girdi, p));
  m.set(anahtar, s);
  if (m.size > EN_COK) m.delete(m.keys().next().value!);
  return s;
}

/** Yalnız testler için. */
export function hesapBelleginiTemizle(): void { bellek = new WeakMap(); }
