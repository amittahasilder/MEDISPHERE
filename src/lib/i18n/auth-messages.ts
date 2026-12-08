export type UiLocale = "en" | "bn";

export const LOCALE_COOKIE_NAME = "ms_locale" as const;

export function normalizeUiLocale(raw: string | null | undefined): UiLocale {
  if (!raw) return "en";
  const lower = raw.trim().toLowerCase();
  if (lower === "bn" || lower === "bn-bd" || lower === "bn_bd") {
    return "bn";
  }
  return "en";
}

export interface AuthDictionary {
  readonly brandTagline: string;
  readonly switchLanguageLabel: string;
  readonly navHome: string;
  readonly navLogin: string;
  readonly navRegister: string;
  readonly navAccount: string;
  readonly navWorkspaces: string;
  readonly navSecurity: string;
  readonly navSessions: string;
  readonly signOut: string;
  readonly loading: string;
  readonly showPassword: string;
  readonly hidePassword: string;
  readonly emailLabel: string;
  readonly passwordLabel: string;
  readonly confirmPasswordLabel: string;
  readonly fullNameLabel: string;
  readonly adultConfirmLabel: string;
  readonly noChildSignupNotice: string;
  readonly loginTitle: string;
  readonly loginSubtitle: string;
  readonly loginSubmit: string;
  readonly forgotPasswordLink: string;
  readonly createAccountLink: string;
  readonly googleDisabledNotice: string;
  readonly googleSignInButton: string;
  readonly mfaChallengeTitle: string;
  readonly mfaCodeLabel: string;
  readonly mfaUseBackupCode: string;
  readonly mfaUseTotpCode: string;
  readonly mfaVerifySubmit: string;
  readonly registerHubTitle: string;
  readonly registerHubSubtitle: string;
  readonly registerPatientTitle: string;
  readonly registerPatientDesc: string;
  readonly registerDoctorTitle: string;
  readonly registerDoctorDesc: string;
  readonly registerDoctorDisclaimer: string;
  readonly registerOrgTitle: string;
  readonly registerOrgDesc: string;
  readonly registerOrgDisclaimer: string;
  readonly registerSubmit: string;
  readonly registerSubmittedMessage: string;
  readonly bmdcLabel: string;
  readonly specialtyLabel: string;
  readonly orgNameLabel: string;
  readonly orgTypeLabel: string;
  readonly verifyEmailTitle: string;
  readonly verifyEmailSubtitle: string;
  readonly resendVerificationTitle: string;
  readonly resendVerificationSubmit: string;
  readonly forgotPasswordTitle: string;
  readonly forgotPasswordSubtitle: string;
  readonly forgotPasswordSubmit: string;
  readonly resetPasswordTitle: string;
  readonly resetPasswordSubtitle: string;
  readonly resetPasswordSubmit: string;
  readonly accountTitle: string;
  readonly securityTitle: string;
  readonly sessionsTitle: string;
  readonly passwordRulesTitle: string;
  readonly passwordRuleLength: string;
  readonly passwordRuleUpper: string;
  readonly passwordRuleLower: string;
  readonly passwordRuleDigit: string;
  readonly passwordRuleSymbol: string;
}

