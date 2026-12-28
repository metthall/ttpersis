-- 4632 sayılı Kanun Ek Madde 2 ve OKS Yönetmeliği: 5 ve üzeri çalışanı olan işverenler otomatik BES (OKS) kapsamındadır.
-- OTOMATIK: ilgili aydaki sigortalı çalışan sayısı >= 5 ise uygula, < 5 ise muaf.
-- DAHIL: çalışan sayısı sonradan 5'in altına düşse de yükümlülük sürdüğü için uygula.
-- HARIC: kapsam dışı / ertesi takvim yılı başına kadar muaf.
ALTER TABLE firma
  ADD COLUMN IF NOT EXISTS otomatik_bes TEXT NOT NULL DEFAULT 'OTOMATIK'
  CHECK (otomatik_bes IN ('OTOMATIK', 'DAHIL', 'HARIC'));
