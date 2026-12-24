# База данных

SQLite, файл `data/radar.db`. Схема создается файлами из `radar/migrations`: каждый применяется один раз, номера примененных хранятся в `schema_migrations`.

```mermaid
erDiagram
  categories ||--o{ products : ""
  brands ||--o{ products : ""
  products ||--o{ product_specs : ""
  specs ||--o{ product_specs : ""
  products ||--o{ match_words : ""
  products ||--o{ offers : ""
  shops ||--o{ offers : ""
  offers ||--o{ price_points : ""
  offers ||--o{ events : ""
  offers ||--o{ run_errors : ""
  runs ||--o{ price_points : ""
  runs ||--o{ run_errors : ""
```

| Таблица | Что хранит |
|---|---|
| `products`, `brands`, `categories` | каталог |
| `specs`, `product_specs` | справочник характеристик и значения |
| `match_words` | обязательные и запрещенные слова для проверки модели |
| `shops` | магазины, их состояние и примечания |
| `offers` | модель в магазине: ссылка, текущая цена, наличие, итог последней проверки |
| `price_points` | история: с какого по какое время держалась цена |
| `events` | снижения, повышения, появление и исчезновение из наличия |
| `runs`, `run_errors` | журнал запусков и ошибки |
| `rates` | курсы валют Национального банка |

Триггеры заполняют текущую цену в `offers` и пишут `events`, когда в `price_points` появляется строка.

| Представление | Для чего |
|---|---|
| `v_offers` | предложения с названиями и признаком свежести |
| `v_best_prices` | лучшая и худшая цена, разница, число магазинов |
| `v_history` | история с названиями |
| `v_price_changes` | изменения цен с разницей в тенге и процентах |
| `v_discounts` | зачеркнутые цены и их проверка |
| `v_shop_rating` | насколько магазин дороже лучшей цены |
| `v_category_stats` | сводка по категориям |

Время записывается строкой с поясом Казахстана (`2026-12-24T18:17:05+05:00`), поэтому строки можно сравнивать прямо в запросах.

Пример: десять моделей с самой большой разницей цен.

```sql
SELECT product, best_price, worst_price, spread
FROM v_best_prices
ORDER BY spread DESC
LIMIT 10;
```

Запросы можно выполнять на странице «База данных» сайта, там же есть схема таблиц и примеры.
