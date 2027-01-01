/**
 * Ana Sayfa 24 sütunlu serbest 2D ızgara motoru (saf TypeScript, harici bağımlılık yok).
 * - Kullanıcı kartı herhangi bir (x, y) hücresine bırakabilir; diğer kartlar asla sola/yukarı sıkıştırılmaz.
 * - Çakışan kartlar yalnızca aktif kartın altına (kendi x değerini koruyarak) itilir.
 */

export const IZGARA_SUTUN = 24;
export const IZGARA_BOSLUK_PX = 12;
export const IZGARA_SATIR_PX = 25;
export const IZGARA_MAX_SATIR = 3200;
export const IZGARA_MAX_YUKSEKLIK = 40;

export interface IzgaraOgesi {
  oid: string;
  w: number;
  h: number;
  x?: number;
  y?: number;
}

export type YerlesikOge<T extends IzgaraOgesi> = T & { x: number; y: number };

export function sinirla(deger: number, alt: number, ust: number): number {
  return Math.max(alt, Math.min(ust, deger));
}

export function cakisiyorMu(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function okumaSirasi<T extends { x: number; y: number }>(ogeler: readonly T[]): T[] {
  return [...ogeler].sort((a, b) => (a.y - b.y) || (a.x - b.x));
}

export function ilkBosKonum(
  yerlesikler: ReadonlyArray<{ x: number; y: number; w: number; h: number }>,
  w: number,
  h: number,
  baslangicY = 1,
): { x: number; y: number } {
  const gen = sinirla(w, 1, IZGARA_SUTUN);
  const yuk = sinirla(h, 1, IZGARA_MAX_YUKSEKLIK);
  const maxX = IZGARA_SUTUN - gen + 1;
  for (let y = sinirla(baslangicY, 1, IZGARA_MAX_SATIR); y <= IZGARA_MAX_SATIR - yuk + 1; y++) {
    for (let x = 1; x <= maxX; x++) {
      const aday = { x, y, w: gen, h: yuk };
      if (!yerlesikler.some((m) => cakisiyorMu(aday, m))) {
        return { x, y };
      }
    }
  }
  throw new Error("Izgarada bu boyutta boş yer yok. Kartı küçültün veya bazı kartları kaldırın.");
}

function gecerliKoordinat(o: IzgaraOgesi): boolean {
  return (
    typeof o.x === "number" && Number.isInteger(o.x) && o.x >= 1 && o.x + o.w - 1 <= IZGARA_SUTUN
    && typeof o.y === "number" && Number.isInteger(o.y) && o.y >= 1 && o.y <= IZGARA_MAX_SATIR
  );
}

/**
 * Geçerli (x, y) taşıyan öğeleri oldukları konumda korur (çakışma varsa sonrakini aynı x ile aşağı iter);
 * koordinatı eksik veya geçersiz öğeleri ilk boş hücreye yerleştirir.
 */
export function yerlesimiTamamla<T extends IzgaraOgesi>(ogeler: readonly T[]): YerlesikOge<T>[] {
  const sabitler: YerlesikOge<T>[] = [];
  const eksikler: T[] = [];

  for (const oge of ogeler) {
    if (gecerliKoordinat(oge)) {
      const aday: YerlesikOge<T> = { ...oge, x: oge.x!, y: Math.min(oge.y!, IZGARA_MAX_SATIR - oge.h + 1) };
      const maksY = IZGARA_MAX_SATIR - aday.h + 1;
      let deneme = 0;
      while (sabitler.some((m) => cakisiyorMu(aday, m)) && deneme < IZGARA_MAX_SATIR) {
        const engel = sabitler.find((m) => cakisiyorMu(aday, m))!;
        const yeniY = sinirla(engel.y + engel.h, 1, maksY);
        if (yeniY <= aday.y) { Object.assign(aday, ilkBosKonum(sabitler, aday.w, aday.h)); break; }
        aday.y = yeniY;
        deneme++;
      }
      sabitler.push(aday);
    } else {
      eksikler.push(oge);
    }
  }

  for (const oge of eksikler) {
    const { x, y } = ilkBosKonum(sabitler, oge.w, oge.h);
    sabitler.push({ ...oge, x, y });
  }

  return okumaSirasi(sabitler);
}

/**
 * Aktif öğeyi hedef (x, y, w, h) konumunda sabit tutar ve yalnızca onunla (veya ittiği öğelerle)
 * çakışan diğer öğeleri aynı x değerini koruyarak aşağı iter. Dokunulmayan kartları sıkıştırmaz.
 */
export function cakismaCoz<T extends IzgaraOgesi>(
  ogeler: readonly T[],
  aktifOid: string,
  hedef: { x?: number; y?: number; w?: number; h?: number },
): YerlesikOge<T>[] {
  const liste = yerlesimiTamamla(ogeler).map((o) => ({ ...o }));
  const aktif = liste.find((o) => o.oid === aktifOid);
  if (!aktif) return liste;

  const yeniW = sinirla(Math.round(hedef.w ?? aktif.w), 1, IZGARA_SUTUN);
  const yeniH = sinirla(Math.round(hedef.h ?? aktif.h), 1, IZGARA_MAX_YUKSEKLIK);
  aktif.w = yeniW;
  aktif.h = yeniH;
  aktif.x = sinirla(Math.round(hedef.x ?? aktif.x), 1, IZGARA_SUTUN - yeniW + 1);
  aktif.y = sinirla(Math.round(hedef.y ?? aktif.y), 1, IZGARA_MAX_SATIR - yeniH + 1);

  const kuyruk: YerlesikOge<T>[] = [aktif];
  let adim = 0;
  while (kuyruk.length > 0 && adim < 600) {
    const kaynak = kuyruk.shift()!;
    adim++;
    for (const diger of liste) {
      if (diger.oid === aktifOid || diger.oid === kaynak.oid) continue;
      if (cakisiyorMu(kaynak, diger)) {
        const maksY = IZGARA_MAX_SATIR - diger.h + 1;
        const yeniY = sinirla(kaynak.y + kaynak.h, 1, maksY);
        if (yeniY > diger.y) {
          diger.y = yeniY;
        } else {
          Object.assign(diger, ilkBosKonum(liste.filter((o) => o.oid !== diger.oid), diger.w, diger.h));
        }
        kuyruk.push(diger);
      }
    }
  }

  return okumaSirasi(liste);
}

/** İsteğe bağlı manuel sıkıştırma: okuma sırasını koruyarak tüm kartları en üst-soldan boşluksuz dizer. */
export function yerlesimiSikistir<T extends IzgaraOgesi>(ogeler: readonly T[]): YerlesikOge<T>[] {
  const sirali = okumaSirasi(yerlesimiTamamla(ogeler));
  const sonuc: YerlesikOge<T>[] = [];
  for (const oge of sirali) {
    const { x, y } = ilkBosKonum(sonuc, oge.w, oge.h);
    sonuc.push({ ...oge, x, y });
  }
  return okumaSirasi(sonuc);
}

export function enAltSatir(ogeler: ReadonlyArray<{ y?: number; h: number }>): number {
  let max = 1;
  for (const o of ogeler) {
    const alt = (o.y ?? 1) + o.h - 1;
    if (alt > max) max = alt;
  }
  return max;
}

export interface IzgaraDikdortgen {
  left: number;
  top: number;
  width: number;
}

export interface IzgaraOlcu {
  satirPx: number;
  satirBoslukPx: number;
  sutunBoslukPx: number;
}

const VARSAYILAN_OLCU: IzgaraOlcu = {
  satirPx: IZGARA_SATIR_PX,
  satirBoslukPx: IZGARA_BOSLUK_PX,
  sutunBoslukPx: IZGARA_BOSLUK_PX,
};

export function hucreHesapla(
  gridRect: IzgaraDikdortgen,
  clientX: number,
  clientY: number,
  grabOffsetX: number,
  grabOffsetY: number,
  w: number,
  olcu: IzgaraOlcu = VARSAYILAN_OLCU,
): { x: number; y: number } {
  const colW = (gridRect.width - (IZGARA_SUTUN - 1) * olcu.sutunBoslukPx) / IZGARA_SUTUN;
  const colStride = Math.max(1, colW + olcu.sutunBoslukPx);
  const rowStride = Math.max(1, olcu.satirPx + olcu.satirBoslukPx);
  const relX = clientX - grabOffsetX - gridRect.left;
  const relY = clientY - grabOffsetY - gridRect.top;
  return {
    x: sinirla(Math.round(relX / colStride) + 1, 1, IZGARA_SUTUN - w + 1),
    y: sinirla(Math.round(relY / rowStride) + 1, 1, IZGARA_MAX_SATIR),
  };
}

export function boyutHesapla(
  gridRect: IzgaraDikdortgen,
  cardLeft: number,
  cardTop: number,
  clientX: number,
  clientY: number,
  x: number,
  minW: number,
  minH: number,
  olcu: IzgaraOlcu = VARSAYILAN_OLCU,
): { w: number; h: number } {
  const colW = (gridRect.width - (IZGARA_SUTUN - 1) * olcu.sutunBoslukPx) / IZGARA_SUTUN;
  const colStride = Math.max(1, colW + olcu.sutunBoslukPx);
  const rowStride = Math.max(1, olcu.satirPx + olcu.satirBoslukPx);
  const w = sinirla(Math.round((clientX - cardLeft + olcu.sutunBoslukPx) / colStride), minW, IZGARA_SUTUN - x + 1);
  const h = sinirla(Math.round((clientY - cardTop + olcu.satirBoslukPx) / rowStride), minH, IZGARA_MAX_YUKSEKLIK);
  return { w, h };
}

/** Eski 12 sütun/136 px kayıtları bir kez çevirir; ayar işareti tekrar büyümeyi önler. */
export function izgaraGoc<T extends IzgaraOgesi & { ayar: Record<string, unknown> }>(o: T): T {
  if (o.ayar.izgaraSurumu === 2) return o;
  return { ...o, w: o.w * 2, h: o.h * 4,
    ...(o.x === undefined ? {} : { x: (o.x - 1) * 2 + 1 }),
    ...(o.y === undefined ? {} : { y: (o.y - 1) * 4 + 1 }),
    ayar: { ...o.ayar, izgaraSurumu: 2 } };
}