const EN_DICTIONARY: AuthDictionary = {
  brandTagline: "Bangladesh-first AI Healthcare SaaS Platform",
  switchLanguageLabel: "বাংলা",
  navHome: "Status",
  navLogin: "Sign In",
  navRegister: "Register",
  navAccount: "Account",
  navWorkspaces: "Workspaces",
  navSecurity: "Security",
  navSessions: "Sessions",
  signOut: "Sign Out",
  loading: "Processing...",
  showPassword: "Show",
  hidePassword: "Hide",
  emailLabel: "Email address",
  passwordLabel: "Password",
  confirmPasswordLabel: "Confirm password",
  fullNameLabel: "Full name",
  adultConfirmLabel:
    "I confirm I am at least 18 years old (guardian-managed child profiles arrive in a future phase).",
  noChildSignupNotice:
    "Independent child registration is not enabled. Kids Zone, Adult Zone, and Senior Zone are patient experiences managed under adult/guardian accounts.",
  loginTitle: "Sign in to MediSphere",
  loginSubtitle:
    "Access your MediSphere account with verified database-backed session security.",
  loginSubmit: "Sign In",
  forgotPasswordLink: "Forgot password?",
  createAccountLink: "Create an account",
  googleDisabledNotice:
    "Google OAuth sign-in is currently disabled until verified server credentials are configured.",
  googleSignInButton: "Continue with Google",
  mfaChallengeTitle: "Two-Factor Verification Required",
  mfaCodeLabel: "6-digit authenticator code",
  mfaUseBackupCode: "Use a recovery code instead",
  mfaUseTotpCode: "Use authenticator app code instead",
  mfaVerifySubmit: "Verify & Sign In",
  registerHubTitle: "Create your MediSphere identity",
  registerHubSubtitle:
    "One secure global human identity supports patient care, clinician applications, and organization onboarding. Public registration never grants administrator or clinical privileges.",
  registerPatientTitle: "Patient Account",
  registerPatientDesc:
    "Create a verified adult patient identity. Supports future Adult, Senior, and guardian-managed family experiences.",
  registerDoctorTitle: "Doctor Application",
  registerDoctorDesc:
    "Submit an unverified healthcare professional application for future BMDC compliance review.",
  registerDoctorDisclaimer:
    "Important: Doctor registration creates an UNVERIFIED application only. Clinical privileges and verified doctor badges are never granted by registration or subscriptions.",
  registerOrgTitle: "Organization Onboarding",
  registerOrgDesc:
    "Submit a clinic, hospital, diagnostic center, or corporate health onboarding request pending verification.",
  registerOrgDisclaimer:
    "Important: Organization registration creates a pending onboarding request only. Full workspace privileges require verification.",
  registerSubmit: "Create Account",
  registerSubmittedMessage:
    "If your registration details are eligible, a single-use verification email has been dispatched.",
  bmdcLabel: "BMDC Registration Number (optional for review)",
  specialtyLabel: "Primary Specialty (optional)",
  orgNameLabel: "Organization Name",
  orgTypeLabel: "Organization Type",
  verifyEmailTitle: "Verify your email address",
  verifyEmailSubtitle:
    "Email verification is required before accessing protected MediSphere account features.",
  resendVerificationTitle: "Need a new verification link?",
  resendVerificationSubmit: "Send Verification Email",
  forgotPasswordTitle: "Reset your password",
  forgotPasswordSubtitle:
    "Enter your email address. If an eligible account exists, a single-use password reset link will be sent.",
  forgotPasswordSubmit: "Send Reset Link",
  resetPasswordTitle: "Choose a new password",
  resetPasswordSubtitle:
    "Resetting your password immediately revokes all existing sessions across devices.",
  resetPasswordSubmit: "Reset Password",
  accountTitle: "Account Overview",
  securityTitle: "Security & Multi-Factor Authentication",
  sessionsTitle: "Active Sessions & Devices",
  passwordRulesTitle: "Password requirements",
  passwordRuleLength: "At least 10 characters",
  passwordRuleUpper: "At least one uppercase letter (A-Z)",
  passwordRuleLower: "At least one lowercase letter (a-z)",
  passwordRuleDigit: "At least one number (0-9)",
  passwordRuleSymbol: "At least one symbol (!@#$...)",
};

