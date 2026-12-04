import { expect, test, type Page } from "@playwright/test";
import type { DemoPerson } from "../../src/api/types";
import { PEOPLE } from "../helpers";

test.use({ storageState: { cookies: [], origins: [] } });

const officer: DemoPerson = { person_id: PEOPLE.alex, display_name: "Alex", view: "case_officer", description: null };
const admin: DemoPerson = { person_id: PEOPLE.jordan, display_name: "Jordan", view: "platform_admin", description: null };
const workspace = { id: "ws-ae", name: "United Arab Emirates", mode: "simulation" };

async function mockApi(page: Page, start: DemoPerson) {
  let person = start;
  const session = () => ({ ...person, is_demo: true, workspace });
  // Anything not listed below is an empty list. Routes added later win over this one.
  await page.route("**/api/v1/**", (r) => r.fulfill({ json: { items: [] } }));
  await page.route("**/api/v1/me", (r) => r.fulfill({ json: session() }));
  await page.route("**/api/v1/demo-people", (r) => r.fulfill({ json: { items: [officer, admin] } }));
  await page.route("**/api/v1/workspaces", (r) => r.fulfill({ json: { items: [workspace] } }));
  const documents = [{ id: "law", title: "Example medicines law", doc_type: "law" }]
    .map((doc) => ({ ...doc, issuer: "Example authority", jurisdiction: "UAE", language: "en", shelf: "country", latest_version_id: doc.id }));
  await page.route("**/api/v1/documents?*", (r) => {
    const query = new URL(r.request().url()).searchParams;
    return r.fulfill({ json: { items: query.has("due_for_check") || query.has("review_status") ? [] : documents } });
  });
  await page.route("**/ws-ae/adoptions?*", (r) => r.fulfill({ json: { items: [{ document_version_id: "law", legal_status: "in_force" }] } }));
  await page.route("**/api/v1/session/view-as", (r) => {
    person = r.request().postDataJSON().person_id === PEOPLE.jordan ? admin : officer;
    return r.fulfill({ json: session() });
  });
}

test("a case officer takes the tour on a first visit and can replay it", async ({ page }) => {
  await mockApi(page, officer);
  await page.goto("/notifications");

  const welcome = page.getByRole("dialog", { name: "Welcome to your workspace" });
  await expect(welcome).toBeVisible();
  await expect(welcome).toHaveAttribute("aria-modal", "true");
  await expect(welcome).toContainText("1 / 6");
  await expect(page.locator(".tour-backdrop")).toHaveCSS("backdrop-filter", /blur\(/);
  await welcome.getByRole("button", { name: "Start the tour" }).click();

  // Step 2: the case queue is spotlit and the others are dimmed.
  const tip = page.getByRole("dialog", { name: "Review your cases" });
  await expect(tip).toBeVisible();
  await expect(page).toHaveURL(/\/cases$/);
  await expect(page.locator('[data-tour="case-queue"]')).toHaveClass(/tour-target/);
  await expect(tip).toContainText("Why it matters:");
  await expect(tip).toContainText("2 / 6");
  await expect(page.locator(".tour-backdrop")).toHaveCSS("clip-path", /polygon/);

  // Next and Back.
  await tip.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByRole("dialog", { name: "See what happened, and who did it" })).toBeVisible();
  await page.getByRole("button", { name: "Previous step" }).click();
  await expect(page.getByRole("dialog", { name: "Review your cases" })).toBeVisible();

  // The chapters pill lists the chapters and jumps to one.
  const pill = page.getByRole("button", { name: /Your cases/ });
  await pill.click();
  const chapters = page.getByRole("group", { name: "Tour chapters" });
  await expect(chapters).toContainText("Your tour");
  await expect(chapters).toContainText("2 / 6");
  await chapters.getByRole("button", { name: "Policy documents" }).click();
  await expect(page.getByRole("dialog", { name: "Read the policy documents" })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/library$/);
  await expect(page.locator('[data-tour="library"]')).toHaveClass(/tour-target/);

  // The last step ends on the case queue, and the tour does not come back after a reload.
  await page.getByRole("button", { name: "Next step" }).click();
  const ready = page.getByRole("dialog", { name: "You are ready" });
  await expect(ready).toContainText("6 / 6");
  await ready.getByRole("button", { name: "Go to my cases" }).click();
  await expect(page).toHaveURL(/\/cases$/);
  await expect(page.locator(".tour-backdrop")).toHaveCount(0);
  await page.reload();
  await expect(page.locator('[data-tour="case-queue"]')).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Settings replays it, "Take the tour again" restarts at the first step, and Escape closes it.
  const settings = page.getByRole("button", { name: "Settings" });
  await settings.click();
  await page.getByRole("menuitem", { name: "Take the tour" }).click();
  await expect(page.getByRole("dialog", { name: "Welcome to your workspace" })).toBeVisible();
  await page.getByRole("button", { name: "Start the tour" }).click();
  await page.getByRole("button", { name: /Your cases/ }).click();
  await page.getByRole("button", { name: "Ready to start" }).click();
  await page.getByRole("button", { name: "Take the tour again" }).click();
  await expect(page.getByRole("dialog", { name: "Welcome to your workspace" })).toContainText("1 / 6");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(settings).toBeFocused();
});

test("leaving the tour's page ends it", async ({ page }) => {
  await mockApi(page, officer);
  await page.goto("/cases");
  await page.getByRole("button", { name: "Start the tour" }).click();
  await expect(page.getByRole("dialog", { name: "Review your cases" })).toBeVisible();
  await page.getByRole("link", { name: "Notifications" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("an admin gets the admin tour, and Maybe later remembers", async ({ page }) => {
  await mockApi(page, admin);
  await page.goto("/notifications");
  const welcome = page.getByRole("dialog", { name: "Welcome, admin" });
  await expect(welcome).toContainText("1 / 8");
  await welcome.getByRole("button", { name: "Start the tour" }).click();
  await expect(page.getByRole("dialog", { name: "Keep the library right" })).toContainText("2 / 8");
  await expect(page).toHaveURL(/\/owner\/documents$/);
  await page.getByRole("button", { name: "Skip tour" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.evaluate((id) => localStorage.removeItem(`pharmalign.tour.${id}`), PEOPLE.jordan);
  await page.goto("/notifications");
  await page.getByRole("dialog", { name: "Welcome, admin" }).getByRole("button", { name: "Maybe later" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Notifications", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("menuitem", { name: "Take the tour" })).toBeVisible();
});
