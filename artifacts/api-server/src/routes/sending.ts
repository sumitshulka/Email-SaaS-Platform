import { BulkUpdateContactsBody, BulkUpdateContactsResponse } from "@workspace/api-zod";
import { bulkUpdateTenantContacts } from "../lib/contact-bulk";
import { contactTagCondition, readContactTags } from "../lib/contact-tags";
import { campaignEmailSuppressionsTable, openCampaignAudienceTable } from "@workspace/db";
import { normalizeOpenRecipients, openCampaignAllowance, openCampaignPlaceholderError, openFollowUpAudienceError, replaceOpenAudience } from "../lib/open-campaigns";
import { campaignFallbackError, fallbackPolicyText } from "../lib/campaign-personalization";
import { accountLocalDateStartUtc, addCalendarDateDays } from "../lib/account-local-date";
import {
  CampaignDateRangeError,
  resolveCampaignDateRange,
  type CampaignReportPeriod,
} from "../lib/campaign-date-range-report";
import {
  buildCampaignDateRangeReportPdf,
  buildCampaignDateRangeReportXlsx,
  type CampaignDateRangeReportData,
} from "../lib/campaign-report-export";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  lt,
  max,
  ne,
  notInArray,
  or,
  sql,
  sum,
} from "drizzle-orm";
import { Router, raw, type IRouter } from "express";
import { alias } from "drizzle-orm/pg-core";
import {
  CreateCampaignBody,
  CreateCampaignResponse,
  RequestCampaignAttachmentUploadBody,
  RequestCampaignAttachmentUploadResponse,
  CreateContactBody,
  CreateContactListBody,
  CreateContactListResponse,
  CreateContactSegmentBody,
  CreateContactSegmentResponse,
  CreateContactResponse,
  ExportContactsBody,
  ExportCampaignDateRangeReportPdfBody,
  ExportCampaignDateRangeReportXlsxBody,
  GetCampaignDateRangeReportQueryParams,
  GetCampaignDateRangeReportResponse,
  GetCampaignHistoryQueryParams,
  GetCampaignHistoryResponse,
  GetCampaignDashboardParams,
  GetCampaignDashboardResponse,
  GetCampaignAttachmentAvailabilityResponse,
  GetCampaignVariantLimitsResponse,
  ApplyCampaignUnsubscribeResponse,
  SetCampaignPausedBody,
  SetCampaignPausedResponse,
  RescheduleCampaignBody,
  RescheduleCampaignParams,
  RescheduleCampaignResponse,
  CancelPausedCampaignParams,
  CancelPausedCampaignResponse,
  RetryUnknownCampaignDeliveriesParams,
  RetryUnknownCampaignDeliveriesResponse,
  GetCampaignRecipientSummaryQueryParams,
  GetCampaignRecipientSummaryResponse,
  GetContactParams,
  GetContactNavigationResponse,
  GetContactReportQueryParams,
  GetContactReportResponse,
  GetContactResponse,
  GetContactEmailHistoryParams,
  GetContactEmailHistoryResponse,
  ListCampaignRepliesParams,
  ListCampaignRepliesResponse,
  ListContactCampaignRepliesParams,
  ListContactCampaignRepliesResponse,
  ListContactLeadStatusUpdatesParams,
  ListContactLeadStatusUpdatesResponse,
  ListContactNotesParams,
  ListContactNotesResponse,
  CreateContactNoteParams,
  CreateContactNoteBody,
  CreateContactNoteResponse,
  GetContactFilterOptionsResponse,
  DeleteCampaignParams,
  DeleteCampaignResponse,
  DeleteContactListParams,
  DeleteContactListResponse,
  DeleteContactSegmentParams,
  DeleteContactSegmentResponse,
  DeleteContactParams,
  DeleteContactResponse,
  GetTenantSendingSettingsResponse,
  GetUserDashboardResponse,
  GetUserDashboardAnalyticsQueryParams,
  GetUserDashboardAnalyticsResponse,
  ImportContactsBody,
  ImportContactsResponse,
  ListCampaignsResponse,
  ListContactListsResponse,
  ListContactOptionsQueryParams,
  ListContactOptionsResponse,
  ListContactSegmentsResponse,
  ListContactsQueryParams,
  ListContactsResponse,
  PreviewCampaignBody,
  PreviewCampaignResponse,
  SendCampaignBody,
  SendCampaignParams,
  SendCampaignResponse,
  TestTenantSendingConnectionBody,
  TestTenantSendingConnectionResponse,
  TestTenantSendingSettingsBody,
  TestTenantSendingSettingsResponse,
  UpdateCampaignBody,
  UpdateCampaignParams,
  UpdateCampaignResponse,
  UpdateContactBody,
  UpdateContactListBody,
  UpdateContactListParams,
  UpdateContactListResponse,
  UpdateContactSegmentBody,
  UpdateContactSegmentParams,
  UpdateContactSegmentResponse,
  UpdateContactParams,
  UpdateContactResponse,
  UpdateTenantSendingSettingsBody,
  UpdateTenantSendingSettingsResponse,
  CreateTenantSendingAccountResponse,
  DeleteTenantSendingAccountParams,
  DeleteTenantSendingAccountResponse,
  ListTenantSendingAccountsResponse,
  SetPrimaryTenantSendingAccountParams,
  SetPrimaryTenantSendingAccountResponse,
  UpdateTenantSendingAccountParams,
  UpdateTenantSendingAccountResponse,
  CheckSenderMailboxBody,
  CheckSenderMailboxResponse,
  ConvertOpenCampaignRecipientToContactBody,
  ConvertOpenCampaignRecipientToContactParams,
  ConvertOpenCampaignRecipientToContactResponse,
} from "@workspace/api-zod";
import type { TenantSendingSettingsInput } from "@workspace/api-zod";
import { smtpConnectionDiagnostic } from "../lib/smtp-diagnostics";
import { MicrosoftSenderError } from "../lib/microsoft-sender";
import {
  companiesTable,
  contactFieldKeys,
  contactFieldOptionsTable,
  contactImportTemplatesTable,
  contactLeadStatusUpdatesTable,
  contactNotesTable,
  contactListMembersTable,
  contactListsTable,
  contactSegmentsTable,
  contactsTable,
  db,
  emailCampaignRecipientsTable,
  emailCampaignRepliesTable,
  emailCampaignsTable,
  emailSendAttemptsTable,
  paymentsTable,
  prospectsTable,
  subscriptionPackagesTable,
  tenantSendingConfigurationTable,
  userSubscriptionsTable,
  usersTable,
} from "@workspace/db";
import ExcelJS from "exceljs";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { lookup } from "node:dns/promises";
import type { ContactFieldKey } from "@workspace/db";
import {
  sendTenantEmail,
  verifyTenantEmailConnection,
  type TenantSendingEmailConfiguration,
} from "../lib/application-email";
import {
  renderCampaignForContact,
  sanitizeCampaignHtml,
} from "../lib/campaign-template";
import {
  removeExcludedCampaignContacts,
  summarizeCampaignAudience,
  uniqueCampaignRecipients,
} from "../lib/campaign-audience";
import { decryptSecret, encryptSecret } from "../lib/security";
import { parseDeliveryReports } from "../lib/delivery-report-parser";
import { ingestDeliveryReports } from "../lib/delivery-report-ingestion";
import {
  estimateCampaignDeliveryAfterQueueSeconds,
  estimateCampaignQueueDeliverySeconds,
  getCampaignMinimumSpacingSeconds,
  getPlatformSettings,
  lockPlatformSettings,
} from "../lib/platform-settings";
import {
  describeBlockedCampaignFields,
  findProhibitedCampaignContent,
} from "../lib/profanity-filter";
import {
  assignCampaignVariants,
  inheritFollowUpSubjectAssignment,
  normalizeCampaignVariantValues,
  prefixReplySubject,
  summarizeCampaignVariantResults,
} from "../lib/campaign-variants";
import {
  applyCampaignUnsubscribeToken,
  createCampaignUnsubscribeUrls,
  getPublicAppOrigin,
  InvalidUnsubscribeTokenError,
  normalizePublicAppOrigin,
} from "../lib/campaign-unsubscribe";
import { getCurrentSubscriptionForUser } from "../lib/billing";
import { getSubscriptionAddOnsDashboard } from "../lib/add-on-entitlements";
import { requireUserRole } from "../lib/session";
import { verifyContactEmail } from "../lib/contact-email-verifier";
import {
  createCampaignAttachmentUpload,
  isCampaignAttachmentStorageConfigured,
  readCampaignAttachments,
  uploadCampaignAttachment,
  validateAttachmentList,
} from "../lib/campaign-attachments";
import {
  companyDomainKey,
  companyProfileFields,
  companyProfileFrom,
  mergeCompatibleCompanyProfiles,
} from "../lib/company-profile";

const router: IRouter = Router();
const firstListMembership = alias(contactListMembersTable, "contact_list_membership_first");
const secondListMembership = alias(contactListMembersTable, "contact_list_membership_second");
const MASKED_CREDENTIAL = "••••••";
const contactEnrichmentFields = [
  "jobTitle",
  "department",
  "seniority",
  "mobilePhone",
  "websiteUrl",
  "twitterUrl",
  "facebookUrl",
  "instagramUrl",
  "location",
  "preferredLanguage",
  "timeZone",
  "lifecycleStage",
  "leadStatus",
  "leadSource",
  "interests",
  "goals",
  "painPoints",
  "personalizationContext",
  "notes",
  "companyWebsiteUrl",
  "companyDomain",
  "companyIndustry",
  "companySize",
  "companyRevenueRange",
  "companyDescription",
  "companyPhoneNumber",
  "companyLinkedinUrl",
  "companyLocation",
] as const;
const contactTextFields = [
  "email",
  "firstName",
  "lastName",
  "companyName",
  "linkedinUrl",
  "phoneNumber",
  ...contactEnrichmentFields,
] as const;

function normalizedContactInput(input: unknown): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const normalized = { ...(input as Record<string, unknown>) };
  // `name` is retained in the contract for legacy clients, but is always derived
  // from the structured name fields.
  delete normalized.name;
  for (const field of contactTextFields) {
    if (typeof normalized[field] === "string") {
      normalized[field] = normalized[field].trim();
    }
  }
  return normalized;
}

type SendingTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
const normalizeContactOption = (value: string) => value.trim().toLowerCase();

async function getTenantContactOptionSet(
  tx: SendingTransaction,
  userId: string,
): Promise<Set<string>> {
  const options = await tx
    .select({
      field: contactFieldOptionsTable.fieldKey,
      normalizedValue: contactFieldOptionsTable.normalizedValue,
    })
    .from(contactFieldOptionsTable)
    .where(eq(contactFieldOptionsTable.userId, userId));
  return new Set(options.map(option => `${option.field}:${option.normalizedValue}`));
}

function isStandardTimeZone(value: string): boolean {
  if (value === "UTC") return true;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function contactFieldValueIssue(
  input: Record<string, unknown>,
  optionSet: Set<string>,
  previous?: typeof contactsTable.$inferSelect,
  action: "save" | "import" = "save",
): { field: ContactFieldKey | "timeZone"; message: string } | null {
  for (const field of contactFieldKeys) {
    const value = input[field];
    if (value === undefined || value === null || value === "") continue;
    if (typeof value !== "string") {
      return { field, message: `Choose a configured ${field} value.` };
    }
    if (previous?.[field] === value) continue;
    if (!optionSet.has(`${field}:${normalizeContactOption(value)}`)) {
      const suffix = action === "import" ? "before importing this row" : "before saving this contact";
      return {
        field,
        message: `Add "${value}" to Contact field settings ${suffix}.`,
      };
    }
  }
  const timeZone = input.timeZone;
  if (timeZone === undefined || timeZone === null || timeZone === "") return null;
  if (typeof timeZone !== "string" || (previous?.timeZone !== timeZone && !isStandardTimeZone(timeZone))) {
    return {
      field: "timeZone",
      message: "Choose a standard time zone before saving this contact.",
    };
  }
  return null;
}

function optionalContactValue(value?: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function tenantSendingEmailConfiguration(
  userId: string,
  settings: TenantSendingSettingsInput,
  existing?: typeof tenantSendingConfigurationTable.$inferSelect,
): TenantSendingEmailConfiguration | null {
  const username =
    settings.username?.trim() ||
    (existing ? decryptSecret(existing.usernameEncrypted) : "");
  const password =
    settings.password ||
    (existing ? decryptSecret(existing.passwordEncrypted) : "");
  const microsoftOAuth = existing?.authenticationMethod === "microsoft_oauth" &&
    settings.provider === "microsoft_365" && settings.fromEmail.toLowerCase() === existing.fromEmail.toLowerCase() &&
    !settings.password && (!settings.username || settings.username.trim() === decryptSecret(existing.usernameEncrypted));
  if ((!username || !password) && !microsoftOAuth) return null;

  return {
    id: existing?.id,
    authenticationMethod: microsoftOAuth ? "microsoft_oauth" : "password",
    userId,
    provider: settings.provider,
    host: settings.host.trim(),
    port: settings.port,
    encryption: settings.encryption,
    usernameEncrypted:
      settings.username?.trim() || !existing
        ? encryptSecret(username)
        : existing.usernameEncrypted,
    passwordEncrypted:
      settings.password || !existing
        ? encryptSecret(password)
        : existing.passwordEncrypted,
    fromName: settings.fromName.trim(),
    fromEmail: settings.fromEmail.trim().toLowerCase(),
    replyTo: optionalContactValue(settings.replyTo)?.toLowerCase() ?? null,
  };
}

function matchesSavedTenantSendingConfiguration(
  saved: typeof tenantSendingConfigurationTable.$inferSelect,
  tested: TenantSendingEmailConfiguration,
): boolean {
  return (
    saved.provider === tested.provider &&
    saved.host === tested.host &&
    saved.port === tested.port &&
    saved.encryption === tested.encryption &&
    decryptSecret(saved.usernameEncrypted) ===
      decryptSecret(tested.usernameEncrypted) &&
    decryptSecret(saved.passwordEncrypted) ===
      decryptSecret(tested.passwordEncrypted) &&
    saved.fromName === tested.fromName &&
    saved.fromEmail.toLowerCase() === tested.fromEmail.toLowerCase() &&
    (saved.replyTo?.toLowerCase() ?? null) ===
      (tested.replyTo?.toLowerCase() ?? null)
  );
}

function contactEnrichmentPatch(
  input: Record<string, unknown>,
  includeCompanyProfile = true,
): Partial<typeof contactsTable.$inferInsert> {
  const patch: Partial<typeof contactsTable.$inferInsert> = {};
  for (const field of contactEnrichmentFields) {
    if (!includeCompanyProfile && companyProfileFields.includes(field as (typeof companyProfileFields)[number])) continue;
    if (input[field] === undefined) continue;
    const value = input[field];
    if (value === null) {
      patch[field] = null;
    } else if (typeof value === "string") {
      patch[field] = value.trim() || null;
    }
  }
  return patch;
}

function clearLegacyCompanyProfile(): Partial<typeof contactsTable.$inferInsert> {
  return {
    companyName: null,
    companyWebsiteUrl: null,
    companyDomain: null,
    companyIndustry: null,
    companySize: null,
    companyRevenueRange: null,
    companyDescription: null,
    companyPhoneNumber: null,
    companyLinkedinUrl: null,
    companyLocation: null,
  };
}

function contactCompanyPatch(
  profile: ReturnType<typeof companyProfileFrom>,
): Partial<typeof contactsTable.$inferInsert> {
  return {
    companyName: profile.companyName,
    companyWebsiteUrl: profile.companyWebsiteUrl,
    companyDomain: profile.companyDomain,
    companyIndustry: profile.companyIndustry,
    companySize: profile.companySize,
    companyRevenueRange: profile.companyRevenueRange,
    companyDescription: profile.companyDescription,
    companyPhoneNumber: profile.companyPhoneNumber,
    companyLinkedinUrl: profile.companyLinkedinUrl,
    companyLocation: profile.companyLocation,
  };
}

function publicCompanyPayload(company: typeof companiesTable.$inferSelect) {
  const {
    userId: _userId,
    companyDomainKey: _companyDomainKey,
    ...publicCompany
  } = company;
  return publicCompany;
}

function sendingSettingsResponse(
  config: typeof tenantSendingConfigurationTable.$inferSelect | undefined,
) {
  return {
    provider: config?.provider ?? "other",
    host: config?.host ?? null,
    port: config?.port ?? null,
    encryption: config?.encryption ?? null,
    username: config ? MASKED_CREDENTIAL : null,
    authenticationMethod: config?.authenticationMethod ?? "password",
    credentialsConfigured: Boolean(config && (config.authenticationMethod === "microsoft_oauth" ||
      (decryptSecret(config.usernameEncrypted) && decryptSecret(config.passwordEncrypted)))),
    fromName: config?.fromName ?? null,
    fromEmail: config?.fromEmail ?? null,
    replyTo: config?.replyTo ?? null,
    verified: Boolean(config?.verifiedAt),
    verifiedAt: config?.verifiedAt ?? null,
    connectionCheckStatus: config?.connectionCheckStatus ?? null,
    connectionCheckAt: config?.connectionCheckAt ?? null,
    inboxHost: config?.inboxHost ?? null,
    inboxConnectedAt: config?.inboxConnectedAt ?? null,
    updatedAt: config?.updatedAt ?? null,
  };
}

function sendingAccountResponse(
  config: typeof tenantSendingConfigurationTable.$inferSelect,
  activeCampaignCount = 0,
) {
  return {
    ...sendingSettingsResponse(config),
    id: config.id,
    isPrimary: config.isPrimary,
    lastUsedAt: config.lastUsedAt,
    activeCampaignCount,
  };
}

async function tenantEmailAccountLimit(userId: string): Promise<number> {
  const { subscription } = await getCurrentSubscriptionForUser(userId);
  if (subscription?.status !== "active") return 1;
  const addOns = subscription.package.packageType === "primary" &&
    subscription.package.amountMinor > 0
    ? await getSubscriptionAddOnsDashboard(userId)
    : null;
  return subscription.package.emailAccountLimit +
    (addOns?.balances.mailboxes.additionalSlots ?? 0);
}

async function getContactQuota(userId: string) {
  const [contactCount, settings, { subscription }] = await Promise.all([
    db
      .select({ value: count() })
      .from(contactsTable)
      .where(eq(contactsTable.userId, userId)),
    getPlatformSettings(),
    getCurrentSubscriptionForUser(userId),
  ]);
  const used = Number(contactCount[0]?.value ?? 0);
  const activeSubscription =
    subscription?.status === "active" ? subscription : null;
  const requiresSubscription =
    !activeSubscription && !settings.allowUserWithoutSubscription;
  const limit = requiresSubscription
    ? 0
    : Math.min(
        activeSubscription?.package.contactLimit ?? settings.maxContactsPerUser,
        settings.maxContactsPerUser,
      );
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    canAdd: !requiresSubscription && used < limit,
    requiresSubscription,
  };
}

async function getContactPayload(
  userId: string,
  contact: typeof contactsTable.$inferSelect,
) {
  const [memberships, companyRows] = await Promise.all([
    db
      .select({ listId: contactListMembersTable.listId })
      .from(contactListMembersTable)
      .where(
        and(
          eq(contactListMembersTable.userId, userId),
          eq(contactListMembersTable.contactId, contact.id),
        ),
      ),
    contact.companyId
      ? db
          .select()
          .from(companiesTable)
          .where(
            and(
              eq(companiesTable.id, contact.companyId),
              eq(companiesTable.userId, userId),
            ),
          )
          .limit(1)
      : Promise.resolve([]),
  ]);
  return {
    ...contact,
    tags: (await readContactTags(userId, [contact.id])).get(contact.id) ?? [],
    company: companyRows[0] ? publicCompanyPayload(companyRows[0]) : null,
    name:
      [contact.firstName, contact.lastName].filter(Boolean).join(" ") ||
      contact.name,
    listIds: memberships.map((membership) => membership.listId),
  };
}

async function getTenantContactEmailHistory(
  userId: string,
  contactFilter?: string | readonly string[],
) {
  const filters = [
    eq(emailCampaignRecipientsTable.userId, userId),
    gt(emailCampaignRecipientsTable.attempts, 0),
    ...(typeof contactFilter === "string"
      ? [eq(emailCampaignRecipientsTable.contactId, contactFilter)]
      : contactFilter
        ? contactFilter.length
          ? [inArray(emailCampaignRecipientsTable.contactId, [...contactFilter])]
          : []
        : []),
  ];
  if (Array.isArray(contactFilter) && contactFilter.length === 0) return [];

  const history = await db
    .select({
      id: emailCampaignRecipientsTable.id,
      contactId: emailCampaignRecipientsTable.contactId,
      campaignId: emailCampaignRecipientsTable.campaignId,
      campaignName: emailCampaignsTable.name,
      campaignType: sql<"follow_up" | null>`case when ${emailCampaignsTable.parentCampaignId} is not null then 'follow_up' else null end`,
      email: emailCampaignRecipientsTable.email,
      subject: emailCampaignsTable.subject,
      status: emailCampaignRecipientsTable.status,
      attempts: emailCampaignRecipientsTable.attempts,
      lastAttemptAt: max(emailSendAttemptsTable.attemptedAt),
      deliveredAt: emailCampaignRecipientsTable.deliveredAt,
      reportOutcome: emailCampaignRecipientsTable.reportOutcome,
      reportSource: emailCampaignRecipientsTable.reportSource,
      reportEvidenceVerification:
        emailCampaignRecipientsTable.reportEvidenceVerification,
      reportDiagnostic: emailCampaignRecipientsTable.reportDiagnostic,
      reportAt: emailCampaignRecipientsTable.reportAt,
      lastError: emailCampaignRecipientsTable.lastError,
      createdAt: emailCampaignRecipientsTable.createdAt,
    })
    .from(emailCampaignRecipientsTable)
    .innerJoin(
      emailCampaignsTable,
      and(
        eq(emailCampaignsTable.id, emailCampaignRecipientsTable.campaignId),
        eq(emailCampaignsTable.userId, userId),
      ),
    )
    .innerJoin(
      emailSendAttemptsTable,
      and(
        eq(emailSendAttemptsTable.recipientId, emailCampaignRecipientsTable.id),
        eq(emailSendAttemptsTable.userId, userId),
      ),
    )
    .where(and(...filters))
    .groupBy(
      emailCampaignRecipientsTable.id,
      emailCampaignRecipientsTable.contactId,
      emailCampaignRecipientsTable.campaignId,
      emailCampaignsTable.name,
      emailCampaignsTable.parentCampaignId,
      emailCampaignsTable.subject,
      emailCampaignRecipientsTable.email,
      emailCampaignRecipientsTable.status,
      emailCampaignRecipientsTable.attempts,
      emailCampaignRecipientsTable.deliveredAt,
      emailCampaignRecipientsTable.reportOutcome,
      emailCampaignRecipientsTable.reportSource,
      emailCampaignRecipientsTable.reportEvidenceVerification,
      emailCampaignRecipientsTable.reportDiagnostic,
      emailCampaignRecipientsTable.reportAt,
      emailCampaignRecipientsTable.lastError,
      emailCampaignRecipientsTable.createdAt,
    )
    .orderBy(
      desc(max(emailSendAttemptsTable.attemptedAt)),
      desc(emailCampaignRecipientsTable.createdAt),
    );
  const latestAttempts = await db
    .select({
      recipientId: emailSendAttemptsTable.recipientId,
      messageId: emailSendAttemptsTable.messageId,
      smtpResponse: emailSendAttemptsTable.smtpResponse,
    })
    .from(emailSendAttemptsTable)
    .where(
      and(
        eq(emailSendAttemptsTable.userId, userId),
        inArray(
          emailSendAttemptsTable.recipientId,
          history.map((email) => email.id),
        ),
      ),
    )
    .orderBy(
      desc(emailSendAttemptsTable.attemptedAt),
      desc(emailSendAttemptsTable.id),
    );
  const latestAttemptByRecipient = new Map<
    string,
    (typeof latestAttempts)[number]
  >();
  for (const attempt of latestAttempts) {
    if (!latestAttemptByRecipient.has(attempt.recipientId)) {
      latestAttemptByRecipient.set(attempt.recipientId, attempt);
    }
  }
  return history.map((email) => {
    const latestAttempt = latestAttemptByRecipient.get(email.id);
    return {
      ...email,
      messageId: latestAttempt?.messageId ?? null,
      smtpResponse: latestAttempt?.smtpResponse ?? null,
    };
  });
}

async function isValidTenantListSelection(
  userId: string,
  listIds: string[],
  activeOnly = false,
): Promise<boolean> {
  const uniqueIds = [...new Set(listIds)];
  if (uniqueIds.length !== listIds.length) return false;
  if (uniqueIds.length === 0) return true;
  const conditions = [
    eq(contactListsTable.userId, userId),
    inArray(contactListsTable.id, uniqueIds),
  ];
  if (activeOnly) conditions.push(eq(contactListsTable.active, true));
  const rows = await db
    .select({ id: contactListsTable.id })
    .from(contactListsTable)
    .where(and(...conditions));
  return rows.length === uniqueIds.length;
}

function campaignListIds(campaign: {
  listId?: string | null;
  listIds?: string[] | null;
}): string[] {
  const ids =
    campaign.listIds && campaign.listIds.length > 0
      ? campaign.listIds
      : campaign.listId
        ? [campaign.listId]
        : [];
  return [...new Set(ids)];
}

async function contactListPayloads(userId: string) {
  const [lists, memberships] = await Promise.all([
    db
      .select()
      .from(contactListsTable)
      .where(eq(contactListsTable.userId, userId))
      .orderBy(desc(contactListsTable.createdAt)),
    db
      .select({
        listId: contactListMembersTable.listId,
        value: count(),
      })
      .from(contactListMembersTable)
      .where(eq(contactListMembersTable.userId, userId))
      .groupBy(contactListMembersTable.listId),
  ]);
  const counts = new Map(memberships.map((row) => [row.listId, row.value]));
  return lists.map((list) => ({
    ...list,
    contactCount: counts.get(list.id) ?? 0,
  }));
}

async function campaignPayloads(
  userId: string,
  selectedCampaigns?: (typeof emailCampaignsTable.$inferSelect)[],
) {
  const campaigns =
    selectedCampaigns ??
    (await db
      .select()
      .from(emailCampaignsTable)
      .where(eq(emailCampaignsTable.userId, userId))
      .orderBy(desc(emailCampaignsTable.createdAt)));
  const forecastCampaigns = selectedCampaigns
    ? await db
        .select()
        .from(emailCampaignsTable)
        .where(
          and(
            eq(emailCampaignsTable.userId, userId),
            or(
              eq(emailCampaignsTable.status, "queued"),
              eq(emailCampaignsTable.status, "sending"),
            ),
          ),
        )
    : campaigns;
  const calculationCampaigns = [
    ...new Map(
      [...campaigns, ...forecastCampaigns].map((campaign) => [
        campaign.id,
        campaign,
      ]),
    ).values(),
  ];
  const senderAccountIds = [
    ...new Set(
      calculationCampaigns
        .map((campaign) => campaign.senderAccountId)
        .filter((senderAccountId): senderAccountId is string => senderAccountId !== null),
    ),
  ];
  const senderAccounts =
    senderAccountIds.length === 0
      ? []
      : await db
          .select({
            id: tenantSendingConfigurationTable.id,
            fromEmail: tenantSendingConfigurationTable.fromEmail,
          })
          .from(tenantSendingConfigurationTable)
          .where(
            and(
              eq(tenantSendingConfigurationTable.userId, userId),
              inArray(tenantSendingConfigurationTable.id, senderAccountIds),
            ),
          );
  const senderEmailById = new Map(
    senderAccounts.map((senderAccount) => [senderAccount.id, senderAccount.fromEmail]),
  );
  const draftListIds = [
    ...new Set(
      campaigns
        .filter((campaign) => campaign.status === "draft")
        .flatMap(campaignListIds),
    ),
  ];
  const [recipients, eligibleMemberships, settings] = await Promise.all([
    db
      .select({
        campaignId: emailCampaignRecipientsTable.campaignId,
        status: emailCampaignRecipientsTable.status,
        reportOutcome: emailCampaignRecipientsTable.reportOutcome,
        nextAttemptAt: emailCampaignRecipientsTable.nextAttemptAt,
        createdAt: emailCampaignRecipientsTable.createdAt,
      })
      .from(emailCampaignRecipientsTable)
      .where(
        selectedCampaigns
          ? and(
              eq(emailCampaignRecipientsTable.userId, userId),
              inArray(
                emailCampaignRecipientsTable.campaignId,
                calculationCampaigns.map((campaign) => campaign.id),
              ),
            )
          : eq(emailCampaignRecipientsTable.userId, userId),
      ),
    draftListIds.length === 0
      ? Promise.resolve(
          [] as { listId: string; contactId: string; email: string }[],
        )
      : db
          .select({
            listId: contactListMembersTable.listId,
            contactId: contactsTable.id,
            email: contactsTable.email,
          })
          .from(contactListMembersTable)
          .innerJoin(
            contactsTable,
            and(
              eq(contactsTable.id, contactListMembersTable.contactId),
              eq(contactsTable.userId, contactListMembersTable.userId),
            ),
          )
          .where(
            and(
              eq(contactListMembersTable.userId, userId),
              inArray(contactListMembersTable.listId, draftListIds),
              eq(contactsTable.subscribed, true),
            ),
          ),
    getPlatformSettings(),
  ]);
  const estimateNow = new Date();
  const senderAccountByCampaign = new Map(
    calculationCampaigns.map((campaign) => [campaign.id, campaign.senderAccountId]),
  );
  const recentAttempts = await db
    .select({
      senderAccountId: sql<string | null>`coalesce(${emailSendAttemptsTable.senderAccountId}, ${emailCampaignsTable.senderAccountId})`,
      attemptedAt: emailSendAttemptsTable.attemptedAt,
      completedAt: emailSendAttemptsTable.completedAt,
    })
    .from(emailSendAttemptsTable)
    .leftJoin(
      emailCampaignRecipientsTable,
      eq(
        emailCampaignRecipientsTable.id,
        emailSendAttemptsTable.recipientId,
      ),
    )
    .leftJoin(
      emailCampaignsTable,
      eq(emailCampaignsTable.id, emailCampaignRecipientsTable.campaignId),
    )
    .where(
      and(
        eq(emailSendAttemptsTable.userId, userId),
        gte(
          emailSendAttemptsTable.attemptedAt,
          new Date(estimateNow.getTime() - 24 * 60 * 60 * 1000),
        ),
      ),
    )
    .orderBy(asc(emailSendAttemptsTable.attemptedAt));
  const activeCampaignIds = new Set(
    forecastCampaigns
      .filter(
        (campaign) =>
          campaign.status === "queued" || campaign.status === "sending",
      )
      .map((campaign) => campaign.id),
  );
  const inProgressCampaignIds = new Set(
    recipients
      .filter(
        (recipient) =>
          recipient.status === "sending" &&
          activeCampaignIds.has(recipient.campaignId),
      )
      .map((recipient) => recipient.campaignId),
  );
  const queuedWorkStartAt = new Date(
    estimateNow.getTime() +
      (inProgressCampaignIds.size > 0
        ? Math.max(1, settings.queuePollingSeconds) * 1000
        : 0),
  );
  const queuedRecipients = recipients
    .filter(
      (recipient) =>
        recipient.status === "queued" &&
        activeCampaignIds.has(recipient.campaignId),
    )
    .map((recipient) => ({
      campaignId: recipient.campaignId,
      senderAccountId:
        senderAccountByCampaign.get(recipient.campaignId) ?? null,
      nextAttemptAt:
        recipient.nextAttemptAt > queuedWorkStartAt
          ? recipient.nextAttemptAt
          : queuedWorkStartAt,
      createdAt: recipient.createdAt,
    }));
  const queueForecast = estimateCampaignQueueDeliverySeconds(
    queuedRecipients,
    settings,
    recentAttempts,
    estimateNow,
  );
  const counts = new Map<
    string,
    {
      recipients: number;
      queued: number;
      delivered: number;
      bounced: number;
      suppressed: number;
      unknown: number;
    }
  >();
  for (const recipient of recipients) {
    const total = counts.get(recipient.campaignId) ?? {
      recipients: 0,
      queued: 0,
      delivered: 0,
      bounced: 0,
      suppressed: 0,
      unknown: 0,
    };
    total.recipients += 1;
    if (recipient.status === "queued" || recipient.status === "sending") {
      total.queued += 1;
    }
    if (recipient.status === "delivered") {
      total.delivered += 1;
    }
    // Provider-reported terminal failures supplement SMTP outcomes; one
    // recipient is counted only once even when both sources report a failure.
    if (
      recipient.status === "bounced" ||
      recipient.reportOutcome === "bounced" ||
      recipient.reportOutcome === "failed"
    ) {
      total.bounced += 1;
    }
    if (recipient.status === "suppressed") {
      total.suppressed += 1;
    }
    if (recipient.status === "unknown") {
      total.unknown += 1;
    }
    counts.set(recipient.campaignId, total);
  }
  const openAudienceCounts = new Map((await db.select({
    campaignId: openCampaignAudienceTable.campaignId, value: count(),
  }).from(openCampaignAudienceTable).where(eq(openCampaignAudienceTable.userId, userId))
    .groupBy(openCampaignAudienceTable.campaignId)).map(row => [row.campaignId, Number(row.value)]));
  return campaigns.map((campaign) => {
    const deliveryCounts = counts.get(campaign.id) ?? {
      recipients: 0,
      queued: 0,
      delivered: 0,
      bounced: 0,
      suppressed: 0,
      unknown: 0,
    };
    const listIds = campaignListIds(campaign);
    const excludedContactIds = new Set(campaign.excludedContactIds ?? []);
    const eligibleAudience =
      campaign.status === "draft"
        ? summarizeCampaignAudience(
            removeExcludedCampaignContacts(
              eligibleMemberships,
              [...excludedContactIds],
            ),
            listIds,
          )
        : null;
    const recipientCount =
      campaign.status === "draft"
        ? campaign.audienceType === "open" ? (openAudienceCounts.get(campaign.id) ?? 0) : (eligibleAudience?.uniqueRecipients ?? 0)
        : deliveryCounts.recipients;
    const remainingRecipients =
      campaign.status === "draft"
        ? recipientCount
        : campaign.status === "completed"
          ? 0
          : deliveryCounts.queued;
    const estimatedDurationSeconds =
      campaign.status === "completed"
        ? 0
        : campaign.status === "draft"
          ? estimateCampaignDeliveryAfterQueueSeconds(
              remainingRecipients,
              settings,
              queueForecast.projectedAttemptTimesBySenderAccount.get(
                campaign.senderAccountId,
              ) ?? [],
              recentAttempts.some(
                (attempt) =>
                  attempt.senderAccountId === campaign.senderAccountId,
              ),
              estimateNow,
              queuedWorkStartAt,
            )
          : Math.max(
              queueForecast.durationSecondsByCampaign.get(campaign.id) ?? 0,
              inProgressCampaignIds.has(campaign.id)
                ? Math.max(1, settings.queuePollingSeconds)
                : 0,
            );
    const variants = normalizeCampaignVariantValues(campaign);
    return {
      ...campaign,
      campaignType: campaign.parentCampaignId ? "follow_up" : "primary",
      subjectVariants: variants.subject,
      greetingVariants: variants.greeting,
      signatureVariants: variants.signature,
      senderEmail:
        campaign.senderEmail ??
        senderEmailById.get(campaign.senderAccountId ?? "") ??
        null,
      listId: listIds[0] ?? campaign.listId ?? null,
      listIds,
      ...deliveryCounts,
      recipients: recipientCount,
      estimatedDurationSeconds,
    };
  });
}

function cleanedVariantValues(values: {
  subject?: string[];
  greeting?: string[];
  signature?: string[];
}) {
  return {
    subject: (values.subject ?? []).map((value) => value.trim()).filter(Boolean),
    greeting: (values.greeting ?? []).map((value) => value.trim()).filter(Boolean),
    signature: (values.signature ?? []).map((value) => value.trim()).filter(Boolean),
  };
}

function campaignVariantLimits(settings: Awaited<ReturnType<typeof getPlatformSettings>>) {
  return GetCampaignVariantLimitsResponse.parse({
    subject: {
      minimum: settings.subjectVariantMinimum,
      maximum: settings.subjectVariantMaximum,
    },
    greeting: {
      minimum: settings.greetingVariantMinimum,
      maximum: settings.greetingVariantMaximum,
    },
    signature: {
      minimum: settings.signatureVariantMinimum,
      maximum: settings.signatureVariantMaximum,
    },
  });
}

function variantLimitError(
  variants: ReturnType<typeof cleanedVariantValues>,
  settings: Awaited<ReturnType<typeof getPlatformSettings>>,
): string | null {
  if (variants.subject.length === 0) return "Add at least one subject line.";
  return campaignVariantCountError(variants, settings);
}

function campaignVariantCountError(
  variants: ReturnType<typeof cleanedVariantValues>,
  settings: Awaited<ReturnType<typeof getPlatformSettings>>,
): string | null {
  if (variants.subject.length > settings.subjectVariantMaximum) {
    return `Use no more than ${settings.subjectVariantMaximum} subject line variants.`;
  }
  if (variants.greeting.length > settings.greetingVariantMaximum) {
    return `Use no more than ${settings.greetingVariantMaximum} greeting variants.`;
  }
  if (variants.signature.length > settings.signatureVariantMaximum) {
    return `Use no more than ${settings.signatureVariantMaximum} signature variants.`;
  }
  return null;
}

async function completeCampaignIfFinished(
  userId: string,
  campaignId: string,
): Promise<void> {
  const [unfinished] = await db
    .select({ value: count() })
    .from(emailCampaignRecipientsTable)
    .where(
      and(
        eq(emailCampaignRecipientsTable.userId, userId),
        eq(emailCampaignRecipientsTable.campaignId, campaignId),
        inArray(emailCampaignRecipientsTable.status, ["queued", "sending"]),
      ),
    );
  if ((unfinished?.value ?? 0) > 0) return;
  await db
    .update(emailCampaignsTable)
    .set({ status: "completed", completedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(emailCampaignsTable.userId, userId),
        eq(emailCampaignsTable.id, campaignId),
        inArray(emailCampaignsTable.status, ["queued", "sending"]),
      ),
    );
}

router.get("/sending/settings", requireUserRole, async (req, res): Promise<void> => {
  const [config] = await db
    .select()
    .from(tenantSendingConfigurationTable)
    .where(eq(tenantSendingConfigurationTable.userId, req.authUser!.id))
    .orderBy(desc(tenantSendingConfigurationTable.isPrimary), asc(tenantSendingConfigurationTable.createdAt))
    .limit(1);
  res.json(GetTenantSendingSettingsResponse.parse(sendingSettingsResponse(config)));
});

router.get("/sending/accounts", requireUserRole, async (req, res): Promise<void> => {
  const userId = req.authUser!.id;
  const { subscription } = await getCurrentSubscriptionForUser(userId);
  const addOnDashboard =
    subscription?.status === "active" &&
    subscription.package.packageType === "primary" &&
    subscription.package.amountMinor > 0
      ? await getSubscriptionAddOnsDashboard(userId)
      : null;
  const emailAccountLimit =
    subscription?.status === "active"
      ? subscription.package.emailAccountLimit +
        (addOnDashboard?.balances.mailboxes.additionalSlots ?? 0)
      : 1;
  const accounts = await db
    .select()
    .from(tenantSendingConfigurationTable)
    .where(eq(tenantSendingConfigurationTable.userId, userId))
    .orderBy(desc(tenantSendingConfigurationTable.isPrimary), asc(tenantSendingConfigurationTable.createdAt));
  const activeCampaignRows = await db
    .select({
      accountId: emailCampaignsTable.senderAccountId,
      value: count(),
    })
    .from(emailCampaignsTable)
    .where(
      and(
        eq(emailCampaignsTable.userId, userId),
        inArray(emailCampaignsTable.status, ["queued", "sending"]),
      ),
    )
    .groupBy(emailCampaignsTable.senderAccountId);
  const usage = new Map(
    activeCampaignRows
      .filter((row) => row.accountId)
      .map((row) => [row.accountId!, Number(row.value)]),
  );
  const now = new Date();
  const scheduledRows = await db
    .select({
      startsAt: userSubscriptionsTable.startsAt,
      packageName: subscriptionPackagesTable.name,
      emailAccountLimit: subscriptionPackagesTable.emailAccountLimit,
      packageType: subscriptionPackagesTable.packageType,
      amountMinor: subscriptionPackagesTable.amountMinor,
      accountIdsToKeep: userSubscriptionsTable.senderAccountIdsToKeep,
    })
    .from(userSubscriptionsTable)
    .innerJoin(
      subscriptionPackagesTable,
      eq(userSubscriptionsTable.packageId, subscriptionPackagesTable.id),
    )
    .where(
      and(
        eq(userSubscriptionsTable.userId, userId),
        eq(userSubscriptionsTable.status, "active"),
        gt(userSubscriptionsTable.startsAt, now),
      ),
    )
    .orderBy(asc(userSubscriptionsTable.startsAt));
  const scheduled = scheduledRows.find((row) => row.accountIdsToKeep !== null);
  const scheduledDowngrade =
    scheduled?.accountIdsToKeep !== null && scheduled?.accountIdsToKeep !== undefined
      ? {
          startsAt: scheduled.startsAt.toISOString(),
          packageName: scheduled.packageName,
          emailAccountLimit:
            scheduled.emailAccountLimit +
            (scheduled.packageType === "primary" && scheduled.amountMinor > 0
              ? addOnDashboard?.balances.mailboxes.additionalSlots ?? 0
              : 0),
          accountIdsToKeep: scheduled.accountIdsToKeep,
        }
      : null;
  res.json(
    ListTenantSendingAccountsResponse.parse({
      accounts: accounts.map((account) =>
        sendingAccountResponse(account, usage.get(account.id) ?? 0),
      ),
      emailAccountLimit,
      configuredCount: accounts.length,
      overLimit: accounts.length > emailAccountLimit,
      scheduledDowngrade,
    }),
  );
});

router.post("/sending/accounts", requireUserRole, async (req, res): Promise<void> => {
  const parsed = UpdateTenantSendingSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter valid SMTP sender settings.", code: "INVALID_SENDING_SETTINGS" });
    return;
  }
  const userId = req.authUser!.id;
  const suppliedUsername = parsed.data.username?.trim();
  const suppliedPassword = parsed.data.password;
  if ((!suppliedUsername || !suppliedPassword) && parsed.data.provider !== "microsoft_365") {
    res.status(400).json({ error: "Enter the SMTP username and password for this sender.", code: "SMTP_CREDENTIALS_REQUIRED" });
    return;
  }
  const limit = await tenantEmailAccountLimit(userId);
  const outcome = await db.transaction(async (tx) => {
    await tx.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, userId)).for("update");
    const accounts = await tx
      .select({ id: tenantSendingConfigurationTable.id })
      .from(tenantSendingConfigurationTable)
      .where(eq(tenantSendingConfigurationTable.userId, userId));
    if (accounts.length >= limit) return { error: "limit" as const, used: accounts.length };
    const [created] = await tx
      .insert(tenantSendingConfigurationTable)
      .values({
        userId,
        isPrimary: accounts.length === 0,
        provider: parsed.data.provider,
        host: parsed.data.host.trim(),
        port: parsed.data.port,
        encryption: parsed.data.encryption,
        usernameEncrypted: encryptSecret(suppliedUsername || parsed.data.fromEmail.trim()),
        passwordEncrypted: encryptSecret(suppliedPassword || ""),
        fromName: parsed.data.fromName.trim(),
        fromEmail: parsed.data.fromEmail.trim().toLowerCase(),
        replyTo: parsed.data.fromEmail.trim().toLowerCase(),
      })
      .returning();
    return { account: created! };
  });
  if ("error" in outcome) {
    res.status(409).json({
      error: `Your package allows ${limit} SMTP sender account${limit === 1 ? "" : "s"}. You already have ${outcome.used}.`,
      code: "SENDER_ACCOUNT_LIMIT_REACHED",
      limit,
      used: outcome.used,
    });
    return;
  }
  res.status(201).json(
    CreateTenantSendingAccountResponse.parse({
      account: sendingAccountResponse(outcome.account),
    }),
  );
});

