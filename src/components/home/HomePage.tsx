import '../../home.css';
import Features from './Features';
import HeroPhone from './HeroPhone';
import Pricing from './Pricing';
import { usePlans } from './usePlans';

const LOGIN_URL = '/auth/instagram';
const DASHBOARD_URL = '/app';

export interface HomePageProps {
  /** Logged-in visitors get "Open dashboard" instead of the login and sign-up links. */
  loggedIn?: boolean;
}

export default function HomePage({ loggedIn = false }: HomePageProps) {
  const plans = usePlans();
  const free = plans.find((p) => p.id === 'free');

  const primaryHref = loggedIn ? DASHBOARD_URL : LOGIN_URL;
  const primaryLabel = loggedIn ? 'Open dashboard' : 'Start free';

  return (
    <div className="home-page">
      <header className="home-nav">
        <div className="home-wrap home-nav-inner">
          <a className="home-brand" href="/">
            <img src="/favicon.svg" alt="" width={28} height={28} />
            <span>StillTyping</span>
          </a>
          <nav className="home-nav-links" aria-label="Sections">
            <a href="#features">Features</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </nav>
          {loggedIn ? (
            <a className="home-btn home-btn-ink home-btn-sm" href={DASHBOARD_URL}>
              Open dashboard
            </a>
          ) : (
            <a className="home-btn home-btn-ink home-btn-sm" href={LOGIN_URL}>
              Log in with Instagram
            </a>
          )}
        </div>
      </header>

      <main>
        <section className="home-hero" aria-labelledby="home-hero-title">
          <div className="home-wrap home-hero-grid">
            <div className="home-hero-copy">
              <h1 id="home-hero-title" className="home-h1">
                <span className="home-h1-line">They comment “link”.</span>{' '}
                <span className="home-h1-line">They get your DM.</span>
              </h1>
              <p className="home-hero-sub">
                Choose a reel and a keyword, write your message once, and StillTyping sends it to everyone who comments
                that word, straight to their Instagram DMs.
              </p>
              <div className="home-hero-actions">
                <a className="home-btn home-btn-primary home-btn-lg" href={primaryHref}>
                  {primaryLabel}
                </a>
                {!loggedIn && <p className="home-hero-note">Free plan, no card needed</p>}
              </div>
              <p className="home-hero-fine">Works with Instagram professional accounts, Business or Creator.</p>
            </div>
            <HeroPhone />
          </div>
        </section>

        <section className="home-section home-how" aria-labelledby="home-how-title">
          <div className="home-wrap">
            <h2 id="home-how-title" className="home-h2">
              How it works
            </h2>
            <ol className="home-steps">
              <li>
                <span className="home-step-num" aria-hidden="true">
                  1
                </span>
                <h3 className="home-h4">Pick a reel</h3>
                <p>Choose one reel or post, or let the automation cover all your reels and posts.</p>
              </li>
              <li>
                <span className="home-step-num" aria-hidden="true">
                  2
                </span>
                <h3 className="home-h4">Choose the keyword</h3>
                <p>Use the word you ask for in your video, like link, guide or price. Add more than one if you like.</p>
              </li>
              <li>
                <span className="home-step-num" aria-hidden="true">
                  3
                </span>
                <h3 className="home-h4">Write the DM</h3>
                <p>Type your message and links, with a preview as you write. Then every matching comment gets it.</p>
              </li>
            </ol>
          </div>
        </section>

        <Features />

        <section className="home-section home-who" aria-labelledby="home-who-title">
          <div className="home-wrap home-who-grid">
            <h2 id="home-who-title" className="home-h2">
              Who it's for
            </h2>
            <ul className="home-who-list">
              <li>
                <h3 className="home-h4">Creators sharing guides and templates</h3>
                <p>Ask for a keyword in the reel and send the PDF, sheet or Notion link to everyone who comments it.</p>
              </li>
              <li>
                <h3 className="home-h4">Coaches with a waitlist</h3>
                <p>Send your waitlist or booking link to each person who comments, while the reel is still fresh.</p>
              </li>
              <li>
                <h3 className="home-h4">D2C shops sending product links</h3>
                <p>Answer “price” and “link” comments with the product page, in a DM instead of the comments.</p>
              </li>
            </ul>
          </div>
        </section>

        <Pricing plans={plans} loggedIn={loggedIn} />

        <section id="faq" className="home-section home-faq" aria-labelledby="home-faq-title">
          <div className="home-wrap home-faq-grid">
            <h2 id="home-faq-title" className="home-h2">
              Common questions
            </h2>
            <div className="home-faq-list">
              <details>
                <summary>Do I need a Business or Creator account?</summary>
                <p>
                  Yes. StillTyping works with Instagram professional accounts, which are Business or Creator accounts. You
                  can switch a personal account to a professional one for free in Instagram's settings.
                </p>
              </details>
              <details>
                <summary>Will Instagram block my account?</summary>
                <p>
                  StillTyping sends DMs through Instagram's official messaging API and its private replies feature, and
                  follows Instagram's rules for automated replies: each comment gets one DM, sent within the 7 days
                  Instagram allows after a comment. Instagram decides how it treats every account, so no tool can promise
                  more than that.
                </p>
              </details>
              <details>
                <summary>What happens when I hit my monthly DM limit?</summary>
                <p>
                  New comments are skipped and logged in your activity, so you can see who missed out. Sending starts
                  again on the 1st of next month, Indian time, or straight away if you upgrade.
                </p>
              </details>
              <details>
                <summary>Can I change plans later?</summary>
                <p>
                  Yes, any time. If you move to a smaller plan, automations beyond its limit are paused, not deleted.
                </p>
              </details>
              <details>
                <summary>Do keywords work in Tamil or Hindi?</summary>
                <p>
                  Yes. Keywords can be in any language, so <span lang="ta">லிங்க்</span> or <span lang="hi">लिंक</span>{' '}
                  work just like link. One automation can have keywords in several languages.
                </p>
              </details>
              <details>
                <summary>What is the footer on Free DMs?</summary>
                <p>
                  DMs sent on the Free plan end with a short line, “⚡ Sent with StillTyping”, and a link to this site.
                  Pro and Business send your message without it.
                </p>
              </details>
            </div>
          </div>
        </section>

        <section className="home-final" aria-labelledby="home-final-title">
          <div className="home-wrap home-final-inner">
            <span className="home-final-mark" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <h2 id="home-final-title" className="home-h2 home-final-title">
              {loggedIn ? 'Set up your next automation' : 'Set up your first automation'}
            </h2>
            <p className="home-final-sub">
              {loggedIn
                ? 'Pick a reel, choose the keyword and write the DM.'
                : free
                  ? `The Free plan covers ${automationsText(free.max_automations)} and ${free.monthly_dm_limit.toLocaleString('en-IN')} DMs a month. No card needed.`
                  : 'Start on the Free plan. No card needed.'}
            </p>
            <a className="home-btn home-btn-primary home-btn-lg" href={primaryHref}>
              {primaryLabel}
            </a>
          </div>
        </section>
      </main>

      <footer className="home-footer">
        <div className="home-wrap home-footer-inner">
          <span className="home-footer-brand">
            <img src="/favicon.svg" alt="" width={22} height={22} />
            StillTyping
          </span>
          <nav className="home-footer-links" aria-label="Legal">
            <a href="/privacy">Privacy policy</a>
            <a href="/terms">Terms of service</a>
          </nav>
          <p className="home-footer-copy">© 2026 StillTyping</p>
        </div>
      </footer>
    </div>
  );
}

function automationsText(max: number | null): string {
  if (max === null) return 'unlimited automations';
  return `${max} automation${max === 1 ? '' : 's'}`;
}
