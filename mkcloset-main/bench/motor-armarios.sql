-- usuario de prueba local para el mensaje de «falta» y el escenario de Michael
DELETE FROM prenda WHERE usuario_id IN ('u_prueba', 'u_prueba2');
DELETE FROM usuario WHERE id IN ('u_prueba', 'u_prueba2');

INSERT INTO usuario (id, alias, genero, rango_etario, ciudad, codigo_acceso, creado_en, registrado_en)
VALUES
  ('u_prueba', 'prueba formalidad', 'F', '31-40', 'Quito', 'PRUEBA1', '2026-12-03T00:00:00Z', NULL),
  ('u_prueba2', 'prueba michael', 'F', '31-40', 'Quito', 'PRUEBA2', '2026-12-03T00:00:00Z', NULL);

-- A: todo deportivo (formalidad 1). Con ocasión Formal no entra nada: mensaje nuevo.
INSERT INTO prenda (id, usuario_id, categoria, subcategoria, genero, color_primario, color_secundario, patron, formalidad, estacion, manga, largo, confianza, origen, corregida, miniatura, creada_en) VALUES
 ('p_aaa00001','u_prueba','superior','camiseta','F','blanco',NULL,'liso',1,'verano','corta','corto',0.9,'foto',0,NULL,'2026-12-03T00:00:01Z'),
 ('p_aaa00002','u_prueba','inferior','short','F','gris',NULL,'liso',1,'verano','n/a','corto',0.9,'foto',0,NULL,'2026-12-03T00:00:02Z'),
 ('p_aaa00003','u_prueba','calzado','zapatilla','F','blanco',NULL,'liso',1,'verano','n/a','n/a',0.9,'foto',0,NULL,'2026-12-03T00:00:03Z');

-- B: las seis prendas reales de Michael, tal como quedaron en la D1 remota
INSERT INTO prenda (id, usuario_id, categoria, subcategoria, genero, color_primario, color_secundario, patron, formalidad, estacion, manga, largo, confianza, origen, corregida, miniatura, creada_en) VALUES
 ('p_bbb00001','u_prueba2','calzado','bota','F','marron',NULL,'liso',3,'invierno','n/a','n/a',1,'foto',0,NULL,'2026-12-03T23:15:45Z'),
 ('p_bbb00002','u_prueba2','abrigo','chaqueta','F','marron',NULL,'liso',3,'entretiempo','sisa','medio',0.9,'foto',0,NULL,'2026-12-03T23:15:46Z'),
 ('p_bbb00003','u_prueba2','abrigo','chaqueta','F','celeste',NULL,'liso',3,'entretiempo','larga','medio',0.9,'foto',0,NULL,'2026-12-03T23:15:47Z'),
 ('p_bbb00004','u_prueba2','superior','blusa','F','marron',NULL,'liso',2,'verano','corta','corto',0.95,'foto',0,NULL,'2026-12-03T23:20:25Z'),
 ('p_bbb00005','u_prueba2','inferior','jeans','F','azul',NULL,'liso',3,'todo','n/a','largo',1,'foto',0,NULL,'2026-12-03T23:20:26Z'),
 ('p_bbb00006','u_prueba2','calzado','bota','F','marron',NULL,'liso',3,'invierno','n/a','n/a',1,'foto',0,NULL,'2026-12-03T23:21:21Z');
