import Link from 'next/link';

export const metadata = {
  title: 'Terms of Service | Anyostore Studio',
  description: 'Terms of Service for Anyostore and Anyostore Studio social publishing services.',
};

const pageStyle = {
  maxWidth: 820,
  margin: '0 auto',
  padding: '48px 24px 64px',
  lineHeight: 1.7,
  color: '#1e293b',
  fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
};

const h1Style = { fontSize: 30, fontWeight: 700, marginBottom: 8, color: '#0f172a' };
const h2Style = { fontSize: 20, fontWeight: 600, marginTop: 32, marginBottom: 10, color: '#0f172a' };
const metaStyle = { fontSize: 14, color: '#64748b', marginBottom: 28 };
const navStyle = { display: 'flex', gap: 16, marginBottom: 32, fontSize: 14 };
const linkStyle = { color: '#1e3a5f', textDecoration: 'underline' };

export default function TermsOfServicePage() {
  return (
    <main style={pageStyle}>
      <nav style={navStyle}>
        <Link href="/" style={linkStyle}>Home</Link>
        <Link href="/privacy" style={linkStyle}>Privacy Policy</Link>
        <Link href="/terms" style={linkStyle}>Terms of Service</Link>
      </nav>

      <h1 style={h1Style}>Terms of Service</h1>
      <p style={metaStyle}>Effective date: December 22, 2026 &middot; Anyostore / Anyostore Studio (anyostore.id)</p>

      <p>
        By accessing or using <strong>Anyostore</strong> and <strong>Anyostore Studio</strong> at{' '}
        <a href="https://anyostore.id" style={linkStyle}>https://anyostore.id</a>, you agree to be bound by these Terms of Service.
        If you do not agree to these terms, please do not use our services.
      </p>

      <h2 style={h2Style}>1. Description of Service</h2>
      <p>
        Anyostore provides a fashion wholesale and reseller platform along with <strong>Anyostore Studio</strong>, a content
        management and publishing tool that enables authorized resellers, merchants, and partner stores to upload and share
        promotional product videos to their connected social media accounts (such as TikTok, Instagram, Facebook, and Threads).
      </p>

      <h2 style={h2Style}>2. User Accounts &amp; Authorization</h2>
      <ul>
        <li>You are responsible for maintaining the confidentiality of your account credentials.</li>
        <li>
          When connecting a third-party social account, you confirm that you own or are authorized to manage that account and
          grant Anyostore Studio permission to perform only the actions you initiate.
        </li>
        <li>You may revoke access and disconnect your social account at any time.</li>
      </ul>

      <h2 style={h2Style}>3. Acceptable Use &amp; Content Responsibility</h2>
      <p>
        You retain ownership of all videos, captions, images, and materials you upload. You agree not to upload or publish content
        that is unlawful, infringing, misleading, hateful, spam, or that violates the Community Guidelines or Terms of Service of
        any connected platform (including TikTok).
      </p>

      <h2 style={h2Style}>4. Third-Party Platforms</h2>
      <p>
        Anyostore Studio integrates with third-party platforms via their official APIs. We are not responsible for outages, policy
        changes, rate limits, review decisions, or account actions taken by third-party platforms.
      </p>

      <h2 style={h2Style}>5. Availability &amp; Disclaimer</h2>
      <p>
        Our services are provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis without warranties of any kind.
        We reserve the right to modify, suspend, or discontinue features at any time.
      </p>

      <h2 style={h2Style}>6. Limitation of Liability</h2>
      <p>
        To the maximum extent permitted by law, Anyostore shall not be liable for any indirect, incidental, or consequential
        damages arising from your use of our platform or third-party social media integrations.
      </p>

      <h2 style={h2Style}>7. Changes to These Terms</h2>
      <p>
        We may revise these Terms of Service from time to time. Continued use of the service after updates are posted constitutes
        acceptance of the revised terms.
      </p>

      <h2 style={h2Style}>8. Contact</h2>
      <p>
        For questions regarding these Terms of Service, please reach out via{' '}
        <a href="https://anyostore.id" style={linkStyle}>https://anyostore.id</a>.
      </p>
    </main>
  );
}
