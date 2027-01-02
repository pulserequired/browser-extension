// The part of the Playwright API that live.mjs uses, for Firefox. Playwright cannot install an extension in
// Firefox or open its pages, so Selenium starts Firefox and WebDriver BiDi drives the pages.
import { writeFileSync } from "node:fs";
import { build } from "esbuild";
import { Builder } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";

const UUID = "5b0f8a52-3c1e-4d7b-9a34-70f1d2c6e815";
const BASE = `moz-extension://${UUID}/`;
const VIEWPORT = { width: 1300, height: 900 };
const TIMEOUT_MS = 15_000;
const POLL_MS = 100;
const SHOWN_CHARS = 300; // of a command that fails
const COLOR_SCHEME = { dark: 0, light: 1 }; // the values of the Firefox preference
const OFF_SCREEN_X = -3000;
// Firefox logs this when a page closes during a read of the storage. No code of the extension runs after it.
const PAGE_CLOSED = "Promise resolved after context unloaded";
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// Testing Library finds elements by role, text and label, as a user does.
const QUERIES = (
  await build({
    stdin: { contents: 'export * from "@testing-library/dom";', resolveDir: import.meta.dirname },
    bundle: true,
    format: "iife",
    globalName: "testingLibrary",
    define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
    write: false,
  })
).outputFiles[0].text;

// Runs in the page. It also looks in open shadow roots, where the panel of the extension is.
function find(steps) {
  const queries = window.testingLibrary;
  const roots = [document.documentElement];
  for (let at = 0; at < roots.length; at++)
    for (const node of roots[at].querySelectorAll("*")) if (node.shadowRoot) roots.push(node.shadowRoot);
  let found;
  for (const { by, value, name, exact } of steps) {
    const containers = found ?? roots;
    const matcher = (text) => {
      if (text === undefined) return undefined;
      if (typeof text === "string") return exact ? text : new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      return new RegExp(text.source, text.flags);
    };
    const query = {
      css: (root) => [...root.querySelectorAll(value)],
      role: (root) => queries.queryAllByRole(root, value, { name: matcher(name) }),
      text: (root) => queries.queryAllByText(root, matcher(value)),
      label: (root) => queries.queryAllByLabelText(root, matcher(value)),
      testid: (root) => queries.queryAllByTestId(root, value),
    }[by];
    found = [...new Set(containers.flatMap(query))];
  }
  return found;
}

// Runs the init script in an extension page, then the scripts of the page again. The CSP of the page permits
// no eval, so the init script is part of the function.
const runAgain = (init) => `async () => {
  ${init};
  for (const old of document.querySelectorAll("script[src]")) {
    const script = document.createElement("script");
    await new Promise((done) => {
      script.onload = done;
      script.src = old.src;
      old.replaceWith(script);
    });
  }
}`;

const plain = (value) => (value instanceof RegExp ? { source: value.source, flags: value.flags } : value);

