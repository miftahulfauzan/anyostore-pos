import Link from 'next/link';

export const metadata = {
  title: 'Privacy Policy | Anyostore Studio',
  description: 'Privacy Policy for Anyostore and Anyostore Studio social publishing services.',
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

export default function PrivacyPolicyPage() {
  return (
    <main style={pageStyle}>
      <nav style={navStyle}>
        <Link href="/" style={linkStyle}>Home</Link>
        <Link href="/privacy" style={linkStyle}>Privacy Policy</Link>
        <Link href="/terms" style={linkStyle}>Terms of Service</Link>
      </nav>

      <h1 style={h1Style}>Privacy Policy</h1>
      <p style={metaStyle}>Effective date: December 22, 2026 &middot; Anyostore / Anyostore Studio (anyostore.id)</p>

      <p>
        This Privacy Policy explains how <strong>Anyostore</strong> (&ldquo;we&rdquo;, &ldquo;our&rdquo;, or &ldquo;us&rdquo;) collects, uses,
        stores, and protects information when you use <strong>Anyostore</strong> and <strong>Anyostore Studio</strong> at{' '}
        <a href="https://anyostore.id" style={linkStyle}>https://anyostore.id</a>, including our wholesale/reseller catalog and
        connected social media publishing features.
      </p>

      <h2 style={h2Style}>1. Information We Collect</h2>
      <ul>
        <li>
          <strong>Account &amp; Business Information:</strong> Name, email address, phone number, and store/reseller details
          provided when creating an account or placing an order.
        </li>
        <li>
          <strong>Connected Social Media Account Data:</strong> When you choose to authorize a third-party social account (such as
          TikTok, Instagram, Facebook, or Threads) via OAuth, we receive and store only the tokens and profile data permitted by
          the scopes you approve (for example: open ID, display name, avatar URL, follower/like/video counts, and basic video metadata).
        </li>
        <li>
          <strong>Content You Upload:</strong> Promotional videos, captions, product photos, and scheduling settings you submit
          for publishing to your connected accounts.
        </li>
      </ul>

      <h2 style={h2Style}>2. How We Use Information</h2>
      <ul>
        <li>To authenticate your account and display your connected social profile and content statistics.</li>
        <li>To upload, save as drafts/inbox items, or publish product videos and posts at your explicit direction.</li>
        <li>To operate, maintain, and secure the Anyostore platform and reseller services.</li>
        <li>To communicate order updates, support responses, and important service notices.</li>
      </ul>

      <h2 style={h2Style}>3. Third-Party APIs &amp; Data Sharing</h2>
      <p>
        We do not sell, rent, or trade your personal information or social media data. We interact with third-party platform APIs
        (including TikTok API Services, Meta Graph API, and Threads API) solely to execute the actions you explicitly authorize.
        Your use of connected platforms is also governed by their respective privacy policies.
      </p>

      <h2 style={h2Style}>4. Data Storage &amp; Security</h2>
      <p>
        All communication with anyostore.id is encrypted using HTTPS/TLS. OAuth access tokens and refresh tokens are stored securely
        on our private server and are never exposed publicly or shared with unauthorized parties.
      </p>

      <h2 style={h2Style}>5. Data Retention &amp; Deletion</h2>
      <p>
        You may disconnect your social media account at any time from inside your dashboard (which removes stored access and refresh
        tokens from our server) or revoke access directly through the third-party platform&rsquo;s security settings. To request
        complete deletion of your account or associated data, contact us using the details below and we will process the request
        within 7 business days.
      </p>

      <h2 style={h2Style}>6. Children&rsquo;s Privacy</h2>
      <p>
        Our services are intended for business users, resellers, and merchants aged 18 and older. We do not knowingly collect
        personal information from children.
      </p>

      <h2 style={h2Style}>7. Changes to This Policy</h2>
      <p>
        We may update this Privacy Policy from time to time. Any changes will be posted on this page with an updated effective date.
      </p>

      <h2 style={h2Style}>8. Contact Us</h2>
      <p>
        If you have questions about this Privacy Policy or wish to request data deletion, please contact Anyostore via{' '}
        <a href="https://anyostore.id" style={linkStyle}>https://anyostore.id</a>.
      </p>
    </main>
  );
}
