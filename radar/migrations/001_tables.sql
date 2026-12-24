-- Справочники -----------------------------------------------------------------

CREATE TABLE categories (
  id        TEXT PRIMARY KEY,
  title_ru  TEXT NOT NULL,
  title_kk  TEXT NOT NULL,
  title_en  TEXT NOT NULL,
  position  INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

CREATE TABLE brands (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE
);

CREATE TABLE shops (
  id       TEXT PRIMARY KEY,
  name     TEXT NOT NULL,
  name_in  TEXT,                -- для оборота «в ...»: «в Белом Ветре»
  site     TEXT NOT NULL,
  status   TEXT NOT NULL CHECK (status IN ('active', 'home', 'unsupported')),
  method   TEXT,
  note_ru  TEXT,
  note_kk  TEXT,
  note_en  TEXT,
  position INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

CREATE TABLE specs (
  id        TEXT PRIMARY KEY,
  title_ru  TEXT NOT NULL,
  title_kk  TEXT NOT NULL,
  title_en  TEXT NOT NULL,
  unit      TEXT,
  kind      TEXT NOT NULL CHECK (kind IN ('number', 'text', 'flag')),
  better    TEXT NOT NULL DEFAULT 'none' CHECK (better IN ('high', 'low', 'none')),
  position  INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

-- Каталог ---------------------------------------------------------------------

CREATE TABLE products (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  brand_id     INTEGER NOT NULL REFERENCES brands (id),
  category_id  TEXT NOT NULL REFERENCES categories (id),
  added_at     TEXT NOT NULL,
  active       INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
) WITHOUT ROWID;

CREATE TABLE product_specs (
  product_id  TEXT NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  spec_id     TEXT NOT NULL REFERENCES specs (id),
  value_num   REAL,
  value_text  TEXT,
  PRIMARY KEY (product_id, spec_id),
  CHECK (value_num IS NOT NULL OR value_text IS NOT NULL)
) WITHOUT ROWID;

-- Слова, по которым сборщик убеждается, что на странице именно эта модель
CREATE TABLE match_words (
  product_id  TEXT NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  word        TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('must', 'never')),
  PRIMARY KEY (product_id, word)
) WITHOUT ROWID;

-- Предложения и история цен ---------------------------------------------------

CREATE TABLE offers (
  id             INTEGER PRIMARY KEY,
  product_id     TEXT NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  shop_id        TEXT NOT NULL REFERENCES shops (id),
  url            TEXT NOT NULL,
  page_title     TEXT,
  price          INTEGER CHECK (price > 0),
  old_price      INTEGER,
  availability   TEXT NOT NULL DEFAULT 'unknown'
                 CHECK (availability IN ('in_stock', 'preorder', 'out_of_stock', 'unknown')),
  return_days    INTEGER,
  status         TEXT NOT NULL DEFAULT 'new',
  checked_at     TEXT,
  ok_at          TEXT,
  fails          INTEGER NOT NULL DEFAULT 0,
  pending_price  INTEGER,
  active         INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  UNIQUE (product_id, shop_id)
);
CREATE INDEX offers_by_shop ON offers (shop_id, active);

CREATE TABLE runs (
  id        INTEGER PRIMARY KEY,
  started   TEXT NOT NULL,
  finished  TEXT,
  source    TEXT NOT NULL,
  checked   INTEGER NOT NULL DEFAULT 0,
  ok        INTEGER NOT NULL DEFAULT 0,
  changed   INTEGER NOT NULL DEFAULT 0,
  failed    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE run_errors (
  run_id    INTEGER NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
  offer_id  INTEGER NOT NULL REFERENCES offers (id) ON DELETE CASCADE,
  status    TEXT NOT NULL,
  detail    TEXT,
  PRIMARY KEY (run_id, offer_id)
) WITHOUT ROWID;

-- Одна строка хранит промежуток, в котором проверки видели одну и ту же цену.
-- Повторная проверка без изменений только сдвигает seen_to, поэтому история не раздувается.
CREATE TABLE price_points (
  id            INTEGER PRIMARY KEY,
  offer_id      INTEGER NOT NULL REFERENCES offers (id) ON DELETE CASCADE,
  run_id        INTEGER REFERENCES runs (id) ON DELETE SET NULL,
  seen_from     TEXT NOT NULL,
  seen_to       TEXT NOT NULL,
  price         INTEGER NOT NULL CHECK (price > 0),
  old_price     INTEGER CHECK (old_price IS NULL OR old_price > price),
  availability  TEXT NOT NULL,
  CHECK (seen_to >= seen_from)
);
CREATE INDEX price_points_by_offer ON price_points (offer_id, seen_from);

CREATE TABLE events (
  id         INTEGER PRIMARY KEY,
  offer_id   INTEGER NOT NULL REFERENCES offers (id) ON DELETE CASCADE,
  at         TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('new', 'price_down', 'price_up', 'in_stock', 'gone')),
  price_was  INTEGER,
  price_now  INTEGER NOT NULL,
  notified   INTEGER NOT NULL DEFAULT 0 CHECK (notified IN (0, 1))
);
CREATE INDEX events_by_time ON events (at);

-- Официальные курсы Национального банка: сколько тенге стоит одна единица валюты
CREATE TABLE rates (
  day       TEXT NOT NULL,
  currency  TEXT NOT NULL,
  tenge     REAL NOT NULL CHECK (tenge > 0),
  PRIMARY KEY (day, currency)
) WITHOUT ROWID;
