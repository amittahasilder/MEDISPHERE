import type { UiLocale } from "./auth-messages";

export interface WorkspaceUiCopy {
  readonly workspacesTitle: string;
  readonly workspacesSubtitle: string;
  readonly personalWorkspaceLabel: string;
  readonly switchToPersonal: string;
  readonly switchToOrg: string;
  readonly activeBadge: string;
  readonly onboardingTitle: string;
  readonly onboardingSubtitle: string;
  readonly settingsTitle: string;
  readonly branchesTitle: string;
  readonly membersTitle: string;
  readonly invitationsTitle: string;
  readonly adminOrgsTitle: string;
  readonly adminDoctorsTitle: string;
  readonly adminSecurityTitle: string;
  readonly mfaRequiredNotice: string;
  readonly emptyList: string;
  readonly loadingText: string;
  readonly confirmActionPrompt: string;
  readonly submitButton: string;
}

const EN_COPY: WorkspaceUiCopy = {
  workspacesTitle: "Workspaces & Active Context",
  workspacesSubtitle:
    "Switch safely between your personal patient/doctor identity and verified healthcare organization workspaces.",
  personalWorkspaceLabel: "Personal Workspace (Patient / Doctor Identity)",
  switchToPersonal: "Switch to Personal Workspace",
  switchToOrg: "Activate Workspace",
  activeBadge: "Active",
  onboardingTitle: "Organization Onboarding",
  onboardingSubtitle:
    "Submit healthcare facility and licensing details for compliance verification. Workspaces require MFA compliance review before activation.",
  settingsTitle: "Organization Settings",
  branchesTitle: "Organization Branches",
  membersTitle: "Staff Membership & Ownership",
  invitationsTitle: "Organization Staff Invitations",
  adminOrgsTitle: "Compliance Queue — Organizations",
  adminDoctorsTitle: "Compliance Queue — Doctor BMDC Verification",
  adminSecurityTitle: "Platform Roles & Security Audit Trail",
  mfaRequiredNotice:
    "Two-factor authentication (MFA) verification on your active session is required for privileged administration actions.",
  emptyList: "No records found yet.",
  loadingText: "Processing request...",
  confirmActionPrompt: "Please confirm you want to perform this sensitive action.",
  submitButton: "Save & Submit",
};

const BN_COPY: WorkspaceUiCopy = {
  workspacesTitle: "ওয়ার্কস্পেস ও সক্রিয় পরিবেশ",
  workspacesSubtitle:
    "আপনার ব্যক্তিগত রোগী/চিকিৎসক পরিচয় এবং অনুমোদিত স্বাস্থ্যসেবা প্রতিষ্ঠানের মধ্যে নিরাপদে পরিবর্তন করুন।",
  personalWorkspaceLabel: "ব্যক্তিগত ওয়ার্কস্পেস (রোগী / চিকিৎসক পরিচয়)",
  switchToPersonal: "ব্যক্তিগত ওয়ার্কস্পেসে ফিরুন",
  switchToOrg: "ওয়ার্কস্পেস সক্রিয় করুন",
  activeBadge: "সক্রিয়",
  onboardingTitle: "প্রতিষ্ঠান অনবোর্ডিং আবেদন",
  onboardingSubtitle:
    "কমপ্লায়েন্স যাচাইয়ের জন্য প্রতিষ্ঠানের নিবন্ধন ও লাইসেন্স তথ্য জমা দিন।",
  settingsTitle: "প্রতিষ্ঠানের সেটিংস",
  branchesTitle: "প্রতিষ্ঠানের শাখা ব্যবস্থাপনা",
  membersTitle: "স্টাফ সদস্য ও মালিকানা",
  invitationsTitle: "স্টাফ আমন্ত্রণ ব্যবস্থাপনা",
  adminOrgsTitle: "কমপ্লায়েন্স কিউ — প্রতিষ্ঠান",
  adminDoctorsTitle: "কমপ্লায়েন্স কিউ — চিকিৎসক বিএমডিসি যাচাইকরণ",
  adminSecurityTitle: "প্ল্যাটফর্ম রোল ও সিকিউরিটি অডিট লগ",
  mfaRequiredNotice:
    "প্রশাসনিক ও কমপ্লায়েন্স কার্যক্রমের জন্য বর্তমান সেশনে টু-ফ্যাক্টর (MFA) যাচাইকরণ বাধ্যতামূলক।",
  emptyList: "এখনও কোনো তথ্য পাওয়া যায়নি।",
  loadingText: "অনুরোধ প্রক্রিয়া চলছে...",
  confirmActionPrompt: "এই গুরুত্বপূর্ণ কাজটি নিশ্চিত করতে অনুমোদন করুন।",
  submitButton: "সংরক্ষণ ও জমা দিন",
};

export function getWorkspaceUiCopy(locale: UiLocale): WorkspaceUiCopy {
  return locale === "bn" ? BN_COPY : EN_COPY;
}