router.patch("/sending/accounts/:accountId", requireUserRole, async (req, res): Promise<void> => {
  const params = UpdateTenantSendingAccountParams.safeParse(req.params);
  const parsed = UpdateTenantSendingSettingsBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: "Enter valid SMTP sender settings.", code: "INVALID_SENDING_SETTINGS" });
    return;
  }
  const userId = req.authUser!.id;
  const [existing] = await db
    .select()
    .from(tenantSendingConfigurationTable)
    .where(
      and(
        eq(tenantSendingConfigurationTable.id, params.data.accountId),
        eq(tenantSendingConfigurationTable.userId, userId),
      ),
    );
  if (!existing) {
    res.status(404).json({ error: "SMTP sender account not found.", code: "SENDER_ACCOUNT_NOT_FOUND" });
    return;
  }
  const suppliedUsername = parsed.data.username?.trim();
  const suppliedPassword = parsed.data.password;
  if (existing.authenticationMethod === "microsoft_oauth" &&
    (parsed.data.provider !== existing.provider || parsed.data.fromEmail.trim().toLowerCase() !== existing.fromEmail.toLowerCase() ||
      suppliedPassword || (suppliedUsername && suppliedUsername !== decryptSecret(existing.usernameEncrypted)))) {
    res.status(409).json({ error: "Disconnect Microsoft sign-in before changing the mailbox, provider, or password. You can still change the sender name.", code: "MICROSOFT_DISCONNECT_FIRST" });
    return;
  }
  const [saved] = await db
    .update(tenantSendingConfigurationTable)
    .set({
      provider: parsed.data.provider,
      host: parsed.data.host.trim(),
      port: parsed.data.port,
      encryption: parsed.data.encryption,
      usernameEncrypted: suppliedUsername ? encryptSecret(suppliedUsername) : existing.usernameEncrypted,
      passwordEncrypted: suppliedPassword ? encryptSecret(suppliedPassword) : existing.passwordEncrypted,
      fromName: parsed.data.fromName.trim(),
      fromEmail: parsed.data.fromEmail.trim().toLowerCase(),
      replyTo: parsed.data.fromEmail.trim().toLowerCase(),
      verifiedAt: null,
      connectionCheckStatus: null,
      connectionCheckAt: null,
      inboxConnectedAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(tenantSendingConfigurationTable.id, existing.id),
        eq(tenantSendingConfigurationTable.userId, userId),
        eq(tenantSendingConfigurationTable.authenticationMethod, existing.authenticationMethod),
      ),
    )
    .returning();
  if (!saved) {
    res.status(409).json({ error: "This sender's authentication changed while you were editing. Reload Email Setup before saving again.", code: "STALE_SENDER_SETTINGS" });
    return;
  }
  res.json(
    UpdateTenantSendingAccountResponse.parse({
      account: sendingAccountResponse(saved!),
    }),
  );
});

function isPublicIpv4(address: string): boolean {
  const octets = address.split(".").map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = octets;
  return !(
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b! >= 16 && b! <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b! >= 64 && b! <= 127) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

router.get(
  "/campaigns/attachments/availability",
  requireUserRole,
  async (_req, res): Promise<void> => {
    try {
      res.json(
        GetCampaignAttachmentAvailabilityResponse.parse({
          available: await isCampaignAttachmentStorageConfigured(),
        }),
      );
    } catch {
      res.status(500).json({
        error: "Could not check PDF upload availability.",
        code: "ATTACHMENT_STORAGE_STATUS_UNAVAILABLE",
      });
    }
  },
);

router.post(
  "/sending/accounts/:accountId/inbox-check",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = UpdateTenantSendingAccountParams.safeParse(req.params);
    const parsed = CheckSenderMailboxBody.safeParse(req.body);
    if (!params.success || !parsed.success || (parsed.data.imapPort !== undefined && parsed.data.imapPort !== 993)) {
      res.status(400).json({
        error: "Use a valid IMAP host and secure IMAP port 993.",
        code: "INVALID_IMAP_SETTINGS",
      });
      return;
    }
    const userId = req.authUser!.id;
    const [sender] = await db
      .select()
      .from(tenantSendingConfigurationTable)
      .where(
        and(
          eq(tenantSendingConfigurationTable.id, params.data.accountId),
          eq(tenantSendingConfigurationTable.userId, userId),
        ),
      )
      .limit(1);
    if (!sender) {
      res.status(404).json({
        error: "SMTP sender account not found.",
        code: "SENDER_ACCOUNT_NOT_FOUND",
      });
      return;
    }

    if (sender.authenticationMethod === "microsoft_oauth") {
      res.status(409).json({ error: "Microsoft sign-in authorizes sending only, not password-based inbox access. Inbox monitoring requires a separate supported connection.", code: "MICROSOFT_INBOX_NOT_AUTHORIZED" });
      return;
    }
    const hostname = (parsed.data.imapHost ?? sender.inboxHost ?? "").trim().toLowerCase().replace(/\.$/, "");
    if (!hostname) {
      res.status(400).json({ error: "Connect this sender’s inbox first by entering its IMAP host.", code: "INBOX_NOT_CONNECTED" });
      return;
    }
    if (parsed.data.campaignId) {
      const [campaign] = await db.select({ id: emailCampaignsTable.id, senderAccountId: emailCampaignsTable.senderAccountId, status: emailCampaignsTable.status })
        .from(emailCampaignsTable)
        .where(and(eq(emailCampaignsTable.id, parsed.data.campaignId), eq(emailCampaignsTable.userId, userId)))
        .limit(1);
      if (!campaign || campaign.senderAccountId !== sender.id || campaign.status === "draft") {
        res.status(409).json({ error: "This campaign is not linked to the connected sender account.", code: "CAMPAIGN_SENDER_MISMATCH" });
        return;
      }
    }
    if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(hostname)) {
      res.status(400).json({
        error: "Enter the public server hostname supplied by your email provider.",
        code: "INVALID_IMAP_HOST",
      });
      return;
    }
    const resolved = (await lookup(hostname, { all: true, verbatim: true }).catch(
      () => [],
    )) as Array<{ address: string; family: number }>;
    const target = resolved.find((record) => record.family === 4 && isPublicIpv4(record.address));
    if (!target) {
      res.status(400).json({
        error: "This IMAP server does not resolve to a public IPv4 address.",
        code: "INVALID_IMAP_HOST",
      });
      return;
    }

    const client = new ImapFlow({
      host: target.address,
      port: 993,
      secure: true,
      tls: { servername: hostname },
      auth: {
        user: decryptSecret(sender.usernameEncrypted),
        pass: decryptSecret(sender.passwordEncrypted),
      },
      logger: false,
      socketTimeout: 20_000,
    });
    let lock: Awaited<ReturnType<typeof client.getMailboxLock>> | undefined;
    let messagesChecked = 0;
    let bounceReportsFound = 0;
    let repliesFound = 0;
    const replyMatches: Array<{
      campaignName: string;
      recipientEmail: string;
      sentAt: string;
      contactId: string | null;
      contactName: string;
      receivedAt: string;
      contentStored: boolean;
    }> = [];
    const reports = [];
    const replyRefs = new Set<string>();
    const replyMessages: Array<{ uid: number; messageId: string; references: string[]; fromEmail: string | null; subject: string | null; receivedAt: Date }> = [];
    try {
      await client.connect();
      lock = await client.getMailboxLock("INBOX");
      const searchedUids = await client.search(
        { since: new Date(Date.now() - 14 * 24 * 60 * 60_000) },
        { uid: true },
      );
      const uids = Array.isArray(searchedUids) ? searchedUids : [];
      const recentUids = uids.slice(-100);
      for (const uid of recentUids) {
        const message = await client.fetchOne(
          uid,
          { headers: true, envelope: true, internalDate: true },
          { uid: true },
        );
        if (!message || !message.headers) continue;
        messagesChecked += 1;
        const headers = Buffer.from(message.headers).toString("utf8");
        if (/content-type:[\s\S]{0,300}?report-type\s*=\s*"?delivery-status/i.test(headers)) {
          const dsnMessage = await client.fetchOne(
            uid,
            { source: true },
            { uid: true },
          );
          if (dsnMessage && dsnMessage.source) {
            try {
              const parsedReport = parseDeliveryReports(
                "dsn",
                Buffer.from(dsnMessage.source).toString("utf8"),
              );
              bounceReportsFound += parsedReport.reports.length;
              reports.push(...parsedReport.reports);
            } catch {
              // Invalid DSNs are ignored; raw messages are never stored.
            }
          }
        }
        for (const match of headers.matchAll(/^(?:In-Reply-To|References):\s*(.+)$/gim)) {
          for (const id of match[1]!.match(/<[^>]+>/g) ?? []) {
            replyRefs.add(id.trim().toLowerCase());
          }
        }
        const references = [...headers.matchAll(/^(?:In-Reply-To|References):\s*(.+)$/gim)].flatMap(match => match[1]!.match(/<[^>]+>/g) ?? []).map(id => id.trim().toLowerCase());
        const incomingId = headers.match(/^Message-ID:\s*(<[^>]+>)/im)?.[1]?.trim().toLowerCase();
        if (incomingId && references.length) {
          replyMessages.push({
            uid,
            messageId: incomingId,
            references,
            fromEmail: message.envelope?.from?.[0]?.address?.toLowerCase() ?? null,
            subject: message.envelope?.subject ?? null,
            receivedAt: message.internalDate ? new Date(message.internalDate) : new Date(),
          });
        }
      }
      if (replyRefs.size) {
        const attempts = await db
          .select({
            messageId: emailSendAttemptsTable.messageId,
            attemptedAt: emailSendAttemptsTable.attemptedAt,
            campaignName: emailCampaignsTable.name,
            campaignId: emailCampaignsTable.id,
            recipientId: emailCampaignRecipientsTable.id,
            recipientEmail: emailCampaignRecipientsTable.email,
            contactId: emailCampaignRecipientsTable.contactId,
            firstName: emailCampaignRecipientsTable.firstName,
            lastName: emailCampaignRecipientsTable.lastName,
          })
          .from(emailSendAttemptsTable)
          .innerJoin(
            emailCampaignRecipientsTable,
            eq(emailCampaignRecipientsTable.id, emailSendAttemptsTable.recipientId),
          )
          .innerJoin(
            emailCampaignsTable,
            eq(emailCampaignsTable.id, emailCampaignRecipientsTable.campaignId),
          )
          .where(
            and(
              eq(emailSendAttemptsTable.userId, userId),
              eq(emailCampaignRecipientsTable.userId, userId),
              eq(emailCampaignsTable.userId, userId),
              eq(emailSendAttemptsTable.senderAccountId, sender.id),
              ...(parsed.data.campaignId ? [eq(emailCampaignsTable.id, parsed.data.campaignId)] : []),
              inArray(
                emailSendAttemptsTable.messageId,
                [...replyRefs].slice(0, 100),
              ),
            ),
          );
        const matchedByMessageId = new Map<string, (typeof attempts)[number]>();
        for (const attempt of attempts) {
          const messageId = attempt.messageId?.trim().toLowerCase();
          if (messageId && !matchedByMessageId.has(messageId)) {
            matchedByMessageId.set(messageId, attempt);
          }
        }
        for (const incoming of replyMessages) {
          const matched = incoming.references.map(ref => matchedByMessageId.get(ref)).find(Boolean);
          if (!matched) continue;
          let bodyText: string | null = null;
          if (parsed.data.storeReplyContent) {
            const full = await client.fetchOne(incoming.uid, { source: true }, { uid: true });
            if (typeof full === "object" && full !== null && full.source) bodyText = (await simpleParser(Buffer.from(full.source))).text?.slice(0, 30000) ?? null;
          }
          const [savedReply] = await db.insert(emailCampaignRepliesTable).values({
            userId, campaignId: matched.campaignId, recipientId: matched.recipientId, senderAccountId: sender.id,
            incomingMessageId: incoming.messageId, fromEmail: incoming.fromEmail, subject: incoming.subject,
            receivedAt: incoming.receivedAt, bodyText, bodyStoredAt: bodyText ? new Date() : null,
          }).onConflictDoUpdate({
            target: [emailCampaignRepliesTable.userId, emailCampaignRepliesTable.incomingMessageId],
            set: {
              ...(bodyText ? { bodyText, bodyStoredAt: new Date() } : {}),
              receivedAt: incoming.receivedAt,
            },
          }).returning({ id: emailCampaignRepliesTable.id, bodyText: emailCampaignRepliesTable.bodyText });
          repliesFound += 1;
          replyMatches.push({
            campaignName: matched.campaignName, recipientEmail: matched.recipientEmail,
            sentAt: matched.attemptedAt.toISOString(), contactId: matched.contactId,
            contactName: `${matched.firstName} ${matched.lastName}`.trim() || matched.recipientEmail,
            receivedAt: incoming.receivedAt.toISOString(), contentStored: Boolean(savedReply?.bodyText),
          });
        }
      }
      await db.update(tenantSendingConfigurationTable).set({ inboxHost: hostname, inboxConnectedAt: new Date() })
        .where(and(eq(tenantSendingConfigurationTable.id, sender.id), eq(tenantSendingConfigurationTable.userId, userId)));
      const ingestion = reports.length
        ? await ingestDeliveryReports({
            userId,
            reports,
            ...(parsed.data.campaignId ? { campaignId: parsed.data.campaignId } : {}),
            verification: "user_imported",
          })
        : { imported: 0 };
      res.json(
        CheckSenderMailboxResponse.parse({
          provider: sender.provider,
          mailbox: sender.fromEmail,
          messagesChecked,
          bounceReportsFound,
          bounceReportsApplied: ingestion.imported,
          repliesFound,
          replyMatches,
          checkedAt: new Date().toISOString(),
        }),
      );
    } catch (error) {
      await db.update(tenantSendingConfigurationTable).set({ inboxConnectedAt: null })
        .where(and(eq(tenantSendingConfigurationTable.id, sender.id), eq(tenantSendingConfigurationTable.userId, userId)));
      req.log.warn(
        {
          userId,
          accountId: sender.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "Sender mailbox check failed",
      );
      res.status(502).json({
        error:
          "Mailflow could not sign in to this inbox. Confirm IMAP is enabled and use an app password or provider-approved authentication.",
        code: "IMAP_CONNECTION_FAILED",
      });
    } finally {
      lock?.release();
      if (client.usable) await client.logout().catch(() => undefined);
    }
  },
);

router.delete("/sending/accounts/:accountId", requireUserRole, async (req, res): Promise<void> => {
  const params = DeleteTenantSendingAccountParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid SMTP sender account.", code: "INVALID_INPUT" });
    return;
  }
  const userId = req.authUser!.id;
  const outcome = await db.transaction(async (tx) => {
    await tx.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, userId)).for("update");
    const [account] = await tx
      .select()
      .from(tenantSendingConfigurationTable)
      .where(
        and(
          eq(tenantSendingConfigurationTable.id, params.data.accountId),
          eq(tenantSendingConfigurationTable.userId, userId),
        ),
      )
      .for("update");
    if (!account) return { error: "not_found" as const };
    const [activeCampaign] = await tx
      .select({ id: emailCampaignsTable.id })
      .from(emailCampaignsTable)
      .where(
        and(
          eq(emailCampaignsTable.userId, userId),
          eq(emailCampaignsTable.senderAccountId, account.id),
          inArray(emailCampaignsTable.status, ["queued", "sending"]),
        ),
      )
      .limit(1);
    if (activeCampaign) return { error: "in_use" as const };
    await tx.delete(tenantSendingConfigurationTable).where(eq(tenantSendingConfigurationTable.id, account.id));
    if (account.isPrimary) {
      const [next] = await tx
        .select({ id: tenantSendingConfigurationTable.id })
        .from(tenantSendingConfigurationTable)
        .where(eq(tenantSendingConfigurationTable.userId, userId))
        .orderBy(asc(tenantSendingConfigurationTable.createdAt))
        .limit(1);
      if (next) {
        await tx
          .update(tenantSendingConfigurationTable)
          .set({ isPrimary: true })
          .where(eq(tenantSendingConfigurationTable.id, next.id));
      }
    }
    return { deleted: true as const };
  });
  if ("error" in outcome) {
    if (outcome.error === "not_found") {
      res.status(404).json({ error: "SMTP sender account not found.", code: "SENDER_ACCOUNT_NOT_FOUND" });
    } else {
      res.status(409).json({ error: "This sender is used by an active campaign. Let the campaign finish before removing it.", code: "SENDER_ACCOUNT_IN_USE" });
    }
    return;
  }
  res.status(204).json(DeleteTenantSendingAccountResponse.parse(undefined));
});

router.put("/sending/accounts/:accountId/primary", requireUserRole, async (req, res): Promise<void> => {
  const params = SetPrimaryTenantSendingAccountParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid SMTP sender account.", code: "INVALID_INPUT" });
    return;
  }
  const userId = req.authUser!.id;
  const account = await db.transaction(async (tx) => {
    await tx.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, userId)).for("update");
    const [target] = await tx
      .select()
      .from(tenantSendingConfigurationTable)
      .where(
        and(
          eq(tenantSendingConfigurationTable.id, params.data.accountId),
          eq(tenantSendingConfigurationTable.userId, userId),
        ),
      );
    if (!target) return null;
    await tx
      .update(tenantSendingConfigurationTable)
      .set({ isPrimary: false })
      .where(eq(tenantSendingConfigurationTable.userId, userId));
    const [updated] = await tx
      .update(tenantSendingConfigurationTable)
      .set({ isPrimary: true })
      .where(eq(tenantSendingConfigurationTable.id, target.id))
      .returning();
    return updated ?? null;
  });
  if (!account) {
    res.status(404).json({ error: "SMTP sender account not found.", code: "SENDER_ACCOUNT_NOT_FOUND" });
    return;
  }
  res.json(
    SetPrimaryTenantSendingAccountResponse.parse({
      account: sendingAccountResponse(account),
    }),
  );
});

router.put("/sending/settings", requireUserRole, async (req, res): Promise<void> => {
  const parsed = UpdateTenantSendingSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Some sender identity or SMTP values are invalid.",
      code: "INVALID_SENDING_SETTINGS",
    });
    return;
  }

  const userId = req.authUser!.id;
  const limit = await tenantEmailAccountLimit(userId);
  const outcome = await db.transaction(async (tx) => {
    await tx
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .for("update");
    const [existing] = await tx
      .select()
      .from(tenantSendingConfigurationTable)
      .where(eq(tenantSendingConfigurationTable.userId, userId))
      .orderBy(desc(tenantSendingConfigurationTable.isPrimary), asc(tenantSendingConfigurationTable.createdAt))
      .limit(1)
      .for("update");
    const accounts = await tx
      .select({ id: tenantSendingConfigurationTable.id })
      .from(tenantSendingConfigurationTable)
      .where(eq(tenantSendingConfigurationTable.userId, userId));
    const suppliedUsername = parsed.data.username?.trim();
    const suppliedPassword = parsed.data.password;
    if (existing?.authenticationMethod === "microsoft_oauth") {
      return { error: "microsoft" as const };
    }
    if (!existing && accounts.length >= limit) return { error: "limit" as const };
    if (!existing && (!suppliedUsername || !suppliedPassword)) {
      return { error: "credentials" as const };
    }
    const values = {
      provider: parsed.data.provider,
      host: parsed.data.host.trim(),
      port: parsed.data.port,
      encryption: parsed.data.encryption,
      usernameEncrypted: suppliedUsername
        ? encryptSecret(suppliedUsername)
        : existing!.usernameEncrypted,
      passwordEncrypted: suppliedPassword
        ? encryptSecret(suppliedPassword)
        : existing!.passwordEncrypted,
      fromName: parsed.data.fromName.trim(),
      fromEmail: parsed.data.fromEmail.trim().toLowerCase(),
      replyTo: parsed.data.replyTo?.trim().toLowerCase() ?? null,
      verifiedAt: null,
      connectionCheckStatus: null,
      connectionCheckAt: null,
      inboxConnectedAt: null,
      updatedAt: new Date(),
    };
    if (existing) {
      const [saved] = await tx
        .update(tenantSendingConfigurationTable)
        .set(values)
        .where(eq(tenantSendingConfigurationTable.id, existing.id))
        .returning();
      return { saved: saved! };
    }
    const [saved] = await tx
      .insert(tenantSendingConfigurationTable)
      .values({ userId, isPrimary: true, ...values })
      .returning();
    return { saved: saved! };
  });
  if ("error" in outcome) {
    if (outcome.error === "microsoft") {
      res.status(409).json({ error: "Disconnect Microsoft sign-in from Email Setup before replacing this sender's password settings.", code: "MICROSOFT_DISCONNECT_FIRST" });
      return;
    }
    if (outcome.error === "credentials") {
      res.status(400).json({
        error: "Enter the SMTP username and password to configure a sender.",
        code: "SMTP_CREDENTIALS_REQUIRED",
      });
    } else {
      res.status(409).json({
        error: `Your package allows ${limit} SMTP sender account${limit === 1 ? "" : "s"}.`,
        code: "SENDER_ACCOUNT_LIMIT_REACHED",
      });
    }
    return;
  }
  res.json(
    UpdateTenantSendingSettingsResponse.parse(sendingSettingsResponse(outcome.saved)),
  );
});

router.post(
  "/sending/settings/connection-test",
  requireUserRole,
  async (req, res): Promise<void> => {
    const parsed = TestTenantSendingConnectionBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Enter valid SMTP and sender settings.",
        code: "INVALID_SENDING_SETTINGS",
      });
      return;
    }

    const userId = req.authUser!.id;
    const [existing] = await db
      .select()
      .from(tenantSendingConfigurationTable)
      .where(
        parsed.data.accountId
          ? and(
              eq(tenantSendingConfigurationTable.id, parsed.data.accountId),
              eq(tenantSendingConfigurationTable.userId, userId),
            )
          : eq(tenantSendingConfigurationTable.userId, userId),
      )
      .orderBy(desc(tenantSendingConfigurationTable.isPrimary), asc(tenantSendingConfigurationTable.createdAt))
      .limit(1);
    if (parsed.data.accountId && !existing) {
      res.status(404).json({ error: "SMTP sender account not found.", code: "SENDER_ACCOUNT_NOT_FOUND" });
      return;
    }
    const config = tenantSendingEmailConfiguration(
      userId,
      parsed.data.settings,
      existing,
    );
    if (!config) {
      res.status(400).json({
        error: "Enter SMTP username and password before checking the connection.",
        code: "SMTP_CREDENTIALS_REQUIRED",
      });
      return;
    }

    const savedSettingsMatch = Boolean(
      existing && matchesSavedTenantSendingConfiguration(existing, config),
    );
    try {
      await verifyTenantEmailConnection(config);
      const checkedAt = new Date();
      if (savedSettingsMatch) {
        await db
          .update(tenantSendingConfigurationTable)
          .set({
            connectionCheckStatus: "success",
            connectionCheckAt: checkedAt,
          })
          .where(eq(tenantSendingConfigurationTable.id, existing!.id));
      }
      res.json(
        TestTenantSendingConnectionResponse.parse({
          message: savedSettingsMatch
            ? "Connection successful. Mail-provider authentication passed; no email was sent. The saved connection-check details were updated."
            : "Connection successful. Mail-provider authentication passed; no email was sent. Saved check details were unchanged because the tested values differ from saved settings.",
          checkedAt,
          savedSettingsUpdated: savedSettingsMatch,
        }),
      );
    } catch (error) {
      const checkedAt = new Date();
      if (savedSettingsMatch) {
        await db
          .update(tenantSendingConfigurationTable)
          .set({
            connectionCheckStatus: "failure",
            connectionCheckAt: checkedAt,
          })
          .where(eq(tenantSendingConfigurationTable.id, existing!.id));
      }
      req.log.warn(
        {
          userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "Tenant SMTP connection check failed",
      );
      const diagnostic = error instanceof MicrosoftSenderError
        ? { error: error.message, code: error.code }
        : smtpConnectionDiagnostic(error, config.provider === "microsoft_365");
      res.status(502).json({
        ...diagnostic,
        checkedAt,
        savedSettingsUpdated: savedSettingsMatch,
      });
    }
  },
);