const BN_DICTIONARY: AuthDictionary = {
  brandTagline: "বাংলাদেশ-কেন্দ্রিক এআই হেলথকেয়ার প্ল্যাটফর্ম",
  switchLanguageLabel: "English",
  navHome: "স্ট্যাটাস",
  navLogin: "সাইন ইন",
  navRegister: "নিবন্ধন",
  navAccount: "অ্যাকাউন্ট",
  navWorkspaces: "ওয়ার্কস্পেস",
  navSecurity: "নিরাপত্তা",
  navSessions: "সেশন",
  signOut: "সাইন আউট",
  loading: "প্রক্রিয়া চলছে...",
  showPassword: "দেখুন",
  hidePassword: "লুকান",
  emailLabel: "ইমেইল ঠিকানা",
  passwordLabel: "পাসওয়ার্ড",
  confirmPasswordLabel: "পাসওয়ার্ড নিশ্চিত করুন",
  fullNameLabel: "পূর্ণ নাম",
  adultConfirmLabel:
    "আমি নিশ্চিত করছি যে আমার বয়স কমপক্ষে ১৮ বছর (অভিভাবক-পরিচালিত শিশু প্রোফাইল পরবর্তী ধাপে যুক্ত হবে)।",
  noChildSignupNotice:
    "স্বাধীন শিশু নিবন্ধন চালু নেই। কিডস, অ্যাডাল্ট ও সিনিয়র জোন প্রাপ্তবয়স্ক/অভিভাবক অ্যাকাউন্টের অধীনে পরিচালিত হয়।",
  loginTitle: "MediSphere-এ সাইন ইন করুন",
  loginSubtitle:
    "ডাটাবেস-ভিত্তিক নিরাপদ সেশনের মাধ্যমে আপনার অ্যাকাউন্টে প্রবেশ করুন।",
  loginSubmit: "সাইন ইন",
  forgotPasswordLink: "পাসওয়ার্ড ভুলে গেছেন?",
  createAccountLink: "নতুন অ্যাকাউন্ট তৈরি করুন",
  googleDisabledNotice:
    "সার্ভার ক্রেডেনশিয়াল কনফিগার না হওয়া পর্যন্ত Google সাইন-ইন নিষ্ক্রিয় রয়েছে।",
  googleSignInButton: "Google দিয়ে চালিয়ে যান",
  mfaChallengeTitle: "টু-ফ্যাক্টর যাচাইকরণ প্রয়োজন",
  mfaCodeLabel: "৬-অঙ্কের অথেন্টিকেটর কোড",
  mfaUseBackupCode: "রিকভারি কোড ব্যবহার করুন",
  mfaUseTotpCode: "অথেন্টিকেটর অ্যাপ কোড ব্যবহার করুন",
  mfaVerifySubmit: "যাচাই ও সাইন ইন করুন",
  registerHubTitle: "MediSphere অ্যাকাউন্ট তৈরি করুন",
  registerHubSubtitle:
    "একটি নিরাপদ পরিচয়ের মাধ্যমে রোগী সেবা, চিকিৎসক আবেদন ও প্রতিষ্ঠান অনবোর্ডিং সমর্থিত। সাধারণ নিবন্ধন কখনোই অ্যাডমিন বা ক্লিনিক্যাল অনুমতি দেয় না।",
  registerPatientTitle: "রোগী অ্যাকাউন্ট",
  registerPatientDesc:
    "প্রাপ্তবয়স্ক রোগী অ্যাকাউন্ট তৈরি করুন এবং ইমেইল যাচাই সম্পন্ন করুন।",
  registerDoctorTitle: "চিকিৎসক আবেদন",
  registerDoctorDesc:
    "ভবিষ্যৎ বিএমডিসি (BMDC) যাচাইকরণের জন্য একটি অযাচাইকৃত চিকিৎসক আবেদন জমা দিন।",
  registerDoctorDisclaimer:
    "গুরুত্বপূর্ণ: চিকিৎসক নিবন্ধনে কেবল অযাচাইকৃত আবেদন তৈরি হয়। নিবন্ধন বা সাবস্ক্রিপশন কখনোই ক্লিনিক্যাল অনুমতি দেয় না।",
  registerOrgTitle: "প্রতিষ্ঠান অনবোর্ডিং",
  registerOrgDesc:
    "ক্লিনিক, হাসপাতাল, ডায়াগনস্টিক সেন্টার বা কর্পোরেট হেলথ অনবোর্ডিং অনুরোধ জমা দিন।",
  registerOrgDisclaimer:
    "গুরুত্বপূর্ণ: প্রতিষ্ঠান নিবন্ধনে কেবল যাচাই-অপেক্ষমাণ অনুরোধ তৈরি হয়।",
  registerSubmit: "অ্যাকাউন্ট তৈরি করুন",
  registerSubmittedMessage:
    "আপনার তথ্য উপযুক্ত হলে একবার ব্যবহারযোগ্য যাচাইকরণ ইমেইল পাঠানো হয়েছে।",
  bmdcLabel: "বিএমডিসি নিবন্ধন নম্বর (ঐচ্ছিক)",
  specialtyLabel: "বিশেষজ্ঞতা (ঐচ্ছিক)",
  orgNameLabel: "প্রতিষ্ঠানের নাম",
  orgTypeLabel: "প্রতিষ্ঠানের ধরন",
  verifyEmailTitle: "আপনার ইমেইল যাচাই করুন",
  verifyEmailSubtitle:
    "সুরক্ষিত অ্যাকাউন্ট ফিচার ব্যবহারের আগে ইমেইল যাচাইকরণ বাধ্যতামূলক।",
  resendVerificationTitle: "নতুন যাচাইকরণ লিংক প্রয়োজন?",
  resendVerificationSubmit: "যাচাইকরণ ইমেইল পাঠান",
  forgotPasswordTitle: "পাসওয়ার্ড রিসেট করুন",
  forgotPasswordSubtitle:
    "আপনার ইমেইল ঠিকানা দিন। যোগ্য অ্যাকাউন্ট থাকলে রিসেট লিংক পাঠানো হবে।",
  forgotPasswordSubmit: "রিসেট লিংক পাঠান",
  resetPasswordTitle: "নতুন পাসওয়ার্ড নির্ধারণ করুন",
  resetPasswordSubtitle:
    "পাসওয়ার্ড রিসেট করলে পূর্বের সকল সক্রিয় সেশন বাতিল হয়ে যাবে।",
  resetPasswordSubmit: "পাসওয়ার্ড রিসেট করুন",
  accountTitle: "অ্যাকাউন্ট সারসংক্ষেপ",
  securityTitle: "নিরাপত্তা ও মাল্টি-ফ্যাক্টর অথেন্টিকেশন",
  sessionsTitle: "সক্রিয় সেশন ও ডিভাইস",
  passwordRulesTitle: "পাসওয়ার্ডের শর্তাবলি",
  passwordRuleLength: "কমপক্ষে ১০ অক্ষর",
  passwordRuleUpper: "কমপক্ষে একটি বড় হাতের অক্ষর (A-Z)",
  passwordRuleLower: "কমপক্ষে একটি ছোট হাতের অক্ষর (a-z)",
  passwordRuleDigit: "কমপক্ষে একটি সংখ্যা (0-9)",
  passwordRuleSymbol: "কমপক্ষে একটি চিহ্ন (!@#$...)",
};

export function getAuthDictionary(locale: UiLocale): AuthDictionary {
  return locale === "bn" ? BN_DICTIONARY : EN_DICTIONARY;
}
