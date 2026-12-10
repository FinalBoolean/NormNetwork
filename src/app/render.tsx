import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { renderToString, renderToStaticMarkup } from "react-dom/server";

import type { RequestHandler } from "express";

import App from "./App.js";
import { colorSchemeFor, isTheme } from "../features/profile/theme.js";

import type { PageProps } from "./App.js";

// Keep the existing route/status/redirect contract while replacing EJS with React.

/**
 * `/css/<file>?v=<content hash>`. public/ is cached for an hour in
 * production, so without the hash a deploy can pair new markup with old CSS.
 */
function stylesheet(file: string): string {
  try {
    const css = readFileSync(new URL(`../../public/css/${file}`, import.meta.url));
    return `/css/${file}?v=${createHash("sha256").update(css).digest("hex").slice(0, 10)}`;
  } catch {
    return `/css/${file}`;
  }
}

const STYLES_HREF = stylesheet("styles.css");
const DARK_HREF = stylesheet("dark.css");

export function reactPages(clientScript?: string): RequestHandler {
  return (_req, res, next) => {
    res.render = (view: string, options?: object) => {
      const data = (options ?? {}) as Partial<PageProps>;

      // Explicit allowlist: never serialize Express locals, DB handles, or passwords.

      const props: PageProps = {
        page: view.replace("pages/", ""),
        title: data.title ?? "Norm's Network",

        currentPath: res.locals.currentPath,
        currentUser: res.locals.currentUser,

        profile: data.profile,
        person: data.person,
        relationship: data.relationship,
        discovery: data.discovery,
        connections: data.connections,
        editingProfile: data.editingProfile,
        companionTypes: data.companionTypes,
        friendProfile: data.friendProfile,
        studyProfile: data.studyProfile,
        gamingProfile: data.gamingProfile,
        datingPreferences: data.datingPreferences,
        finder: data.finder,
        studyFinder: data.studyFinder,
        gamingFinder: data.gamingFinder,
        datingFinder: data.datingFinder,
        threads: data.threads,
        thread: data.thread,
        threadForm: data.threadForm,
        account: data.account,
        messages: data.messages,
        conversation: data.conversation,
        before: data.before,
        contactEmail: data.contactEmail,
        demo: data.demo,
        values: data.values,
        errors: data.errors,
        next: data.next,
        notice: data.notice,

        description: data.description,
        status: data.status,
        message: data.message,
      };

      const json = JSON.stringify(props).replace(/</g, "\\u003c");

      const markup = renderToString(<App {...props} />);

      const theme = isTheme(props.currentUser?.theme) ? props.currentUser.theme : "system";
      const head = renderToStaticMarkup(
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{`${props.title} - Norm's Network`}</title>
          <meta name="color-scheme" content={colorSchemeFor(theme)} />
          <link rel="stylesheet" href={STYLES_HREF} />
          {/* Dark mode: follows the device, or the theme chosen on /profile. Must load after styles.css. */}
          <link rel="stylesheet" href={DARK_HREF} />
        </head>,
      );

      const devScripts =
        clientScript === "/src/main.tsx"
          ? `<script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true;</script><script type="module" src="/@vite/client"></script>`
          : "";
      res
        .type("html")
        .send(
          `<!doctype html><html lang="en" data-theme="${theme}">${head}<body>${devScripts}<div id="root">${markup}</div><script id="page-data" type="application/json">${json}</script>${clientScript ? `<script type="module" src="${clientScript}"></script>` : ""}</body></html>`,
        );
    };

    next();
  };
}
