-- Statistik kunjungan harian katalog publik (Grosir & Reseller) serta produk yang dilihat.
CREATE TABLE IF NOT EXISTS catalog_visit_daily (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    site ENUM('grosir', 'reseller') NOT NULL,
    visit_date DATE NOT NULL,
    views INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY unique_catalog_site_date (site, visit_date),
    INDEX idx_catalog_visit_date (visit_date)
);

CREATE TABLE IF NOT EXISTS catalog_product_views (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    site ENUM('grosir', 'reseller') NOT NULL,
    product_id INT NOT NULL,
    product_name VARCHAR(255) NOT NULL DEFAULT '',
    views INT NOT NULL DEFAULT 0,
    last_viewed_at DATETIME DEFAULT NULL,
    UNIQUE KEY unique_catalog_product_site (site, product_id),
    INDEX idx_catalog_product_views_site_views (site, views)
);
