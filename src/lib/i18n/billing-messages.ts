import type { UiLocale } from "./auth-messages";

export interface BillingDictionary {
  readonly pricingHeroBadge: string;
  readonly pricingTitle: string;
  readonly pricingSubtitle: string;
  readonly devPricingNotice: string;
  readonly liveDisabledNotice: string;
  readonly monthlyLabel: string;
  readonly annualLabel: string;
  readonly annualSaveBadge: string;
  readonly allCategories: string;
  readonly patientCategory: string;
  readonly doctorCategory: string;
  readonly enterpriseCategory: string;
  readonly customQuoteLabel: string;
  readonly perMonth: string;
  readonly perYear: string;
  readonly selectPlanCta: string;
  readonly requestQuoteCta: string;
  readonly featureComparisonTitle: string;
  readonly clinicalSafetyNote: string;
  readonly accountSubTitle: string;
  readonly accountBillingTitle: string;
  readonly accountInvoicesTitle: string;
  readonly orgSubTitle: string;
  readonly adminSubTitle: string;
  readonly adminPlansTitle: string;
  readonly adminCouponsTitle: string;
  readonly adminBillingTitle: string;
  readonly loadingText: string;
  readonly emptyText: string;
  readonly errorPrefix: string;
  readonly refreshLabel: string;
  readonly sandboxOnlyBadge: string;
  readonly realRevenueLabel: string;
  readonly simulatedTotalLabel: string;
}

const EN_DICT: BillingDictionary = {
  pricingHeroBadge: "MediSphere Commercial SaaS · Development Placeholder Pricing",
  pricingTitle: "Transparent Healthcare SaaS Plans for Bangladesh",
  pricingSubtitle:
    "Separate subscriptions for Patients, Doctors, and Healthcare Organizations — commercial features only, never gating clinical safety or professional verification.",
  devPricingNotice:
    "Development Placeholder Pricing (BDT): Prices shown are configurable development placeholders. Live bKash / SSLCOMMERZ payments and clinical AI remain disabled.",
  liveDisabledNotice:
    "Live payments (bKash, SSLCOMMERZ), clinical AI, and live medical services are disabled in this build.",
  monthlyLabel: "Monthly",
  annualLabel: "Annual",
  annualSaveBadge: "2 months free (10× monthly)",
  allCategories: "All Plans (9)",
  patientCategory: "Patients",
  doctorCategory: "Doctors",
  enterpriseCategory: "Enterprise",
  customQuoteLabel: "Custom Quotation",
  perMonth: "/month",
  perYear: "/year",
  selectPlanCta: "Manage / Select Plan",
  requestQuoteCta: "Request Custom Quotation",
  featureComparisonTitle: "Commercial Entitlement & Quota Comparison",
  clinicalSafetyNote:
    "Safety Guarantee: Emergency guidance, allergy/drug alerts, lawful medical record access/export, and account security are ALWAYS available regardless of subscription status. BMDC verification and clinical prescribing cannot be purchased.",
  accountSubTitle: "My Subscriptions & Usage",
  accountBillingTitle: "Billing Profile, Payments & Refunds",
  accountInvoicesTitle: "Invoices & Receipts",
  orgSubTitle: "Organization Enterprise Subscription",
  adminSubTitle: "Admin · Subscription Management",
  adminPlansTitle: "Admin · Plan & Price Versioning",
  adminCouponsTitle: "Admin · Coupon Management",
  adminBillingTitle: "Admin · Financial Ledger & Billing Operations",
  loadingText: "Loading live database records…",
  emptyText: "No records found yet.",
  errorPrefix: "Unable to complete request:",
  refreshLabel: "Refresh",
  sandboxOnlyBadge: "SANDBOX SIMULATED ONLY",
  realRevenueLabel: "Live Realized Revenue (BDT)",
  simulatedTotalLabel: "Sandbox Simulated Volume (Excluded from Real Revenue)",
};

