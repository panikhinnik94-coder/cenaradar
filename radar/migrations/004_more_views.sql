-- История цен с названиями товара и магазина
CREATE VIEW v_history AS
SELECT p.title AS product, b.name AS brand, p.category_id AS category, s.name AS shop,
       h.seen_from, h.seen_to, h.price, h.old_price, h.availability
  FROM price_points AS h
  JOIN offers   AS o ON o.id = h.offer_id
  JOIN products AS p ON p.id = o.product_id
  JOIN brands   AS b ON b.id = p.brand_id
  JOIN shops    AS s ON s.id = o.shop_id;

-- Зачеркнутые цены: какую скидку обещают и видели ли мы товар по старой цене
CREATE VIEW v_discounts AS
SELECT o.product, o.shop, o.price, o.old_price,
       round(100.0 * (o.old_price - o.price) / o.old_price, 1) AS claimed_pct,
       (SELECT max(h.price) FROM price_points AS h WHERE h.offer_id = o.offer_id) AS highest_seen,
       (SELECT max(h.price) FROM price_points AS h WHERE h.offer_id = o.offer_id) >= o.old_price * 0.99 AS confirmed
  FROM v_offers AS o
 WHERE o.old_price IS NOT NULL AND o.fresh;

-- Категории: сколько моделей и сколько они стоят
CREATE VIEW v_category_stats AS
SELECT c.title_ru AS category, count(DISTINCT p.id) AS products, min(b.best_price) AS cheapest,
       CAST(round(avg(b.best_price)) AS INTEGER) AS average, max(b.best_price) AS dearest,
       CAST(round(avg(b.spread)) AS INTEGER) AS average_spread
  FROM categories AS c
  JOIN products AS p ON p.category_id = c.id AND p.active = 1
  LEFT JOIN v_best_prices AS b ON b.product_id = p.id
 GROUP BY c.id;
