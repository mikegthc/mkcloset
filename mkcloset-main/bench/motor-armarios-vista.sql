-- PRB003: mismo armario que PRUEBA2 pero SIN registrar, para poder recorrer el alta
DELETE FROM prenda WHERE usuario_id = 'u_prueba3';
DELETE FROM usuario WHERE id = 'u_prueba3';
INSERT INTO usuario (id, alias, genero, rango_etario, ciudad, codigo_acceso, creado_en, registrado_en)
VALUES ('u_prueba3', 'prueba vista', 'F', '31-40', 'Quito', 'PRB003', '2026-12-03T00:00:00Z', NULL);
INSERT INTO prenda (id, usuario_id, categoria, subcategoria, genero, color_primario, color_secundario, patron, formalidad, estacion, manga, largo, confianza, origen, corregida, miniatura, creada_en) VALUES
 ('p_ccc00001','u_prueba3','calzado','bota','F','marron',NULL,'liso',3,'invierno','n/a','n/a',1,'foto',0,NULL,'2026-12-03T23:15:45Z'),
 ('p_ccc00002','u_prueba3','abrigo','chaqueta','F','marron',NULL,'liso',3,'entretiempo','sisa','medio',0.9,'foto',0,NULL,'2026-12-03T23:15:46Z'),
 ('p_ccc00003','u_prueba3','abrigo','chaqueta','F','celeste',NULL,'liso',3,'entretiempo','larga','medio',0.9,'foto',0,NULL,'2026-12-03T23:15:47Z'),
 ('p_ccc00004','u_prueba3','superior','blusa','F','marron',NULL,'liso',2,'verano','corta','corto',0.95,'foto',0,NULL,'2026-12-03T23:20:25Z'),
 ('p_ccc00005','u_prueba3','inferior','jeans','F','azul',NULL,'liso',3,'todo','n/a','largo',1,'foto',0,NULL,'2026-12-03T23:20:26Z'),
 ('p_ccc00006','u_prueba3','calzado','bota','F','marron',NULL,'liso',3,'invierno','n/a','n/a',1,'foto',0,NULL,'2026-12-03T23:21:21Z');