const BN_DICT: BillingDictionary = {
  pricingHeroBadge: "মেডিস্ফিয়ার কমার্শিয়াল SaaS · ডেভেলপমেন্ট প্লেসহোল্ডার মূল্য",
  pricingTitle: "বাংলাদেশের জন্য স্বচ্ছ হেলথকেয়ার SaaS প্ল্যান",
  pricingSubtitle:
    "রোগী, চিকিৎসক এবং স্বাস্থ্যসেবা প্রতিষ্ঠানের জন্য পৃথক সাবস্ক্রিপশন — শুধুমাত্র বাণিজ্যিক সুবিধা, কখনোই ক্লিনিক্যাল নিরাপত্তা বা BMDC যাচাইকরণকে প্রভাবিত করে না।",
  devPricingNotice:
    "ডেভেলপমেন্ট প্লেসহোল্ডার মূল্য (BDT): প্রদর্শিত মূল্য শুধুমাত্র ডেভেলপমেন্টের জন্য। লাইভ বিকাশ / SSLCOMMERZ পেমেন্ট এবং ক্লিনিক্যাল AI বর্তমানে নিষ্ক্রিয়।",
  liveDisabledNotice:
    "এই বিল্ডে লাইভ পেমেন্ট (bKash, SSLCOMMERZ), ক্লিনিক্যাল AI এবং লাইভ মেডিকেল সেবা নিষ্ক্রিয় রয়েছে।",
  monthlyLabel: "মাসিক",
  annualLabel: "বার্ষিক",
  annualSaveBadge: "২ মাস সাশ্রয় (১০ মাসের মূল্যে ১২ মাস)",
  allCategories: "সব প্ল্যান (৯টি)",
  patientCategory: "রোগী",
  doctorCategory: "চিকিৎসক",
  enterpriseCategory: "এন্টারপ্রাইজ",
  customQuoteLabel: "কাস্টম কোটেশন",
  perMonth: "/মাস",
  perYear: "/বছর",
  selectPlanCta: "প্ল্যান নির্বাচন / পরিচালনা",
  requestQuoteCta: "কাস্টম কোটেশন অনুরোধ",
  featureComparisonTitle: "বাণিজ্যিক সুবিধা ও কোটা তুলনা",
  clinicalSafetyNote:
    "নিরাপত্তা নিশ্চয়তা: জরুরি নির্দেশনা, অ্যালার্জি/ওষুধ সতর্কতা, নিজস্ব মেডিকেল রেকর্ড অ্যাক্সেস/এক্সপোর্ট এবং অ্যাকাউন্ট নিরাপত্তা সাবস্ক্রিপশন নির্বিশেষে সর্বদা সচল থাকবে। BMDC যাচাইকরণ বা প্রেসক্রিপশন অধিকার কেনা যায় না।",
  accountSubTitle: "আমার সাবস্ক্রিপশন ও ব্যবহার",
  accountBillingTitle: "বিলিং প্রোফাইল, পেমেন্ট ও রিফান্ড",
  accountInvoicesTitle: "ইনভয়েস ও রসিদসমূহ",
  orgSubTitle: "প্রতিষ্ঠানের এন্টারপ্রাইজ সাবস্ক্রিপশন",
  adminSubTitle: "অ্যাডমিন · সাবস্ক্রিপশন ব্যবস্থাপনা",
  adminPlansTitle: "অ্যাডমিন · প্ল্যান ও মূল্য ভার্সনিং",
  adminCouponsTitle: "অ্যাডমিন · কুপন ব্যবস্থাপনা",
  adminBillingTitle: "অ্যাডমিন · ফিন্যান্সিয়াল লেজার ও বিলিং অপারেশন",
  loadingText: "ডাটাবেস থেকে তথ্য লোড হচ্ছে…",
  emptyText: "এখনও কোনো তথ্য পাওয়া যায়নি।",
  errorPrefix: "অনুরোধ সম্পন্ন করা যায়নি:",
  refreshLabel: "রিফ্রেশ",
  sandboxOnlyBadge: "শুধুমাত্র স্যান্ডবক্স সিমুলেটেড",
  realRevenueLabel: "লাইভ প্রকৃত আয় (BDT)",
  simulatedTotalLabel: "স্যান্ডবক্স সিমুলেটেড ভলিউম (প্রকৃত আয় নয়)",
};

export function getBillingDictionary(locale: UiLocale): BillingDictionary {
  return locale === "bn" ? BN_DICT : EN_DICT;
}

/**
 * Safe client-side formatter for integer BDT paisa string values (never floating-point arithmetic).
 */
export function formatBdtMinorClient(
  minor: string | number | null | undefined,
): string {
  if (minor === null || minor === undefined || minor === "") {
    return "BDT 0.00";
  }
  const str = String(minor).trim();
  if (!/^-?\d+$/.test(str)) {
    return "BDT 0.00";
  }
  const neg = str.startsWith("-");
  const digits = (neg ? str.slice(1) : str).padStart(3, "0");
  const taka = digits.slice(0, -2);
  const paisa = digits.slice(-2);
  const grouped = taka.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}BDT ${grouped}.${paisa}`;
}
