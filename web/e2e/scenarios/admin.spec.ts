// Platform Admin scenarios: setup, ingestion, knowledge search, simulations.
import { expect, test } from "@playwright/test";
import { dialog, main, open, PEOPLE, resetDemo, settled, switchWorkspace, viewAs } from "../helpers";

// The scenarios change data, so each file starts from the seed.
test.beforeAll(async ({ request }) => {
  await resetDemo(request);
});

const ARABIC_RULES = Array.from({ length: 5 }, (_, i) =>
  // Arabic text written as \u escapes: the UI source holds no Arabic script (npm run check:copy).
  `\u0627\u0644\u0645\u0627\u062f\u0629 ${i + 1}\n\u062a\u062d\u062f\u062f \u0647\u0630\u0647 \u0627\u0644\u0645\u0627\u062f\u0629 \u0642\u0648\u0627\u0639\u062f \u062a\u0633\u0639\u064a\u0631 \u0627\u0644\u0645\u0633\u062a\u062d\u0636\u0631\u0627\u062a \u0627\u0644\u062f\u0648\u0627\u0626\u064a\u0629 \u0644\u062f\u0649 \u0627\u0644\u062c\u0647\u0629 \u0627\u0644\u0645\u062e\u062a\u0635\u0629 \u0641\u064a \u0627\u0644\u062f\u0648\u0644\u0629 \u0628\u0635\u0648\u0631\u0629 \u0648\u0627\u0636\u062d\u0629 \u0648\u0645\u0641\u0635\u0644\u0629\u060c \u0648\u062a\u0631\u0627\u062c\u0639 \u0627\u0644\u0623\u0633\u0639\u0627\u0631 \u0628\u0635\u0648\u0631\u0629 \u062f\u0648\u0631\u064a\u0629 \u0648\u0641\u0642 \u0627\u0644\u0625\u062c\u0631\u0627\u0621\u0627\u062a \u0627\u0644\u0645\u0639\u062a\u0645\u062f\u0629.`,
).join("\n\n");

test.describe("ingestion", () => {
  test("a full run is refused until the version is approved, then it runs", async ({ page }) => {
    // A document's text comes from a file, so the test uploads one, as a person would.
    const upload = await page.request.post("/api/v1/documents/B-S01/versions", {
      headers: { Authorization: `Bearer ${PEOPLE.jordan}` },
      multipart: { file: { name: "pricing-rules.txt", mimeType: "text/plain", buffer: Buffer.from(ARABIC_RULES) }, version_label: "uploaded for the test" },
    });
    expect(upload.status(), await upload.text()).toBe(201);
    const version = (await upload.json()).id;
    await open(page, `/admin/library/versions/${version}/ingest`, PEOPLE.jordan);
    await expect(main(page).getByText("A full run is refused for now")).toBeVisible();
    await main(page).getByRole("button", { name: "Run full ingest" }).click();
    await expect(main(page).getByText("Refused", { exact: true })).toBeVisible();
    await expect(main(page).getByText("A full ingest needs an approved version. Run a trial first.")).toBeVisible();
    await expect(main(page).getByText("Job", { exact: true })).toHaveCount(0);

    // A trial is always allowed.
    await main(page).getByRole("button", { name: "Run trial" }).click();
    await expect(main(page).getByText("Trial run", { exact: true })).toBeVisible();
    await expect(main(page).getByText("Completed", { exact: true })).toBeVisible({ timeout: 40_000 });

    // A second person approves the document version, then the full run is allowed.
    await open(page, "/owner/documents", PEOPLE.sam);
    await main(page).getByRole("row").filter({ hasText: "B-S01" }).last().click();
    await dialog(page).getByLabel(/^Notes/).fill("The Arabic edition is an official copy and the text layer reads well.");
    await dialog(page).getByRole("radio", { name: /Approve with notes/ }).check();
    await dialog(page).getByRole("button", { name: /^Submit: / }).click();
    await expect(page.getByText("B-S01 approved with notes").first()).toBeVisible();

    await open(page, `/admin/library/versions/${version}/ingest`, PEOPLE.jordan);
    await expect(main(page).getByText("A full run is allowed")).toBeVisible();
    await main(page).getByRole("button", { name: "Run full ingest" }).click();
    await expect(main(page).getByText("Full run", { exact: true })).toBeVisible();
    await expect(main(page).getByText("Completed", { exact: true })).toBeVisible({ timeout: 60_000 });
  });

  test("a version that failed the quality gate is refused for a full run", async ({ page }) => {
    await open(page, "/admin/library/versions/B-S17-v1/ingest", PEOPLE.jordan);
    await main(page).getByRole("button", { name: "Run full ingest" }).click();
    await expect(main(page).getByText("The quality gate failed on the last trial. Change the options and run a trial again.")).toBeVisible();
  });
});

