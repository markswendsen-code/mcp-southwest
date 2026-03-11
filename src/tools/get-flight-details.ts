import { z } from "zod";
import { getPage } from "../browser.js";

export const getFlightDetailsSchema = z.object({
  flightNumber: z.string().describe("Southwest flight number (e.g. WN1234)"),
  flightDate: z
    .string()
    .describe("Flight date in YYYY-MM-DD format (e.g. 2024-03-15)"),
  originAirport: z.string().length(3).describe("Origin airport code"),
  destinationAirport: z
    .string()
    .length(3)
    .describe("Destination airport code"),
});

export type GetFlightDetailsInput = z.infer<typeof getFlightDetailsSchema>;

export async function getFlightDetails(input: GetFlightDetailsInput) {
  const page = await getPage();

  // Navigate to flight status page
  const flightNum = input.flightNumber.replace(/^WN/i, "");
  const [year, month, day] = input.flightDate.split("-");
  const formattedDate = `${month}/${day}/${year}`;

  await page.goto("https://www.southwest.com/air/flight-status/index.html", {
    waitUntil: "networkidle",
  });

  // Fill in flight status form
  try {
    // Select "by flight number" option
    await page.click('[data-qa="by-flight-number-radio"]').catch(() => {});

    await page.fill(
      '[data-qa="flight-number-input"], [name="flightNumber"]',
      flightNum
    );
    await page.fill(
      '[data-qa="departure-date-input"], [name="departureDate"]',
      formattedDate
    );

    await page.click('[data-qa="flight-status-search-button"]');
    await page.waitForNavigation({ waitUntil: "networkidle" }).catch(() => {});

    await page
      .waitForSelector('[data-qa="flight-status-result"]', { timeout: 10000 })
      .catch(() => {});
  } catch {
    // Fall back to URL-based approach
    await page.goto(
      `https://www.southwest.com/air/flight-status/results.html?flightNumber=${flightNum}&departureDate=${input.flightDate}&originAirportCode=${input.originAirport}&destinationAirportCode=${input.destinationAirport}`,
      { waitUntil: "networkidle" }
    );
  }

  const details = await page.evaluate(() => {
    const status =
      document.querySelector('[data-qa="flight-status"], .flight-status')
        ?.textContent?.trim() || "";
    const departure =
      document.querySelector(
        '[data-qa="departure-time"], .departure-time-value'
      )?.textContent?.trim() || "";
    const arrival =
      document.querySelector(
        '[data-qa="arrival-time"], .arrival-time-value'
      )?.textContent?.trim() || "";
    const duration =
      document.querySelector('[data-qa="flight-duration"], .flight-duration')
        ?.textContent?.trim() || "";
    const aircraft =
      document.querySelector('[data-qa="aircraft-type"], .aircraft-type')
        ?.textContent?.trim() || "";
    const gate =
      document.querySelector('[data-qa="departure-gate"], .departure-gate')
        ?.textContent?.trim() || "";

    // Get stops information
    const stopElements = document.querySelectorAll(
      '[data-qa="stop"], .stop-info'
    );
    const stops = Array.from(stopElements).map(
      (el) => el.textContent?.trim() || ""
    );

    return { status, departure, arrival, duration, aircraft, gate, stops };
  });

  return {
    success: true,
    flightNumber: `WN${flightNum}`,
    flightDate: input.flightDate,
    origin: input.originAirport.toUpperCase(),
    destination: input.destinationAirport.toUpperCase(),
    ...details,
    stopCount: details.stops.length,
    isNonstop: details.stops.length === 0,
  };
}
