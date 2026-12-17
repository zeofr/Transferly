// Signed-in tests need a throwaway user with two accounts, the older one holding at least ₹1:
// E2E_EMAIL_A and E2E_PASSWORD in .env.test.local. Only the last test writes anything.
import { expect, test, type Page } from "@playwright/test";

const email = process.env.E2E_EMAIL_A;
const password = process.env.E2E_PASSWORD;

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function fillTransfer(page: Page, amount: string) {
  await page.goto("/transfer");
  const own = page.getByLabel("Or pick one of your accounts");
  const number = await own.locator("option").nth(1).getAttribute("value");
  await own.selectOption(number!);
  await page.getByLabel("Amount (₹)").fill(amount);
  await page.getByRole("button", { name: "Review transfer" }).click();
}

for (const path of ["/dashboard", "/accounts", "/transfer", "/transactions"]) {
  test(`${path} needs a session`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  });
}

test.describe("signed in", () => {
  test.skip(!email || !password, "E2E_EMAIL_A and E2E_PASSWORD are not set");

  test("session cookies are not readable by page scripts", async ({ page, context }) => {
    await signIn(page);
    const tokens = (await context.cookies()).filter((c) => c.name.includes("-auth-token"));
    expect(tokens.length).toBeGreaterThan(0);
    expect(tokens.every((c) => c.httpOnly)).toBe(true);
  });

  test("signing out closes the protected pages", async ({ page }) => {
    await signIn(page);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("a comma used as a decimal point is refused", async ({ page }) => {
    await signIn(page);
    await fillTransfer(page, "1,5");
    await expect(page.getByText("Enter an amount above zero")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Review transfer" })).toBeHidden();
  });

  test("a session that ends before Send is reported as such", async ({ page, context }) => {
    await signIn(page);
    await fillTransfer(page, "1");
    await expect(page.getByRole("heading", { name: "Review transfer" })).toBeVisible();
    await context.clearCookies();
    await page.getByRole("button", { name: /^Send/ }).click();
    await expect(page.getByText("Your session has ended")).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(page.getByText("couldn't confirm")).toBeHidden();
  });

  test("a session that ends before Review is reported as such", async ({ page, context }) => {
    await signIn(page);
    await page.goto("/transfer");
    const own = page.getByLabel("Or pick one of your accounts");
    await own.selectOption((await own.locator("option").nth(1).getAttribute("value"))!);
    await page.getByLabel("Amount (₹)").fill("1");
    await context.clearCookies();
    await page.getByRole("button", { name: "Review transfer" }).click();
    await expect(page.getByText("Your session has ended")).toBeVisible();
  });

  test("a transfer reaches the receipt and the history", async ({ page }) => {
    test.skip(!process.env.E2E_ALLOW_WRITES, "Moves ₹1 between the test user's accounts. Set E2E_ALLOW_WRITES=1.");
    await signIn(page);
    await fillTransfer(page, "1");
    await page.getByRole("button", { name: /^Send/ }).click();
    await expect(page).toHaveURL(/\/transfer\/receipt\/TRF-/);
    const reference = page.url().split("/").pop()!;
    await page.goto("/transactions");
    await expect(page.getByText(reference).first()).toBeAttached();
  });
});
