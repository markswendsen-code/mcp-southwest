import { z } from "zod";
import { getPage } from "../browser.js";
import * as fs from "fs";
import * as path from "path";

export const getBoardingPassSchema = z.object({
  confirmationNumber: z
    .string()
    .describe("6-character booking confirmation number"),
  firstName: z.string().describe("Passenger first name"),
  lastName: z.string().describe("Passenger last name"),
  savePath: z
    .string()
    .optional()
    .describe(
      "Local file path to save boarding pass as PDF (optional, e.g. ~/boarding-pass.pdf)"
    ),
});

export type GetBoardingPassInput = z.infer<typeof getBoardingPassSchema>;

export async function getBoardingPass(input: GetBoardingPassInput) {
  const page = await getPage();

  // Navigate to check-in / boarding pass page
  await page.goto("https://www.southwest.com/air/check-in/index.html", {
    waitUntil: "networkidle",
  });

  await page.fill(
    '[data-qa="confirmation-number"], [name="confirmationNumber"]',
    input.confirmationNumber.toUpperCase()
  );
  await page.fill('[data-qa="first-name"], [name="firstName"]', input.firstName);
  await page.fill('[data-qa="last-name"], [name="lastName"]', input.lastName);

  await page.click('[data-qa="check-in-submit"], [data-qa="search-button"]');
  await page.waitForNavigation({ waitUntil: "networkidle" }).catch(() => {});

  // Check if already checked in — look for boarding pass
  const hasBoardingPass = await page
    .locator('[data-qa="boarding-pass"], .boarding-pass, [class*="boarding-pass"]')
    .isVisible()
    .catch(() => false);

  if (!hasBoardingPass) {
    // Try clicking "View Boarding Pass" link
    const viewBpButton = page.locator(
      '[data-qa="view-boarding-pass"], a[href*="boarding-pass"]'
    );
    if (await viewBpButton.isVisible().catch(() => false)) {
      await viewBpButton.click();
      await page.waitForNavigation({ waitUntil: "networkidle" }).catch(() => {});
    }
  }

  // Extract boarding pass data
  const boardingPassData = await page.evaluate(() => {
    const bp = document.querySelector(
      '[data-qa="boarding-pass"], .boarding-pass'
    );
    if (!bp) {
      // Try to get whatever info is on the page
      return {
        boardingGroup: document.querySelector('[data-qa="boarding-group"], .boarding-group')?.textContent?.trim() || "",
        boardingPosition: document.querySelector('[data-qa="boarding-position"], .boarding-position')?.textContent?.trim() || "",
        passengerName: document.querySelector('[data-qa="passenger-name"], .passenger-name')?.textContent?.trim() || "",
        flightNumber: document.querySelector('[data-qa="flight-number"], .flight-number')?.textContent?.trim() || "",
        departureDate: document.querySelector('[data-qa="departure-date"], .departure-date')?.textContent?.trim() || "",
        departureTime: document.querySelector('[data-qa="departure-time"], .departure-time')?.textContent?.trim() || "",
        origin: document.querySelector('[data-qa="origin"], .origin-airport')?.textContent?.trim() || "",
        destination: document.querySelector('[data-qa="destination"], .destination-airport')?.textContent?.trim() || "",
        gate: document.querySelector('[data-qa="gate"], .departure-gate')?.textContent?.trim() || "",
        securityCode: document.querySelector('[data-qa="security-code"], .security-code')?.textContent?.trim() || "",
      };
    }

    return {
      boardingGroup: bp.querySelector('[data-qa="boarding-group"], .boarding-group')?.textContent?.trim() || "",
      boardingPosition: bp.querySelector('[data-qa="boarding-position"], .boarding-position')?.textContent?.trim() || "",
      passengerName: bp.querySelector('[data-qa="passenger-name"], .passenger-name')?.textContent?.trim() || "",
      flightNumber: bp.querySelector('[data-qa="flight-number"], .flight-number')?.textContent?.trim() || "",
      departureDate: bp.querySelector('[data-qa="departure-date"], .departure-date')?.textContent?.trim() || "",
      departureTime: bp.querySelector('[data-qa="departure-time"], .departure-time')?.textContent?.trim() || "",
      origin: bp.querySelector('[data-qa="origin"], .origin-airport')?.textContent?.trim() || "",
      destination: bp.querySelector('[data-qa="destination"], .destination-airport')?.textContent?.trim() || "",
      gate: bp.querySelector('[data-qa="gate"], .departure-gate')?.textContent?.trim() || "",
      securityCode: bp.querySelector('[data-qa="security-code"], .security-code')?.textContent?.trim() || "",
    };
  });

  let savedTo: string | null = null;

  // Save PDF if requested
  if (input.savePath) {
    try {
      const expandedPath = input.savePath.replace("~", process.env.HOME || "");
      const dir = path.dirname(expandedPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      await page.pdf({ path: expandedPath, format: "A4", printBackground: true });
      savedTo = expandedPath;
    } catch {
      // PDF save failed, continue without it
    }
  }

  const boardingSequence = boardingPassData.boardingGroup && boardingPassData.boardingPosition
    ? `${boardingPassData.boardingGroup}${boardingPassData.boardingPosition}`
    : null;

  return {
    success: true,
    confirmationNumber: input.confirmationNumber.toUpperCase(),
    ...boardingPassData,
    boardingSequence,
    savedTo,
    message: boardingSequence
      ? `Boarding pass retrieved. You are in boarding group ${boardingPassData.boardingGroup}, position ${boardingPassData.boardingPosition}.`
      : "Boarding pass page loaded. You may need to check in first.",
    boardingNote:
      "Southwest uses open seating. Board when your group is called and choose any available seat. Group A boards first (A1-A60), then B (B1-B60), then C (C1-C60).",
  };
}
