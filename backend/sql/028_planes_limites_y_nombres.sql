-- ============================================================
--  Agisad – Límites de los planes y nombres nuevos v28
--  Los límites que promete la landing pasan a estar en el catálogo
--  y el backend los hace cumplir. NULL = sin límite.
--  Los códigos (inicial, medio, profesional, empresarial) NO cambian:
--  membresías y pagos siguen apuntando a los mismos planes.
-- ============================================================

SET NAMES utf8mb4;
SET time_zone = '-03:00';

ALTER TABLE membresia_planes
  ADD COLUMN limite_turnos_mes SMALLINT UNSIGNED NULL
    COMMENT 'Turnos online (pedidos por pacientes) por mes de agenda. NULL = sin límite'
    AFTER limite_asistentes,
  ADD COLUMN limite_consultorios TINYINT UNSIGNED NULL
    COMMENT 'Consultorios propios activos. NULL = sin límite'
    AFTER limite_turnos_mes,
  ADD COLUMN permite_recordatorios TINYINT(1) NOT NULL DEFAULT 0
    COMMENT 'Recordatorio por mail al paciente el día anterior al turno'
    AFTER limite_consultorios;

UPDATE membresia_planes
SET nombre = 'Agenda Inicial',
    descripcion = 'Agenda online para quien arranca: hasta 100 turnos por mes y 1 consultorio',
    permite_turnos = 1,
    limite_turnos_mes = 100,
    limite_consultorios = 1,
    permite_recordatorios = 0,
    permite_asistentes = 0,
    limite_asistentes = 0
WHERE codigo = 'inicial';

UPDATE membresia_planes
SET nombre = 'Agenda',
    descripcion = 'Agenda online con recordatorios: hasta 350 turnos por mes y 2 consultorios',
    permite_turnos = 1,
    limite_turnos_mes = 350,
    limite_consultorios = 2,
    permite_recordatorios = 1,
    permite_asistentes = 0,
    limite_asistentes = 0
WHERE codigo = 'medio';

UPDATE membresia_planes
SET nombre = 'Agenda + Equipo',
    descripcion = 'Turnos ilimitados, hasta 5 consultorios y 2 asistentes',
    permite_turnos = 1,
    limite_turnos_mes = NULL,
    limite_consultorios = 5,
    permite_recordatorios = 1,
    permite_asistentes = 1,
    limite_asistentes = 2
WHERE codigo = 'profesional';

UPDATE membresia_planes
SET nombre = 'Clínica',
    descripcion = 'Cuenta de gerente para una clínica: turnos ilimitados y hasta 5 asistentes',
    permite_turnos = 1,
    limite_turnos_mes = NULL,
    limite_consultorios = NULL,
    permite_recordatorios = 1,
    permite_asistentes = 1,
    limite_asistentes = 5
WHERE codigo = 'empresarial';

-- Planes históricos asignados a mano: conservan todo habilitado.
UPDATE membresia_planes
SET permite_recordatorios = 1
WHERE codigo = 'legacy';
