import { z } from 'zod';
import type { Havuz } from '@bordro/db-pg';
import type { TazminatGirdi } from '@bordro/db/tazminat-tipler';
import { HttpHatasi, type Kimlik } from '../kimlik.js';
import { tazminatEskiTaslak,tazminatSil,tazminatDurum,tazminatGetir,tazminatHesapla,tazminatKaydet,tazminatListe,tazminatPersonelYetki } from '../bordro/tazminat.js';
const id=z.number().int().positive(), para=z.number().int().min(0).max(1e13);
const tarih=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/).refine(s=>!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s,'Geçersiz tarih');
const girdi=z.object({personelId:id,cikis:z.object({
  cikisTarihi:tarih,cikisKodu:z.string().min(1).max(10),kidemBaslangic:tarih.nullish(),
  kidemHak:z.boolean().nullish(),ihbarHak:z.boolean().nullish(),ihbarGun:z.number().int().min(0).max(365).nullish(),
  aciklama:z.string().max(500).nullish(),
}).strict(),aylikBrutKurus:para.nullish(),yemekKurus:para.nullish(),hesapAyiDahil:z.boolean(),
  primAylar:z.array(z.object({donem:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),brutKurus:para,dahil:z.boolean(),kaynakBrutKurus:para})).length(12).optional(),
}).strict();
function dogrula<T>(s:z.ZodType<T>,v:unknown):T { const r=s.safeParse(v); if(!r.success) throw new HttpHatasi(422,'gecersiz-girdi',r.error.issues[0]?.message??'Geçersiz girdi'); return r.data; }
export const tazminatKanallari={
  async eskiTaslak(db:Havuz,k:Kimlik,a:unknown[],ip:string|null) { const [p,t]=dogrula(z.tuple([id,tarih]),a); return tazminatEskiTaslak(db,k,ip,p,t); },
  async sil(db:Havuz,k:Kimlik,a:unknown[],ip:string|null) { const [i,s]=dogrula(z.tuple([id,id]),a); await tazminatSil(db,k,ip,i,s); return null; },
  async onizle(db:Havuz,k:Kimlik,a:unknown[]) { const g=dogrula(girdi,a[0]) as TazminatGirdi; await tazminatPersonelYetki(db,k,g.personelId); return tazminatHesapla(db,g); },
  async liste(db:Havuz,k:Kimlik,a:unknown[]) { const [f,d]=dogrula(z.tuple([id.nullable(),z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)]),a); return tazminatListe(db,k,f,d); },
  async getir(db:Havuz,k:Kimlik,a:unknown[]) { return tazminatGetir(db,k,dogrula(id,a[0])); },
  async kaydet(db:Havuz,k:Kimlik,a:unknown[],ip:string|null) { const [g,i,s]=dogrula(z.tuple([girdi,id.nullable(),id.nullable()]),a); return tazminatKaydet(db,k,ip,g as TazminatGirdi,i,s); },
  async durum(db:Havuz,k:Kimlik,a:unknown[],ip:string|null) { const [i,s,d]=dogrula(z.tuple([id,id,z.enum(['TASLAK','KESINLESEN'])]),a); return tazminatDurum(db,k,ip,i,s,d); },
};
