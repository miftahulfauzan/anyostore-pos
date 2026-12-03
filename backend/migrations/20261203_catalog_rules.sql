CREATE TABLE IF NOT EXISTS catalog_sources (
  channel ENUM('grosir', 'reseller') PRIMARY KEY,
  branch_id INT NULL,
  FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL
);

ALTER TABLE reseller_stock_reservations ADD COLUMN expires_at DATETIME NULL;
