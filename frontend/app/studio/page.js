import Link from 'next/link';

export const metadata = {
  title: 'Anyo Studio — Social Video Publishing for Creators & Sellers',
  description: 'Upload, organize, and publish promotional videos to your connected TikTok account with Anyo Studio.',
};

const wrap = { minHeight: '100vh', background: '#f8fafc', color: '#0f172a', fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' };
const container = { maxWidth: 1040, margin: '0 auto', padding: '0 24px' };
const header = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '20px 0', borderBottom: '1px solid #e2e8f0' };
const brand = { fontSize: 20, fontWeight: 800, color: '#1e3a5f', textDecoration: 'none', letterSpacing: '-0.02em' };
const nav = { display: 'flex', gap: 12, alignItems: 'center' };
const btnPrimary = { background: '#1e3a5f', color: '#fff', padding: '10px 18px', borderRadius: 10, textDecoration: 'none', fontWeight: 600, fontSize: 14 };
const btnGhost = { color: '#1e3a5f', padding: '10px 14px', borderRadius: 10, textDecoration: 'none', fontWeight: 600, fontSize: 14, border: '1px solid #cbd5e1', background: '#fff' };

export default function AnyoStudioLanding() {
  return (
    <div style={wrap}>
      <div style={container}>
        <header style={header}>
          <Link href="/" style={brand}>Anyo Studio</Link>
          <nav style={nav}>
            <Link href="/login" style={btnGhost}>Sign In</Link>
            <Link href="/register" style={btnPrimary}>Get Started Free</Link>
          </nav>
        </header>

        <section style={{ padding: '72px 0 56px', textAlign: 'center', maxWidth: 740, margin: '0 auto' }}>
          <p style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#1e3a5f', marginBottom: 14 }}>
            Creator &amp; Seller Video Platform
          </p>
          <h1 style={{ fontSize: 'clamp(32px, 5vw, 48px)', lineHeight: 1.12, fontWeight: 800, margin: '0 0 18px', letterSpacing: '-0.03em' }}>
            Publish Product Videos Faster with Anyo Studio
          </h1>
          <p style={{ fontSize: 17, lineHeight: 1.6, color: '#475569', margin: '0 0 32px' }}>
            A simple workspace for online sellers, brands, and creators to connect their own TikTok accounts, upload promotional videos as drafts or direct posts, and review video performance in one place.
          </p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link href="/register" style={{ ...btnPrimary, padding: '13px 26px', fontSize: 15 }}>Create Free Account</Link>
            <Link href="/login" style={{ ...btnGhost, padding: '13px 24px', fontSize: 15 }}>Sign In to Studio</Link>
          </div>
        </section>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 18, paddingBottom: 64 }}>
          <article style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 24 }}>
            <h2 style={{ fontSize: 18, margin: '0 0 8px' }}>Direct OAuth Connection</h2>
            <p style={{ margin: 0, color: '#475569', fontSize: 14, lineHeight: 1.6 }}>
              Every user connects their own TikTok account securely via official OAuth. Data and tokens are strictly isolated per account.
            </p>
          </article>
          <article style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 24 }}>
            <h2 style={{ fontSize: 18, margin: '0 0 8px' }}>Draft Inbox &amp; Direct Post</h2>
            <p style={{ margin: 0, color: '#475569', fontSize: 14, lineHeight: 1.6 }}>
              Upload MP4/MOV videos up to 50 MB directly to your TikTok inbox drafts or publish with explicit privacy, comment, duet, and stitch controls.
            </p>
          </article>
          <article style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 24 }}>
            <h2 style={{ fontSize: 18, margin: '0 0 8px' }}>Profile &amp; Video Insights</h2>
            <p style={{ margin: 0, color: '#475569', fontSize: 14, lineHeight: 1.6 }}>
              Monitor follower counts, likes, and recent video views, comments, and shares right from your Anyo Studio dashboard.
            </p>
          </article>
        </section>

        <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 16, padding: '32px 24px', textAlign: 'center', marginBottom: 64 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 22 }}>Free Public Beta</h2>
          <p style={{ margin: '0 auto 20px', maxWidth: 520, color: '#475569', fontSize: 14 }}>
            Anyo Studio is open to external creators, online merchants, and small businesses. Sign up in seconds — no credit card required.
          </p>
          <Link href="/register" style={btnPrimary}>Sign Up Free</Link>
        </section>

        <footer style={{ borderTop: '1px solid #e2e8f0', padding: '24px 0 40px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, fontSize: 13, color: '#64748b' }}>
          <span>&copy; 2026 Anyo Studio. Support: <a href="mailto:support@anyostore.id" style={{ color: '#1e3a5f' }}>support@anyostore.id</a></span>
          <div style={{ display: 'flex', gap: 16 }}>
            <Link href="/privacy" style={{ color: '#1e3a5f', textDecoration: 'none' }}>Privacy Policy</Link>
            <Link href="/terms" style={{ color: '#1e3a5f', textDecoration: 'none' }}>Terms of Service</Link>
          </div>
        </footer>
      </div>
    </div>
  );
}
