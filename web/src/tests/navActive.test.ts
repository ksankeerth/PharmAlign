import { describe, expect, it } from "vitest";
import { activeNavItem } from "../app/Shell";

const CASE_NAV = ["/cases", "/cases/spot-checks", "/cases/decisions", "/admin/library", "/admin/kb-search", "/watch/notices", "/notifications"];
const ADMIN_NAV = ["/admin/library", "/admin/simulations", "/admin/simulations/compare", "/audit", "/audit/cases", "/audit/verify", "/owner/packs"];

describe("activeNavItem", () => {
  it("keeps Cases lit on a case and its tabs", () => {
    expect(activeNavItem("/cases", CASE_NAV)).toBe("/cases");
    expect(activeNavItem("/cases/CASE-1047", CASE_NAV)).toBe("/cases");
    expect(activeNavItem("/cases/CASE-1047/checks/cr-1", CASE_NAV)).toBe("/cases");
  });
  it("prefers the longest match", () => {
    expect(activeNavItem("/cases/decisions/dec-1037", CASE_NAV)).toBe("/cases/decisions");
    expect(activeNavItem("/cases/spot-checks", CASE_NAV)).toBe("/cases/spot-checks");
    expect(activeNavItem("/admin/simulations/compare", ADMIN_NAV)).toBe("/admin/simulations/compare");
    expect(activeNavItem("/audit/cases/CASE-1046", ADMIN_NAV)).toBe("/audit/cases");
    expect(activeNavItem("/owner/packs/pv-ae-4/diff", ADMIN_NAV)).toBe("/owner/packs");
  });
  it("lights the library for a cited source, and nothing for an unknown page", () => {
    expect(activeNavItem("/knowledge/E-S25", CASE_NAV)).toBe("/admin/library");
    expect(activeNavItem("/ui-kit", CASE_NAV)).toBeNull();
  });
  it("does not match a sibling that only shares a prefix", () => {
    expect(activeNavItem("/cases-archive", CASE_NAV)).toBeNull();
  });
});
