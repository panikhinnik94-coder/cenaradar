-- Новая точка истории сразу обновляет текущую цену предложения
CREATE TRIGGER price_point_to_offer
AFTER INSERT ON price_points
BEGIN
  UPDATE offers
     SET price = NEW.price, old_price = NEW.old_price, availability = NEW.availability
   WHERE id = NEW.offer_id;
END;

-- ... и записывает событие: первое появление, подешевел, подорожал
CREATE TRIGGER price_point_price_event
AFTER INSERT ON price_points
BEGIN
  INSERT INTO events (offer_id, at, kind, price_was, price_now)
  SELECT NEW.offer_id, NEW.seen_from,
         CASE WHEN prev.price IS NULL THEN 'new'
              WHEN NEW.price < prev.price THEN 'price_down'
              ELSE 'price_up' END,
         prev.price, NEW.price
    FROM (SELECT 1) AS one
    LEFT JOIN (SELECT price FROM price_points
                WHERE offer_id = NEW.offer_id AND id <> NEW.id
                ORDER BY seen_from DESC, id DESC LIMIT 1) AS prev
   WHERE prev.price IS NULL OR prev.price <> NEW.price;
END;

-- Отдельное событие, если товар появился в наличии или закончился
CREATE TRIGGER price_point_stock_event
AFTER INSERT ON price_points
BEGIN
  INSERT INTO events (offer_id, at, kind, price_was, price_now)
  SELECT NEW.offer_id, NEW.seen_from,
         CASE WHEN NEW.availability = 'in_stock' THEN 'in_stock' ELSE 'gone' END,
         prev.price, NEW.price
    FROM (SELECT price, availability FROM price_points
           WHERE offer_id = NEW.offer_id AND id <> NEW.id
           ORDER BY seen_from DESC, id DESC LIMIT 1) AS prev
   WHERE (prev.availability = 'in_stock') <> (NEW.availability = 'in_stock');
END;
