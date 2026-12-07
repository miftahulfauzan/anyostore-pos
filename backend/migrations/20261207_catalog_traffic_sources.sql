-- Ringkasan harian sumber traffic katalog publik (Grosir & Reseller).
CREATE TABLE IF NOT EXISTS catalog_traffic_sources (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    site ENUM('grosir', 'reseller') NOT NULL,
    visit_date DATE NOT NULL,
    source VARCHAR(80) NOT NULL,
    medium VARCHAR(40) NOT NULL DEFAULT '',
    referrer_host VARCHAR(120) NOT NULL DEFAULT '',
    views INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY unique_catalog_traffic_source (site, visit_date, source, medium, referrer_host),
    INDEX idx_catalog_traffic_date (visit_date, site)
);
