-- Prepara y limpia la prueba E9 (el filtro de género no debe mezclar).
-- Con estas tres prendas femeninas dentro del armario de un perfil M, aceptacion.py
-- comprueba que ninguna se cuele. Sin ellas la comprobación pasa por vacío.

-- preparar:
INSERT OR IGNORE INTO prenda (id, usuario_id, categoria, subcategoria, genero, color_primario, color_secundario, patron, formalidad, estacion, manga, largo, confianza, origen, corregida, miniatura, creada_en) VALUES
  ('xF01','u_demoM','inferior','falda','F','rosa',NULL,'liso',4,'todo','n/a','medio',1.0,'sembrado',0,NULL,'2026-11-21T10:00:00-05:00'),
  ('xF02','u_demoM','superior','blusa','F','rojo',NULL,'liso',4,'todo','larga','normal',1.0,'sembrado',0,NULL,'2026-11-21T10:00:00-05:00'),
  ('xF03','u_demoM','calzado','sandalia','F','rosa',NULL,'liso',4,'todo','n/a','n/a',1.0,'sembrado',0,NULL,'2026-11-21T10:00:00-05:00');

-- limpiar (después de la prueba, para no dejar el armario de demostración mezclado):
-- DELETE FROM prenda WHERE id IN ('xF01','xF02','xF03');
-- DELETE FROM outfit_cache WHERE usuario_id IN ('u_demoM','u_demoF');
