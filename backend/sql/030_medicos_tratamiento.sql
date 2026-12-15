-- ============================================================
--  Agisad – Tratamiento del profesional v30
--  Cómo se nombra al profesional en los mails: 'Dr.', 'Dra.',
--  'Lic.' o NULL (solo nombre y apellido). Reemplaza el "Dr./Dra."
--  fijo, que no sirve para nutricionistas, psicólogas, etc.
-- ============================================================

SET NAMES utf8mb4;
SET time_zone = '-03:00';

ALTER TABLE medicos
  ADD COLUMN tratamiento VARCHAR(10) NULL AFTER apellido;
