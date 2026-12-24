import type { UiLocale } from "@/lib/i18n/auth-messages";

export interface PatientPortalMessages {
  readonly labels: {
    readonly familyRoles: Record<string, string>;
    readonly familyStatuses: Record<string, string>;
    readonly guardianStatuses: Record<string, string>;
    readonly guardianTypes: Record<string, string>;
    readonly guardianScopes: Record<string, string>;
    readonly caregiverStatuses: Record<string, string>;
    readonly caregiverScopes: Record<string, string>;
    readonly consentPurposes: Record<string, string>;
    readonly consentCategories: Record<string, string>;
    readonly consentStatuses: Record<string, string>;
    readonly auditOutcomes: Record<string, string>;
  };
  readonly family: {
    readonly title: string;
    readonly subtitle: string;
    readonly noMedicalNotice: string;
    readonly createTitle: string;
    readonly nameLabel: string;
    readonly createButton: string;
    readonly createdToast: string;
    readonly renameButton: string;
    readonly renamedToast: string;
    readonly seatUsageLabel: string;
    readonly organizerBadge: string;
    readonly directoryTitle: string;
    readonly invitationsLink: string;
    readonly transferTitle: string;
    readonly transferButton: string;
    readonly transferConfirmTitle: string;
    readonly transferConfirmBody: string;
    readonly transferredToast: string;
    readonly removeMember: string;
    readonly removeConfirmTitle: string;
    readonly removeConfirmBody: string;
    readonly removedToast: string;
    readonly leaveButton: string;
    readonly leaveConfirmTitle: string;
    readonly leaveConfirmBody: string;
    readonly leftToast: string;
    readonly archiveButton: string;
    readonly archiveConfirmTitle: string;
    readonly archiveConfirmBody: string;
    readonly archivedToast: string;
    readonly emptyTitle: string;
    readonly emptyBody: string;
    readonly upgradeHint: string;
  };
  readonly familyInvitations: {
    readonly title: string;
    readonly subtitle: string;
    readonly deliveryNotice: string;
    readonly sendTitle: string;
    readonly emailLabel: string;
    readonly roleLabel: string;
    readonly sendButton: string;
    readonly sentToast: string;
    readonly pendingOutboundTitle: string;
    readonly pendingInboundTitle: string;
    readonly acceptByTokenTitle: string;
    readonly tokenPlaceholder: string;
    readonly acceptButton: string;
    readonly acceptedToast: string;
    readonly rejectButton: string;
    readonly rejectedToast: string;
    readonly resendButton: string;
    readonly resentToast: string;
    readonly revokeButton: string;
    readonly revokedToast: string;
    readonly expiresLabel: string;
    readonly emptyOutbound: string;
    readonly emptyInbound: string;
  };
  readonly dependents: {
    readonly title: string;
    readonly subtitle: string;
    readonly minorIdentityNotice: string;
    readonly addMinorTitle: string;
    readonly addMinorButton: string;
    readonly createdToast: string;
    readonly selectLabel: string;
    readonly relationshipLabel: string;
    readonly scopeLabel: string;
    readonly evidenceLabel: string;
    readonly editPermittedTitle: string;
    readonly updatedToast: string;
    readonly pendingNotice: string;
    readonly restrictedNotice: string;
    readonly adulthoodNotice: string;
    readonly emptyTitle: string;
    readonly emptyBody: string;
  };
  readonly guardians: {
    readonly title: string;
    readonly subtitle: string;
    readonly governanceNotice: string;
    readonly requestTitle: string;
    readonly minorIdLabel: string;
    readonly requestButton: string;
    readonly requestedToast: string;
    readonly relationshipsTitle: string;
    readonly timelineTitle: string;
    readonly disputeButton: string;
    readonly disputeReasonLabel: string;
    readonly disputeConfirmTitle: string;
    readonly disputeConfirmBody: string;
    readonly disputedToast: string;
    readonly emptyTitle: string;
    readonly emptyBody: string;
  };
  readonly caregivers: {
    readonly title: string;
    readonly subtitle: string;
    readonly noAutoAccessNotice: string;
    readonly inviteTitle: string;
    readonly emailLabel: string;
    readonly relationshipLabel: string;
    readonly scopeLabel: string;
    readonly inviteButton: string;
    readonly invitedToast: string;
    readonly activeTitle: string;
    readonly pendingSentTitle: string;
    readonly incomingTitle: string;
    readonly acceptTokenTitle: string;
    readonly tokenPlaceholder: string;
    readonly acceptButton: string;
    readonly acceptedToast: string;
    readonly rejectButton: string;
    readonly rejectedToast: string;
    readonly revokeInviteButton: string;
    readonly inviteRevokedToast: string;
    readonly suspendButton: string;
    readonly revokeButton: string;
    readonly reasonLabel: string;
    readonly suspendConfirmTitle: string;
    readonly suspendConfirmBody: string;
    readonly revokeConfirmTitle: string;
    readonly revokeConfirmBody: string;
    readonly suspendedToast: string;
    readonly revokedToast: string;
    readonly historyTitle: string;
    readonly manageConsentsLink: string;
    readonly emptyActive: string;
  };
  readonly consents: {
    readonly title: string;
    readonly subtitle: string;
    readonly safetyFloorNotice: string;
    readonly createTitle: string;
    readonly recipientLabel: string;
    readonly noRecipientsHint: string;
    readonly purposeLabel: string;
    readonly categoriesLabel: string;
    readonly categoriesHint: string;
    readonly expiresAtLabel: string;
    readonly reviewButton: string;
    readonly reviewTitle: string;
    readonly reviewWho: string;
    readonly reviewWhat: string;
    readonly reviewWhy: string;
    readonly reviewDuration: string;
    readonly reviewHowToRevoke: string;
    readonly reviewRevokeExplanation: string;
    readonly confirmGrantButton: string;
    readonly grantedToast: string;
    readonly activeTab: string;
    readonly historyTab: string;
    readonly revokeOneButton: string;
    readonly revokeAllRecipientButton: string;
    readonly revokeReasonLabel: string;
    readonly revokeConfirmTitle: string;
    readonly revokeConfirmBody: string;
    readonly revokedToast: string;
    readonly revokedAllToast: string;
    readonly emptyActive: string;
    readonly emptyHistory: string;
    readonly untilRevoked: string;
  };
  readonly accessHistory: {
    readonly title: string;
    readonly subtitle: string;
    readonly privacyNotice: string;
    readonly fromDateLabel: string;
    readonly toDateLabel: string;
    readonly colTime: string;
    readonly colAction: string;
    readonly colOutcome: string;
    readonly colActor: string;
    readonly prevPage: string;
    readonly nextPage: string;
    readonly emptyTitle: string;
    readonly emptyBody: string;
  };
  readonly adminGuardians: {
    readonly title: string;
    readonly subtitle: string;
    readonly syntheticNotice: string;
    readonly filterAll: string;
    readonly reviewNoteLabel: string;
    readonly approveButton: string;
    readonly requestInfoButton: string;
    readonly rejectButton: string;
    readonly suspendButton: string;
    readonly revokeButton: string;
    readonly historyButton: string;
    readonly reviewedToast: string;
    readonly statusToast: string;
    readonly emptyQueue: string;
    readonly deniedTitle: string;
    readonly securityLink: string;
  };
}