router.post(
  "/sending/settings/test",
  requireUserRole,
  async (req, res): Promise<void> => {
    const parsed = TestTenantSendingSettingsBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Enter valid SMTP settings and a destination email.",
        code: "INVALID_INPUT",
      });
      return;
    }
    const userId = req.authUser!.id;
    const [existing] = await db
      .select()
      .from(tenantSendingConfigurationTable)
      .where(
        parsed.data.accountId
          ? and(
              eq(tenantSendingConfigurationTable.id, parsed.data.accountId),
              eq(tenantSendingConfigurationTable.userId, userId),
            )
          : eq(tenantSendingConfigurationTable.userId, userId),
      )
      .orderBy(desc(tenantSendingConfigurationTable.isPrimary), asc(tenantSendingConfigurationTable.createdAt))
      .limit(1);
    if (parsed.data.accountId && !existing) {
      res.status(404).json({ error: "SMTP sender account not found.", code: "SENDER_ACCOUNT_NOT_FOUND" });
      return;
    }
    const config = tenantSendingEmailConfiguration(
      userId,
      parsed.data.settings,
      existing,
    );
    if (!config) {
      res.status(400).json({
        error: "Enter SMTP username and password before sending a test email.",
        code: "SMTP_CREDENTIALS_REQUIRED",
      });
      return;
    }

    try {
      const result = await sendTenantEmail(
        config,
        parsed.data.toEmail,
        "Mailflow sender identity test",
        "Your tenant sending identity is working.",
      );
      if (!result.accepted) {
        res.status(502).json({
          error: result.error ?? "The SMTP server did not accept the test message.",
          code: "SMTP_TEST_FAILED",
        });
        return;
      }

      const settingsMatch =
        existing && matchesSavedTenantSendingConfiguration(existing, config);
      const verifiedAt = settingsMatch ? new Date() : null;
      if (verifiedAt) {
        await db
          .update(tenantSendingConfigurationTable)
          .set({ verifiedAt, updatedAt: verifiedAt })
          .where(eq(tenantSendingConfigurationTable.id, existing!.id));
      }
      res.json(
        TestTenantSendingSettingsResponse.parse({
          message: settingsMatch
            ? "The mail provider accepted the test message; inbox delivery is not confirmed."
            : "The mail provider accepted the test message, but saved settings were not changed or verified because they differ from the values tested.",
          verifiedAt,
        }),
      );
    } catch (error) {
      req.log.warn(
        {
          userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "Tenant SMTP test send failed",
      );
      res.status(502).json({
        ...(error instanceof MicrosoftSenderError
          ? { error: error.message, code: error.code }
          : smtpConnectionDiagnostic(error, config.provider === "microsoft_365")),
      });
    }
  },
);

function escapeLikeTerm(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

function contactSearchExpressions(search: string, includeCrmFields = true) {
  const searchableColumns = [
    contactsTable.name,
    contactsTable.email,
    contactsTable.firstName,
    contactsTable.lastName,
    contactsTable.companyName,
    contactsTable.jobTitle,
    contactsTable.department,
    contactsTable.seniority,
    contactsTable.phoneNumber,
    contactsTable.mobilePhone,
    contactsTable.linkedinUrl,
    contactsTable.websiteUrl,
    contactsTable.twitterUrl,
    contactsTable.facebookUrl,
    contactsTable.instagramUrl,
    contactsTable.location,
    contactsTable.preferredLanguage,
    contactsTable.timeZone,
    contactsTable.lifecycleStage,
    contactsTable.leadStatus,
    contactsTable.leadSource,
    contactsTable.companyIndustry,
    contactsTable.companyDomain,
  ];
  const columns = includeCrmFields
    ? searchableColumns
    : [
        contactsTable.name,
        contactsTable.email,
        contactsTable.firstName,
        contactsTable.lastName,
        contactsTable.companyName,
        contactsTable.jobTitle,
      ];
  return search
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((term) => {
      const pattern = `%${escapeLikeTerm(term)}%`;
      return or(...columns.map((column) => ilike(column, pattern)))!;
    });
}

function isContactFilterUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function parseQueryBoolean(value: unknown): boolean | undefined {
  if (value === undefined) return undefined;
  if (value === "true" || value === true) return true;
  if (value === "false" || value === false) return false;
  return undefined;
}

const contactExportHeaders: Record<string, string> = {
  id: "Contact ID",
  name: "Name",
  email: "Email",
  subscribed: "Subscription status",
  listNames: "Lists",
  companyName: "Company",
  companyWebsiteUrl: "Company website",
  companyDomain: "Company domain",
  companyIndustry: "Company industry",
  companySize: "Company size",
  companyRevenueRange: "Company revenue",
  companyDescription: "Company description",
  companyPhoneNumber: "Company phone",
  companyLinkedinUrl: "Company LinkedIn",
  companyLocation: "Company location",
  phoneNumber: "Phone",
  mobilePhone: "Mobile phone",
  jobTitle: "Job title",
  department: "Department",
  seniority: "Seniority",
  location: "Contact location",
  lifecycleStage: "Lifecycle stage",
  leadStatus: "Lead status",
  leadSource: "Lead source",
  preferredLanguage: "Preferred language",
  timeZone: "Time zone",
  linkedinUrl: "LinkedIn",
  websiteUrl: "Website",
  twitterUrl: "X / Twitter",
  facebookUrl: "Facebook",
  instagramUrl: "Instagram",
  interests: "Interests",
  goals: "Goals",
  painPoints: "Pain points",
  personalizationContext: "Personalization context",
  notes: "Notes",
  createdAt: "Date added",
  updatedAt: "Last updated",
};

const CONTACT_EXPORT_BATCH_SIZE = 250;
const EXCEL_MAX_DATA_ROWS = 1_048_575;
const XLSX_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

router.post(
  "/contacts/export",
  requireUserRole,
  async (req, res): Promise<void> => {
    const parsed = ExportContactsBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Choose at least one valid contact column to export.",
        code: "INVALID_INPUT",
      });
      return;
    }

    const userId = req.authUser!.id;
    type ExportFilters = NonNullable<typeof parsed.data.filters>;
    const filters: ExportFilters =
      parsed.data.scope === "all"
        ? { status: "all", addedWithin: "any" }
        : (parsed.data.filters ?? { status: "all", addedWithin: "any" });
    for (const id of [filters.listId, filters.companyId, filters.tagId]) {
      if (id && id !== "all" && id !== "__none__" && id !== "__multiple__" && !isContactFilterUuid(id)) {
        res.status(400).json({
          error: "A contact filter contains an invalid identifier.",
          code: "INVALID_INPUT",
        });
        return;
      }
    }

    const conditions = [eq(contactsTable.userId, userId)];
    const tagCondition = contactTagCondition(userId, filters.tagId);
    if (tagCondition) conditions.push(tagCondition);
    if (filters.status === "subscribed") {
      conditions.push(eq(contactsTable.subscribed, true));
    } else if (filters.status === "unsubscribed") {
      conditions.push(eq(contactsTable.subscribed, false));
    }
    if (filters.listId && filters.listId !== "all") {
      if (filters.listId === "__multiple__") {
        const membersInMultipleLists = db
          .selectDistinct({ contactId: firstListMembership.contactId })
          .from(firstListMembership)
          .innerJoin(
            secondListMembership,
            and(
              eq(firstListMembership.contactId, secondListMembership.contactId),
              eq(firstListMembership.userId, secondListMembership.userId),
              ne(firstListMembership.listId, secondListMembership.listId),
            ),
          )
          .where(eq(firstListMembership.userId, userId));
        conditions.push(inArray(contactsTable.id, membersInMultipleLists));
      } else {
        const members = db
          .select({ contactId: contactListMembersTable.contactId })
          .from(contactListMembersTable)
          .where(
            and(
              eq(contactListMembersTable.userId, userId),
              ...(filters.listId === "__none__"
                ? []
                : [eq(contactListMembersTable.listId, filters.listId)]),
            ),
          );
        conditions.push(
          filters.listId === "__none__"
            ? notInArray(contactsTable.id, members)
            : inArray(contactsTable.id, members),
        );
      }
    }
    if (filters.companyId === "__none__") {
      conditions.push(
        and(
          isNull(contactsTable.companyId),
          or(isNull(contactsTable.companyName), eq(contactsTable.companyName, "")),
        )!,
      );
    } else if (filters.companyId && filters.companyId !== "all") {
      conditions.push(eq(contactsTable.companyId, filters.companyId));
    }
    for (const [value, column] of [
      [filters.lifecycleStage, contactsTable.lifecycleStage],
      [filters.leadStatus, contactsTable.leadStatus],
      [filters.leadSource, contactsTable.leadSource],
    ] as const) {
      if (!value || value === "all") continue;
      conditions.push(
        value === "__unset__"
          ? or(isNull(column), eq(column, ""))!
          : eq(column, value),
      );
    }
    if (filters.addedWithin && filters.addedWithin !== "any") {
      const days = Number(filters.addedWithin);
      conditions.push(
        gte(
          contactsTable.createdAt,
          new Date(Date.now() - days * 24 * 60 * 60 * 1000),
        ),
      );
    }
    conditions.push(...contactSearchExpressions(filters.search ?? ""));
    const selectedColumns = parsed.data.columns;
    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
      stream: res,
      useStyles: true,
      useSharedStrings: false,
    });
    let sheetNumber = 0;
    let sheetRowCount = 0;
    const createWorksheet = () => {
      sheetNumber += 1;
      sheetRowCount = 0;
      const sheet = workbook.addWorksheet(
        sheetNumber === 1 ? "Contacts" : `Contacts ${sheetNumber}`,
        { views: [{ state: "frozen", ySplit: 1 }] },
      );
      sheet.columns = selectedColumns.map((key) => ({
        header: contactExportHeaders[key],
        key,
        width: Math.min(34, Math.max(16, contactExportHeaders[key].length + 2)),
      }));
      const headerRow = sheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: "FF172334" } };
      headerRow.commit();
      return sheet;
    };
    let worksheet = createWorksheet();

    try {
      res.status(200).set({
        "Content-Type": XLSX_CONTENT_TYPE,
        "Content-Disposition": `attachment; filename="contacts-${new Date().toISOString().slice(0, 10)}.xlsx"`,
        "Cache-Control": "private, no-store",
      });
      let cursor: { createdAt: Date; id: string } | null = null;
      while (true) {
        const batchConditions = [...conditions];
        if (cursor) {
          batchConditions.push(
            or(
              lt(contactsTable.createdAt, cursor.createdAt),
              and(
                eq(contactsTable.createdAt, cursor.createdAt),
                lt(contactsTable.id, cursor.id),
              ),
            )!,
          );
        }
        const batch = await db
          .select()
          .from(contactsTable)
          .where(and(...batchConditions))
          .orderBy(desc(contactsTable.createdAt), desc(contactsTable.id))
          .limit(CONTACT_EXPORT_BATCH_SIZE);
        if (!batch.length) break;

        const contactIds = batch.map((contact) => contact.id);
        const companyIds = [
          ...new Set(
            batch
              .map((contact) => contact.companyId)
              .filter((companyId): companyId is string => Boolean(companyId)),
          ),
        ];
        const [memberships, companies] = await Promise.all([
          db
            .select({
              contactId: contactListMembersTable.contactId,
              listName: contactListsTable.name,
            })
            .from(contactListMembersTable)
            .innerJoin(
              contactListsTable,
              eq(contactListMembersTable.listId, contactListsTable.id),
            )
            .where(
              and(
                eq(contactListMembersTable.userId, userId),
                eq(contactListsTable.userId, userId),
                inArray(contactListMembersTable.contactId, contactIds),
              ),
            ),
          companyIds.length
            ? db
                .select()
                .from(companiesTable)
                .where(
                  and(
                    eq(companiesTable.userId, userId),
                    inArray(companiesTable.id, companyIds),
                  ),
                )
            : Promise.resolve([]),
        ]);
        const listNamesByContact = new Map<string, string[]>();
        for (const membership of memberships) {
          const names = listNamesByContact.get(membership.contactId) ?? [];
          names.push(membership.listName);
          listNamesByContact.set(membership.contactId, names);
        }
        const companiesById = new Map(companies.map((company) => [company.id, company]));

        for (const contact of batch) {
          if (sheetRowCount >= EXCEL_MAX_DATA_ROWS) {
            worksheet.commit();
            worksheet = createWorksheet();
          }
          const company = contact.companyId
            ? companiesById.get(contact.companyId)
            : undefined;
          const exportValues: Record<string, string | boolean | Date | null> = {
            id: contact.id,
            name:
              contact.name ||
              [contact.firstName, contact.lastName].filter(Boolean).join(" "),
            email: contact.email,
            subscribed: contact.subscribed ? "Subscribed" : "Unsubscribed",
            listNames: (listNamesByContact.get(contact.id) ?? [])
              .sort((a, b) => a.localeCompare(b))
              .join(", "),
            companyName: company?.companyName ?? contact.companyName,
            companyWebsiteUrl:
              company?.companyWebsiteUrl ?? contact.companyWebsiteUrl,
            companyDomain: company?.companyDomain ?? contact.companyDomain,
            companyIndustry: company?.companyIndustry ?? contact.companyIndustry,
            companySize: company?.companySize ?? contact.companySize,
            companyRevenueRange:
              company?.companyRevenueRange ?? contact.companyRevenueRange,
            companyDescription:
              company?.companyDescription ?? contact.companyDescription,
            companyPhoneNumber:
              company?.companyPhoneNumber ?? contact.companyPhoneNumber,
            companyLinkedinUrl:
              company?.companyLinkedinUrl ?? contact.companyLinkedinUrl,
            companyLocation: company?.companyLocation ?? contact.companyLocation,
            phoneNumber: contact.phoneNumber,
            mobilePhone: contact.mobilePhone,
            jobTitle: contact.jobTitle,
            department: contact.department,
            seniority: contact.seniority,
            location: contact.location,
            lifecycleStage: contact.lifecycleStage,
            leadStatus: contact.leadStatus,
            leadSource: contact.leadSource,
            preferredLanguage: contact.preferredLanguage,
            timeZone: contact.timeZone,
            linkedinUrl: contact.linkedinUrl,
            websiteUrl: contact.websiteUrl,
            twitterUrl: contact.twitterUrl,
            facebookUrl: contact.facebookUrl,
            instagramUrl: contact.instagramUrl,
            interests: contact.interests,
            goals: contact.goals,
            painPoints: contact.painPoints,
            personalizationContext: contact.personalizationContext,
            notes: contact.notes,
            createdAt: contact.createdAt,
            updatedAt: contact.updatedAt,
          };
          worksheet.addRow(
            selectedColumns.map((key) => exportValues[key] ?? ""),
          ).commit();
          sheetRowCount += 1;
        }

        const lastContact = batch[batch.length - 1];
        cursor = { createdAt: lastContact.createdAt, id: lastContact.id };
        if (batch.length < CONTACT_EXPORT_BATCH_SIZE) break;
      }
      await workbook.commit();
    } catch (error) {
      req.log.error(
        {
          userId,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "Contact workbook export failed",
      );
      if (!res.headersSent) {
        res.status(500).json({
          error: "The contact workbook could not be created. Try again.",
          code: "EXPORT_FAILED",
        });
      } else {
        res.destroy(error instanceof Error ? error : new Error("Contact export failed"));
      }
    }
  },
);

router.get("/contact-report", requireUserRole, async (req, res): Promise<void> => {
  const parsed = GetContactReportQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter valid contact report filters.", code: "INVALID_INPUT" });
    return;
  }

  const { contactName, companyName, fromDate, toDate, page, pageSize } = parsed.data;
  if (fromDate && toDate && fromDate > toDate) {
    res.status(400).json({ error: "The start date must be on or before the end date.", code: "INVALID_INPUT" });
    return;
  }
  const userId = req.authUser!.id;
  const until = toDate ? new Date(toDate) : undefined;
  if (until) until.setUTCDate(until.getUTCDate() + 1);
  const conditions = [
    eq(emailSendAttemptsTable.userId, userId),
    eq(emailSendAttemptsTable.outcome, "smtp_accepted"),
    eq(emailCampaignRecipientsTable.userId, userId),
    eq(emailCampaignsTable.userId, userId),
    eq(contactsTable.userId, userId),
    ...(contactName?.trim() ? [ilike(contactsTable.name, `%${contactName.trim()}%`)] : []),
    ...(companyName?.trim()
      ? [or(
          ilike(companiesTable.companyName, `%${companyName.trim()}%`),
          ilike(contactsTable.companyName, `%${companyName.trim()}%`),
        )!]
      : []),
    ...(fromDate ? [gte(emailSendAttemptsTable.attemptedAt, fromDate)] : []),
    ...(until ? [lt(emailSendAttemptsTable.attemptedAt, until)] : []),
  ];
  const joins = (query: any) => query
    .innerJoin(emailCampaignRecipientsTable, eq(emailCampaignRecipientsTable.id, emailSendAttemptsTable.recipientId))
    .innerJoin(emailCampaignsTable, eq(emailCampaignsTable.id, emailCampaignRecipientsTable.campaignId))
    .innerJoin(contactsTable, eq(contactsTable.id, emailCampaignRecipientsTable.contactId))
    .leftJoin(companiesTable, and(
      eq(companiesTable.id, contactsTable.companyId),
      eq(companiesTable.userId, userId),
    ));
  const [countResult] = await joins(db.select({
    total: sql<number>`count(distinct ${contactsTable.id})`,
  }).from(emailSendAttemptsTable)).where(and(...conditions));
  const total = Number(countResult?.total ?? 0);

  const maxSentAt = max(emailSendAttemptsTable.attemptedAt);
  const rows: Array<{
    id: string;
    name: string;
    firstName: string;
    lastName: string;
    email: string;
    companyName: string | null;
  }> = await joins(db.select({
    id: contactsTable.id,
    name: contactsTable.name,
    firstName: contactsTable.firstName,
    lastName: contactsTable.lastName,
    email: contactsTable.email,
    companyName: sql<string | null>`coalesce(${companiesTable.companyName}, ${contactsTable.companyName})`,
    latestSentAt: maxSentAt,
  }).from(emailSendAttemptsTable))
    .where(and(...conditions))
    .groupBy(
      contactsTable.id,
      contactsTable.name,
      contactsTable.firstName,
      contactsTable.lastName,
      contactsTable.email,
      companiesTable.companyName,
      contactsTable.companyName,
    )
    .orderBy(desc(maxSentAt), asc(contactsTable.name), asc(contactsTable.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  let sentDatesByContact = new Map<string, Date[]>();
  if (rows.length) {
    const ranked = joins(db.select({
      contactId: contactsTable.id,
      sentAt: emailSendAttemptsTable.attemptedAt,
      rowNumber: sql<number>`row_number() over (partition by ${contactsTable.id} order by ${emailSendAttemptsTable.attemptedAt} desc, ${emailSendAttemptsTable.id} desc)`.as("row_number"),
    }).from(emailSendAttemptsTable))
      .where(and(...conditions, inArray(contactsTable.id, rows.map(row => row.id))))
      .as("contact_report_ranked");
    const dates = await db.select({
      contactId: ranked.contactId,
      sentAt: ranked.sentAt,
    }).from(ranked).where(lte(ranked.rowNumber, 5))
      .orderBy(asc(ranked.contactId), desc(ranked.sentAt));
    sentDatesByContact = new Map();
    for (const item of dates) {
      const current = sentDatesByContact.get(item.contactId) ?? [];
      current.push(item.sentAt);
      sentDatesByContact.set(item.contactId, current);
    }
  }

  res.json(GetContactReportResponse.parse({
    contacts: rows.map(row => ({
      contactId: row.id,
      contactName: row.name.trim() || [row.firstName, row.lastName].filter(Boolean).join(" ") || row.email,
      email: row.email,
      companyName: row.companyName,
      sentDates: sentDatesByContact.get(row.id) ?? [],
    })),
    page,
    pageSize,
    total,
  }));
});

router.get("/contacts", requireUserRole, async (req, res): Promise<void> => {
  try {
  const parsed = ListContactsQueryParams.safeParse({
    ...req.query,
    ...(req.query.includeHistory !== undefined
      ? { includeHistory: parseQueryBoolean(req.query.includeHistory) }
      : {}),
  });
  if (!parsed.success) {
    res.status(400).json({
      error: "Enter valid contact filters and pagination values.",
      code: "INVALID_INPUT",
    });
    return;
  }
  const params = parsed.data;
  for (const id of [params.listId, params.companyId, params.tagId]) {
    if (id && id !== "all" && id !== "__none__" && id !== "__multiple__" && !isContactFilterUuid(id)) {
      res.status(400).json({
        error: "A contact filter contains an invalid identifier.",
        code: "INVALID_INPUT",
      });
      return;
    }
  }

  const userId = req.authUser!.id;
  const conditions = [eq(contactsTable.userId, userId)];
  const tagCondition = contactTagCondition(userId, params.tagId);
  if (tagCondition) conditions.push(tagCondition);
  if (params.status === "subscribed") {
    conditions.push(eq(contactsTable.subscribed, true));
  } else if (params.status === "unsubscribed") {
    conditions.push(eq(contactsTable.subscribed, false));
  }
  if (params.listId && params.listId !== "all") {
    if (params.listId === "__multiple__") {
      const membersInMultipleLists = db
        .selectDistinct({ contactId: firstListMembership.contactId })
        .from(firstListMembership)
        .innerJoin(
          secondListMembership,
          and(
            eq(firstListMembership.contactId, secondListMembership.contactId),
            eq(firstListMembership.userId, secondListMembership.userId),
            ne(firstListMembership.listId, secondListMembership.listId),
          ),
        )
        .where(eq(firstListMembership.userId, userId));
      conditions.push(inArray(contactsTable.id, membersInMultipleLists));
    } else {
      const members = db
        .select({ contactId: contactListMembersTable.contactId })
        .from(contactListMembersTable)
        .where(
          and(
            eq(contactListMembersTable.userId, userId),
            ...(params.listId === "__none__"
              ? []
              : [eq(contactListMembersTable.listId, params.listId)]),
          ),
        );
      conditions.push(
        params.listId === "__none__"
          ? notInArray(contactsTable.id, members)
          : inArray(contactsTable.id, members),
      );
    }
  }
  if (params.companyId === "__none__") {
    conditions.push(
      and(
        isNull(contactsTable.companyId),
        or(isNull(contactsTable.companyName), eq(contactsTable.companyName, "")),
      )!,
    );
  } else if (params.companyId && params.companyId !== "all") {
    conditions.push(eq(contactsTable.companyId, params.companyId));
  }
  for (const [value, column] of [
    [params.lifecycleStage, contactsTable.lifecycleStage],
    [params.leadStatus, contactsTable.leadStatus],
    [params.leadSource, contactsTable.leadSource],
  ] as const) {
    if (!value || value === "all") continue;
    conditions.push(
      value === "__unset__"
        ? or(isNull(column), eq(column, ""))!
        : eq(column, value),
    );
  }
  if (params.addedWithin && params.addedWithin !== "any") {
    const days = Number(params.addedWithin);
    conditions.push(
      gte(
        contactsTable.createdAt,
        new Date(Date.now() - days * 24 * 60 * 60 * 1000),
      ),
    );
  }
  conditions.push(...contactSearchExpressions(params.search ?? ""));
  const where = and(...conditions);
  const pageSize = params.pageSize;
  const [matched, quota, workspaceSubscribedRows] = await Promise.all([
    db
      .select({ value: count() })
      .from(contactsTable)
      .where(where),
    getContactQuota(userId),
    db
      .select({ value: count() })
      .from(contactsTable)
      .where(
        and(
          eq(contactsTable.userId, userId),
          eq(contactsTable.subscribed, true),
        ),
      ),
  ]);
  const total = Number(matched[0]?.value ?? 0);
  const pageCount = Math.ceil(total / pageSize);
  const page = pageCount ? Math.min(params.page, pageCount) : 1;
  const contacts = await db
    .select()
    .from(contactsTable)
    .where(where)
    .orderBy(desc(contactsTable.createdAt), desc(contactsTable.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const contactIds = contacts.map((contact) => contact.id);
  const tagsByContact = await readContactTags(userId, contactIds);
  const companyIds = [
    ...new Set(
      contacts
        .map((contact) => contact.companyId)
        .filter((companyId): companyId is string => Boolean(companyId)),
    ),
  ];
  const [memberships, emailHistory, companies, uploadSettings] =
    await Promise.all([
      contactIds.length
        ? db
            .select({
              contactId: contactListMembersTable.contactId,
              listId: contactListMembersTable.listId,
            })
            .from(contactListMembersTable)
            .where(
              and(
                eq(contactListMembersTable.userId, userId),
                inArray(contactListMembersTable.contactId, contactIds),
              ),
            )
        : Promise.resolve([]),
      params.includeHistory
        ? getTenantContactEmailHistory(userId, contactIds)
        : Promise.resolve([]),
      companyIds.length
        ? db
            .select()
            .from(companiesTable)
            .where(
              and(
                eq(companiesTable.userId, userId),
                inArray(companiesTable.id, companyIds),
              ),
            )
        : Promise.resolve([]),
      getPlatformSettings(),
    ]);
  const listIdsByContact = new Map<string, string[]>();
  for (const membership of memberships) {
    const current = listIdsByContact.get(membership.contactId) ?? [];
    current.push(membership.listId);
    listIdsByContact.set(membership.contactId, current);
  }
  const lastEmailByContact = new Map<
    string,
    (typeof emailHistory)[number]
  >();
  for (const email of emailHistory) {
    if (email.contactId && !lastEmailByContact.has(email.contactId)) {
      lastEmailByContact.set(email.contactId, email);
    }
  }
  const companiesById = new Map(companies.map((company) => [company.id, company]));
  res.json(
    ListContactsResponse.parse({
      contacts: contacts.map((contact) => ({
        ...contact,
        tags: tagsByContact.get(contact.id) ?? [],
        company: contact.companyId
          ? publicCompanyPayload(companiesById.get(contact.companyId)!)
          : null,
        name:
          [contact.firstName, contact.lastName].filter(Boolean).join(" ") ||
          contact.name,
        listIds: listIdsByContact.get(contact.id) ?? [],
        lastEmail: (() => {
          const email = lastEmailByContact.get(contact.id);
          if (!email) return null;
          return {
            id: email.id,
            campaignId: email.campaignId,
            campaignName: email.campaignName,
            campaignType: email.campaignType,
            email: email.email,
            subject: email.subject,
            status: email.status,
            attempts: email.attempts,
            lastAttemptAt: email.lastAttemptAt,
            deliveredAt: email.deliveredAt,
            reportOutcome: email.reportOutcome,
            reportSource: email.reportSource,
            reportEvidenceVerification:
              email.reportEvidenceVerification ??
              (email.reportOutcome === "unconfirmed" ? null : "user_imported"),
            reportDiagnostic: email.reportDiagnostic,
            reportAt: email.reportAt,
            lastError: email.lastError,
            messageId: email.messageId,
            smtpResponse: email.smtpResponse,
          };
        })(),
      })),
      quota,
      uploadSettings: {
        maxFileSizeMb: uploadSettings.maxUploadFileSizeMb,
        allowedFileTypes: uploadSettings.allowedContactFileTypes,
      },
      page,
      pageSize,
      total,
      pageCount,
      workspaceTotal: quota.used,
      workspaceSubscribed: Number(workspaceSubscribedRows[0]?.value ?? 0),
    }),
  );
  } catch (error) {
    const detail = error as {
      name?: string;
      code?: string;
      cause?: { code?: string; name?: string };
      issues?: Array<{ code?: string; path?: Array<string | number> }>;
    };
    req.log.error({
      errorName: detail?.name ?? "UnknownError",
      errorCode: detail?.code ?? detail?.cause?.code ?? null,
      causeName: detail?.cause?.name ?? null,
      issueSummary: detail?.issues?.map((issue) => ({
        code: issue.code ?? "unknown",
        path: issue.path?.map(String).join(".") ?? "",
      })) ?? [],
    }, "Contacts listing failed");
    throw error;
  }
});

router.get("/contacts/options", requireUserRole, async (req, res): Promise<void> => {
  const listIds = req.query.listIds;
  const parsed = ListContactOptionsQueryParams.safeParse({
    ...req.query,
    ...(listIds !== undefined
      ? { listIds: Array.isArray(listIds) ? listIds : [listIds] }
      : {}),
    ...(req.query.subscribed !== undefined
      ? { subscribed: parseQueryBoolean(req.query.subscribed) }
      : {}),
    ...(req.query.unattachedOnly !== undefined
      ? { unattachedOnly: parseQueryBoolean(req.query.unattachedOnly) }
      : {}),
  });
  if (!parsed.success) {
    res.status(400).json({
      error: "Enter valid contact picker filters.",
      code: "INVALID_INPUT",
    });
    return;
  }
  const params = parsed.data;
  for (const id of [params.listId, params.excludeListId, params.companyId]) {
    if (id && id !== "__none__" && !isContactFilterUuid(id)) {
      res.status(400).json({
        error: "A contact picker filter contains an invalid identifier.",
        code: "INVALID_INPUT",
      });
      return;
    }
  }
  if (params.listIds && new Set(params.listIds).size !== params.listIds.length) {
    res.status(400).json({
      error: "Choose each contact list only once.",
      code: "INVALID_INPUT",
    });
    return;
  }

  const userId = req.authUser!.id;
  const conditions = [eq(contactsTable.userId, userId)];
  if (params.subscribed !== undefined) {
    conditions.push(eq(contactsTable.subscribed, params.subscribed));
  }
  if (params.firstLetter) {
    const displayedName = sql<string>`lower(left(coalesce(nullif(trim(${contactsTable.firstName}), ''), nullif(trim(${contactsTable.name}), ''), ${contactsTable.email}), 1))`;
    conditions.push(
      params.firstLetter === "other"
        ? sql`${displayedName} !~ '^[a-z]$'`
        : eq(displayedName, params.firstLetter.toLowerCase()),
    );
  }
  if (params.jobTitle?.trim()) {
    conditions.push(
      params.jobTitle === "__unset__"
        ? sql`trim(coalesce(${contactsTable.jobTitle}, '')) = ''`
        : ilike(contactsTable.jobTitle, `%${escapeLikeTerm(params.jobTitle.trim())}%`),
    );
  }
  if (params.company?.trim()) {
    if (params.company === "__unset__") {
      conditions.push(
        and(
          isNull(contactsTable.companyId),
          sql`trim(coalesce(${contactsTable.companyName}, '')) = ''`,
        )!,
      );
    } else {
      const companySearch = `%${escapeLikeTerm(params.company.trim())}%`;
      const matchingCompanyIds = db
        .select({ id: companiesTable.id })
        .from(companiesTable)
        .where(and(eq(companiesTable.userId, userId), ilike(companiesTable.companyName, companySearch)));
      conditions.push(
        or(
          ilike(contactsTable.companyName, companySearch),
          inArray(contactsTable.companyId, matchingCompanyIds),
        )!,
      );
    }
  }
  if (params.location?.trim()) {
    if (params.location === "__unset__") {
      conditions.push(
        and(
          sql`trim(coalesce(${contactsTable.location}, '')) = ''`,
          sql`trim(coalesce(${contactsTable.companyLocation}, '')) = ''`,
        )!,
      );
    } else {
      const locationSearch = `%${escapeLikeTerm(params.location.trim())}%`;
      conditions.push(
        or(
          ilike(contactsTable.location, locationSearch),
          ilike(contactsTable.companyLocation, locationSearch),
        )!,
      );
    }
  }
  if (params.leadSource) {
    conditions.push(
      params.leadSource === "__unset__"
        ? sql`trim(coalesce(${contactsTable.leadSource}, '')) = ''`
        : eq(contactsTable.leadSource, params.leadSource),
    );
  }
  if (params.companyId === "__none__") {
    conditions.push(isNull(contactsTable.companyId));
  } else if (params.companyId) {
    conditions.push(eq(contactsTable.companyId, params.companyId));
  }
  if (params.listId) {
    const members = db
      .select({ contactId: contactListMembersTable.contactId })
      .from(contactListMembersTable)
      .where(
        and(
          eq(contactListMembersTable.userId, userId),
          eq(contactListMembersTable.listId, params.listId),
        ),
      );
    conditions.push(inArray(contactsTable.id, members));
  }
  if (params.listIds?.length) {
    const members = db
      .select({ contactId: contactListMembersTable.contactId })
      .from(contactListMembersTable)
      .where(
        and(
          eq(contactListMembersTable.userId, userId),
          inArray(contactListMembersTable.listId, params.listIds),
        ),
      );
    conditions.push(inArray(contactsTable.id, members));
  }
  if (params.excludeListId) {
    const members = db
      .select({ contactId: contactListMembersTable.contactId })
      .from(contactListMembersTable)
      .where(
        and(
          eq(contactListMembersTable.userId, userId),
          eq(contactListMembersTable.listId, params.excludeListId),
        ),
      );
    conditions.push(notInArray(contactsTable.id, members));
  }
  if (params.unattachedOnly) {
    const memberships = db
      .select({ contactId: contactListMembersTable.contactId })
      .from(contactListMembersTable)
      .where(eq(contactListMembersTable.userId, userId));
    conditions.push(notInArray(contactsTable.id, memberships));
  }
  conditions.push(...contactSearchExpressions(params.search ?? "", false));
  const where = and(...conditions);
  const [totalRows, contacts] = await Promise.all([
    db.select({ value: count() }).from(contactsTable).where(where),
    db
      .select({
        id: contactsTable.id,
        name: contactsTable.name,
        email: contactsTable.email,
        firstName: contactsTable.firstName,
        lastName: contactsTable.lastName,
        companyId: contactsTable.companyId,
        companyName: contactsTable.companyName,
        jobTitle: contactsTable.jobTitle,
        subscribed: contactsTable.subscribed,
        createdAt: contactsTable.createdAt,
        companyWebsiteUrl: contactsTable.companyWebsiteUrl,
        companyDomain: contactsTable.companyDomain,
        companyIndustry: contactsTable.companyIndustry,
        companySize: contactsTable.companySize,
        companyRevenueRange: contactsTable.companyRevenueRange,
        companyDescription: contactsTable.companyDescription,
        companyPhoneNumber: contactsTable.companyPhoneNumber,
        companyLinkedinUrl: contactsTable.companyLinkedinUrl,
        companyLocation: contactsTable.companyLocation,
      })
      .from(contactsTable)
      .where(where)
      .orderBy(
        params.firstLetter
          ? asc(sql<string>`lower(coalesce(nullif(trim(${contactsTable.firstName}), ''), nullif(trim(${contactsTable.name}), ''), ${contactsTable.email}))`)
          : params.companyId === "__none__"
            ? asc(contactsTable.firstName)
            : asc(contactsTable.createdAt),
        asc(contactsTable.lastName),
        asc(contactsTable.email),
      )
      .limit(params.limit),
  ]);
  const contactIds = contacts.map((contact) => contact.id);
  const memberships = contactIds.length
    ? await db
        .select({
          contactId: contactListMembersTable.contactId,
          listId: contactListMembersTable.listId,
        })
        .from(contactListMembersTable)
        .where(
          and(
            eq(contactListMembersTable.userId, userId),
            inArray(contactListMembersTable.contactId, contactIds),
          ),
        )
    : [];
  const listIdsByContact = new Map<string, string[]>();
  for (const membership of memberships) {
    const current = listIdsByContact.get(membership.contactId) ?? [];
    current.push(membership.listId);
    listIdsByContact.set(membership.contactId, current);
  }
  res.json(
    ListContactOptionsResponse.parse({
      contacts: contacts.map((contact) => ({
        ...contact,
        name:
          [contact.firstName, contact.lastName].filter(Boolean).join(" ") ||
          contact.name,
        listIds: listIdsByContact.get(contact.id) ?? [],
      })),
      total: Number(totalRows[0]?.value ?? 0),
      limit: params.limit,
    }),
  );
});

router.get(
  "/contacts/filter-options",
  requireUserRole,
  async (req, res): Promise<void> => {
    const userId = req.authUser!.id;
    const [stages, statuses, sources] = await Promise.all([
      db
        .selectDistinct({ value: contactsTable.lifecycleStage })
        .from(contactsTable)
        .where(eq(contactsTable.userId, userId))
        .orderBy(asc(contactsTable.lifecycleStage)),
      db
        .selectDistinct({ value: contactsTable.leadStatus })
        .from(contactsTable)
        .where(eq(contactsTable.userId, userId))
        .orderBy(asc(contactsTable.leadStatus)),
      db
        .selectDistinct({ value: contactsTable.leadSource })
        .from(contactsTable)
        .where(eq(contactsTable.userId, userId))
        .orderBy(asc(contactsTable.leadSource)),
    ]);
    const values = (rows: Array<{ value: string | null }>) =>
      rows
        .map((row) => row.value?.trim())
        .filter((value): value is string => Boolean(value));
    res.json(
      GetContactFilterOptionsResponse.parse({
        lifecycleStages: values(stages),
        leadStatuses: values(statuses),
        leadSources: values(sources),
      }),
    );
  },
);

router.get(
  "/contacts/:contactId/navigation",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = GetContactParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        error: "Invalid contact identifier.",
        code: "INVALID_INPUT",
      });
      return;
    }
    const userId = req.authUser!.id;
    const [contact] = await db
      .select({ id: contactsTable.id })
      .from(contactsTable)
      .where(
        and(
          eq(contactsTable.id, params.data.contactId),
          eq(contactsTable.userId, userId),
        ),
      )
      .limit(1);
    if (!contact) {
      res.status(404).json({
        error: "Contact not found.",
        code: "CONTACT_NOT_FOUND",
      });
      return;
    }
    // Compare database timestamps directly: decoding PostgreSQL timestamptz into
    // a JavaScript Date drops microseconds and can make a contact its own neighbor.
    const contactCursor = db
      .select({
        id: contactsTable.id,
        createdAt: contactsTable.createdAt,
      })
      .from(contactsTable)
      .where(
        and(
          eq(contactsTable.id, params.data.contactId),
          eq(contactsTable.userId, userId),
        ),
      )
      .as("contact_navigation_cursor");
    const [[previous], [next], [directoryStats]] = await Promise.all([
      db
        .select({ id: contactsTable.id })
        .from(contactsTable)
        .innerJoin(contactCursor, sql`true`)
        .where(
          and(
            eq(contactsTable.userId, userId),
            or(
              gt(contactsTable.createdAt, contactCursor.createdAt),
              and(
                eq(contactsTable.createdAt, contactCursor.createdAt),
                gt(contactsTable.id, contactCursor.id),
              ),
            ),
          ),
        )
        .orderBy(asc(contactsTable.createdAt), asc(contactsTable.id))
        .limit(1),
      db
        .select({ id: contactsTable.id })
        .from(contactsTable)
        .innerJoin(contactCursor, sql`true`)
        .where(
          and(
            eq(contactsTable.userId, userId),
            or(
              lt(contactsTable.createdAt, contactCursor.createdAt),
              and(
                eq(contactsTable.createdAt, contactCursor.createdAt),
                lt(contactsTable.id, contactCursor.id),
              ),
            ),
          ),
        )
        .orderBy(desc(contactsTable.createdAt), desc(contactsTable.id))
        .limit(1),
      db
        .select({
          position: sql<number>`coalesce(sum(case when ${contactsTable.createdAt} > ${contactCursor.createdAt} or (${contactsTable.createdAt} = ${contactCursor.createdAt} and ${contactsTable.id} > ${contactCursor.id}) then 1 else 0 end), 0) + 1`.mapWith(Number),
          total: count(),
        })
        .from(contactsTable)
        .innerJoin(contactCursor, sql`true`)
        .where(eq(contactsTable.userId, userId)),
    ]);
    res.json(
      GetContactNavigationResponse.parse({
        previousContactId: previous?.id ?? null,
        nextContactId: next?.id ?? null,
        position: directoryStats.position,
        total: directoryStats.total,
      }),
    );
  },
);

