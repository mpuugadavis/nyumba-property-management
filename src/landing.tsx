import React, { useState, useEffect } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Check,
  Download,
  FileText,
  Home,
  Menu,
  ReceiptText,
  ShieldCheck,
  Smartphone,
  Users,
  X,
  WifiOff,
} from 'lucide-react';
import './landing.css';
import { PlanCards } from './plan-cards';

const APK = '/downloads/nyumba-android-v0.8.0.apk';
const LOGIN = '/?view=login';
function Brand() {
  return (
    <span className="site-brand">
      <span className="site-brand-mark">
        <Home size={23} strokeWidth={1.6} />
      </span>
      Nyumba
    </span>
  );
}
export function LandingPage() {
  const [menu, setMenu] = useState(false);
  const [catalog, setCatalog] = useState<any>(null);
  const [cycle, setCycle] = useState('monthly');
  useEffect(() => {
    void fetch('/api/plans')
      .then((r) => (r.ok ? r.json() : null))
      .then(setCatalog)
      .catch(() => {});
  }, []);
  return (
    <div className="public-site">
      <a className="site-skip" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <div className="site-nav">
          <a href="/" aria-label="Nyumba home">
            <Brand />
          </a>
          <nav className={menu ? 'site-links is-open' : 'site-links'} aria-label="Main navigation">
            <a href="#why-nyumba" onClick={() => setMenu(false)}>
              Why Nyumba
            </a>
            <a href="#how-it-works" onClick={() => setMenu(false)}>
              How it works
            </a>
            <a href="#plans" onClick={() => setMenu(false)}>
              Plans
            </a>
            <a href="#get-the-app" onClick={() => setMenu(false)}>
              Get the app
            </a>
          </nav>
          <div className="site-nav-actions">
            <a className="site-signin" href={LOGIN}>
              Sign in <ArrowUpRight size={15} />
            </a>
            <a className="site-button site-button-small" href={APK} download>
              <Download size={16} />
              Download app
            </a>
            <button
              className="site-menu"
              aria-label={menu ? 'Close navigation' : 'Open navigation'}
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              {menu ? <X size={23} /> : <Menu size={23} />}
            </button>
          </div>
        </div>
      </header>
      <main id="main">
        <section className="site-hero site-container" aria-labelledby="site-hero-title">
          <div className="site-hero-copy">
            <p className="site-eyebrow">
              <span />
              BUILT FOR UGANDAN LANDLORDS
            </p>
            <h1 id="site-hero-title">
              Your properties.
              <br />
              <em>Your peace of mind.</em>
            </h1>
            <p className="site-lead">
              A simpler way to manage tenants, record rent received and give every payment a clear
              receipt. Made for the places you’ve built, and the people who call them home.
            </p>
            <div className="site-hero-actions">
              <a className="site-button" href={APK} download>
                <Download size={18} />
                Download for Android
              </a>
              <a className="site-text-link" href={LOGIN}>
                Use Nyumba online <ArrowRight size={17} />
              </a>
            </div>
            <p className="site-download-note">
              Android 7+ <span>·</span> Free to download <span>·</span> Offline access on paid plans
            </p>
            <div className="site-hero-assurance">
              <ShieldCheck size={18} />
              <p>
                Record rent you’ve already received.
                <br />
                <strong>Keep the details together, securely.</strong>
              </p>
            </div>
          </div>
          <div className="site-hero-visual">
            <div className="site-photo-wrap">
              <img
                src="/assets/nyumba-community.webp"
                width="1536"
                height="1024"
                fetchPriority="high"
                alt="Neighbours talking on a shaded veranda in a green Ugandan residential courtyard"
              />
              <div className="site-photo-caption">
                <span className="site-caption-rule" />
                Good homes start with people.
              </div>
            </div>
            <div className="site-receipt-note">
              <span>
                <ReceiptText size={22} />
              </span>
              <div>
                <strong>Rent received. Receipt ready.</strong>
                <p>Clear periods. Clear balances.</p>
              </div>
              <span className="site-note-check">
                <Check size={16} />
              </span>
            </div>
          </div>
        </section>
        <div className="site-capabilities site-container">
          <div>
            <ReceiptText />
            <span>
              <strong>Made for cash rent</strong>
              <small>Record what you have already received.</small>
            </span>
          </div>
          <div>
            <WifiOff />
            <span>
              <strong>Keep working offline</strong>
              <small>Prepare once on Plus, Pro or Lifetime.</small>
            </span>
          </div>
          <div>
            <Smartphone />
            <span>
              <strong>One account, wherever you work</strong>
              <small>Move between your phone and the website.</small>
            </span>
          </div>
        </div>
        <section className="site-purpose" id="why-nyumba">
          <div className="site-container">
            <div className="site-section-heading">
              <p className="site-eyebrow">LESS PAPERWORK. MORE CLARITY.</p>
              <h2>
                Built around the way
                <br />
                you manage your rentals.
              </h2>
              <p>
                From single rooms and double rooms to a family house, keep the everyday details in
                one dependable place.
              </p>
            </div>
            <div className="site-feature-grid">
              <article>
                <span className="site-feature-number">01 / ORGANISE</span>
                <Building2 size={27} />
                <h3>Know your properties.</h3>
                <p>
                  Set up units and rent rates, keep tenant details together and see which homes are
                  occupied or available.
                </p>
              </article>
              <article>
                <span className="site-feature-number">02 / RECORD</span>
                <ReceiptText size={27} />
                <h3>Account for every payment.</h3>
                <p>
                  Record cash received. Calculate rent periods and balances, track deposits
                  separately, and print or share an English PDF receipt.
                </p>
              </article>
              <article>
                <span className="site-feature-number">03 / CONNECT</span>
                <Users size={27} />
                <h3>Give tenants clarity.</h3>
                <p>
                  A private tenant account lets each tenant check their own profile, rent records
                  and receipts, using a setup code from their landlord. Included with Plus, Pro and
                  Lifetime.
                </p>
              </article>
            </div>
          </div>
        </section>
        <section className="site-how site-container" id="how-it-works">
          <div className="site-how-intro">
            <p className="site-eyebrow">A LITTLE ORDER GOES A LONG WAY</p>
            <h2>
              Simple to begin.
              <br />
              Easy to keep up.
            </h2>
            <p>
              Start fresh or bring your existing tenants, opening balances and deposits with you.
            </p>
            <a className="site-text-link" href="/?view=register">
              Create your landlord account <ArrowRight size={17} />
            </a>
          </div>
          <ol className="site-steps">
            <li>
              <span>01</span>
              <div>
                <h3>Add your property and tenants.</h3>
                <p>Name your units, set the rent and assign each tenant a home.</p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <h3>Record the rent you receive.</h3>
                <p>
                  Enter the amount and payment date. Nyumba works out monthly coverage and any
                  remaining balance.
                </p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <h3>Issue a proper receipt.</h3>
                <p>Download, print or share the PDF through your phone, including WhatsApp.</p>
              </div>
            </li>
          </ol>
        </section>
        <section className="site-offline site-container" id="offline">
          <div>
            <span className="site-eyebrow">
              <WifiOff size={17} /> BUILT FOR DAYS WITHOUT A CONNECTION
            </span>
            <h2>Your work doesn’t have to stop when the internet does.</h2>
            <p>
              On Plus, Pro and Lifetime, save new tenant, property, rent and deposit entries on your
              device. Reconnect and unlock your workspace to sync them with your online records.
            </p>
            <a className="site-text-link" href="#plans">
              Find your plan <ArrowRight size={16} />
            </a>
          </div>
          <ol>
            <li>
              <span>01</span>
              <div>
                <h3>Prepare while connected</h3>
                <p>
                  In Settings, prepare offline access on a trusted device and choose your offline
                  passphrase.
                </p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <h3>Record without internet</h3>
                <p>Unlock the workspace and enter records. They stay encrypted on that device.</p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <h3>Reconnect. Sync. Issue receipts.</h3>
                <p>
                  Sync while unlocked. Official numbered receipts and PDF downloads become available
                  after syncing.
                </p>
              </div>
            </li>
          </ol>
        </section>
        <section className="site-purpose" id="plans">
          <div className="site-container">
            <div className="site-section-heading">
              <p className="site-eyebrow">ROOM TO GROW</p>
              <h2>A plan for your properties.</h2>
              <p>Start with Nyumba Free. Choose an ad-free paid plan as your rentals grow.</p>
            </div>
            <div className="site-plan-toolbar">
              <p>Start with the essentials. Choose more room when you need it.</p>
              <div className="cycle-switch" aria-label="Billing period">
                {['monthly', 'annual'].map((value) => (
                  <button
                    key={value}
                    aria-pressed={cycle === value}
                    onClick={() => setCycle(value)}
                  >
                    {value === 'monthly' ? 'Monthly' : 'Annually'}
                  </button>
                ))}
              </div>
            </div>
            {catalog ? (
              <PlanCards
                plans={catalog.plans}
                cycle={cycle}
                founding={catalog.founding}
                standardPrice={catalog.lifetime_standard_price}
              />
            ) : (
              <p>Sign in to explore current plans and pricing.</p>
            )}
            <p className="site-pricing-note">
              Rent is paid directly to your landlord. Nyumba keeps your rent records and receipts.
            </p>
          </div>
        </section>
        <section className="site-app-section" id="get-the-app">
          <div className="site-app-inner site-container">
            <div className="site-app-copy">
              <p className="site-eyebrow">YOUR RECORDS, WHEREVER YOU ARE</p>
              <h2>
                A little less to carry.
                <br />A lot more peace of mind.
              </h2>
              <p>
                Keep Nyumba on your Android phone. The app and website use the same account and
                records, so you can pick up where you left off.
              </p>
              <a className="site-button site-button-light" href={APK} download>
                <Download size={20} />
                <span>
                  Download Nyumba<small>Android app · Version 0.8.0</small>
                </span>
                <ArrowDownIcon />
              </a>
              <p className="site-app-requirements">
                Android 7 or newer · Connect once to prepare offline access
              </p>
              <p className="site-app-offline-note">
                Offline entry is included with Plus, Pro and Lifetime. Sign-in, first setup and
                syncing use an internet connection.
              </p>
              <a className="site-app-web" href={LOGIN}>
                Prefer a browser? Open Nyumba online <ArrowUpRight size={15} />
              </a>
            </div>
            <div className="site-phone-area" aria-hidden="true">
              <div className="site-phone">
                <div className="site-phone-camera" />
                <div className="site-phone-content">
                  <Brand />
                  <span className="site-phone-eyebrow">YOUR LANDLORD WORKSPACE</span>
                  <h3>
                    A clearer view
                    <br />
                    of your rentals.
                  </h3>
                  <div className="site-phone-row">
                    <Building2 size={20} />
                    <div>
                      Your properties<small>Rooms, units & family houses</small>
                    </div>
                    <ArrowRight size={15} />
                  </div>
                  <div className="site-phone-row">
                    <Users size={20} />
                    <div>
                      Your tenants<small>Details in one place</small>
                    </div>
                    <ArrowRight size={15} />
                  </div>
                  <div className="site-phone-row">
                    <FileText size={20} />
                    <div>
                      Rent & receipts<small>Clear records, ready to share</small>
                    </div>
                    <ArrowRight size={15} />
                  </div>
                  <div className="site-phone-bottom">
                    <ShieldCheck size={15} />
                    Your properties. Your peace of mind.
                  </div>
                </div>
              </div>
              <span className="site-phone-label">
                <Smartphone size={15} />
                One account. Web and Android.
              </span>
            </div>
          </div>
        </section>
        <section className="site-faq site-container" id="questions">
          <div>
            <p className="site-eyebrow">A FEW THINGS TO KNOW</p>
            <h2>Common questions.</h2>
            <p>Find the everyday details here, then go straight to your workspace.</p>
            <div className="site-faq-help">
              <div className="site-faq-help-heading">
                <Home size={20} />
                <strong>Your Nyumba workspace</strong>
              </div>
              <p>Manage your rentals, record rent received and find your receipts in one place.</p>
              <a className="site-text-link" href={LOGIN}>
                Landlord sign-in <ArrowRight size={16} />
              </a>
              <div className="site-faq-help-tenant">
                <span>Have a tenant setup code?</span>
                <a className="site-text-link" href="/?view=login&role=tenant">
                  Open tenant sign-in <ArrowRight size={16} />
                </a>
              </div>
            </div>
          </div>
          <div className="site-faq-list">
            <details name="nyumba-questions">
              <summary>Does Nyumba receive rent payments?</summary>
              <p>
                Pay your landlord directly. Your landlord records the amount received in Nyumba and
                issues a receipt showing your rental period and any balance.
              </p>
            </details>
            <details name="nyumba-questions">
              <summary>How do I install the Android app?</summary>
              <p>
                On your Android phone, select Download app and open the downloaded file. Follow your
                phone’s installation instructions, then sign in to your Nyumba account. When
                updating, install over the existing app to keep your saved sign-in settings.
              </p>
            </details>
            <details name="nyumba-questions">
              <summary>Can I use Nyumba without internet?</summary>
              <p>
                Plus, Pro and Lifetime include offline entry. While online, open Settings → Offline
                workspace to prepare your device. Enter records while offline, then reconnect to
                sync and issue receipts. Sign-in, document uploads and account changes require
                internet.
              </p>
            </details>
            <details name="nyumba-questions">
              <summary>How do tenants get access?</summary>
              <p>
                On Plus, Pro and Lifetime, tenants use the setup code on their first receipt to
                create a password and view their own records. Landlords can replace a lost code.
                Access continues for three months after a tenant is removed from the active list.
              </p>
            </details>
            <details name="nyumba-questions">
              <summary>Can I print receipts or send them on WhatsApp?</summary>
              <p>
                Yes. Receipts are available as English PDFs in A4, 58 mm and 80 mm formats. Use your
                device’s compatible printer service, or share the PDF to WhatsApp and choose the
                tenant’s chat.
              </p>
            </details>
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <div className="site-container">
          <div>
            <a href="/" aria-label="Nyumba home">
              <Brand />
            </a>
            <p>
              Made for landlords in Uganda.
              <br />
              Built around your peace of mind.
            </p>
          </div>
          <nav aria-label="Footer navigation">
            <a href={LOGIN}>Sign in</a>
            <a href={APK} download>
              Download Android app
            </a>
            <a href="#questions">Common questions</a>
            <a href="/privacy.html">Privacy</a>
          </nav>
          <small>© {new Date().getFullYear()} Nyumba</small>
        </div>
      </footer>
    </div>
  );
}
function ArrowDownIcon() {
  return <ArrowRight size={18} className="site-download-arrow" />;
}
