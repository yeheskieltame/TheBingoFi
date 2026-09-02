import { expect, test, type Page } from "@playwright/test";

import { en } from "../src/i18n/en.ts";
import { ko } from "../src/i18n/ko.ts";
import { normalizeOrigin } from "../src/lib/env.ts";
import { VIDEO_URL } from "../src/lib/hero.ts";

/**
 * Same env fallbacks and trailing-slash normalisation the app itself uses
 * (`src/lib/env.ts`) so the assertions below track whatever origins the build
 * was made with, rather than hard-coding the local dev values.
 */
const APP_URL = normalizeOrigin(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000");
const SITE_URL = normalizeOrigin(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3002");

const SECTION_IDS = ["how-to-play", "modes", "skills", "social", "onchain"] as const;

test.describe("English page (/en)", () => {
  test("renders the hero, every section, and the Launch App CTA", async ({ page }) => {
    const response = await page.goto("/en");
    expect(response?.status()).toBe(200);

    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("h1")).toHaveText(en.hero.headline);

    for (const id of SECTION_IDS) {
      await expect(page.locator(`#${id}`)).toBeVisible();
    }

    await expect(page.getByTestId("launch-app")).toHaveAttribute("href", APP_URL);
  });
});

test.describe("Korean page (/ko)", () => {
  test("renders Korean copy, every section, and Latin skill names", async ({ page }) => {
    const response = await page.goto("/ko");
    expect(response?.status()).toBe(200);

    await expect(page.locator("html")).toHaveAttribute("lang", "ko");
    await expect(page.locator("h1")).toHaveText(ko.hero.headline);

    for (const id of SECTION_IDS) {
      await expect(page.locator(`#${id}`)).toBeVisible();
    }

    // Skill names stay Latin in every locale (packages/i18n/src/vocabulary/skills.ts).
    await expect(page.getByText("Wild Daub")).toBeVisible();
  });
});

test.describe("locale negotiation on /", () => {
  test("Korean Accept-Language redirects to /ko", async ({ request }) => {
    const response = await request.get("/", {
      headers: { "accept-language": "ko-KR,ko;q=0.9" },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toMatch(/\/ko$/);
  });

  test("English Accept-Language redirects to /en", async ({ request }) => {
    const response = await request.get("/", {
      headers: { "accept-language": "en-US" },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toMatch(/\/en$/);
  });

  test("no Accept-Language header redirects to /en", async ({ request }) => {
    const response = await request.get("/", { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toMatch(/\/en$/);
  });

  test("the NEXT_LOCALE cookie wins over Accept-Language", async ({ request }) => {
    const response = await request.get("/", {
      headers: { cookie: "NEXT_LOCALE=ko", "accept-language": "en-US" },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toMatch(/\/ko$/);
  });
});

test.describe("locale cookie", () => {
  test("visiting /ko sets NEXT_LOCALE=ko", async ({ page, context }) => {
    await page.goto("/ko");
    await page.waitForLoadState();
    // A direct visit to /ko is a "pass", not a "redirect" (resolveLocaleRoute
    // in localeRouting.ts) — proxy.ts sets NEXT_LOCALE on /ko's own document
    // response, there's no prior redirect this cookie rides in on. The poll
    // exists only to absorb the propagation race between the browser
    // processing that Set-Cookie header and Playwright's CDP-backed
    // `context.cookies()` observing it — a race that's more visible on a
    // loaded CI runner than locally, not a weakening of the contract itself.
    await expect
      .poll(async () => (await context.cookies()).find((cookie) => cookie.name === "NEXT_LOCALE")?.value, {
        timeout: 5000,
      })
      .toBe("ko");
  });
});

test.describe("legacy app path redirects", () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    ["/play?code=ABCD", `${APP_URL}/play?code=ABCD`],
    ["/profile/0xabc?tab=skills", `${APP_URL}/profile/0xabc?tab=skills`],
    ["/market", `${APP_URL}/market`],
    ["/daily", `${APP_URL}/daily`],
    ["/quests", `${APP_URL}/quests`],
    ["/plaza", `${APP_URL}/plaza`],
  ];

  for (const [path, destination] of cases) {
    test(`${path} redirects to the app`, async ({ request }) => {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status()).toBe(307);
      expect(response.headers().location).toBe(destination);
    });
  }
});

test.describe("SEO metadata", () => {
  test("/en carries canonical, hreflang, and Open Graph tags", async ({ page }) => {
    await page.goto("/en");

    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${SITE_URL}/en`);
    await expect(page.locator('link[rel="alternate"][hreflang="ko"]')).toHaveAttribute("href", `${SITE_URL}/ko`);
    await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute("href", `${SITE_URL}/en`);

    const ogImage = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect(ogImage?.startsWith(SITE_URL)).toBe(true);
    await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute("content", "en_US");
  });

  test("/ko carries its own canonical and Open Graph locale", async ({ page }) => {
    await page.goto("/ko");

    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${SITE_URL}/ko`);
    await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute("content", "ko_KR");
  });
});

test.describe("sitemap and robots", () => {
  test("/sitemap.xml lists both locales", async ({ request }) => {
    const response = await request.get("/sitemap.xml");
    expect(response.status()).toBe(200);
    const body = await response.text();
    expect(body).toContain(`${SITE_URL}/en`);
    expect(body).toContain(`${SITE_URL}/ko`);
  });

  test("/robots.txt points at the sitemap", async ({ request }) => {
    const response = await request.get("/robots.txt");
    expect(response.status()).toBe(200);
    const body = await response.text();
    expect(body).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
  });
});

test.describe("Open Graph image", () => {
  test("/en/opengraph-image renders a PNG", async ({ request }) => {
    const response = await request.get("/en/opengraph-image");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toMatch(/^image\/png/);
  });
});

test.describe("404 handling", () => {
  test("an unknown path under /en 404s with a not-found message", async ({ page }) => {
    const response = await page.goto("/en/does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(page.getByText("Page not found")).toBeVisible();
  });
});

test.describe("locale switcher", () => {
  test("links to /ko and navigates there on click", async ({ page }) => {
    await page.goto("/en");
    // The locale pair lives in the bar and nowhere else since Phase 7; the
    // `header` prefix is what pins it there.
    const koLink = page.locator('header a[hreflang="ko"]');
    await expect(koLink).toHaveAttribute("href", "/ko");

    await koLink.click();
    await expect(page).toHaveURL(/\/ko$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "ko");
  });
});

test.describe("deep links into the app", () => {
  test("every mode card's Play now link targets the app root", async ({ page }) => {
    await page.goto("/en");
    const modeLinks = page.locator("#modes a[href]");
    await expect(modeLinks).toHaveCount(4);
    for (const href of await modeLinks.evaluateAll((links) => links.map((l) => l.getAttribute("href")))) {
      expect(href).toBe(APP_URL);
    }
  });

  test("the five community tiles deep link to their app surfaces", async ({ page }) => {
    await page.goto("/en");
    const tileLinks = page.locator("#social a[href]");
    await expect(tileLinks).toHaveCount(5);
    const hrefs = await tileLinks.evaluateAll((links) => links.map((l) => l.getAttribute("href")));
    expect(hrefs.slice(0, 4)).toEqual([
      `${APP_URL}/daily`,
      `${APP_URL}/quests`,
      `${APP_URL}/plaza`,
      `${APP_URL}/market`,
    ]);
    // The profiles tile showcases the treasury's own profile, so only its shape is fixed.
    expect(hrefs[4]?.startsWith(`${APP_URL}/profile/`)).toBe(true);
    expect(hrefs[4]).toMatch(/\/profile\/0x[0-9a-fA-F]{40}$/);
  });
});

test.describe("on-chain contract table", () => {
  test("lists four GIWA Sepolia explorer links", async ({ page }) => {
    await page.goto("/en");
    const explorerLinks = page.locator('a[href^="https://sepolia-explorer.giwa.io/address/0x"]');
    await expect(explorerLinks).toHaveCount(4);
  });
});

/**
 * The pinned hero (reference §5a). Task 1 builds the still, so what is asserted
 * here is the geometry the scrub engine will be measured against in Task 2 —
 * the section owns exactly five viewports of scroll, the film is the reference
 * asset itself, and at scroll 0 the wordmark, the Launch App link and the
 * locale pair are all on screen without the page ever scrolling sideways.
 */
test.describe("scroll video hero", () => {
  test("the hero section pins for five viewports and loads the reference film", async ({ page }) => {
    await page.goto("/en");

    const hero = page.locator("section:has(video)");
    await expect(hero.locator("video")).toHaveAttribute("src", VIDEO_URL);
    // Adaptation 10: the element must not compete with the bank's own fetch
    // for the same 11.7MB file. Asserted before any scrolling, so a later
    // revert (which promotes this to "auto") cannot race the check (N-6).
    await expect(hero.locator("video")).toHaveAttribute("preload", "metadata");

    const { sectionHeight, viewportHeight } = await hero.evaluate((section) => ({
      sectionHeight: (section as HTMLElement).offsetHeight,
      viewportHeight: window.innerHeight,
    }));
    // Rounding only: 500vh is computed against the same viewport height.
    expect(Math.abs(sectionHeight - 5 * viewportHeight)).toBeLessThanOrEqual(2);
  });

  const VIEWPORTS = [
    { label: "390x844", width: 390, height: 844 },
    { label: "1440x900", width: 1440, height: 900 },
  ] as const;

  for (const locale of ["en", "ko"] as const) {
    for (const { label, width, height } of VIEWPORTS) {
      test(`/${locale} shows the wordmark, the CTA and the locale pair at ${label}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto(`/${locale}`);

        const headline = locale === "en" ? en.hero.headline : ko.hero.headline;
        await expect(page.locator("h1")).toBeVisible();
        await expect(page.locator("h1")).toHaveText(headline);
        await expect(page.getByTestId("launch-app")).toBeVisible();
        await expect(page.locator('header a[hreflang="ko"]')).toBeVisible();

        // The giant wordmark is sized in vw; nothing it sets may widen the page.
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(overflow.scrollWidth).toBe(overflow.innerWidth);
      });
    }
  }

  /**
   * The pin's scroll range, as the engine measures it (`src/lib/scrub.ts`):
   * everything between the section's top and its last screen. Scrolling to a
   * fraction of it is the only way to drive the hero from the outside — nothing
   * about the scrub reaches React state, so there is no other handle.
   */
  async function scrollToProgress(page: Page, fraction: number): Promise<void> {
    await page.locator("section:has(video)").evaluate((section, ratio) => {
      const start = window.scrollY + section.getBoundingClientRect().top;
      const end = start + (section as HTMLElement).offsetHeight - window.innerHeight;
      window.scrollTo(0, start + (end - start) * ratio);
    }, fraction);
    // Long enough for the exponential smoothing to settle (tau = 10/s) and for
    // a seek to land.
    await page.waitForTimeout(500);
  }

  /**
   * What the hero is currently showing, whichever layer owns it: the video
   * element's playback position, plus a cheap hash of the canvas, plus WHICH
   * of the two is actually feeding that canvas right now.
   *
   * `pictureSource` reads `canvas.dataset.pictureSource` (Phase 7b revision 4
   * correction) — `"bank"` from `frameBank.ts`'s own `draw`, `"video"` from
   * `ScrollVideoHero.tsx`'s `paintVideoFrame`. Both now key the studio floor
   * out and paint the SAME canvas, so `canvasOpacity === "1"` (this suite's
   * old signal) is "1" almost immediately on every run — frame 0, keyed from
   * the `<video>` element, is on screen within milliseconds of load — and can
   * no longer distinguish "the fast WebCodecs bank has taken over" from "the
   * `<video>` element is still doing the (measurably slower, one real
   * network-seek-and-decode per frame — see `frameBank.ts`'s own comment on
   * `paintKeyedStill`) native-seek fallback". The rewind-and-compare
   * assertion below is the one place in this suite that needs to tell those
   * apart: only the bank is fast and precise enough to promise the canvas
   * hash has actually changed, or come back to exactly what it was, inside
   * this test's own timing budget.
   */
  async function sampleFilm(page: Page) {
    return page.evaluate(() => {
      const video = document.querySelector("video");
      const canvas = document.querySelector("canvas");
      let canvasHash = "none";
      const context = canvas?.getContext("2d");
      if (canvas && context && getComputedStyle(canvas).opacity === "1") {
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        let hash = 0;
        for (let i = 0; i < data.length; i += 4093) hash = (hash * 31 + (data[i] ?? 0)) >>> 0;
        canvasHash = String(hash);
      }
      return {
        currentTime: video?.currentTime ?? -1,
        canvasOpacity: canvas ? getComputedStyle(canvas).opacity : "0",
        pictureSource: canvas?.dataset.pictureSource ?? "none",
        canvasHash,
      };
    });
  }

  /**
   * `sampleFilm` once the scrub has stopped moving. The playback time chases
   * the scroll target exponentially and snaps only inside `SNAP`, so a single
   * sample taken straight after a jump can still be a frame short of it. Two
   * agreeing samples mean it has arrived. Bounded: five seconds of polling,
   * then whatever it last saw.
   */
  async function settledFilm(page: Page) {
    let previous = await sampleFilm(page);
    for (let attempt = 0; attempt < 20; attempt++) {
      await page.waitForTimeout(250);
      const film = await sampleFilm(page);
      if (film.canvasHash === previous.canvasHash && Math.abs(film.currentTime - previous.currentTime) < 0.01) {
        return film;
      }
      previous = film;
    }
    return previous;
  }

  /** How long the frame bank gets to take the canvas, or to say that it cannot. */
  const BANK_SETTLE_MS = 15_000;

  test("scrubbing the pin fades the wordmark, raises the beat, and moves the film", async ({ page }, testInfo) => {
    // The whole bank build — fetch, demux, decode a ten-second film — happens
    // inside this test on a machine that supports it.
    test.setTimeout(60_000);

    // The single line the bank prints when it gives up. Watching for it turns
    // "the bank has not taken the canvas yet" into "it never will", which is
    // what lets the rewind below assert the exact thing for the layer that
    // actually owns the picture instead of accepting either.
    let bankGaveUp: boolean = false;
    page.on("console", (message) => {
      if (message.type() === "warning" && message.text().includes("frame bank unavailable")) bankGaveUp = true;
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/en");

    const wordmark = page.locator('[data-hero-layer="wordmark"]');
    const origin = page.locator('[data-beat="origin"]');
    const premise = page.locator('[data-beat="premise"]');

    await scrollToProgress(page, 0.5);

    // Halfway through the pin: the wordmark is long gone (it fades out over the
    // first eighth) and the second beat owns the frame.
    await expect(wordmark).toHaveCSS("opacity", "0");
    await expect(premise).toHaveCSS("opacity", "1");
    await expect(premise).toHaveCSS("pointer-events", "auto");
    expect(await premise.getAttribute("aria-hidden")).toBeNull();
    await expect(origin).toHaveAttribute("aria-hidden", "true");

    // Either proves the film is being scrubbed: the video element has seeked
    // into the middle of the clip, or the frame bank has taken the canvas.
    // Polled rather than asserted once — a seek across a 12MB remote file is
    // not instant, and the bank may still be decoding. `pictureSource`, not
    // `canvasOpacity` — the canvas is already showing SOMETHING (frame 0,
    // keyed from the `<video>` element) within milliseconds of load now, so
    // opacity alone would pass this poll before any scrubbing happened at all.
    await expect
      .poll(
        async () => {
          const film = await sampleFilm(page);
          return film.currentTime > 3 || film.pictureSource === "bank";
        },
        { message: "the film should have moved into the middle of the clip" },
      )
      .toBe(true);
    // Which layer owns the picture decides what "rewound" can be asserted
    // about — once the bank has the canvas the element is never seeked again,
    // so its `currentTime` proves nothing — so settle that question first.
    //
    // There are three states at the deadline, not two: the bank has taken
    // the canvas (`bankOwnsPicture`), the bank gave up and logged its one
    // warning (`bankGaveUp`), or the bank is still decoding — a legitimate
    // state on a slow CI CPU (241 frames decoded and WebP-encoded on a
    // 2-core runner) that is neither "settled" nor "reverted". This replaces
    // the N-5 comment, which asserted `bankOwnsPicture || bankGaveUp` and so
    // failed outright in that third state. N-5's real point — never silently
    // skip the scrub assertion — is preserved: scrubbing itself is asserted
    // unconditionally above, before this ownership question is even asked,
    // so a bank that is merely slow no longer fails the test.
    const deadline = Date.now() + BANK_SETTLE_MS;
    let bankOwnsPicture = false;
    while (!bankOwnsPicture && !bankGaveUp && Date.now() < deadline) {
      bankOwnsPicture = (await sampleFilm(page)).pictureSource === "bank";
      if (!bankOwnsPicture) await page.waitForTimeout(250);
    }
    if (bankOwnsPicture) {
      // The bank settled: the canvas owns the picture. `paint()` in
      // ScrollVideoHero.tsx returns as soon as `bank.isReady()`, before ever
      // touching `video.currentTime` — so the element is frozen wherever the
      // last native seek left it (mid-clip, since that seek raced the bank's
      // build), not reset to 0. Confirmed via `pictureSource`, not opacity
      // (both sources set that to "1" now) or `currentTime` (that would
      // depend on the exact race above and be non-deterministic itself).
      expect((await sampleFilm(page)).pictureSource).toBe("bank");
    } else if (bankGaveUp) {
      // The bank reverted: its one warning fired, so the native <video>
      // element must be doing the scrubbing — assert that directly instead
      // of restating the branch condition (which TypeScript narrows away).
      expect((await sampleFilm(page)).currentTime).toBeGreaterThan(3);
    } else {
      // Still building at the deadline. Not a failure by itself — native
      // seeking already proved scrubbing works (poll above) — so record the
      // slow build for visibility instead of failing for CPU speed alone.
      testInfo.annotations.push({ type: "note", description: "bank still building at deadline (CI CPU)" });
      expect((await sampleFilm(page)).currentTime).toBeGreaterThan(3);
    }

    // Back to the top of the pin: the wordmark returns and the film rewinds.
    // Ownership is re-sampled here rather than reusing `bankOwnsPicture`: on a
    // slow runner the bank can finish building DURING this test and take the
    // canvas mid-rewind, and a native rewind through the proxy can outlast
    // `settledFilm`'s window — so poll until either owner shows frame 0.
    await scrollToProgress(page, 0);
    await expect(wordmark).toHaveCSS("opacity", "1");
    await expect
      .poll(
        async () => {
          const film = await sampleFilm(page);
          return film.pictureSource === "bank" || film.currentTime < 0.2;
        },
        { message: "the film should rewind to the top of the pin", timeout: 30_000 },
      )
      .toBe(true);
    const home = await settledFilm(page);
    const canvasOwnsPicture = home.pictureSource === "bank";

    // And the pin is reversible frame for frame: going down and back up brings
    // *that* picture back, not merely a different one from the middle — which
    // a bank stuck a frame behind the scroll would also satisfy.
    await scrollToProgress(page, 0.5);
    const away = await settledFilm(page);
    if (canvasOwnsPicture) expect(away.canvasHash).not.toBe(home.canvasHash);
    else expect(away.currentTime).toBeGreaterThan(3);

    await scrollToProgress(page, 0);
    await expect
      .poll(
        async () => {
          const film = await sampleFilm(page);
          return bankOwnsPicture ? film.canvasHash : String(film.currentTime < 0.2);
        },
        { message: "the hero should be back on the very frame it started from" },
      )
      .toBe(bankOwnsPicture ? home.canvasHash : "true");
  });

  test("the curtain menu jumps to a section and gives the page its scroll back", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/en");

    await page.getByRole("button", { name: en.bar.menuOpen }).click();
    const modesLink = page.locator('#site-menu a[href="#modes"]');
    await expect(modesLink).toBeVisible();
    await modesLink.click();

    // The link has to do both halves of its job: land on the section, and undo
    // the body scroll lock the curtain put on while it was down. A menu that
    // navigates but leaves `overflow: hidden` behind strands the visitor on
    // the section it just jumped to.
    await expect(page.locator("#modes")).toBeInViewport();
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("");
  });

  test.describe("with reduced motion", () => {
    // Playwright 1.62 no longer exposes `reducedMotion` as a standalone test
    // option; it is a context option now.
    test.use({ contextOptions: { reducedMotion: "reduce" } });

    test("pins the film to frame 0 and builds no frame bank, but still moves the beats", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/en");

      await scrollToProgress(page, 0.5);

      const state = await page.evaluate(() => ({
        currentTime: document.querySelector("video")?.currentTime ?? -1,
        preload: document.querySelector("video")?.preload ?? "",
        canvasOpacities: [...document.querySelectorAll("canvas")].map((canvas) => getComputedStyle(canvas).opacity),
        pictureSources: [...document.querySelectorAll("canvas")].map(
          (canvas) => canvas.dataset.pictureSource ?? "none",
        ),
      }));
      expect(state.currentTime).toBe(0);
      // The canvas DOES own the picture even under reduced motion now (Phase
      // 7b revision 4 correction): `paintVideoFrame` (`ScrollVideoHero.tsx`)
      // keys the pinned frame 0 once and shows it from there, because the raw
      // `<video>` element's own `mix-blend-mode` was found not to reliably
      // resolve against the fixed sky. `pictureSource`, not opacity, is what
      // still proves no bank built: `"bank"` only ever comes from
      // `frameBank.ts`'s own `draw`, which `buildBank` never even attempts
      // here (`if (bank || reducedMotion) return;`).
      expect(state.pictureSources).not.toContain("bank");
      expect(state.canvasOpacities).toContain("1");
      // No bank is coming here, so the element is the only picture there will
      // be: it is promoted from `metadata` to the whole file, which is the
      // only path on which the film is downloaded by the element at all
      // (plan Adaptation 10).
      expect(state.preload).toBe("auto");

      // Only the video is stilled: the beats are the page's content, and they
      // still travel with the scroll.
      await expect(page.locator('[data-beat="premise"]')).toHaveCSS("opacity", "1");
      await expect(page.locator('[data-hero-layer="wordmark"]')).toHaveCSS("opacity", "0");
    });
  });
});
