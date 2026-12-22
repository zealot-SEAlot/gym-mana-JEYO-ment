// The navigation shell around every owner and staff screen (KTD14, KTD20, U3 plan step 6). It finds
// out who is signed in, shows the sign-in screen when nobody is, and otherwise shows the header, the
// menu for that role, and the screen the address names.
import { GYM_NAME } from "@jeyos/shared";
import { useEffect, useState } from "react";
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from "react-router";

import { api, setCsrfToken, setSignedOutHandler } from "../api.ts";
import { LoginPage } from "../auth/LoginPage.tsx";
import type { SignedIn } from "../auth/LoginPage.tsx";
import { SignedInContext } from "../auth/signed-in.ts";
import { useLiveWaitingRequests, WaitingRequestsContext } from "../desk/waiting-requests.ts";
import { TodayPage } from "../desk/TodayPage.tsx";
import { DemoBanner } from "../owner/DemoBanner.tsx";
import { APPROVALS_PATH, GROUP_LABELS, SCREENS, screensFor } from "./screens.tsx";
import type { Screen } from "./screens.tsx";

// "loading" until GET /api/auth/session answers, so a signed-in person never sees the sign-in
// screen flash past on a reload
type Who = SignedIn | null | "loading";

/** screens is only passed by tests; the app uses SCREENS. */
export function AppShell({ screens = SCREENS }: { screens?: readonly Screen[] }) {
  const [who, setWho] = useState<Who>("loading");
  const [signOutError, setSignOutError] = useState<string | null>(null);
  // The desk feed found the session ended: the sign-in screen says door results are paused (KTD10)
  const [feedPaused, setFeedPaused] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Phones only: wide screens always show the menu (app.css)
  const [menuOpen, setMenuOpen] = useState(false);
  const waiting = useLiveWaitingRequests(who !== null && who !== "loading");
  const waitingCount = waiting?.length ?? 0;

  useEffect(() => {
    // Any request that finds the session gone (idle timeout, account disabled) lands here (R52)
    setSignedOutHandler((feedPaused) => {
      setCsrfToken(null);
      setWho(null);
      setFeedPaused(feedPaused);
    });
    // React runs effects twice in development to catch mistakes, so an answer that arrives after
    // this effect was cleaned up is ignored
    let ignore = false;
    // The page lost the CSRF token on reload, so it asks for it again along with who is signed in
    api<(SignedIn & { csrfToken: string }) | null>("/auth/session", { userStarted: true })
      .then((answer) => {
        if (!ignore) {
          setCsrfToken(answer?.csrfToken ?? null);
          setWho(answer && { displayName: answer.displayName, role: answer.role });
        }
      })
      // The sign-in screen then says what went wrong when the person tries to sign in
      .catch(() => {
        if (!ignore) {
          setWho(null);
        }
      });
    return () => {
      ignore = true;
    };
  }, []);

  async function signOut() {
    setSignOutError(null);
    try {
      await api("/auth/sign-out", { method: "POST", userStarted: true });
    } catch {
      // The session cookie is HttpOnly, so only the server can end it. Saying "signed out" here
      // when it isn't would leave the next person at the desk signed in as this one
      setSignOutError("Couldn't sign out. Check that the gym PC is on, then try again.");
      return;
    }
    setCsrfToken(null);
    setWho(null);
    // The next person starts from the start screen, not the last one used
    void navigate("/");
  }

  if (who === "loading") {
    return <p className="loading">Loading…</p>;
  }
  if (who === null) {
    return (
      <LoginPage
        onSignedIn={(signedIn) => {
          setFeedPaused(false);
          setWho(signedIn);
        }}
        notice={
          feedPaused
            ? "Door results are paused, and so are approval requests, because the sign-in ended. Sign in to see what arrived meanwhile."
            : undefined
        }
      />
    );
  }

  const visible = screensFor(who.role, screens);
  // In menu order: a heading appears where its first screen does, front desk headings first
  const headings = new Map<string, Screen[]>();
  for (const screen of visible.toSorted((a, b) => a.group.localeCompare(b.group))) {
    if (screen.inMenu !== false) {
      const heading = screen.heading ?? GROUP_LABELS[screen.group];
      headings.set(heading, [...(headings.get(heading) ?? []), screen]);
    }
  }

  return (
    <div className="shell">
      <header className="shell-header">
        <Link to="/" className="shell-gym">
          {GYM_NAME}
        </Link>
        {headings.size > 0 && (
          <button
            type="button"
            className="shell-menu"
            aria-expanded={menuOpen}
            aria-controls="shell-nav"
            onClick={() => {
              setMenuOpen(!menuOpen);
            }}
          >
            Menu
          </button>
        )}
        <span className="shell-who">{who.displayName}</span>
        <button
          type="button"
          onClick={() => {
            void signOut();
          }}
        >
          Sign out
        </button>
        {signOutError !== null && (
          <p role="alert" className="shell-error">
            {signOutError}
          </p>
        )}
      </header>
      {headings.size > 0 && (
        <nav
          id="shell-nav"
          className={menuOpen ? "shell-nav shell-nav-open" : "shell-nav"}
          aria-label="Screens"
        >
          {[...headings].map(([heading, inGroup]) => (
            <section key={heading}>
              <h2>{heading}</h2>
              <ul>
                {inGroup.map((screen) => (
                  <li key={screen.path}>
                    {/* NavLink marks the open screen with aria-current="page" */}
                    <NavLink
                      to={screen.path}
                      onClick={() => {
                        setMenuOpen(false);
                      }}
                    >
                      {screen.label}
                      {screen.path === APPROVALS_PATH && waitingCount > 0 && (
                        <>
                          {" "}
                          <span className="shell-count">
                            {waitingCount} <span className="visually-hidden">waiting</span>
                          </span>
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>
      )}
      <main className="shell-main">
        {/* Above every owner screen while insights show sample history (R33, U15) */}
        {who.role === "owner" && <DemoBanner />}
        {/* A new request also plays a sound (R66), but a browser can keep that silent */}
        <div role="status" className="shell-notice">
          {waitingCount > 0 && pathname !== APPROVALS_PATH && (
            <Link to={APPROVALS_PATH}>
              {waitingCount === 1
                ? "1 request is waiting for approval"
                : `${String(waitingCount)} requests are waiting for approval`}
            </Link>
          )}
        </div>
        <SignedInContext value={who}>
          <WaitingRequestsContext value={waiting}>
            <Routes>
              <Route index element={<TodayPage name={who.displayName} />} />
              {visible.map((screen) => (
                <Route key={screen.path} path={screen.path} element={screen.element} />
              ))}
              {/* A mistyped address, or an owner screen opened by staff */}
              <Route
                path="*"
                element={
                  <>
                    <h1>No screen here</h1>
                    <p>
                      <Link to="/">Go to the start screen</Link>
                    </p>
                  </>
                }
              />
            </Routes>
          </WaitingRequestsContext>
        </SignedInContext>
      </main>
    </div>
  );
}
