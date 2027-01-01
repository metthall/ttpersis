import { describe, expect, it } from 'vitest';
import { tazminatUcretBilesenleri } from '../src/index.js';
import { readFileSync } from 'node:fs';
describe('Tazminat ücreti şirket kuralı / Python eşitliği', () => {
  it('Python referansının bütün sentetik vakaları kuruşu kuruşuna aynıdır',()=>{
    const vakalar=JSON.parse(readFileSync(new URL('./fixtures/tazminat-ucret.json',import.meta.url),'utf8')) as Array<{aylik:string;yemek:string;satis:boolean;primler:Array<{brut:string;dahil:boolean}>;beklenen:{aySayisi:number;ortalama:string;giydirilmis:string}}>;
    expect(vakalar.length).toBe(20);
    for(const v of vakalar){const r=tazminatUcretBilesenleri(v.aylik,v.yemek,v.primler,v.satis);expect({aySayisi:r.aySayisi,ortalama:r.ortalama.toFixed(2),giydirilmis:r.giydirilmis.toFixed(2)}).toEqual(v.beklenen);}
  });
  it('eşiği ve dışlanan ayları bölenin dışında tutar; kuruşu yarım yukarı yuvarlar', () => {
    const r = tazminatUcretBilesenleri('40000','5000',[
      {brut:'999.99',dahil:true},{brut:'1000',dahil:true},{brut:'2000',dahil:true},
      {brut:'3000.01',dahil:true},{brut:'9000',dahil:false},
    ],true);
    expect([r.aySayisi,r.ortalama.toFixed(2),r.giydirilmis.toFixed(2)]).toEqual([2,'2500.01','47500.01']);
  });
  it('satış dışındaki personelde prim seçilse bile eklemez', () => {
    const r = tazminatUcretBilesenleri('40000','5000',[{brut:'2000',dahil:true}],false);
    expect([r.aySayisi,r.giydirilmis.toFixed(2)]).toEqual([0,'45000.00']);
  });
});
