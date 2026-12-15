-- MkCloset — esquema D1 (ESPECIFICACIONES §7)
-- Se aplica con: wrangler d1 execute mkcloset --file=esquema.sql --local|--remote

CREATE TABLE IF NOT EXISTS usuario (
  id TEXT PRIMARY KEY,
  alias TEXT NOT NULL,
  genero TEXT NOT NULL CHECK (genero IN ('M','F')),
  rango_etario TEXT,
  ciudad TEXT,
  codigo_acceso TEXT NOT NULL UNIQUE,
  creado_en TEXT NOT NULL,
  registrado_en TEXT
);

CREATE TABLE IF NOT EXISTS consentimiento (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id TEXT NOT NULL,
  version TEXT NOT NULL,
  texto_hash TEXT NOT NULL,
  aceptado_en TEXT NOT NULL,
  ip_hash TEXT
);

CREATE TABLE IF NOT EXISTS prenda (
  id TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL,
  categoria TEXT NOT NULL,
  subcategoria TEXT NOT NULL,
  genero TEXT NOT NULL CHECK (genero IN ('M','F','unisex')),
  color_primario TEXT,
  color_secundario TEXT,
  patron TEXT NOT NULL,
  formalidad INTEGER NOT NULL CHECK (formalidad BETWEEN 1 AND 5),
  estacion TEXT NOT NULL,
  manga TEXT,
  largo TEXT,
  confianza REAL,
  origen TEXT NOT NULL,
  corregida INTEGER NOT NULL DEFAULT 0,
  miniatura TEXT,
  creada_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_prenda_usuario ON prenda(usuario_id);

CREATE TABLE IF NOT EXISTS outfit (
  id TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL,
  ocasion TEXT NOT NULL CHECK (ocasion IN ('casual','laboral','formal')),
  clima TEXT NOT NULL CHECK (clima IN ('calido','templado','frio')),
  prendas_json TEXT NOT NULL,
  justificacion TEXT NOT NULL,
  score REAL,
  origen TEXT NOT NULL,
  creado_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS evento (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id TEXT,
  tipo TEXT NOT NULL,
  detalle TEXT,
  ms INTEGER,
  modelo TEXT,
  tokens_in INTEGER,
  tokens_out INTEGER,
  acierto INTEGER,
  creado_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outfit_cache (
  clave TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL,
  prendas_json TEXT NOT NULL,
  justificacion TEXT NOT NULL,
  score REAL,
  origen TEXT NOT NULL,
  creado_en TEXT NOT NULL,
  expira_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS peticion (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id TEXT NOT NULL,
  ruta TEXT NOT NULL,
  creado_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_peticion_usuario ON peticion(usuario_id, creado_en);
