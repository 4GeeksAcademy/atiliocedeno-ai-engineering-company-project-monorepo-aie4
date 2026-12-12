import { describe, expect, test } from "@jest/globals";
import {
  filterAppointmentsByStatus,
  filterClaims,
  groupClaimsBy,
  sortAppointmentsByDate,
  sortClaimsById,
} from "../../src/utils/collections";
import {
  binarySearchClaimById,
  findClaimById,
  findClinicianById,
} from "../../src/utils/search";
import {
  calculateDenialRate,
  denialRateByLocation,
  denialRateByPayer,
  flagHighDenialPayers,
  calculateNoShowCost,
  noShowRateByLocation,
  flagHighNoShowLocations,
  generateCMEReport,
  getCliniciansAtRisk,
  getCliniciansWithExpiringLicences,
  getCMEReportByClinician,
} from "../../src/utils/transformations";
import {
  isDenialRateAboveThreshold,
  isNoShowRateAboveThreshold,
  validateClaim,
  validateClinician,
} from "../../src/utils/validations";
import type { Appointment, Claim, Clinician, Location } from "../../src/types/models";

const claim = (overrides: Partial<Claim> = {}): Claim => ({
  claimId: "CLM-1", patientId: "HC-Ab1234", locationId: "Austin", serviceType: "primary_care",
  payerName: "Payer A", payerId: "PA", submissionDate: "2025-01-01", claimAmount: 100,
  status: "approved", resubmitted: false, ...overrides,
});
const appointment = (overrides: Partial<Appointment> = {}): Appointment => ({
  appointmentId: "APT-1", patientId: "HC-Ab1234", locationId: "Austin", serviceType: "primary_care",
  scheduledDate: "2025-01-01", scheduledTime: "09:00", status: "scheduled", ...overrides,
});
const clinician = (overrides: Partial<Clinician> = {}): Clinician => ({
  clinicianId: "C-1", firstName: "Alex", lastName: "Rivera", role: "physician", locationId: "Austin",
  licenceState: "TX", licenceExpiryDate: "2026-06-30", cmeHoursRequired: 40, cmeHoursLogged: 20,
  cmeYearStartDate: "2025-01-01", ...overrides,
});
const location: Location = {
  locationId: "Austin", name: "Austin", city: "Austin", stateOrCountry: "TX", country: "US", phone: "555",
  averageConsultationFee: { primary_care: 100, chronic_disease: 120, preventive: 80, specialist: 150,
    womens_health: 130, paediatric: 90, mental_health: 110 },
};

describe("collections", () => {
  test("filters claims by all supplied fields without mutating input", () => {
    const input = [claim(), claim({ claimId: "CLM-2", status: "denied", payerName: "Payer B" })];
    const original = [...input];
    expect(filterClaims(input, { status: "denied", payerName: "Payer B" })).toEqual([input[1]]);
    expect(filterClaims(input, {})).toEqual(input);
    expect(input).toEqual(original);
  });
  test("filters appointment statuses and returns empty for no requested statuses", () => {
    const input = [appointment(), appointment({ appointmentId: "APT-2", status: "no_show" })];
    expect(filterAppointmentsByStatus(input, ["no_show"])).toEqual([input[1]]);
    expect(filterAppointmentsByStatus(input, [])).toEqual([]);
  });
  test("sorts claim IDs numerically in both directions and preserves source order", () => {
    const input = [claim({ claimId: "CLM-10" }), claim({ claimId: "CLM-2" })];
    expect(sortClaimsById(input, "asc").map((c) => c.claimId)).toEqual(["CLM-2", "CLM-10"]);
    expect(sortClaimsById(input, "desc").map((c) => c.claimId)).toEqual(["CLM-10", "CLM-2"]);
    expect(input.map((c) => c.claimId)).toEqual(["CLM-10", "CLM-2"]);
  });
  test("sorts appointments chronologically without mutating the array", () => {
    const input = [appointment({ appointmentId: "later", scheduledDate: "2025-02-01" }), appointment({ appointmentId: "earlier" })];
    expect(sortAppointmentsByDate(input, "asc").map((a) => a.appointmentId)).toEqual(["earlier", "later"]);
    expect(sortAppointmentsByDate(input, "desc").map((a) => a.appointmentId)).toEqual(["later", "earlier"]);
    expect(input[0].appointmentId).toBe("later");
  });
  test("groups claims by selected field and handles empty input", () => {
    expect(groupClaimsBy([claim(), claim({ claimId: "CLM-2", payerName: "Payer B" })], "payerName")).toEqual({ "Payer A": [claim()], "Payer B": [claim({ claimId: "CLM-2", payerName: "Payer B" })] });
    expect(groupClaimsBy([], "status")).toEqual({});
  });
});

