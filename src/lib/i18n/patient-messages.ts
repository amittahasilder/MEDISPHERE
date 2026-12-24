import type { UiLocale } from "@/lib/i18n/auth-messages";

export interface PatientUiMessages {
  readonly brandTagline: string;
  readonly nav: {
    readonly primaryLabel: string;
    readonly dashboard: string;
    readonly profile: string;
    readonly healthSummary: string;
    readonly emergencyContacts: string;
    readonly familyPrivacyHeading: string;
    readonly family: string;
    readonly dependents: string;
    readonly guardians: string;
    readonly caregivers: string;
    readonly consents: string;
    readonly accessHistory: string;
    readonly zonesHeading: string;
    readonly kidsZone: string;
    readonly adultZone: string;
    readonly seniorZone: string;
    readonly accountHeading: string;
    readonly subscriptions: string;
    readonly accountSettings: string;
    readonly signOut: string;
    readonly collapseSidebar: string;
    readonly expandSidebar: string;
    readonly openMenu: string;
    readonly closeMenu: string;
    readonly switchLanguage: string;
    readonly lightMode: string;
    readonly darkMode: string;
    readonly skipToContent: string;
  };
  readonly common: {
    readonly loading: string;
    readonly retry: string;
    readonly save: string;
    readonly saving: string;
    readonly cancel: string;
    readonly edit: string;
    readonly delete: string;
    readonly confirm: string;
    readonly back: string;
    readonly viewAll: string;
    readonly createProfileCta: string;
    readonly noProfileTitle: string;
    readonly noProfileBody: string;
    readonly unsavedChangesPrompt: string;
    readonly privacyBanner: string;
    readonly disabledServicesNotice: string;
    readonly errorGeneric: string;
    readonly errorUnauthenticated: string;
    readonly errorForbidden: string;
    readonly errorNotFound: string;
    readonly errorConflict: string;
    readonly errorRateLimited: string;
  };
  readonly dashboard: {
    readonly title: string;
    readonly greeting: string;
    readonly subtitle: string;
    readonly completionTitle: string;
    readonly completionMissing: string;
    readonly identityTitle: string;
    readonly ageZoneLabel: string;
    readonly healthOverviewTitle: string;
    readonly allergiesMedicationsTitle: string;
    readonly emergencyOverviewTitle: string;
    readonly dependentsOverviewTitle: string;
    readonly privacyOverviewTitle: string;
    readonly subscriptionOverviewTitle: string;
    readonly quickActionsTitle: string;
    readonly activeConsentsLabel: string;
    readonly noConsentsYet: string;
    readonly noDependentsYet: string;
    readonly noEmergencyContactsYet: string;
    readonly noBaselineYet: string;
    readonly planLabel: string;
    readonly statusLabel: string;
  };
  readonly profile: {
    readonly title: string;
    readonly createTitle: string;
    readonly createSubtitle: string;
    readonly editSubtitle: string;
    readonly fullName: string;
    readonly displayName: string;
    readonly dateOfBirth: string;
    readonly biologicalSex: string;
    readonly bloodGroup: string;
    readonly preferredLocale: string;
    readonly timezone: string;
    readonly phone: string;
    readonly addressLine: string;
    readonly district: string;
    readonly division: string;
    readonly createButton: string;
    readonly updateButton: string;
    readonly savedToast: string;
    readonly createdToast: string;
    readonly sensitiveTitle: string;
    readonly sensitiveSubtitle: string;
    readonly correctionReason: string;
    readonly correctionButton: string;
    readonly correctionToast: string;
    readonly readOnlyNotice: string;
    readonly sexOptions: Record<string, string>;
    readonly localeOptions: Record<string, string>;
  };
  readonly healthSummary: {
    readonly title: string;
    readonly subtitle: string;
    readonly provenanceBadge: string;
    readonly nonDiagnosticNotice: string;
    readonly bloodGroupLabel: string;
    readonly allergiesLabel: string;
    readonly medicationsLabel: string;
    readonly conditionsLabel: string;
    readonly notesLabel: string;
    readonly statusFieldLabel: string;
    readonly detailsPlaceholder: string;
    readonly reportingStatus: {
      readonly UNKNOWN: string;
      readonly NONE_REPORTED: string;
      readonly PATIENT_REPORTED: string;
    };
    readonly redactedLabel: string;
    readonly saveConfirmTitle: string;
    readonly saveConfirmBody: string;
    readonly savedToast: string;
    readonly historyTitle: string;
    readonly historyEmpty: string;
    readonly lastReviewed: string;
  };
  readonly emergencyContacts: {
    readonly title: string;
    readonly subtitle: string;
    readonly safetyFloorNotice: string;
    readonly noMedicalAccessNotice: string;
    readonly addContact: string;
    readonly editContact: string;
    readonly contactName: string;
    readonly relationship: string;
    readonly phone: string;
    readonly alternatePhone: string;
    readonly contactEmail: string;
    readonly notes: string;
    readonly setPrimary: string;
    readonly primaryBadge: string;
    readonly callNow: string;
    readonly limitLabel: string;
    readonly limitReached: string;
    readonly deleteConfirmTitle: string;
    readonly deleteConfirmBody: string;
    readonly addedToast: string;
    readonly updatedToast: string;
    readonly removedToast: string;
    readonly primaryToast: string;
    readonly emptyTitle: string;
    readonly emptyBody: string;
  };
  readonly kidsZone: {
    readonly title: string;
    readonly subtitle: string;
    readonly guardianNotice: string;
    readonly selectDependent: string;
    readonly noDependentsTitle: string;
    readonly noDependentsBody: string;
    readonly statusVerified: string;
    readonly statusPending: string;
    readonly statusRestricted: string;
    readonly pendingGuidance: string;
    readonly disputedGuidance: string;
    readonly adulthoodNotice: string;
    readonly profileCardTitle: string;
    readonly emergencyCardTitle: string;
    readonly baselineCardTitle: string;
    readonly futureModuleNotice: string;
  };
  readonly adultZone: {
    readonly title: string;
    readonly subtitle: string;
    readonly profileCard: string;
    readonly healthCard: string;
    readonly emergencyCard: string;
    readonly subscriptionCard: string;
    readonly privacyCard: string;
    readonly privacyBody: string;
    readonly openProfile: string;
    readonly openHealthSummary: string;
    readonly openEmergency: string;
    readonly openSubscriptions: string;
    readonly openSecurity: string;
  };
  readonly seniorZone: {
    readonly title: string;
    readonly subtitle: string;
    readonly autonomyNotice: string;
    readonly emergencyShortcutTitle: string;
    readonly medicationsTitle: string;
    readonly medicationsDisclaimer: string;
    readonly caregiversTitle: string;
    readonly caregiversEmpty: string;
    readonly caregiversNoAutoAccess: string;
    readonly profileControlsTitle: string;
    readonly textSizeHint: string;
  };
  readonly ageZones: {
    readonly KIDS: string;
    readonly ADULT: string;
    readonly SENIOR: string;
  };
}