export async function openFirefox({ addonPath, geckoId }) {
  const options = new firefox.Options()
    .addArguments(`-width=${VIEWPORT.width}`, `-height=${VIEWPORT.height}`)
    .setPreference("extensions.webextensions.uuids", JSON.stringify({ [geckoId]: UUID }))
    .setPreference("intl.locale.requested", "en-US")
    .setPreference("intl.accept_languages", "en-US, en")
    .setPreference("media.autoplay.default", 0)
    .setPreference("media.autoplay.blocking_policy", 0)
    .setPreference("media.volume_scale", "0.0")
    .setPreference("widget.windows.window_occlusion_tracking.enabled", false)
    .enableBidi();
  const service = new firefox.ServiceBuilder().addArguments("--allow-system-access");
  const driver = await new Builder().forBrowser("firefox").setFirefoxOptions(options).setFirefoxService(service).build();
  const bidi = await driver.getBidi();

  async function command(method, params) {
    const reply = await bidi.send({ method, params }).catch((error) => {
      throw new Error(`${method} ${JSON.stringify(params).slice(0, SHOWN_CHARS)}: ${error.message}`);
    });
    if (reply.type === "error") throw new Error(`${method}: ${reply.error}: ${reply.message}`);
    return reply.result;
  }

  async function run(context, functionDeclaration, args = [], extra = {}) {
    const reply = await command("script.callFunction", { functionDeclaration, arguments: args, target: { context }, awaitPromise: true, ...extra });
    if (reply.type === "exception") throw new Error(reply.exceptionDetails.text);
    return reply.result;
  }

  // Runs in the window of Firefox itself, which has the powers of the browser.
  async function inBrowser(script, ...args) {
    await driver.setContext(firefox.Context.CHROME);
    try {
      return await driver.executeScript(script, ...args);
    } finally {
      await driver.setContext(firefox.Context.CONTENT);
    }
  }

  // The driver has one current window, so only one page at a time can move its window.
  let helper;
  let moved = Promise.resolve();
  const moveAway = (context) =>
    (moved = moved.then(async () => {
      await driver.switchTo().window(context);
      await driver.manage().window().setRect({ x: OFF_SCREEN_X, y: 0, ...VIEWPORT });
      if (helper) await driver.switchTo().window(helper.context); // it stays open, and a page does not
    }));

  const text = (value) => ({ type: "string", value });
  const parse = (result) => (result.type === "string" ? JSON.parse(result.value).value : undefined);

  const evaluate = async (context, fn, arg, element) =>
    parse(
      await run(
        context,
        `async (element, json) => { const { arg } = JSON.parse(json); const value = await (${fn})(...(element ? [element, arg] : [arg])); return JSON.stringify({ value }); }`,
        [element ?? { type: "null" }, text(JSON.stringify({ arg }))],
      ),
    );

  async function nodes(context, steps) {
    await run(context, `() => { if (!window.testingLibrary) { ${QUERIES}; window.testingLibrary = testingLibrary; } }`);
    const result = await run(context, `(json) => (${find})(JSON.parse(json))`, [text(JSON.stringify(steps))], {
      serializationOptions: { maxDomDepth: 0, maxObjectDepth: 1 },
      resultOwnership: "none",
    });
    return (result.value ?? []).map(({ sharedId }) => ({ sharedId }));
  }

  function locator(page, resolve) {
    const step = (next) => locator(page, async () => nodes(page.context, [...resolve.steps, next]));
    const first = async () => (await resolve())[0];
    const on = async (fn, arg) => {
      const element = await first();
      return element && evaluate(page.context, fn, arg, element);
    };
    async function wait(what, ready = () => true, timeout = page.timeout) {
      for (const end = Date.now() + timeout; ; await pause(POLL_MS)) {
        const element = await first().catch(() => undefined);
        if (element && (await evaluate(page.context, ready, undefined, element).catch(() => false))) return element;
        if (Date.now() > end) throw new Error(`Not ${what} in ${timeout} ms: ${JSON.stringify(resolve.steps)}`);
      }
    }
    const usable = (node) => node.checkVisibility({ visibilityProperty: true }) && !node.disabled;
    async function click({ timeout } = {}) {
      const element = await wait("clickable", usable, timeout);
      await evaluate(page.context, (node) => node.scrollIntoView({ block: "center", inline: "center" }), undefined, element);
      await command("input.performActions", {
        context: page.context,
        actions: [
          {
            type: "pointer",
            id: "mouse",
            actions: [
              { type: "pointerMove", x: 0, y: 0, origin: { type: "element", element } },
              { type: "pointerDown", button: 0 },
              { type: "pointerUp", button: 0 },
            ],
          },
        ],
      });
    }
    const setChecked = async (checked) => {
      await wait("present", () => true);
      if ((await on((node) => node.checked)) !== checked) await click();
    };
    return {
      step,
      first: () => {
        const only = async () => (await resolve()).slice(0, 1);
        only.steps = resolve.steps;
        return locator(page, only);
      },
      click,
      setChecked,
      check: () => setChecked(true),
      async fill(value) {
        const element = await wait("editable", usable);
        await evaluate(
          page.context,
          (node, value) => {
            node.value = value;
            for (const type of ["input", "change"]) node.dispatchEvent(new Event(type, { bubbles: true }));
          },
          value,
          element,
        );
      },
      waitFor: async () => void (await wait("visible", (node) => node.checkVisibility({ visibilityProperty: true }))),
      isVisible: async () => Boolean(await on((node) => node.checkVisibility({ visibilityProperty: true }))),
      isDisabled: async () => (await wait("present"), on((node) => node.disabled)),
      count: async () => (await resolve()).length,
      textContent: async () => (await wait("present"), on((node) => node.textContent)),
      getAttribute: async (name) => (await wait("present"), on((node, name) => node.getAttribute(name), name)),
      inputValue: async () => (await wait("present"), on((node) => node.value)),
      evaluate: (fn, arg) => on(fn, arg),
    };
  }

  const byStep = (page, step) => {
    const resolve = () => nodes(page.context, [step]);
    resolve.steps = [step];
    return locator(page, resolve);
  };

  const pages = new Map();

  function pageOf(context) {
    if (pages.has(context)) return pages.get(context);
    let init;
    const page = {
      context,
      address: "about:blank",
      timeout: TIMEOUT_MS,
      url: () => page.address,
      setDefaultTimeout: (ms) => (page.timeout = ms),
      async goto(url) {
        await command("browsingContext.navigate", { context, url, wait: "complete" });
        if (init && url.startsWith(BASE)) await evaluate(context, runAgain(init));
      },
      reload: () => command("browsingContext.reload", { context, wait: "complete" }),
      async close() {
        pages.delete(context);
        await command("browsingContext.close", { context });
      },
      evaluate: (fn, arg) => evaluate(context, fn, arg),
      async evaluateHandle(fn) {
        const { sharedId } = await run(context, String(fn), [], { serializationOptions: { maxDomDepth: 0 } });
        const handle = async () => [{ sharedId }];
        handle.steps = [];
        return locator(page, handle);
      },
      // Firefox runs no preload script on an extension page, so goto runs it and then the page's scripts again.
      addInitScript: (fn, arg) => void (init = `(${fn})(${JSON.stringify(arg)})`),
      waitForTimeout: pause,
      async waitForURL(match) {
        for (const end = Date.now() + page.timeout; !match(new URL((await page.evaluate(() => location.href)) ?? "about:blank")); await pause(POLL_MS))
          if (Date.now() > end) throw new Error(`The address stayed the same for ${page.timeout} ms`);
      },
      // browsingContext.setViewport of BiDi gets no answer here, so this sizes the part of the window that shows the page.
      async setViewportSize({ width, height }) {
        await driver.switchTo().window(context);
        await inBrowser(
          (width, height) => {
            const { style } = gBrowser.selectedBrowser;
            for (const name of ["min-width", "max-width", "width"]) style.setProperty(name, `${width}px`);
            for (const name of ["min-height", "max-height", "height"]) style.setProperty(name, `${height}px`);
          },
          width,
          height,
        );
        await evaluate(
          context,
          async (width) => {
            while (innerWidth !== width) await new Promise(requestAnimationFrame);
          },
          width,
        );
      },
      async emulateMedia({ colorScheme }) {
        await inBrowser((value) => Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", value), COLOR_SCHEME[colorScheme]);
      },
      async screenshot({ path }) {
        const { data } = await command("browsingContext.captureScreenshot", { context });
        writeFileSync(path, data, "base64");
      },
      locator: (value) => byStep(page, { by: "css", value }),
      getByRole: (value, { name, exact } = {}) => byStep(page, { by: "role", value, name: plain(name), exact }),
      getByText: (value) => byStep(page, { by: "text", value: plain(value) }),
      getByLabel: (value, { exact } = {}) => byStep(page, { by: "label", value: plain(value), exact }),
      getByTestId: (value) => byStep(page, { by: "testid", value }),
    };
    pages.set(context, page);
    return page;
  }

  // A window of its own for each page, because Firefox slows the timers of a tab that does not show.
  async function newPage() {
    const { context } = await command("browsingContext.create", { type: "window" });
    await moveAway(context);
    const page = pageOf(context);
    await page.goto("about:blank"); // a new window starts on a page of Firefox itself, which takes no viewport
    return page;
  }

  try {
    await moveAway(await driver.getWindowHandle());
    await driver.installAddon(addonPath, true);
    // A window that opens before the first-run tab can take its place, so this waits for that tab.
    const opened = async () => (await command("browsingContext.getTree", { maxDepth: 0 })).contexts.some(({ url }) => url === `${BASE}welcome.html`);
    for (const end = Date.now() + TIMEOUT_MS; !(await opened()); await pause(POLL_MS))
      if (Date.now() > end) throw new Error(`No first-run tab in ${TIMEOUT_MS} ms`);

    // An extension page that stays open. From it, a test reaches the storage and the background script.
    helper = await newPage();
    pages.delete(helper.context);
    await helper.goto(`${BASE}welcome.html`);
  } catch (error) {
    await driver.quit(); // or Firefox stays open after the test stops
    throw error;
  }

  return {
    context: {
      newPage,
      async pages() {
        const { contexts } = await command("browsingContext.getTree", { maxDepth: 0 });
        return contexts
          .filter(({ context }) => context !== helper.context)
          .map(({ context, url }) => Object.assign(pageOf(context), { address: url }));
      },
      on: () => {},
      async errors() {
        await driver.switchTo().window(helper.context);
        return inBrowser(
          (base, pageClosed) =>
            Services.console
              .getMessageArray()
              .filter((entry) => entry instanceof Ci.nsIScriptError && entry.flags === Ci.nsIScriptError.errorFlag && `${entry.sourceName} ${entry.errorMessage}`.includes(base) && !entry.errorMessage.includes(pageClosed))
              .map((entry) => `${entry.errorMessage} (${entry.sourceName}:${entry.lineNumber})`),
          BASE,
          PAGE_CLOSED,
        );
      },
      close: () => driver.quit(),
    },
    worker: {
      url: () => `${BASE}background.js`,
      on: () => {},
      // In the code of the test, globalThis, chrome and fetch are those of the background script.
      evaluate: (fn, arg) =>
        helper.evaluate(
          `async (arg) => { const page = await browser.runtime.getBackgroundPage(); return ((globalThis, chrome, fetch) => (${fn})(arg))(page, page.chrome, page.fetch); }`,
          arg,
        ),
    },
  };
}
