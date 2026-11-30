import assert from "node:assert/strict";
import test from "node:test";
import { returnPath } from "../lib/discovery.js";

test("Connect only redirects back to pages that show a Connect control", () => {
  for (const path of [
    "/discover?q=chess&page=2",
    "/finder/friends?sent=1",
    "/finder/study?q=algo&course=ITSC+3155&page=2#study-buddy-12-card",
    "/finder/gaming?game=Valorant&platform=PC#gaming-partner-7-card",
    "/users/niner_maya",
    "/users/Niner.Maya",
  ]) assert.equal(returnPath(path, "/fallback"), path, path);

  for (const path of [
    "https://example.test/",
    "//example.test/users/abc",
    "/users/ab", // too short to be a username
    "/users/abc/photo",
    "/users/abc%2F..",
    "/users/abc?x=1#<script>",
    "/finder/study#",
    "/profile",
    "/users/abc\r\nLocation: https://example.test/",
    "/users/abc\\example.test",
    undefined,
    ["/discover"],
  ]) assert.equal(returnPath(path, "/fallback"), "/fallback", String(path));
});
