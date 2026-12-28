-- Prim görevlerinde kök prim yüzdesi (ör. 100 = tam, 50 = yarım)
ALTER TABLE prim_gorev
  ADD COLUMN IF NOT EXISTS prim_yuzdesi NUMERIC(5,2) NOT NULL DEFAULT 100
  CHECK (prim_yuzdesi >= 0 AND prim_yuzdesi <= 200);
