-- Asistanın çalışma biçimi: hizli (tek tek soru) | ajan (Claude Agent, uzun iş).
ALTER TABLE ai_kayit ADD COLUMN bicim TEXT NOT NULL DEFAULT 'hizli' CHECK (bicim IN ('hizli', 'ajan'));