const EN_MESSAGES: PatientUiMessages = {
  brandTagline: "Patient Care Workspace",
  nav: {
    primaryLabel: "Patient navigation",
    dashboard: "Dashboard",
    profile: "My Profile",
    healthSummary: "Health Summary",
    emergencyContacts: "Emergency Contacts",
    familyPrivacyHeading: "Family & Privacy",
    family: "Family Workspace",
    dependents: "Children & Dependents",
    guardians: "Guardian Authority",
    caregivers: "Caregivers",
    consents: "Privacy & Consents",
    accessHistory: "Access History",
    zonesHeading: "Age-Based Zones",
    kidsZone: "Kids Zone",
    adultZone: "Adult Zone",
    seniorZone: "Senior Zone",
    accountHeading: "Account & Plans",
    subscriptions: "Subscriptions",
    accountSettings: "Account & Security",
    signOut: "Sign out",
    collapseSidebar: "Collapse sidebar",
    expandSidebar: "Expand sidebar",
    openMenu: "Open navigation menu",
    closeMenu: "Close navigation menu",
    switchLanguage: "Switch language",
    lightMode: "Switch to light mode",
    darkMode: "Switch to dark mode",
    skipToContent: "Skip to main content",
  },
  common: {
    loading: "Loading authorized patient information...",
    retry: "Try again",
    save: "Save changes",
    saving: "Saving...",
    cancel: "Cancel",
    edit: "Edit",
    delete: "Remove",
    confirm: "Confirm",
    back: "Back",
    viewAll: "Manage",
    createProfileCta: "Create patient profile",
    noProfileTitle: "Complete your patient profile to get started",
    noProfileBody:
      "Create your verified adult or senior patient profile to manage baseline health information, emergency contacts, and age-adapted care views.",
    unsavedChangesPrompt:
      "You have unsaved changes. Are you sure you want to discard them?",
    privacyBanner:
      "Private session — sensitive health information is never stored in browser localStorage or cached publicly.",
    disabledServicesNotice:
      "Live clinical consultations, prescriptions, and Clinical AI remain disabled during this phase.",
    errorGeneric: "We could not complete your request. Please try again.",
    errorUnauthenticated: "Your session has expired. Please sign in again.",
    errorForbidden:
      "Access denied. You are not authorized to view or modify this patient record.",
    errorNotFound: "The requested patient record could not be found.",
    errorConflict:
      "This action conflicts with the current record state. Refresh and try again.",
    errorRateLimited:
      "Too many requests in a short period. Please wait a moment and try again.",
  },
  dashboard: {
    title: "Patient Dashboard",
    greeting: "Welcome back",
    subtitle:
      "Review your verified identity, patient-reported health summary, emergency contacts, and privacy controls.",
    completionTitle: "Profile Completion",
    completionMissing: "Remaining fields",
    identityTitle: "Patient Identity",
    ageZoneLabel: "Active Experience Zone",
    healthOverviewTitle: "Baseline Health Summary",
    allergiesMedicationsTitle: "Allergies & Medications (Patient-Reported)",
    emergencyOverviewTitle: "Emergency Contacts",
    dependentsOverviewTitle: "Authorized Dependents",
    privacyOverviewTitle: "Privacy & Active Consents",
    subscriptionOverviewTitle: "Subscription & Plan",
    quickActionsTitle: "Quick Actions",
    activeConsentsLabel: "Active consent grants",
    noConsentsYet: "No active third-party or caregiver consents granted.",
    noDependentsYet: "No guardian-managed dependents linked to your account.",
    noEmergencyContactsYet:
      "No emergency contacts added yet. Add up to 5 contacts for emergencies.",
    noBaselineYet:
      "No baseline health details reported yet. Record allergies, medications, or blood group anytime.",
    planLabel: "Current Plan",
    statusLabel: "Status",
  },
  profile: {
    title: "Patient Profile",
    createTitle: "Create Your Patient Profile",
    createSubtitle:
      "Independent patient profiles are available for verified adults and seniors (18+).",
    editSubtitle:
      "Manage your permitted personal information, language preference, and address details.",
    fullName: "Full legal name",
    displayName: "Preferred display name",
    dateOfBirth: "Date of birth",
    biologicalSex: "Biological sex",
    bloodGroup: "Blood group",
    preferredLocale: "Preferred language",
    timezone: "Timezone",
    phone: "Phone number",
    addressLine: "Address line",
    district: "District",
    division: "Division",
    createButton: "Create patient profile",
    updateButton: "Save profile changes",
    savedToast: "Patient profile updated.",
    createdToast: "Patient profile created.",
    sensitiveTitle: "Sensitive Identity Correction",
    sensitiveSubtitle:
      "Updating your legal name or date of birth requires recent authentication and is permanently recorded in your audit trail.",
    correctionReason: "Reason for correction",
    correctionButton: "Submit identity correction",
    correctionToast: "Identity correction recorded.",
    readOnlyNotice:
      "Ownership, account role, and verification status are server-controlled and cannot be edited here.",
    sexOptions: {
      FEMALE: "Female",
      MALE: "Male",
      INTERSEX: "Intersex",
      PREFER_NOT_TO_SAY: "Prefer not to say",
    },
    localeOptions: {
      EN_BD: "English (Bangladesh)",
      BN_BD: "বাংলা (Bangladesh)",
    },
  },
  healthSummary: {
    title: "Health Summary Center",
    subtitle:
      "Maintain your patient-reported blood group, allergies, medications, conditions, and emergency notes.",
    provenanceBadge: "Patient-Reported · Not Clinician-Verified",
    nonDiagnosticNotice:
      "Information recorded here is self-reported for care preparedness and is not a clinician-confirmed diagnosis, prescription, or treatment recommendation.",
    bloodGroupLabel: "Blood Group",
    allergiesLabel: "Allergies",
    medicationsLabel: "Current Medications",
    conditionsLabel: "Health Conditions",
    notesLabel: "Emergency / Care Notes",
    statusFieldLabel: "Reporting status",
    detailsPlaceholder: "Enter patient-reported summary (optional when not reported)",
    reportingStatus: {
      UNKNOWN: "Unknown / Not checked",
      NONE_REPORTED: "None reported",
      PATIENT_REPORTED: "Patient-reported details",
    },
    redactedLabel: "Restricted by active consent settings",
    saveConfirmTitle: "Save Patient-Reported Health Summary?",
    saveConfirmBody:
      "Your updated summary will be saved as patient-reported (unverified) and logged in your baseline update history.",
    savedToast: "Health summary saved.",
    historyTitle: "Update History",
    historyEmpty: "No baseline health summary updates recorded yet.",
    lastReviewed: "Last updated",
  },
  emergencyContacts: {
    title: "Emergency Contact Center",
    subtitle:
      "Keep up to 5 trusted emergency contacts ready for quick access.",
    safetyFloorNotice:
      "Emergency contact management is always available regardless of subscription tier.",
    noMedicalAccessNotice:
      "Adding someone as an emergency contact does NOT grant them guardian authority, caregiver status, or access to your medical records.",
    addContact: "Add emergency contact",
    editContact: "Edit contact",
    contactName: "Contact name",
    relationship: "Relationship",
    phone: "Primary phone",
    alternatePhone: "Alternate phone (optional)",
    contactEmail: "Email (optional)",
    notes: "Brief note (optional)",
    setPrimary: "Set as primary",
    primaryBadge: "Primary Contact",
    callNow: "Call",
    limitLabel: "Contacts used",
    limitReached:
      "You have reached the maximum of 5 emergency contacts. Remove one to add another.",
    deleteConfirmTitle: "Remove Emergency Contact?",
    deleteConfirmBody:
      "This contact will be removed from your emergency contact list immediately.",
    addedToast: "Emergency contact added.",
    updatedToast: "Emergency contact updated.",
    removedToast: "Emergency contact removed.",
    primaryToast: "Primary emergency contact updated.",
    emptyTitle: "No emergency contacts yet",
    emptyBody:
      "Add a trusted family member or friend who should be contacted in an emergency.",
  },
  kidsZone: {
    title: "Kids Zone (Guardian-Managed)",
    subtitle:
      "A calm, guardian-managed view for authorized child profiles under verified parental or legal guardianship.",
    guardianNotice:
      "Minors never have independent login accounts. Private child details are shown only after independent compliance verification.",
    selectDependent: "Select authorized dependent",
    noDependentsTitle: "No child profiles linked yet",
    noDependentsBody:
      "Guardian-managed minor profiles require verified adult guardianship. Pending or unverified requests cannot view private medical data.",
    statusVerified: "Verified Guardian",
    statusPending: "Verification Pending — Restricted",
    statusRestricted: "Access Restricted",
    pendingGuidance:
      "This guardian relationship is awaiting compliance verification. Private profile and health details remain hidden until verification is approved.",
    disputedGuidance:
      "Access to this child profile is paused due to an active guardian dispute, suspension, or revocation.",
    adulthoodNotice:
      "When a minor reaches adulthood (18+), guardian access is restricted under MediSphere adulthood transition protections.",
    profileCardTitle: "Child Profile Overview",
    emergencyCardTitle: "Permitted Emergency Contacts",
    baselineCardTitle: "Permitted Baseline Health Summary",
    futureModuleNotice:
      "Pediatric growth tracking, vaccination schedules, and clinical pediatric modules are planned for STEP 14 and are not active yet.",
  },
  adultZone: {
    title: "Adult Zone",
    subtitle:
      "Streamlined healthcare workspace for independent adults (18–59) managing personal health readiness and plans.",
    profileCard: "Personal Profile",
    healthCard: "Baseline Health Summary",
    emergencyCard: "Emergency Contacts",
    subscriptionCard: "Subscription & Plan",
    privacyCard: "Privacy & Security Controls",
    privacyBody:
      "Manage account security, MFA, active sessions, and review who holds explicit consent to view your baseline health details.",
    openProfile: "Manage profile",
    openHealthSummary: "Manage health summary",
    openEmergency: "Manage emergency contacts",
    openSubscriptions: "Manage subscriptions",
    openSecurity: "Account & security",
  },
  seniorZone: {
    title: "Senior Zone",
    subtitle:
      "Clear, high-contrast, easy-to-read care workspace designed for seniors (60+) with full personal autonomy.",
    autonomyNotice:
      "Senior patients retain full independent control of their account and privacy. Caregivers never receive automatic access without your explicit consent.",
    emergencyShortcutTitle: "Quick Emergency Call Shortcuts",
    medicationsTitle: "My Reported Medications & Allergies",
    medicationsDisclaimer:
      "Patient-reported summary only — not a clinician-verified schedule or prescription.",
    caregiversTitle: "Authorized Caregivers Overview",
    caregiversEmpty: "No caregiver relationships are currently linked.",
    caregiversNoAutoAccess:
      "Caregiver relationship active — access still requires explicit consent.",
    profileControlsTitle: "Easy Account & Profile Controls",
    textSizeHint: "High-readability layout with generous touch targets.",
  },
  ageZones: {
    KIDS: "Kids Zone",
    ADULT: "Adult Zone",
    SENIOR: "Senior Zone",
  },
};

