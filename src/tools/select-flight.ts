import { z } from "zod";
import { getPage } from "../browser.js";

export const selectFlightSchema = z.object({
  flightIndex: z
    .number()
    .int()
    .min(0)
    .describe(
      "Index of the flight to select from search results (0-based, from search_flights results)"
    ),
  fareType: z
    .enum(["wanna-get-away", "wanna-get-away-plus", "anytime", "business-select"])
    .describe("Fare type to select"),
  isReturn: z
    .boolean()
    .default(false)
    .describe(
      "Whether this is selecting the return flight in a round trip booking"
    ),
});

export type SelectFlightInput = z.infer<typeof selectFlightSchema>;

const fareDataQaMap: Record<string, string> = {
  "wanna-get-away": "fare-button--wga",
  "wanna-get-away-plus": "fare-button--wgaplus",
  "anytime": "fare-button--anytime",
  "business-select": "fare-button--business-select",
};

export async function selectFlight(input: SelectFlightInput) {
  const page = await getPage();

  // Ensure we're on the flight selection page
  const currentUrl = page.url();
  if (!currentUrl.includes("southwest.com/air/booking")) {
    throw new Error(
      "Not on flight booking page. Please run search_flights first."
    );
  }

  // Get all flight cards
  const flightCards = await page
    .locator('[data-qa="flight-card"], .air-booking-select-detail')
    .all();

  if (input.flightIndex >= flightCards.length) {
    throw new Error(
      `Flight index ${input.flightIndex} out of range. Only ${flightCards.length} flights available.`
    );
  }

  const card = flightCards[input.flightIndex];
  const fareQa = fareDataQaMap[input.fareType];

  // Try to click the fare button within the card
  const fareButton = card.locator(`[data-qa="${fareQa}"], [data-qa*="${input.fareType}"]`);
  const isAvailable = await fareButton.isVisible().catch(() => false);

  if (!isAvailable) {
    const soldOut = await card
      .locator(".sold-out, [data-qa*='sold-out']")
      .isVisible()
      .catch(() => false);
    return {
      success: false,
      message: soldOut
        ? `${input.fareType} fare is sold out for this flight.`
        : `${input.fareType} fare is not available for this flight.`,
    };
  }

  await fareButton.click();
  await page.waitForNavigation({ waitUntil: "networkidle" }).catch(() => {});

  // Check if we need to select a return flight or moved to passenger info
  const onReturnSelection = await page
    .locator('[data-qa="outbound-flight-summary"]')
    .isVisible()
    .catch(() => false);
  const onPassengerInfo = await page
    .locator('[data-qa="passenger-form"]')
    .isVisible()
    .catch(() => false);

  return {
    success: true,
    flightIndex: input.flightIndex,
    fareType: input.fareType,
    nextStep: onReturnSelection
      ? "select_return_flight"
      : onPassengerInfo
      ? "enter_passenger_info"
      : "proceed",
    currentUrl: page.url(),
  };
}
