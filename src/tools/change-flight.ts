import { z } from "zod";
import { getPage } from "../browser.js";

export const changeFlightSchema = z.object({
  confirmationNumber: z
    .string()
    .describe("6-character booking confirmation number"),
  firstName: z.string().describe("Passenger first name"),
  lastName: z.string().describe("Passenger last name"),
  newDepartureDate: z
    .string()
    .optional()
    .describe("New departure date YYYY-MM-DD (for outbound flight change)"),
  newReturnDate: z
    .string()
    .optional()
    .describe("New return date YYYY-MM-DD (for return flight change)"),
  newOriginAirport: z
    .string()
    .length(3)
    .optional()
    .describe("New origin airport code (if changing route)"),
  newDestinationAirport: z
    .string()
    .length(3)
    .optional()
    .describe("New destination airport code (if changing route)"),
  confirm: z
    .boolean()
    .default(false)
    .describe(
      "If false (default), returns a preview and does NOT modify the booking. If true, proceeds into the change flow."
    ),
});

export type ChangeFlightInput = z.infer<typeof changeFlightSchema>;

export async function changeFlight(input: ChangeFlightInput) {
  if (!input.confirm) {
    return {
      success: false,
      preview: true,
      requiresConfirmation: true,
      confirmationNumber: input.confirmationNumber.toUpperCase(),
      passengerName: `${input.firstName} ${input.lastName}`,
      newDepartureDate: input.newDepartureDate ?? null,
      newOriginAirport: input.newOriginAirport ?? null,
      newDestinationAirport: input.newDestinationAirport ?? null,
      message:
        "PREVIEW ONLY — booking not modified. This will MODIFY your Southwest reservation; any fare difference may be charged. Re-call change_flight with confirm:true to proceed.",
    };
  }

  const page = await getPage();

  // Navigate to manage reservation
  await page.goto(
    "https://www.southwest.com/air/manage-reservation/index.html",
    { waitUntil: "networkidle" }
  );

  await page.fill(
    '[data-qa="confirmation-number"], [name="confirmationNumber"]',
    input.confirmationNumber.toUpperCase()
  );
  await page.fill('[data-qa="first-name"], [name="firstName"]', input.firstName);
  await page.fill('[data-qa="last-name"], [name="lastName"]', input.lastName);

  await page.click('[data-qa="search-button"], [data-qa="retrieve-button"]');
  await page.waitForNavigation({ waitUntil: "networkidle" }).catch(() => {});

  // Find and click the "Change Flight" button
  const changeButton = page.locator(
    '[data-qa="change-flight-btn"], [data-qa*="change"], a[href*="change"]'
  );
  const changeAvailable = await changeButton.isVisible().catch(() => false);

  if (!changeAvailable) {
    return {
      success: false,
      message:
        "Change flight option not found. The flight may be within 10 minutes of departure or may not be eligible for changes.",
    };
  }

  await changeButton.first().click();
  await page.waitForNavigation({ waitUntil: "networkidle" }).catch(() => {});

  // Fill in new flight search if dates provided
  if (input.newDepartureDate) {
    await page
      .fill(
        '[data-qa="new-departure-date"], [name*="departureDate"]',
        input.newDepartureDate
      )
      .catch(() => {});
  }
  if (input.newOriginAirport) {
    await page
      .fill(
        '[data-qa="origin-airport"], [name*="origin"]',
        input.newOriginAirport.toUpperCase()
      )
      .catch(() => {});
  }
  if (input.newDestinationAirport) {
    await page
      .fill(
        '[data-qa="destination-airport"], [name*="destination"]',
        input.newDestinationAirport.toUpperCase()
      )
      .catch(() => {});
  }

  // Search for new flights
  await page.click('[data-qa="search-button"], [data-qa="find-flights"]').catch(() => {});
  await page.waitForNavigation({ waitUntil: "networkidle" }).catch(() => {});

  const flightsAvailable = await page
    .locator('[data-qa="flight-card"]')
    .isVisible()
    .catch(() => false);

  return {
    success: flightsAvailable,
    confirmationNumber: input.confirmationNumber.toUpperCase(),
    message: flightsAvailable
      ? "Available flights for your change are now shown. Southwest charges no change fees — you only pay (or receive credit for) any fare difference. No change has been committed yet; complete it in the open session."
      : "Could not confirm change options loaded — verify in your Southwest account before retrying.",
    noChangeFee: true,
    note: "Southwest Airlines never charges change fees. If the new fare is lower, you'll receive a travel fund credit. If higher, you pay the difference.",
    currentUrl: page.url(),
  };
}
