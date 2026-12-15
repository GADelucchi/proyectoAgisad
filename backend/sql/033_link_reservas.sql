-- ============================================================
--  Agisad – Link de reservas propio v33
--  agisad.ar/reservar/<slug>: el paciente reserva sin crear cuenta.
--   - medicos.slug: la parte final del link (nombre-apellido, editable).
--     El backend completa los que falten al arrancar.
--   - reserva_codigos: código de 6 dígitos enviado al email antes de
--     reservar. Guarda el turno y los datos pedidos hasta que se confirma.
--   - usuarios.password_definida: 0 si la cuenta se creó sin que la persona
--     eligiera contraseña (reserva sin cuenta o alta manual del profesional).
--     Con 0 se le ofrece "Crear mi cuenta" con los datos ya guardados.
-- ============================================================

SET NAMES utf8mb4;
SET time_zone = '-03:00';

ALTER TABLE medicos
  ADD COLUMN slug VARCHAR(60) NULL AFTER apellido;

ALTER TABLE medicos
  ADD UNIQUE KEY uq_medicos_slug (slug);

ALTER TABLE usuarios
  ADD COLUMN password_definida TINYINT(1) NOT NULL DEFAULT 1 AFTER password_hash;

CREATE TABLE IF NOT EXISTS reserva_codigos (
  id_reserva_codigo INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  token             CHAR(32)      NOT NULL,
  id_medico         INT UNSIGNED  NOT NULL,
  email             VARCHAR(150)  NOT NULL,
  dni               VARCHAR(20)   NOT NULL,
  codigo_hash       CHAR(64)      NOT NULL,
  payload           JSON          NOT NULL,
  intentos          TINYINT UNSIGNED NOT NULL DEFAULT 0,
  ip                VARCHAR(45)   NULL,
  expira_en         DATETIME      NOT NULL,
  usado_en          DATETIME      NULL,
  creado_en         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_reserva_codigo),
  UNIQUE KEY uq_reserva_codigo_token (token),
  INDEX idx_reserva_codigo_email (email, creado_en),
  INDEX idx_reserva_codigo_dni (dni, creado_en),
  INDEX idx_reserva_codigo_expira (expira_en),
  CONSTRAINT fk_reserva_codigo_medico
    FOREIGN KEY (id_medico) REFERENCES medicos (id_medico)
    ON DELETE CASCADE
) ENGINE = InnoDB;
