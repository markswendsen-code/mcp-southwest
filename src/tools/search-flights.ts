import { z } from "zod";
import { getPage } from "../browser.js";

export const searchFlightsSchema = z.object({
  originAirport: z
    .string()
    .length(3)
    .describe("Origin airport code (e.g. DAL, HOU, LAX)"),
  destinationAirport: z
    .string()
    .length(3)
    .describe("Destination airport code (e.g. DAL, HOU, LAX)"),
  departureDate: z
    .string()
    .describe("Departure date in YYYY-MM-DD format (e.g. 2024-03-15)"),
  returnDate: z
    .string()
    .optional()
    .describe(
      "Return date in YYYY-MM-DD format for round trips (e.g. 2024-03-20)"
    ),
  passengers: z
    .number()
    .int()
    .min(1)
    .max(8)
    .default(1)
    .describe("Number of passengers (1-8)"),
  tripType: z
    .enum(["roundtrip", "oneway"])
    .default("oneway")
    .describe("Trip type: roundtrip or oneway"),
  fareType: z
    .enum(["USD", "PTS"])
    .default("USD")
    .describe("Search by dollars (USD) or Rapid Rewards points (PTS)"),
});

export type SearchFlightsInput = z.infer<typeof searchFlightsSchema>;

export async function searchFlights(input: SearchFlightsInput) {
  const page = await getPage();

  const params = new URLSearchParams({
    "originationAirportCode": input.originAirport.toUpperCase(),
    "destinationAirportCode": input.destinationAirport.toUpperCase(),
    "returnAirportCode": "",
    "departureDate": input.departureDate,
    "returnDate": input.returnDate || "",
    "adultsCount": input.passengers.toString(),
    "seniorCount": "0",
    "infantsInSeat": "0",
    "lapChildCount": "0",
    "tripType": input.tripType === "roundtrip" ? "roundtrip" : "oneWay",
    "fareType": input.fareType,
    "passengerType": "ADULT",
    "promoCode": "",
  });

  const url = `https://www.southwest.com/air/booking/select.html?${params.toString()}`;
  await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });

  // Wait for flight results or error message
  await Promise.race([
    page.waitForSelector('[data-qa="flight-card"]', { timeout: 20000 }),
    page.waitForSelector(".no-flights-found", { timeout: 20000 }),
    page.waitForSelector('[data-qa="no-results"]', { timeout: 20000 }),
  ]).catch(() => {});

  // Check for no results
  const noResults = await page
    .locator(".no-flights-found, [data-qa='no-results']")
    .isVisible()
    .catch(() => false);
  if (noResults) {
    return {
      success: true,
      message: "No flights found for the specified route and date.",
      flights: [],
      searchParams: input,
    };
  }

  // Extract flight data
  const flights = await page.evaluate(() => {
    const cards = document.querySelectorAll(
      '[data-qa="flight-card"], .air-booking-select-detail'
    );
    const results: Array<{
      flightNumber: string;
      departureTime: string;
      arrivalTime: string;
      duration: string;
      stops: string;
      fares: {
        wannaGetAway: string | null;
        wannaGetAwayPlus: string | null;
        anytime: string | null;
        businessSelect: string | null;
      };
    }> = [];

    cards.forEach((card) => {
      const flightNum =
        card.querySelector('[data-qa="flight-numbers-departure"], .flight-number-departure')?.textContent?.trim() || "";
      const depTime =
        card.querySelector('[data-qa="departure-time"], .time--value')?.textContent?.trim() || "";
      const arrTime =
        card.querySelector('[data-qa="arrival-time"]')?.textContent?.trim() || "";
      const duration =
        card.querySelector('[data-qa="duration"], .flight-stops--duration')?.textContent?.trim() || "";
      const stops =
        card.querySelector('[data-qa="stops"], .stop-description')?.textContent?.trim() || "Nonstop";

      const wannaGetAway =
        card.querySelector('[data-qa="fare-button--wga"], [data-qa*="wanna-get-away"]')?.textContent?.trim() || null;
      const wannaGetAwayPlus =
        card.querySelector('[data-qa="fare-button--wgaplus"], [data-qa*="wanna-get-away-plus"]')?.textContent?.trim() || null;
      const anytime =
        card.querySelector('[data-qa="fare-button--anytime"]')?.textContent?.trim() || null;
      const businessSelect =
        card.querySelector('[data-qa="fare-button--business-select"], [data-qa*="business"]')?.textContent?.trim() || null;

      if (flightNum || depTime) {
        results.push({
          flightNumber: flightNum,
          departureTime: depTime,
          arrivalTime: arrTime,
          duration,
          stops,
          fares: {
            wannaGetAway,
            wannaGetAwayPlus,
            anytime,
            businessSelect,
          },
        });
      }
    });

    return results;
  });

  return {
    success: true,
    origin: input.originAirport.toUpperCase(),
    destination: input.destinationAirport.toUpperCase(),
    departureDate: input.departureDate,
    returnDate: input.returnDate,
    passengers: input.passengers,
    fareType: input.fareType,
    flightCount: flights.length,
    flights,
    searchUrl: url,
  };
}
