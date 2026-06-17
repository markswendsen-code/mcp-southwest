import { z } from "zod";
import { getPage, ensureLoggedIn } from "../browser.js";

export const checkoutSchema = z.object({
  firstName: z.string().describe("Passenger first name"),
  lastName: z.string().describe("Passenger last name"),
  dateOfBirth: z
    .string()
    .describe("Date of birth in MM/DD/YYYY format (required for TSA)"),
  gender: z.enum(["M", "F"]).describe("Gender (M/F) as required by TSA"),
  email: z.string().email().describe("Email address for confirmation"),
  phone: z.string().describe("Phone number (digits only)"),
  rapidRewardsNumber: z
    .string()
    .optional()
    .describe("Rapid Rewards account number (optional)"),
  cardNumber: z
    .string()
    .describe("Credit card number (no spaces or dashes)"),
  cardExpiration: z
    .string()
    .describe("Card expiration date MM/YY"),
  cardCvv: z.string().describe("Card security code (CVV/CVC)"),
  cardZip: z.string().describe("Billing ZIP code"),
  cardName: z.string().describe("Name as it appears on card"),
  addEarlyBird: z
    .boolean()
    .default(false)
    .describe("Add Early Bird Check-In ($15-25 per person per flight)"),
  confirm: z
    .boolean()
    .default(false)
    .describe(
      "If false (default), returns a preview and does NOT submit payment. If true, completes the purchase and charges the card."
    ),
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;

export async function checkout(input: CheckoutInput) {
  if (!input.confirm) {
    return {
      success: false,
      preview: true,
      requiresConfirmation: true,
      passengerName: `${input.firstName} ${input.lastName}`,
      email: input.email,
      cardLast4: input.cardNumber.slice(-4),
      addEarlyBird: input.addEarlyBird,
      message:
        "PREVIEW ONLY — no payment submitted. This will CHARGE your card and book the selected Southwest flight. Re-call checkout with confirm:true to execute.",
    };
  }

  const page = await getPage();

  // Optionally log in
  await ensureLoggedIn(page).catch(() => {});

  // Ensure we're on the checkout/passenger info page
  const currentUrl = page.url();
  if (
    !currentUrl.includes("southwest.com/air/booking") &&
    !currentUrl.includes("passenger")
  ) {
    throw new Error(
      "Not on booking page. Please search and select a flight first."
    );
  }

  // Fill passenger information
  try {
    await page.fill('[data-qa="passenger-first-name"], [name*="firstName"]', input.firstName);
    await page.fill('[data-qa="passenger-last-name"], [name*="lastName"]', input.lastName);
    await page.fill(
      '[data-qa="passenger-dob"], [name*="dateOfBirth"]',
      input.dateOfBirth
    );

    // Gender selection
    await page
      .selectOption('[data-qa="passenger-gender"], [name*="gender"]', input.gender)
      .catch(async () => {
        await page.click(
          `[data-qa="gender-${input.gender.toLowerCase()}"], [value="${input.gender}"]`
        );
      });

    // Contact info
    await page.fill('[data-qa="contact-email"], [name*="email"]', input.email);
    await page.fill('[data-qa="contact-phone"], [name*="phone"]', input.phone);

    // Rapid Rewards
    if (input.rapidRewardsNumber) {
      await page
        .fill(
          '[data-qa="rapid-rewards-number"], [name*="rapidRewards"]',
          input.rapidRewardsNumber
        )
        .catch(() => {});
    }

    // Continue to payment
    await page.click('[data-qa="continue-button"], [data-qa="next-button"]');
    await page.waitForNavigation({ waitUntil: "networkidle" }).catch(() => {});

    // Early Bird option
    if (input.addEarlyBird) {
      const earlyBirdCheckbox = page.locator(
        '[data-qa="early-bird-checkbox"], [name*="earlyBird"]'
      );
      if (await earlyBirdCheckbox.isVisible().catch(() => false)) {
        await earlyBirdCheckbox.check();
      }
    }

    // Payment information
    await page.fill('[data-qa="card-number"], [name*="cardNumber"]', input.cardNumber);
    await page.fill(
      '[data-qa="card-expiration"], [name*="expiration"]',
      input.cardExpiration
    );
    await page.fill('[data-qa="card-cvv"], [name*="cvv"], [name*="securityCode"]', input.cardCvv);
    await page.fill(
      '[data-qa="billing-zip"], [name*="zipCode"], [name*="postalCode"]',
      input.cardZip
    );
    await page.fill(
      '[data-qa="card-name"], [name*="nameOnCard"]',
      input.cardName
    );

    // Submit purchase
    await page.click(
      '[data-qa="purchase-button"], [data-qa="submit-purchase"]'
    );
    await page.waitForNavigation({ waitUntil: "networkidle", timeout: 30000 }).catch(() => {});
  } catch (err) {
    const errorMessage = await page
      .locator('[data-qa="error-message"], .error-message, .alert-error')
      .textContent()
      .catch(() => null);

    return {
      success: false,
      message: `Checkout failed: ${errorMessage || String(err)}`,
    };
  }

  // Extract confirmation number
  const confirmationNumber = await page
    .locator(
      '[data-qa="confirmation-number"], .confirmation-number, [class*="confirmation"]'
    )
    .textContent()
    .catch(() => null);

  const success =
    !!confirmationNumber ||
    (await page.locator(".booking-confirmed, .confirmation-page").isVisible().catch(() => false));

  return {
    success,
    confirmationNumber: confirmationNumber?.trim() || null,
    passengerName: `${input.firstName} ${input.lastName}`,
    email: input.email,
    earlyBirdAdded: input.addEarlyBird,
    message: success
      ? `Booking confirmed! Your confirmation number is ${confirmationNumber?.trim()}. A confirmation email will be sent to ${input.email}.`
      : "Booking may have completed — check your email for confirmation.",
  };
}
