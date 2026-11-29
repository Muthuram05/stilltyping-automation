// The one animated moment on the page: a follower comments, the creator's DM is typed
// and arrives, then the public reply appears. Pure CSS (see home.css, "Hero phone"),
// one 12 s cycle; with reduced motion the finished state is shown with no animation.

const CREATOR = 'meera.saves';
const FOLLOWER = 'priya.makes';
const DM_TEXT = `Hey @${FOLLOWER}! Here's the free budget template 👉 `;
const DM_LINK = 'stilltyping.in/r/k3Pq8xTa';
const REPLY_TEXT = 'Sent! Check your DMs 📩';

export default function HeroPhone() {
  return (
    <figure className="home-hero-figure">
      <div className="home-phone" aria-hidden="true">
        <div className="home-phone-screen">
          <div className="home-phone-status">
            <span>9:41</span>
            <span className="home-phone-island" />
            <span className="home-phone-signal">
              <i />
              <i />
              <i />
            </span>
          </div>

          <div className="home-reel">
            <div className="home-reel-cover">
              <p className="home-reel-title">The budget sheet I use every month</p>
              <p className="home-reel-ask">Comment LINK and I'll send it to you</p>
            </div>
            <div className="home-reel-by">
              <span className="home-ig-ring">
                <span className="home-ig-avatar home-ig-avatar-m">M</span>
              </span>
              <span className="home-reel-handle">{CREATOR}</span>
            </div>
          </div>

          <div className="home-thread">
            <p className="home-thread-title">Comments</p>
            <div className="home-cmt home-seq-comment">
              <span className="home-ig-ring">
                <span className="home-ig-avatar home-ig-avatar-p">P</span>
              </span>
              <div className="home-cmt-body">
                <p className="home-cmt-meta">
                  <b>{FOLLOWER}</b> <span>now</span>
                </p>
                <p className="home-cmt-text">link pls 🙏</p>
              </div>
            </div>
            <div className="home-cmt home-cmt-reply home-seq-reply">
              <span className="home-ig-ring home-ig-ring-sm">
                <span className="home-ig-avatar home-ig-avatar-m">M</span>
              </span>
              <div className="home-cmt-body">
                <p className="home-cmt-meta">
                  <b>{CREATOR}</b> <span>now</span>
                </p>
                <p className="home-cmt-text">{REPLY_TEXT}</p>
              </div>
            </div>
          </div>

          <div className="home-dm">
            <div className="home-dm-head">
              <span className="home-ig-ring home-ig-ring-sm">
                <span className="home-ig-avatar home-ig-avatar-m">M</span>
              </span>
              <b>{CREATOR}</b>
            </div>
            <div className="home-dm-body">
              <span className="home-typing home-seq-typing">
                <i />
                <i />
                <i />
              </span>
              <p className="home-dm-bubble home-seq-bubble">
                {DM_TEXT}
                <span className="home-dm-link">{DM_LINK}</span>
              </p>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="home-sr-only">
        Example: {FOLLOWER} comments “link pls 🙏” on a reel by {CREATOR}. A moment later she gets a DM from{' '}
        {CREATOR}: “{DM_TEXT}
        {DM_LINK}”, and a public reply appears under her comment: “{REPLY_TEXT}”
      </figcaption>
    </figure>
  );
}
