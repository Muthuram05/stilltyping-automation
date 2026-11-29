// What happens after someone comments, one row per job. Each row carries a small,
// static fragment of the real dashboard UI so the copy has something concrete to point at.

export default function Features() {
  return (
    <section id="features" className="home-section home-features" aria-labelledby="home-features-title">
      <div className="home-wrap">
        <h2 id="home-features-title" className="home-h2 home-features-title">
          Everything that happens after someone comments
        </h2>

        <div className="home-feature">
          <div className="home-feature-text">
            <h3 className="home-h3">Catches the keyword however it's typed</h3>
            <p>
              Keywords work in any language, so லிங்க் and लिंक count just like link. Matching is by whole word, so
              “link” won't fire on “linkedin”. Typo-tolerant matching (“linkk” still gets the DM) and emoji keywords are
              rolling out to accounts now.
            </p>
          </div>
          <KeywordsFragment />
        </div>

        <div className="home-feature home-feature-flip">
          <div className="home-feature-text">
            <h3 className="home-h3">See the DM before anyone gets it</h3>
            <p>
              The preview updates as you write, with <code className="home-code">{'{username}'}</code> filled in with
              each person's handle. Before you post, test a comment: type what a follower might write and StillTyping
              shows exactly what it would send, without sending anything.
            </p>
          </div>
          <TesterFragment />
        </div>

        <div className="home-feature-pair">
          <div className="home-panel home-panel-replies">
            <h3 className="home-h4">Reply under the comment, in different words</h3>
            <p>
              Add a public reply so everyone can see you answered. Write a few versions, one per line, and StillTyping
              picks one each time so the replies don't all look the same. Up to 3 versions on Pro and 10 on Business.
            </p>
            <ul className="home-replies">
              <ReplyLine text="Sent! Check your DMs 📩" />
              <ReplyLine text="It's in your inbox now ✨" />
              <ReplyLine text="Just sent it to you, check your messages" />
            </ul>
          </div>
          <div className="home-panel home-panel-clicks">
            <h3 className="home-h4">Know which reels get clicks</h3>
            <p>
              Links in your DM go through a short stilltyping.in link, so you see clicks and click rate for each
              automation. On Pro and Business.
            </p>
            <ClicksFragment />
          </div>
        </div>

        <div className="home-feature">
          <div className="home-feature-text">
            <h3 className="home-h3">One DM per comment, and a record of every one</h3>
            <p>
              If Instagram delivers the same comment twice, the person still gets one DM. Comments with words you choose
              to skip are left alone. When a comment is skipped, for example because you've reached your monthly DM
              limit, your activity shows it and says why.
            </p>
            <ul className="home-feature-list">
              <li>Everyone who got a DM goes into your contacts list, on every plan.</li>
              <li>Give an automation an end date for a limited offer, on Pro and Business.</li>
              <li>Export activity and contacts as CSV on Business.</li>
            </ul>
          </div>
          <ActivityFragment />
        </div>
      </div>
    </section>
  );
}

function KeywordsFragment() {
  return (
    <div className="home-frag home-frag-keywords">
      <p className="home-frag-label">Keywords</p>
      <ul className="home-chips" aria-label="Example keywords">
        <li className="home-chip">link</li>
        <li className="home-chip" lang="ta">
          லிங்க்
        </li>
        <li className="home-chip" lang="hi">
          लिंक
        </li>
        <li className="home-chip">guide</li>
        <li className="home-chip">🔥</li>
      </ul>
      <ul className="home-matches" aria-label="Example comments">
        <li>
          <span className="home-match-text">linkk pls</span>
          <span className="home-pill home-pill-ok">Matches link</span>
        </li>
        <li>
          <span className="home-match-text" lang="ta">
            லிங்க் please
          </span>
          <span className="home-pill home-pill-ok">Matches லிங்க்</span>
        </li>
        <li>
          <span className="home-match-text">is this on linkedin?</span>
          <span className="home-pill home-pill-none">No match</span>
        </li>
      </ul>
    </div>
  );
}

function TesterFragment() {
  return (
    <div className="home-frag home-frag-tester">
      <p className="home-frag-label">Test a comment</p>
      <div className="home-tester-row">
        <span className="home-fake-input">link pls 🙏</span>
        <span className="home-fake-button" aria-hidden="true">
          Test
        </span>
      </div>
      <div className="home-tester-result">
        <p>
          Matches <strong>Budget template</strong>. They would get:
        </p>
        <p className="home-bubble">
          Hey @your_follower! Here's the free budget template 👉 stilltyping.in/r/k3Pq8xTa
        </p>
        <p className="home-tester-foot">Nothing was sent.</p>
      </div>
    </div>
  );
}

function ReplyLine({ text }: { text: string }) {
  return (
    <li>
      <span className="home-mini-avatar" aria-hidden="true">
        M
      </span>
      <span>
        <b>meera.saves</b> {text}
      </span>
    </li>
  );
}

function ClicksFragment() {
  return (
    <div className="home-frag home-frag-clicks">
      <p className="home-frag-label">Example automation: Budget template</p>
      <dl className="home-clicks">
        <div>
          <dt>DMs sent</dt>
          <dd>128</dd>
        </div>
        <div>
          <dt>Clicks</dt>
          <dd>54</dd>
        </div>
        <div>
          <dt>Click rate</dt>
          <dd>42%</dd>
        </div>
      </dl>
      <div className="home-meter" aria-hidden="true">
        <span style={{ width: '42%' }} />
      </div>
    </div>
  );
}

function ActivityFragment() {
  return (
    <div className="home-frag home-frag-activity">
      <p className="home-frag-label">Activity</p>
      <ul className="home-activity">
        <li>
          <span className="home-act-who">@priya.makes</span>
          <span className="home-act-text">link pls 🙏</span>
          <span className="home-pill home-pill-ok">Sent</span>
        </li>
        <li>
          <span className="home-act-who">@arjun.fit</span>
          <span className="home-act-text">LINK</span>
          <span className="home-pill home-pill-ok">Sent</span>
        </li>
        <li className="home-act-skipped">
          <span className="home-act-who">@kavya.draws</span>
          <span className="home-act-text">link</span>
          <span className="home-pill home-pill-skip">Skipped</span>
          <span className="home-act-reason">Monthly DM limit reached (100 on Free)</span>
        </li>
      </ul>
    </div>
  );
}
