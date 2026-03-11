import { z } from "zod";
import { getPage } from "../browser.js";

export const checkInSchema = z.object({
  confirmationNumber: z
    .string()
    .describe("6-character booking confirmation number"),
  firstName: z.string().describe("Passenger first name"),
  lastName: z.string().describe("Passenger last name"),
});

export type CheckInInput = z.infer<typeof checkInSchema>;

export async function checkIn(input: CheckInInput) {
  const page = await getPage();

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

  // Check for error messages
  const hasError = await page
    .locator('[data-qa="error-message"], .error-message, .alert-error')
    .isVisible()
    .catch(() => false);

  if (hasError) {
    const errorText = await page
      .locator('[data-qa="error-message"], .error-message, .alert-error')
      .textContent()
      .catch(() => null);

    // Common error: check-in window not open
    const isTooEarly = errorText?.toLowerCase().includes("24 hours") ||
      errorText?.toLowerCase().includes("too early");
    const isTooLate = errorText?.toLowerCase().includes("closed") ||
      errorText?.toLowerCase().includes("departed");

    return {
      success: false,
      message: errorText?.trim() || "Check-in failed.",
      tooEarly: isTooEarly,
      tooLate: isTooLate,
      note: "Online check-in opens exactly 24 hours before departure. Check-in closes 30 minutes before departure for domestic flights.",
    };
  }

  // Complete check-in by clicking the check-in button
  const checkInButton = page.locator('[data-qa="check-in-button"], [data-qa="confirm-check-in"]');
  if (await checkInButton.isVisible().catch(() => false)) {
    await checkInButton.click();
    await page.waitForNavigation({ waitUntil: "networkidle" }).catch(() => {});
  }

  // Extract boarding pass information
  const boardingInfo = await page.evaluate(() => {
    const boardingGroup = document.querySelector(
      '[data-qa="boarding-group"], .boarding-group'
    )?.textContent?.trim() || "";
    const boardingPosition = document.querySelector(
      '[data-qa="boarding-position"], .boarding-position'
    )?.textContent?.trim() || "";
    const gate = document.querySelector(
      '[data-qa="departure-gate"], .gate'
    )?.textContent?.trim() || "";
    const departureTime = document.querySelector(
      '[data-qa="departure-time"], .departure-time'
    )?.textContent?.trim() || "";

    return { boardingGroup, boardingPosition, gate, departureTime };
  });

  const checkedIn = !!(boardingInfo.boardingGroup || boardingInfo.boardingPosition);

  return {
    success: checkedIn,
    confirmationNumber: input.confirmationNumber.toUpperCase(),
    passengerName: `${input.firstName} ${input.lastName}`,
    ...boardingInfo,
    boardingSequence: boardingInfo.boardingGroup && boardingInfo.boardingPosition
      ? `${boardingInfo.boardingGroup}${boardingInfo.boardingPosition}`
      : null,
    message: checkedIn
      ? `Successfully checked in! Your boarding position is ${boardingInfo.boardingGroup}${boardingInfo.boardingPosition}.`
      : "Check-in processed. Retrieve your boarding pass with get_boarding_pass.",
    note: "Southwest uses open seating — board in your group/number order and choose any available seat.",
  };
}
