import type { ModuleBoundaryDescriptor } from "@/types/common";

export type UserAccountStatus = "ACTIVE" | "SUSPENDED" | "DEACTIVATED";

export const USERS_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "users",
  name: "Users & Identity Profiles",
  boundedContext:
    "Global human identity, locale preferences (bn-BD / en-BD), contact channels, and account lifecycle.",
  status: "foundation_boundary",
  ownsTables: ["users", "user_preferences"],
});
