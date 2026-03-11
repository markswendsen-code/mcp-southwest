import { z } from "zod";
import { getPage, ensureLoggedIn, login } from "../browser.js";

export const bookWithPointsSchema = z.object({
  originAirport: z.string().length(3).describe("Origin airport code"),
  destinationAirport: z.string().length(3).describe("Destination airport code"),
  departureDate: z.string().describe("Departure date YYYY-MM-DD"),
  returnDate: z.string().optional().describe("Return date YYYY-MM-DD (for round trip)"),
  passengers: z.number().int().min(1).max(8).default(1),
  tripType: z.enum(["roundtrip", "oneway"]).default("oneway"),
  username: z
    .string()
    .optional()
    .describe("Rapid Rewards account number (uses SW_USERNAME env var if not set)"),
  password: z
    .string()
    .optional()
    .describe("Account password (uses SW_PASSWORD env var if not set)"),
});

export type BookWithPointsInput = z.infer<typeof bookWithPointsSchema>;

export async function bookWithPoints(input: BookWithPointsInput) {
  const page = await getPage();

  const username = input.username || process.env.SW_USERNAME;
  const password = input.password || process.env.SW_PASSWORD;

  if (!username || !password) {
    return {
      success: false,
      message:
        "Login required for points booking. Set SW_USERNAME and SW_PASSWORD environment variables.",
    };
  }

  // Log in
  const alreadyLoggedIn = await ensureLoggedIn(page);
  if (!alreadyLoggedIn) {
    await login(page, username, password);
  }

  // Search flights with points fare type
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
    "fareType": "PTS",
    "passengerType": "ADULT",
  });

  await page.goto(
    `https://www.southwest.com/air/booking/select.html?${params.toString()}`,
    { waitUntil: "networkidle", timeout: 30000 }
  );

  await Promise.race([
    page.waitForSelector('[data-qa="flight-card"]', { timeout: 20000 }),
    page.waitForSelector(".no-flights-found", { timeout: 20000 }),
  ]).catch(() => {});

  // Extract available flights with points pricing
  const flights = await page.evaluate(() => {
    const cards = document.querySelectorAll('[data-qa="flight-card"]');
    const results: Array<{
      flightNumber: string;
      departureTime: string;
      arrivalTime: string;
      duration: string;
      stops: string;
      pointsFares: {
        wannaGetAway: string | null;
        wannaGetAwayPlus: string | null;
        anytime: string | null;
        businessSelect: string | null;
      };
    }> = [];

    cards.forEach((card) => {
      results.push({
        flightNumber:
          card.querySelector('[data-qa="flight-numbers-departure"]')?.textContent?.trim() || "",
        departureTime:
          card.querySelector('[data-qa="departure-time"]')?.textContent?.trim() || "",
        arrivalTime:
          card.querySelector('[data-qa="arrival-time"]')?.textContent?.trim() || "",
        duration:
          card.querySelector('[data-qa="duration"]')?.textContent?.trim() || "",
        stops:
          card.querySelector('[data-qa="stops"]')?.textContent?.trim() || "Nonstop",
        pointsFares: {
          wannaGetAway:
            card.querySelector('[data-qa="fare-button--wga"]')?.textContent?.trim() || null,
          wannaGetAwayPlus:
            card.querySelector('[data-qa="fare-button--wgaplus"]')?.textContent?.trim() || null,
          anytime:
            card.querySelector('[data-qa="fare-button--anytime"]')?.textContent?.trim() || null,
          businessSelect:
            card.querySelector('[data-qa="fare-button--business-select"]')?.textContent?.trim() || null,
        },
      });
    });

    return results;
  });

  // Get current points balance
  const pointsBalance = await page
    .locator('[data-qa="rapid-rewards-points"], .points-balance')
    .textContent()
    .catch(() => null);

  return {
    success: true,
    origin: input.originAirport.toUpperCase(),
    destination: input.destinationAirport.toUpperCase(),
    departureDate: input.departureDate,
    flightCount: flights.length,
    flights,
    currentPointsBalance: pointsBalance?.trim() || "Check your account",
    message:
      flights.length > 0
        ? `Found ${flights.length} flights. Use select_flight with a fare index to book with points.`
        : "No flights found. Try different dates or airports.",
    note: "Points bookings also require taxes/fees (typically $5.60 one-way for domestic). Points bookings are fully refundable — points return to your account upon cancellation.",
  };
}
