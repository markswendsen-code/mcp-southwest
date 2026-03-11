import { z } from "zod";
import { getPage } from "../browser.js";

export const getReservationSchema = z.object({
  confirmationNumber: z
    .string()
    .describe("6-character booking confirmation number"),
  firstName: z.string().describe("Passenger first name"),
  lastName: z.string().describe("Passenger last name"),
});

export type GetReservationInput = z.infer<typeof getReservationSchema>;

export async function getReservation(input: GetReservationInput) {
  const page = await getPage();

  await page.goto(
    "https://www.southwest.com/air/manage-reservation/index.html",
    { waitUntil: "networkidle" }
  );

  await page.fill(
    '[data-qa="confirmation-number"], [name="confirmationNumber"]',
    input.confirmationNumber.toUpperCase()
  );
  await page.fill(
    '[data-qa="first-name"], [name="firstName"]',
    input.firstName
  );
  await page.fill(
    '[data-qa="last-name"], [name="lastName"]',
    input.lastName
  );

  await page.click('[data-qa="search-button"], [data-qa="retrieve-button"]');
  await page.waitForNavigation({ waitUntil: "networkidle" }).catch(() => {});

  // Check for error
  const hasError = await page
    .locator('[data-qa="error-message"], .error-message')
    .isVisible()
    .catch(() => false);

  if (hasError) {
    const errorText = await page
      .locator('[data-qa="error-message"], .error-message')
      .textContent()
      .catch(() => null);
    return {
      success: false,
      message: errorText?.trim() || "Reservation not found. Check confirmation number and passenger name.",
    };
  }

  // Extract reservation details
  const reservation = await page.evaluate(() => {
    const getFlightSegments = () => {
      const segments: Array<{
        flightNumber: string;
        origin: string;
        destination: string;
        departureDate: string;
        departureTime: string;
        arrivalTime: string;
        stops: string;
        fareType: string;
      }> = [];

      const segmentEls = document.querySelectorAll(
        '[data-qa="flight-segment"], .flight-segment, .trip-summary-segment'
      );
      segmentEls.forEach((el) => {
        segments.push({
          flightNumber:
            el.querySelector('[data-qa="flight-number"], .flight-number')
              ?.textContent?.trim() || "",
          origin:
            el.querySelector('[data-qa="origin-airport"], .origin')
              ?.textContent?.trim() || "",
          destination:
            el.querySelector('[data-qa="destination-airport"], .destination')
              ?.textContent?.trim() || "",
          departureDate:
            el.querySelector('[data-qa="departure-date"], .departure-date')
              ?.textContent?.trim() || "",
          departureTime:
            el.querySelector('[data-qa="departure-time"], .departure-time')
              ?.textContent?.trim() || "",
          arrivalTime:
            el.querySelector('[data-qa="arrival-time"], .arrival-time')
              ?.textContent?.trim() || "",
          stops:
            el.querySelector('[data-qa="stops"], .stops')?.textContent?.trim() ||
            "Nonstop",
          fareType:
            el.querySelector('[data-qa="fare-type"], .fare-type')
              ?.textContent?.trim() || "",
        });
      });

      return segments;
    };

    const passengers: string[] = [];
    document.querySelectorAll('[data-qa="passenger-name"], .passenger-name').forEach((el) => {
      const name = el.textContent?.trim();
      if (name) passengers.push(name);
    });

    const totalCost =
      document.querySelector('[data-qa="total-cost"], .total-price')
        ?.textContent?.trim() || "";
    const earlyBird = !!document.querySelector(
      '[data-qa="early-bird-confirmed"], .early-bird-status'
    );
    const checkInStatus =
      document.querySelector('[data-qa="check-in-status"], .check-in-status')
        ?.textContent?.trim() || "";

    return {
      passengers,
      flights: getFlightSegments(),
      totalCost,
      earlyBirdAdded: earlyBird,
      checkInStatus,
    };
  });

  return {
    success: true,
    confirmationNumber: input.confirmationNumber.toUpperCase(),
    passengerName: `${input.firstName} ${input.lastName}`,
    ...reservation,
    manageUrl: page.url(),
  };
}
