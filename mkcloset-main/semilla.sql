-- Semilla: doce validadores (6 M / 6 F) + dos armarios sembrados (E6, E8).
-- Los códigos son de ejemplo para desarrollo; los definitivos se generan con POST /api/codigo.

INSERT OR IGNORE INTO usuario (id, alias, genero, rango_etario, ciudad, codigo_acceso, creado_en, registrado_en) VALUES
  ('u_v01','validador 01','F','25-30',NULL,'MKF001','2026-11-21T09:00:00-05:00',NULL),
  ('u_v02','validador 02','F','25-30',NULL,'MKF002','2026-11-21T09:00:00-05:00',NULL),
  ('u_v03','validador 03','F','25-30',NULL,'MKF003','2026-11-21T09:00:00-05:00',NULL),
  ('u_v04','validador 04','F','25-30',NULL,'MKF004','2026-11-21T09:00:00-05:00',NULL),
  ('u_v05','validador 05','F','25-30',NULL,'MKF005','2026-11-21T09:00:00-05:00',NULL),
  ('u_v06','validador 06','F','25-30',NULL,'MKF006','2026-11-21T09:00:00-05:00',NULL),
  ('u_v07','validador 07','M','25-30',NULL,'MKM001','2026-11-21T09:00:00-05:00',NULL),
  ('u_v08','validador 08','M','25-30',NULL,'MKM002','2026-11-21T09:00:00-05:00',NULL),
  ('u_v09','validador 09','M','25-30',NULL,'MKM003','2026-11-21T09:00:00-05:00',NULL),
  ('u_v10','validador 10','M','25-30',NULL,'MKM004','2026-11-21T09:00:00-05:00',NULL),
  ('u_v11','validador 11','M','25-30',NULL,'MKM005','2026-11-21T09:00:00-05:00',NULL),
  ('u_v12','validador 12','M','25-30',NULL,'MKM006','2026-11-21T09:00:00-05:00',NULL),
  ('u_demoF','demostración F','F','31-40','Quito','DEMOF1','2026-11-21T09:00:00-05:00',NULL),
  ('u_demoM','demostración M','M','31-40','Quito','DEMOM1','2026-11-21T09:00:00-05:00',NULL);

-- Los armarios de demostración ya no viajan aquí: los genera tools/sembrar_armario.py
-- con fotos reales del banco y se aplican con semilla-armarios.sql.
