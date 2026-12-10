import type { ReactNode } from "react";
import type { PageProps } from "../../app/App.js";

const UPDATED = "December 3, 2026";
const REPO = "https://github.com/FinalBoolean/NormNetwork";

const LINKS = [
  { page: "guidelines", href: "/guidelines", label: "Community Guidelines" },
  { page: "privacy", href: "/privacy", label: "Privacy Policy" },
  { page: "terms", href: "/terms", label: "Terms of Service" },
] as const;

function Contact({ email }: { email?: string | null }) {
  return email ? (
    <a href={`mailto:${email}`}>{email}</a>
  ) : (
    <>
      the team through the project’s <a href={`${REPO}/issues`}>GitHub page</a>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="legal-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Guidelines({ email }: { email?: string | null }) {
  return (
    <>
      <p className="legal-lede">
        Norm’s Network is for meeting other UNC Charlotte students. These rules keep
        it a place people want to be.
      </p>
      <Section title="Be a real Niner">
        <ul>
          <li>Sign up with your own UNC Charlotte email, and keep one account.</li>
          <li>Don’t pretend to be someone else, including other students, staff, or organizations.</li>
        </ul>
      </Section>
      <Section title="Be kind">
        <ul>
          <li>No harassment, bullying, threats, or hate based on who someone is.</li>
          <li>
            If someone declines your request or doesn’t reply, let it go. Don’t
            keep contacting them through other means.
          </li>
          <li>Dating is opt-in and only for students 18 and older. Don’t bring it up with people who haven’t turned it on.</li>
        </ul>
      </Section>
      <Section title="Keep each other safe">
        <ul>
          <li>Meet new people in public campus spaces first.</li>
          <li>
            Don’t post anyone’s private information, like a phone number, home or
            dorm address, class schedule, or photos they didn’t agree to share.
          </li>
          <li>Think twice before posting your own. Threads can be read by every signed-in student.</li>
        </ul>
      </Section>
      <Section title="Keep it honest">
        <ul>
          <li>
            Study together, but don’t share exam content, sell answers, or offer to
            do someone else’s work. UNC Charlotte’s academic integrity rules still apply here.
          </li>
          <li>No spam, advertising, or selling.</li>
          <li>No sexual content, and nothing illegal.</li>
        </ul>
      </Section>
      <Section title="If something goes wrong">
        <p>
          If you’re in danger, call 911. To report a post or a student, contact{" "}
          <Contact email={email} /> with their username and what happened.
          Posts or accounts that break these rules may be removed.
        </p>
      </Section>
    </>
  );
}

function Privacy({ email }: { email?: string | null }) {
  return (
    <>
      <p className="legal-lede">
        This page explains what Norm’s Network stores about you, who can see it, and
        how to delete it.
      </p>
      <Section title="What we store">
        <ul>
          <li>
            <strong>Your account:</strong> username, UNC Charlotte email, and your
            password, stored only as a scrypt hash that can’t be turned back into
            the password.
          </li>
          <li>
            <strong>Your profile:</strong> age, class standing, gender, pronouns,
            major, bio, photo, and your privacy settings.
          </li>
          <li>
            <strong>What you’re looking for:</strong> your friend, study partner,
            and gaming partner profiles, and dating preferences if you turn dating on.
          </li>
          <li>
            <strong>Connections and posts:</strong> friend requests, friends,
            threads, replies, and likes.
          </li>
          <li>
            <strong>Private messages:</strong> messages you send to friends. Each one
            is encrypted with AES-256-GCM before it’s saved, and the key is kept
            outside the database, so the database holds only scrambled bytes.
          </li>
          <li>
            <strong>Log-in sessions:</strong> one cookie, <code>nn_session</code>,
            holds a random token that keeps you signed in for 7 days. We store only a
            hash of it.
          </li>
          <li>
            <strong>Server logs:</strong> for each request, the page address
            (without search terms), the result, how long it took, and your user
            number if you’re signed in. Your IP address is used briefly to limit
            repeated log-in attempts and isn’t saved with your account.
          </li>
        </ul>
      </Section>
      <Section title="Who can see it">
        <ul>
          <li>Your email and password are never shown to other students.</li>
          <li>
            Your profile follows the setting you choose: <strong>Only me</strong>{" "}
            (the default), <strong>Campus</strong>, or <strong>Friends</strong>. You
            can also hide your age, gender, or bio, or pause your profile.
          </li>
          <li>Dating preferences are only visible to you.</li>
          <li>
            Private messages are shown only to you and the friend in the
            conversation. The server decrypts them to show them to you, so this
            isn’t end-to-end encryption.
          </li>
          <li>
            Threads and replies can be read by every signed-in student and show your
            username, whatever your profile setting is.
          </li>
          <li>Pages that need a log-in can’t be seen by search engines or visitors who aren’t signed in.</li>
        </ul>
      </Section>
      <Section title="Other services">
        <ul>
          <li>The site and its database are hosted by Render in the United States.</li>
          <li>
            Pages load the Inter font from Google Fonts, so Google receives your IP
            address and browser details when a page loads.
          </li>
          <li>
            If you use a link to a photo on another website as your profile picture,
            people who open your profile load it from that website.
          </li>
          <li>There are no ads or tracking cookies, and we don’t sell or share your information.</li>
        </ul>
      </Section>
      <Section title="Deleting your information">
        <p>
          You can delete your profile from your profile page, or your whole account
          from <a href="/account">account settings</a>. Deletion is immediate and
          removes your profile, photo, connections, messages, threads, and replies. Database
          backups kept by our host may hold a copy until they expire.
        </p>
      </Section>
      <Section title="Age">
        <p>You need to be at least 16 to use Norm’s Network, and 18 to use dating.</p>
      </Section>
      <Section title="Questions">
        <p>
          Contact <Contact email={email} />. If this policy changes, we’ll update
          the date at the top.
        </p>
      </Section>
    </>
  );
}

function Terms({ email }: { email?: string | null }) {
  return (
    <>
      <p className="legal-lede">
        By creating an account, you agree to these terms, the{" "}
        <a href="/guidelines">Community Guidelines</a>, and the{" "}
        <a href="/privacy">Privacy Policy</a>.
      </p>
      <Section title="Who can join">
        <p>
          Current UNC Charlotte students with a campus email address who are at least
          16 years old. Norm’s Network is run by students and is not an official UNC
          Charlotte service.
        </p>
      </Section>
      <Section title="Your account">
        <p>
          Keep your password to yourself and tell us if you think someone else is
          using your account. You’re responsible for what’s posted from it.
        </p>
      </Section>
      <Section title="Your content">
        <p>
          What you post stays yours. You let Norm’s Network store it and show it to
          other signed-in students the way the site describes, until you delete it.
          Only post things you have the right to share.
        </p>
      </Section>
      <Section title="Removing content and accounts">
        <p>
          We may remove posts or suspend accounts that break the Community
          Guidelines or these terms, or that put other students at risk.
        </p>
      </Section>
      <Section title="No guarantees">
        <p>
          Norm’s Network is provided as it is. We work to keep it running and secure,
          but we can’t promise it will always be available or free of errors, and we
          aren’t responsible for how other students act, online or in person. Use
          your judgment when meeting people.
        </p>
      </Section>
      <Section title="Changes">
        <p>
          We may update these terms. If we make a significant change, we’ll tell you
          on the site. Questions? Contact <Contact email={email} />.
        </p>
      </Section>
    </>
  );
}

export default function LegalPage({ page, title, contactEmail, currentUser }: PageProps) {
  return (
    <div className="join-page legal-page">
      <header className="join-nav">
        <a className="join-brand" href="/">
          <span className="join-brand-emblem" aria-hidden="true">
            <img src="/assets/join/brand-network.svg" alt="" width={25} height={25} />
          </span>
          <span>norm’s network</span>
        </a>
        <a className="join-btn join-btn-secondary" href={currentUser ? "/discover" : "/"}>
          {currentUser ? "Back to the app" : "Back to home"}
        </a>
      </header>
      <main className="legal-main">
        <nav className="legal-tabs" aria-label="Policies">
          {LINKS.map((link) => (
            <a
              key={link.page}
              href={link.href}
              aria-current={page === link.page ? "page" : undefined}
              className={`finder-chip${page === link.page ? " is-active" : ""}`}
            >
              {link.label}
            </a>
          ))}
        </nav>
        <article className="legal-card">
          <p className="finder-eyebrow">LAST UPDATED {UPDATED.toUpperCase()}</p>
          <h1>{title}</h1>
          {page === "guidelines" && <Guidelines email={contactEmail} />}
          {page === "privacy" && <Privacy email={contactEmail} />}
          {page === "terms" && <Terms email={contactEmail} />}
        </article>
      </main>
    </div>
  );
}
