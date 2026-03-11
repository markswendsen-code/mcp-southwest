#!/usr/bin/env node

/**
 * @striderlabs/mcp-southwest
 * MCP server for Southwest Airlines — search flights, manage bookings,
 * check-in, boarding passes, and Rapid Rewards via browser automation.
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import * as dotenv from "dotenv";

dotenv.config();

// Tool implementations
import { searchFlights, searchFlightsSchema } from "./tools/search-flights.js";
import { getFlightDetails, getFlightDetailsSchema } from "./tools/get-flight-details.js";
import { selectFlight, selectFlightSchema } from "./tools/select-flight.js";
import { getFares, getFaresSchema } from "./tools/get-fares.js";
import { addEarlyBird, addEarlyBirdSchema } from "./tools/add-early-bird.js";
import { checkout, checkoutSchema } from "./tools/checkout.js";
import { getReservation, getReservationSchema } from "./tools/get-reservation.js";
import { changeFlight, changeFlightSchema } from "./tools/change-flight.js";
import { cancelFlight, cancelFlightSchema } from "./tools/cancel-flight.js";
import { checkIn, checkInSchema } from "./tools/check-in.js";
import { getBoardingPass, getBoardingPassSchema } from "./tools/get-boarding-pass.js";
import { getRapidRewards, getRapidRewardsSchema } from "./tools/get-rapid-rewards.js";
import { bookWithPoints, bookWithPointsSchema } from "./tools/book-with-points.js";
import { closeBrowser } from "./browser.js";

// ─── Tool Definitions ────────────────────────────────────────────────────────

function zodToJsonSchema(schema: z.ZodObject<z.ZodRawShape>): { type: "object"; properties: Record<string, object>; required: string[] } {
  const shape = schema.shape;
  const properties: Record<string, object> = {};
  const required: string[] = [];

  for (const [key, field] of Object.entries(shape)) {
    const f = field as z.ZodTypeAny;
    const prop: Record<string, unknown> = {};

    // Get description
    if (f.description) prop["description"] = f.description;

    // Determine type
    const unwrapped = f instanceof z.ZodOptional ? f.unwrap() : f;
    const hasDefault = f instanceof z.ZodDefault;
    const innerType = hasDefault ? (f as z.ZodDefault<z.ZodTypeAny>).removeDefault() : unwrapped;

    if (innerType instanceof z.ZodString) {
      prop["type"] = "string";
    } else if (innerType instanceof z.ZodNumber) {
      prop["type"] = "number";
    } else if (innerType instanceof z.ZodBoolean) {
      prop["type"] = "boolean";
    } else if (innerType instanceof z.ZodEnum) {
      prop["type"] = "string";
      prop["enum"] = (innerType as z.ZodEnum<[string, ...string[]]>).options;
    } else if (innerType instanceof z.ZodOptional) {
      const inner = (innerType as z.ZodOptional<z.ZodTypeAny>).unwrap();
      if (inner instanceof z.ZodString) prop["type"] = "string";
      else if (inner instanceof z.ZodNumber) prop["type"] = "number";
      else if (inner instanceof z.ZodBoolean) prop["type"] = "boolean";
      else prop["type"] = "string";
    } else {
      prop["type"] = "string";
    }

    properties[key] = prop;

    // Mark as required if not optional and has no default
    if (!(f instanceof z.ZodOptional) && !(f instanceof z.ZodDefault)) {
      required.push(key);
    }
  }

  return {
    type: "object" as const,
    properties,
    required,
  };
}

const TOOLS: Tool[] = [
  {
    name: "search_flights",
    description:
      "Search for available Southwest Airlines flights between two airports. Returns flights with fare options (Wanna Get Away, Anytime, Business Select) and pricing.",
    inputSchema: zodToJsonSchema(searchFlightsSchema),
  },
  {
    name: "get_flight_details",
    description:
      "Get detailed information about a specific Southwest flight including status, stops, duration, gate, and aircraft type.",
    inputSchema: zodToJsonSchema(getFlightDetailsSchema),
  },
  {
    name: "select_flight",
    description:
      "Select a flight from search results with a specific fare type. Use after search_flights to proceed with booking.",
    inputSchema: zodToJsonSchema(selectFlightSchema),
  },
  {
    name: "get_fares",
    description:
      "Compare all Southwest fare classes (Wanna Get Away, Wanna Get Away+, Anytime, Business Select) with prices and benefits for a route.",
    inputSchema: zodToJsonSchema(getFaresSchema),
  },
  {
    name: "add_early_bird",
    description:
      "Add Early Bird Check-In to an existing reservation. Southwest automatically checks you in 36 hours before departure for a better boarding position (~$15-25 per person per flight).",
    inputSchema: zodToJsonSchema(addEarlyBirdSchema),
  },
  {
    name: "checkout",
    description:
      "Complete a flight booking by entering passenger information and payment details. Use after selecting a flight with select_flight.",
    inputSchema: zodToJsonSchema(checkoutSchema),
  },
  {
    name: "get_reservation",
    description:
      "Look up an existing Southwest reservation by confirmation number and passenger name. Returns flight details, fare type, and booking status.",
    inputSchema: zodToJsonSchema(getReservationSchema),
  },
  {
    name: "change_flight",
    description:
      "Modify an existing Southwest booking. Southwest never charges change fees — you only pay/receive credit for fare differences.",
    inputSchema: zodToJsonSchema(changeFlightSchema),
  },
  {
    name: "cancel_flight",
    description:
      "Cancel a Southwest reservation. Wanna Get Away fares receive travel funds (valid 12 months). Anytime/Business Select fares are fully refundable.",
    inputSchema: zodToJsonSchema(cancelFlightSchema),
  },
  {
    name: "check_in",
    description:
      "Check in online for a Southwest flight. Check-in opens exactly 24 hours before departure. Returns boarding group (A/B/C) and position number.",
    inputSchema: zodToJsonSchema(checkInSchema),
  },
  {
    name: "get_boarding_pass",
    description:
      "Retrieve boarding pass with boarding group and position (e.g. A32, B15). Optionally saves as PDF. Must be checked in first.",
    inputSchema: zodToJsonSchema(getBoardingPassSchema),
  },
  {
    name: "get_rapid_rewards",
    description:
      "Check Rapid Rewards account balance, tier status (A-List, A-List Preferred), and Companion Pass progress.",
    inputSchema: zodToJsonSchema(getRapidRewardsSchema),
  },
  {
    name: "book_with_points",
    description:
      "Search for flights and book using Rapid Rewards points. Shows points pricing for all fare classes. Requires logged-in account.",
    inputSchema: zodToJsonSchema(bookWithPointsSchema),
  },
];

// ─── Server Setup ────────────────────────────────────────────────────────────

const server = new Server(
  {
    name: "@striderlabs/mcp-southwest",
    version: "0.1.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOLS,
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    let result: unknown;

    switch (name) {
      case "search_flights":
        result = await searchFlights(searchFlightsSchema.parse(args));
        break;
      case "get_flight_details":
        result = await getFlightDetails(getFlightDetailsSchema.parse(args));
        break;
      case "select_flight":
        result = await selectFlight(selectFlightSchema.parse(args));
        break;
      case "get_fares":
        result = await getFares(getFaresSchema.parse(args));
        break;
      case "add_early_bird":
        result = await addEarlyBird(addEarlyBirdSchema.parse(args));
        break;
      case "checkout":
        result = await checkout(checkoutSchema.parse(args));
        break;
      case "get_reservation":
        result = await getReservation(getReservationSchema.parse(args));
        break;
      case "change_flight":
        result = await changeFlight(changeFlightSchema.parse(args));
        break;
      case "cancel_flight":
        result = await cancelFlight(cancelFlightSchema.parse(args));
        break;
      case "check_in":
        result = await checkIn(checkInSchema.parse(args));
        break;
      case "get_boarding_pass":
        result = await getBoardingPass(getBoardingPassSchema.parse(args));
        break;
      case "get_rapid_rewards":
        result = await getRapidRewards(getRapidRewardsSchema.parse(args));
        break;
      case "book_with_points":
        result = await bookWithPoints(bookWithPointsSchema.parse(args));
        break;
      default:
        throw new Error(`Unknown tool: ${name}`);
    }

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ success: false, error: message }, null, 2),
        },
      ],
      isError: true,
    };
  }
});

// ─── Start Server ────────────────────────────────────────────────────────────

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);

  // Cleanup on exit
  process.on("SIGINT", async () => {
    await closeBrowser();
    process.exit(0);
  });
  process.on("SIGTERM", async () => {
    await closeBrowser();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
