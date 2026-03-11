import { chromium, Browser, BrowserContext, Page } from "playwright";
import * as fs from "fs";
import * as path from "path";

const SESSION_FILE = path.join(
  process.env.HOME || "~",
  ".config",
  "mcp-southwest",
  "session.json"
);

let browser: Browser | null = null;
let context: BrowserContext | null = null;

export async function getBrowser(): Promise<Browser> {
  if (!browser) {
    browser = await chromium.launch({
      headless: process.env.SW_HEADLESS !== "false",
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });
  }
  return browser;
}

export async function getContext(): Promise<BrowserContext> {
  if (!context) {
    const b = await getBrowser();

    // Restore saved session if it exists
    if (fs.existsSync(SESSION_FILE)) {
      try {
        const storageState = JSON.parse(fs.readFileSync(SESSION_FILE, "utf-8"));
        context = await b.newContext({
          storageState,
          userAgent:
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          viewport: { width: 1280, height: 800 },
        });
      } catch {
        context = await b.newContext({
          userAgent:
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          viewport: { width: 1280, height: 800 },
        });
      }
    } else {
      context = await b.newContext({
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        viewport: { width: 1280, height: 800 },
      });
    }
  }
  return context;
}

export async function getPage(): Promise<Page> {
  const ctx = await getContext();
  const pages = ctx.pages();
  if (pages.length > 0) {
    return pages[0];
  }
  return ctx.newPage();
}

export async function saveSession(): Promise<void> {
  if (!context) return;
  const dir = path.dirname(SESSION_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const storageState = await context.storageState();
  fs.writeFileSync(SESSION_FILE, JSON.stringify(storageState, null, 2));
}

export async function closeBrowser(): Promise<void> {
  if (context) {
    await saveSession();
    await context.close();
    context = null;
  }
  if (browser) {
    await browser.close();
    browser = null;
  }
}

export async function ensureLoggedIn(page: Page): Promise<boolean> {
  // Check if we're already logged in by looking for account indicators
  await page.goto("https://www.southwest.com/", { waitUntil: "networkidle" });

  const loggedIn = await page
    .locator('[data-qa="header-account-button"]')
    .isVisible()
    .catch(() => false);

  if (!loggedIn) {
    const username = process.env.SW_USERNAME;
    const password = process.env.SW_PASSWORD;

    if (!username || !password) {
      return false;
    }

    await login(page, username, password);
    return true;
  }

  return true;
}

export async function login(
  page: Page,
  username: string,
  password: string
): Promise<void> {
  await page.goto("https://www.southwest.com/account/login", {
    waitUntil: "networkidle",
  });

  await page.fill('[name="userNameOrAccountNumber"]', username);
  await page.fill('[name="password"]', password);
  await page.click('[data-qa="login-btn"]');
  await page.waitForNavigation({ waitUntil: "networkidle" }).catch(() => {});

  await saveSession();
}
