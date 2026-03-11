import { z } from "zod";
import { getPage, ensureLoggedIn, login } from "../browser.js";

export const getRapidRewardsSchema = z.object({
  username: z
    .string()
    .optional()
    .describe(
      "Rapid Rewards account number or username (uses SW_USERNAME env var if not provided)"
    ),
  password: z
    .string()
    .optional()
    .describe(
      "Account password (uses SW_PASSWORD env var if not provided)"
    ),
});

export type GetRapidRewardsInput = z.infer<typeof getRapidRewardsSchema>;

export async function getRapidRewards(input: GetRapidRewardsInput) {
  const page = await getPage();

  const username = input.username || process.env.SW_USERNAME;
  const password = input.password || process.env.SW_PASSWORD;

  if (!username || !password) {
    return {
      success: false,
      message:
        "Login credentials required. Set SW_USERNAME and SW_PASSWORD environment variables, or provide username and password.",
    };
  }

  // Log in if needed
  const alreadyLoggedIn = await ensureLoggedIn(page);
  if (!alreadyLoggedIn) {
    await login(page, username, password);
  }

  // Navigate to account overview / Rapid Rewards page
  await page.goto("https://www.southwest.com/account/rapid-rewards", {
    waitUntil: "networkidle",
  });

  // Also try the account overview page
  const pointsVisible = await page
    .locator('[data-qa="rapid-rewards-points"], .rapid-rewards-points, [class*="points-balance"]')
    .isVisible()
    .catch(() => false);

  if (!pointsVisible) {
    await page.goto("https://www.southwest.com/account/index.html", {
      waitUntil: "networkidle",
    });
  }

  const accountData = await page.evaluate(() => {
    const points =
      document.querySelector(
        '[data-qa="rapid-rewards-points"], .rapid-rewards-points, .points-balance, [class*="points"]'
      )?.textContent?.trim() || "";
    const tierStatus =
      document.querySelector(
        '[data-qa="tier-status"], .tier-status, [class*="tier"]'
      )?.textContent?.trim() || "";
    const tierPoints =
      document.querySelector(
        '[data-qa="tier-qualifying-points"], [class*="tier-points"]'
      )?.textContent?.trim() || "";
    const accountNumber =
      document.querySelector(
        '[data-qa="account-number"], .account-number, [class*="account-number"]'
      )?.textContent?.trim() || "";
    const memberSince =
      document.querySelector(
        '[data-qa="member-since"], .member-since'
      )?.textContent?.trim() || "";
    const pointsExpiring =
      document.querySelector(
        '[data-qa="points-expiring"], .points-expiring'
      )?.textContent?.trim() || null;

    // Extract companion pass info if present
    const companionPassStatus =
      document.querySelector(
        '[data-qa="companion-pass"], .companion-pass-status'
      )?.textContent?.trim() || null;
    const companionPassProgress =
      document.querySelector(
        '[data-qa="companion-pass-progress"], .companion-points-needed'
      )?.textContent?.trim() || null;

    return {
      points,
      tierStatus,
      tierPoints,
      accountNumber,
      memberSince,
      pointsExpiring,
      companionPassStatus,
      companionPassProgress,
    };
  });

  return {
    success: true,
    ...accountData,
    tierInfo: {
      A_List: "25,000 tier qualifying points/year — priority boarding, same-day standby, bonus points",
      "A-List Preferred": "70,000 tier qualifying points/year — A-List benefits + complimentary premium drink, Wi-Fi",
      "Companion Pass": "135,000 qualifying points in one calendar year — designate any one person to fly free",
    },
  };
}