router.get(
  "/contacts/:contactId",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = GetContactParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        error: "Invalid contact identifier.",
        code: "INVALID_INPUT",
      });
      return;
    }
    const userId = req.authUser!.id;
    const [contact] = await db
      .select()
      .from(contactsTable)
      .where(
        and(
          eq(contactsTable.id, params.data.contactId),
          eq(contactsTable.userId, userId),
        ),
      )
      .limit(1);
    if (!contact) {
      res.status(404).json({
        error: "Contact not found.",
        code: "CONTACT_NOT_FOUND",
      });
      return;
    }
    res.json(GetContactResponse.parse(await getContactPayload(userId, contact)));
  },
);

router.post(
  "/contacts/:contactId/verify-email",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = GetContactParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid contact identifier.", code: "INVALID_INPUT" });
      return;
    }
    const [contact] = await db
      .select({ id: contactsTable.id, email: contactsTable.email })
      .from(contactsTable)
      .where(
        and(
          eq(contactsTable.id, params.data.contactId),
          eq(contactsTable.userId, req.authUser!.id),
        ),
      )
      .limit(1);
    if (!contact) {
      res.status(404).json({ error: "Contact not found.", code: "CONTACT_NOT_FOUND" });
      return;
    }
    const result = await verifyContactEmail(contact.email);
    const [saved] = await db
      .update(contactsTable)
      .set({
        emailVerificationStatus: result.status,
        emailVerificationCheckedAt: new Date(result.checkedAt),
        emailVerificationProvider: result.providerName,
        emailVerificationMethod: result.verificationMethod,
        emailVerificationRiskFlags: result.riskFlags,
        emailVerificationSuggestedEmail: result.suggestedEmail,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(contactsTable.id, contact.id),
          eq(contactsTable.userId, req.authUser!.id),
          eq(contactsTable.email, contact.email),
        ),
      )
      .returning({ id: contactsTable.id });
    if (!saved) {
      res.status(409).json({
        error: "The contact email changed during verification. Run the check again.",
        code: "CONTACT_EMAIL_CHANGED_DURING_VERIFICATION",
      });
      return;
    }
    res.json(result);
  },
);

router.get(
  "/contacts/:contactId/lead-status-updates",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = ListContactLeadStatusUpdatesParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid contact identifier.", code: "INVALID_INPUT" });
      return;
    }
    const userId = req.authUser!.id;
    const [contact] = await db
      .select({ id: contactsTable.id })
      .from(contactsTable)
      .where(
        and(
          eq(contactsTable.id, params.data.contactId),
          eq(contactsTable.userId, userId),
        ),
      )
      .limit(1);
    if (!contact) {
      res.status(404).json({ error: "Contact not found.", code: "CONTACT_NOT_FOUND" });
      return;
    }
    const updates = await db
      .select({
        id: contactLeadStatusUpdatesTable.id,
        previousStatus: contactLeadStatusUpdatesTable.previousStatus,
        newStatus: contactLeadStatusUpdatesTable.newStatus,
        reason: contactLeadStatusUpdatesTable.reason,
        changedByName: contactLeadStatusUpdatesTable.changedByName,
        changedAt: contactLeadStatusUpdatesTable.changedAt,
      })
      .from(contactLeadStatusUpdatesTable)
      .where(
        and(
          eq(contactLeadStatusUpdatesTable.userId, userId),
          eq(contactLeadStatusUpdatesTable.contactId, contact.id),
        ),
      )
      .orderBy(
        desc(contactLeadStatusUpdatesTable.changedAt),
        desc(contactLeadStatusUpdatesTable.id),
      );
    res.json(ListContactLeadStatusUpdatesResponse.parse(updates));
  },
);

router.get(
  "/contacts/:contactId/notes",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = ListContactNotesParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid contact identifier.", code: "INVALID_INPUT" });
      return;
    }
    const userId = req.authUser!.id;
    const [contact] = await db
      .select({ id: contactsTable.id })
      .from(contactsTable)
      .where(and(eq(contactsTable.id, params.data.contactId), eq(contactsTable.userId, userId)))
      .limit(1);
    if (!contact) {
      res.status(404).json({ error: "Contact not found.", code: "CONTACT_NOT_FOUND" });
      return;
    }
    const notes = await db
      .select({
        id: contactNotesTable.id,
        body: contactNotesTable.body,
        createdAt: contactNotesTable.createdAt,
      })
      .from(contactNotesTable)
      .where(and(eq(contactNotesTable.contactId, contact.id), eq(contactNotesTable.userId, userId)))
      .orderBy(desc(contactNotesTable.createdAt), desc(contactNotesTable.id));
    res.json(ListContactNotesResponse.parse(notes));
  },
);

router.post(
  "/contacts/:contactId/notes",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = CreateContactNoteParams.safeParse(req.params);
    const parsed = CreateContactNoteBody.safeParse(req.body);
    const body = parsed.success ? parsed.data.body.trim() : "";
    if (!params.success || !parsed.success || !body) {
      res.status(400).json({ error: "Enter a note before saving.", code: "INVALID_INPUT" });
      return;
    }
    const userId = req.authUser!.id;
    const [contact] = await db
      .select({ id: contactsTable.id })
      .from(contactsTable)
      .where(and(eq(contactsTable.id, params.data.contactId), eq(contactsTable.userId, userId)))
      .limit(1);
    if (!contact) {
      res.status(404).json({ error: "Contact not found.", code: "CONTACT_NOT_FOUND" });
      return;
    }
    const [note] = await db
      .insert(contactNotesTable)
      .values({ userId, contactId: contact.id, body })
      .returning({
        id: contactNotesTable.id,
        body: contactNotesTable.body,
        createdAt: contactNotesTable.createdAt,
      });
    res.status(201).json(CreateContactNoteResponse.parse(note));
  },
);

router.get(
  "/contacts/:contactId/email-history",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = GetContactEmailHistoryParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid contact identifier.", code: "INVALID_INPUT" });
      return;
    }
    const userId = req.authUser!.id;
    const [contact] = await db
      .select({ id: contactsTable.id })
      .from(contactsTable)
      .where(
        and(
          eq(contactsTable.id, params.data.contactId),
          eq(contactsTable.userId, userId),
        ),
      )
      .limit(1);
    if (!contact) {
      res.status(404).json({ error: "Contact not found.", code: "CONTACT_NOT_FOUND" });
      return;
    }
    const history = await getTenantContactEmailHistory(
      userId,
      params.data.contactId,
    );
    res.json(
      GetContactEmailHistoryResponse.parse(
        history.map((email) => ({
          id: email.id,
          campaignId: email.campaignId,
          campaignName: email.campaignName,
          campaignType: email.campaignType,
          email: email.email,
          subject: email.subject,
          status: email.status,
          attempts: email.attempts,
          lastAttemptAt: email.lastAttemptAt,
          deliveredAt: email.deliveredAt,
          reportOutcome: email.reportOutcome,
          reportSource: email.reportSource,
          reportEvidenceVerification:
            email.reportEvidenceVerification ??
            (email.reportOutcome === "unconfirmed" ? null : "user_imported"),
          reportDiagnostic: email.reportDiagnostic,
          reportAt: email.reportAt,
          lastError: email.lastError,
          messageId: email.messageId,
          smtpResponse: email.smtpResponse,
        })),
      ),
    );
  },
);

async function getSavedCampaignReplies(userId: string, campaignId?: string, contactId?: string) {
  const rows = await db.select({
    id: emailCampaignRepliesTable.id,
    campaignId: emailCampaignRepliesTable.campaignId,
    campaignName: emailCampaignsTable.name,
    recipientId: emailCampaignRepliesTable.recipientId,
    contactId: emailCampaignRecipientsTable.contactId,
    firstName: emailCampaignRecipientsTable.firstName,
    lastName: emailCampaignRecipientsTable.lastName,
    recipientEmail: emailCampaignRecipientsTable.email,
    fromEmail: emailCampaignRepliesTable.fromEmail,
    subject: emailCampaignRepliesTable.subject,
    receivedAt: emailCampaignRepliesTable.receivedAt,
    bodyText: emailCampaignRepliesTable.bodyText,
  }).from(emailCampaignRepliesTable)
    .innerJoin(emailCampaignsTable, eq(emailCampaignsTable.id, emailCampaignRepliesTable.campaignId))
    .innerJoin(emailCampaignRecipientsTable, eq(emailCampaignRecipientsTable.id, emailCampaignRepliesTable.recipientId))
    .where(and(
      eq(emailCampaignRepliesTable.userId, userId),
      ...(campaignId ? [eq(emailCampaignRepliesTable.campaignId, campaignId)] : []),
      ...(contactId ? [eq(emailCampaignRecipientsTable.contactId, contactId)] : []),
    ))
    .orderBy(desc(emailCampaignRepliesTable.receivedAt))
    .limit(500);
  return rows.map(row => ({
    ...row,
    contactName: `${row.firstName} ${row.lastName}`.trim() || row.recipientEmail,
    contentStored: row.bodyText !== null,
  }));
}

router.get("/campaigns/:campaignId/replies", requireUserRole, async (req, res): Promise<void> => {
  const params = ListCampaignRepliesParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid campaign identifier.", code: "INVALID_INPUT" }); return; }
  const userId = req.authUser!.id;
  const [campaign] = await db.select({ id: emailCampaignsTable.id }).from(emailCampaignsTable)
    .where(and(eq(emailCampaignsTable.id, params.data.campaignId), eq(emailCampaignsTable.userId, userId))).limit(1);
  if (!campaign) { res.status(404).json({ error: "Campaign not found.", code: "CAMPAIGN_NOT_FOUND" }); return; }
  res.json(ListCampaignRepliesResponse.parse(await getSavedCampaignReplies(userId, campaign.id)));
});

router.post("/contacts/bulk", requireUserRole, async (req, res): Promise<void> => {
  const parsed = BulkUpdateContactsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Select between 1 and 1,000 contacts and a valid bulk action." });
    return;
  }
  if (parsed.data.action === "add_to_list" && !parsed.data.listId) {
    res.status(400).json({ error: "Choose a contact list." });
    return;
  }
  if ((parsed.data.action === "add_tag" || parsed.data.action === "remove_tag") && !parsed.data.tagId) {
    res.status(400).json({ error: "Choose a contact tag." });
    return;
  }
  if (parsed.data.action === "subscribe" && parsed.data.consentConfirmed !== true) {
    res.status(400).json({ error: "Confirm that the selected contacts have given permission to receive emails." });
    return;
  }
  const userId = req.authUser!.id;
  const result = await bulkUpdateTenantContacts(db, userId, parsed.data);
  if (result.kind === "not_found") {
    res.status(404).json({ error: "A selected contact or list is no longer available in your account. Refresh and select again." });
    return;
  }
  for (const campaignId of new Set(result.campaignIds)) {
    await completeCampaignIfFinished(userId, campaignId);
  }
  res.json(BulkUpdateContactsResponse.parse(result));
});

router.post(
  "/campaigns/:campaignId/recipients/:recipientId/convert-contact",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = ConvertOpenCampaignRecipientToContactParams.safeParse(req.params);
    const parsed = ConvertOpenCampaignRecipientToContactBody.safeParse(req.body);
    if (!params.success || !parsed.success) {
      res.status(400).json({
        error: "Enter a first and last name for this contact.",
        code: "INVALID_INPUT",
      });
      return;
    }

    const firstName = parsed.data.firstName.trim();
    const lastName = parsed.data.lastName.trim();
    if (!firstName || !lastName) {
      res.status(400).json({
        error: "First and last name are required.",
        code: "INVALID_INPUT",
      });
      return;
    }

    const userId = req.authUser!.id;
    const settings = await getPlatformSettings();
    const result = await db.transaction(async (tx) => {
      const [lockedUser] = await tx
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1)
        .for("update");
      if (!lockedUser) return { kind: "user_missing" as const };

      const [campaign] = await tx
        .select()
        .from(emailCampaignsTable)
        .where(
          and(
            eq(emailCampaignsTable.id, params.data.campaignId),
            eq(emailCampaignsTable.userId, userId),
          ),
        )
        .limit(1)
        .for("update");
      if (!campaign) return { kind: "campaign_missing" as const };
      if (campaign.audienceType !== "open") {
        return { kind: "not_open_campaign" as const };
      }
      if (campaign.status !== "completed" || !campaign.queuedAt) {
        return { kind: "campaign_not_completed" as const };
      }

      const [recipient] = await tx
        .select()
        .from(emailCampaignRecipientsTable)
        .where(
          and(
            eq(emailCampaignRecipientsTable.id, params.data.recipientId),
            eq(emailCampaignRecipientsTable.campaignId, campaign.id),
            eq(emailCampaignRecipientsTable.userId, userId),
          ),
        )
        .limit(1)
        .for("update");
      if (!recipient) return { kind: "recipient_missing" as const };

      if (recipient.contactId) {
        const [linkedContact] = await tx
          .select()
          .from(contactsTable)
          .where(
            and(
              eq(contactsTable.id, recipient.contactId),
              eq(contactsTable.userId, userId),
            ),
          )
          .limit(1);
        if (!linkedContact) return { kind: "linked_contact_missing" as const };
        return {
          kind: "converted" as const,
          contact: linkedContact,
          created: false,
        };
      }

      const email = recipient.email.trim().toLowerCase();
      const [existingContact] = await tx
        .select()
        .from(contactsTable)
        .where(and(eq(contactsTable.userId, userId), eq(contactsTable.email, email)))
        .limit(1)
        .for("update");
      if (existingContact) {
        const [linkedRecipient] = await tx
          .update(emailCampaignRecipientsTable)
          .set({ contactId: existingContact.id })
          .where(
            and(
              eq(emailCampaignRecipientsTable.id, recipient.id),
              isNull(emailCampaignRecipientsTable.contactId),
            ),
          )
          .returning({ id: emailCampaignRecipientsTable.id });
        if (!linkedRecipient) return { kind: "recipient_already_linked" as const };
        return {
          kind: "converted" as const,
          contact: existingContact,
          created: false,
        };
      }

      const now = new Date();
      const [activeSubscription] = await tx
        .select({ contactLimit: subscriptionPackagesTable.contactLimit })
        .from(userSubscriptionsTable)
        .innerJoin(
          subscriptionPackagesTable,
          eq(userSubscriptionsTable.packageId, subscriptionPackagesTable.id),
        )
        .where(
          and(
            eq(userSubscriptionsTable.userId, userId),
            eq(userSubscriptionsTable.status, "active"),
            lte(userSubscriptionsTable.startsAt, now),
            gt(userSubscriptionsTable.endsAt, now),
          ),
        )
        .orderBy(desc(userSubscriptionsTable.endsAt))
        .limit(1);
      if (!activeSubscription && !settings.allowUserWithoutSubscription) {
        return { kind: "subscription_required" as const };
      }

      const contactLimit = Math.min(
        activeSubscription?.contactLimit ?? settings.maxContactsPerUser,
        settings.maxContactsPerUser,
      );
      const [{ value: used }] = await tx
        .select({ value: count() })
        .from(contactsTable)
        .where(eq(contactsTable.userId, userId));
      if (Number(used) >= contactLimit) {
        return { kind: "contact_limit_reached" as const };
      }

      const [suppression] = await tx
        .select({ reason: campaignEmailSuppressionsTable.reason })
        .from(campaignEmailSuppressionsTable)
        .where(
          and(
            eq(campaignEmailSuppressionsTable.userId, userId),
            eq(campaignEmailSuppressionsTable.email, email),
          ),
        )
        .limit(1);
      const isBounced = suppression?.reason === "bounced";
      const isUnsubscribed = Boolean(suppression && !isBounced);
      const initiatedDate = campaign.queuedAt.toISOString().slice(0, 10);
      const [createdContact] = await tx
        .insert(contactsTable)
        .values({
          userId,
          name: `${firstName} ${lastName}`,
          email,
          firstName,
          lastName,
          importedContact: `Converted from Open Campaign ${campaign.name} initiated on ${initiatedDate}`,
          subscribed: !isUnsubscribed,
          emailStatus: isBounced ? "bounced" : isUnsubscribed ? "unsubscribed" : "subscribed",
        })
        .onConflictDoNothing({
          target: [contactsTable.userId, contactsTable.email],
        })
        .returning();

      if (!createdContact) {
        const [racedContact] = await tx
          .select()
          .from(contactsTable)
          .where(and(eq(contactsTable.userId, userId), eq(contactsTable.email, email)))
          .limit(1)
          .for("update");
        if (!racedContact) return { kind: "contact_create_failed" as const };
        const [linkedRecipient] = await tx
          .update(emailCampaignRecipientsTable)
          .set({ contactId: racedContact.id })
          .where(
            and(
              eq(emailCampaignRecipientsTable.id, recipient.id),
              isNull(emailCampaignRecipientsTable.contactId),
            ),
          )
          .returning({ id: emailCampaignRecipientsTable.id });
        if (!linkedRecipient) return { kind: "recipient_already_linked" as const };
        return {
          kind: "converted" as const,
          contact: racedContact,
          created: false,
        };
      }

      const [linkedRecipient] = await tx
        .update(emailCampaignRecipientsTable)
        .set({ contactId: createdContact.id })
        .where(
          and(
            eq(emailCampaignRecipientsTable.id, recipient.id),
            isNull(emailCampaignRecipientsTable.contactId),
          ),
        )
        .returning({ id: emailCampaignRecipientsTable.id });
      if (!linkedRecipient) return { kind: "recipient_already_linked" as const };
      return {
        kind: "converted" as const,
        contact: createdContact,
        created: true,
      };
    });

    if (result.kind === "user_missing") {
      res.status(401).json({ error: "Please sign in to continue.", code: "UNAUTHENTICATED" });
      return;
    }
    if (result.kind === "campaign_missing" || result.kind === "recipient_missing") {
      res.status(404).json({
        error: "The campaign recipient is not available in this workspace.",
        code: "CAMPAIGN_RECIPIENT_NOT_FOUND",
      });
      return;
    }
    if (result.kind === "not_open_campaign") {
      res.status(409).json({
        error: "Only open-campaign recipients can be converted this way.",
        code: "NOT_OPEN_CAMPAIGN",
      });
      return;
    }
    if (result.kind === "campaign_not_completed") {
      res.status(409).json({
        error: "Wait until the open campaign has finished before converting recipients.",
        code: "CAMPAIGN_NOT_COMPLETED",
      });
      return;
    }
    if (result.kind === "linked_contact_missing" || result.kind === "recipient_already_linked") {
      res.status(409).json({
        error: "This campaign recipient has already been linked. Refresh the delivery details.",
        code: "CAMPAIGN_RECIPIENT_ALREADY_LINKED",
      });
      return;
    }
    if (result.kind === "subscription_required") {
      res.status(403).json({
        error: "An active subscription is required to add contacts.",
        code: "SUBSCRIPTION_REQUIRED",
      });
      return;
    }
    if (result.kind === "contact_limit_reached") {
      res.status(409).json({
        error: "Your workspace contact limit has been reached.",
        code: "CONTACT_LIMIT_REACHED",
      });
      return;
    }
    if (result.kind === "contact_create_failed") {
      res.status(409).json({
        error: "The contact could not be created. Refresh the campaign and try again.",
        code: "CONTACT_CREATE_FAILED",
      });
      return;
    }

    res.json(
      ConvertOpenCampaignRecipientToContactResponse.parse({
        contact: await getContactPayload(userId, result.contact),
        created: result.created,
      }),
    );
  },
);

router.get("/contacts/:contactId/replies", requireUserRole, async (req, res): Promise<void> => {
  const params = ListContactCampaignRepliesParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid contact identifier.", code: "INVALID_INPUT" }); return; }
  const userId = req.authUser!.id;
  const [contact] = await db.select({ id: contactsTable.id }).from(contactsTable)
    .where(and(eq(contactsTable.id, params.data.contactId), eq(contactsTable.userId, userId))).limit(1);
  if (!contact) { res.status(404).json({ error: "Contact not found.", code: "CONTACT_NOT_FOUND" }); return; }
  res.json(ListContactCampaignRepliesResponse.parse(await getSavedCampaignReplies(userId, undefined, contact.id)));
});

router.post("/contacts", requireUserRole, async (req, res): Promise<void> => {
  const parsed = CreateContactBody.safeParse(normalizedContactInput(req.body));
  if (!parsed.success) {
    res.status(400).json({ error: "Some contact details are invalid.", code: "INVALID_INPUT" });
    return;
  }
  if (parsed.data.companyName?.trim() && !parsed.data.companyId) {
    res.status(400).json({
      error: "Choose a company from your workspace instead of entering a company name.",
      code: "COMPANY_SELECTION_REQUIRED",
    });
    return;
  }
  const userId = req.authUser!.id;
  const listIds = parsed.data.listIds ?? [];
  const firstName = parsed.data.firstName;
  const lastName = parsed.data.lastName;
  const name = `${firstName} ${lastName}`;
  const email = parsed.data.email.toLowerCase();
  const subscribed = parsed.data.subscribed ?? true;
  const settings = await getPlatformSettings();
  if (!(await isValidTenantListSelection(userId, listIds))) {
    res.status(400).json({
      error: "Choose only contact lists from your workspace.",
      code: "INVALID_CONTACT_LIST",
    });
    return;
  }

  const result = await db.transaction(async (tx) => {
    const [lockedUser] = await tx
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .limit(1)
      .for("update");
    if (!lockedUser) return { kind: "user_missing" as const };
    const optionSet = await getTenantContactOptionSet(tx, userId);
    const optionIssue = contactFieldValueIssue(
      parsed.data as Record<string, unknown>,
      optionSet,
    );
    if (optionIssue) return { kind: "invalid_contact_field" as const, issue: optionIssue };
    const [selectedCompany] = parsed.data.companyId
      ? await tx.select({ id: companiesTable.id, companyName: companiesTable.companyName })
          .from(companiesTable)
          .where(and(eq(companiesTable.id, parsed.data.companyId), eq(companiesTable.userId, userId)))
          .limit(1)
      : [];
    if (parsed.data.companyId && !selectedCompany) return { kind: "invalid_company" as const };

    const now = new Date();
    const [activeSubscription] = await tx
      .select({ contactLimit: subscriptionPackagesTable.contactLimit })
      .from(userSubscriptionsTable)
      .innerJoin(
        subscriptionPackagesTable,
        eq(userSubscriptionsTable.packageId, subscriptionPackagesTable.id),
      )
      .where(
        and(
          eq(userSubscriptionsTable.userId, userId),
          eq(userSubscriptionsTable.status, "active"),
          lte(userSubscriptionsTable.startsAt, now),
          gt(userSubscriptionsTable.endsAt, now),
        ),
      )
      .orderBy(desc(userSubscriptionsTable.endsAt))
      .limit(1);
    if (!activeSubscription && !settings.allowUserWithoutSubscription) {
      return { kind: "subscription_required" as const };
    }
    const contactLimit = Math.min(
      activeSubscription?.contactLimit ?? settings.maxContactsPerUser,
      settings.maxContactsPerUser,
    );
    const [duplicate] = await tx
      .select({ id: contactsTable.id })
      .from(contactsTable)
      .where(
        and(
          eq(contactsTable.userId, userId),
          eq(contactsTable.email, email),
        ),
      )
      .limit(1);
    if (duplicate) return { kind: "duplicate" as const };

    const [{ value: used }] = await tx
      .select({ value: count() })
      .from(contactsTable)
      .where(eq(contactsTable.userId, userId));
    if (Number(used) >= contactLimit) {
      return { kind: "limit_reached" as const };
    }

    const [created] = await tx
      .insert(contactsTable)
      .values({
        userId,
        name,
        email,
        firstName,
        lastName,
        companyId: selectedCompany?.id ?? null,
        companyName: selectedCompany?.companyName ?? optionalContactValue(parsed.data.companyName),
        linkedinUrl: optionalContactValue(parsed.data.linkedinUrl),
        phoneNumber: optionalContactValue(parsed.data.phoneNumber),
        ...contactEnrichmentPatch(parsed.data),
        subscribed,
        emailStatus: subscribed ? "subscribed" : "unsubscribed",
      })
      .onConflictDoNothing({
        target: [contactsTable.userId, contactsTable.email],
      })
      .returning();
    if (!created) return { kind: "duplicate" as const };
    if (listIds.length > 0) {
      await tx.insert(contactListMembersTable).values(
        listIds.map((listId) => ({
          userId,
          listId,
          contactId: created.id,
        })),
      );
    }
    return { kind: "created" as const, contact: created };
  });
  if (result.kind === "user_missing") {
    res.status(401).json({
      error: "Please sign in to continue.",
      code: "UNAUTHENTICATED",
    });
    return;
  }
  if (result.kind === "invalid_contact_field") {
    res.status(400).json({
      error: result.issue.message,
      code: "INVALID_CONTACT_FIELD_VALUE",
      field: result.issue.field,
    });
    return;
  }
  if (result.kind === "invalid_company") {
    res.status(400).json({
      error: "Choose a company from your workspace.",
      code: "INVALID_COMPANY",
    });
    return;
  }
  if (result.kind === "subscription_required") {
    res.status(403).json({
      error: "An active subscription is required to add contacts.",
      code: "SUBSCRIPTION_REQUIRED",
    });
    return;
  }
  if (result.kind === "limit_reached") {
    res.status(409).json({
      error: "Your workspace contact limit has been reached.",
      code: "CONTACT_LIMIT_REACHED",
    });
    return;
  }
  if (result.kind === "duplicate") {
    res.status(409).json({
      error: "A contact with this email already exists in your workspace.",
      code: "CONTACT_ALREADY_EXISTS",
    });
    return;
  }
  res.status(201).json(
    CreateContactResponse.parse(
      await getContactPayload(userId, result.contact),
    ),
  );
});

router.post(
  "/contacts/import",
  requireUserRole,
  async (req, res): Promise<void> => {
    const requestBody =
      req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? {
            ...(req.body as Record<string, unknown>),
            contacts: Array.isArray((req.body as Record<string, unknown>).contacts)
              ? ((req.body as Record<string, unknown>).contacts as unknown[]).map(
                  normalizedContactInput,
                )
              : (req.body as Record<string, unknown>).contacts,
          }
        : req.body;
    const parsed = ImportContactsBody.safeParse(requestBody);
    if (!parsed.success) {
      res.status(400).json({
        error: "Provide between 1 and 200 contact rows with valid row numbers.",
        code: "INVALID_INPUT",
      });
      return;
    }

    const rows = parsed.data.contacts.map((row) => {
      const { rowNumber, ...contactInput } = row;
      const validated = CreateContactBody.safeParse(contactInput);
      return validated.success
        ? { valid: true as const, rowNumber, data: validated.data }
        : {
            valid: false as const,
            rowNumber,
            reason: validated.error.issues
              .map((issue) => `${issue.path.join(".") || "contact"}: ${issue.message}`)
              .join("; "),
          };
    });
    const userId = req.authUser!.id;
    const controls = requestBody as Record<string, unknown>;
    const templateId = typeof controls.templateId === "string" ? controls.templateId : "";
    const importSessionId = typeof controls.importSessionId === "string" ? controls.importSessionId : "";
    const finalBatch = controls.finalBatch === true;
    if (!templateId || !importSessionId) {
      res.status(400).json({ error: "Download the latest Mailflow XLSX template and use it for this import.", code: "IMPORT_TEMPLATE_REQUIRED" });
      return;
    }
    const settings = await getPlatformSettings();
    const result = await db.transaction(async (tx) => {
      const [lockedUser] = await tx
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1)
        .for("update");
      if (!lockedUser) return { kind: "user_missing" as const };
      const [template] = await tx.select().from(contactImportTemplatesTable)
        .where(eq(contactImportTemplatesTable.userId, userId)).limit(1).for("update");
      if (!template || template.id !== templateId || template.consumedAt) {
        return { kind: "template_invalid" as const };
      }
      if (template.importSessionId && template.importSessionId !== importSessionId) {
        return { kind: "template_invalid" as const };
      }
      if (!template.importSessionId || finalBatch) {
        await tx.update(contactImportTemplatesTable)
          .set({
            importSessionId,
            ...(finalBatch ? { consumedAt: new Date() } : {}),
          })
          .where(eq(contactImportTemplatesTable.userId, userId));
      }
      const optionSet = await getTenantContactOptionSet(tx, userId);

      const now = new Date();
      const [activeSubscription] = await tx
        .select({ contactLimit: subscriptionPackagesTable.contactLimit })
        .from(userSubscriptionsTable)
        .innerJoin(
          subscriptionPackagesTable,
          eq(userSubscriptionsTable.packageId, subscriptionPackagesTable.id),
        )
        .where(
          and(
            eq(userSubscriptionsTable.userId, userId),
            eq(userSubscriptionsTable.status, "active"),
            lte(userSubscriptionsTable.startsAt, now),
            gt(userSubscriptionsTable.endsAt, now),
          ),
        )
        .orderBy(desc(userSubscriptionsTable.endsAt))
        .limit(1);
      if (!activeSubscription && !settings.allowUserWithoutSubscription) {
        return { kind: "subscription_required" as const };
      }

      const limit = Math.min(
        activeSubscription?.contactLimit ?? settings.maxContactsPerUser,
        settings.maxContactsPerUser,
      );
      const [{ value: initialUsed }] = await tx
        .select({ value: count() })
        .from(contactsTable)
        .where(eq(contactsTable.userId, userId));
      let used = Number(initialUsed);
      let imported = 0;
      let duplicate = 0;
      let invalid = 0;
      let limitReached = 0;
      const issues: { rowNumber: number; reason: string }[] = [];

      for (const row of rows) {
        if (!row.valid) {
          invalid += 1;
          issues.push({ rowNumber: row.rowNumber, reason: row.reason });
          continue;
        }
        const { data } = row;
        const optionIssue = contactFieldValueIssue(
          data as Record<string, unknown>,
          optionSet,
          undefined,
          "import",
        );
        if (optionIssue) {
          invalid += 1;
          issues.push({ rowNumber: row.rowNumber, reason: optionIssue.message });
          continue;
        }
        const email = data.email.toLowerCase();
        const listIds = data.listIds ?? [];
        const uniqueListIds = [...new Set(listIds)];
        if (uniqueListIds.length !== listIds.length) {
          invalid += 1;
          issues.push({
            rowNumber: row.rowNumber,
            reason: "A contact cannot be added to the same list more than once.",
          });
          continue;
        }
        if (uniqueListIds.length > 0) {
          const tenantLists = await tx
            .select({ id: contactListsTable.id })
            .from(contactListsTable)
            .where(
              and(
                eq(contactListsTable.userId, userId),
                inArray(contactListsTable.id, uniqueListIds),
              ),
            );
          if (tenantLists.length !== uniqueListIds.length) {
            invalid += 1;
            issues.push({
              rowNumber: row.rowNumber,
              reason: "Choose only contact lists from your workspace.",
            });
            continue;
          }
        }

        const [existing] = await tx
          .select({ id: contactsTable.id })
          .from(contactsTable)
          .where(
            and(
              eq(contactsTable.userId, userId),
              eq(contactsTable.email, email),
            ),
          )
          .limit(1);
        if (existing) {
          duplicate += 1;
          issues.push({
            rowNumber: row.rowNumber,
            reason: "A contact with this email already exists in your workspace.",
          });
          continue;
        }
        if (used >= limit) {
          limitReached += 1;
          issues.push({
            rowNumber: row.rowNumber,
            reason: "The workspace contact limit has been reached.",
          });
          continue;
        }

        const firstName = data.firstName;
        const lastName = data.lastName;
        const [created] = await tx
          .insert(contactsTable)
          .values({
            userId,
            name: `${firstName} ${lastName}`,
            email,
            firstName,
            lastName,
            companyName: optionalContactValue(data.companyName),
            linkedinUrl: optionalContactValue(data.linkedinUrl),
            phoneNumber: optionalContactValue(data.phoneNumber),
            ...contactEnrichmentPatch(data),
            subscribed: data.subscribed ?? false,
            emailStatus: data.subscribed ? "subscribed" : "unsubscribed",
          })
          .onConflictDoNothing({
            target: [contactsTable.userId, contactsTable.email],
          })
          .returning();
        if (!created) {
          duplicate += 1;
          issues.push({
            rowNumber: row.rowNumber,
            reason: "A contact with this email already exists in your workspace.",
          });
          continue;
        }
        if (uniqueListIds.length > 0) {
          await tx.insert(contactListMembersTable).values(
            uniqueListIds.map((listId) => ({
              userId,
              listId,
              contactId: created.id,
            })),
          );
        }
        imported += 1;
        used += 1;
      }

      return {
        kind: "imported" as const,
        imported,
        duplicate,
        invalid,
        limitReached,
        issues,
        quota: {
          used,
          limit,
          remaining: Math.max(0, limit - used),
          canAdd: used < limit,
          requiresSubscription: false,
        },
      };
    });

    if (result.kind === "user_missing") {
      res.status(401).json({
        error: "Please sign in to continue.",
        code: "UNAUTHENTICATED",
      });
      return;
    }
    if (result.kind === "subscription_required") {
      res.status(403).json({
        error: "An active subscription is required to add contacts.",
        code: "SUBSCRIPTION_REQUIRED",
      });
      return;
    }
    if (result.kind === "template_invalid") {
      res.status(409).json({ error: "This template is expired, already used, or was replaced by a newer download. Download a fresh template and try again.", code: "IMPORT_TEMPLATE_EXPIRED" });
      return;
    }
    res.json(
      ImportContactsResponse.parse({
        imported: result.imported,
        duplicate: result.duplicate,
        invalid: result.invalid,
        limitReached: result.limitReached,
        issues: result.issues,
        quota: result.quota,
      }),
    );
  },
);

