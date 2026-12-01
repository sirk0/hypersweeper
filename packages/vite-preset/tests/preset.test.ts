import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Plugin, PluginOption } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  analyticsFlag,
  appStoreBanner,
  buildFlags,
  gameConfig,
  outwardLinks,
  parseHeadersFile,
  siteUrlFor,
  socialMeta,
  tallyStub,
  type GameOptions,
} from "../src/index";

/** A throwaway game folder: a package.json, optionally public/_headers. */
function gameDir(opts: { headers?: string } = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "vite-preset-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "1.2.3" }));
  if (opts.headers !== undefined) {
    mkdirSync(join(dir, "public"));
    writeFileSync(join(dir, "public/_headers"), opts.headers);
  }
  return dir;
}

const configUrl = (dir: string): string => pathToFileURL(join(dir, "vite.config.ts")).href;

/** The names of the plugins a config carries, flattened. */
function pluginNames(plugins: PluginOption[] | undefined): string[] {
  return (plugins ?? []).flat(Infinity as 1).flatMap((p) => {
    const plugin = p as Plugin | null | false;
    return plugin && typeof plugin === "object" && "name" in plugin ? [plugin.name] : [];
  });
}

function config(env: Record<string, string>, options: Partial<GameOptions> = {}, dir = gameDir()) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return gameConfig({ configUrl: configUrl(dir), name: "Game", ...options });
}

afterEach(() => vi.unstubAllEnvs());

describe("buildFlags", () => {
  it("defaults to a root-mounted web build with a service worker", () => {
    expect(buildFlags({})).toEqual({ base: "/", packaged: false, noServiceWorker: false });
  });

  it("reads VITE_BASE, VITE_PACKAGED and VITE_NO_SW", () => {
    expect(buildFlags({ VITE_BASE: "/sub/", VITE_PACKAGED: "1", VITE_NO_SW: "1" })).toEqual({
      base: "/sub/",
      packaged: true,
      noServiceWorker: true,
    });
  });

  it("treats anything but 1 as off", () => {
    expect(buildFlags({ VITE_PACKAGED: "true", VITE_NO_SW: "0" })).toMatchObject({
      packaged: false,
      noServiceWorker: false,
    });
  });
});

describe("siteUrlFor", () => {
  it("normalises to exactly one trailing slash", () => {
    expect(siteUrlFor("https://a.dev", {})).toBe("https://a.dev/");
    expect(siteUrlFor("https://a.dev///", {})).toBe("https://a.dev/");
  });

  it("lets VITE_SITE_URL override the default", () => {
    expect(siteUrlFor("https://a.dev/", { VITE_SITE_URL: "https://b.dev/x" })).toBe(
      "https://b.dev/x/",
    );
  });
});

describe("gameConfig", () => {
  const site = { url: "https://game.dev", description: "A game." };
  const pwa = { manifest: { name: "Game" } };

  it("defines the build constants every game reads", () => {
    vi.stubEnv("GITHUB_SHA", "0123456789abcdef");
    const c = config({}, { define: { __APP_EXTRA__: true } });
    expect(c.define).toEqual({
      __APP_VERSION__: '"1.2.3"',
      __APP_COMMIT__: '"0123456"',
      __APP_PACKAGED__: "false",
      __GAMES_SITE_URL__: "null",
      __APP_STORE_URL__: "null",
      __APP_EXTRA__: "true",
    });
  });

  it("adds __APP_SITE_URL__ and the link-preview tags for a deployed game", () => {
    const c = config({}, { site });
    expect(c.define?.["__APP_SITE_URL__"]).toBe('"https://game.dev/"');
    expect(pluginNames(c.plugins)).toContain("tiling:social-meta");
  });

  it("orders a web build's plugins: tags, the game's own, stamp, headers, PWA", () => {
    const own: Plugin = { name: "game:own" };
    const c = config({}, { site, pwa, plugins: [own] }, gameDir({ headers: "/*\n  X: y\n" }));
    const names = pluginNames(c.plugins);
    expect(names.slice(0, 4)).toEqual([
      "tiling:social-meta",
      "game:own",
      "tiling:version-stamp",
      "tiling:security-headers",
    ]);
    expect(names.slice(4).some((n) => n.startsWith("vite-plugin-pwa"))).toBe(true);
  });

  it("leaves out the headers plugin when the game has no public/_headers", () => {
    expect(pluginNames(config({}).plugins)).toEqual(["tiling:version-stamp"]);
  });

  it("drops only the PWA under VITE_NO_SW", () => {
    const names = pluginNames(config({ VITE_NO_SW: "1" }, { site, pwa }).plugins);
    expect(names).toEqual(["tiling:social-meta", "tiling:version-stamp"]);
  });

  it("drops every plugin from a packaged build, and says so in __APP_PACKAGED__", () => {
    const c = config({ VITE_PACKAGED: "1" }, { site, pwa, plugins: [{ name: "game:own" }] });
    expect(pluginNames(c.plugins)).toEqual([]);
    expect(c.define?.["__APP_PACKAGED__"]).toBe("true");
  });

  it("merges the game's overrides over the result", () => {
    const c = config({ VITE_BASE: "/b/" }, { overrides: { server: { port: 1234 } } });
    expect(c.base).toBe("/b/");
    expect(c.server?.port).toBe(1234);
  });
});