const BN_MESSAGES: PatientUiMessages = {
  brandTagline: "রোগীর যত্ন ওয়ার্কস্পেস",
  nav: {
    primaryLabel: "রোগীর নেভিগেশন",
    dashboard: "ড্যাশবোর্ড",
    profile: "আমার প্রোফাইল",
    healthSummary: "স্বাস্থ্য সারসংক্ষেপ",
    emergencyContacts: "জরুরি যোগাযোগ",
    familyPrivacyHeading: "পরিবার ও গোপনীয়তা",
    family: "পরিবার ওয়ার্কস্পেস",
    dependents: "শিশু ও নির্ভরশীল",
    guardians: "অভিভাবকত্ব",
    caregivers: "কেয়ারগিভার",
    consents: "গোপনীয়তা ও সম্মতি",
    accessHistory: "অ্যাক্সেস ইতিহাস",
    zonesHeading: "বয়সভিত্তিক জোন",
    kidsZone: "কিডস জোন",
    adultZone: "অ্যাডাল্ট জোন",
    seniorZone: "সিনিয়র জোন",
    accountHeading: "অ্যাকাউন্ট ও প্ল্যান",
    subscriptions: "সাবস্ক্রিপশন",
    accountSettings: "অ্যাকাউন্ট ও নিরাপত্তা",
    signOut: "সাইন আউট",
    collapseSidebar: "সাইডবার সংকুচিত করুন",
    expandSidebar: "সাইডবার প্রসারিত করুন",
    openMenu: "নেভিগেশন মেনু খুলুন",
    closeMenu: "নেভিগেশন মেনু বন্ধ করুন",
    switchLanguage: "ভাষা পরিবর্তন করুন",
    lightMode: "লাইট মোডে যান",
    darkMode: "ডার্ক মোডে যান",
    skipToContent: "মূল বিষয়বস্তুতে যান",
  },
  common: {
    loading: "অনুমোদিত রোগীর তথ্য লোড হচ্ছে...",
    retry: "আবার চেষ্টা করুন",
    save: "পরিবর্তন সংরক্ষণ করুন",
    saving: "সংরক্ষণ হচ্ছে...",
    cancel: "বাতিল করুন",
    edit: "সম্পাদনা",
    delete: "মুছে ফেলুন",
    confirm: "নিশ্চিত করুন",
    back: "পিছনে",
    viewAll: "ব্যবস্থাপনা",
    createProfileCta: "রোগীর প্রোফাইল তৈরি করুন",
    noProfileTitle: "শুরু করতে আপনার রোগীর প্রোফাইল তৈরি করুন",
    noProfileBody:
      "আপনার স্বাস্থ্য সারসংক্ষেপ, জরুরি যোগাযোগ এবং বয়সভিত্তিক যত্নের অভিজ্ঞতা পরিচালনা করতে যাচাইকৃত প্রাপ্তবয়স্ক বা সিনিয়র প্রোফাইল তৈরি করুন।",
    unsavedChangesPrompt:
      "আপনার অসংরক্ষিত পরিবর্তন রয়েছে। আপনি কি সেগুলো বাতিল করতে চান?",
    privacyBanner:
      "ব্যক্তিগত সেশন — সংবেদনশীল স্বাস্থ্য তথ্য কখনো ব্রাউজারের localStorage বা পাবলিক ক্যাশে সংরক্ষণ করা হয় না।",
    disabledServicesNotice:
      "লাইভ চিকিৎসক পরামর্শ, প্রেসক্রিপশন এবং ক্লিনিকাল এআই বর্তমানে নিষ্ক্রিয় রয়েছে।",
    errorGeneric: "অনুরোধটি সম্পন্ন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।",
    errorUnauthenticated:
      "আপনার সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার সাইন ইন করুন।",
    errorForbidden:
      "অ্যাক্সেস অনুমোদিত নয়। এই রোগীর তথ্য দেখার বা পরিবর্তনের অনুমতি আপনার নেই।",
    errorNotFound: "অনুরোধকৃত রোগীর তথ্য পাওয়া যায়নি।",
    errorConflict:
      "এই কাজটি বর্তমান তথ্যের সাথে সাংঘর্ষিক। পেজ রিফ্রেশ করে আবার চেষ্টা করুন।",
    errorRateLimited:
      "অল্প সময়ে অনেক অনুরোধ পাঠানো হয়েছে। কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।",
  },
  dashboard: {
    title: "রোগীর ড্যাশবোর্ড",
    greeting: "স্বাগতম",
    subtitle:
      "আপনার যাচাইকৃত পরিচয়, স্ব-প্রতিবেদিত স্বাস্থ্য সারসংক্ষেপ, জরুরি যোগাযোগ এবং গোপনীয়তা নিয়ন্ত্রণ দেখুন।",
    completionTitle: "প্রোফাইল সম্পূর্ণতা",
    completionMissing: "বাকি তথ্য",
    identityTitle: "রোগীর পরিচয়",
    ageZoneLabel: "সক্রিয় বয়সভিত্তিক জোন",
    healthOverviewTitle: "স্বাস্থ্য সারসংক্ষেপ",
    allergiesMedicationsTitle: "অ্যালার্জি ও ওষুধ (রোগীর প্রতিবেদিত)",
    emergencyOverviewTitle: "জরুরি যোগাযোগ",
    dependentsOverviewTitle: "অনুমোদিত নির্ভরশীল",
    privacyOverviewTitle: "গোপনীয়তা ও সক্রিয় সম্মতি",
    subscriptionOverviewTitle: "সাবস্ক্রিপশন ও প্ল্যান",
    quickActionsTitle: "দ্রুত পদক্ষেপ",
    activeConsentsLabel: "সক্রিয় সম্মতি অনুমোদন",
    noConsentsYet: "কোনো সক্রিয় কেয়ারগিভার বা তৃতীয় পক্ষের সম্মতি নেই।",
    noDependentsYet: "আপনার অ্যাকাউন্টের সাথে কোনো অভিভাবক-পরিচালিত শিশু যুক্ত নেই।",
    noEmergencyContactsYet:
      "এখনো কোনো জরুরি যোগাযোগ যোগ করা হয়নি। সর্বোচ্চ ৫টি নম্বর যোগ করুন।",
    noBaselineYet:
      "এখনো কোনো স্বাস্থ্য সারসংক্ষেপ যোগ করা হয়নি। যেকোনো সময় অ্যালার্জি, ওষুধ বা রক্তের গ্রুপ যোগ করুন।",
    planLabel: "বর্তমান প্ল্যান",
    statusLabel: "অবস্থা",
  },
  profile: {
    title: "রোগীর প্রোফাইল",
    createTitle: "আপনার রোগীর প্রোফাইল তৈরি করুন",
    createSubtitle:
      "স্বতন্ত্র রোগীর প্রোফাইল যাচাইকৃত প্রাপ্তবয়স্ক ও সিনিয়রদের (১৮+) জন্য প্রযোজ্য।",
    editSubtitle:
      "আপনার অনুমোদিত ব্যক্তিগত তথ্য, ভাষা এবং ঠিকানা পরিচালনা করুন।",
    fullName: "সম্পূর্ণ আইনি নাম",
    displayName: "পছন্দের প্রদর্শন নাম",
    dateOfBirth: "জন্ম তারিখ",
    biologicalSex: "জৈবিক লিঙ্গ",
    bloodGroup: "রক্তের গ্রুপ",
    preferredLocale: "পছন্দের ভাষা",
    timezone: "সময় অঞ্চল",
    phone: "ফোন নম্বর",
    addressLine: "ঠিকানা",
    district: "জেলা",
    division: "বিভাগ",
    createButton: "প্রোফাইল তৈরি করুন",
    updateButton: "প্রোফাইল সংরক্ষণ করুন",
    savedToast: "রোগীর প্রোফাইল আপডেট হয়েছে।",
    createdToast: "রোগীর প্রোফাইল তৈরি হয়েছে।",
    sensitiveTitle: "সংবেদনশীল পরিচয় সংশোধন",
    sensitiveSubtitle:
      "আইনি নাম বা জন্ম তারিখ সংশোধনের জন্য সাম্প্রতিক প্রমাণীকরণ প্রয়োজন এবং এটি অডিট ইতিহাসে সংরক্ষিত হয়।",
    correctionReason: "সংশোধনের কারণ",
    correctionButton: "পরিচয় সংশোধন জমা দিন",
    correctionToast: "পরিচয় সংশোধন সংরক্ষিত হয়েছে।",
    readOnlyNotice:
      "মালিকানা, ভূমিকা এবং যাচাইকরণ অবস্থা সার্ভার দ্বারা নিয়ন্ত্রিত এবং এখান থেকে পরিবর্তন করা যায় না।",
    sexOptions: {
      FEMALE: "নারী",
      MALE: "পুরুষ",
      INTERSEX: "ইন্টারসেক্স",
      PREFER_NOT_TO_SAY: "উল্লেখ করতে অনিচ্ছুক",
    },
    localeOptions: {
      EN_BD: "English (Bangladesh)",
      BN_BD: "বাংলা (বাংলাদেশ)",
    },
  },
  healthSummary: {
    title: "স্বাস্থ্য সারসংক্ষেপ কেন্দ্র",
    subtitle:
      "আপনার স্ব-প্রতিবেদিত রক্তের গ্রুপ, অ্যালার্জি, ওষুধ, স্বাস্থ্য অবস্থা এবং জরুরি নোট সংরক্ষণ করুন।",
    provenanceBadge: "রোগীর প্রতিবেদিত · চিকিৎসক-যাচাইকৃত নয়",
    nonDiagnosticNotice:
      "এখানে সংরক্ষিত তথ্য রোগীর স্ব-প্রতিবেদিত; এটি কোনো চিকিৎসক-নিশ্চিত রোগ নির্ণয়, প্রেসক্রিপশন বা চিকিৎসা পরামর্শ নয়।",
    bloodGroupLabel: "রক্তের গ্রুপ",
    allergiesLabel: "অ্যালার্জি",
    medicationsLabel: "চলমান ওষুধ",
    conditionsLabel: "স্বাস্থ্য অবস্থা",
    notesLabel: "জরুরি / যত্নের নোট",
    statusFieldLabel: "প্রতিবেদনের অবস্থা",
    detailsPlaceholder: "রোগীর প্রতিবেদিত তথ্য লিখুন (প্রযোজ্য হলে)",
    reportingStatus: {
      UNKNOWN: "অজানা / যাচাই করা হয়নি",
      NONE_REPORTED: "কিছুই নেই",
      PATIENT_REPORTED: "রোগীর প্রতিবেদিত বিবরণ",
    },
    redactedLabel: "সক্রিয় সম্মতি নীতিমালা দ্বারা সীমাবদ্ধ",
    saveConfirmTitle: "স্ব-প্রতিবেদিত স্বাস্থ্য সারসংক্ষেপ সংরক্ষণ করবেন?",
    saveConfirmBody:
      "আপনার তথ্য রোগীর প্রতিবেদিত (অযাচাইকৃত) হিসেবে সংরক্ষিত হবে এবং পরিবর্তনের ইতিহাসে যুক্ত হবে।",
    savedToast: "স্বাস্থ্য সারসংক্ষেপ সংরক্ষিত হয়েছে।",
    historyTitle: "আপডেট ইতিহাস",
    historyEmpty: "এখনো কোনো স্বাস্থ্য সারসংক্ষেপ আপডেট হয়নি।",
    lastReviewed: "সর্বশেষ আপডেট",
  },
  emergencyContacts: {
    title: "জরুরি যোগাযোগ কেন্দ্র",
    subtitle: "জরুরি প্রয়োজনে দ্রুত যোগাযোগের জন্য সর্বোচ্চ ৫টি নম্বর সংরক্ষণ করুন।",
    safetyFloorNotice:
      "যেকোনো সাবস্ক্রিপশন প্ল্যান নির্বিশেষে জরুরি যোগাযোগ ব্যবস্থাপনা সর্বদা উন্মুক্ত।",
    noMedicalAccessNotice:
      "জরুরি যোগাযোগ হিসেবে যুক্ত হলে কারো অভিভাবকত্ব, কেয়ারগিভার অধিকার বা মেডিকেল রেকর্ডে অ্যাক্সেস তৈরি হয় না।",
    addContact: "জরুরি যোগাযোগ যোগ করুন",
    editContact: "যোগাযোগ সম্পাদনা",
    contactName: "যোগাযোগের নাম",
    relationship: "সম্পর্ক",
    phone: "প্রাথমিক ফোন",
    alternatePhone: "বিকল্প ফোন (ঐচ্ছিক)",
    contactEmail: "ইমেইল (ঐচ্ছিক)",
    notes: "সংক্ষিপ্ত নোট (ঐচ্ছিক)",
    setPrimary: "প্রাথমিক করুন",
    primaryBadge: "প্রাথমিক যোগাযোগ",
    callNow: "কল করুন",
    limitLabel: "ব্যবহৃত যোগাযোগ",
    limitReached:
      "সর্বোচ্চ ৫টি জরুরি যোগাযোগ যুক্ত হয়েছে। নতুন যোগ করতে একটি মুছুন।",
    deleteConfirmTitle: "জরুরি যোগাযোগ মুছে ফেলবেন?",
    deleteConfirmBody: "এই নম্বরটি আপনার জরুরি যোগাযোগ তালিকা থেকে মুছে যাবে।",
    addedToast: "জরুরি যোগাযোগ যুক্ত হয়েছে।",
    updatedToast: "জরুরি যোগাযোগ আপডেট হয়েছে।",
    removedToast: "জরুরি যোগাযোগ মুছে ফেলা হয়েছে।",
    primaryToast: "প্রাথমিক জরুরি যোগাযোগ নির্ধারিত হয়েছে।",
    emptyTitle: "এখনো কোনো জরুরি যোগাযোগ নেই",
    emptyBody:
      "জরুরি মুহূর্তে যোগাযোগের জন্য একজন বিশ্বস্ত পরিবারের সদস্য বা বন্ধুর নম্বর যোগ করুন।",
  },
  kidsZone: {
    title: "কিডস জোন (অভিভাবক-পরিচালিত)",
    subtitle:
      "যাচাইকৃত পিতামাতা বা আইনি অভিভাবকদের জন্য অনুমোদিত শিশু প্রোফাইলের নিরাপদ ও শান্ত ইন্টারফেস।",
    guardianNotice:
      "অপ্রাপ্তবয়স্কদের কোনো স্বতন্ত্র লগইন অ্যাকাউন্ট নেই। কমপ্লায়েন্স যাচাইকরণ সম্পন্ন না হওয়া পর্যন্ত ব্যক্তিগত তথ্য গোপন থাকে।",
    selectDependent: "অনুমোদিত শিশু নির্বাচন করুন",
    noDependentsTitle: "এখনো কোনো শিশু প্রোফাইল যুক্ত হয়নি",
    noDependentsBody:
      "অভিভাবক-পরিচালিত শিশু প্রোফাইলের জন্য যাচাইকৃত অভিভাবকত্ব প্রয়োজন। অপেক্ষমাণ অনুরোধে ব্যক্তিগত তথ্য দেখা যায় না।",
    statusVerified: "যাচাইকৃত অভিভাবক",
    statusPending: "যাচাইকরণ অপেক্ষমাণ — সীমাবদ্ধ",
    statusRestricted: "অ্যাক্সেস সীমাবদ্ধ",
    pendingGuidance:
      "এই অভিভাবকত্ব অনুরোধটি কমপ্লায়েন্স যাচাইয়ের অপেক্ষায় আছে। অনুমোদন না হওয়া পর্যন্ত ব্যক্তিগত স্বাস্থ্য তথ্য গোপন থাকবে।",
    disputedGuidance:
      "বিরোধ, স্থগিতাদেশ বা বাতিলের কারণে এই শিশু প্রোফাইলের অ্যাক্সেস সাময়িকভাবে বন্ধ আছে।",
    adulthoodNotice:
      "শিশু প্রাপ্তবয়স্ক (১৮+) হলে মেদিস্ফিয়ারের প্রাপ্তবয়স্কতা রূপান্তর সুরক্ষার আওতায় অভিভাবক অ্যাক্সেস সীমাবদ্ধ হয়।",
    profileCardTitle: "শিশুর প্রোফাইল সারসংক্ষেপ",
    emergencyCardTitle: "অনুমোদিত জরুরি যোগাযোগ",
    baselineCardTitle: "অনুমোদিত স্বাস্থ্য সারসংক্ষেপ",
    futureModuleNotice:
      "শিশুর বৃদ্ধি চার্ট, টিকা তালিকা এবং শিশু-চিকিৎসা মডিউল STEP 14-এ যুক্ত হবে; বর্তমানে নিষ্ক্রিয়।",
  },
  adultZone: {
    title: "অ্যাডাল্ট জোন",
    subtitle:
      "প্রাপ্তবয়স্কদের (১৮–৫৯) জন্য ব্যক্তিগত স্বাস্থ্য প্রস্তুতি, জরুরি যোগাযোগ ও প্ল্যান ব্যবস্থাপনার আধুনিক ওয়ার্কস্পেস।",
    profileCard: "ব্যক্তিগত প্রোফাইল",
    healthCard: "স্বাস্থ্য সারসংক্ষেপ",
    emergencyCard: "জরুরি যোগাযোগ",
    subscriptionCard: "সাবস্ক্রিপশন ও প্ল্যান",
    privacyCard: "গোপনীয়তা ও নিরাপত্তা নিয়ন্ত্রণ",
    privacyBody:
      "অ্যাকাউন্ট নিরাপত্তা, এমএফএ, সক্রিয় সেশন এবং কারা আপনার স্বাস্থ্য সারসংক্ষেপ দেখার সম্মতি পেয়েছে তা পর্যালোচনা করুন।",
    openProfile: "প্রোফাইল পরিচালনা",
    openHealthSummary: "স্বাস্থ্য সারসংক্ষেপ",
    openEmergency: "জরুরি যোগাযোগ",
    openSubscriptions: "সাবস্ক্রিপশন",
    openSecurity: "অ্যাকাউন্ট ও নিরাপত্তা",
  },
  seniorZone: {
    title: "সিনিয়র জোন",
    subtitle:
      "সিনিয়রদের (৬০+) জন্য বড় অক্ষর, উচ্চ কনট্রাস্ট এবং পূর্ণ ব্যক্তিগত স্বায়ত্তশাসনসহ সহজ ওয়ার্কস্পেস।",
    autonomyNotice:
      "সিনিয়র রোগীরা তাঁদের অ্যাকাউন্ট ও গোপনীয়তার পূর্ণ নিয়ন্ত্রণ রাখেন। স্পষ্ট সম্মতি ছাড়া কোনো কেয়ারগিভার স্বয়ংক্রিয় অ্যাক্সেস পান না।",
    emergencyShortcutTitle: "দ্রুত জরুরি কল শর্টকাট",
    medicationsTitle: "আমার প্রতিবেদিত ওষুধ ও অ্যালার্জি",
    medicationsDisclaimer:
      "শুধুমাত্র রোগীর প্রতিবেদিত সারসংক্ষেপ — এটি চিকিৎসক-যাচাইকৃত সময়সূচি বা প্রেসক্রিপশন নয়।",
    caregiversTitle: "অনুমোদিত কেয়ারগিভার সারসংক্ষেপ",
    caregiversEmpty: "বর্তমানে কোনো কেয়ারগিভার সম্পর্ক যুক্ত নেই।",
    caregiversNoAutoAccess:
      "কেয়ারগিভার সম্পর্ক সক্রিয় — তবে তথ্য দেখার জন্য স্পষ্ট সম্মতি প্রয়োজন।",
    profileControlsTitle: "সহজ প্রোফাইল ও অ্যাকাউন্ট নিয়ন্ত্রণ",
    textSizeHint: "বড় অক্ষর ও সহজ ক্লিক লক্ষ্যসহ উচ্চ-পাঠযোগ্য লেআউট।",
  },
  ageZones: {
    KIDS: "কিডস জোন",
    ADULT: "অ্যাডাল্ট জোন",
    SENIOR: "সিনিয়র জোন",
  },
};

export function getPatientMessages(locale: UiLocale): PatientUiMessages {
  return locale === "bn" ? BN_MESSAGES : EN_MESSAGES;
}