router.patch(
  "/contacts/:contactId",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = UpdateContactParams.safeParse(req.params);
    const parsed = UpdateContactBody.safeParse(normalizedContactInput(req.body));
    if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
      res.status(400).json({ error: "Some contact details are invalid.", code: "INVALID_INPUT" });
      return;
    }
    if (parsed.data.replaceLegacyCompanyProfile && !parsed.data.companyId) {
      res.status(400).json({
        error: "Choose a company before confirming replacement of legacy details.",
        code: "INVALID_INPUT",
      });
      return;
    }
    const userId = req.authUser!.id;
    if (
      parsed.data.listIds &&
      !(await isValidTenantListSelection(userId, parsed.data.listIds))
    ) {
      res.status(400).json({
        error: "Choose only contact lists from your workspace.",
        code: "INVALID_CONTACT_LIST",
      });
      return;
    }
    if (parsed.data.email) {
      const [duplicate] = await db
        .select({ id: contactsTable.id })
        .from(contactsTable)
        .where(
          and(
            eq(contactsTable.userId, userId),
            eq(contactsTable.email, parsed.data.email.toLowerCase()),
            ne(contactsTable.id, params.data.contactId),
          ),
        )
        .limit(1);
      if (duplicate) {
        res.status(409).json({
          error: "A contact with this email already exists in your workspace.",
          code: "CONTACT_EXISTS",
        });
        return;
      }
    }

    const updateResult = await db.transaction(async (tx) => {
      const [lockedUser] = await tx
        .select({
          id: usersTable.id,
          username: usersTable.username,
          firstName: usersTable.firstName,
          lastName: usersTable.lastName,
        })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1)
        .for("update");
      if (!lockedUser) return { kind: "not_found" as const };
      const [existing] = await tx
        .select()
        .from(contactsTable)
        .where(
          and(
            eq(contactsTable.id, params.data.contactId),
            eq(contactsTable.userId, userId),
          ),
        )
        .for("update");
      if (!existing) return { kind: "not_found" as const };
      const nextEmail = parsed.data.email?.trim().toLowerCase() ?? existing.email.toLowerCase();
      const contactEmailChanged = nextEmail !== existing.email.toLowerCase();
      if (
        existing.emailStatus === "bounced" &&
        parsed.data.subscribed === true &&
        nextEmail === existing.email.toLowerCase()
      ) {
        return { kind: "bounced_email_unchanged" as const };
      }
      const leadStatusChanged =
        parsed.data.leadStatus !== undefined &&
        optionalContactValue(parsed.data.leadStatus) !== existing.leadStatus;
      const leadStatusChangeReason =
        parsed.data.leadStatusChangeReason?.trim() ?? "";
      if (leadStatusChanged && !leadStatusChangeReason) {
        return { kind: "lead_status_reason_required" as const };
      }
      const optionSet = await getTenantContactOptionSet(tx, userId);
      const optionIssue = contactFieldValueIssue(
        parsed.data as Record<string, unknown>,
        optionSet,
        existing,
      );
      if (optionIssue) return { kind: "invalid_contact_field" as const, issue: optionIssue };

      // Confirmation replaces only legacy fields, never another shared association.
      if (
        parsed.data.replaceLegacyCompanyProfile &&
        existing.companyId &&
        existing.companyId !== parsed.data.companyId
      ) {
        return { kind: "company_already_linked" as const };
      }
      let nextCompanyId = parsed.data.companyId === undefined
        ? existing.companyId
        : parsed.data.companyId;
      let companyProfilePatch: Partial<typeof contactsTable.$inferInsert> = {};
      if (nextCompanyId) {
        const [company] = await tx
          .select()
          .from(companiesTable)
          .where(
            and(
              eq(companiesTable.id, nextCompanyId),
              eq(companiesTable.userId, userId),
            ),
          )
          .limit(1)
          .for("update");
        if (!company) return { kind: "company_not_found" as const };

        const mergedProfile = mergeCompatibleCompanyProfiles([
          companyProfileFrom(company),
          companyProfileFrom(parsed.data.replaceLegacyCompanyProfile ? {} : existing),
          companyProfileFrom(parsed.data),
        ]);
        if (!mergedProfile?.companyName) {
          return { kind: "company_profile_conflict" as const };
        }
        const domainKey = companyDomainKey(mergedProfile);
        if (domainKey) {
          const [duplicateCompany] = await tx
            .select({ id: companiesTable.id })
            .from(companiesTable)
            .where(
              and(
                eq(companiesTable.userId, userId),
                eq(companiesTable.companyDomainKey, domainKey),
                ne(companiesTable.id, company.id),
              ),
            )
            .limit(1);
          if (duplicateCompany) {
            return { kind: "company_domain_conflict" as const };
          }
        }
        await tx
          .update(companiesTable)
          .set({
            ...mergedProfile,
            companyName: mergedProfile.companyName,
            companyDomainKey: domainKey,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(companiesTable.id, company.id),
              eq(companiesTable.userId, userId),
            ),
          );
        companyProfilePatch = {
          ...clearLegacyCompanyProfile(),
          companyLinkSuppressed: false,
        };
      } else if (existing.companyId) {
        const [previousCompany] = await tx
          .select()
          .from(companiesTable)
          .where(
            and(
              eq(companiesTable.id, existing.companyId),
              eq(companiesTable.userId, userId),
            ),
          )
          .limit(1)
          .for("update");
        if (!previousCompany) return { kind: "company_not_found" as const };
        companyProfilePatch = {
          ...contactCompanyPatch(companyProfileFrom(previousCompany)),
          companyLinkSuppressed: true,
        };
      }

      const wasLinked = existing.companyId !== null;
      const shouldWriteLegacyProfile =
        nextCompanyId === null && !wasLinked;
      const firstName = parsed.data.firstName ?? existing.firstName;
      const lastName = parsed.data.lastName ?? existing.lastName;
      const [updated] = await tx
        .update(contactsTable)
        .set({
          name: `${firstName} ${lastName}`.trim() || existing.name,
          ...(parsed.data.email
            ? { email: parsed.data.email.toLowerCase() }
            : {}),
          ...(contactEmailChanged
            ? {
                emailVerificationStatus: null,
                emailVerificationCheckedAt: null,
                emailVerificationProvider: null,
                emailVerificationMethod: null,
                emailVerificationRiskFlags: null,
                emailVerificationSuggestedEmail: null,
              }
            : {}),
          firstName,
          lastName,
          ...(shouldWriteLegacyProfile && parsed.data.companyName !== undefined
            ? { companyName: optionalContactValue(parsed.data.companyName) }
            : {}),
          ...(parsed.data.linkedinUrl !== undefined
            ? { linkedinUrl: optionalContactValue(parsed.data.linkedinUrl) }
            : {}),
          ...(parsed.data.phoneNumber !== undefined
            ? { phoneNumber: optionalContactValue(parsed.data.phoneNumber) }
            : {}),
          ...contactEnrichmentPatch(parsed.data, shouldWriteLegacyProfile),
          ...(parsed.data.companyId !== undefined
            ? { companyId: nextCompanyId }
            : {}),
          ...companyProfilePatch,
          ...(parsed.data.subscribed !== undefined
            ? {
                subscribed: parsed.data.subscribed,
                emailStatus: parsed.data.subscribed
                  ? "subscribed"
                  : existing.emailStatus === "bounced"
                    ? "bounced"
                    : "unsubscribed",
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(contactsTable.id, params.data.contactId),
            eq(contactsTable.userId, userId),
          ),
        )
        .returning();
      if (!updated) return { kind: "not_found" as const };
      if (leadStatusChanged) {
        await tx.insert(contactLeadStatusUpdatesTable).values({
          userId,
          contactId: updated.id,
          previousStatus: existing.leadStatus,
          newStatus: updated.leadStatus,
          reason: leadStatusChangeReason,
          changedByUserId: lockedUser.id,
          changedByName:
            [lockedUser.firstName, lockedUser.lastName].filter(Boolean).join(" ") ||
            lockedUser.username,
        });
      }
      if (parsed.data.listIds !== undefined) {
        await tx
          .delete(contactListMembersTable)
          .where(
            and(
              eq(contactListMembersTable.userId, userId),
              eq(contactListMembersTable.contactId, updated.id),
            ),
          );
        if (parsed.data.listIds.length > 0) {
          await tx.insert(contactListMembersTable).values(
            parsed.data.listIds.map((listId) => ({
              userId,
              listId,
              contactId: updated.id,
            })),
          );
        }
      }
      const suppressed =
        parsed.data.subscribed === false
          ? await tx
              .update(emailCampaignRecipientsTable)
              .set({
                status: "suppressed",
                lastError: "Contact unsubscribed before delivery.",
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(emailCampaignRecipientsTable.userId, userId),
                  eq(emailCampaignRecipientsTable.contactId, updated.id),
                  eq(emailCampaignRecipientsTable.status, "queued"),
                ),
              )
              .returning({
                campaignId: emailCampaignRecipientsTable.campaignId,
              })
          : [];
      return {
        kind: "updated" as const,
        contact: updated,
        campaignIds: suppressed.map((recipient) => recipient.campaignId),
      };
    });
    if (updateResult.kind === "lead_status_reason_required") {
      res.status(400).json({
        error: "Enter a reason before changing this contact's lead status.",
        code: "LEAD_STATUS_CHANGE_REASON_REQUIRED",
      });
      return;
    }
    if (updateResult.kind === "bounced_email_unchanged") {
      res.status(400).json({
        error: "This address was reported as bounced. Enter a corrected email address before marking the contact subscribed.",
        code: "BOUNCED_EMAIL_UNCHANGED",
      });
      return;
    }
    if (updateResult.kind === "invalid_contact_field") {
      res.status(400).json({
        error: updateResult.issue.message,
        code: "INVALID_CONTACT_FIELD_VALUE",
        field: updateResult.issue.field,
      });
      return;
    }
    if (updateResult.kind === "company_not_found") {
      res.status(404).json({ error: "Company not found in this workspace.", code: "COMPANY_NOT_FOUND" });
      return;
    }
    if (updateResult.kind === "company_already_linked") {
      res.status(409).json({
        error: "This contact is already linked to another company. Unlink it before choosing a replacement.",
        code: "CONTACT_ALREADY_LINKED",
      });
      return;
    }
    if (updateResult.kind === "company_profile_conflict") {
      res.status(409).json({
        error: "This contact has company details that conflict with the selected company. Resolve the profile details before linking.",
        code: "COMPANY_PROFILE_CONFLICT",
      });
      return;
    }
    if (updateResult.kind === "company_domain_conflict") {
      res.status(409).json({
        error: "Another company already uses this domain.",
        code: "COMPANY_DOMAIN_EXISTS",
      });
      return;
    }
    if (updateResult.kind === "not_found") {
      res.status(404).json({ error: "Contact not found.", code: "CONTACT_NOT_FOUND" });
      return;
    }
    for (const campaignId of new Set(updateResult.campaignIds)) {
      await completeCampaignIfFinished(userId, campaignId);
    }
    res.json(
      UpdateContactResponse.parse(
        await getContactPayload(userId, updateResult.contact),
      ),
    );
  },
);

router.delete(
  "/contacts/:contactId",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = DeleteContactParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid contact identifier.", code: "INVALID_INPUT" });
      return;
    }
    const userId = req.authUser!.id;
    const [contact] = await db
      .select({ id: contactsTable.id })
      .from(contactsTable)
      .where(
        and(
          eq(contactsTable.id, params.data.contactId),
          eq(contactsTable.userId, userId),
        ),
      );
    if (!contact) {
      res.status(404).json({ error: "Contact not found.", code: "CONTACT_NOT_FOUND" });
      return;
    }
    const [linkedProspect] = await db.select({ id: prospectsTable.id })
      .from(prospectsTable)
      .where(and(
        eq(prospectsTable.userId, userId),
        eq(prospectsTable.contactId, contact.id),
      ))
      .limit(1);
    if (linkedProspect) {
      res.status(409).json({
        error: "This contact is linked to one or more prospects and cannot be deleted. Keep the contact to preserve its prospect history.",
        code: "CONTACT_HAS_PROSPECTS",
      });
      return;
    }
    let affectedCampaignIds: string[];
    try {
      affectedCampaignIds = await db.transaction(async (tx) => {
      const affected = await tx
        .update(emailCampaignRecipientsTable)
        .set({
          status: "suppressed",
          lastError: "The contact was deleted before this campaign could send.",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(emailCampaignRecipientsTable.userId, userId),
            eq(emailCampaignRecipientsTable.contactId, contact.id),
            eq(emailCampaignRecipientsTable.status, "queued"),
          ),
        )
        .returning({ campaignId: emailCampaignRecipientsTable.campaignId });
      await tx
        .delete(contactsTable)
        .where(
          and(
            eq(contactsTable.id, contact.id),
            eq(contactsTable.userId, userId),
          ),
        );
      return affected.map((recipient) => recipient.campaignId);
      });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "23503") {
        res.status(409).json({
          error: "This contact is linked to one or more prospects and cannot be deleted. Keep the contact to preserve its prospect history.",
          code: "CONTACT_HAS_PROSPECTS",
        });
        return;
      }
      throw error;
    }
    for (const campaignId of new Set(affectedCampaignIds)) {
      await completeCampaignIfFinished(userId, campaignId);
    }
    res.status(204).json(DeleteContactResponse.parse(undefined));
  },
);

router.get("/contact-lists", requireUserRole, async (req, res): Promise<void> => {
  const lists = await contactListPayloads(req.authUser!.id);
  res.json(ListContactListsResponse.parse(lists));
});

router.post("/contact-lists", requireUserRole, async (req, res): Promise<void> => {
  const parsed = CreateContactListBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a valid contact list name.", code: "INVALID_INPUT" });
    return;
  }
  const [list] = await db
    .insert(contactListsTable)
    .values({
      userId: req.authUser!.id,
      name: parsed.data.name.trim(),
    })
    .onConflictDoNothing({
      target: [contactListsTable.userId, contactListsTable.name],
    })
    .returning();
  if (!list) {
    res.status(409).json({
      error: "A contact list with this name already exists.",
      code: "CONTACT_LIST_EXISTS",
    });
    return;
  }
  res.status(201).json(
    CreateContactListResponse.parse({ ...list, contactCount: 0 }),
  );
});

router.patch(
  "/contact-lists/:listId",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = UpdateContactListParams.safeParse(req.params);
    const parsed = UpdateContactListBody.safeParse(req.body);
    if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
      res.status(400).json({ error: "Enter valid contact list changes.", code: "INVALID_INPUT" });
      return;
    }
    const userId = req.authUser!.id;
    if (parsed.data.name) {
      const [duplicate] = await db
        .select({ id: contactListsTable.id })
        .from(contactListsTable)
        .where(
          and(
            eq(contactListsTable.userId, userId),
            eq(contactListsTable.name, parsed.data.name.trim()),
            ne(contactListsTable.id, params.data.listId),
          ),
        )
        .limit(1);
      if (duplicate) {
        res.status(409).json({
          error: "A contact list with this name already exists.",
          code: "CONTACT_LIST_EXISTS",
        });
        return;
      }
    }
    const [updated] = await db
      .update(contactListsTable)
      .set({
        ...(parsed.data.name ? { name: parsed.data.name.trim() } : {}),
        ...(parsed.data.active !== undefined
          ? { active: parsed.data.active }
          : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(contactListsTable.id, params.data.listId),
          eq(contactListsTable.userId, userId),
        ),
      )
      .returning();
    if (!updated) {
      res.status(404).json({
        error: "Contact list not found.",
        code: "CONTACT_LIST_NOT_FOUND",
      });
      return;
    }
    const [members] = await db
      .select({ value: count() })
      .from(contactListMembersTable)
      .where(
        and(
          eq(contactListMembersTable.userId, userId),
          eq(contactListMembersTable.listId, updated.id),
        ),
      );
    res.json(
      UpdateContactListResponse.parse({
        ...updated,
        contactCount: members?.value ?? 0,
      }),
    );
  },
);

router.delete(
  "/contact-lists/:listId",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = DeleteContactListParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid contact list identifier.", code: "INVALID_INPUT" });
      return;
    }
    const [deleted] = await db
      .delete(contactListsTable)
      .where(
        and(
          eq(contactListsTable.id, params.data.listId),
          eq(contactListsTable.userId, req.authUser!.id),
        ),
      )
      .returning({ id: contactListsTable.id });
    if (!deleted) {
      res.status(404).json({
        error: "Contact list not found.",
        code: "CONTACT_LIST_NOT_FOUND",
      });
      return;
    }
    res.status(204).json(DeleteContactListResponse.parse(undefined));
  },
);

router.get("/contact-segments", requireUserRole, async (req, res): Promise<void> => {
  const segments = await db
    .select({
      id: contactSegmentsTable.id,
      name: contactSegmentsTable.name,
      filters: contactSegmentsTable.filters,
      createdAt: contactSegmentsTable.createdAt,
      updatedAt: contactSegmentsTable.updatedAt,
    })
    .from(contactSegmentsTable)
    .where(eq(contactSegmentsTable.userId, req.authUser!.id))
    .orderBy(desc(contactSegmentsTable.createdAt));
  res.json(ListContactSegmentsResponse.parse(segments));
});

router.post("/contact-segments", requireUserRole, async (req, res): Promise<void> => {
  const parsed = CreateContactSegmentBody.safeParse(req.body);
  if (!parsed.success || !parsed.data.name.trim()) {
    res.status(400).json({
      error: "Enter a valid name and contact filter combination.",
      code: "INVALID_INPUT",
    });
    return;
  }
  const userId = req.authUser!.id;
  const name = parsed.data.name.trim();
  const [duplicate] = await db
    .select({ id: contactSegmentsTable.id })
    .from(contactSegmentsTable)
    .where(
      and(
        eq(contactSegmentsTable.userId, userId),
        eq(contactSegmentsTable.name, name),
      ),
    )
    .limit(1);
  if (duplicate) {
    res.status(409).json({
      error: "A saved segment with this name already exists.",
      code: "CONTACT_SEGMENT_EXISTS",
    });
    return;
  }
  const [segment] = await db
    .insert(contactSegmentsTable)
    .values({
      userId,
      name,
      filters: parsed.data.filters,
    })
    .onConflictDoNothing({
      target: [contactSegmentsTable.userId, contactSegmentsTable.name],
    })
    .returning({
      id: contactSegmentsTable.id,
      name: contactSegmentsTable.name,
      filters: contactSegmentsTable.filters,
      createdAt: contactSegmentsTable.createdAt,
      updatedAt: contactSegmentsTable.updatedAt,
    });
  if (!segment) {
    res.status(409).json({
      error: "A saved segment with this name already exists.",
      code: "CONTACT_SEGMENT_EXISTS",
    });
    return;
  }
  res.status(201).json(CreateContactSegmentResponse.parse(segment));
});

router.patch(
  "/contact-segments/:segmentId",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = UpdateContactSegmentParams.safeParse(req.params);
    const parsed = UpdateContactSegmentBody.safeParse(req.body);
    if (!params.success || !parsed.success || !parsed.data.name.trim()) {
      res.status(400).json({
        error: "Enter a valid saved segment name.",
        code: "INVALID_INPUT",
      });
      return;
    }
    const userId = req.authUser!.id;
    const [duplicate] = await db
      .select({ id: contactSegmentsTable.id })
      .from(contactSegmentsTable)
      .where(
        and(
          eq(contactSegmentsTable.userId, userId),
          eq(contactSegmentsTable.name, parsed.data.name.trim()),
          ne(contactSegmentsTable.id, params.data.segmentId),
        ),
      )
      .limit(1);
    if (duplicate) {
      res.status(409).json({
        error: "A saved segment with this name already exists.",
        code: "CONTACT_SEGMENT_EXISTS",
      });
      return;
    }
    const [segment] = await db
      .update(contactSegmentsTable)
      .set({ name: parsed.data.name.trim(), updatedAt: new Date() })
      .where(
        and(
          eq(contactSegmentsTable.id, params.data.segmentId),
          eq(contactSegmentsTable.userId, userId),
        ),
      )
      .returning({
        id: contactSegmentsTable.id,
        name: contactSegmentsTable.name,
        filters: contactSegmentsTable.filters,
        createdAt: contactSegmentsTable.createdAt,
        updatedAt: contactSegmentsTable.updatedAt,
      });
    if (!segment) {
      res.status(404).json({
        error: "Saved contact segment not found.",
        code: "CONTACT_SEGMENT_NOT_FOUND",
      });
      return;
    }
    res.json(UpdateContactSegmentResponse.parse(segment));
  },
);

router.delete(
  "/contact-segments/:segmentId",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = DeleteContactSegmentParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        error: "Invalid saved contact segment identifier.",
        code: "INVALID_INPUT",
      });
      return;
    }
    const [deleted] = await db
      .delete(contactSegmentsTable)
      .where(
        and(
          eq(contactSegmentsTable.id, params.data.segmentId),
          eq(contactSegmentsTable.userId, req.authUser!.id),
        ),
      )
      .returning({ id: contactSegmentsTable.id });
    if (!deleted) {
      res.status(404).json({
        error: "Saved contact segment not found.",
        code: "CONTACT_SEGMENT_NOT_FOUND",
      });
      return;
    }
    res.status(204).json(DeleteContactSegmentResponse.parse(undefined));
  },
);

router.get(
  "/campaigns/variant-limits",
  requireUserRole,
  async (_req, res): Promise<void> => {
    const settings = await getPlatformSettings();
    res.json(
      campaignVariantLimits(settings),
    );
  },
);

router.post("/public/unsubscribe", async (req, res): Promise<void> => {
  const token = typeof req.query.token === "string" ? req.query.token : "";
  if (
    !token ||
    (req.is("application/x-www-form-urlencoded") &&
      req.body?.["List-Unsubscribe"] !== "One-Click")
  ) {
    res.status(400).json({
      error: "This unsubscribe request is invalid.",
      code: "INVALID_UNSUBSCRIBE_REQUEST",
    });
    return;
  }
  try {
    await applyCampaignUnsubscribeToken(token);
    res.json(ApplyCampaignUnsubscribeResponse.parse({ unsubscribed: true }));
  } catch (error) {
    if (error instanceof InvalidUnsubscribeTokenError) {
      res.status(400).json({
        error: error.message,
        code: "INVALID_UNSUBSCRIBE_REQUEST",
      });
      return;
    }
    throw error;
  }
});

async function createCampaignDateRangeReport(
  userId: string,
  period: CampaignReportPeriod,
  startDate: string | undefined,
  endDate: string | undefined,
  requestedTimeZone: string,
): Promise<CampaignDateRangeReportData> {
  const range = resolveCampaignDateRange(
    period,
    startDate,
    endDate,
    requestedTimeZone,
  );
  const campaigns = await db
    .select({
      id: emailCampaignsTable.id,
      name: emailCampaignsTable.name,
      parentCampaignId: emailCampaignsTable.parentCampaignId,
      status: emailCampaignsTable.status,
      pausedAt: emailCampaignsTable.pausedAt,
      createdAt: emailCampaignsTable.createdAt,
      scheduledAt: emailCampaignsTable.scheduledAt,
      completedAt: emailCampaignsTable.completedAt,
    })
    .from(emailCampaignsTable)
    .where(
      and(
        eq(emailCampaignsTable.userId, userId),
        sql`${emailCampaignsTable.createdAt} >= (${range.startDate}::date::timestamp AT TIME ZONE ${range.timeZone})`,
        sql`${emailCampaignsTable.createdAt} < ((${range.endDate}::date + interval '1 day')::timestamp AT TIME ZONE ${range.timeZone})`,
      ),
    )
    .orderBy(desc(emailCampaignsTable.createdAt), desc(emailCampaignsTable.id));

  const metricsByCampaign = new Map(
    campaigns.map((campaign) => [
      campaign.id,
      {
        recipients: 0,
        queued: 0,
        accepted: 0,
        rejectedOrFailed: 0,
        suppressed: 0,
        unknown: 0,
      },
    ]),
  );
  if (campaigns.length) {
    const recipientGroups = await db
      .select({
        campaignId: emailCampaignRecipientsTable.campaignId,
        status: emailCampaignRecipientsTable.status,
        reportOutcome: emailCampaignRecipientsTable.reportOutcome,
        value: count(),
      })
      .from(emailCampaignRecipientsTable)
      .where(
        and(
          eq(emailCampaignRecipientsTable.userId, userId),
          inArray(
            emailCampaignRecipientsTable.campaignId,
            campaigns.map((campaign) => campaign.id),
          ),
        ),
      )
      .groupBy(
        emailCampaignRecipientsTable.campaignId,
        emailCampaignRecipientsTable.status,
        emailCampaignRecipientsTable.reportOutcome,
      );
    for (const group of recipientGroups) {
      const metrics = metricsByCampaign.get(group.campaignId);
      if (!metrics) continue;
      const value = Number(group.value);
      metrics.recipients += value;
      if (group.status === "queued" || group.status === "sending") metrics.queued += value;
      if (group.status === "delivered") metrics.accepted += value;
      if (
        group.status === "bounced" ||
        group.reportOutcome === "bounced" ||
        group.reportOutcome === "failed"
      ) metrics.rejectedOrFailed += value;
      if (group.status === "suppressed") metrics.suppressed += value;
      if (group.status === "unknown") metrics.unknown += value;
    }
  }

  const campaignReports = campaigns.map((campaign) => ({
    id: campaign.id,
    name: campaign.name,
    campaignType: campaign.parentCampaignId ? "follow_up" as const : "primary" as const,
    status: campaign.status,
    paused: Boolean(campaign.pausedAt),
    createdAt: campaign.createdAt,
    scheduledAt: campaign.scheduledAt,
    completedAt: campaign.completedAt,
    ...(metricsByCampaign.get(campaign.id) ?? {
      recipients: 0,
      queued: 0,
      accepted: 0,
      rejectedOrFailed: 0,
      suppressed: 0,
      unknown: 0,
    }),
  }));
  const summary = campaignReports.reduce(
    (total, campaign) => {
      total.campaignCount += 1;
      if (campaign.status === "draft") total.draftCount += 1;
      if (campaign.status === "queued") total.queuedCount += 1;
      if (campaign.status === "sending") total.sendingCount += 1;
      if (campaign.status === "completed") total.completedCount += 1;
      if (campaign.paused) total.pausedCount += 1;
      total.totalRecipients += campaign.recipients;
      total.queuedRecipients += campaign.queued;
      total.smtpAccepted += campaign.accepted;
      total.rejectedOrFailed += campaign.rejectedOrFailed;
      total.suppressed += campaign.suppressed;
      total.unknown += campaign.unknown;
      return total;
    },
    {
      campaignCount: 0,
      draftCount: 0,
      queuedCount: 0,
      sendingCount: 0,
      completedCount: 0,
      pausedCount: 0,
      totalRecipients: 0,
      queuedRecipients: 0,
      smtpAccepted: 0,
      rejectedOrFailed: 0,
      suppressed: 0,
      unknown: 0,
    },
  );
  return {
    period: range.period,
    periodLabel: range.periodLabel,
    startDate: range.startDate,
    endDate: range.endDate,
    timeZone: range.timeZone,
    generatedAt: new Date(),
    summary,
    campaigns: campaignReports,
  };
}

function sendCampaignDateRangeError(res: any, error: unknown): boolean {
  if (!(error instanceof CampaignDateRangeError)) return false;
  res.status(400).json({ error: error.message, code: "INVALID_DATE_RANGE" });
  return true;
}

function dateOnlyQueryDate(value: unknown): Date | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? date
    : null;
}

function bodyDateOnly(value: Date | undefined): string | undefined {
  return value?.toISOString().slice(0, 10);
}

function hasInvalidCustomDateStrings(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const input = body as Record<string, unknown>;
  if (input.period !== "custom") return false;
  return dateOnlyQueryDate(input.startDate) === null || dateOnlyQueryDate(input.endDate) === null;
}

const campaignReportPdfMime = "application/pdf";
const campaignReportXlsxMime =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

router.get(
  "/campaigns/date-range-report",
  requireUserRole,
  async (req, res): Promise<void> => {
    const startDate = dateOnlyQueryDate(req.query.startDate);
    const endDate = dateOnlyQueryDate(req.query.endDate);
    const parsed = GetCampaignDateRangeReportQueryParams.safeParse({
      ...req.query,
      ...(startDate instanceof Date ? { startDate } : {}),
      ...(endDate instanceof Date ? { endDate } : {}),
    });
    if (!parsed.success || startDate === null || endDate === null) {
      res.status(400).json({
        error: "Choose a valid campaign report period.",
        code: "INVALID_DATE_RANGE",
      });
      return;
    }
    try {
      const report = await createCampaignDateRangeReport(
        req.authUser!.id,
        parsed.data.period as CampaignReportPeriod,
        bodyDateOnly(parsed.data.startDate),
        bodyDateOnly(parsed.data.endDate),
        req.authUser!.timezone,
      );
      res.json(GetCampaignDateRangeReportResponse.parse(report));
    } catch (error) {
      if (!sendCampaignDateRangeError(res, error)) throw error;
    }
  },
);

router.post(
  "/campaigns/date-range-report/export/pdf",
  requireUserRole,
  async (req, res): Promise<void> => {
    const parsed = ExportCampaignDateRangeReportPdfBody.safeParse(req.body);
    if (!parsed.success || hasInvalidCustomDateStrings(req.body)) {
      res.status(400).json({ error: "Enter a valid campaign report period.", code: "INVALID_DATE_RANGE" });
      return;
    }
    try {
      const report = await createCampaignDateRangeReport(
        req.authUser!.id,
        parsed.data.period as CampaignReportPeriod,
        bodyDateOnly(parsed.data.startDate),
        bodyDateOnly(parsed.data.endDate),
        req.authUser!.timezone,
      );
      const output = await buildCampaignDateRangeReportPdf(report);
      res.setHeader("Content-Type", campaignReportPdfMime);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="campaign-report-${report.startDate}-to-${report.endDate}.pdf"`,
      );
      res.status(200).send(output);
    } catch (error) {
      if (!sendCampaignDateRangeError(res, error)) throw error;
    }
  },
);

router.post(
  "/campaigns/date-range-report/export/xlsx",
  requireUserRole,
  async (req, res): Promise<void> => {
    const parsed = ExportCampaignDateRangeReportXlsxBody.safeParse(req.body);
    if (!parsed.success || hasInvalidCustomDateStrings(req.body)) {
      res.status(400).json({ error: "Enter a valid campaign report period.", code: "INVALID_DATE_RANGE" });
      return;
    }
    try {
      const report = await createCampaignDateRangeReport(
        req.authUser!.id,
        parsed.data.period as CampaignReportPeriod,
        bodyDateOnly(parsed.data.startDate),
        bodyDateOnly(parsed.data.endDate),
        req.authUser!.timezone,
      );
      const output = await buildCampaignDateRangeReportXlsx(report);
      res.setHeader("Content-Type", campaignReportXlsxMime);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="campaign-report-${report.startDate}-to-${report.endDate}.xlsx"`,
      );
      res.status(200).send(output);
    } catch (error) {
      if (!sendCampaignDateRangeError(res, error)) throw error;
    }
  },
);