describe("outwardLinks", () => {
  /** A game at apps/<key>/ of a throwaway repo with a site/site.json. */
  function repo(packaging: object): string {
    const top = mkdtempSync(join(tmpdir(), "vite-preset-repo-"));
    mkdirSync(join(top, "site"));
    writeFileSync(join(top, "site/site.json"), JSON.stringify({ url: "https://games.dev/" }));
    const dir = join(top, "apps/game");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "1.2.3" }));
    writeFileSync(join(dir, "packaging.json"), JSON.stringify(packaging));
    return dir;
  }
  const store = "https://apps.apple.com/us/app/game/id123456";

  it("reads the games site from site.json and the App Store page from packaging.json", () => {
    expect(outwardLinks(repo({ appStore: store }), false)).toEqual({
      gamesSite: "https://games.dev/",
      appStore: store,
    });
    expect(outwardLinks(repo({}), false).appStore).toBeNull();
  });

  it("links out to nothing from a packaged build", () => {
    expect(outwardLinks(repo({ appStore: store }), true)).toEqual({
      gamesSite: null,
      appStore: null,
    });
  });

  it("defines both, and adds Safari's App Store banner, for a game on the App Store", () => {
    const c = config({}, {}, repo({ appStore: store }));
    expect(c.define?.["__GAMES_SITE_URL__"]).toBe('"https://games.dev/"');
    expect(c.define?.["__APP_STORE_URL__"]).toBe(JSON.stringify(store));
    expect(pluginNames(c.plugins)).toContain("tiling:app-store-banner");
    const packaged = config({ VITE_PACKAGED: "1" }, {}, repo({ appStore: store }));
    expect(packaged.define?.["__APP_STORE_URL__"]).toBe("null");
  });

  it("writes the banner's meta tag from the id in the App Store URL", () => {
    const plugin = appStoreBanner(store);
    const out = (plugin.transformIndexHtml as (html: string) => string)("<head></head>");
    expect(out).toContain('<meta name="apple-itunes-app" content="app-id=123456" />');
    expect(() => appStoreBanner("https://apps.apple.com/")).toThrow();
  });
});

describe("socialMeta", () => {
  const html = "<html><head><title>T</title></head><body></body></html>";
  const transform = (plugin: Plugin): string =>
    (plugin.transformIndexHtml as (html: string) => string)(html);

  it("writes an image card when the game has og.png", () => {
    const out = transform(
      socialMeta("Game", { url: "", description: "D.", imageAlt: "A board." }, "https://g.dev/"),
    );
    expect(out).toContain('<link rel="canonical" href="https://g.dev/" />');
    expect(out).toContain('<meta property="og:image" content="https://g.dev/og.png" />');
    expect(out).toContain('<meta property="og:image:alt" content="A board." />');
    expect(out).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(out.indexOf("og:title")).toBeLessThan(out.indexOf("</head>"));
  });

  it("writes a text card without one", () => {
    const out = transform(socialMeta("Game", { url: "", description: "D." }, "https://g.dev/"));
    expect(out).not.toContain("og:image");
    expect(out).not.toContain("twitter:image");
    expect(out).toContain('<meta name="twitter:card" content="summary" />');
  });
});

describe("parseHeadersFile", () => {
  it("reads patterns, their indented headers, and skips comments and blanks", () => {
    const rules = parseHeadersFile(
      "# comment\n/*\n  A: 1\n  CSP: default-src 'self'; img-src https://x\n\n/api/*\n  B: 2\n",
    );
    expect(rules.map((r) => r.headers)).toEqual([
      [
        ["A", "1"],
        ["CSP", "default-src 'self'; img-src https://x"],
      ],
      [["B", "2"]],
    ]);
    expect(rules[0]!.matches("/anything")).toBe(true);
    expect(rules[1]!.matches("/api/tally")).toBe(true);
    expect(rules[1]!.matches("/apix")).toBe(false);
  });

  it("matches a literal pattern exactly, dots and all", () => {
    const [rule] = parseHeadersFile("/a.json\n  X: y\n");
    expect(rule!.matches("/a.json")).toBe(true);
    expect(rule!.matches("/aXjson")).toBe(false);
  });
});

describe("analyticsFlag", () => {
  it("is on only for VITE_ANALYTICS=1, and never in a packaged build", () => {
    expect(analyticsFlag({})).toBe(false);
    expect(analyticsFlag({ VITE_ANALYTICS: "1" })).toBe(true);
    expect(analyticsFlag({ VITE_ANALYTICS: "true" })).toBe(false);
    expect(analyticsFlag({ VITE_ANALYTICS: "1", VITE_PACKAGED: "1" })).toBe(false);
  });
});

describe("tallyStub", () => {
  /** The middleware the plugin installs on a dev server. */
  function middleware() {
    let use: ((req: object, res: object, next: () => void) => void) | undefined;
    const server = { middlewares: { use: (fn: typeof use) => void (use = fn) } };
    (tallyStub().configureServer as unknown as (s: typeof server) => void)(server);
    return use!;
  }

  it("answers a POST to any game's api/tally with an empty 204", () => {
    const res = { statusCode: 200, end: vi.fn() };
    const next = vi.fn();
    middleware()({ method: "POST", url: "/rep-tiles/api/tally" }, res, next);
    expect(res.statusCode).toBe(204);
    expect(res.end).toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it("passes everything else on", () => {
    const next = vi.fn();
    middleware()({ method: "GET", url: "/api/tally" }, {}, next);
    middleware()({ method: "POST", url: "/api/tallyho" }, {}, next);
    expect(next).toHaveBeenCalledTimes(2);
  });
});
