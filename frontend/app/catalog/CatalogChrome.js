import styles from './catalog.module.css';

export const APP_ORIGIN = 'https://anyostore.id';
export const GROSIR_ORIGIN = 'https://grosir.anyostore.id';

export function CatalogHeader({ home = false, brandHref, brandName = 'Anyostore', children }) {
  return (
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <a className={styles.brand} href={brandHref || (home ? '/' : APP_ORIGIN)} aria-label={`Beranda ${brandName}`}>{brandName.toUpperCase()}</a>
        <div className={styles.tools}>{children}</div>
      </div>
    </header>
  );
}

export function CatalogFooter({ brandName = 'Anyostore', children }) {
  return (
    <footer className={styles.footer}>
      <div className={styles.footerInner}>
        <a className={styles.brand} href={APP_ORIGIN} aria-label={`Beranda ${brandName}`}>{brandName.toUpperCase()}</a>
        <nav className={styles.footerNav} aria-label="Navigasi footer">
          {children}
        </nav>
      </div>
    </footer>
  );
}