describe("search", () => {
  test("finds claim and clinician IDs and returns null when absent", () => {
    expect(findClaimById([claim()], "CLM-1")?.claimId).toBe("CLM-1");
    expect(findClaimById([], "none")).toBeNull();
    const person = clinician();
    expect(findClinicianById([person], "C-1")).toBe(person);
    expect(findClinicianById([], "none")).toBeNull();
  });
  test("binary search reports index or -1 for missing and empty inputs", () => {
    const sorted = [claim({ claimId: "CLM-1" }), claim({ claimId: "CLM-2" }), claim({ claimId: "CLM-10" })];
    expect(binarySearchClaimById(sorted, "CLM-2")).toBe(1);
    expect(binarySearchClaimById(sorted, "missing")).toBe(-1);
    expect(binarySearchClaimById([], "CLM-1")).toBe(-1);
  });
  test("records the known ordering mismatch for numeric-looking IDs", () => {
    const naturalSorted = sortClaimsById([claim({ claimId: "CLM-10" }), claim({ claimId: "CLM-2" })], "asc");
    expect(binarySearchClaimById(naturalSorted, "CLM-10")).toBe(-1);
  });
});

describe("transformations", () => {
  test("calculates denial rates, payer/location breakdowns, and threshold flags", () => {
    const claims = [claim({ status: "denied" }), claim({ claimId: "2", status: "approved", payerName: "B", locationId: "Miami" })];
    expect(calculateDenialRate(claims)).toBe(50);
    expect(denialRateByPayer(claims)).toEqual({ "Payer A": 100, B: 0 });
    expect(denialRateByLocation(claims)).toEqual({ Austin: 100, Miami: 0 });
    expect(flagHighDenialPayers(claims, 50)).toEqual(["Payer A"]);
    expect(() => calculateDenialRate([])).toThrow();
    expect(flagHighDenialPayers([])).toEqual([]);
  });
  test("calculates no-show cost/rates and applies strict thresholds", () => {
    const rows = [
      appointment({ status: "no_show", scheduledDate: "2025-01-05" }),
      appointment({ appointmentId: "APT-2", status: "scheduled", scheduledDate: "2025-01-01" }),
      appointment({ appointmentId: "APT-3", status: "no_show", locationId: "Other", scheduledDate: "2025-01-05" }),
      appointment({ appointmentId: "APT-4", status: "no_show", scheduledDate: "2024-12-01" }),
    ];
    expect(calculateNoShowCost(rows, location, "2025-01-05")).toBe(100);
    expect(calculateNoShowCost([], location, "2025-01-05")).toBe(0);
    expect(noShowRateByLocation(rows)).toEqual({ Austin: 66.67, Other: 100 });
    expect(flagHighNoShowLocations(rows, 75)).toEqual(["Other"]);
  });
  test("generates CME reports, risk/licence views, and clinician lookup map", () => {
    const people = [clinician({ cmeHoursLogged: 5 }), clinician({ clinicianId: "C-2", cmeHoursLogged: 40, licenceExpiryDate: "2025-02-01" })];
    const report = generateCMEReport(people, "2025-07-01")[0];
    expect(report).toMatchObject({ fullName: "Alex Rivera", hoursRemaining: 35, complianceStatus: "at_risk" });
    expect(generateCMEReport([], "2025-07-01")).toEqual([]);
    expect(getCliniciansAtRisk(people, "2025-07-01").map((p) => p.clinicianId)).toEqual(["C-1"]);
    expect(getCliniciansWithExpiringLicences(people, "2025-01-01", 31).map((p) => p.clinicianId)).toEqual(["C-2"]);
    expect(getCMEReportByClinician(people, "2025-07-01")["C-1"]).toEqual(report);
  });
});

describe("validations", () => {
  test("validates claim and returns multiple errors for invalid data", () => {
    expect(validateClaim(claim(), ["Austin"])).toEqual({ valid: true, errors: [] });
    const invalid = validateClaim(claim({ claimAmount: 0, locationId: "Unknown", status: "denied", patientId: "bad" }), []);
    expect(invalid.valid).toBe(false);
    expect(invalid.errors).toHaveLength(4);
  });
  test("validates clinician role, licence date and CME bounds", () => {
    expect(validateClinician(clinician({ licenceExpiryDate: "2027-06-30" }))).toEqual({ valid: true, errors: [] });
    const result = validateClinician(clinician({ role: "invalid" as Clinician["role"], cmeHoursLogged: -1, licenceExpiryDate: "bad" }));
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(3);
  });
  test("uses strict greater-than threshold comparisons", () => {
    expect(isDenialRateAboveThreshold(8)).toBe(false);
    expect(isDenialRateAboveThreshold(8.01)).toBe(true);
    expect(isNoShowRateAboveThreshold(20)).toBe(false);
    expect(isNoShowRateAboveThreshold(20.01)).toBe(true);
  });
});