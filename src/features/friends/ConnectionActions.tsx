import type { ReactNode } from "react";
import type { ConnectionTarget } from "../discover/discovery.js";

/**
 * The Connect control used everywhere a student appears: Discover, the
 * Friends page, all three finders, and /users/:username.
 *
 * - none: Connect posts a friend request
 * - sent: "Request sent" and Cancel request
 * - incoming: Accept and Decline
 * - friends: "Connected"
 *
 * Every form posts back to `returnTo`, so the student stays on the page they
 * were on. `className` and `children` restyle the Connect button (and, without
 * a profile, the link that replaces it), e.g. the Friend Finder's icon button.
 */
export function ConnectionActions({
  person,
  hasProfile,
  returnTo,
  className = "finder-btn finder-btn-primary",
  children,
}: {
  person: ConnectionTarget;
  hasProfile: boolean;
  returnTo: string;
  className?: string;
  children?: ReactNode;
}) {
  if (!hasProfile) {
    return children === undefined ? (
      <a className="finder-btn finder-btn-secondary" href="/profile">Create profile to connect</a>
    ) : (
      <a className={className} href="/profile" aria-label="Create your profile to connect">
        {children}
      </a>
    );
  }
  if (person.connection === "friends") {
    return <span className="friend-pending">Connected</span>;
  }
  if (person.connection === "sent") {
    if (person.requestId === null) return <span className="friend-pending">Request sent</span>;
    return (
      <div className="connection-request-actions">
        <span className="friend-pending">Request sent</span>
        <form method="post" action={`/friends/requests/${person.requestId}/cancel`}>
          <input type="hidden" name="returnTo" value={returnTo} />
          <button
            type="submit"
            className="finder-btn finder-btn-secondary"
            aria-label={`Cancel request to ${person.username}`}
          >
            Cancel request
          </button>
        </form>
      </div>
    );
  }
  if (person.connection === "incoming" && person.requestId !== null) {
    return (
      <div className="connection-request-actions">
        <p className="connection-request-label">Wants to connect with you</p>
        <div className="friend-actions">
          {(["accept", "decline"] as const).map((action) => (
            <form key={action} method="post" action={`/friends/requests/${person.requestId}/${action}`}>
              <input type="hidden" name="returnTo" value={returnTo} />
              <button
                type="submit"
                className={`finder-btn finder-btn-${action === "accept" ? "primary" : "secondary"}`}
                aria-label={`${action === "accept" ? "Accept" : "Decline"} request from ${person.username}`}
              >
                {action === "accept" ? "Accept" : "Decline"}
              </button>
            </form>
          ))}
        </div>
      </div>
    );
  }
  return (
    <form method="post" action={`/friends/requests/${person.profileId}`} className="finder-connect-form">
      <input type="hidden" name="returnTo" value={returnTo} />
      <button type="submit" className={className} aria-label={`Connect with ${person.username}`}>
        {children ?? "Connect"}
      </button>
    </form>
  );
}