const EN_PORTAL: PatientPortalMessages = {
  labels: {
    familyRoles: {
      FAMILY_OWNER: "Family Organizer",
      FAMILY_ADMIN: "Family Co-Admin",
      ADULT_MEMBER: "Adult Member",
      SENIOR_MEMBER: "Senior Member",
      MINOR_MEMBER: "Minor Member",
    },
    familyStatuses: {
      ACTIVE: "Active",
      ARCHIVED: "Archived",
      PENDING: "Pending",
      ACCEPTED: "Accepted",
      REJECTED: "Rejected",
      REVOKED: "Revoked",
      EXPIRED: "Expired",
    },
    guardianStatuses: {
      PENDING_REVIEW: "Pending Compliance Review",
      ADDITIONAL_INFO_REQUIRED: "Additional Info Requested",
      VERIFIED: "Verified Guardian",
      REJECTED: "Rejected",
      SUSPENDED: "Suspended",
      REVOKED: "Revoked",
      EXPIRED: "Expired",
    },
    guardianTypes: {
      MOTHER: "Mother",
      FATHER: "Father",
      LEGAL_GUARDIAN: "Legal Guardian",
      COURT_APPOINTED: "Court-Appointed Guardian",
    },
    guardianScopes: {
      FULL_PARENTAL: "Full Parental Authority",
      EMERGENCY_AND_CARE: "Emergency & Care Coordination",
      VIEW_ONLY: "View-Only Authority",
    },
    caregiverStatuses: {
      ACTIVE: "Active Relationship",
      SUSPENDED: "Suspended",
      REVOKED: "Revoked",
      EXPIRED: "Expired",
      PENDING: "Pending",
      ACCEPTED: "Accepted",
      REJECTED: "Rejected",
    },
    caregiverScopes: {
      EMERGENCY_ONLY: "Emergency Readiness Only",
      CARE_COORDINATION: "Care Coordination",
      FULL_CAREGIVER_DELEGATION: "Broad Caregiver Support",
    },
    consentPurposes: {
      PROFILE_VIEW: "Basic Profile View",
      EMERGENCY_PROFILE_VIEW: "Emergency Preparedness View",
      CARE_COORDINATION: "Care Coordination",
      CLINICAL_CONSULTATION: "Clinical Consultation Support",
      FAMILY_WELLNESS_SUMMARY: "Family Wellness Summary",
    },
    consentCategories: {
      BLOOD_GROUP: "Blood Group",
      ALLERGIES: "Allergies",
      MEDICATIONS: "Current Medications",
      CONDITIONS: "Health Conditions",
      EMERGENCY_NOTES: "Emergency Notes",
    },
    consentStatuses: {
      ACTIVE: "Active",
      REVOKED: "Revoked",
      EXPIRED: "Expired",
    },
    auditOutcomes: {
      ALLOWED: "Allowed",
      DENIED: "Denied",
    },
  },
  family: {
    title: "Family Workspace",
    subtitle:
      "Organize household membership and seat capacity without sharing private medical records automatically.",
    noMedicalNotice:
      "Family membership and paid plans never automatically grant access to any member's private medical or baseline health data.",
    createTitle: "Create a Family Workspace",
    nameLabel: "Family workspace name",
    createButton: "Create family workspace",
    createdToast: "Family workspace created.",
    renameButton: "Save name",
    renamedToast: "Family workspace name updated.",
    seatUsageLabel: "Member capacity",
    organizerBadge: "Organizer",
    directoryTitle: "Authorized Member Directory",
    invitationsLink: "Manage Invitations",
    transferTitle: "Transfer Organizer Role",
    transferButton: "Transfer organizer",
    transferConfirmTitle: "Transfer Family Organizer Role?",
    transferConfirmBody:
      "The selected adult member will become the family organizer. Your membership will continue as a regular adult member.",
    transferredToast: "Family organizer transferred.",
    removeMember: "Remove",
    removeConfirmTitle: "Remove Family Member?",
    removeConfirmBody:
      "This member will be removed from the family workspace. Their personal patient account and data remain untouched.",
    removedToast: "Family member removed.",
    leaveButton: "Leave family",
    leaveConfirmTitle: "Leave Family Workspace?",
    leaveConfirmBody:
      "You will leave this family workspace. Your own patient profile and health data remain unaffected.",
    leftToast: "You left the family workspace.",
    archiveButton: "Archive family",
    archiveConfirmTitle: "Archive Family Workspace?",
    archiveConfirmBody:
      "Archiving pauses new invitations and edits without deleting any personal health records.",
    archivedToast: "Family workspace archived.",
    emptyTitle: "No active family workspace yet",
    emptyBody:
      "Create a family workspace to organize household members and manage invitations.",
    upgradeHint:
      "Multi-member invitations depend on your active Patient subscription entitlement.",
  },
  familyInvitations: {
    title: "Family Invitations",
    subtitle:
      "Invite eligible adults or seniors to your family workspace, or respond to invitations sent to your verified email.",
    deliveryNotice:
      "Invitation tokens are delivered only through verified server channels and are never displayed in listings or browser storage.",
    sendTitle: "Send Family Invitation",
    emailLabel: "Invitee email address",
    roleLabel: "Invited role",
    sendButton: "Send invitation",
    sentToast: "Family invitation created.",
    pendingOutboundTitle: "Sent Invitations",
    pendingInboundTitle: "Invitations Sent to You",
    acceptByTokenTitle: "Accept Invitation with Token",
    tokenPlaceholder: "Paste the invitation token from your verified email",
    acceptButton: "Accept invitation",
    acceptedToast: "Family invitation accepted.",
    rejectButton: "Decline",
    rejectedToast: "Family invitation declined.",
    resendButton: "Resend",
    resentToast: "Invitation resent.",
    revokeButton: "Revoke",
    revokedToast: "Invitation revoked.",
    expiresLabel: "Expires",
    emptyOutbound: "No family invitations sent yet.",
    emptyInbound: "No pending family invitations for your account.",
  },
  dependents: {
    title: "Children & Dependents",
    subtitle:
      "Create and manage guardian-controlled minor profiles with strict verification and adulthood transition safeguards.",
    minorIdentityNotice:
      "Guardian-managed minors never have independent login accounts (userId = null). Private details remain hidden until compliance verification succeeds.",
    addMinorTitle: "Register Guardian-Managed Minor",
    addMinorButton: "Submit minor profile for guardian verification",
    createdToast:
      "Minor profile created and submitted for guardian compliance review.",
    selectLabel: "Select dependent",
    relationshipLabel: "Guardian relationship",
    scopeLabel: "Requested authority scope",
    evidenceLabel: "Synthetic verification evidence note",
    editPermittedTitle: "Update Permitted Minor Profile Fields",
    updatedToast: "Minor profile updated.",
    pendingNotice:
      "Guardian authority is pending verification. Private child details remain restricted until approved.",
    restrictedNotice:
      "Access to this minor profile is currently restricted due to a dispute, suspension, revocation, or expiration.",
    adulthoodNotice:
      "Adulthood transition protection: guardian access automatically restricts once a minor reaches age 18.",
    emptyTitle: "No dependents linked yet",
    emptyBody:
      "Register a guardian-managed minor profile above to begin independent compliance verification.",
  },
  guardians: {
    title: "Guardian Authority Management",
    subtitle:
      "Track guardian verification status, request co-guardian authority, inspect verification history, or report custody disputes.",
    governanceNotice:
      "Every guardian is verified independently by compliance administrators. Guardians cannot self-approve or automatically authorize co-guardians.",
    requestTitle: "Request Additional Guardian Authority",
    minorIdLabel: "Minor patient ID (UUID)",
    requestButton: "Submit guardian authority request",
    requestedToast: "Additional guardian authority request submitted.",
    relationshipsTitle: "Your Guardian Relationships",
    timelineTitle: "Verification History Timeline",
    disputeButton: "Report Dispute",
    disputeReasonLabel: "Reason for reporting guardian dispute",
    disputeConfirmTitle: "Report Guardian Authority Dispute?",
    disputeConfirmBody:
      "Reporting a dispute immediately pauses guardian private data access (fail-closed) until compliance review completes.",
    disputedToast: "Guardian dispute recorded; access paused.",
    emptyTitle: "No guardian relationships found",
    emptyBody:
      "Create a guardian-managed minor profile or submit an additional guardian authority request.",
  },
  caregivers: {
    title: "Caregiver Delegation",
    subtitle:
      "Invite trusted caregivers, respond to caregiver invitations, and manage active caregiver relationships.",
    noAutoAccessNotice:
      "Important: Accepting a caregiver relationship does NOT automatically grant access to private health information. You must separately grant explicit, scoped consent in the Privacy & Consent Center.",
    inviteTitle: "Invite a Caregiver",
    emailLabel: "Caregiver email address",
    relationshipLabel: "Relationship label (e.g., Adult Child, Spouse)",
    scopeLabel: "Proposed coordination scope",
    inviteButton: "Send caregiver invitation",
    invitedToast: "Caregiver invitation sent.",
    activeTitle: "Caregiver Relationships",
    pendingSentTitle: "Sent Caregiver Invitations",
    incomingTitle: "Caregiver Invitations Sent to You",
    acceptTokenTitle: "Accept Caregiver Invitation with Token",
    tokenPlaceholder: "Paste caregiver invitation token",
    acceptButton: "Accept caregiver invitation",
    acceptedToast: "Caregiver relationship activated (no automatic medical access).",
    rejectButton: "Decline",
    rejectedToast: "Caregiver invitation declined.",
    revokeInviteButton: "Revoke invitation",
    inviteRevokedToast: "Caregiver invitation revoked.",
    suspendButton: "Suspend",
    revokeButton: "Revoke relationship",
    reasonLabel: "Reason for action",
    suspendConfirmTitle: "Suspend Caregiver Relationship?",
    suspendConfirmBody:
      "Suspending immediately blocks caregiver access until restored or revoked.",
    revokeConfirmTitle: "Revoke Caregiver Relationship?",
    revokeConfirmBody:
      "Revoking permanently ends this caregiver relationship and revokes linked caregiver consent grants.",
    suspendedToast: "Caregiver relationship suspended.",
    revokedToast: "Caregiver relationship revoked.",
    historyTitle: "Relationship Event History",
    manageConsentsLink: "Manage Explicit Consents",
    emptyActive: "No caregiver relationships linked yet.",
  },
  consents: {
    title: "Privacy & Consent Center",
    subtitle:
      "Grant explicit, purpose-bound, category-scoped access to active caregivers and revoke access at any time.",
    safetyFloorNotice:
      "Consent management and immediate revocation are safety-floor controls always available regardless of subscription status.",
    createTitle: "Grant Explicit Consent",
    recipientLabel: "Authorized active caregiver",
    noRecipientsHint:
      "You need at least one active caregiver relationship before granting caregiver consent.",
    purposeLabel: "Purpose of access",
    categoriesLabel: "Health categories to share (explicit opt-in)",
    categoriesHint:
      "No categories are preselected. Choose only the specific categories you want to share.",
    expiresAtLabel: "Expiration date (optional)",
    reviewButton: "Review consent before confirming",
    reviewTitle: "Confirm Explicit Patient Consent",
    reviewWho: "Who receives access",
    reviewWhat: "Categories shared",
    reviewWhy: "Authorized purpose",
    reviewDuration: "Validity duration",
    reviewHowToRevoke: "How to revoke",
    reviewRevokeExplanation:
      "You can revoke this consent grant immediately at any time from this page, regardless of subscription tier.",
    confirmGrantButton: "Confirm & Grant Consent",
    grantedToast: "Explicit consent granted.",
    activeTab: "Active Consents",
    historyTab: "Consent History",
    revokeOneButton: "Revoke grant",
    revokeAllRecipientButton: "Revoke all for recipient",
    revokeReasonLabel: "Revocation reason",
    revokeConfirmTitle: "Revoke Patient Consent?",
    revokeConfirmBody:
      "Revocation takes effect immediately on the next request and is permanently recorded in your privacy log.",
    revokedToast: "Consent grant revoked immediately.",
    revokedAllToast: "All active grants for this recipient were revoked.",
    emptyActive: "No active consent grants.",
    emptyHistory: "No historical or revoked consent grants.",
    untilRevoked: "Until revoked by patient",
  },
  accessHistory: {
    title: "Patient Access History",
    subtitle:
      "Review authorized privacy and access events recorded for your patient profile.",
    privacyNotice:
      "Only authorized privacy-safe event summaries are shown. Raw tokens, internal security metadata, and other patients' records are never disclosed.",
    fromDateLabel: "From date",
    toDateLabel: "To date",
    colTime: "Timestamp",
    colAction: "Action",
    colOutcome: "Outcome",
    colActor: "Actor Reference",
    prevPage: "Previous",
    nextPage: "Next",
    emptyTitle: "No access events found",
    emptyBody:
      "Authorized profile, consent, and health summary activity will appear here.",
  },
  adminGuardians: {
    title: "Compliance Guardian Verification Queue",
    subtitle:
      "Restricted compliance review queue for guardian authority applications. Requires dedicated guardian-review permission, MFA, and recent authentication.",
    syntheticNotice:
      "Synthetic compliance verification workflow — does not represent official government or civil registry verification.",
    filterAll: "All Statuses",
    reviewNoteLabel: "Compliance review note / reason (min 5 characters)",
    approveButton: "Verify Guardian",
    requestInfoButton: "Request Info",
    rejectButton: "Reject",
    suspendButton: "Suspend",
    revokeButton: "Revoke",
    historyButton: "History",
    reviewedToast: "Guardian review decision recorded.",
    statusToast: "Guardian authority status updated.",
    emptyQueue: "No guardian applications match this filter.",
    deniedTitle: "Compliance Guardian Authorization Required",
    securityLink: "Verify MFA & Account Security",
  },
};

