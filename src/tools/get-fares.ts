import { z } from "zod";
import { getPage } from "../browser.js";

export const getFaresSchema = z.object({
  originAirport: z.string().length(3).describe("Origin airport code"),
  destinationAirport: z.string().length(3).describe("Destination airport code"),
  departureDate: z.string().describe("Departure date in YYYY-MM-DD format"),
  passengers: z.number().int().min(1).max(8).default(1),
  fareType: z
    .enum(["USD", "PTS"])
    .default("USD")
    .describe("Compare fares in dollars or Rapid Rewards points"),
});

export type GetFaresInput = z.infer<typeof getFaresSchema>;

export async function getFares(input: GetFaresInput) {
  const page = await getPage();

  const params = new URLSearchParams({
    "originationAirportCode": input.originAirport.toUpperCase(),
    "destinationAirportCode": input.destinationAirport.toUpperCase(),
    "returnAirportCode": "",
    "departureDate": input.departureDate,
    "returnDate": "",
    "adultsCount": input.passengers.toString(),
    "seniorCount": "0",
    "infantsInSeat": "0",
    "lapChildCount": "0",
    "tripType": "oneWay",
    "fareType": input.fareType,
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

  const fareComparison = await page.evaluate(
    (fareType: string) => {
      const unit = fareType === "PTS" ? "pts" : "$";

      // Get lowest available fare for each fare class
      const findLowestFare = (selector: string): string | null => {
        const buttons = document.querySelectorAll(selector);
        let lowest: number | null = null;
        buttons.forEach((btn) => {
          const text = btn.textContent || "";
          const match = text.match(/[\d,]+/);
          if (match) {
            const val = parseInt(match[0].replace(",", ""), 10);
            if (lowest === null || val < lowest) {
              lowest = val;
            }
          }
        });
        return lowest !== null ? `${unit}${(lowest as number).toLocaleString()}` : null;
      };

      const wga = findLowestFare('[data-qa="fare-button--wga"]');
      const wgaPlus = findLowestFare('[data-qa="fare-button--wgaplus"]');
      const anytime = findLowestFare('[data-qa="fare-button--anytime"]');
      const businessSelect = findLowestFare(
        '[data-qa="fare-button--business-select"]'
      );

      // Fare class descriptions
      return {
        fareClasses: [
          {
            name: "Wanna Get Away",
            code: "WGA",
            lowestPrice: wga,
            benefits: [
              "Lowest price",
              "Earns Rapid Rewards points",
              "No change fees (pay fare difference)",
              "Non-refundable (converts to travel funds)",
              "No assigned seats (open seating)",
            ],
          },
          {
            name: "Wanna Get Away Plus",
            code: "WGAPLUS",
            lowestPrice: wgaPlus,
            benefits: [
              "Low price",
              "Earns more Rapid Rewards points",
              "No change fees (pay fare difference)",
              "Transferable travel funds",
              "No assigned seats (open seating)",
            ],
          },
          {
            name: "Anytime",
            code: "ANYTIME",
            lowestPrice: anytime,
            benefits: [
              "Flexible pricing",
              "Earns even more Rapid Rewards points",
              "No change fees",
              "Fully refundable",
              "Priority boarding (A1-A15)",
              "No assigned seats (open seating)",
            ],
          },
          {
            name: "Business Select",
            code: "BUSINESSSELECT",
            lowestPrice: businessSelect,
            benefits: [
              "Premium pricing",
              "Maximum Rapid Rewards points",
              "No change fees",
              "Fully refundable",
              "Priority boarding (A1-A15) guaranteed",
              "Priority security lane (select airports)",
              "Complimentary premium drink",
              "No assigned seats (open seating)",
            ],
          },
        ],
        currency: fareType === "PTS" ? "Rapid Rewards Points" : "USD",
        note:
          "Southwest has no seat assignment — passengers board in groups (A/B/C) and choose any open seat.",
      };
    },
    input.fareType
  );

  return {
    success: true,
    origin: input.originAirport.toUpperCase(),
    destination: input.destinationAirport.toUpperCase(),
    date: input.departureDate,
    passengers: input.passengers,
    ...fareComparison,
  };
}
