-- migrate39: Camisilla Modeladora Masculina (FORMEX) — DRAFT, se activa via Product Studio
INSERT OR IGNORE INTO products (
  slug, name, stock_total, variants_json, active, default_price,
  unit_cost, min_stock, status, product_type, compare_price, platform, updated_at
) VALUES (
  'camisilla-modeladora',
  'FORMEX — Camisilla Modeladora Masculina',
  24,
  '[{"name":"L","stock":8,"price":179000},{"name":"XL","stock":8,"price":179000},{"name":"XXL","stock":8,"price":179000}]',
  0,
  179000,
  65000,
  3,
  'draft',
  'variable',
  209000,
  'DCANP_GROUP',
  datetime('now')
);

INSERT OR IGNORE INTO product_briefs (
  product_slug, op_json, strategic_json, visual_json, research_json,
  insights_json, status, landing_status, created_at, updated_at
) VALUES (
  'camisilla-modeladora',
  '{"name":"FORMEX — Camisilla Modeladora Masculina","type":"variable","category":"Ropa / Hombre","price":179000,"compare_price":209000,"stock":24,"min_stock":3,"variants":[{"name":"L","stock":8},{"name":"XL","stock":8},{"name":"XXL","stock":8}],"combo_2u":329000,"combo_3u":469000,"google_sheets_name":"Camisilla Modeladora Masculina","telegram_name":"Camisa Modeladora"}',
  '{"desire_type":["transformation","identity","pain_relief"],"target":"hombres con sobrepeso que buscan verse mejor al instante"}',
  '{"brand":"FORMEX","colors":{"primary":"#dc2626","dark":"#111827","bg":"#ffffff"},"cta_style":"animated-pulse"}',
  '[]',
  '{"insync":null,"landing_intelligence":null}',
  'draft',
  'draft',
  datetime('now'),
  datetime('now')
);
