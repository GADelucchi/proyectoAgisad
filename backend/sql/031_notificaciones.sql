-- ============================================================
--  Agisad – Notificaciones (campanita) v31
--  Avisos dentro de la app para profesionales, asistentes y admin,
--  y qué canal elige cada usuario para cada tipo de aviso.
--  `clave` evita repetir un aviso (ej. "vence la membresía el X"):
--  es única por usuario; NULL no se deduplica.
-- ============================================================

SET NAMES utf8mb4;
SET time_zone = '-03:00';

CREATE TABLE IF NOT EXISTS notificaciones (
  id_notificacion BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_usuario      INT UNSIGNED    NOT NULL,
  tipo            VARCHAR(40)     NOT NULL,
  titulo          VARCHAR(160)    NOT NULL,
  cuerpo          VARCHAR(500)    NULL,
  link            VARCHAR(255)    NULL,
  clave           VARCHAR(120)    NULL,
  -- 1 = marca interna de "ya avisado por mail" (sin campanita): no se muestra.
  oculta          TINYINT(1)      NOT NULL DEFAULT 0,
  leida_en        DATETIME        NULL,
  creado_en       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_notificacion),
  UNIQUE KEY uq_notif_usuario_clave (id_usuario, clave),
  INDEX idx_notif_usuario (id_usuario, oculta, leida_en, creado_en),
  INDEX idx_notif_creado (creado_en),
  CONSTRAINT fk_notif_usuario
    FOREIGN KEY (id_usuario) REFERENCES usuarios (id_usuario)
    ON DELETE CASCADE
) ENGINE = InnoDB;

-- Sin fila = valores por defecto (campanita y mail activados).
-- Para turno nuevo, cancelación y recetas el mail sigue guardado en las
-- columnas de medicos (notif_turno_nuevo, notif_cancelacion,
-- enviar_recetas_mail): acá solo se guarda la campanita de esos tipos.
CREATE TABLE IF NOT EXISTS notificacion_preferencias (
  id_usuario INT UNSIGNED NOT NULL,
  tipo       VARCHAR(40)  NOT NULL,
  campanita  TINYINT(1)   NOT NULL DEFAULT 1,
  mail       TINYINT(1)   NOT NULL DEFAULT 1,
  PRIMARY KEY (id_usuario, tipo),
  CONSTRAINT fk_notif_pref_usuario
    FOREIGN KEY (id_usuario) REFERENCES usuarios (id_usuario)
    ON DELETE CASCADE
) ENGINE = InnoDB;
