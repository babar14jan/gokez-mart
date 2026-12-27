INSERT INTO mart_settings (store_id, key, value, label, updated_at)
SELECT s.id, 'on_demand_enabled', 'false', 'On Demand Module', NOW()
  FROM mart_stores s
ON CONFLICT (store_id, key) DO NOTHING;
