import { describe, expect, it } from "vitest";
import {
  computePatientProfileCompletion,
  hashFamilyInvitationToken,
} from "@/modules/patients";

describe("STEP 07B Patient Profile Completion & Invitation Token Helpers", () => {
  it("computes profile completion percentage and missing fields accurately", () => {
    const partial = computePatientProfileCompletion({
      fullName: "Synthetic Adult",
      dateOfBirth: new Date("1990-01-01T00:00:00.000Z"),
      biologicalSex: "PREFER_NOT_TO_SAY",
      bloodGroup: "UNKNOWN",
      phone: null,
      addressLine: null,
      district: null,
      emergencyContactsCount: 0,
    });
    expect(partial.percent).toBe(25);
    expect(partial.missingFields).toContain("emergencyContact");
    expect(partial.missingFields).toContain("bloodGroup");

    const complete = computePatientProfileCompletion({
      fullName: "Synthetic Adult",
      dateOfBirth: new Date("1990-01-01T00:00:00.000Z"),
      biologicalSex: "FEMALE",
      bloodGroup: "O_POS",
      phone: "+8801700000001",
      addressLine: "Dhanmondi, Dhaka",
      district: "Dhaka",
      emergencyContactsCount: 1,
    });
    expect(complete.percent).toBe(100);
    expect(complete.missingFields).toEqual([]);
  });

  it("hashes family invitation tokens deterministically using SHA-256 without storing plaintext", () => {
    const raw = "synthetic_family_invite_token_0123456789abcdef";
    const hash1 = hashFamilyInvitationToken(raw);
    const hash2 = hashFamilyInvitationToken(raw);
    expect(hash1).toBe(hash2);
    expect(hash1).toHaveLength(64);
    expect(hash1).not.toContain(raw);
  });
});
