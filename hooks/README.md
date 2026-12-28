# hooks — olay betikleri

**Durum: planlı, ihtiyaç doğunca.** Bir olay olduğunda çalışan betikler (bordro kilitlendi, yedek başarısız, yeni kullanıcı). `ops/custom/`'dan farkı: elle değil, olayla çalışır. Her hook manifestte hangi olaya bağlandığını söyler; hata ana işlemi bozmaz, yalnız günlüğe yazar. Bordroya yazmaz.
