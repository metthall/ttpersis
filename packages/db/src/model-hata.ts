/** Veri modeli ve ölçü dili hataları (kullanıcıya gösterilir). OlcuHatasi ifadedeki yeri de taşır. */
export class ModelHatasi extends Error {}
export class OlcuHatasi extends ModelHatasi {
  constructor(mesaj: string, readonly bas = 0, readonly son = bas + 1) { super(mesaj); }
}