router.get("/campaigns", requireUserRole, async (req, res): Promise<void> => {
  res.json(ListCampaignsResponse.parse(await campaignPayloads(req.authUser!.id)));
});

router.get(
  "/campaigns/history",
  requireUserRole,
  async (req, res): Promise<void> => {
    const parsed = GetCampaignHistoryQueryParams.safeParse(req.query);
    if (!parsed.success || (parsed.data.listId && !isContactFilterUuid(parsed.data.listId))) {
      res.status(400).json({
        error: "Enter valid campaign history filters.",
        code: "INVALID_INPUT",
      });
      return;
    }

    const params = parsed.data;
    const userId = req.authUser!.id;
    const now = new Date();
    const conditions = [eq(emailCampaignsTable.userId, userId)];
    if (params.search?.trim()) {
      const search = `%${params.search.trim().replace(/[\\%_]/g, "\\$&")}%`;
      const matchingSenderAccounts = await db
        .select({ id: tenantSendingConfigurationTable.id })
        .from(tenantSendingConfigurationTable)
        .where(
          and(
            eq(tenantSendingConfigurationTable.userId, userId),
            ilike(tenantSendingConfigurationTable.fromEmail, search),
          ),
        );
      const searchConditions = [
        ilike(emailCampaignsTable.name, search),
        ilike(emailCampaignsTable.objective, search),
        ilike(emailCampaignsTable.subject, search),
        ilike(emailCampaignsTable.senderEmail, search),
      ];
      if (matchingSenderAccounts.length) {
        searchConditions.push(
          inArray(
            emailCampaignsTable.senderAccountId,
            matchingSenderAccounts.map((account) => account.id),
          ),
        );
      }
      conditions.push(
        or(...searchConditions)!,
      );
    }
    if (params.campaignType === "primary") {
      conditions.push(isNull(emailCampaignsTable.parentCampaignId));
    } else if (params.campaignType === "follow_up") {
      conditions.push(sql`${emailCampaignsTable.parentCampaignId} is not null`);
    }
    if (params.listId) {
      conditions.push(
        or(
          eq(emailCampaignsTable.listId, params.listId),
          sql`${emailCampaignsTable.listIds} @> ARRAY[${params.listId}::uuid]`,
        )!,
      );
    }
    if (params.createdWithinDays) {
      conditions.push(
        gte(
          emailCampaignsTable.createdAt,
          new Date(now.getTime() - params.createdWithinDays * 24 * 60 * 60 * 1000),
        ),
      );
    }
    switch (params.status) {
      case "draft":
        conditions.push(eq(emailCampaignsTable.status, "draft"));
        break;
      case "scheduled":
        conditions.push(
          and(
            eq(emailCampaignsTable.status, "queued"),
            gt(emailCampaignsTable.scheduledAt, now),
          )!,
        );
        break;
      case "paused":
        conditions.push(sql`${emailCampaignsTable.pausedAt} is not null`);
        break;
      case "queued":
        conditions.push(
          and(
            eq(emailCampaignsTable.status, "queued"),
            isNull(emailCampaignsTable.pausedAt),
            or(
              isNull(emailCampaignsTable.scheduledAt),
              lte(emailCampaignsTable.scheduledAt, now),
            ),
          )!,
        );
        break;
      case "sending":
      case "completed":
        conditions.push(eq(emailCampaignsTable.status, params.status));
        break;
    }

    const where = and(...conditions);
    const page = params.page;
    const pageSize = params.pageSize;
    const [
      totalResult,
      pageCampaigns,
      statusCounts,
      deliverySummary,
      activeCampaignRows,
    ] =
      await Promise.all([
        db.select({ total: count() }).from(emailCampaignsTable).where(where),
        db
          .select()
          .from(emailCampaignsTable)
          .where(where)
          .orderBy(desc(emailCampaignsTable.createdAt), desc(emailCampaignsTable.id))
          .limit(pageSize)
          .offset((page - 1) * pageSize),
        db
          .select({
            status: emailCampaignsTable.status,
            count: count(),
          })
          .from(emailCampaignsTable)
          .where(eq(emailCampaignsTable.userId, userId))
          .groupBy(emailCampaignsTable.status),
        db
          .select({
            status: emailCampaignRecipientsTable.status,
            reportOutcome: emailCampaignRecipientsTable.reportOutcome,
            count: count(),
          })
          .from(emailCampaignRecipientsTable)
          .where(eq(emailCampaignRecipientsTable.userId, userId))
          .groupBy(
            emailCampaignRecipientsTable.status,
            emailCampaignRecipientsTable.reportOutcome,
          ),
        db
          .select()
          .from(emailCampaignsTable)
          .where(
            and(
              eq(emailCampaignsTable.userId, userId),
              or(
                eq(emailCampaignsTable.status, "queued"),
                eq(emailCampaignsTable.status, "sending"),
              ),
            ),
          ),
      ]);

    const includedCampaigns = new Map(
      pageCampaigns.map((campaign) => [campaign.id, campaign]),
    );
    const contextCampaignIds = new Set<string>();
    let pendingParentIds = [
      ...new Set(
        pageCampaigns
          .map((campaign) => campaign.parentCampaignId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    while (pendingParentIds.length) {
      const missingParentIds = pendingParentIds.filter(
        (id) => !includedCampaigns.has(id),
      );
      if (!missingParentIds.length) break;
      const parents = await db
        .select()
        .from(emailCampaignsTable)
        .where(
          and(
            eq(emailCampaignsTable.userId, userId),
            inArray(emailCampaignsTable.id, missingParentIds),
          ),
        );
      for (const parent of parents) {
        includedCampaigns.set(parent.id, parent);
        contextCampaignIds.add(parent.id);
      }
      pendingParentIds = parents
        .map((campaign) => campaign.parentCampaignId)
        .filter((id): id is string => Boolean(id));
    }

    const visibleCampaignIds = new Set(includedCampaigns.keys());
    const activeCampaignIds = new Set(
      activeCampaignRows.map((campaign) => campaign.id),
    );
    const campaignSummaries = await campaignPayloads(
      userId,
      [
        ...new Map(
          [...includedCampaigns.values(), ...activeCampaignRows].map((campaign) => [
            campaign.id,
            campaign,
          ]),
        ).values(),
      ],
    );
    const campaignSummaryById = new Map(
      campaignSummaries.map((campaign) => [campaign.id, campaign]),
    );
    const activeCampaignFinishSeconds = activeCampaignRows.reduce(
      (latest, campaign) =>
        Math.max(
          latest,
          campaignSummaryById.get(campaign.id)?.estimatedDurationSeconds ?? 0,
        ),
      0,
    );
    const summaryCampaignCount = statusCounts.reduce(
      (sum, row) => sum + row.count,
      0,
    );
    res.json(
      GetCampaignHistoryResponse.parse({
        campaigns: campaignSummaries.filter((campaign) =>
          visibleCampaignIds.has(campaign.id),
        ),
        contextCampaignIds: [...contextCampaignIds],
        total: totalResult[0]?.total ?? 0,
        page,
        pageSize,
        summary: {
          campaignCount: summaryCampaignCount,
          draftCount:
            statusCounts.find((row) => row.status === "draft")?.count ?? 0,
          nonDraftCount:
            summaryCampaignCount -
            (statusCounts.find((row) => row.status === "draft")?.count ?? 0),
          delivered: deliverySummary
            .filter((row) => row.status === "delivered")
            .reduce((sum, row) => sum + row.count, 0),
          bounced: deliverySummary
            .filter(
              (row) =>
                row.status === "bounced" ||
                row.reportOutcome === "bounced" ||
                row.reportOutcome === "failed",
            )
            .reduce((sum, row) => sum + row.count, 0),
          suppressed: deliverySummary
            .filter((row) => row.status === "suppressed")
            .reduce((sum, row) => sum + row.count, 0),
          activeCampaignCount: activeCampaignRows.length,
          activeCampaignFinishAt:
            activeCampaignRows.length > 0
              ? new Date(
                  now.getTime() + activeCampaignFinishSeconds * 1000,
                ).toISOString()
              : null,
        },
      }),
    );
  },
);

router.patch(
  "/campaigns/:campaignId/pause",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = GetCampaignDashboardParams.safeParse(req.params);
    const body = SetCampaignPausedBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid campaign pause request.", code: "INVALID_INPUT" });
      return;
    }
    const result = await db.transaction(async (tx) => {
      const [campaign] = await tx
        .select({
          id: emailCampaignsTable.id,
          status: emailCampaignsTable.status,
          pausedAt: emailCampaignsTable.pausedAt,
          resumeAt: emailCampaignsTable.resumeAt,
        })
        .from(emailCampaignsTable)
        .where(
          and(
            eq(emailCampaignsTable.id, params.data.campaignId),
            eq(emailCampaignsTable.userId, req.authUser!.id),
          ),
        )
        .for("update");
      if (!campaign) return { kind: "not_found" as const };
      if (campaign.status !== "queued" && campaign.status !== "sending") {
        return { kind: "not_active" as const };
      }
      const now = new Date();
      const requestedResumeAt =
        body.data.resumeAt === undefined
          ? campaign.resumeAt
          : body.data.resumeAt;
      if (
        body.data.paused &&
        requestedResumeAt &&
        requestedResumeAt.getTime() <= now.getTime()
      ) {
        return { kind: "invalid_resume_time" as const };
      }
      const pausedAt = body.data.paused
        ? campaign.pausedAt ?? now
        : null;
      const resumeAt = body.data.paused ? requestedResumeAt ?? null : null;
      const [updated] = await tx
        .update(emailCampaignsTable)
        .set({ pausedAt, resumeAt, updatedAt: now })
        .where(eq(emailCampaignsTable.id, campaign.id))
        .returning({
          pausedAt: emailCampaignsTable.pausedAt,
          resumeAt: emailCampaignsTable.resumeAt,
        });
      return {
        kind: "ok" as const,
        pausedAt: updated.pausedAt,
        resumeAt: updated.resumeAt,
      };
    });
    if (result.kind === "not_found") {
      res.status(404).json({ error: "Campaign not found.", code: "CAMPAIGN_NOT_FOUND" });
      return;
    }
    if (result.kind === "not_active") {
      res.status(409).json({ error: "Only queued or sending campaigns can be paused.", code: "CAMPAIGN_NOT_ACTIVE" });
      return;
    }
    if (result.kind === "invalid_resume_time") {
      res.status(400).json({ error: "The scheduled resume time must be in the future.", code: "INVALID_RESUME_TIME" });
      return;
    }
    res.json(SetCampaignPausedResponse.parse({
      campaignId: params.data.campaignId,
      paused: result.pausedAt !== null,
      pausedAt: result.pausedAt,
      resumeAt: result.resumeAt,
    }));
  },
);

router.post(
  "/campaigns/:campaignId/retry-unknown",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = RetryUnknownCampaignDeliveriesParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid campaign identifier.", code: "INVALID_INPUT" });
      return;
    }
    const userId = req.authUser!.id;
    const outcome = await db.transaction(async (tx) => {
      await tx
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .for("update");
      const [campaign] = await tx
        .select({
          id: emailCampaignsTable.id,
          status: emailCampaignsTable.status,
        })
        .from(emailCampaignsTable)
        .where(and(
          eq(emailCampaignsTable.id, params.data.campaignId),
          eq(emailCampaignsTable.userId, userId),
        ))
        .for("update");
      if (!campaign) return { kind: "not_found" as const };
      if (!["queued", "sending", "completed"].includes(campaign.status)) {
        return { kind: "not_retryable" as const };
      }
      const now = new Date();
      const requeued = await tx
        .update(emailCampaignRecipientsTable)
        .set({
          status: "queued",
          nextAttemptAt: now,
          lastError: null,
          rateLimitDeferredAt: null,
          updatedAt: now,
        })
        .where(and(
          eq(emailCampaignRecipientsTable.userId, userId),
          eq(emailCampaignRecipientsTable.campaignId, campaign.id),
          eq(emailCampaignRecipientsTable.status, "unknown"),
        ))
        .returning({ id: emailCampaignRecipientsTable.id });
      if (requeued.length === 0) return { kind: "empty" as const };
      const campaignUpdate =
        campaign.status === "completed"
          ? { status: "queued" as const, completedAt: null, updatedAt: now }
          : { updatedAt: now };
      await tx
        .update(emailCampaignsTable)
        .set(campaignUpdate)
        .where(and(
          eq(emailCampaignsTable.id, campaign.id),
          eq(emailCampaignsTable.userId, userId),
        ));
      return { kind: "ok" as const, requeued: requeued.length };
    });
    if (outcome.kind === "not_found") {
      res.status(404).json({ error: "Campaign not found.", code: "CAMPAIGN_NOT_FOUND" });
      return;
    }
    if (outcome.kind === "not_retryable") {
      res.status(409).json({ error: "This campaign cannot retry unresolved recipients.", code: "CAMPAIGN_NOT_RETRYABLE" });
      return;
    }
    if (outcome.kind === "empty") {
      res.status(409).json({ error: "There are no unresolved recipients to retry.", code: "NO_UNKNOWN_RECIPIENTS" });
      return;
    }
    res.json(RetryUnknownCampaignDeliveriesResponse.parse({
      campaignId: params.data.campaignId,
      requeued: outcome.requeued,
    }));
  },
);

router.post(
  "/campaigns/:campaignId/cancel",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = CancelPausedCampaignParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid campaign identifier.", code: "INVALID_INPUT" });
      return;
    }
    const userId = req.authUser!.id;
    const outcome = await db.transaction(async (tx) => {
      await tx
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .for("update");
      const [campaign] = await tx
        .select({
          id: emailCampaignsTable.id,
          status: emailCampaignsTable.status,
          pausedAt: emailCampaignsTable.pausedAt,
        })
        .from(emailCampaignsTable)
        .where(and(
          eq(emailCampaignsTable.id, params.data.campaignId),
          eq(emailCampaignsTable.userId, userId),
        ))
        .for("update");
      if (!campaign) return { kind: "not_found" as const };
      if ((campaign.status !== "queued" && campaign.status !== "sending") || !campaign.pausedAt) {
        return { kind: "not_paused" as const };
      }

      const recipients = await tx
        .select({ status: emailCampaignRecipientsTable.status })
        .from(emailCampaignRecipientsTable)
        .where(and(
          eq(emailCampaignRecipientsTable.userId, userId),
          eq(emailCampaignRecipientsTable.campaignId, campaign.id),
          inArray(emailCampaignRecipientsTable.status, ["queued", "sending"]),
        ));
      const stoppedRecipients = recipients.filter((recipient) => recipient.status === "queued").length;
      const inFlightRecipients = recipients.filter((recipient) => recipient.status === "sending").length;
      const now = new Date();
      await tx
        .update(emailCampaignRecipientsTable)
        .set({
          status: "suppressed",
          lastError: "Campaign cancelled by the user before this message was sent.",
          updatedAt: now,
        })
        .where(and(
          eq(emailCampaignRecipientsTable.userId, userId),
          eq(emailCampaignRecipientsTable.campaignId, campaign.id),
          eq(emailCampaignRecipientsTable.status, "queued"),
        ));
      const [updated] = await tx
        .update(emailCampaignsTable)
        .set({
          status: "completed",
          pausedAt: null,
          resumeAt: null,
          scheduledAt: null,
          completedAt: now,
          updatedAt: now,
        })
        .where(and(
          eq(emailCampaignsTable.id, campaign.id),
          eq(emailCampaignsTable.userId, userId),
          inArray(emailCampaignsTable.status, ["queued", "sending"]),
          isNotNull(emailCampaignsTable.pausedAt),
        ))
        .returning({ completedAt: emailCampaignsTable.completedAt });
      if (!updated) return { kind: "not_paused" as const };
      return {
        kind: "ok" as const,
        stoppedRecipients,
        inFlightRecipients,
        completedAt: updated.completedAt ?? now,
      };
    });

    if (outcome.kind === "not_found") {
      res.status(404).json({ error: "Campaign not found.", code: "CAMPAIGN_NOT_FOUND" });
      return;
    }
    if (outcome.kind === "not_paused") {
      res.status(409).json({ error: "Only a paused, active campaign can be cancelled.", code: "CAMPAIGN_NOT_PAUSED" });
      return;
    }
    res.json(CancelPausedCampaignResponse.parse({
      campaignId: params.data.campaignId,
      status: "completed",
      stoppedRecipients: outcome.stoppedRecipients,
      inFlightRecipients: outcome.inFlightRecipients,
      completedAt: outcome.completedAt,
    }));
  },
);

router.patch(
  "/campaigns/:campaignId/reschedule",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = RescheduleCampaignParams.safeParse(req.params);
    const body = RescheduleCampaignBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Choose a valid campaign start date and time.", code: "INVALID_INPUT" });
      return;
    }

    const userId = req.authUser!.id;
    const scheduledAt = body.data.scheduledAt;
    const outcome = await db.transaction(async (tx) => {
      await tx
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .for("update");
      const [campaign] = await tx
        .select()
        .from(emailCampaignsTable)
        .where(and(
          eq(emailCampaignsTable.id, params.data.campaignId),
          eq(emailCampaignsTable.userId, userId),
        ))
        .for("update");
      if (!campaign) return { kind: "not_found" as const };
      const now = new Date();
      if (campaign.status !== "queued" || !campaign.scheduledAt || campaign.scheduledAt <= now || campaign.pausedAt) {
        return { kind: "not_reschedulable" as const };
      }
      if (scheduledAt <= now) return { kind: "invalid_time" as const };

      const activeCampaigns = await tx
        .select({
          id: emailCampaignsTable.id,
          name: emailCampaignsTable.name,
          scheduledAt: emailCampaignsTable.scheduledAt,
          pausedAt: emailCampaignsTable.pausedAt,
        })
        .from(emailCampaignsTable)
        .where(and(
          eq(emailCampaignsTable.userId, userId),
          inArray(emailCampaignsTable.status, ["queued", "sending"]),
          ne(emailCampaignsTable.id, campaign.id),
        ))
        .for("update");
      const runningTimeConflict = activeCampaigns.find((active) =>
        !active.pausedAt &&
        active.scheduledAt?.getTime() === scheduledAt.getTime()
      );
      if (runningTimeConflict) return { kind: "running_time_conflict" as const };

      const pausedConflicts = activeCampaigns.filter((active) =>
        active.pausedAt &&
        active.scheduledAt?.getTime() === scheduledAt.getTime()
      );
      if (pausedConflicts.length && !body.data.confirmPausedConflicts) {
        return { kind: "paused_conflict" as const, campaigns: pausedConflicts };
      }

      if (pausedConflicts.length) {
        const pausedIds = pausedConflicts.map((item) => item.id);
        await tx
          .update(emailCampaignsTable)
          .set({ scheduledAt: null, resumeAt: null, updatedAt: now })
          .where(and(
            eq(emailCampaignsTable.userId, userId),
            inArray(emailCampaignsTable.id, pausedIds),
          ));
        await tx
          .update(emailCampaignRecipientsTable)
          .set({ nextAttemptAt: now })
          .where(and(
            eq(emailCampaignRecipientsTable.userId, userId),
            inArray(emailCampaignRecipientsTable.campaignId, pausedIds),
            eq(emailCampaignRecipientsTable.status, "queued"),
          ));
      }

      await tx
        .update(emailCampaignsTable)
        .set({ scheduledAt, updatedAt: now })
        .where(and(
          eq(emailCampaignsTable.id, campaign.id),
          eq(emailCampaignsTable.userId, userId),
        ));
      await tx
        .update(emailCampaignRecipientsTable)
        .set({ nextAttemptAt: scheduledAt })
        .where(and(
          eq(emailCampaignRecipientsTable.userId, userId),
          eq(emailCampaignRecipientsTable.campaignId, campaign.id),
          eq(emailCampaignRecipientsTable.status, "queued"),
        ));
      return {
        kind: "ok" as const,
        campaigns: pausedConflicts,
      };
    });

    if (outcome.kind === "not_found") {
      res.status(404).json({ error: "Campaign not found.", code: "CAMPAIGN_NOT_FOUND" });
      return;
    }
    if (outcome.kind === "not_reschedulable") {
      res.status(409).json({ error: "Only an upcoming, unpaused campaign can be rescheduled.", code: "CAMPAIGN_NOT_RESCHEDULABLE" });
      return;
    }
    if (outcome.kind === "invalid_time") {
      res.status(400).json({ error: "Choose a start time in the future.", code: "INVALID_SCHEDULE_TIME" });
      return;
    }
    if (outcome.kind === "running_time_conflict") {
      res.status(409).json({ error: "That start time is already assigned to a campaign that is not paused. Choose another time.", code: "RUNNING_CAMPAIGN_TIME_CONFLICT" });
      return;
    }
    if (outcome.kind === "paused_conflict") {
      res.status(409).json({
        error: "A paused campaign is scheduled for this time. Confirm to cancel its schedule; it will remain paused and must be scheduled again manually.",
        code: "PAUSED_CAMPAIGN_SCHEDULE_CONFLICT",
        campaigns: outcome.campaigns.map(({ id, name, scheduledAt }) => ({
          campaignId: id,
          campaignName: name,
          scheduledAt,
        })),
      });
      return;
    }

    res.json(RescheduleCampaignResponse.parse({
      campaignId: params.data.campaignId,
      scheduledAt,
      cancelledPausedSchedules: outcome.campaigns.map(({ id, name, scheduledAt: pausedScheduledAt }) => ({
        campaignId: id,
        campaignName: name,
        scheduledAt: pausedScheduledAt,
      })),
    }));
  },
);

router.post(
  "/campaigns/preview",
  requireUserRole,
  async (req, res): Promise<void> => {
    const parsed = PreviewCampaignBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Some campaign preview details are invalid.",
        code: "INVALID_INPUT",
      });
      return;
    }

    const fallbackError = campaignFallbackError(parsed.data);
    if (fallbackError) { res.status(400).json({ error: fallbackError, code: "PLACEHOLDER_FALLBACK_REQUIRED" }); return; }
    const policy = await getPlatformSettings();
    const blockedFields = findProhibitedCampaignContent({
      subject: parsed.data.subjectVariants ?? [parsed.data.subject],
      greeting: parsed.data.greetingVariants,
      signature: parsed.data.signatureVariants,
      body: fallbackPolicyText(parsed.data.textBody, parsed.data.placeholderFallbacks),
      htmlBody: parsed.data.htmlBody,
    }, policy.prohibitedEmailKeywords);
    if (blockedFields.length) {
      res.status(422).json({
        error: `The platform policy blocks content in these campaign fields: ${describeBlockedCampaignFields(blockedFields)}.`,
        code: "PROFANITY_BLOCKED",
        fields: blockedFields,
      });
      return;
    }

    const userId = req.authUser!.id;
    const listIds =
      parsed.data.listIds ??
      (parsed.data.listId ? [parsed.data.listId] : []);
    if (
      listIds.length === 0 ||
      !(await isValidTenantListSelection(userId, listIds, true))
    ) {
      res.status(400).json({
        error: "Choose one or more active contact lists from your workspace.",
        code: "INVALID_CONTACT_LIST",
      });
      return;
    }

    const [requestedContact] = await db
      .select({
        email: contactsTable.email,
      })
      .from(contactListMembersTable)
      .innerJoin(
        contactsTable,
        eq(contactsTable.id, contactListMembersTable.contactId),
      )
      .where(
        and(
          eq(contactListMembersTable.userId, userId),
          inArray(contactListMembersTable.listId, listIds),
          eq(contactListMembersTable.contactId, parsed.data.contactId),
          eq(contactsTable.userId, userId),
          eq(contactsTable.subscribed, true),
        ),
      )
      .limit(1);
    if (!requestedContact) {
      res.status(404).json({
        error: "Choose a subscribed contact in at least one selected list.",
        code: "CAMPAIGN_PREVIEW_CONTACT_NOT_FOUND",
      });
      return;
    }

    const matchingMemberships = await db
      .select({
        id: contactsTable.id,
        listId: contactListMembersTable.listId,
        email: contactsTable.email,
        firstName: contactsTable.firstName,
        lastName: contactsTable.lastName,
        name: contactsTable.name,
        companyName: contactsTable.companyName,
        linkedinUrl: contactsTable.linkedinUrl,
        phoneNumber: contactsTable.phoneNumber,
        emailStatus: contactsTable.emailStatus,
        createdAt: contactsTable.createdAt,
      })
      .from(contactListMembersTable)
      .innerJoin(
        contactsTable,
        eq(contactsTable.id, contactListMembersTable.contactId),
      )
      .where(
        and(
          eq(contactListMembersTable.userId, userId),
          inArray(contactListMembersTable.listId, listIds),
          eq(contactsTable.userId, userId),
          eq(contactsTable.subscribed, true),
          sql`lower(${contactsTable.email}) = ${requestedContact.email.trim().toLowerCase()}`,
        ),
      );
    const [contact] = uniqueCampaignRecipients(matchingMemberships, listIds);
    if (!contact) {
      res.status(404).json({
        error: "Choose a subscribed contact in at least one selected list.",
        code: "CAMPAIGN_PREVIEW_CONTACT_NOT_FOUND",
      });
      return;
    }

    const previewVariants = cleanedVariantValues({
      subject:
        parsed.data.subjectVariants ?? (parsed.data.subject ? [parsed.data.subject] : []),
      greeting: parsed.data.greetingVariants,
      signature: parsed.data.signatureVariants,
    });
    let originalEmail: NonNullable<Parameters<typeof renderCampaignForContact>[2]>["originalEmail"];
    if (parsed.data.campaignId) {
      const [followUpDraft] = await db.select().from(emailCampaignsTable).where(and(
        eq(emailCampaignsTable.id, parsed.data.campaignId),
        eq(emailCampaignsTable.userId, req.authUser!.id),
        eq(emailCampaignsTable.status, "draft"),
      )).limit(1);
      if (!followUpDraft?.parentCampaignId) {
        res.status(400).json({ error: "Choose an owned follow-up draft to preview its original message.", code: "INVALID_FOLLOW_UP_PREVIEW" });
        return;
      }
      const [parentCampaign] = await db.select().from(emailCampaignsTable).where(and(
        eq(emailCampaignsTable.id, followUpDraft.parentCampaignId),
        eq(emailCampaignsTable.userId, req.authUser!.id),
      )).limit(1);
      const [parentRecipient] = await db.select({
        variantAssignment: emailCampaignRecipientsTable.variantAssignment,
      }).from(emailCampaignRecipientsTable).where(and(
        eq(emailCampaignRecipientsTable.userId, req.authUser!.id),
        eq(emailCampaignRecipientsTable.campaignId, followUpDraft.parentCampaignId),
        eq(emailCampaignRecipientsTable.contactId, parsed.data.contactId),
      )).limit(1);
      if (!parentCampaign || !parentRecipient) {
        res.status(404).json({
          error: "The selected contact was not in the original campaign.",
          code: "CAMPAIGN_PREVIEW_ORIGINAL_RECIPIENT_NOT_FOUND",
        });
        return;
      }
      const originalVariants = normalizeCampaignVariantValues(parentCampaign);
      originalEmail = {
        subject: parentCampaign.subject,
        subjectVariants: originalVariants.subject,
        greetingVariants: originalVariants.greeting,
        signatureVariants: originalVariants.signature,
        textBody: parentCampaign.textBody,
        htmlBody: parentCampaign.htmlBody,
        placeholderFallbacks: parentCampaign.placeholderFallbacks,
        variantAssignment: parentRecipient.variantAssignment ?? undefined,
      };
    }
    const rendered = renderCampaignForContact(
      {
        ...parsed.data,
        subject: previewVariants.subject[0] ?? parsed.data.subject ?? "",
        subjectVariants: previewVariants.subject,
        greetingVariants: previewVariants.greeting,
        signatureVariants: previewVariants.signature,
      },
      {
        firstName: contact.firstName,
        lastName: contact.lastName,
        fullName:
          [contact.firstName, contact.lastName].filter(Boolean).join(" ") ||
          contact.name ||
          "",
        email: contact.email,
        companyName: contact.companyName ?? "",
        phoneNumber: contact.phoneNumber ?? "",
        linkedinUrl: contact.linkedinUrl ?? "",
      },
      {
        unsubscribeUrl: "https://mailflow.invalid/unsubscribe?token=preview",
        ...(originalEmail ? { originalEmail } : {}),
      },
    );
    res.json(PreviewCampaignResponse.parse(rendered));
  },
);

router.get(
  "/campaigns/recipient-summary",
  requireUserRole,
  async (req, res): Promise<void> => {
    const rawListIds = req.query.listIds;
    const listIds = Array.isArray(rawListIds)
      ? rawListIds.filter((value): value is string => typeof value === "string")
      : typeof rawListIds === "string"
        ? [rawListIds]
        : [];
    const parsed = GetCampaignRecipientSummaryQueryParams.safeParse({
      listIds,
    });
    if (!parsed.success) {
      res.status(400).json({
        error: "Choose one or more valid contact lists.",
        code: "INVALID_INPUT",
      });
      return;
    }

    const userId = req.authUser!.id;
    if (!(await isValidTenantListSelection(userId, parsed.data.listIds))) {
      res.status(400).json({
        error: "Choose contact lists from your workspace.",
        code: "INVALID_CONTACT_LIST",
      });
      return;
    }

    const memberships = await db
      .select({
        listId: contactListMembersTable.listId,
        email: contactsTable.email,
      })
      .from(contactListMembersTable)
      .innerJoin(
        contactsTable,
        and(
          eq(contactsTable.id, contactListMembersTable.contactId),
          eq(contactsTable.userId, contactListMembersTable.userId),
        ),
      )
      .where(
        and(
          eq(contactListMembersTable.userId, userId),
          inArray(contactListMembersTable.listId, parsed.data.listIds),
          eq(contactsTable.subscribed, true),
        ),
      );
    res.json(
      GetCampaignRecipientSummaryResponse.parse(
        summarizeCampaignAudience(memberships, parsed.data.listIds),
      ),
    );
  },
);

router.get(
  "/campaigns/:campaignId",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = GetCampaignDashboardParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        error: "Invalid campaign identifier.",
        code: "INVALID_INPUT",
      });
      return;
    }

    const userId = req.authUser!.id;
    const [campaign] = (await campaignPayloads(userId)).filter(
      (item) => item.id === params.data.campaignId,
    );
    if (!campaign) {
      res.status(404).json({
        error: "Campaign not found.",
        code: "CAMPAIGN_NOT_FOUND",
      });
      return;
    }

    const excludedContactIds =
      campaign.status === "draft" ? campaign.excludedContactIds ?? [] : [];
    const exclusionFilter =
      excludedContactIds.length > 0
        ? [notInArray(contactListMembersTable.contactId, excludedContactIds)]
        : [];
    const [lists, totalRows, eligibleRows, recipientOutcomes] = await Promise.all([
      db
        .select({
          id: contactListsTable.id,
          name: contactListsTable.name,
          active: contactListsTable.active,
        })
        .from(contactListsTable)
        .where(
          and(
            eq(contactListsTable.userId, userId),
            inArray(contactListsTable.id, campaign.listIds),
          ),
        ),
      db
        .select({
          listId: contactListMembersTable.listId,
          value: count(),
        })
        .from(contactListMembersTable)
        .where(
          and(
            eq(contactListMembersTable.userId, userId),
            inArray(contactListMembersTable.listId, campaign.listIds),
            ...exclusionFilter,
          ),
        )
        .groupBy(contactListMembersTable.listId),
      db
        .select({
          listId: contactListMembersTable.listId,
          value: count(),
        })
        .from(contactListMembersTable)
        .innerJoin(
          contactsTable,
          and(
            eq(contactsTable.id, contactListMembersTable.contactId),
            eq(contactsTable.userId, contactListMembersTable.userId),
          ),
        )
        .where(
          and(
            eq(contactListMembersTable.userId, userId),
            inArray(contactListMembersTable.listId, campaign.listIds),
            eq(contactsTable.subscribed, true),
            ...exclusionFilter,
          ),
        )
        .groupBy(contactListMembersTable.listId),
      db
        .select({
          status: emailCampaignRecipientsTable.status,
          variantAssignment: emailCampaignRecipientsTable.variantAssignment,
        })
        .from(emailCampaignRecipientsTable)
        .where(
          and(
            eq(emailCampaignRecipientsTable.userId, userId),
            eq(emailCampaignRecipientsTable.campaignId, campaign.id),
          ),
        ),
    ]);
    const listsById = new Map(lists.map((list) => [list.id, list]));
    const totalCounts = new Map(totalRows.map((row) => [row.listId, row.value]));
    const eligibleCounts = new Map(
      eligibleRows.map((row) => [row.listId, row.value]),
    );
    const targetLists = campaign.listIds.flatMap((listId) => {
      const list = listsById.get(listId);
      if (!list) return [];
      const totalContacts = totalCounts.get(listId) ?? 0;
      const eligibleContacts = eligibleCounts.get(listId) ?? 0;
      return [
        {
          ...list,
          totalContacts,
          eligibleContacts,
          unsubscribedContacts: Math.max(0, totalContacts - eligibleContacts),
        },
      ];
    });
    const targetList = targetLists[0] ?? null;

    const settings = await getPlatformSettings();
    const remainingEmails =
      campaign.status === "draft"
        ? campaign.recipients
        : campaign.status === "completed"
          ? 0
          : campaign.queued;
    const now = new Date();
    const estimatedDurationSeconds =
      campaign.status === "completed"
        ? 0
        : campaign.estimatedDurationSeconds;
    const estimatedCompletionAt =
      remainingEmails > 0 && campaign.status !== "completed"
        ? new Date(now.getTime() + estimatedDurationSeconds * 1000)
        : null;

    res.json(
      GetCampaignDashboardResponse.parse({
        campaign,
        targetList,
        targetLists,
        pacing: {
          emailsPerHour: settings.defaultEmailsPerHour,
          emailsPerDay: settings.maxEmailsPerDay,
          maxCampaignSize: settings.maxCampaignSize,
          minimumSpacingSeconds:
            getCampaignMinimumSpacingSeconds(settings),
          remainingEmails,
          estimatedDurationSeconds,
          estimatedCompletionAt,
        },
        variantResults: summarizeCampaignVariantResults(
          normalizeCampaignVariantValues(campaign),
          recipientOutcomes,
        ),
      }),
    );
  },
);

