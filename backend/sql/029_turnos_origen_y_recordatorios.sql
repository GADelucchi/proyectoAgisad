-- ============================================================
--  Agisad – Origen del turno y recordatorios por mail v29
--  origen: 'paciente' si lo pidió el paciente online, 'agenda' si lo
--  cargó la profesional o su asistente. El tope mensual de los planes
--  cuenta solo los turnos online.
--  recordatorio_*: el envío del recordatorio del día anterior se
--  reserva turno por turno para que no salga dos veces.
-- ============================================================

SET NAMES utf8mb4;
SET time_zone = '-03:00';

ALTER TABLE turnos
  ADD COLUMN origen ENUM('paciente', 'agenda') NOT NULL DEFAULT 'agenda' AFTER estado,
  ADD COLUMN recordatorio_enviado_en DATETIME NULL,
  ADD COLUMN recordatorio_intentos TINYINT UNSIGNED NOT NULL DEFAULT 0;

ALTER TABLE turnos
  ADD INDEX idx_turnos_recordatorio (fecha, estado, recordatorio_enviado_en);

ALTER TABLE turnos
  ADD INDEX idx_turnos_medico_origen_fecha (id_medico, origen, fecha);

-- Los turnos existentes: si el alta la hizo un usuario paciente, fue online.
UPDATE turnos t
INNER JOIN turnos_historial h ON h.id_turno = t.id_turno AND h.estado_previo IS NULL
INNER JOIN usuarios u ON u.id_usuario = h.id_usuario
INNER JOIN roles r ON r.id_rol = u.id_rol
SET t.origen = 'paciente'
WHERE r.nombre = 'paciente';
