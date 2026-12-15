-- Caso IMG_2437 (outfit beige de la muestra de Michael) cargado a mano en el armario
-- del validador MKM001, para ver qué responde la app cuando el conjunto es monocromático.
DELETE FROM prenda WHERE usuario_id = 'u_v07' AND id LIKE 'caso-%';
INSERT INTO prenda (id, usuario_id, categoria, subcategoria, genero, color_primario, color_secundario,
  patron, formalidad, estacion, manga, largo, confianza, origen, corregida, miniatura, creada_en)
VALUES
  ('caso-2437-sup', 'u_v07', 'superior', 'camisa',    'F', 'beige', NULL, 'liso', 4, 'todo',   'sisa', 'medio', 0.9, 'foto', 0, NULL, '2026-11-21T15:00:00Z'),
  ('caso-2437-inf', 'u_v07', 'inferior', 'pantalon',  'F', 'beige', NULL, 'liso', 4, 'todo',   'n/a',  'largo', 0.9, 'foto', 0, NULL, '2026-11-21T15:00:00Z'),
  ('caso-2437-cal', 'u_v07', 'calzado',  'sandalia',  'F', 'beige', NULL, 'liso', 2, 'verano', 'n/a',  'n/a',   0.9, 'foto', 0, NULL, '2026-11-21T15:00:00Z');
SELECT COUNT(*) AS cargadas FROM prenda WHERE usuario_id = 'u_v07';
