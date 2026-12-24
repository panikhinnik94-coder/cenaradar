-- Действующие предложения с названиями. Свежим считается предложение, которое
-- подтвердилось не раньше чем за трое суток до самой последней удачной проверки.
CREATE VIEW v_offers AS
SELECT o.id AS offer_id, o.product_id, p.title AS product, b.name AS brand, p.category_id AS category,
       o.shop_id, s.name AS shop, o.price, o.old_price, o.availability, o.return_days,
       o.status, o.checked_at, o.ok_at, o.url,
       julianday((SELECT max(ok_at) FROM offers)) - julianday(o.ok_at) <= 3 AS fresh
  FROM offers AS o
  JOIN products AS p ON p.id = o.product_id
  JOIN brands   AS b ON b.id = p.brand_id
  JOIN shops    AS s ON s.id = o.shop_id
 WHERE o.active = 1 AND p.active = 1 AND s.status <> 'unsupported' AND o.price IS NOT NULL;

-- Лучшая цена и разброс по каждому товару: только свежие предложения в наличии
CREATE VIEW v_best_prices AS
SELECT product_id, product, brand, category,
       min(price) AS best_price, max(price) AS worst_price,
       max(price) - min(price) AS spread,
       round(100.0 * (max(price) - min(price)) / max(price), 1) AS spread_pct,
       count(*) AS shops_in_stock
  FROM v_offers
 WHERE fresh AND availability = 'in_stock'
 GROUP BY product_id;

-- Лента изменений цен
CREATE VIEW v_price_changes AS
SELECT e.at, p.title AS product, s.name AS shop, e.kind, e.price_was, e.price_now,
       e.price_now - e.price_was AS delta,
       round(100.0 * (e.price_now - e.price_was) / e.price_was, 1) AS delta_pct
  FROM events AS e
  JOIN offers   AS o ON o.id = e.offer_id
  JOIN products AS p ON p.id = o.product_id
  JOIN shops    AS s ON s.id = o.shop_id
 WHERE e.kind IN ('price_down', 'price_up');

-- Насколько магазин в среднем дороже лучшей цены и как часто он самый дешевый
CREATE VIEW v_shop_rating AS
SELECT o.shop_id, o.shop, count(*) AS offers,
       sum(o.price = b.best_price) AS best_count,
       round(avg(100.0 * (o.price - b.best_price) / b.best_price), 2) AS avg_overprice_pct
  FROM v_offers AS o
  JOIN v_best_prices AS b ON b.product_id = o.product_id
 WHERE o.fresh AND o.availability = 'in_stock'
 GROUP BY o.shop_id;