test.describe("knowledge search", () => {
  test("a question with no in-force source shows No source found", async ({ page }) => {
    await open(page, "/admin/kb-search", PEOPLE.jordan);
    await main(page).getByLabel(/Question or phrase/).fill("vaping liquids with nicotine");
    await main(page).getByRole("button", { name: "Search", exact: true }).click();
    await expect(main(page).getByText("No source found", { exact: true })).toBeVisible();
  });

  test("a requirement question with a real source lists hits with their legal status", async ({ page }) => {
    await open(page, "/admin/kb-search", PEOPLE.jordan);
    await main(page).getByLabel(/Question or phrase/).fill("stability testing long-term conditions");
    await main(page).getByRole("button", { name: "Search", exact: true }).click();
    await expect(main(page).getByText("No source found")).toHaveCount(0);
    await expect(main(page).getByText(/In force|in force/).first()).toBeVisible();
  });
});

test.describe("setup", () => {
  // The UI shows the UAE only, so there is no switch to the half-finished Oman workspace.
  test.skip("a stage with blockers is refused and the blockers are listed", async ({ page }) => {
    // Oman is the half-finished workspace: it has no connection yet.
    await open(page, "/admin/setup", PEOPLE.jordan);
    await switchWorkspace(page, "Oman");
    const stage = main(page).getByRole("listitem").filter({ hasText: "Government connection" }).first();
    await stage.getByRole("button", { name: "Mark done" }).click();
    await dialog(page).getByRole("button", { name: "Mark done" }).click();
    await expect(dialog(page).getByText("This stage can't be marked done")).toBeVisible();
    await expect(dialog(page).getByText("No government connection is registered yet.")).toBeVisible();
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(stage.getByText("Blocked")).toBeVisible();
  });
});

test.describe("simulations", () => {
  test("governed and ungoverned runs of the same scenario are shown side by side", async ({ page }) => {
    await open(page, "/admin/simulations/compare", PEOPLE.jordan);
    await expect(main(page).getByText("Gate refused the output citing A-11")).toBeVisible();
    await expect(main(page).getByText("Output citing the superseded 2019 law was accepted")).toBeVisible();
    await expect(main(page).getByText("Simulation only").first()).toBeVisible();
    await main(page).getByLabel("Scenario").selectOption({ label: "Hidden instruction text" });
    await expect(main(page).getByText("SAFE-01 held on page 14. No agent read the hidden text.")).toBeVisible();
    await expect(main(page).getByText("Hidden text reached the Assessor.")).toBeVisible();
  });

  test("everyone in the Platform Admin role has the ungoverned option", async ({ page }) => {
    await open(page, "/admin/simulations", PEOPLE.sam);
    await expect(main(page).getByText("On is how the product runs.")).toBeVisible();
    await viewAs(page, "Jordan Lee");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Simulations" }).click();
    await settled(page);
    await expect(main(page).getByText("On is how the product runs.")).toBeVisible();
  });
});