router.post(
  "/campaigns/attachments/upload",
  requireUserRole,
  // The authenticated route validates the PDF signature itself; accept binary
  // content types that a reverse proxy may normalize, not just application/pdf.
  raw({ type: "*/*", limit: "5mb" }),
  async (req, res): Promise<void> => {
    const name = typeof req.query.name === "string" ? req.query.name : "";
    const bytes = Buffer.isBuffer(req.body) ? req.body : null;
    if (
      !/^[^/\\\u0000-\u001f]{1,180}\.pdf$/i.test(name) ||
      !bytes || bytes.length < 1 || bytes.length > 5 * 1024 * 1024 ||
      bytes.subarray(0, 5).toString("ascii") !== "%PDF-"
    ) {
      res.status(400).json({ error: "Choose a valid PDF file no larger than 5 MB.", code: "INVALID_ATTACHMENT" });
      return;
    }
    try {
      res.json(await uploadCampaignAttachment(req.authUser!.id, name, bytes));
    } catch (error) {
      req.log.error({ err: error }, "Campaign PDF upload failed");
      res.status(500).json({
        error: "Could not store the PDF. Ask your superadmin to test the campaign file storage connection.",
        code: "ATTACHMENT_STORAGE_FAILURE",
      });
    }
  },
);

router.post(
  "/campaigns/attachments/upload-url",
  requireUserRole,
  async (req, res): Promise<void> => {
    const parsed = RequestCampaignAttachmentUploadBody.safeParse(req.body);
    if (!parsed.success || !/\.pdf$/i.test(parsed.data?.name ?? "")) {
      res.status(400).json({ error: "Choose a PDF file no larger than 5 MB.", code: "INVALID_ATTACHMENT" });
      return;
    }
    try {
      const upload = await createCampaignAttachmentUpload(
        req.authUser!.id,
        parsed.data.name,
        parsed.data.size,
      );
      res.json(RequestCampaignAttachmentUploadResponse.parse(upload));
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : "Could not upload this PDF.",
        code: "INVALID_ATTACHMENT",
      });
    }
  },
);

router.get("/open-campaigns/allowance", requireUserRole, async (req, res): Promise<void> => {
  res.json(await openCampaignAllowance(req.authUser!.id));
});

router.get("/campaigns/:campaignId/open-audience", requireUserRole, async (req, res): Promise<void> => {
  const params = UpdateCampaignParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid campaign identifier." }); return; }
  const userId = req.authUser!.id;
  const [campaign] = await db.select().from(emailCampaignsTable).where(and(
    eq(emailCampaignsTable.id, params.data.campaignId), eq(emailCampaignsTable.userId, userId),
  )).limit(1);
  if (!campaign || campaign.audienceType !== "open") { res.status(404).json({ error: "Open campaign not found." }); return; }
  const rows = await db.select({
    email: openCampaignAudienceTable.email, firstName: openCampaignAudienceTable.firstName, lastName: openCampaignAudienceTable.lastName,
  }).from(openCampaignAudienceTable).where(and(
    eq(openCampaignAudienceTable.userId, userId), eq(openCampaignAudienceTable.campaignId, campaign.id),
  )).orderBy(asc(openCampaignAudienceTable.createdAt), asc(openCampaignAudienceTable.id));
  res.json(rows);
});

router.post("/campaigns", requireUserRole, async (req, res): Promise<void> => {
  const parsed = CreateCampaignBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Some campaign details are invalid.", code: "INVALID_INPUT" });
    return;
  }
  const userId = req.authUser!.id;
  const attachments = parsed.data.attachments ?? [];
  if (!validateAttachmentList(attachments)) {
    res.status(400).json({ error: "Use up to two PDFs with a combined size no greater than 5 MB.", code: "INVALID_ATTACHMENT" });
    return;
  }
  try {
    await readCampaignAttachments(userId, attachments);
  } catch {
    res.status(400).json({ error: "An attachment is missing, invalid, or not a PDF.", code: "INVALID_ATTACHMENT" });
    return;
  }
  const variants = cleanedVariantValues({
    subject: parsed.data.subjectVariants ?? [parsed.data.subject],
    greeting: parsed.data.greetingVariants,
    signature: parsed.data.signatureVariants,
  });
  const listIds =
    parsed.data.listIds ?? (parsed.data.listId ? [parsed.data.listId] : []);
  const fallbackError = campaignFallbackError(parsed.data, false);
  if (fallbackError) { res.status(400).json({ error: fallbackError, code: "INVALID_PLACEHOLDER_FALLBACK" }); return; }
  const isOpen = parsed.data.audienceType === "open";
  let openRows: ReturnType<typeof normalizeOpenRecipients> = [];
  if (isOpen) {
    try { openRows = normalizeOpenRecipients(parsed.data.openRecipients ?? []); }
    catch (error) { res.status(400).json({ error: (error as Error).message }); return; }
    const allowance = await openCampaignAllowance(userId);
    if (allowance.allowance === 0 || openRows.length > allowance.recipientLimit) {
      res.status(409).json({ error: allowance.allowance === 0 ? "Your package does not include open campaigns." : `Your package allows at most ${allowance.recipientLimit} recipients per open campaign.`, code: "OPEN_CAMPAIGN_ALLOWANCE" }); return;
    }
    const placeholderError = openCampaignPlaceholderError(openRows, JSON.stringify([variants, parsed.data.textBody, parsed.data.htmlBody]), parsed.data.placeholderFallbacks);
    if (placeholderError) { res.status(400).json({ error: placeholderError }); return; }
  } else if (parsed.data.openRecipients?.length) {
    res.status(400).json({ error: "Uploaded recipients are only supported for open campaigns." }); return;
  }
  if (
    !isOpen && (listIds.length === 0 ||
    !(await isValidTenantListSelection(userId, listIds, true)))
  ) {
    res.status(400).json({
      error: "Choose one or more active contact lists from your workspace.",
      code: "INVALID_CONTACT_LIST",
    });
    return;
  }
  if (parsed.data.senderAccountId) {
    const [sender] = await db
      .select({ id: tenantSendingConfigurationTable.id })
      .from(tenantSendingConfigurationTable)
      .where(
        and(
          eq(tenantSendingConfigurationTable.id, parsed.data.senderAccountId),
          eq(tenantSendingConfigurationTable.userId, userId),
        ),
      )
      .limit(1);
    if (!sender) {
      res.status(400).json({
        error: "Choose an SMTP sender account from your workspace.",
        code: "INVALID_SENDER_ACCOUNT",
      });
      return;
    }
  }
  const outcome = await db.transaction(async (tx) => {
    const settings = await lockPlatformSettings(tx);
    const blockedFields = findProhibitedCampaignContent({
      subject: variants.subject,
      greeting: variants.greeting,
      signature: variants.signature,
      body: fallbackPolicyText(parsed.data.textBody, parsed.data.placeholderFallbacks),
      htmlBody: parsed.data.htmlBody,
    }, settings.prohibitedEmailKeywords);
    if (blockedFields.length) return { kind: "profanity" as const, fields: blockedFields };
    const variantsError = variantLimitError(variants, settings);
    if (variantsError) return { kind: "variant_limits" as const, message: variantsError };
    const [campaign] = await tx
      .insert(emailCampaignsTable)
      .values({
        userId,
        audienceType: isOpen ? "open" : "standard",
        senderAccountId: parsed.data.senderAccountId ?? null,
        listId: isOpen ? null : listIds[0],
        listIds: isOpen ? [] : listIds,
        excludedContactIds: isOpen ? [] : (parsed.data.excludedContactIds ?? []),
        name: parsed.data.name.trim(),
        objective: parsed.data.objective?.trim() ?? "",
        subject: variants.subject[0]!,
        subjectVariants: variants.subject,
        greetingVariants: variants.greeting,
        signatureVariants: variants.signature,
        unsubscribeOrigin: getPublicAppOrigin(req.get("origin")),
        textBody: parsed.data.textBody,
        htmlBody: parsed.data.htmlBody
          ? sanitizeCampaignHtml(parsed.data.htmlBody)
          : null,
        placeholderFallbacks: parsed.data.placeholderFallbacks ?? {},
        attachments,
      })
      .returning();
    if (isOpen) await replaceOpenAudience(tx, userId, campaign!.id, openRows);
    return { kind: "created" as const, campaign };
  });
  if (outcome.kind === "profanity") {
    res.status(422).json({
      error: `The platform policy blocks content in these campaign fields: ${describeBlockedCampaignFields(outcome.fields)}.`,
      code: "PROFANITY_BLOCKED",
      fields: outcome.fields,
    });
    return;
  }
  if (outcome.kind === "variant_limits") {
    res.status(400).json({ error: outcome.message, code: "INVALID_CAMPAIGN_VARIANTS" });
    return;
  }
  const { campaign } = outcome;
  const [summary] = (await campaignPayloads(userId)).filter(
    (item) => item.id === campaign.id,
  );
  res.status(201).json(CreateCampaignResponse.parse(summary));
});

router.post(
  "/campaigns/:campaignId/follow-ups",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = GetCampaignDashboardParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid campaign identifier.", code: "INVALID_INPUT" });
      return;
    }
    const userId = req.authUser!.id;
    const [source] = await db.select().from(emailCampaignsTable).where(and(
      eq(emailCampaignsTable.id, params.data.campaignId),
      eq(emailCampaignsTable.userId, userId),
    )).limit(1);
    if (!source) {
      res.status(404).json({ error: "Campaign not found.", code: "CAMPAIGN_NOT_FOUND" });
      return;
    }
    if (source.status !== "queued" && source.status !== "completed") {
      res.status(409).json({ error: "Follow-ups can only be created from queued or completed campaigns.", code: "CAMPAIGN_NOT_FOLLOW_UP_ELIGIBLE" });
      return;
    }
    const followUpSubjects = normalizeCampaignVariantValues(source).subject
      .map(prefixReplySubject);
    const child = await db.transaction(async tx => {
    const [created] = await tx.insert(emailCampaignsTable).values({
      userId,
      parentCampaignId: source.id,
      audienceType: source.audienceType,
      senderAccountId: source.senderAccountId,
      listId: source.listId,
      listIds: campaignListIds(source),
      name: `${source.name} — Follow-up`.slice(0, 160),
      objective: source.objective,
      subject: followUpSubjects[0]!,
      subjectVariants: followUpSubjects,
      greetingVariants: source.greetingVariants,
      signatureVariants: source.signatureVariants,
      // The original message is quoted separately at preview/send time. Start
      // the follow-up body empty so a manual draft cannot send the same copy twice.
      textBody: "",
      htmlBody: null,
      placeholderFallbacks: source.placeholderFallbacks,
      attachments: source.attachments,
      unsubscribeOrigin: source.unsubscribeOrigin,
    }).returning();
    if (source.audienceType === "open") {
      const rows = await tx.select({
        email: emailCampaignRecipientsTable.email,
        firstName: emailCampaignRecipientsTable.firstName,
        lastName: emailCampaignRecipientsTable.lastName,
      }).from(emailCampaignRecipientsTable).where(and(
        eq(emailCampaignRecipientsTable.userId, userId), eq(emailCampaignRecipientsTable.campaignId, source.id),
      ));
      if (rows.length) await replaceOpenAudience(tx, userId, created!.id, normalizeOpenRecipients(rows));
    }
    return created!;
    });
    const [summary] = (await campaignPayloads(userId)).filter(item => item.id === child!.id);
    res.status(201).json(summary);
  },
);

router.patch(
  "/campaigns/:campaignId",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = UpdateCampaignParams.safeParse(req.params);
    const parsed = UpdateCampaignBody.safeParse(req.body);
    if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
      res.status(400).json({ error: "Some campaign changes are invalid.", code: "INVALID_INPUT" });
      return;
    }
    const userId = req.authUser!.id;
    const [campaignBeforeUpdate] = await db
      .select()
      .from(emailCampaignsTable)
      .where(
        and(
          eq(emailCampaignsTable.id, params.data.campaignId),
          eq(emailCampaignsTable.userId, userId),
        ),
      )
      .limit(1);
    if (!campaignBeforeUpdate) {
      res.status(404).json({ error: "Campaign not found.", code: "CAMPAIGN_NOT_FOUND" });
      return;
    }
    if (campaignBeforeUpdate.status !== "draft") {
      res.status(409).json({
        error: "Only draft campaigns can be edited.",
        code: "CAMPAIGN_NOT_EDITABLE",
      });
      return;
    }
    const nextAttachments = parsed.data.attachments ?? campaignBeforeUpdate.attachments;
    if (!validateAttachmentList(nextAttachments)) {
      res.status(400).json({ error: "Use up to two PDFs with a combined size no greater than 5 MB.", code: "INVALID_ATTACHMENT" });
      return;
    }
    try {
      await readCampaignAttachments(userId, nextAttachments);
    } catch {
      res.status(400).json({ error: "An attachment is missing, invalid, or not a PDF.", code: "INVALID_ATTACHMENT" });
      return;
    }

    const settings = await getPlatformSettings();
    const subjectVariantsChanged =
      parsed.data.subjectVariants !== undefined || parsed.data.subject !== undefined;
    const effectiveVariants = cleanedVariantValues({
      subject:
        parsed.data.subjectVariants ??
        (parsed.data.subject !== undefined
          ? [parsed.data.subject]
          : campaignBeforeUpdate.subjectVariants.length
            ? campaignBeforeUpdate.subjectVariants
            : [campaignBeforeUpdate.subject]),
      greeting: parsed.data.greetingVariants ?? campaignBeforeUpdate.greetingVariants,
      signature: parsed.data.signatureVariants ?? campaignBeforeUpdate.signatureVariants,
    });
    if (
      campaignBeforeUpdate.parentCampaignId &&
      subjectVariantsChanged &&
      JSON.stringify(effectiveVariants.subject) !== JSON.stringify(
        normalizeCampaignVariantValues(campaignBeforeUpdate).subject,
      )
    ) {
      res.status(409).json({
        error: "A follow-up must keep the original recipient subject variant with its Re: prefix.",
        code: "FOLLOW_UP_SUBJECT_LOCKED",
      });
      return;
    }
    const changedVariantCounts = cleanedVariantValues({
      subject: subjectVariantsChanged ? effectiveVariants.subject : [],
      greeting:
        parsed.data.greetingVariants !== undefined
          ? effectiveVariants.greeting
          : [],
      signature:
        parsed.data.signatureVariants !== undefined
          ? effectiveVariants.signature
          : [],
    });
    const variantsError = subjectVariantsChanged && !effectiveVariants.subject.length
      ? "Add at least one subject line."
      : campaignVariantCountError(changedVariantCounts, settings);
    if (variantsError) {
      res.status(400).json({ error: variantsError, code: "INVALID_CAMPAIGN_VARIANTS" });
      return;
    }
    const blockedFields = findProhibitedCampaignContent({
      subject: effectiveVariants.subject,
      greeting: effectiveVariants.greeting,
      signature: effectiveVariants.signature,
      body: fallbackPolicyText(parsed.data.textBody ?? campaignBeforeUpdate.textBody, parsed.data.placeholderFallbacks ?? campaignBeforeUpdate.placeholderFallbacks),
      htmlBody: parsed.data.htmlBody ?? campaignBeforeUpdate.htmlBody,
    }, settings.prohibitedEmailKeywords);
    if (blockedFields.length) {
      res.status(422).json({
        error: `The platform policy blocks content in these campaign fields: ${describeBlockedCampaignFields(blockedFields)}.`,
        code: "PROFANITY_BLOCKED",
        fields: blockedFields,
      });
      return;
    }
    const requestedListIds =
      parsed.data.listIds !== undefined
        ? parsed.data.listIds
        : parsed.data.listId !== undefined
          ? [parsed.data.listId]
          : undefined;
    if (campaignBeforeUpdate.audienceType === "open" && (requestedListIds?.length || parsed.data.excludedContactIds?.length)) {
      res.status(400).json({ error: "Open campaigns use uploaded recipients, not contact lists." }); return;
    }
    if (campaignBeforeUpdate.audienceType !== "open" && parsed.data.openRecipients !== undefined) {
      res.status(400).json({ error: "Uploaded recipients are only supported for open campaigns." }); return;
    }
    if (
      campaignBeforeUpdate.audienceType !== "open" &&
      requestedListIds !== undefined &&
      (requestedListIds.length === 0 ||
        !(await isValidTenantListSelection(userId, requestedListIds)))
    ) {
        res.status(400).json({
          error: "Choose one or more contact lists from your workspace.",
          code: "INVALID_CONTACT_LIST",
        });
        return;
    }
    if (parsed.data.senderAccountId) {
      const [sender] = await db
        .select({ id: tenantSendingConfigurationTable.id })
        .from(tenantSendingConfigurationTable)
        .where(
          and(
            eq(tenantSendingConfigurationTable.id, parsed.data.senderAccountId),
            eq(tenantSendingConfigurationTable.userId, userId),
          ),
        )
        .limit(1);
      if (!sender) {
        res.status(400).json({
          error: "Choose an SMTP sender account from your workspace.",
          code: "INVALID_SENDER_ACCOUNT",
        });
        return;
      }
    }
    const updateOutcome = await db.transaction(async (tx) => {
      const settings = await lockPlatformSettings(tx);
      const [locked] = await tx.select().from(emailCampaignsTable).where(and(
        eq(emailCampaignsTable.id, params.data.campaignId), eq(emailCampaignsTable.userId, userId),
      )).for("update");
      if (!locked || locked.status !== "draft") return { kind: "not_updated" as const };
      const effectiveFallbacks = parsed.data.placeholderFallbacks ?? locked.placeholderFallbacks;
      const fallbackError = campaignFallbackError({ ...locked, ...parsed.data, placeholderFallbacks: effectiveFallbacks }, false);
      if (fallbackError) return { kind: "open_invalid" as const, message: fallbackError };
      let openRows;
      if (locked.audienceType === "open") {
        try {
          openRows = parsed.data.openRecipients !== undefined
            ? normalizeOpenRecipients(parsed.data.openRecipients)
            : await tx.select().from(openCampaignAudienceTable).where(and(
              eq(openCampaignAudienceTable.userId, userId), eq(openCampaignAudienceTable.campaignId, locked.id),
            ));
        } catch (error) { return { kind: "open_invalid" as const, message: (error as Error).message }; }
        const followUpError = await openFollowUpAudienceError(userId, locked.parentCampaignId, openRows, tx);
        if (followUpError) return { kind: "open_invalid" as const, message: followUpError };
        const allowance = await openCampaignAllowance(userId, tx);
        if (openRows.length > allowance.recipientLimit || allowance.allowance === 0) {
          return { kind: "open_invalid" as const, message: `Your package allows at most ${allowance.recipientLimit} recipients per open campaign.` };
        }
        const error = openCampaignPlaceholderError(openRows, JSON.stringify([effectiveVariants, parsed.data.textBody ?? locked.textBody, parsed.data.htmlBody ?? locked.htmlBody]), effectiveFallbacks);
        if (error) return { kind: "open_invalid" as const, message: error };
      }
      const latestBlockedFields = findProhibitedCampaignContent({
        subject: effectiveVariants.subject,
        greeting: effectiveVariants.greeting,
        signature: effectiveVariants.signature,
        body: fallbackPolicyText(parsed.data.textBody ?? locked.textBody, effectiveFallbacks),
        htmlBody: parsed.data.htmlBody ?? campaignBeforeUpdate.htmlBody,
      }, settings.prohibitedEmailKeywords);
      if (latestBlockedFields.length) {
        return { kind: "profanity" as const, fields: latestBlockedFields };
      }
      const [updated] = await tx
        .update(emailCampaignsTable)
        .set({
          ...(parsed.data.name ? { name: parsed.data.name.trim() } : {}),
          ...(subjectVariantsChanged
            ? {
                subject: effectiveVariants.subject[0]!,
                subjectVariants: effectiveVariants.subject,
              }
            : {}),
          ...(parsed.data.greetingVariants !== undefined
            ? { greetingVariants: effectiveVariants.greeting }
            : {}),
          ...(parsed.data.signatureVariants !== undefined
            ? { signatureVariants: effectiveVariants.signature }
            : {}),
          ...(parsed.data.objective !== undefined
            ? { objective: parsed.data.objective.trim() }
            : {}),
          ...(parsed.data.textBody !== undefined
            ? { textBody: parsed.data.textBody }
            : {}),
          ...(parsed.data.placeholderFallbacks !== undefined
            ? { placeholderFallbacks: parsed.data.placeholderFallbacks }
            : {}),
          ...(parsed.data.attachments !== undefined
            ? { attachments: parsed.data.attachments }
            : {}),
          ...(parsed.data.htmlBody !== undefined
            ? {
                htmlBody: parsed.data.htmlBody
                  ? sanitizeCampaignHtml(parsed.data.htmlBody)
                  : null,
              }
            : {}),
          ...(parsed.data.senderAccountId !== undefined
            ? { senderAccountId: parsed.data.senderAccountId }
            : {}),
          ...(requestedListIds !== undefined
            ? {
                listId: requestedListIds[0] ?? null,
                listIds: requestedListIds,
              }
            : {}),
          ...(parsed.data.excludedContactIds !== undefined
            ? { excludedContactIds: parsed.data.excludedContactIds }
            : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(emailCampaignsTable.id, params.data.campaignId),
            eq(emailCampaignsTable.userId, userId),
            eq(emailCampaignsTable.status, "draft"),
          ),
        )
        .returning();
      if (updated && openRows && parsed.data.openRecipients !== undefined) await replaceOpenAudience(tx, userId, updated.id, openRows);
      return updated
        ? { kind: "updated" as const, campaign: updated }
        : { kind: "not_updated" as const };
    });
    if (updateOutcome.kind === "open_invalid") {
      res.status(400).json({ error: updateOutcome.message, code: "INVALID_OPEN_CAMPAIGN" }); return;
    }
    if (updateOutcome.kind === "profanity") {
      res.status(422).json({
        error: `The platform policy blocks content in these campaign fields: ${describeBlockedCampaignFields(updateOutcome.fields)}.`,
        code: "PROFANITY_BLOCKED",
        fields: updateOutcome.fields,
      });
      return;
    }
    const updated = updateOutcome.kind === "updated" ? updateOutcome.campaign : null;
    if (!updated) {
      const [existing] = await db
        .select({ id: emailCampaignsTable.id })
        .from(emailCampaignsTable)
        .where(
          and(
            eq(emailCampaignsTable.id, params.data.campaignId),
            eq(emailCampaignsTable.userId, userId),
          ),
        );
      if (!existing) {
        res.status(404).json({ error: "Campaign not found.", code: "CAMPAIGN_NOT_FOUND" });
      } else {
        res.status(409).json({
          error: "Only draft campaigns can be edited.",
          code: "CAMPAIGN_NOT_EDITABLE",
        });
      }
      return;
    }
    const [summary] = (await campaignPayloads(userId)).filter(
      (campaign) => campaign.id === updated.id,
    );
    res.json(UpdateCampaignResponse.parse(summary));
  },
);

router.delete(
  "/campaigns/:campaignId",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = DeleteCampaignParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid campaign identifier.", code: "INVALID_INPUT" });
      return;
    }
    const userId = req.authUser!.id;
    const [deleted] = await db
      .delete(emailCampaignsTable)
      .where(
        and(
          eq(emailCampaignsTable.id, params.data.campaignId),
          eq(emailCampaignsTable.userId, userId),
          eq(emailCampaignsTable.status, "draft"),
        ),
      )
      .returning({ id: emailCampaignsTable.id });
    if (!deleted) {
      const [existing] = await db
        .select({ id: emailCampaignsTable.id })
        .from(emailCampaignsTable)
        .where(
          and(
            eq(emailCampaignsTable.id, params.data.campaignId),
            eq(emailCampaignsTable.userId, userId),
          ),
        );
      if (!existing) {
        res.status(404).json({ error: "Campaign not found.", code: "CAMPAIGN_NOT_FOUND" });
      } else {
        res.status(409).json({
          error: "Only draft campaigns can be deleted.",
          code: "CAMPAIGN_NOT_DELETABLE",
        });
      }
      return;
    }
    res.status(204).json(DeleteCampaignResponse.parse(undefined));
  },
);

