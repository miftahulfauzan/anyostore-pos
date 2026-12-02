import styles from './catalog.module.css';

export const APP_ORIGIN = 'https://anyostore.id';
export const GROSIR_ORIGIN = 'https://grosir.anyostore.id';
export const RESELLER_ORIGIN = 'https://reseller.anyostore.id';

export function CatalogHeader({ active, basePath = '/', resellerHref = RESELLER_ORIGIN, children }) {
  return (
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <a className={styles.brand} href={active === 'home' ? '/' : APP_ORIGIN} aria-label="Beranda Anyostore">ANYOSTORE</a>
        <nav className={styles.navigation} aria-label="Navigasi utama">
          <a href={active === 'grosir' ? basePath : GROSIR_ORIGIN} aria-current={active === 'grosir' ? 'page' : undefined}>Grosir</a>
          <a href={active === 'reseller' ? basePath : resellerHref} aria-current={active === 'reseller' ? 'page' : undefined}>Reseller</a>
        </nav>
        <div className={styles.tools}>{children}</div>
      </div>
    </header>
  );
}

export function CatalogFooter({ resellerHref = RESELLER_ORIGIN, children }) {
  return (
    <footer className={styles.footer}>
      <div className={styles.footerInner}>
        <a className={styles.brand} href={APP_ORIGIN} aria-label="Beranda Anyostore">ANYOSTORE</a>
        <nav className={styles.footerNav} aria-label="Navigasi footer">
          <a href={GROSIR_ORIGIN}>Grosir</a>
          <a href={resellerHref}>Reseller</a>
          {children}
        </nav>
      </div>
    </footer>
  );
}
