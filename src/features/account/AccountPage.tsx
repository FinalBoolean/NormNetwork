import type { ReactNode } from "react";
import type { PageProps } from "../../app/App.js";
import { BottomNav, FinderSidebar, TopNav } from "../../app/AppShell.js";

/** What the account settings page receives from the server. */
export interface AccountData {
  username: string;
  email: string;
  memberSince: string;
  /** Signed-in sessions other than this one. */
  otherSessions: number;
}

type Errors = Record<string, string>;

function PasswordField({
  name,
  label,
  autoComplete,
  errors,
  hint,
}: {
  name: string;
  label: string;
  autoComplete: "current-password" | "new-password";
  errors: Errors;
  hint?: ReactNode;
}) {
  const describedBy = errors[name] ? `${name}-error` : hint ? `${name}-hint` : undefined;
  return (
    <div className={`field${errors[name] ? " has-error" : ""}`}>
      <label htmlFor={name}>{label}</label>
      <input
        id={name}
        name={name}
        type="password"
        autoComplete={autoComplete}
        required
        maxLength={128}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={describedBy}
      />
      {errors[name] ? (
        <p className="field-error" id={`${name}-error`}>
          {errors[name]}
        </p>
      ) : (
        hint && (
          <p className="field-hint" id={`${name}-hint`}>
            {hint}
          </p>
        )
      )}
    </div>
  );
}

const DELETE_FIELDS = ["confirm", "password"];

export default function AccountPage(props: PageProps) {
  const { currentUser: user, currentPath = "", account, notice } = props;
  const errors = props.errors ?? {};
  if (!account) return null;
  const deleting = DELETE_FIELDS.some((field) => errors[field]);
  const passwordErrors: Errors = deleting ? {} : errors;
  const since = new Date(account.memberSince).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "America/New_York",
  });

  return (
    <div className="app-shell finder-page profile-page account-page">
      <TopNav user={user} currentPath={currentPath} />
      <div className="finder-workspace">
        <FinderSidebar />
        <main className="finder-main profile-main">
          <div className="profile-bar">
            <a className="profile-back" href="/profile">
              <img src="/assets/profile/back.svg" alt="" width={20} height={20} />
              Back to your profile
            </a>
          </div>

          {notice && (
            <p className="profile-saved-notice" role="status">
              {notice}
            </p>
          )}

          <section className="profile-card profile-edit-card" aria-labelledby="account-title">
            <div className="profile-body">
              <div>
                <p className="profile-eyebrow">ACCOUNT SETTINGS</p>
                <h1 className="companion-title" id="account-title">
                  {account.username}
                </h1>
              </div>
              <dl className="companion-details account-details">
                <div>
                  <dt>Email</dt>
                  <dd>{account.email}</dd>
                </div>
                <div>
                  <dt>Member since</dt>
                  <dd>{since}</dd>
                </div>
              </dl>
              <p className="field-hint">
                Your email is never shown to other students.
              </p>
            </div>
          </section>

          <section className="profile-card profile-edit-card" aria-labelledby="password-title">
            <div className="profile-body">
              <h2 id="password-title" className="account-section-title">
                Change password
              </h2>
              {!deleting && !!Object.keys(errors).length && (
                <p className="alert alert-error" role="alert">
                  Please fix the highlighted fields.
                </p>
              )}
              <form className="form profile-form account-form" method="post" action="/account/password" noValidate>
                <PasswordField
                  name="current_password"
                  label="Current password"
                  autoComplete="current-password"
                  errors={passwordErrors}
                />
                <PasswordField
                  name="new_password"
                  label="New password"
                  autoComplete="new-password"
                  errors={passwordErrors}
                  hint="At least 8 characters."
                />
                <PasswordField
                  name="confirm_password"
                  label="Confirm new password"
                  autoComplete="new-password"
                  errors={passwordErrors}
                />
                <div className="profile-form-actions">
                  <button type="submit" className="finder-btn finder-btn-primary">
                    Change password
                  </button>
                </div>
              </form>
            </div>
          </section>

          <section className="companion-overview profile-manage" aria-labelledby="devices-title">
            <div>
              <p className="finder-bond-label">SIGNED-IN DEVICES</p>
              <h2 id="devices-title">Stay in control of your account</h2>
            </div>
            <form className="profile-manage-row" method="post" action="/account/sessions/revoke">
              <div>
                <h3>Sign out everywhere else</h3>
                <p>
                  {account.otherSessions === 0
                    ? "You're only signed in here."
                    : `You're signed in on ${account.otherSessions} other ${account.otherSessions === 1 ? "device or browser" : "devices or browsers"}.`}{" "}
                  Use this if you signed in on a shared computer.
                </p>
              </div>
              <button
                type="submit"
                className="finder-btn finder-btn-secondary"
                disabled={account.otherSessions === 0}
              >
                Sign out others
              </button>
            </form>

            <details className="profile-delete" open={deleting}>
              <summary>Delete your account</summary>
              <form method="post" action="/account/delete" noValidate>
                <p>
                  This permanently deletes your account and everything in it: your
                  profile, photo, partner profiles, friends, friend requests,
                  messages, threads, and replies. You won't be able to log in again with this
                  account. This can’t be undone.
                </p>
                <div className={`field${errors.confirm ? " has-error" : ""}`}>
                  <label htmlFor="account-delete-confirm">
                    Type your username, <strong>{account.username}</strong>, to confirm
                  </label>
                  <input
                    id="account-delete-confirm"
                    name="confirm"
                    type="text"
                    autoComplete="off"
                    required
                    aria-invalid={errors.confirm ? true : undefined}
                    aria-describedby={errors.confirm ? "confirm-error" : undefined}
                  />
                  {errors.confirm && (
                    <p className="field-error" id="confirm-error">
                      {errors.confirm}
                    </p>
                  )}
                </div>
                <div className={`field${errors.password ? " has-error" : ""}`}>
                  <label htmlFor="account-delete-password">Password</label>
                  <input
                    id="account-delete-password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    required
                    aria-invalid={errors.password ? true : undefined}
                    aria-describedby={errors.password ? "password-error" : undefined}
                  />
                  {errors.password && (
                    <p className="field-error" id="password-error">
                      {errors.password}
                    </p>
                  )}
                </div>
                <button type="submit" className="companion-remove-btn">
                  Delete my account
                </button>
              </form>
            </details>
          </section>
        </main>
      </div>
      <BottomNav currentPath={currentPath} />
    </div>
  );
}
