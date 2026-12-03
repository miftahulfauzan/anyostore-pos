CREATE TABLE IF NOT EXISTS product_sync_rules (
  id INT AUTO_INCREMENT PRIMARY KEY,
  source_branch_id INT NOT NULL,
  target_branch_id INT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  sync_media BOOLEAN NOT NULL DEFAULT TRUE,
  sync_variants BOOLEAN NOT NULL DEFAULT TRUE,
  sync_info BOOLEAN NOT NULL DEFAULT TRUE,
  sync_price BOOLEAN NOT NULL DEFAULT FALSE,
  sync_create BOOLEAN NOT NULL DEFAULT TRUE,
  last_synced_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_sync_pair (source_branch_id, target_branch_id),
  FOREIGN KEY (source_branch_id) REFERENCES branches(id) ON DELETE CASCADE,
  FOREIGN KEY (target_branch_id) REFERENCES branches(id) ON DELETE CASCADE
);

-- Seed aturan bawaan Gudang Utama -> Blok B jika kedua cabang aktif ada.
INSERT IGNORE INTO product_sync_rules (
  source_branch_id,
  target_branch_id,
  is_enabled,
  sync_media,
  sync_variants,
  sync_info,
  sync_price,
  sync_create
)
SELECT
  s.id,
  t.id,
  TRUE,
  TRUE,
  TRUE,
  TRUE,
  FALSE,
  TRUE
FROM branches s
JOIN branches t ON s.id <> t.id
WHERE s.is_active = TRUE
  AND t.is_active = TRUE
  AND (LOWER(TRIM(s.name)) = 'gudang utama' OR LOWER(TRIM(s.name)) LIKE '%gudang utama%')
  AND (LOWER(TRIM(t.name)) = 'blok b' OR LOWER(TRIM(t.name)) LIKE '%blok b%')
ORDER BY
  (LOWER(TRIM(s.name)) = 'gudang utama') DESC,
  (LOWER(TRIM(t.name)) = 'blok b') DESC,
  s.id,
  t.id
LIMIT 1;