const BN_PORTAL: PatientPortalMessages = {
  labels: {
    familyRoles: {
      FAMILY_OWNER: "পরিবার সংগঠক",
      FAMILY_ADMIN: "সহ-সংগঠক",
      ADULT_MEMBER: "প্রাপ্তবয়স্ক সদস্য",
      SENIOR_MEMBER: "সিনিয়র সদস্য",
      MINOR_MEMBER: "শিশু সদস্য",
    },
    familyStatuses: {
      ACTIVE: "সক্রিয়",
      ARCHIVED: "সংরক্ষিত",
      PENDING: "অপেক্ষমাণ",
      ACCEPTED: "গৃহীত",
      REJECTED: "প্রত্যাখ্যাত",
      REVOKED: "বাতিল",
      EXPIRED: "মেয়াদোত্তীর্ণ",
    },
    guardianStatuses: {
      PENDING_REVIEW: "কমপ্লায়েন্স পর্যালোচনার অপেক্ষায়",
      ADDITIONAL_INFO_REQUIRED: "অতিরিক্ত তথ্য প্রয়োজন",
      VERIFIED: "যাচাইকৃত অভিভাবক",
      REJECTED: "প্রত্যাখ্যাত",
      SUSPENDED: "স্থগিত",
      REVOKED: "বাতিল",
      EXPIRED: "মেয়াদোত্তীর্ণ",
    },
    guardianTypes: {
      MOTHER: "মা",
      FATHER: "বাবা",
      LEGAL_GUARDIAN: "আইনি অভিভাবক",
      COURT_APPOINTED: "আদালত-নিযুক্ত অভিভাবক",
    },
    guardianScopes: {
      FULL_PARENTAL: "পূর্ণ অভিভাবকত্ব অধিকার",
      EMERGENCY_AND_CARE: "জরুরি ও যত্ন সমন্বয়",
      VIEW_ONLY: "শুধুমাত্র দেখার অনুমতি",
    },
    caregiverStatuses: {
      ACTIVE: "সক্রিয় সম্পর্ক",
      SUSPENDED: "স্থগিত",
      REVOKED: "বাতিল",
      EXPIRED: "মেয়াদোত্তীর্ণ",
      PENDING: "অপেক্ষমাণ",
      ACCEPTED: "গৃহীত",
      REJECTED: "প্রত্যাখ্যাত",
    },
    caregiverScopes: {
      EMERGENCY_ONLY: "শুধুমাত্র জরুরি প্রস্তুতি",
      CARE_COORDINATION: "যত্ন সমন্বয়",
      FULL_CAREGIVER_DELEGATION: "বিস্তৃত কেয়ারগিভার সহায়তা",
    },
    consentPurposes: {
      PROFILE_VIEW: "মৌলিক প্রোফাইল দেখা",
      EMERGENCY_PROFILE_VIEW: "জরুরি প্রস্তুতি তথ্য দেখা",
      CARE_COORDINATION: "যত্ন সমন্বয়",
      CLINICAL_CONSULTATION: "ক্লিনিকাল পরামর্শ সহায়তা",
      FAMILY_WELLNESS_SUMMARY: "পারিবারিক সুস্থতা সারসংক্ষেপ",
    },
    consentCategories: {
      BLOOD_GROUP: "রক্তের গ্রুপ",
      ALLERGIES: "অ্যালার্জি",
      MEDICATIONS: "চলমান ওষুধ",
      CONDITIONS: "স্বাস্থ্য অবস্থা",
      EMERGENCY_NOTES: "জরুরি নোট",
    },
    consentStatuses: {
      ACTIVE: "সক্রিয়",
      REVOKED: "বাতিল",
      EXPIRED: "মেয়াদোত্তীর্ণ",
    },
    auditOutcomes: {
      ALLOWED: "অনুমোদিত",
      DENIED: "প্রত্যাখ্যাত",
    },
  },
  family: {
    title: "পরিবার ওয়ার্কস্পেস",
    subtitle:
      "ব্যক্তিগত মেডিকেল তথ্য স্বয়ংক্রিয়ভাবে শেয়ার না করেই পরিবারের সদস্য ও আসন ক্ষমতা পরিচালনা করুন।",
    noMedicalNotice:
      "পরিবারের সদস্যপদ বা পেইড সাবস্ক্রিপশন কখনোই কোনো সদস্যের ব্যক্তিগত স্বাস্থ্য তথ্যে স্বয়ংক্রিয় অ্যাক্সেস দেয় না।",
    createTitle: "পরিবার ওয়ার্কস্পেস তৈরি করুন",
    nameLabel: "পরিবারের নাম",
    createButton: "ওয়ার্কস্পেস তৈরি করুন",
    createdToast: "পরিবার ওয়ার্কস্পেস তৈরি হয়েছে।",
    renameButton: "নাম সংরক্ষণ করুন",
    renamedToast: "পরিবারের নাম আপডেট হয়েছে।",
    seatUsageLabel: "সদস্য আসন ক্ষমতা",
    organizerBadge: "সংগঠক",
    directoryTitle: "অনুমোদিত সদস্য তালিকা",
    invitationsLink: "আমন্ত্রণ পরিচালনা",
    transferTitle: "সংগঠক দায়িত্ব হস্তান্তর",
    transferButton: "সংগঠক হস্তান্তর করুন",
    transferConfirmTitle: "সংগঠক দায়িত্ব হস্তান্তর করবেন?",
    transferConfirmBody:
      "নির্বাচিত প্রাপ্তবয়স্ক সদস্য নতুন সংগঠক হবেন এবং আপনি সাধারণ সদস্য হিসেবে থাকবেন।",
    transferredToast: "পরিবারের সংগঠক হস্তান্তর সম্পন্ন হয়েছে।",
    removeMember: "সরান",
    removeConfirmTitle: "সদস্যকে সরিয়ে ফেলবেন?",
    removeConfirmBody:
      "এই সদস্যকে পরিবার ওয়ার্কস্পেস থেকে সরানো হবে। তাঁদের নিজস্ব অ্যাকাউন্ট ও স্বাস্থ্য তথ্য অক্ষুণ্ণ থাকবে।",
    removedToast: "সদস্যকে সরানো হয়েছে।",
    leaveButton: "পরিবার ত্যাগ করুন",
    leaveConfirmTitle: "পরিবার ওয়ার্কস্পেস ত্যাগ করবেন?",
    leaveConfirmBody:
      "আপনি এই পরিবার ত্যাগ করবেন। আপনার ব্যক্তিগত প্রোফাইল ও স্বাস্থ্য তথ্য অক্ষুণ্ণ থাকবে।",
    leftToast: "আপনি পরিবার ওয়ার্কস্পেস ত্যাগ করেছেন।",
    archiveButton: "পরিবার সংরক্ষণ করুন",
    archiveConfirmTitle: "পরিবার ওয়ার্কস্পেস সংরক্ষণ করবেন?",
    archiveConfirmBody:
      "সংরক্ষণ করলে নতুন আমন্ত্রণ বন্ধ হবে, তবে কোনো ব্যক্তিগত স্বাস্থ্য রেকর্ড মুছে যাবে না।",
    archivedToast: "পরিবার ওয়ার্কস্পেস সংরক্ষিত হয়েছে।",
    emptyTitle: "এখনো কোনো সক্রিয় পরিবার ওয়ার্কস্পেস নেই",
    emptyBody:
      "পরিবারের সদস্যদের সংগঠিত করতে ও আমন্ত্রণ পরিচালনা করতে একটি ওয়ার্কস্পেস তৈরি করুন।",
    upgradeHint:
      "একাধিক সদস্য আমন্ত্রণ আপনার সক্রিয় পেশেন্ট সাবস্ক্রিপশন ক্ষমতার উপর নির্ভরশীল।",
  },
  familyInvitations: {
    title: "পারিবারিক আমন্ত্রণ",
    subtitle:
      "যোগ্য প্রাপ্তবয়স্ক বা সিনিয়র সদস্যদের আমন্ত্রণ জানান অথবা আপনার ইমেইলে আসা আমন্ত্রণে সাড়া দিন।",
    deliveryNotice:
      "আমন্ত্রণ টোকেন শুধুমাত্র যাচাইকৃত সার্ভার মাধ্যমে পাঠানো হয় এবং কখনোই তালিকা বা ব্রাউজার স্টোরেজে প্রদর্শিত হয় না।",
    sendTitle: "পারিবারিক আমন্ত্রণ পাঠান",
    emailLabel: "আমন্ত্রিত ব্যক্তির ইমেইল",
    roleLabel: "আমন্ত্রিত ভূমিকা",
    sendButton: "আমন্ত্রণ পাঠান",
    sentToast: "পারিবারিক আমন্ত্রণ তৈরি হয়েছে।",
    pendingOutboundTitle: "প্রেরিত আমন্ত্রণসমূহ",
    pendingInboundTitle: "আপনার কাছে আসা আমন্ত্রণসমূহ",
    acceptByTokenTitle: "টোকেন দিয়ে আমন্ত্রণ গ্রহণ করুন",
    tokenPlaceholder: "আপনার ইমেইলে প্রাপ্ত আমন্ত্রণ টোকেন দিন",
    acceptButton: "আমন্ত্রণ গ্রহণ করুন",
    acceptedToast: "পারিবারিক আমন্ত্রণ গৃহীত হয়েছে।",
    rejectButton: "প্রত্যাখ্যান করুন",
    rejectedToast: "আমন্ত্রণ প্রত্যাখ্যান করা হয়েছে।",
    resendButton: "পুনরায় পাঠান",
    resentToast: "আমন্ত্রণ পুনরায় পাঠানো হয়েছে।",
    revokeButton: "বাতিল করুন",
    revokedToast: "আমন্ত্রণ বাতিল করা হয়েছে।",
    expiresLabel: "মেয়াদ শেষ",
    emptyOutbound: "এখনো কোনো পারিবারিক আমন্ত্রণ পাঠানো হয়নি।",
    emptyInbound: "আপনার অ্যাকাউন্টের জন্য কোনো অপেক্ষমাণ আমন্ত্রণ নেই।",
  },
  dependents: {
    title: "শিশু ও নির্ভরশীল",
    subtitle:
      "কঠোর যাচাইকরণ এবং প্রাপ্তবয়স্কতা সুরক্ষাসহ অভিভাবক-পরিচালিত শিশু প্রোফাইল পরিচালনা করুন।",
    minorIdentityNotice:
      "অপ্রাপ্তবয়স্কদের কখনোই স্বতন্ত্র লগইন অ্যাকাউন্ট থাকে না। কমপ্লায়েন্স যাচাইকরণ সম্পন্ন না হওয়া পর্যন্ত ব্যক্তিগত তথ্য গোপন থাকে।",
    addMinorTitle: "অভিভাবক-পরিচালিত শিশু নিবন্ধন",
    addMinorButton: "যাচাইকরণের জন্য শিশু প্রোফাইল জমা দিন",
    createdToast: "শিশু প্রোফাইল তৈরি ও অভিভাবক যাচাইয়ের জন্য জমা হয়েছে।",
    selectLabel: "নির্ভরশীল নির্বাচন করুন",
    relationshipLabel: "অভিভাবকের সম্পর্ক",
    scopeLabel: "অনুরোধকৃত অধিকার পরিসর",
    evidenceLabel: "কৃত্রিম যাচাইকরণ প্রমাণ নোট",
    editPermittedTitle: "অনুমোদিত শিশুর প্রোফাইল তথ্য আপডেট করুন",
    updatedToast: "শিশুর প্রোফাইল আপডেট হয়েছে।",
    pendingNotice:
      "অভিভাবকত্ব যাচাইকরণ অপেক্ষমাণ রয়েছে। অনুমোদনের আগে ব্যক্তিগত তথ্য সীমাবদ্ধ।",
    restrictedNotice:
      "বিরোধ, স্থগিতাদেশ, বাতিল বা মেয়াদোত্তীর্ণতার কারণে এই প্রোফাইলের অ্যাক্সেস সীমাবদ্ধ।",
    adulthoodNotice:
      "প্রাপ্তবয়স্কতা সুরক্ষা: শিশুর বয়স ১৮ পূর্ণ হলে অভিভাবক অ্যাক্সেস স্বয়ংক্রিয়ভাবে সীমাবদ্ধ হয়।",
    emptyTitle: "এখনো কোনো নির্ভরশীল যুক্ত নেই",
    emptyBody:
      "স্বতন্ত্র কমপ্লায়েন্স যাচাইকরণ শুরু করতে উপরে একটি শিশু প্রোফাইল নিবন্ধন করুন।",
  },
  guardians: {
    title: "অভিভাবকত্ব ব্যবস্থাপনা",
    subtitle:
      "অভিভাবকত্ব যাচাইয়ের অবস্থা দেখুন, সহ-অভিভাবকত্ব অনুরোধ করুন, ইতিহাস পর্যালোচনা করুন বা বিরোধ জানান।",
    governanceNotice:
      "প্রতিটি অভিভাবককে কমপ্লায়েন্স প্রশাসক স্বতন্ত্রভাবে যাচাই করেন। কেউ নিজে অনুমোদন বা সহ-অভিভাবক অনুমোদন করতে পারেন না।",
    requestTitle: "অতিরিক্ত অভিভাবকত্ব অনুরোধ করুন",
    minorIdLabel: "শিশুর পেশেন্ট আইডি (UUID)",
    requestButton: "অভিভাবকত্ব অনুরোধ জমা দিন",
    requestedToast: "অতিরিক্ত অভিভাবকত্ব অনুরোধ জমা হয়েছে।",
    relationshipsTitle: "আপনার অভিভাবকত্ব সম্পর্কসমূহ",
    timelineTitle: "যাচাইকরণ ইতিহাস",
    disputeButton: "বিরোধ জানান",
    disputeReasonLabel: "বিরোধ জানানোর কারণ",
    disputeConfirmTitle: "অভিভাবকত্ব বিরোধ জানাবেন?",
    disputeConfirmBody:
      "বিরোধ জানালে কমপ্লায়েন্স পর্যালোচনা শেষ না হওয়া পর্যন্ত শিশুর ব্যক্তিগত তথ্যে অ্যাক্সেস তাৎক্ষণিকভাবে বন্ধ হবে।",
    disputedToast: "বিরোধ নথিভুক্ত হয়েছে; অ্যাক্সেস স্থগিত করা হয়েছে।",
    emptyTitle: "কোনো অভিভাবকত্ব সম্পর্ক পাওয়া যায়নি",
    emptyBody:
      "একটি শিশু প্রোফাইল তৈরি করুন বা অতিরিক্ত অভিভাবকত্বের জন্য অনুরোধ করুন।",
  },
  caregivers: {
    title: "কেয়ারগিভার ব্যবস্থাপনা",
    subtitle:
      "বিশ্বস্ত কেয়ারগিভারদের আমন্ত্রণ জানান, আমন্ত্রণে সাড়া দিন এবং সক্রিয় সম্পর্ক পরিচালনা করুন।",
    noAutoAccessNotice:
      "গুরুত্বপূর্ণ: কেয়ারগিভার সম্পর্ক গ্রহণ করলেই ব্যক্তিগত স্বাস্থ্য তথ্যে অ্যাক্সেস তৈরি হয় না। গোপনীয়তা ও সম্মতি কেন্দ্র থেকে আলাদাভাবে স্পষ্ট সম্মতি দিতে হবে।",
    inviteTitle: "কেয়ারগিভার আমন্ত্রণ জানান",
    emailLabel: "কেয়ারগিভারের ইমেইল",
    relationshipLabel: "সম্পর্কের বিবরণ (যেমন: সন্তান, জীবনসঙ্গী)",
    scopeLabel: "প্রস্তাবিত সহায়তা পরিসর",
    inviteButton: "কেয়ারগিভার আমন্ত্রণ পাঠান",
    invitedToast: "কেয়ারগিভার আমন্ত্রণ পাঠানো হয়েছে।",
    activeTitle: "কেয়ারগিভার সম্পর্কসমূহ",
    pendingSentTitle: "প্রেরিত কেয়ারগিভার আমন্ত্রণ",
    incomingTitle: "আপনার কাছে আসা কেয়ারগিভার আমন্ত্রণ",
    acceptTokenTitle: "টোকেন দিয়ে কেয়ারগিভার আমন্ত্রণ গ্রহণ করুন",
    tokenPlaceholder: "কেয়ারগিভার আমন্ত্রণ টোকেন দিন",
    acceptButton: "আমন্ত্রণ গ্রহণ করুন",
    acceptedToast:
      "কেয়ারগিভার সম্পর্ক সক্রিয় হয়েছে (স্বয়ংক্রিয় মেডিকেল অ্যাক্সেস নয়)।",
    rejectButton: "প্রত্যাখ্যান করুন",
    rejectedToast: "কেয়ারগিভার আমন্ত্রণ প্রত্যাখ্যান করা হয়েছে।",
    revokeInviteButton: "আমন্ত্রণ বাতিল",
    inviteRevokedToast: "কেয়ারগিভার আমন্ত্রণ বাতিল হয়েছে।",
    suspendButton: "স্থগিত করুন",
    revokeButton: "সম্পর্ক বাতিল করুন",
    reasonLabel: "কারণ",
    suspendConfirmTitle: "কেয়ারগিভার সম্পর্ক স্থগিত করবেন?",
    suspendConfirmBody:
      "স্থগিত করলে কেয়ারগিভারের অ্যাক্সেস তাৎক্ষণিকভাবে বন্ধ হয়ে যাবে।",
    revokeConfirmTitle: "কেয়ারগিভার সম্পর্ক বাতিল করবেন?",
    revokeConfirmBody:
      "বাতিল করলে এই সম্পর্ক স্থায়ীভাবে শেষ হবে এবং যুক্ত সম্মতিসমূহ বাতিল হয়ে যাবে।",
    suspendedToast: "কেয়ারগিভার সম্পর্ক স্থগিত হয়েছে।",
    revokedToast: "কেয়ারগিভার সম্পর্ক বাতিল হয়েছে।",
    historyTitle: "সম্পর্কের ইতিহাস",
    manageConsentsLink: "স্পষ্ট সম্মতি পরিচালনা",
    emptyActive: "এখনো কোনো কেয়ারগিভার সম্পর্ক যুক্ত নেই।",
  },
  consents: {
    title: "গোপনীয়তা ও সম্মতি কেন্দ্র",
    subtitle:
      "সক্রিয় কেয়ারগিভারদের নির্দিষ্ট উদ্দেশ্য ও ক্যাটাগরি-ভিত্তিক স্পষ্ট সম্মতি দিন এবং যেকোনো সময় বাতিল করুন।",
    safetyFloorNotice:
      "সম্মতি ব্যবস্থাপনা ও তাৎক্ষণিক বাতিলকরণ সাবস্ক্রিপশন নির্বিশেষে সর্বদা উন্মুক্ত।",
    createTitle: "স্পষ্ট সম্মতি প্রদান করুন",
    recipientLabel: "অনুমোদিত সক্রিয় কেয়ারগিভার",
    noRecipientsHint:
      "সম্মতি প্রদানের আগে অন্তত একটি সক্রিয় কেয়ারগিভার সম্পর্ক থাকতে হবে।",
    purposeLabel: "অ্যাক্সেসের উদ্দেশ্য",
    categoriesLabel: "শেয়ারযোগ্য স্বাস্থ্য ক্যাটাগরি (স্পষ্ট নির্বাচন)",
    categoriesHint:
      "কোনো ক্যাটাগরি পূর্বনির্বাচিত নয়। শুধুমাত্র যেগুলো শেয়ার করতে চান সেগুলো নির্বাচন করুন।",
    expiresAtLabel: "মেয়াদ শেষের তারিখ (ঐচ্ছিক)",
    reviewButton: "নিশ্চিত করার আগে পর্যালোচনা করুন",
    reviewTitle: "স্পষ্ট রোগীর সম্মতি নিশ্চিত করুন",
    reviewWho: "কে অ্যাক্সেস পাবেন",
    reviewWhat: "কোন তথ্য শেয়ার হবে",
    reviewWhy: "অনুমোদিত উদ্দেশ্য",
    reviewDuration: "বৈধতার সময়কাল",
    reviewHowToRevoke: "কিভাবে বাতিল করবেন",
    reviewRevokeExplanation:
      "আপনি যেকোনো সময় এই পেজ থেকে তাৎক্ষণিকভাবে এই সম্মতি বাতিল করতে পারবেন।",
    confirmGrantButton: "নিশ্চিত করে সম্মতি দিন",
    grantedToast: "স্পষ্ট সম্মতি প্রদান করা হয়েছে।",
    activeTab: "সক্রিয় সম্মতি",
    historyTab: "সম্মতির ইতিহাস",
    revokeOneButton: "সম্মতি বাতিল",
    revokeAllRecipientButton: "এই প্রাপকের সব সম্মতি বাতিল",
    revokeReasonLabel: "বাতিলের কারণ",
    revokeConfirmTitle: "রোগীর সম্মতি বাতিল করবেন?",
    revokeConfirmBody:
      "বাতিলকরণ পরবর্তী অনুরোধ থেকেই তাৎক্ষণিকভাবে কার্যকর হবে এবং অডিট লগে সংরক্ষিত হবে।",
    revokedToast: "সম্মতি তাৎক্ষণিকভাবে বাতিল করা হয়েছে।",
    revokedAllToast: "এই প্রাপকের সকল সক্রিয় সম্মতি বাতিল করা হয়েছে।",
    emptyActive: "কোনো সক্রিয় সম্মতি নেই।",
    emptyHistory: "কোনো ঐতিহাসিক বা বাতিলকৃত সম্মতি নেই।",
    untilRevoked: "রোগী বাতিল না করা পর্যন্ত",
  },
  accessHistory: {
    title: "রোগীর অ্যাক্সেস ইতিহাস",
    subtitle:
      "আপনার রোগীর প্রোফাইলের জন্য নথিভুক্ত অনুমোদিত গোপনীয়তা ও অ্যাক্সেস ইভেন্ট দেখুন।",
    privacyNotice:
      "শুধুমাত্র অনুমোদিত গোপনীয়তা-সুরক্ষিত সারসংক্ষেপ দেখানো হয়। কোনো টোকেন বা অন্য রোগীর তথ্য প্রকাশ করা হয় না।",
    fromDateLabel: "শুরুর তারিখ",
    toDateLabel: "শেষ তারিখ",
    colTime: "সময়",
    colAction: "কার্যক্রম",
    colOutcome: "ফলাফল",
    colActor: "অভিনেতা রেফারেন্স",
    prevPage: "পূর্ববর্তী",
    nextPage: "পরবর্তী",
    emptyTitle: "কোনো অ্যাক্সেস ইভেন্ট পাওয়া যায়নি",
    emptyBody:
      "অনুমোদিত প্রোফাইল, সম্মতি ও স্বাস্থ্য সারসংক্ষেপ কার্যক্রম এখানে দেখা যাবে।",
  },
  adminGuardians: {
    title: "কমপ্লায়েন্স অভিভাবক যাচাইকরণ সারি",
    subtitle:
      "অভিভাবকত্ব আবেদনের সীমাবদ্ধ কমপ্লায়েন্স পর্যালোচনা। ডেডিকেটেড অনুমতি, এমএফএ এবং সাম্প্রতিক প্রমাণীকরণ আবশ্যক।",
    syntheticNotice:
      "কৃত্রিম কমপ্লায়েন্স যাচাইকরণ প্রক্রিয়া — এটি কোনো সরকারি বা নাগরিক নিবন্ধন যাচাইকরণ নয়।",
    filterAll: "সকল অবস্থা",
    reviewNoteLabel: "কমপ্লায়েন্স পর্যালোচনা নোট / কারণ (কমপক্ষে ৫ অক্ষর)",
    approveButton: "অভিভাবক যাচাই করুন",
    requestInfoButton: "তথ্য চান",
    rejectButton: "প্রত্যাখ্যান",
    suspendButton: "স্থগিত",
    revokeButton: "বাতিল",
    historyButton: "ইতিহাস",
    reviewedToast: "অভিভাবক পর্যালোচনা সিদ্ধান্ত সংরক্ষিত হয়েছে।",
    statusToast: "অভিভাবকত্ব অবস্থা আপডেট হয়েছে।",
    emptyQueue: "এই ফিল্টারে কোনো অভিভাবক আবেদন নেই।",
    deniedTitle: "কমপ্লায়েন্স অভিভাবক অনুমোদন প্রয়োজন",
    securityLink: "এমএফএ ও অ্যাকাউন্ট নিরাপত্তা যাচাই করুন",
  },
};

export function getPatientPortalMessages(
  locale: UiLocale,
): PatientPortalMessages {
  return locale === "bn" ? BN_PORTAL : EN_PORTAL;
}