router.post(
  "/campaigns/:campaignId/send",
  requireUserRole,
  async (req, res): Promise<void> => {
    const params = SendCampaignParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid campaign identifier.", code: "INVALID_INPUT" });
      return;
    }
    const input = SendCampaignBody.safeParse(req.body ?? {});
    if (!input.success) {
      res.status(400).json({ error: "Choose a valid campaign start date and time.", code: "INVALID_INPUT" });
      return;
    }
    const userId = req.authUser!.id;
    const accountLimit = await tenantEmailAccountLimit(userId);
    const requestedStartAt = input.data.scheduledAt;
    const outcome = await db.transaction(async (tx) => {
      const settings = await lockPlatformSettings(tx);
      await tx
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .for("update");
      const [campaign] = await tx
        .select()
        .from(emailCampaignsTable)
        .where(
          and(
            eq(emailCampaignsTable.id, params.data.campaignId),
            eq(emailCampaignsTable.userId, userId),
          ),
        )
        .for("update");
      if (!campaign) return { error: "not_found" as const };
      if (campaign.status !== "draft") return { error: "not_draft" as const };
      const isOpen = campaign.audienceType === "open";
      const openAllowance = isOpen ? await openCampaignAllowance(userId, tx) : null;
      if (isOpen && (!openAllowance?.subscriptionId || (!campaign.openCampaignCountedAt && !openAllowance.remaining))) {
        return { error: "open_allowance" as const, message: "Your package has no open campaign allowance remaining this term." };
      }
      const parentCampaign = campaign.parentCampaignId
        ? (await tx.select().from(emailCampaignsTable).where(and(
            eq(emailCampaignsTable.id, campaign.parentCampaignId),
            eq(emailCampaignsTable.userId, userId),
          )).limit(1))[0]
        : null;
      if (campaign.parentCampaignId && (!parentCampaign || parentCampaign.status !== "completed" || !parentCampaign.completedAt)) {
        return { error: "followup_parent_pending" as const };
      }

      const variants = cleanedVariantValues(
        normalizeCampaignVariantValues(campaign),
      );
      const fallbackError = campaignFallbackError(campaign);
      if (fallbackError) return { error: "placeholder_fallback" as const, message: fallbackError };
      const blockedFields = findProhibitedCampaignContent({
        subject: variants.subject,
        greeting: variants.greeting,
        signature: variants.signature,
        body: fallbackPolicyText(campaign.textBody, campaign.placeholderFallbacks),
        htmlBody: campaign.htmlBody,
      }, settings.prohibitedEmailKeywords);
      if (blockedFields.length) {
        return { error: "profanity" as const, fields: blockedFields };
      }
      const variantsError = variantLimitError(variants, settings);
      if (variantsError) {
        return { error: "variant_limits" as const, message: variantsError };
      }
      const unsubscribeOrigin =
        getPublicAppOrigin(req.get("origin")) ??
        normalizePublicAppOrigin(campaign.unsubscribeOrigin);
      if (!unsubscribeOrigin) return { error: "unsubscribe_origin" as const };

      const [sender] = await tx
        .select()
        .from(tenantSendingConfigurationTable)
        .where(
          and(
            eq(tenantSendingConfigurationTable.userId, userId),
            campaign.senderAccountId
              ? eq(tenantSendingConfigurationTable.id, campaign.senderAccountId)
              : undefined,
          ),
        )
        .orderBy(desc(tenantSendingConfigurationTable.isPrimary), asc(tenantSendingConfigurationTable.createdAt))
        .limit(1)
        .for("update");
      if (!sender?.verifiedAt) return { error: "sender_not_ready" as const };
      const senderAccounts = await tx
        .select({ id: tenantSendingConfigurationTable.id })
        .from(tenantSendingConfigurationTable)
        .where(eq(tenantSendingConfigurationTable.userId, userId));
      if (senderAccounts.length > accountLimit) {
        return { error: "sender_limit" as const, limit: accountLimit };
      }
      const listIds = campaignListIds(campaign);
      if (!isOpen && listIds.length === 0) return { error: "list_missing" as const };

      const activeLists = await tx
        .select({ id: contactListsTable.id })
        .from(contactListsTable)
        .where(
          and(
            eq(contactListsTable.userId, userId),
            inArray(contactListsTable.id, listIds),
            eq(contactListsTable.active, true),
          ),
        );
      if (!isOpen && activeLists.length !== listIds.length) {
        return { error: "list_missing" as const };
      }

      const now = new Date();
      const activeCampaigns = await tx
        .select({
          id: emailCampaignsTable.id,
          senderAccountId: emailCampaignsTable.senderAccountId,
          status: emailCampaignsTable.status,
          scheduledAt: emailCampaignsTable.scheduledAt,
        })
        .from(emailCampaignsTable)
        .where(
          and(
            eq(emailCampaignsTable.userId, userId),
            inArray(emailCampaignsTable.status, ["queued", "sending"]),
          ),
        );
      const activeCampaignIds = activeCampaigns.map((item) => item.id);
      const senderAccountByActiveCampaign = new Map(
        activeCampaigns.map((item) => [item.id, item.senderAccountId]),
      );
      const activeRecipients =
        activeCampaignIds.length === 0
          ? []
          : await tx
              .select({
                campaignId: emailCampaignRecipientsTable.campaignId,
                status: emailCampaignRecipientsTable.status,
                nextAttemptAt: emailCampaignRecipientsTable.nextAttemptAt,
                createdAt: emailCampaignRecipientsTable.createdAt,
              })
              .from(emailCampaignRecipientsTable)
              .where(
                and(
                  eq(emailCampaignRecipientsTable.userId, userId),
                  inArray(emailCampaignRecipientsTable.campaignId, activeCampaignIds),
                  inArray(emailCampaignRecipientsTable.status, ["queued", "sending"]),
                ),
              );
      const inProgressCampaignIds = new Set(
        activeRecipients
          .filter((recipient) => recipient.status === "sending")
          .map((recipient) => recipient.campaignId),
      );
      const queuedWorkStartAt = new Date(
        now.getTime() +
          (inProgressCampaignIds.size > 0
            ? Math.max(1, settings.queuePollingSeconds) * 1000
            : 0),
      );
      const queuedRecipients = activeRecipients
        .filter((recipient) => recipient.status === "queued")
        .map((recipient) => ({
          campaignId: recipient.campaignId,
          senderAccountId:
            senderAccountByActiveCampaign.get(recipient.campaignId) ?? null,
          nextAttemptAt:
            recipient.nextAttemptAt > queuedWorkStartAt
              ? recipient.nextAttemptAt
              : queuedWorkStartAt,
          createdAt: recipient.createdAt,
        }));
      const recentAttempts =
        activeCampaignIds.length === 0
          ? []
          : await tx
              .select({
                senderAccountId: sql<string | null>`coalesce(${emailSendAttemptsTable.senderAccountId}, ${emailCampaignsTable.senderAccountId})`,
                attemptedAt: emailSendAttemptsTable.attemptedAt,
                completedAt: emailSendAttemptsTable.completedAt,
              })
              .from(emailSendAttemptsTable)
              .leftJoin(
                emailCampaignRecipientsTable,
                eq(
                  emailCampaignRecipientsTable.id,
                  emailSendAttemptsTable.recipientId,
                ),
              )
              .leftJoin(
                emailCampaignsTable,
                eq(
                  emailCampaignsTable.id,
                  emailCampaignRecipientsTable.campaignId,
                ),
              )
              .where(
                and(
                  eq(emailSendAttemptsTable.userId, userId),
                  gte(
                    emailSendAttemptsTable.attemptedAt,
                    new Date(now.getTime() - 24 * 60 * 60 * 1000),
                  ),
                ),
              )
              .orderBy(asc(emailSendAttemptsTable.attemptedAt));
      const queueForecast = estimateCampaignQueueDeliverySeconds(
        queuedRecipients,
        settings,
        recentAttempts,
        now,
      );
      const latestActiveFinishSeconds = activeCampaigns.reduce(
        (latest, activeCampaign) =>
          Math.max(
            latest,
            queueForecast.durationSecondsByCampaign.get(activeCampaign.id) ?? 0,
            inProgressCampaignIds.has(activeCampaign.id)
              ? Math.max(1, settings.queuePollingSeconds)
              : 0,
          ),
        0,
      );
      const earliestStartAt = new Date(
        now.getTime() + latestActiveFinishSeconds * 1000,
      );
      const scheduledAt = requestedStartAt ?? earliestStartAt;
      const followUpMinimumAt = parentCampaign?.completedAt
        ? new Date(parentCampaign.completedAt.getTime() + 24 * 60 * 60 * 1000)
        : null;
      if (followUpMinimumAt && scheduledAt.getTime() < followUpMinimumAt.getTime()) {
        return { error: "followup_too_early" as const, earliestStartAt: followUpMinimumAt };
      }
      if (
        requestedStartAt &&
        requestedStartAt.getTime() < earliestStartAt.getTime()
      ) {
        return { error: "start_too_early" as const, earliestStartAt };
      }
      const [scheduledDowngrade] = await tx
        .select({
          startsAt: userSubscriptionsTable.startsAt,
          accountIdsToKeep: userSubscriptionsTable.senderAccountIdsToKeep,
        })
        .from(userSubscriptionsTable)
        .where(
          and(
            eq(userSubscriptionsTable.userId, userId),
            eq(userSubscriptionsTable.status, "active"),
            gt(userSubscriptionsTable.startsAt, now),
          ),
        )
        .orderBy(asc(userSubscriptionsTable.startsAt))
        .limit(1);
      if (
        scheduledDowngrade?.accountIdsToKeep !== null &&
        scheduledDowngrade?.accountIdsToKeep !== undefined &&
        scheduledAt.getTime() >= scheduledDowngrade.startsAt.getTime() &&
        !scheduledDowngrade.accountIdsToKeep.includes(sender.id)
      ) {
        return { error: "sender_scheduled_for_removal" as const };
      }
      const activeNowCount = activeCampaigns.filter(
        (activeCampaign) =>
          activeCampaign.status === "sending" ||
          !activeCampaign.scheduledAt ||
          activeCampaign.scheduledAt.getTime() <= now.getTime(),
      ).length;
      if (
        scheduledAt.getTime() <= now.getTime() &&
        activeNowCount >= settings.maxConcurrentCampaigns
      ) {
        return { error: "concurrency_limit" as const };
      }

      const bouncedEmails = tx
        .select({ email: sql<string>`lower(${contactsTable.email})` })
        .from(contactsTable)
        .where(
          and(
            eq(contactsTable.userId, userId),
            eq(contactsTable.emailStatus, "bounced"),
          ),
        );
      const notBouncedAddress = notInArray(
        sql`lower(${contactsTable.email})`,
        bouncedEmails,
      );
      const memberships = isOpen
        ? await tx.select({
          id: openCampaignAudienceTable.id,
          listId: sql<string>`''`,
          email: openCampaignAudienceTable.email,
          firstName: openCampaignAudienceTable.firstName,
          lastName: openCampaignAudienceTable.lastName,
          createdAt: openCampaignAudienceTable.createdAt,
        }).from(openCampaignAudienceTable).where(and(
          eq(openCampaignAudienceTable.userId, userId),
          eq(openCampaignAudienceTable.campaignId, campaign.id),
          sql`NOT EXISTS (SELECT 1 FROM ${campaignEmailSuppressionsTable} s WHERE s.user_id = ${userId} AND s.email = lower(${openCampaignAudienceTable.email}))`,
          sql`NOT EXISTS (SELECT 1 FROM ${contactsTable} c WHERE c.user_id = ${userId} AND lower(c.email) = lower(${openCampaignAudienceTable.email}) AND (c.subscribed = false OR c.email_status IN ('bounced', 'unsubscribed')))`,
        )).orderBy(asc(openCampaignAudienceTable.createdAt), asc(openCampaignAudienceTable.id))
        : campaign.parentCampaignId
        ? await tx
        .select({
          id: contactsTable.id,
          listId: sql<string>`${listIds[0]}`,
          email: contactsTable.email,
          firstName: contactsTable.firstName,
          lastName: contactsTable.lastName,
          createdAt: contactsTable.createdAt,
        })
        .from(emailCampaignRecipientsTable)
        .innerJoin(contactsTable, and(
          eq(contactsTable.id, emailCampaignRecipientsTable.contactId),
          eq(contactsTable.userId, userId),
          eq(contactsTable.subscribed, true),
          or(isNull(contactsTable.emailStatus), ne(contactsTable.emailStatus, "bounced")),
          notBouncedAddress,
        ))
        .where(and(
          eq(emailCampaignRecipientsTable.userId, userId),
          eq(emailCampaignRecipientsTable.campaignId, campaign.parentCampaignId),
        ))
        .orderBy(asc(contactsTable.createdAt))
        : await tx
        .select({
          id: contactsTable.id,
          listId: contactListMembersTable.listId,
          email: contactsTable.email,
          firstName: contactsTable.firstName,
          lastName: contactsTable.lastName,
          createdAt: contactsTable.createdAt,
        })
        .from(contactListMembersTable)
        .innerJoin(
          contactsTable,
          eq(contactsTable.id, contactListMembersTable.contactId),
        )
        .where(
          and(
            eq(contactListMembersTable.userId, userId),
            inArray(contactListMembersTable.listId, listIds),
            eq(contactsTable.userId, userId),
            eq(contactsTable.subscribed, true),
            or(isNull(contactsTable.emailStatus), ne(contactsTable.emailStatus, "bounced")),
            notBouncedAddress,
          ),
        )
        .orderBy(asc(contactsTable.createdAt));
      const excludedContactIds = new Set(campaign.excludedContactIds ?? []);
      const eligibleMemberships = campaign.parentCampaignId
        ? memberships
        : memberships.filter((recipient) => !excludedContactIds.has(recipient.id));
      const eligibleRecipients = campaign.parentCampaignId
        ? eligibleMemberships
        : isOpen ? eligibleMemberships : uniqueCampaignRecipients(eligibleMemberships, listIds);
      const sourceRecipients = campaign.parentCampaignId
        ? await tx.select({
          contactId: emailCampaignRecipientsTable.contactId,
          email: emailCampaignRecipientsTable.email,
          variantAssignment: emailCampaignRecipientsTable.variantAssignment,
        }).from(emailCampaignRecipientsTable).where(and(
          eq(emailCampaignRecipientsTable.userId, userId),
          eq(emailCampaignRecipientsTable.campaignId, campaign.parentCampaignId),
        ))
        : [];
      const sourceAssignmentByContact = new Map(
        sourceRecipients
          .filter((recipient) => recipient.contactId)
          .map((recipient) => [recipient.contactId!, recipient.variantAssignment]),
      );
      const sourceAssignmentByEmail = new Map(
        sourceRecipients.map((recipient) => [
          recipient.email.trim().toLowerCase(),
          recipient.variantAssignment,
        ]),
      );
      const followUpAssignments = eligibleRecipients.map((recipient) =>
        sourceAssignmentByContact.get(isOpen ? "" : recipient.id) ??
        sourceAssignmentByEmail.get(recipient.email.trim().toLowerCase()),
      );
      if (
        campaign.parentCampaignId &&
        followUpAssignments.some((assignment) => !assignment)
      ) {
        return { error: "followup_assignment_missing" as const };
      }
      if (isOpen) {
        // Enforce against the entire upload, not just its currently eligible subset.
        const uploaded = await tx.select().from(openCampaignAudienceTable).where(and(
          eq(openCampaignAudienceTable.userId, userId), eq(openCampaignAudienceTable.campaignId, campaign.id),
        ));
        const followUpError = await openFollowUpAudienceError(userId, campaign.parentCampaignId, uploaded, tx);
        if (followUpError) return { error: "followup_audience" as const, message: followUpError };
        if (uploaded.length > (openAllowance?.recipientLimit ?? 0)) return { error: "open_allowance" as const, message: `Your package allows at most ${openAllowance?.recipientLimit ?? 0} recipients per open campaign.` };
        const error = openCampaignPlaceholderError(uploaded, JSON.stringify([variants, campaign.textBody, campaign.htmlBody]), campaign.placeholderFallbacks);
        if (error) return { error: "open_allowance" as const, message: error };
      }
      if (eligibleRecipients.length === 0) return { error: "empty_list" as const };
      if (eligibleRecipients.length > settings.maxCampaignSize) {
        return { error: "campaign_size_limit" as const };
      }

      const [queuedCampaign] = await tx
        .update(emailCampaignsTable)
        .set({
          status: "queued",
          ...(isOpen && !campaign.openCampaignCountedAt ? {
            openCampaignSubscriptionId: openAllowance!.subscriptionId,
            openCampaignCountedAt: now,
          } : {}),
          senderAccountId: sender.id,
          senderEmail: sender.fromEmail,
          unsubscribeOrigin,
          queuedAt: now,
          scheduledAt,
          updatedAt: now,
        })
        .where(
          and(
            eq(emailCampaignsTable.id, campaign.id),
            eq(emailCampaignsTable.userId, userId),
            eq(emailCampaignsTable.status, "draft"),
          ),
        )
        .returning({ id: emailCampaignsTable.id });
      if (!queuedCampaign) return { error: "not_draft" as const };

      await tx.insert(emailCampaignRecipientsTable).values(
        eligibleRecipients.map((recipient, index) => ({
          campaignId: campaign.id,
          userId,
          contactId: isOpen ? null : recipient.id,
          email: recipient.email,
          firstName: recipient.firstName,
          lastName: recipient.lastName,
          variantAssignment: (() => {
            const assignment = assignCampaignVariants(
              campaign.id,
              recipient.id,
              variants,
              {
                subject: settings.subjectVariantMinimum,
                greeting: settings.greetingVariantMinimum,
                signature: settings.signatureVariantMinimum,
              },
            );
            const original = followUpAssignments[index];
            return original
              ? inheritFollowUpSubjectAssignment(assignment, original)
              : assignment;
          })(),
          nextAttemptAt: scheduledAt,
        })),
      );
      return { campaignId: campaign.id };
    });

    if ("error" in outcome) {
      if (outcome.error === "open_allowance") {
        res.status(409).json({ error: outcome.message, code: "OPEN_CAMPAIGN_ALLOWANCE" }); return;
      }
      if (outcome.error === "not_found") {
        res.status(404).json({ error: "Campaign not found.", code: "CAMPAIGN_NOT_FOUND" });
      } else if (outcome.error === "placeholder_fallback") {
        res.status(400).json({ error: outcome.message, code: "PLACEHOLDER_FALLBACK_REQUIRED" });
      } else if (outcome.error === "followup_audience") {
        res.status(409).json({ error: outcome.message, code: "FOLLOW_UP_AUDIENCE_INVALID" });
      } else if (outcome.error === "followup_assignment_missing") {
        res.status(409).json({
          error: "A recipient subject assignment from the original campaign could not be found. Refresh the draft before queueing this follow-up.",
          code: "FOLLOW_UP_SUBJECT_ASSIGNMENT_MISSING",
        });
      } else if (outcome.error === "followup_parent_pending") {
        res.status(409).json({ error: "A follow-up can be queued only after the primary campaign has completed.", code: "FOLLOW_UP_PRIMARY_NOT_COMPLETED" });
      } else if (outcome.error === "followup_too_early") {
        res.status(409).json({ error: `A follow-up may start no earlier than ${outcome.earliestStartAt.toISOString()}.`, code: "FOLLOW_UP_START_TOO_EARLY", earliestStartAt: outcome.earliestStartAt.toISOString() });
      } else if (outcome.error === "not_draft") {
        res.status(409).json({
          error: "Only draft campaigns can be queued.",
          code: "CAMPAIGN_NOT_SENDABLE",
        });
      } else if (outcome.error === "profanity") {
        res.status(422).json({
          error: `The platform policy blocks content in these campaign fields: ${describeBlockedCampaignFields(outcome.fields)}. Edit the draft before sending.`,
          code: "PROFANITY_BLOCKED",
          fields: outcome.fields,
        });
      } else if (outcome.error === "variant_limits") {
        res.status(400).json({
          error: outcome.message,
          code: "INVALID_CAMPAIGN_VARIANTS",
        });
      } else if (outcome.error === "unsubscribe_origin") {
        res.status(503).json({
          error: "Configure the public Mailflow URL before queueing a campaign so recipients can unsubscribe.",
          code: "UNSUBSCRIBE_ORIGIN_UNAVAILABLE",
        });
      } else if (outcome.error === "sender_not_ready") {
        res.status(400).json({
          error: "Save and successfully test your sending identity before sending a campaign.",
          code: "SENDER_NOT_READY",
        });
      } else if (outcome.error === "sender_limit") {
        res.status(409).json({
          error: `Your current package allows ${outcome.limit} SMTP sender account${outcome.limit === 1 ? "" : "s"}.`,
          code: "SENDER_ACCOUNT_LIMIT_EXCEEDED",
        });
      } else if (outcome.error === "sender_scheduled_for_removal") {
        res.status(409).json({
          error: "This campaign is scheduled to start after the selected sender account is removed. Choose an account you plan to keep or an earlier start time.",
          code: "SENDER_ACCOUNT_SCHEDULED_FOR_REMOVAL",
        });
      } else if (outcome.error === "list_missing") {
        res.status(400).json({
          error: "Choose an active contact list from your workspace.",
          code: "INVALID_CONTACT_LIST",
        });
      } else if (outcome.error === "empty_list") {
        res.status(400).json({
          error: "The selected list has no subscribed contacts.",
          code: "EMPTY_CONTACT_LIST",
        });
      } else if (outcome.error === "campaign_size_limit") {
        res.status(429).json({
          error: "This campaign exceeds the platform campaign size limit.",
          code: "CAMPAIGN_SIZE_LIMIT",
        });
      } else if (outcome.error === "start_too_early") {
        res.status(409).json({
          error: `The campaign cannot start before ${outcome.earliestStartAt.toISOString()}.`,
          code: "CAMPAIGN_START_TOO_EARLY",
          earliestStartAt: outcome.earliestStartAt.toISOString(),
        });
      } else {
        res.status(429).json({
          error: "Your workspace already has the maximum number of active campaigns.",
          code: "CONCURRENT_CAMPAIGN_LIMIT",
        });
      }
      return;
    }
    const [campaign] = (await campaignPayloads(userId)).filter(
      (item) => item.id === outcome.campaignId,
    );
    res.status(202).json(SendCampaignResponse.parse(campaign));
  },
);

router.get("/dashboard/analytics", requireUserRole, async (req, res): Promise<void> => {
  const parsed = GetUserDashboardAnalyticsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({
      error: "Choose a valid date range and campaign page.",
      code: "INVALID_DASHBOARD_ANALYTICS_QUERY",
    });
    return;
  }

  const { from, to, page, pageSize } = parsed.data;
  const toUtcDate = (value: string): Date | null => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
      ? null
      : date;
  };
  const fromDate = toUtcDate(from);
  const toDate = toUtcDate(to);
  if (!fromDate || !toDate) {
    res.status(400).json({
      error: "Start and end dates must be valid calendar dates.",
      code: "INVALID_DASHBOARD_ANALYTICS_DATE",
    });
    return;
  }
  if (toDate < fromDate) {
    res.status(400).json({
      error: "The end date must be on or after the start date.",
      code: "INVALID_DASHBOARD_ANALYTICS_ORDER",
    });
    return;
  }

  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  const dayCount = Math.floor((toDate.getTime() - fromDate.getTime()) / millisecondsPerDay) + 1;
  if (dayCount > 180) {
    res.status(400).json({
      error: "Dashboard date ranges cannot exceed 180 calendar days.",
      code: "DASHBOARD_ANALYTICS_RANGE_TOO_LARGE",
    });
    return;
  }

  const dateKey = (date: Date) => date.toISOString().slice(0, 10);
  const normalizeDateKey = (value: string | Date) =>
    value instanceof Date ? dateKey(value) : String(value).slice(0, 10);
  const addDays = (date: Date, days: number) =>
    new Date(date.getTime() + days * millisecondsPerDay);
  const previousFromDate = addDays(fromDate, -dayCount);
  const previousToDate = addDays(fromDate, -1);
  const previousFrom = dateKey(previousFromDate);
  const previousTo = dateKey(previousToDate);
  const rangeFrom = previousFrom;
  const rangeTo = to;
  const timeZone = req.authUser!.timezone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
  } catch {
    res.status(400).json({
      error: "The timezone saved on this account is invalid. Update the profile timezone and retry.",
      code: "DASHBOARD_TIMEZONE_INVALID",
    });
    return;
  }

  const userId = req.authUser!.id;
  const campaignLocalDate = sql<Date>`(${emailCampaignsTable.createdAt} AT TIME ZONE ${timeZone})::date`;
  const contactLocalDate = sql<Date>`(${contactsTable.createdAt} AT TIME ZONE ${timeZone})::date`;
  const campaignDateRange = (start: string, end: string) =>
    and(
      gte(emailCampaignsTable.createdAt, accountLocalDateStartUtc(start, timeZone)),
      lt(emailCampaignsTable.createdAt, accountLocalDateStartUtc(addCalendarDateDays(end, 1), timeZone)),
    );
  const contactDateRange = (start: string, end: string) =>
    and(
      gte(contactsTable.createdAt, accountLocalDateStartUtc(start, timeZone)),
      lt(contactsTable.createdAt, accountLocalDateStartUtc(addCalendarDateDays(end, 1), timeZone)),
    );
  const inCombinedPeriod = campaignDateRange(rangeFrom, rangeTo);

  const [
    campaignCountRows,
    campaignRecipientRowsByDay,
    contactRowsByDay,
    recipientSignalRowsByDay,
    campaignTotalRow,
    campaignPage,
  ] = await Promise.all([
    db
      .select({
        date: sql<string>`${campaignLocalDate}`.as("date"),
        value: count(),
      })
      .from(emailCampaignsTable)
      .where(and(eq(emailCampaignsTable.userId, userId), inCombinedPeriod))
      .groupBy(sql.raw('"date"')),
    db
      .select({
        date: sql<string>`${campaignLocalDate}`.as("date"),
        value: count(emailCampaignRecipientsTable.id),
      })
      .from(emailCampaignsTable)
      .leftJoin(
        emailCampaignRecipientsTable,
        and(
          eq(emailCampaignRecipientsTable.campaignId, emailCampaignsTable.id),
          eq(emailCampaignRecipientsTable.userId, userId),
        ),
      )
      .where(and(eq(emailCampaignsTable.userId, userId), inCombinedPeriod))
      .groupBy(sql.raw('"date"')),
    db
      .select({
        date: sql<string>`${contactLocalDate}`.as("date"),
        value: count(),
      })
      .from(contactsTable)
      .where(
        and(
          eq(contactsTable.userId, userId),
          contactDateRange(rangeFrom, rangeTo),
        ),
      )
      .groupBy(sql.raw('"date"')),
    db
      .select({
        date: sql<string>`${campaignLocalDate}`.as("date"),
        status: emailCampaignRecipientsTable.status,
        reportOutcome: emailCampaignRecipientsTable.reportOutcome,
        value: count(),
      })
      .from(emailCampaignsTable)
      .innerJoin(
        emailCampaignRecipientsTable,
        and(
          eq(emailCampaignRecipientsTable.campaignId, emailCampaignsTable.id),
          eq(emailCampaignRecipientsTable.userId, userId),
        ),
      )
      .where(and(eq(emailCampaignsTable.userId, userId), inCombinedPeriod))
      .groupBy(
        sql.raw('"date"'),
        emailCampaignRecipientsTable.status,
        emailCampaignRecipientsTable.reportOutcome,
      ),
    db
      .select({ value: count() })
      .from(emailCampaignsTable)
      .where(
        and(
          eq(emailCampaignsTable.userId, userId),
          campaignDateRange(from, to),
        ),
      )
      .then((rows) => rows[0]),
    db
      .select({
        id: emailCampaignsTable.id,
        name: emailCampaignsTable.name,
        status: emailCampaignsTable.status,
        createdAt: emailCampaignsTable.createdAt,
        queuedAt: emailCampaignsTable.queuedAt,
        completedAt: emailCampaignsTable.completedAt,
      })
      .from(emailCampaignsTable)
      .where(
        and(
          eq(emailCampaignsTable.userId, userId),
          campaignDateRange(from, to),
        ),
      )
      .orderBy(desc(emailCampaignsTable.createdAt), desc(emailCampaignsTable.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
  ]);

  const currentCampaignTotal = Number(campaignTotalRow?.value ?? 0);
  const totalPages = Math.ceil(currentCampaignTotal / pageSize);
  const effectivePage = Math.min(page, Math.max(1, totalPages));
  const campaignsOnPage =
    effectivePage === page
      ? campaignPage
      : await db
          .select({
            id: emailCampaignsTable.id,
            name: emailCampaignsTable.name,
            status: emailCampaignsTable.status,
            createdAt: emailCampaignsTable.createdAt,
            queuedAt: emailCampaignsTable.queuedAt,
            completedAt: emailCampaignsTable.completedAt,
          })
          .from(emailCampaignsTable)
          .where(
            and(
              eq(emailCampaignsTable.userId, userId),
              campaignDateRange(from, to),
            ),
          )
          .orderBy(desc(emailCampaignsTable.createdAt), desc(emailCampaignsTable.id))
          .limit(pageSize)
          .offset((effectivePage - 1) * pageSize);

  type DashboardTotals = {
    campaignsCreated: number;
    campaignRecipients: number;
    smtpAccepted: number;
    bounced: number;
    suppressed: number;
    queuedOrSending: number;
    unknown: number;
    contactsAdded: number;
  };
  const emptyTotals = (): DashboardTotals => ({
    campaignsCreated: 0,
    campaignRecipients: 0,
    smtpAccepted: 0,
    bounced: 0,
    suppressed: 0,
    queuedOrSending: 0,
    unknown: 0,
    contactsAdded: 0,
  });
  const currentTotals = emptyTotals();
  const previousTotals = emptyTotals();
  const combinedStart = new Map<string, "current" | "previous">();
  const trend = new Map<
    string,
    { date: string; campaignsCreated: number; recipients: number; contactsAdded: number }
  >();
  for (let offset = 0; offset < dayCount; offset += 1) {
    const key = dateKey(addDays(fromDate, offset));
    combinedStart.set(key, "current");
    trend.set(key, { date: key, campaignsCreated: 0, recipients: 0, contactsAdded: 0 });
  }
  for (let offset = 0; offset < dayCount; offset += 1) {
    combinedStart.set(dateKey(addDays(previousFromDate, offset)), "previous");
  }

  for (const row of campaignCountRows) {
    const rowDate = normalizeDateKey(row.date);
    const target = combinedStart.get(rowDate) === "current" ? currentTotals : previousTotals;
    target.campaignsCreated += Number(row.value);
    const point = trend.get(rowDate);
    if (point) point.campaignsCreated += Number(row.value);
  }
  for (const row of campaignRecipientRowsByDay) {
    const rowDate = normalizeDateKey(row.date);
    const target = combinedStart.get(rowDate) === "current" ? currentTotals : previousTotals;
    target.campaignRecipients += Number(row.value);
    const point = trend.get(rowDate);
    if (point) point.recipients += Number(row.value);
  }
  for (const row of contactRowsByDay) {
    const rowDate = normalizeDateKey(row.date);
    const target = combinedStart.get(rowDate) === "current" ? currentTotals : previousTotals;
    target.contactsAdded += Number(row.value);
    const point = trend.get(rowDate);
    if (point) point.contactsAdded += Number(row.value);
  }
  for (const row of recipientSignalRowsByDay) {
    const rowDate = normalizeDateKey(row.date);
    const target = combinedStart.get(rowDate) === "current" ? currentTotals : previousTotals;
    const value = Number(row.value);
    if (row.status === "delivered") target.smtpAccepted += value;
    if (
      row.status === "bounced" ||
      row.reportOutcome === "bounced" ||
      row.reportOutcome === "failed"
    ) {
      target.bounced += value;
    }
    if (row.status === "suppressed") target.suppressed += value;
    if (row.status === "queued" || row.status === "sending") {
      target.queuedOrSending += value;
    }
    if (row.status === "unknown") target.unknown += value;
  }

  const outcomeSignals = [
    { key: "smtpAccepted" as const, label: "SMTP accepted", count: currentTotals.smtpAccepted },
    { key: "bounced" as const, label: "Bounced or failed", count: currentTotals.bounced },
    { key: "suppressed" as const, label: "Suppressed", count: currentTotals.suppressed },
    { key: "queuedOrSending" as const, label: "Queued or sending", count: currentTotals.queuedOrSending },
    { key: "unknown" as const, label: "Unknown outcome", count: currentTotals.unknown },
  ];

  const pageCampaignRecipientRows = campaignsOnPage.length
    ? await db
        .select({
          campaignId: emailCampaignRecipientsTable.campaignId,
          status: emailCampaignRecipientsTable.status,
          reportOutcome: emailCampaignRecipientsTable.reportOutcome,
          value: count(),
        })
        .from(emailCampaignRecipientsTable)
        .where(
          and(
            eq(emailCampaignRecipientsTable.userId, userId),
            inArray(
              emailCampaignRecipientsTable.campaignId,
              campaignsOnPage.map((campaign) => campaign.id),
            ),
          ),
        )
        .groupBy(
          emailCampaignRecipientsTable.campaignId,
          emailCampaignRecipientsTable.status,
          emailCampaignRecipientsTable.reportOutcome,
        )
    : [];
  const campaignCounts = new Map<string, DashboardTotals>();
  for (const row of pageCampaignRecipientRows) {
    const target = campaignCounts.get(row.campaignId) ?? {
      campaignsCreated: 0,
      campaignRecipients: 0,
      smtpAccepted: 0,
      bounced: 0,
      suppressed: 0,
      queuedOrSending: 0,
      unknown: 0,
      contactsAdded: 0,
    };
    const value = Number(row.value);
    target.campaignRecipients += value;
    if (row.status === "delivered") target.smtpAccepted += value;
    if (
      row.status === "bounced" ||
      row.reportOutcome === "bounced" ||
      row.reportOutcome === "failed"
    ) {
      target.bounced += value;
    }
    if (row.status === "suppressed") target.suppressed += value;
    if (row.status === "queued" || row.status === "sending") {
      target.queuedOrSending += value;
    }
    if (row.status === "unknown") target.unknown += value;
    campaignCounts.set(row.campaignId, target);
  }

  res.json(GetUserDashboardAnalyticsResponse.parse({
    period: { from, to, previousFrom, previousTo, timezone: timeZone },
    totals: currentTotals,
    previousTotals,
    trend: Array.from(trend.values()),
    recipientOutcomes: outcomeSignals,
    campaigns: campaignsOnPage.map((campaign) => {
      const countsForCampaign = campaignCounts.get(campaign.id) ?? emptyTotals();
      return {
        ...campaign,
        recipients: countsForCampaign.campaignRecipients,
        smtpAccepted: countsForCampaign.smtpAccepted,
        bounced: countsForCampaign.bounced,
        suppressed: countsForCampaign.suppressed,
        queuedOrSending: countsForCampaign.queuedOrSending,
        unknown: countsForCampaign.unknown,
      };
    }),
    pagination: {
      page: effectivePage,
      pageSize,
      totalCampaigns: currentCampaignTotal,
      totalPages,
    },
    generatedAt: new Date().toISOString(),
  }));
});

router.get("/dashboard", requireUserRole, async (req, res): Promise<void> => {
  const userId = req.authUser!.id;
  const settings = await getPlatformSettings();
  const now = new Date();
  const hourStart = new Date(now.getTime() - 60 * 60 * 1000);
  const [
    { subscription },
    [contactCount],
    [companyCount],
    [listCount],
    senderAccounts,
    amountSpentRows,
    lifecycleStageRows,
    leadStatusRows,
    contactFieldOptions,
    [campaignCountRow],
    [queuedCampaignCountRow],
    campaignRows,
  ] = await Promise.all([
    getCurrentSubscriptionForUser(userId),
    db
      .select({ value: count() })
      .from(contactsTable)
      .where(eq(contactsTable.userId, userId)),
    db
      .select({ value: count() })
      .from(companiesTable)
      .where(eq(companiesTable.userId, userId)),
    db
      .select({ value: count() })
      .from(contactListsTable)
      .where(
        and(
          eq(contactListsTable.userId, userId),
          eq(contactListsTable.active, true),
        ),
      ),
    db
      .select({
        id: tenantSendingConfigurationTable.id,
        verifiedAt: tenantSendingConfigurationTable.verifiedAt,
        connectionCheckStatus: tenantSendingConfigurationTable.connectionCheckStatus,
      })
      .from(tenantSendingConfigurationTable)
      .where(eq(tenantSendingConfigurationTable.userId, userId))
      .orderBy(desc(tenantSendingConfigurationTable.isPrimary), asc(tenantSendingConfigurationTable.createdAt)),
    db
      .select({
        currency: paymentsTable.currency,
        amountMinor: sum(paymentsTable.amountMinor),
      })
      .from(paymentsTable)
      .where(
        and(
          eq(paymentsTable.userId, userId),
          eq(paymentsTable.status, "captured"),
        ),
      )
      .groupBy(paymentsTable.currency)
      .orderBy(asc(paymentsTable.currency)),
    db
      .select({
        value: contactsTable.lifecycleStage,
        count: count(),
      })
      .from(contactsTable)
      .where(eq(contactsTable.userId, userId))
      .groupBy(contactsTable.lifecycleStage),
    db
      .select({
        value: contactsTable.leadStatus,
        count: count(),
      })
      .from(contactsTable)
      .where(eq(contactsTable.userId, userId))
      .groupBy(contactsTable.leadStatus),
    db
      .select({
        fieldKey: contactFieldOptionsTable.fieldKey,
        optionValue: contactFieldOptionsTable.value,
      })
      .from(contactFieldOptionsTable)
      .where(
        and(
          eq(contactFieldOptionsTable.userId, userId),
          inArray(contactFieldOptionsTable.fieldKey, [
            "lifecycleStage",
            "leadStatus",
          ]),
        ),
      )
      .orderBy(
        asc(contactFieldOptionsTable.fieldKey),
        asc(contactFieldOptionsTable.normalizedValue),
      ),
    db
      .select({ value: count() })
      .from(emailCampaignsTable)
      .where(eq(emailCampaignsTable.userId, userId)),
    db
      .select({ value: count() })
      .from(emailCampaignsTable)
      .where(
        and(
          eq(emailCampaignsTable.userId, userId),
          isNotNull(emailCampaignsTable.queuedAt),
        ),
      ),
    db
      .select({
        id: emailCampaignsTable.id,
        senderAccountId: emailCampaignsTable.senderAccountId,
        name: emailCampaignsTable.name,
        status: emailCampaignsTable.status,
        queuedAt: emailCampaignsTable.queuedAt,
        completedAt: emailCampaignsTable.completedAt,
        updatedAt: emailCampaignsTable.updatedAt,
      })
      .from(emailCampaignsTable)
      .where(eq(emailCampaignsTable.userId, userId))
      .orderBy(desc(emailCampaignsTable.updatedAt))
      .limit(5),
  ]);

  const sender = senderAccounts[0];
  const contacts = contactCount?.value ?? 0;
  const companies = companyCount?.value ?? 0;
  const activeLists = listCount?.value ?? 0;
  const campaigns = campaignRows;
  const campaignIds = campaigns.map((campaign) => campaign.id);
  const attemptSenderAccountExpression =
    sql<string | null>`coalesce(${emailSendAttemptsTable.senderAccountId}, ${emailCampaignsTable.senderAccountId})`;
  const [campaignRecipientRows, campaignAttemptRows] =
    campaignIds.length > 0
      ? await Promise.all([
          db
            .select({
              campaignId: emailCampaignRecipientsTable.campaignId,
              status: emailCampaignRecipientsTable.status,
              reportOutcome: emailCampaignRecipientsTable.reportOutcome,
              value: count(),
            })
            .from(emailCampaignRecipientsTable)
            .where(
              and(
                eq(emailCampaignRecipientsTable.userId, userId),
                inArray(emailCampaignRecipientsTable.campaignId, campaignIds),
              ),
            )
            .groupBy(
              emailCampaignRecipientsTable.campaignId,
              emailCampaignRecipientsTable.status,
              emailCampaignRecipientsTable.reportOutcome,
            ),
          db
            .select({
              senderAccountId: attemptSenderAccountExpression,
              value: count(),
            })
            .from(emailSendAttemptsTable)
            .leftJoin(
              emailCampaignRecipientsTable,
              eq(
                emailCampaignRecipientsTable.id,
                emailSendAttemptsTable.recipientId,
              ),
            )
            .leftJoin(
              emailCampaignsTable,
              eq(
                emailCampaignsTable.id,
                emailCampaignRecipientsTable.campaignId,
              ),
            )
            .where(
              and(
                eq(emailSendAttemptsTable.userId, userId),
                gte(emailSendAttemptsTable.attemptedAt, hourStart),
              ),
            )
            .groupBy(attemptSenderAccountExpression),
        ])
      : [[], []];
  const countsByCampaign = new Map<
    string,
    {
      recipients: number;
      queued: number;
      delivered: number;
      bounced: number;
      suppressed: number;
      unknown: number;
    }
  >();
  for (const row of campaignRecipientRows) {
    const countsForCampaign = countsByCampaign.get(row.campaignId) ?? {
      recipients: 0,
      queued: 0,
      delivered: 0,
      bounced: 0,
      suppressed: 0,
      unknown: 0,
    };
    const value = Number(row.value);
    countsForCampaign.recipients += value;
    if (row.status === "queued" || row.status === "sending") {
      countsForCampaign.queued += value;
    }
    if (row.status === "delivered") {
      countsForCampaign.delivered += value;
    }
    if (
      row.status === "bounced" ||
      row.reportOutcome === "bounced" ||
      row.reportOutcome === "failed"
    ) {
      countsForCampaign.bounced += value;
    }
    if (row.status === "suppressed") {
      countsForCampaign.suppressed += value;
    }
    if (row.status === "unknown") {
      countsForCampaign.unknown += value;
    }
    countsByCampaign.set(row.campaignId, countsForCampaign);
  }
  const attemptsBySender = new Map<string, number>();
  for (const row of campaignAttemptRows) {
    const senderAccountId = row.senderAccountId ?? sender?.id ?? "";
    attemptsBySender.set(
      senderAccountId,
      (attemptsBySender.get(senderAccountId) ?? 0) + Number(row.value),
    );
  }
  const dashboardCampaigns = campaigns.map((campaign) => {
    const countsForCampaign = countsByCampaign.get(campaign.id) ?? {
      recipients: 0,
      queued: 0,
      delivered: 0,
      bounced: 0,
      suppressed: 0,
      unknown: 0,
    };
    const senderAccountId = campaign.senderAccountId ?? sender?.id ?? null;
    const attemptsThisHour = senderAccountId
      ? attemptsBySender.get(senderAccountId) ?? 0
      : 0;
    const isActive =
      campaign.status === "queued" || campaign.status === "sending";
    return {
      ...campaign,
      ...countsForCampaign,
      attemptsThisHour,
      remainingThisHour: isActive
        ? Math.min(
            countsForCampaign.queued,
            Math.max(0, settings.defaultEmailsPerHour - attemptsThisHour),
          )
        : 0,
      hourlyLimit: settings.defaultEmailsPerHour,
    };
  });
  const buildContactSegments = (
    rows: Array<{ value: string | null; count: number }>,
    fieldKey: "lifecycleStage" | "leadStatus",
  ) => {
    const counts = new Map<string, number>();
    for (const option of contactFieldOptions) {
      if (option.fieldKey === fieldKey) counts.set(option.optionValue, 0);
    }
    counts.set("Not set", counts.get("Not set") ?? 0);
    for (const row of rows) {
      const value = row.value?.trim() || "Not set";
      counts.set(value, (counts.get(value) ?? 0) + Number(row.count));
    }
    return Array.from(counts, ([value, count]) => ({ value, count }));
  };
  const setupChecklist = {
    profile: Boolean(
      req.authUser!.emailVerified &&
      req.authUser!.firstName.trim() &&
      req.authUser!.lastName.trim() &&
      req.authUser!.username.trim(),
    ),
    emailSetup: senderAccounts.some(
      (sender) =>
        Boolean(sender.verifiedAt) || sender.connectionCheckStatus === "success",
    ),
    contact: contacts > 0,
    list: activeLists > 0,
    campaignQueued: Number(queuedCampaignCountRow?.value ?? 0) > 0,
  };
  const setupStepsCompleted = Object.values(setupChecklist).filter(Boolean).length;
  res.json(GetUserDashboardResponse.parse({
    subscriptionStatus:
      subscription?.status === "active"
        ? "active"
        : subscription?.status === "expired"
          ? "expired"
          : "inactive",
    contacts,
    companies,
    activeLists,
    amountSpentByCurrency: amountSpentRows.map((row) => ({
      currency: row.currency,
      amountMinor: Number(row.amountMinor ?? 0),
    })),
    lifecycleStages: buildContactSegments(
      lifecycleStageRows,
      "lifecycleStage",
    ),
    leadStatuses: buildContactSegments(leadStatusRows, "leadStatus"),
    campaignCount: Number(campaignCountRow?.value ?? 0),
    campaigns: dashboardCampaigns,
    setupChecklist,
    setupStepsCompleted,
    setupStepsTotal: 5,
  }));
});

export default router;