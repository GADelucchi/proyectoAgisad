-- ============================================================
--  Agisad – Guía de primera vez v34
--  usuarios.guia_inicio_pendiente: 1 mientras el profesional no vio
--  (o salteó) el recorrido del panel. Las cuentas que ya existen quedan
--  en 0: el recorrido se muestra solo a los profesionales que se
--  registran desde ahora. Cualquiera lo puede repetir con "Ver recorrido".
-- ============================================================

SET NAMES utf8mb4;

ALTER TABLE usuarios
  ADD COLUMN guia_inicio_pendiente TINYINT(1) NOT NULL DEFAULT 0 AFTER password_definida;
