import { Router } from "express";

// Community Guidelines, Privacy Policy, and Terms of Service. Public pages:
// sign-up asks students to agree to them before they have an account.
export const legalRouter = Router();

/** Shown on the policy pages. Set CONTACT_EMAIL in production (see DEPLOYMENT.md). */
const contactEmail = () => process.env.CONTACT_EMAIL?.trim() || null;

const PAGES = {
  guidelines: "Community Guidelines",
  privacy: "Privacy Policy",
  terms: "Terms of Service",
} as const;

for (const [page, title] of Object.entries(PAGES)) {
  legalRouter.get(`/${page}`, (_req, res) => {
    res.set("Cache-Control", "public, max-age=3600");
    res.render(`pages/${page}`, { title, contactEmail: contactEmail() });
  });
}

// Signed-in pages are useless to search engines and shouldn't be indexed.
legalRouter.get("/robots.txt", (_req, res) => {
  res.type("text/plain").set("Cache-Control", "public, max-age=86400").send(
    [
      "User-agent: *",
      "Allow: /$",
      "Allow: /login",
      "Allow: /signup",
      "Allow: /guidelines",
      "Allow: /privacy",
      "Allow: /terms",
      "Disallow: /",
      "",
    ].join("\n"),
  );
});
