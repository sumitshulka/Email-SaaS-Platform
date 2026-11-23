import { type CSSProperties, type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { Link, Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import { useForm } from 'react-hook-form';
import {
  Activity, ArrowDownLeft, ArrowRight, ArrowUpRight, BadgeCheck, Bell, BrainCircuit, Check, Eye, EyeOff,
  ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Clock3, CreditCard, Gauge, KeyRound, LoaderCircle,
  LockKeyhole, LogOut, Menu, Package, Search, Send, Settings2, ShieldCheck, SlidersHorizontal, ReceiptText,
  Trash2, UserRound, Users, Building2, LifeBuoy, X, Power, FilePlus2, Layers3, ListFilter,
} from 'lucide-react';
import {
  AUTH_SESSION_EXPIRED_EVENT, getGetAdminDashboardQueryKey, getGetAdminSettingsQueryKey, getGetApplicationEmailSettingsQueryKey, getGetCurrentSubscriptionQueryKey, getGetMaintenanceStatusQueryKey, getGetPasswordPolicyQueryKey, getListEmailTemplatesQueryKey, getListInactiveUsersQueryKey,
  getGetCurrentUserQueryKey, getGetUserDashboardQueryKey, getListAdminUsersQueryKey,
  getGetUserNotificationsQueryKey, useGetUserNotifications, useMarkUserNotificationRead,
  useChangePassword, useDeleteAdminUser, useGetAdminDashboard, useGetAdminSettings, useGetPasswordPolicy, useGetUserDashboard,
  useGetApplicationEmailSettings, useGetCurrentUser, useGetMaintenanceStatus, useListAdminUsers, useListEmailTemplates, useListInactiveUsers,
  useGetCurrentSubscription,
  useLogin, useLogout, useRegister, useRequestPasswordReset, useResetPassword,
  usePreviewBlockedTerms, useSendApplicationEmailTest, useUpdateAdminSettings, useUpdateAdminUserStatus, useCreateEmailTemplate, useUpdateEmailTemplate, useDeleteEmailTemplate, useSendInactivityNotice, useRemoveInactiveUser,
  useUpdateApplicationEmailSettings, useUpdateProfile, useVerifyRegistrationEmail,
  useListAvailableSubscriptionPackages,
} from '@workspace/api-client-react';
import type { AdminUser, ApplicationEmailSettingsInput, AuthUser, BlockedTermPreviewResult, PlatformSettingsInput, EmailTemplate, InactiveUser } from '@workspace/api-client-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ErrorBoundary } from '@/components/error-boundary';
import { ConfirmActionDialog } from '@/components/confirm-action-dialog';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Form } from '@/components/ui/form';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { MailflowBrand } from '@/components/brand';
import { TaskoneAttributionFooter } from '@/components/taskone-footer';
import { RichTextEditor } from '@/components/rich-text-editor';
import AdminBillingPage, { AdminPackagesPage } from '@/pages/admin-billing';
import AdminNotificationsPage, { NotificationsPage } from '@/pages/notifications';
import AdminGoogleOAuthPage from '@/pages/admin-google-oauth';
import AdminAIProviderPage from '@/pages/admin-ai-provider';
import TenantAIProviderPage from '@/pages/tenant-ai-provider';
import AdminContactIntentPage from '@/pages/admin-contact-intent';
import { AdminGlobalCompaniesPage } from '@/pages/admin-global-companies';
import { AdminCompanyIntelligencePage } from '@/pages/admin-company-intelligence';
import { AdminMicrosoftOAuthSettings } from '@/components/admin-microsoft-oauth';
import { AdminApiErrorDiagnosticsPanel } from '@/components/admin-api-error-diagnostics';
import AdminObjectStoragePage from '@/pages/admin-object-storage';
import AdminFinancePage from '@/pages/finance';
import AdminSubscriptionRequestsPage from '@/pages/subscription-requests';
import { AdminSupportTicketsPage, SupportTicketsPage } from '@/pages/support';
import { MarketingHomePage, PackageCheckoutPage, PublicFeaturesPage, PublicPricingPage } from '@/pages/marketing';
import { PrivacyPolicyPage, ShippingRefundPage, TermsAndConditionsPage } from '@/pages/legal';
import { CampaignDashboardPage, CampaignsPage, ContactsPage, ListsPage, SendingSettingsPage } from '@/pages/sending';
import CampaignDateRangeReportPage from '@/pages/campaign-date-range-report';
import { CampaignUnsubscribePage } from '@/pages/unsubscribe';
import ContactFieldSettingsPage from '@/pages/contact-field-settings';
import { trackPackageCheckoutRegistrationCompleted, trackRegistrationSucceeded, trackVerifiedSignupSucceeded } from '@/lib/analytics';
import { ProspectAnalyticsOverview } from '@/components/prospect-analytics-overview';
import UserDashboardAnalytics from '@/components/user-dashboard-analytics';
import { FollowUpsTodayPanel, ProspectFollowUpsPage } from '@/pages/prospect-follow-ups';
import { clearPackageCheckoutCredentials, getPackageCheckoutTerms, getVerifiedPackageCheckout } from '@/lib/package-checkout';
import { ContactDetailPage } from '@/pages/contact-detail';
import ContactReportPage from '@/pages/contact-report';
import { CompaniesPage } from '@/pages/companies';
import { CompanyDetailPage } from '@/pages/company-detail';
import { ProspectsPage, NewProspectPage, ProspectDetailPage, ProspectProductsPage, ProspectStagesPage, ProspectActionsPage, ProspectCurrenciesPage } from '@/pages/prospects';
import { AdminGlobalCompanyDetailPage } from '@/pages/admin-global-company-detail';
import PlansPage from '@/pages/plans';
import ReportWorkareaPage from '@/pages/report-workarea';
import NotFound from '@/pages/not-found';
import './index.css';

const client = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 20_000, refetchOnWindowFocus: false } } });
const SUPPORT_TICKET_RETURN_KEY = 'mailflow-support-ticket-return';
const USER_INACTIVITY_TIMEOUT_MS = 20 * 60 * 1000;
const ACTIVITY_STORAGE_SYNC_MS = 5_000;
const userActivityStorageKey = (userId: string) => `mailflow:last-activity:${userId}`;
function readUserActivity(userId: string): number | null {
  try {
    const value = Number(window.localStorage.getItem(userActivityStorageKey(userId)));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}
function writeUserActivity(userId: string, at: number): void {
  try {
    window.localStorage.setItem(userActivityStorageKey(userId), String(at));
  } catch {
    // The in-tab timer still works when browser storage is unavailable.
  }
}
function clearUserActivity(userId: string): void {
  try {
    window.localStorage.removeItem(userActivityStorageKey(userId));
  } catch {
    // Storage cleanup is best-effort.
  }
}

type Fields = Record<string, string | number | boolean | string[]>;
const cn = (...s: Array<string | false | undefined>) => s.filter(Boolean).join(' ');
function getSupportTicketReturnPath() {
  const ticketId = sessionStorage.getItem(SUPPORT_TICKET_RETURN_KEY);
  return ticketId ? `/support?ticketId=${encodeURIComponent(ticketId)}` : undefined;
}
const getError = (error: unknown) => {
  if (error && typeof error === 'object' && 'message' in error) return String(error.message);
  return 'Something went wrong. Please try again.';
};
function Button({ children, onClick, type = 'button', variant = 'primary', disabled, className = '', testId, title, 'aria-label': ariaLabel }: { children: ReactNode; onClick?: () => void; type?: 'button' | 'submit'; variant?: 'primary' | 'quiet' | 'outline' | 'danger'; disabled?: boolean; className?: string; testId: string; title?: string; 'aria-label'?: string }) {
  const style = {
    primary: 'bg-[#174f99] text-white hover:bg-[#103f7e] border border-[#174f99]',
    quiet: 'bg-transparent text-[#596474] border border-transparent hover:bg-[#f4f6f8] hover:text-[#182333]',
    outline: 'bg-white text-[#283545] border border-[#d7dce3] hover:bg-[#f7f9fb]',
    danger: 'bg-white text-[#b85b20] border border-[#edc5a7] hover:bg-[#fff7f0]',
  }[variant];
  return <button data-testid={testId} type={type} title={title} aria-label={ariaLabel} onClick={onClick} disabled={disabled} className={cn('inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-4 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55', style, className)}>{children}</button>;
}
function Field({ label, value, onChange, type = 'text', placeholder, testId, required = false, hint, autoComplete, disabled = false, minLength }: { label: string; value: string | number; onChange: (v: string) => void; type?: string; placeholder?: string; testId: string; required?: boolean; hint?: string; autoComplete?: string; disabled?: boolean; minLength?: number }) {
  return <label className="block space-y-1.5"><span className="text-[12px] font-semibold text-[#344154]">{label}</span><input data-testid={testId} required={required} disabled={disabled} minLength={minLength} type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} autoComplete={autoComplete} className="h-10 w-full rounded-md border border-[#d8dde4] bg-white px-3 text-[13px] text-[#182333] outline-none transition focus:border-[#3b73b8] focus:ring-2 focus:ring-[#dbe8f7] placeholder:text-[#a0a8b3] disabled:cursor-not-allowed disabled:bg-[#f5f6f8] disabled:text-[#697584]"/>{hint && <span className="block text-[11px] leading-relaxed text-[#808a97]">{hint}</span>}</label>;
}
function usePasswordRequirement() {
  const policy = useGetPasswordPolicy({
    query: { queryKey: getGetPasswordPolicyQueryKey(), staleTime: 0, refetchOnWindowFocus: true },
  });
  const minimumLength = policy.data?.passwordMinimumLength;
  const hint = minimumLength
    ? `Use at least ${minimumLength} characters.`
    : policy.isError
      ? 'Password requirements could not be loaded. The server will enforce the current policy.'
      : 'Loading password requirements…';
  return { minimumLength, hint };
}
function SelectField({ label, value, onChange, options, testId, required = false, disabled = false }: { label: string; value: string; onChange: (v: string) => void; options: Array<string | { value: string; label: string }>; testId: string; required?: boolean; disabled?: boolean }) {
  return <label className="block space-y-1.5"><span className="text-[12px] font-semibold text-[#344154]">{label}</span><select required={required} disabled={disabled} data-testid={testId} value={value} onChange={e => onChange(e.target.value)} className="h-10 w-full rounded-md border border-[#d8dde4] bg-white px-3 text-[13px] outline-none focus:border-[#3b73b8] focus:ring-2 focus:ring-[#dbe8f7] disabled:cursor-not-allowed disabled:bg-[#f5f6f8] disabled:text-[#697584]">{options.map(option => { const optionValue = typeof option === 'string' ? option : option.value; const optionLabel = typeof option === 'string' ? (option || 'Select encryption') : option.label; return <option key={optionValue} value={optionValue}>{optionLabel}</option>; })}</select></label>;
}
function Panel({ children, className = '', style }: { children: ReactNode; className?: string; style?: CSSProperties }) { return <section style={style} className={cn('rounded-lg border border-[#e0e4e9] bg-white', className)}>{children}</section>; }
function PageHeading({ eyebrow, title, detail, trailing }: { eyebrow?: string; title: string; detail?: string; trailing?: ReactNode }) {
  return <div className="mb-7 flex flex-wrap items-end justify-between gap-4"><div>{eyebrow && <div className="mono mb-2 text-[10px] uppercase tracking-[.16em] text-[#7d8794]">{eyebrow}</div>}<h1 className="display text-[30px] font-bold leading-tight text-[#172334]">{title}</h1>{detail && <p className="mt-2 max-w-2xl text-[13px] text-[#687484]">{detail}</p>}</div>{trailing}</div>;
}
function LoadingPanel({ label = 'Loading account data' }: { label?: string }) {
  return <div className="space-y-5" aria-label={label}><div className="h-8 w-52 animate-pulse rounded bg-[#edf0f3]"/><div className="grid gap-4 md:grid-cols-3"><div className="h-32 animate-pulse rounded-lg bg-[#f1f3f5]"/><div className="h-32 animate-pulse rounded-lg bg-[#f1f3f5]"/><div className="h-32 animate-pulse rounded-lg bg-[#f1f3f5]"/></div><div className="h-64 animate-pulse rounded-lg bg-[#f1f3f5]"/></div>;
}
function QueryProblem({ retry }: { retry: () => void }) { return <Panel className="flex items-center justify-between gap-4 p-5"><div className="flex items-center gap-3"><CircleAlert className="h-5 w-5 text-[#cd732f]"/><div><div className="text-sm font-semibold">We couldn't load this view</div><div className="mt-1 text-xs text-[#778291]">Your account data is unchanged. Try again.</div></div></div><Button variant="outline" testId="button-retry" onClick={retry}>Retry</Button></Panel>; }
function StatusPill({ children, tone = 'blue' }: { children: ReactNode; tone?: 'blue' | 'orange' | 'gray' }) {
  const tones = { blue: 'bg-[#edf4fc] text-[#245b9b]', orange: 'bg-[#fff3e8] text-[#a95218]', gray: 'bg-[#f0f2f4] text-[#66717e]' };
  return <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold', tones[tone])}><span className={cn('h-1.5 w-1.5 rounded-full', tone === 'orange' ? 'bg-[#e78b3b]' : tone === 'blue' ? 'bg-[#4382c4]' : 'bg-[#929ba6]')}/>{children}</span>;
}
function AuthFrame({ children, label = 'Your email infrastructure, in focus.', className = '' }: { children: ReactNode; label?: string; className?: string }) {
  return (
    <main className={cn('min-h-[100dvh] bg-white', className)}>
      <header className="auth-header absolute left-0 right-0 top-0 z-10 flex h-[76px] items-center justify-between px-6 md:px-12">
        <Link href="/" data-testid="link-brand" className="no-underline"><MailflowBrand/></Link>
        <div className="auth-header-label mono hidden text-[10px] uppercase tracking-[.16em] text-[#8893a0] md:block">TRANSACTIONAL EMAIL / CONTROL PLANE</div>
      </header>
      <div className="grid min-h-[100dvh] pt-[76px] lg:grid-cols-[minmax(0,1fr)_minmax(420px,.92fr)]">
        <section className="auth-grid relative hidden overflow-hidden border-r border-[#e5e8eb] bg-white px-12 lg:flex lg:flex-col lg:justify-between lg:py-12">
          <div className="relative z-[1] mt-16 max-w-[560px]">
            <div className="auth-hero-kicker mono mb-6 flex items-center gap-2 text-[10px] uppercase tracking-[.19em] text-[#557399]"><span className="auth-hero-rule h-px w-7 bg-[#e18a42]"/>A calmer way to send</div>
            <h1 className="auth-hero-title display max-w-[500px] text-[54px] font-semibold leading-[1.04] text-[#172334] xl:text-[64px]">{label}</h1>
            <p className="auth-hero-description mt-6 max-w-[415px] text-[15px] leading-7 text-[#687484]">One dependable place to manage delivery, account access, and the systems behind every message.</p>
          </div>
          <div className="relative z-[1] mb-5 flex items-center gap-4">
            <div className="flex -space-x-2">{['M','D','S'].map((letter, i) => <span key={letter} className={cn('auth-hero-avatar grid h-9 w-9 place-items-center rounded-full border-2 border-white text-[11px] font-bold', i === 1 ? 'bg-[#e9eef4] text-[#44536a]' : i === 2 ? 'bg-[#fff0e2] text-[#a65a22]' : 'bg-[#e4effa] text-[#24578f]')}>{letter}</span>)}</div>
            <div className="auth-hero-footer text-[12px] text-[#687484]">Built for the people who keep email moving.</div>
          </div>
          <div className="auth-hero-ring auth-hero-ring-outer pointer-events-none absolute bottom-[90px] right-[-40px] h-[270px] w-[270px] rounded-full border border-[#d5e0ec]"/>
          <div className="auth-hero-ring auth-hero-ring-middle pointer-events-none absolute bottom-[115px] right-[-15px] h-[220px] w-[220px] rounded-full border border-[#d5e0ec]"/>
          <div className="auth-hero-ring auth-hero-ring-inner pointer-events-none absolute bottom-[140px] right-[10px] h-[170px] w-[170px] rounded-full border border-[#d5e0ec]"/>
          <div className="auth-hero-mark pointer-events-none absolute bottom-[164px] right-[34px] grid h-[122px] w-[122px] place-items-center rounded-full border border-[#cad8e7] bg-white/80"><div className="auth-hero-mark-icon h-[43px] w-[52px] -skew-x-12 border-2 border-[#245b9b]"/><span className="auth-hero-mark-dot absolute bottom-[31px] right-[31px] h-2 w-2 rounded-full bg-[#ee913f]"/></div>
          <div className="auth-hero-footer relative z-[1] mono text-[10px] tracking-wide text-[#99a1aa]">MAILFLOW PLATFORM <span className="px-2 text-[#d58b4f]">/</span> TRUST IN EVERY SEND</div>
        </section>
        <section className="auth-panel flex items-center justify-center px-5 py-12 sm:px-10">
          <div className="w-full max-w-[410px]">{children}</div>
        </section>
      </div>
    </main>
  );
}
function FormError({ message }: { message?: string }) { return message ? <div role="alert" data-testid="status-form-error" className="rounded-md border border-[#f0d5bd] bg-[#fff8f1] px-3 py-2.5 text-[12px] leading-relaxed text-[#99501e]">{message}</div> : null; }
function AuthTitle({ overline, title, sub, className = '' }: { overline: string; title: string; sub: string; className?: string }) { return <div className={cn('mb-7', className)}><div className="auth-title-overline mono mb-2 text-[10px] uppercase tracking-[.16em] text-[#738196]">{overline}</div><h2 className="display text-[31px] font-bold tracking-[-.04em] text-[#172334]">{title}</h2><p className="mt-2 text-[13px] leading-6 text-[#687484]">{sub}</p></div>; }
function LoginPage() {
  const form = useForm<{ identifier: string; password: string }>({ defaultValues: { identifier: '', password: '' } });
  const [showPassword, setShowPassword] = useState(false);
  const login = useLogin(); const qc = useQueryClient(); const [, setLocation] = useLocation();
  const isEmbedded = window.self !== window.top;
  const submit = form.handleSubmit(values => login.mutate({ data: values }, { onSuccess: res => {
    qc.setQueryData(getGetCurrentUserQueryKey(), res.user);
    writeUserActivity(res.user.id, Date.now());
    const supportReturnPath = res.user.role === 'USER' ? getSupportTicketReturnPath() : undefined;
    if (res.user.role !== 'USER' || !res.user.mustChangeCredentials) sessionStorage.removeItem(SUPPORT_TICKET_RETURN_KEY);
    setLocation(res.user.mustChangeCredentials ? '/profile?rotate=1' : supportReturnPath || (res.user.role === 'SUPERADMIN' ? '/admin' : '/dashboard'));
  } }));
  return (
    <AuthFrame className="auth-branded-frame">
      <AuthTitle className="auth-form-title" overline="Secure sign in" title="Welcome back." sub="Sign in with your account credentials to continue." />
      {isEmbedded && <div className="mb-5 rounded-md border border-[#d9e4ef] bg-[#f5f9fd] px-3.5 py-3 text-[12px] leading-5 text-[#526579]">
        Safari and private browsing may block sign-in inside this embedded preview. <a href={window.location.href} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#245b9b] underline underline-offset-2">Open Mailflow in a new tab</a> to sign in.
      </div>}
      <Form {...form}>
        <form onSubmit={submit} className="auth-form space-y-4">
          <Field label="Username or email" value={form.watch('identifier')} onChange={v => form.setValue('identifier', v, { shouldValidate: true })} testId="input-identifier" placeholder="you@company.com" required autoComplete="username" />
          <label className="block space-y-1.5">
            <span className="text-[12px] font-semibold text-[#344154]">Password</span>
            <span className="relative block">
              <input data-testid="input-password" required type={showPassword ? 'text' : 'password'} value={form.watch('password')} onChange={e => form.setValue('password', e.target.value)} placeholder="Your password" autoComplete="current-password" className="h-10 w-full rounded-md border border-[#d8dde4] bg-white px-3 pr-11 text-[13px] text-[#182333] outline-none transition focus:border-[#3b73b8] focus:ring-2 focus:ring-[#dbe8f7] placeholder:text-[#a0a8b3]" />
              <button type="button" data-testid="button-toggle-password-visibility" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword(visible => !visible)} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-[#778291] hover:text-[#245b9b] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#3b73b8]">
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </span>
          </label>
          <div className="flex justify-end">
            <Link data-testid="link-forgot-password" href="/forgot-password" className="text-[12px] font-semibold text-[#245b9b] no-underline hover:underline">Forgot password?</Link>
          </div>
          <FormError message={login.isError ? getError(login.error) : undefined} />
          <Button type="submit" testId="button-sign-in" disabled={login.isPending} className="auth-submit w-full">
            {login.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
            {login.isPending ? 'Signing in' : 'Sign in'}
          </Button>
        </form>
      </Form>
      <div className="auth-footer mt-7 border-t border-[#e7eaee] pt-5 text-center text-[12px] text-[#737e8b]">
        New to Mailflow? <Link data-testid="link-register" href="/register" className="ml-1 font-semibold text-[#245b9b] no-underline hover:underline">Create an account</Link>
      </div>
      <div className="auth-protection mt-8 flex items-center justify-center gap-2 text-[10px] text-[#929ba6]">
        <ShieldCheck className="h-3.5 w-3.5" />Protected account access
      </div>
    </AuthFrame>
  );
}
function RegisterPage() {
  const register = useRegister(); const [, setLocation] = useLocation();
  const passwordRequirement = usePasswordRequirement();
  const packagesQuery = useListAvailableSubscriptionPackages();
  const checkoutPackageId = new URLSearchParams(window.location.search).get('packageId');
  const verifiedCheckout = getVerifiedPackageCheckout(checkoutPackageId);
  const checkoutTerms = getPackageCheckoutTerms(checkoutPackageId);
  const [values, setValues] = useState({ firstName: '', lastName: '', email: verifiedCheckout?.email ?? '', password: '' });
  const [checkoutPlanIssue, setCheckoutPlanIssue] = useState<'check_failed' | null>(null);
  const [checkingCheckoutPlan, setCheckingCheckoutPlan] = useState(false);
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (verifiedCheckout && checkoutPackageId) {
      setCheckoutPlanIssue(null);
      setCheckingCheckoutPlan(true);
      try {
        const currentPackages = await packagesQuery.refetch();
        if (currentPackages.isError || !currentPackages.data) {
          setCheckoutPlanIssue('check_failed');
          return;
        }
        if (!currentPackages.data.packages.some(item => item.id === checkoutPackageId)) {
          setLocation(`/package-checkout?packageId=${encodeURIComponent(checkoutPackageId)}&recoverPlan=1`);
          return;
        }
      } catch {
        setCheckoutPlanIssue('check_failed');
        return;
      } finally {
        setCheckingCheckoutPlan(false);
      }
    }
    register.mutate(
      { data: { ...values, ...(verifiedCheckout ? { emailVerificationProof: verifiedCheckout.proof } : {}) } },
      { onSuccess: () => {
        if (verifiedCheckout && checkoutPackageId) trackPackageCheckoutRegistrationCompleted();
        trackRegistrationSucceeded(!verifiedCheckout);
        if (verifiedCheckout && checkoutPackageId) {
          clearPackageCheckoutCredentials();
          setLocation(`/plans?checkout=${encodeURIComponent(checkoutPackageId)}`);
          return;
        }
        sessionStorage.setItem('mailflow-verification-email', values.email);
        setLocation('/verify-email');
      } },
    );
  };
  return (
    <AuthFrame className="auth-branded-frame" label="Good email starts with a solid foundation.">
      <AuthTitle className="auth-form-title" overline="Create workspace access" title="Start with your account." sub={verifiedCheckout ? `Your email is verified. Create your account to continue with ${checkoutTerms?.name ?? 'the selected plan'}.` : 'A few details are all we need to get you set up.'} />
      <form onSubmit={onSubmit} className="auth-form space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name" value={values.firstName} onChange={firstName => setValues(v => ({ ...v, firstName }))} testId="input-first-name" required autoComplete="given-name" />
          <Field label="Last name" value={values.lastName} onChange={lastName => setValues(v => ({ ...v, lastName }))} testId="input-last-name" required autoComplete="family-name" />
        </div>
        <Field label="Work email" value={values.email} onChange={email => setValues(v => ({ ...v, email }))} testId="input-register-email" type="email" placeholder="name@company.com" required autoComplete="email" disabled={Boolean(verifiedCheckout)} hint={verifiedCheckout ? 'Verified for the selected plan.' : undefined} />
        <Field label="Password" value={values.password} onChange={password => setValues(v => ({ ...v, password }))} testId="input-register-password" type="password" required minLength={passwordRequirement.minimumLength} hint={passwordRequirement.hint} autoComplete="new-password" />
        {checkoutPlanIssue === 'check_failed' && <p role="alert" data-testid="status-register-plan-check-failed" className="rounded-md border border-[#f0d5bd] bg-[#fff8f1] px-3 py-2.5 text-[12px] leading-relaxed text-[#99501e]">We couldn’t confirm that plan is still available, so your account was not created. Please try again.</p>}
        <FormError message={register.isError ? getError(register.error) : undefined} />
        <Button type="submit" testId="button-create-account" disabled={register.isPending || checkingCheckoutPlan} className="auth-submit w-full">
          {checkingCheckoutPlan ? 'Checking plan…' : register.isPending ? 'Creating account…' : 'Create account'}
          <ArrowRight className="h-4 w-4" />
        </Button>
      </form>
      {verifiedCheckout && checkoutPackageId && <div className="mt-3 text-center text-[11px]"><Link href={`/package-checkout?packageId=${encodeURIComponent(checkoutPackageId)}`} className="font-semibold text-[#245b9b] underline">Restart email verification</Link></div>}
      <div className="auth-footer mt-7 border-t border-[#e7eaee] pt-5 text-center text-[12px] text-[#737e8b]">
        Already have an account? <Link data-testid="link-login" href="/login" className="ml-1 font-semibold text-[#245b9b] no-underline hover:underline">Sign in</Link>
      </div>
      <div className="auth-protection mt-8 flex items-center justify-center gap-2 text-[10px] text-[#929ba6]">
        <ShieldCheck className="h-3.5 w-3.5" />Protected account access
      </div>
    </AuthFrame>
  );
}
function VerifyPage() {
  const verify = useVerifyRegistrationEmail(); const [, setLocation] = useLocation();
  const [email, setEmail] = useState(sessionStorage.getItem('mailflow-verification-email') || '');
  const [code, setCode] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); verify.mutate({ data: { email, code } }, { onSuccess: res => { trackVerifiedSignupSucceeded(); client.setQueryData(getGetCurrentUserQueryKey(), res.user); setLocation(res.user.mustChangeCredentials ? '/profile?rotate=1' : res.user.role === 'SUPERADMIN' ? '/admin' : '/dashboard'); } }); };
  return <AuthFrame label="A small check. Then you're in."><AuthTitle overline="Email verification" title="Check your inbox." sub="Enter the six-character verification code sent to your email address."/><form onSubmit={submit} className="space-y-4"><Field label="Email address" value={email} onChange={setEmail} testId="input-verify-email" type="email" required/><Field label="Verification code" value={code} onChange={setCode} testId="input-verification-code" placeholder="000000" required/><FormError message={verify.isError ? getError(verify.error) : undefined}/><Button type="submit" testId="button-verify-email" disabled={verify.isPending} className="w-full">{verify.isPending ? 'Verifying…' : 'Verify email'}<ArrowRight className="h-4 w-4"/></Button></form><div className="mt-6 text-center text-[12px] text-[#737e8b]">Wrong email? <Link href="/register" data-testid="link-back-register" className="ml-1 font-semibold text-[#245b9b] no-underline">Start over</Link></div></AuthFrame>;
}
function ForgotPage() {
  const reset = useRequestPasswordReset(); const [email, setEmail] = useState(''); const [done, setDone] = useState(false);
  const submit = (e: FormEvent) => { e.preventDefault(); reset.mutate({ data: { email } }, { onSuccess: () => setDone(true) }); };
  return (
    <AuthFrame className="auth-branded-frame" label="Access should never be a guessing game.">
      <AuthTitle
        className="auth-form-title"
        overline="Account recovery"
        title={done ? 'Request received.' : 'Reset your password.'}
        sub={done ? 'If that address belongs to an account, a reset link is on its way.' : 'Enter the email associated with your account and we’ll send a secure reset link.'}
      />
      {!done && (
        <form onSubmit={submit} className="auth-form space-y-4">
          <Field label="Email address" value={email} onChange={setEmail} testId="input-reset-email" type="email" required autoComplete="email" />
          <FormError message={reset.isError ? getError(reset.error) : undefined} />
          <Button type="submit" testId="button-request-reset" disabled={reset.isPending} className="auth-submit w-full">
            {reset.isPending ? 'Sending…' : 'Send reset link'}
            <ArrowRight className="h-4 w-4" />
          </Button>
        </form>
      )}
      <div className="auth-footer mt-7 border-t pt-5 text-center text-[12px]">
        <Link href="/login" data-testid="link-return-login" className="inline-flex items-center justify-center gap-2 font-semibold no-underline hover:underline">
          <ChevronLeft className="h-4 w-4" />
          Back to sign in
        </Link>
      </div>
      <div className="auth-protection mt-8 flex items-center justify-center gap-2 text-[10px]">
        <ShieldCheck className="h-3.5 w-3.5" />
        Protected account access
      </div>
    </AuthFrame>
  );
}
function ResetPage() {
  const reset = useResetPassword(); const [, setLocation] = useLocation();
  const passwordRequirement = usePasswordRequirement();
  const [token, setToken] = useState(() => new URLSearchParams(window.location.search).get('token') || '');
  const [password, setPassword] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); reset.mutate({ data: { token, password } }, { onSuccess: () => setLocation('/login') }); };
  return <AuthFrame label="Take control of your account again."><AuthTitle overline="Secure recovery" title="Choose a new password." sub="Set a new password to restore access to your Mailflow account."/><form onSubmit={submit} className="space-y-4"><Field label="Reset token" value={token} onChange={setToken} testId="input-reset-token" required hint="The secure token from your email link."/><Field label="New password" value={password} onChange={setPassword} testId="input-new-password" type="password" required minLength={passwordRequirement.minimumLength} hint={passwordRequirement.hint} autoComplete="new-password"/><FormError message={reset.isError ? getError(reset.error) : undefined}/><Button type="submit" testId="button-reset-password" disabled={reset.isPending || token.length < 32} className="w-full">{reset.isPending ? 'Saving…' : 'Set new password'}<ArrowRight className="h-4 w-4"/></Button></form></AuthFrame>;
}
type SidebarNavigationItem = { href: string; label: string; icon: typeof Gauge };
type SidebarNavigationGroup = { title: string | null; items: SidebarNavigationItem[] };

const workspaceNavigationGroups: SidebarNavigationGroup[] = [
  { title: null, items: [{ href: '/dashboard', label: 'Overview', icon: Gauge }] },
  {
    title: 'Contacts & companies',
    items: [
      { href: '/companies', label: 'Companies', icon: Building2 },
      { href: '/contacts', label: 'Contacts', icon: Users },
      { href: '/contact-report', label: 'Contact Report', icon: Activity },
      { href: '/contact-field-settings', label: 'Contact Fields', icon: Settings2 },
    ],
  },
  {
    title: 'Email marketing',
    items: [
      { href: '/lists', label: 'Lists', icon: Activity },
      { href: '/campaigns', label: 'Campaigns', icon: Send },
      { href: '/campaigns/report', label: 'Campaign Report', icon: ReceiptText },
    ],
  },
  {
    title: 'Prospect Management',
    items: [
      { href: '/prospects', label: 'Prospects', icon: Activity },
      { href: '/prospect-follow-ups', label: 'Follow-ups', icon: Clock3 },
      { href: '/prospect-products', label: 'Prospect Fields', icon: Settings2 },
    ],
  },
  {
    title: 'Reports',
    items: [
      { href: '/report-gallery', label: 'Report Gallery', icon: ListFilter },
      { href: '/report-builder', label: 'Report Builder', icon: FilePlus2 },
      { href: '/my-reports', label: 'My Reports', icon: Layers3 },
    ],
  },
  {
    title: 'Account & settings',
    items: [
      { href: '/notifications', label: 'Notifications', icon: Bell },
      { href: '/support', label: 'Support', icon: LifeBuoy },
      { href: '/sending-settings', label: 'Email Setup', icon: Settings2 },
      { href: '/ai-provider', label: 'AI Provider', icon: BrainCircuit },
      { href: '/plans', label: 'Plans & billing', icon: CreditCard },
      { href: '/profile', label: 'Profile & security', icon: UserRound },
    ],
  },
];

const platformNavigationGroups: SidebarNavigationGroup[] = [
  {
    title: null,
    items: [{ href: '/admin', label: 'Overview', icon: Gauge }],
  },
  {
    title: 'Accounts & intelligence',
    items: [
      { href: '/admin/users', label: 'Accounts', icon: Users },
      { href: '/admin/global-companies', label: 'Global companies', icon: Building2 },
      { href: '/admin/company-intelligence', label: 'Company intelligence', icon: BrainCircuit },
    ],
  },
  {
    title: 'Billing & plans',
    items: [
      { href: '/admin/billing', label: 'Billing & PG setup', icon: CreditCard },
      { href: '/admin/packages', label: 'Packages', icon: Package },
      { href: '/admin/finance', label: 'Finance', icon: ReceiptText },
      { href: '/admin/subscription-requests', label: 'Subscription Request', icon: ReceiptText },
    ],
  },
  {
    title: 'Notifications & support',
    items: [
      { href: '/admin/notifications', label: 'Notifications', icon: Bell },
      { href: '/admin/email-templates', label: 'Email templates', icon: Send },
      { href: '/admin/support', label: 'Support inbox', icon: LifeBuoy },
    ],
  },
  {
    title: 'Platform configuration',
    items: [
      { href: '/admin/settings', label: 'Platform settings', icon: Settings2 },
      { href: '/admin/object-storage', label: 'Campaign file storage', icon: Package },
      { href: '/admin/google-oauth', label: 'Gmail setup', icon: ShieldCheck },
      { href: '/admin/ai-provider', label: 'AI integration', icon: BrainCircuit },
      { href: '/admin/contact-intent', label: 'Intent questionnaire', icon: BrainCircuit },
    ],
  },
];

function UserNotificationsHeaderAction() {
  const notificationQuery = useGetUserNotifications({ query: {
    queryKey: getGetUserNotificationsQueryKey(),
    refetchInterval: 30_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
  } });
  const unreadCount = notificationQuery.data?.unread.length ?? 0;
  const label = unreadCount
    ? `Notifications, ${unreadCount} unread ${unreadCount === 1 ? 'notification' : 'notifications'}`
    : 'Notifications';

  return (
    <Link
      href="/notifications"
      data-testid="link-header-notifications"
      aria-label={label}
      title={label}
      className="relative grid h-9 w-9 shrink-0 place-items-center rounded-[11px] border border-[#d8e5f6] bg-[#edf4ff] text-[#2f67a7] shadow-[0_2px_6px_rgba(35,76,129,.06)] transition-all hover:-translate-y-0.5 hover:bg-[#e2edff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b73b8]"
    >
      <Bell aria-hidden="true" className="h-4 w-4"/>
      {unreadCount > 0 && (
        <span
          data-testid="badge-header-unread-notifications"
          aria-hidden="true"
          className="absolute -right-1 -top-1 grid min-h-4 min-w-4 place-items-center rounded-full border-2 border-white bg-[#d36749] px-1 text-[9px] font-bold leading-none text-white shadow-sm"
        >
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      )}
    </Link>
  );
}

function navigationIconTone(href: string) {
  if (href.includes('prospect')) return 'bg-[#f1edff] text-[#7658aa]';
  if (href.includes('contact') || href.includes('compan')) return 'bg-[#e8f5f3] text-[#3b827c]';
  if (href.includes('campaign') || href.includes('email') || href === '/lists') return 'bg-[#fff0e6] text-[#bd6b35]';
  if (href.includes('billing') || href.includes('finance') || href.includes('plans')) return 'bg-[#fff5df] text-[#a8782e]';
  if (href.includes('notification') || href.includes('support')) return 'bg-[#fcecf0] text-[#b6526b]';
  return 'bg-[#eaf1ff] text-[#3d6fb1]';
}

function WorkspaceGettingStarted({ user }: { user: AuthUser }) {
  const query = useGetUserDashboard({
    query: {
      queryKey: getGetUserDashboardQueryKey(),
      refetchOnMount: 'always',
      refetchOnWindowFocus: true,
      refetchInterval: 30_000,
    },
  });
  const [location, setLocation] = useLocation();
  useEffect(() => {
    void query.refetch();
  }, [location, query.refetch]);

  const steps = [
    { key: 'profile', title: 'Confirm your profile', detail: 'Check your name, email, and account details.', href: '/profile', done: query.data?.setupChecklist.profile ?? false },
    { key: 'email', title: 'Set up your email', detail: 'Save an SMTP sender and pass a connection check or test email.', href: '/sending-settings', done: query.data?.setupChecklist.emailSetup ?? false },
    { key: 'contact', title: 'Add a contact', detail: 'Create your first contact in the workspace.', href: '/contacts', done: query.data?.setupChecklist.contact ?? false },
    { key: 'list', title: 'Create and manage a list', detail: 'Create an active list for your campaign audience.', href: '/lists', done: query.data?.setupChecklist.list ?? false },
    { key: 'campaign', title: 'Create your first campaign', detail: 'Prepare and queue a campaign when you’re ready.', href: '/campaigns', done: query.data?.setupChecklist.campaignQueued ?? false },
  ];
  const completeCount = steps.filter(step => step.done).length;
  if (query.data && completeCount === steps.length) return null;

  return (
    <section aria-label="Getting started guide" data-testid="workspace-getting-started" className="mb-6 overflow-hidden rounded-xl border border-[#bad6c8] bg-[#eef7f2] shadow-[0_8px_28px_rgba(30,55,75,.04)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#d4e5dc] bg-[#e5f0eb] px-4 py-4 sm:px-5">
        <div>
          <div className="mono text-[9px] uppercase tracking-[.16em] text-[#4e7a6d]">YOUR FIRST CAMPAIGN</div>
          <h2 className="display mt-1 text-[17px] font-bold text-[#183b32]">Getting started</h2>
          <p className="mt-1 text-[11px] text-[#4c685e]">{query.isError ? 'We could not refresh your progress.' : `${completeCount} of ${steps.length} steps completed`}</p>
        </div>
        {query.data && <div className="flex items-center gap-2" aria-label={`${completeCount} of ${steps.length} onboarding steps complete`}>
          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[#cfe1d8]"><div className="h-full rounded-full bg-[#397d6c] transition-[width]" style={{ width: `${completeCount / steps.length * 100}%` }}/></div>
          <span className="mono text-[11px] font-semibold text-[#2c5d50]">{Math.round(completeCount / steps.length * 100)}%</span>
        </div>}
      </div>
      {query.isError ? <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[11px] text-[#835a37] sm:px-5">
        <span>Progress is temporarily unavailable. Your setup is unchanged.</span>
        <button type="button" data-testid="button-retry-onboarding" onClick={() => void query.refetch()} className="rounded-md border border-[#e4c5a5] bg-white px-3 py-1.5 font-semibold text-[#89592f] hover:bg-[#fff8f1]">Retry</button>
      </div> : <ol className="grid divide-y divide-[#d6e5de] sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-5">
        {steps.map((step, index) => <li key={step.key} className="flex min-w-0 items-start gap-2.5 px-4 py-3 sm:px-3 lg:flex-col lg:gap-2 lg:border-r lg:border-[#d6e5de] lg:px-3 lg:py-4 last:lg:border-r-0">
          <span className={cn('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[10px] font-semibold', step.done ? 'border-[#a9cdbb] bg-[#dceee4] text-[#316c52]' : 'border-[#bfd4ca] bg-[#fafffc] text-[#45695c]')}>
            {step.done ? <Check className="h-3.5 w-3.5"/> : index + 1}
          </span>
          <div className="min-w-0 flex-1 lg:w-full">
            <div className={cn('text-[11px] font-semibold', step.done ? 'text-[#3e6354]' : 'text-[#243d33]')}>{step.title}</div>
            <p className="mt-1 text-[10px] leading-4 text-[#536e62]">{step.detail}</p>
            {!step.done && <button type="button" data-testid={`button-onboarding-${step.key}`} onClick={() => setLocation(step.href)} className="mt-2 inline-flex min-h-7 items-center gap-1 rounded-md border border-[#b8d0c5] bg-white px-2.5 text-[10px] font-semibold text-[#245b4b] hover:bg-[#e2f0e8]">
              {step.key === 'campaign' ? 'Open campaigns' : 'Continue'}<ArrowRight className="h-3 w-3"/>
            </button>}
          </div>
        </li>)}
      </ol>}
      {user.role === 'USER' && <div className="border-t border-[#d4e5dc] bg-[#f7fbf9] px-4 py-2 text-[10px] text-[#536e62] sm:px-5">Complete all five steps to finish workspace setup. The guide closes after your first campaign is queued.</div>}
    </section>
  );
}

function AppShell({ user, children, admin = false }: { user: AuthUser; children: ReactNode; admin?: boolean }) {
  const [location, setLocation] = useLocation();
  const logout = useLogout();
  const [navOpen, setNavOpen] = useState(false);
  const qc = useQueryClient();
  const packageQuery = useGetCurrentSubscription({
    query: {
      queryKey: getGetCurrentSubscriptionQueryKey(),
      enabled: !admin && user.role === 'USER',
      refetchOnMount: 'always',
      refetchOnWindowFocus: true,
      refetchInterval: 60_000,
    },
  });
  const currentSubscription = packageQuery.data?.subscription;
  const activePackage = currentSubscription?.status === 'active' ? currentSubscription.package : undefined;
  const hasProspectAccess = Boolean(activePackage?.amountMinor && activePackage.prospectManagementEnabled);
  const hasReportAccess = activePackage?.reportsEnabled === true;
  const navGroups = admin
    ? platformNavigationGroups
    : workspaceNavigationGroups.filter(group =>
        group.title === 'Prospect Management' ? hasProspectAccess
          : group.title === 'Reports' ? hasReportAccess
            : true);
  const prospectPath = ['/prospects', '/prospect-follow-ups', '/prospect-products', '/prospect-stages', '/prospect-actions', '/prospect-currencies']
    .some(path => location === path || location.startsWith(`${path}/`));
  const reportPath = ['/report-gallery', '/report-builder', '/my-reports']
    .some(path => location === path || location.startsWith(`${path}/`));
  useEffect(() => {
    if (!packageQuery.isSuccess) return;
    if (prospectPath && !hasProspectAccess) setLocation('/plans?feature=prospects');
    else if (reportPath && !hasReportAccess) setLocation('/plans?feature=reports');
  }, [hasProspectAccess, hasReportAccess, packageQuery.isSuccess, prospectPath, reportPath, setLocation]);
  const leftAlignedPage = [
    '/admin',
    '/admin/users',
    '/admin/global-companies',
    '/admin/company-intelligence',
    '/admin/subscription-requests',
    '/sending-settings',
    '/companies',
    '/contacts',
    '/contact-report',
    '/contact-field-settings',
    '/prospects',
    '/prospect-follow-ups',
    '/prospect-products',
    '/prospect-stages',
    '/prospect-actions',
    '/prospect-currencies',
    '/lists',
    '/campaigns',
    '/campaigns/report',
    '/notifications',
    '/support',
    '/plans',
    '/profile',
    '/ai-provider',
    '/report-gallery',
    '/report-builder',
    '/my-reports',
  ].includes(location) || location.startsWith('/prospects/') || location.startsWith('/report-builder/');
  const leave = () => logout.mutate(undefined, { onSuccess: () => { clearUserActivity(user.id); qc.clear(); setLocation('/'); } });

  useEffect(() => {
    const storageKey = userActivityStorageKey(user.id);
    const storedActivityAt = readUserActivity(user.id);
    const now = Date.now();
    let lastActivityAt = storedActivityAt !== null && storedActivityAt <= now ? storedActivityAt : now;
    let lastStorageSyncAt = lastActivityAt;
    let pointerX: number | null = null;
    let pointerY: number | null = null;
    let lastPointerActivityAt = 0;
    let loggingOut = false;
    if (storedActivityAt === null || storedActivityAt > now) writeUserActivity(user.id, lastActivityAt);

    const endSession = () => {
      if (loggingOut) return;
      loggingOut = true;
      const url = new URL(window.location.href);
      const ticketId = url.pathname === '/support' ? url.searchParams.get('ticketId') : null;
      if (ticketId) sessionStorage.setItem(SUPPORT_TICKET_RETURN_KEY, ticketId);
      logout.mutate(undefined, {
        onSettled: () => {
          clearUserActivity(user.id);
          qc.clear();
          setLocation('/login');
        },
      });
    };
    const recordActivity = () => {
      if (loggingOut) return;
      const now = Date.now();
      lastActivityAt = now;
      if (now - lastStorageSyncAt >= ACTIVITY_STORAGE_SYNC_MS) {
        writeUserActivity(user.id, now);
        lastStorageSyncAt = now;
      }
    };
    const handlePointerMove = (event: PointerEvent) => {
      if (pointerX === null || pointerY === null) {
        pointerX = event.clientX;
        pointerY = event.clientY;
        return;
      }
      const distance = Math.hypot(event.clientX - pointerX, event.clientY - pointerY);
      if (distance < 12 || Date.now() - lastPointerActivityAt < 1_000) return;
      pointerX = event.clientX;
      pointerY = event.clientY;
      lastPointerActivityAt = Date.now();
      recordActivity();
    };
    const checkInactivity = () => {
      const storedActivity = readUserActivity(user.id);
      if (storedActivity !== null && storedActivity > lastActivityAt) lastActivityAt = storedActivity;
      if (Date.now() - lastActivityAt >= USER_INACTIVITY_TIMEOUT_MS) endSession();
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== storageKey || !event.newValue) return;
      const timestamp = Number(event.newValue);
      if (Number.isFinite(timestamp) && timestamp > lastActivityAt) lastActivityAt = timestamp;
    };
    const activityEvents: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'scroll', 'wheel'];
    for (const eventName of activityEvents) window.addEventListener(eventName, recordActivity, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('storage', handleStorage);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkInactivity();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', checkInactivity);
    window.addEventListener('pageshow', checkInactivity);
    const interval = window.setInterval(checkInactivity, 1_000);
    checkInactivity();

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', checkInactivity);
      window.removeEventListener('pageshow', checkInactivity);
      window.removeEventListener('pointermove', handlePointerMove);
      for (const eventName of activityEvents) window.removeEventListener(eventName, recordActivity);
    };
  }, [logout.mutate, qc, setLocation, user.id]);

  return (
    <div className="min-h-[100dvh] bg-white text-[#182333]">
      <aside className={cn(
        'fixed inset-y-0 left-0 z-30 flex w-[246px] flex-col border-r border-[#d9e4f1] bg-gradient-to-b from-[#f6f9ff] via-white to-[#fcf9f7] transition-transform md:translate-x-0',
        navOpen ? 'translate-x-0' : '-translate-x-full',
      )}>
        <div className="flex h-[69px] shrink-0 items-center border-b border-[#dfe8f3] bg-gradient-to-r from-[#edf4ff] to-white px-6">
          <Link href={admin ? '/admin' : '/dashboard'} data-testid="link-shell-brand" className="no-underline"><MailflowBrand small/></Link>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-6">
          <div className="mono mb-3 px-2 text-[9px] uppercase tracking-[.18em] text-[#607d9f]">{admin ? 'PLATFORM' : 'WORKSPACE'}</div>
          <nav className="space-y-3" aria-label={admin ? 'Platform navigation' : 'Workspace navigation'}>
            {navGroups.map(group => (
              <div key={group.title ?? 'overview'} className="space-y-1" role="group" aria-label={group.title ?? 'Overview'}>
                {group.title && <div className="mono mt-3 border-t border-[#e5ebf3] px-2 pb-1 pt-3 text-[9px] uppercase tracking-[.14em] text-[#8795a7]">{group.title}</div>}
                {group.items.map(item => {
                  const Icon = item.icon;
                  const active = location === item.href
                    || (item.href !== '/admin' && item.href !== '/dashboard' && location.startsWith(item.href)
                      && !(item.href === '/campaigns' && location === '/campaigns/report'))
                    || (item.href === '/prospect-products' && ['/prospect-stages', '/prospect-actions', '/prospect-currencies'].includes(location));
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      data-testid={`nav-${item.label.toLowerCase().replace(/[^a-z]+/g, '-')}`}
                      aria-label={item.label}
                      onClick={() => setNavOpen(false)}
                      className={cn(
                        'group relative flex h-10 items-center gap-3 rounded-[10px] px-2.5 text-[12px] font-medium no-underline transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4382c4]',
                        active
                          ? 'bg-gradient-to-r from-[#e3eeff] to-[#eff5ff] font-bold text-[#174f99] shadow-[inset_3px_0_0_#2867b0,0_2px_8px_rgba(28,75,132,.08)]'
                          : 'text-[#586b82] hover:translate-x-0.5 hover:bg-white/90 hover:text-[#243c5b]',
                      )}
                    >
                      <span className={cn(
                        'grid h-[29px] w-[29px] shrink-0 place-items-center rounded-[9px] transition-all duration-150',
                        active
                          ? 'bg-[#174f99] text-white shadow-[0_3px_7px_rgba(23,79,153,.2)]'
                          : navigationIconTone(item.href),
                      )}>
                        <Icon className="h-[15px] w-[15px]"/>
                      </span>
                      {item.label}
                      {active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#3b82c4]"/>}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>
        <div className="shrink-0 px-4 pb-4">
          <div className="mb-4 border-t border-[#e2e9f1] pt-4">
            <Link href="/profile" data-testid="nav-account-profile" className="flex items-center gap-3 rounded-[10px] px-2 py-2 no-underline transition-colors hover:bg-white">
              <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-gradient-to-br from-[#dceaff] to-[#ebe7ff] text-[11px] font-bold text-[#355c93]">
                {(user.firstName[0] || user.username[0] || 'A').toUpperCase()}{(user.lastName[0] || '').toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-semibold text-[#243144]">{user.firstName} {user.lastName}</span>
                <span className="block truncate text-[10px] text-[#858f9c]">{user.email}</span>
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-[#8b95a1]"/>
            </Link>
          </div>
          <Button variant="quiet" className="w-full justify-start px-2 text-[#a34e4e] hover:bg-[#fff0ef] hover:text-[#9f3c3c]" testId="button-logout" disabled={logout.isPending} onClick={leave}>
            <LogOut className="h-4 w-4"/>Sign out
          </Button>
        </div>
      </aside>
      <div className="md:pl-[246px] flex min-h-[100dvh] flex-col">
        <header className="sticky top-0 z-20 flex h-[69px] items-center justify-between border-b border-[#dce5f0] bg-gradient-to-r from-[#f4f8ff]/95 via-white/95 to-[#fff9f4]/95 px-5 shadow-[0_3px_14px_rgba(30,54,82,.045)] backdrop-blur md:px-9">
          <div className="flex items-center gap-3">
            <button data-testid="button-open-navigation" aria-label={navOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={navOpen} className="rounded-[9px] bg-[#edf4ff] p-2 text-[#315f9c] transition-colors hover:bg-[#dfeaff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b73b8] md:hidden" onClick={() => setNavOpen(v => !v)}>
              {navOpen ? <X className="h-5 w-5"/> : <Menu className="h-5 w-5"/>}
            </button>
            <div className="mono hidden text-[10px] uppercase tracking-[.16em] text-[#5c7596] sm:block">{admin ? 'PLATFORM CONTROL' : 'ACCOUNT CONSOLE'}</div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-1.5 rounded-full bg-[#eaf6f0] px-2.5 py-1 text-[10px] font-semibold text-[#3c765e] sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-[#4c9a71]"/>Signed in</span>
            <div className="hidden h-4 w-px bg-[#dbe5ef] sm:block"/>
            <span className="mono rounded-full bg-[#f0f4fb] px-2 py-1 text-[9px] text-[#66809f]">{user.timezone}</span>
            {!admin && user.role === 'USER' && <UserNotificationsHeaderAction/>}
            <Link href="/profile" data-testid="link-header-profile" aria-label="Profile" title="Profile" className="grid h-9 w-9 place-items-center rounded-[11px] border border-[#d9e8e2] bg-[#eef7f3] text-[#397967] transition-all hover:-translate-y-0.5 hover:bg-[#e1f1eb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b73b8]"><UserRound className="h-4 w-4"/></Link>
            <button
              type="button"
              data-testid="button-header-logout"
              aria-label={logout.isPending ? 'Signing out' : 'Sign out'}
              title={logout.isPending ? 'Signing out' : 'Sign out'}
              disabled={logout.isPending}
              onClick={leave}
              className="grid h-9 w-9 place-items-center rounded-[11px] border border-[#f0dada] bg-[#fff1f0] text-[#b0524e] transition-all hover:-translate-y-0.5 hover:bg-[#ffe5e3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b73b8] disabled:cursor-wait disabled:opacity-60"
            >
              {logout.isPending
                ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true"/>
                : <LogOut className="h-4 w-4" aria-hidden="true"/>}
            </button>
          </div>
        </header>
        <main className={cn('w-full max-w-[1440px] flex-1 px-5 py-8 md:px-9 md:py-10', !leftAlignedPage && 'mx-auto')}>
          {!admin && user.role === 'USER' && !user.mustChangeCredentials && <WorkspaceGettingStarted user={user}/>}
          {children}
        </main>
        <TaskoneAttributionFooter/>
      </div>
    </div>
  );
}
function Gate({ children, admin = false }: { children: (user: AuthUser) => ReactNode; admin?: boolean }) {
  const auth = useGetCurrentUser({
    query: {
      queryKey: getGetCurrentUserQueryKey(),
      refetchInterval: 60_000,
      refetchIntervalInBackground: true,
      refetchOnWindowFocus: 'always',
    },
  });
  const [location, setLocation] = useLocation();
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!auth.isError) return;
    const url = new URL(window.location.href);
    const ticketId = url.pathname === '/support' ? url.searchParams.get('ticketId') : null;
    if (ticketId) sessionStorage.setItem(SUPPORT_TICKET_RETURN_KEY, ticketId);
    queryClient.clear();
    setLocation('/login');
  }, [auth.isError, queryClient, setLocation]);
  useEffect(() => {
    if (!auth.data) return;
    if (auth.data.mustChangeCredentials && location !== '/profile') setLocation('/profile?rotate=1');
    else if (admin && auth.data.role !== 'SUPERADMIN') setLocation('/dashboard');
    else if (!admin && auth.data.role === 'SUPERADMIN' && location === '/dashboard') setLocation('/admin');
  }, [auth.data, admin, location, setLocation]);
  if (auth.isLoading || !auth.data) return <div className="min-h-[100dvh] bg-white p-8"><div className="mx-auto max-w-5xl space-y-5 pt-20"><div className="h-8 w-56 animate-pulse rounded bg-[#edf0f3]"/><div className="h-36 animate-pulse rounded-lg bg-[#f1f3f5]"/></div></div>;
  if ((auth.data.mustChangeCredentials && location !== '/profile') || (admin && auth.data.role !== 'SUPERADMIN') || (!admin && auth.data.role === 'SUPERADMIN' && location === '/dashboard')) return null;
  return <AppShell user={auth.data} admin={auth.data.role === 'SUPERADMIN'}>{children(auth.data)}</AppShell>;
}
function SessionExpiryRedirect() {
  const queryClient = useQueryClient();
  const [location, setLocation] = useLocation();
  const redirecting = useRef(false);

  useEffect(() => {
    if (location === '/login') redirecting.current = false;
  }, [location]);

  useEffect(() => {
    const redirectToLogin = () => {
      if (redirecting.current || !queryClient.getQueryData<AuthUser>(getGetCurrentUserQueryKey())) return;
      redirecting.current = true;
      const url = new URL(window.location.href);
      const ticketId = url.pathname === '/support' ? url.searchParams.get('ticketId') : null;
      if (ticketId) sessionStorage.setItem(SUPPORT_TICKET_RETURN_KEY, ticketId);
      queryClient.clear();
      setLocation('/login');
    };
    window.addEventListener(AUTH_SESSION_EXPIRED_EVENT, redirectToLogin);
    return () => window.removeEventListener(AUTH_SESSION_EXPIRED_EVENT, redirectToLogin);
  }, [queryClient, setLocation]);

  return null;
}
function Metric({ label, value, sub, icon: Icon, accent = 'blue' }: { label: string; value: string | number; sub?: string; icon: typeof Send; accent?: 'blue' | 'orange' }) {
  return <Panel className="p-5"><div className="flex items-start justify-between"><span className="text-[12px] font-medium text-[#6d7886]">{label}</span><span className={cn('grid h-8 w-8 place-items-center rounded-md', accent === 'blue' ? 'bg-[#edf4fc] text-[#245b9b]' : 'bg-[#fff2e6] text-[#bc6829]')}><Icon className="h-4 w-4"/></span></div><div className="mt-3 display text-[27px] font-bold leading-none tracking-[-.04em] text-[#192638]" data-testid={`metric-${label.toLowerCase().replace(/[^a-z]+/g, '-')}`}>{value}</div>{sub && <div className="mt-2 text-[11px] text-[#7e8894]">{sub}</div>}</Panel>;
}
function UserDashboardPage({ user, maintenancePaused = false }: { user: AuthUser; maintenancePaused?: boolean }) {
  const query = useGetUserDashboard({ query: { queryKey: getGetUserDashboardQueryKey(), staleTime: 5 * 60 * 1000, refetchOnWindowFocus: false } });
  const packageQuery = useGetCurrentSubscription({
    query: {
      queryKey: getGetCurrentSubscriptionQueryKey(),
      refetchOnMount: 'always',
      refetchOnWindowFocus: true,
    },
  });
  const currentSubscription = packageQuery.data?.subscription;
  const prospectAccess = Boolean(currentSubscription?.status === 'active'
    && currentSubscription.package.amountMinor
    && currentSubscription.package.prospectManagementEnabled);
  const notificationQuery = useGetUserNotifications({ query: {
    queryKey: getGetUserNotificationsQueryKey(),
    refetchInterval: 30_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
  } });
  const markNotificationRead = useMarkUserNotificationRead();
  const queryClient = useQueryClient();
  const data = query.data;
  if (query.isLoading) return <LoadingPanel label="Loading workspace sending summary"/>;
  if (query.isError || !data) return <QueryProblem retry={() => void query.refetch()}/>;
  const shortDate = (date: string | null) => date ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(date)) : '—';
  const markRead = (notificationId: string) => markNotificationRead.mutate({ notificationId }, {
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: getGetUserNotificationsQueryKey() }); },
  });
  const activeCampaigns = data.campaigns.filter(campaign => campaign.status === 'queued' || campaign.status === 'sending');
  return <div className="fade-in space-y-6">
    {notificationQuery.isError ? <section aria-label="Platform notice error" data-testid="dashboard-notification-error" className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#efd8c7] bg-[#fff8f2] px-5 py-4 text-[#75421f]">
      <div className="flex items-start gap-3"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#bd692d]"/><div><h2 className="text-[12px] font-semibold">Platform notices couldn’t be loaded</h2><p className="mt-1 text-[11px] text-[#93694c]">Your dashboard is available. Retry to check for account updates.</p></div></div>
      <button type="button" data-testid="button-retry-dashboard-notifications" onClick={() => void notificationQuery.refetch()} disabled={notificationQuery.isFetching} className="inline-flex min-h-9 items-center gap-2 rounded-md border border-[#e8c5a8] bg-white px-3 text-[11px] font-semibold text-[#94501f] hover:bg-[#fff7f0] disabled:opacity-50">{notificationQuery.isFetching ? 'Checking…' : 'Retry'}</button>
    </section> : notificationQuery.data?.unread.length ? <section aria-label="Unread platform notifications" data-testid="dashboard-unread-notifications" className="overflow-hidden rounded-lg border border-[#9f4c13] bg-[#a94f13] text-[#fff8f0] shadow-sm">
      <div className="flex items-center gap-2 border-b border-[#c46d31] px-5 py-3"><Bell className="h-4 w-4"/><span className="mono text-[10px] font-medium uppercase tracking-[.15em]">Platform notice</span><span className="ml-auto rounded-full bg-[#813b0d] px-2 py-0.5 text-[10px] font-semibold">{notificationQuery.data.unread.length} unread</span></div>
      <div className="divide-y divide-[#c46d31]">
        {notificationQuery.data.unread.map(item => <article key={item.id} data-testid={`dashboard-notification-${item.id}`} className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
          <div className="min-w-0 flex-1"><h2 className="text-[14px] font-bold text-white">{item.title}</h2><p className="mt-1 whitespace-pre-wrap text-[12px] leading-5 text-[#ffead7]">{item.message}</p><p className="mt-2 text-[10px] text-[#f5c8a4]">Expires {shortDate(item.expiresAt)}</p></div>
          <button type="button" data-testid={`button-dashboard-mark-read-${item.id}`} onClick={() => markRead(item.id)} disabled={markNotificationRead.isPending} className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-md border border-[#edb17f] bg-[#873d0e] px-3 text-[11px] font-semibold text-white transition hover:bg-[#74350d] disabled:opacity-55"><Check className="h-3.5 w-3.5"/>Mark read</button>
        </article>)}
      </div>
      <div className="border-t border-[#c46d31] bg-[#98460f] px-5 py-2.5 text-[10px] text-[#ffdfc5]"><Link href="/notifications" data-testid="link-dashboard-notification-history" className="font-semibold text-white underline decoration-[#e9a978] underline-offset-2">View notification history</Link></div>
    </section> : null}
    <PageHeading eyebrow="WORKSPACE / OVERVIEW" title="Good to see you, again." detail="A clear view of the audience, account, and campaigns in this workspace."
      trailing={<div className="flex items-center gap-2 rounded-full border border-[#dce5e2] bg-[#f2f7f4] px-3 py-1.5 text-[11px] font-semibold text-[#426c5d]"><span className="h-1.5 w-1.5 rounded-full bg-[#538a70]"/><span className="capitalize">{data.subscriptionStatus}</span> plan</div>}/>

    <Tabs defaultValue="campaigns" className="w-full space-y-4" data-testid="dashboard-analytics-tabs">
      <TabsList aria-label="Overview analytics sections" className="grid h-auto w-full grid-cols-2 gap-2 rounded-xl border border-[#dce5e3] bg-white p-2 shadow-sm">
        <TabsTrigger value="campaigns" data-testid="tab-overview-campaigns" className="h-auto min-h-[68px] justify-start gap-3 whitespace-normal rounded-lg border border-transparent px-3 py-2.5 text-left text-[#637381] data-[state=active]:border-[#c7d9e8] data-[state=active]:bg-[#edf4fa] data-[state=active]:text-[#214f79] data-[state=active]:shadow-sm sm:px-4">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#e1edf7] text-[#356b99]"><Send className="h-4 w-4"/></span>
          <span className="min-w-0 flex-1"><span className="block text-[12px] font-bold">Campaigns &amp; audience</span><span className="mt-1 block text-[9px] font-normal leading-4 text-[#7d8992]">Delivery, contacts, and campaign trends</span></span>
          <span className="hidden rounded-full bg-white/80 px-2 py-1 text-[10px] font-semibold tabular-nums text-[#56758e] sm:inline-flex">{data.campaignCount.toLocaleString()} campaigns</span>
        </TabsTrigger>
        <TabsTrigger value="pipeline" data-testid="tab-overview-prospects" className="h-auto min-h-[68px] justify-start gap-3 whitespace-normal rounded-lg border border-transparent px-3 py-2.5 text-left text-[#637381] data-[state=active]:border-[#c9ded4] data-[state=active]:bg-[#edf5f0] data-[state=active]:text-[#356b5c] data-[state=active]:shadow-sm sm:px-4">
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${prospectAccess ? 'bg-[#dceee5] text-[#3a7a64]' : 'bg-[#f2efe9] text-[#8a7553]'}`}>{prospectAccess ? <Activity className="h-4 w-4"/> : <LockKeyhole className="h-4 w-4"/>}</span>
          <span className="min-w-0 flex-1"><span className="block text-[12px] font-bold">Prospects &amp; pipeline</span><span className="mt-1 block text-[9px] font-normal leading-4 text-[#7d8992]">Stages, expected value, and follow-ups</span></span>
          <span className="hidden rounded-full bg-white/80 px-2 py-1 text-[10px] font-semibold text-[#5d8070] sm:inline-flex">{prospectAccess ? 'Pipeline' : 'Plan feature'}</span>
        </TabsTrigger>
      </TabsList>

      <TabsContent value="campaigns" data-testid="overview-campaigns-content" className="mt-0 space-y-5">
        <UserDashboardAnalytics
          currentSnapshot={data}
          timeZone={user.timezone}
          onRefresh={() => { void query.refetch(); }}
        />

        {activeCampaigns.length > 0 && <Panel className="overflow-hidden border-[#e2e7df] bg-[#f7f8f2]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e7df] px-5 py-4 sm:px-6">
            <div><p className="mono text-[9px] uppercase tracking-[.15em] text-[#75877c]">Operational snapshot · not date-filtered</p><h2 className="display mt-1 text-[17px] font-bold text-[#263a35]">Live campaign activity</h2></div>
            <Link href="/campaigns" data-testid="link-workspace-campaigns" className="inline-flex items-center gap-2 rounded-md border border-[#d8e0e8] bg-white px-3 py-2 text-[11px] font-semibold text-[#245b9b] no-underline hover:bg-[#f6f9fc]"><span className="rounded-full bg-[#edf4fc] px-2 py-0.5 text-[10px] tabular-nums" data-testid="overview-campaign-count">{data.campaignCount.toLocaleString()}</span>Manage campaigns <ArrowRight className="h-3.5 w-3.5"/></Link>
          </div>
          {maintenancePaused && <p className="border-b border-[#ead7bb] bg-[#fff8ec] px-5 py-2.5 text-[11px] text-[#845a31]">Platform maintenance is paused. Queued campaigns will resume when maintenance ends.</p>}
          <div className="divide-y divide-[#e4e9e2]">
            {activeCampaigns.map(campaign => <article key={campaign.id} data-testid={`live-campaign-row-${campaign.id}`} className="grid gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-[minmax(180px,1.2fr)_repeat(5,minmax(90px,.55fr))_minmax(170px,1fr)] lg:items-center sm:px-6">
              <div className="min-w-0"><h3 className="truncate text-sm font-semibold text-[#263a35]" title={campaign.name}>{campaign.name}</h3><p className="mt-1 text-xs capitalize text-[#78857d]">{maintenancePaused ? 'paused for maintenance' : campaign.status} · {campaign.recipients.toLocaleString()} recipients</p></div>
              <CampaignDatum label="SMTP accepted" value={campaign.delivered} hint="Accepted by the SMTP server; inbox delivery is not confirmed."/>
              <CampaignDatum label="Bounced / failed" value={campaign.bounced} hint="Bounced or failed campaign recipients."/>
              <CampaignDatum label="Suppressed" value={campaign.suppressed} hint="Excluded from sending by suppression rules."/>
              <CampaignDatum label="Queued / sending" value={campaign.queued} hint="Recipients queued or currently being sent."/>
              <CampaignDatum label="Unknown outcome" value={campaign.unknown} hint="No confirmed outcome is available."/>
              <div title="Hourly limits are shared by campaigns using the same SMTP mailbox. These figures are not additive." className="rounded-md bg-white px-3 py-2.5">
                <div className="flex items-center justify-between gap-2 text-[10px] text-[#77828b]"><span>Attempts · last 60 min</span><span className="mono font-medium text-[#455566]">{campaign.attemptsThisHour.toLocaleString()}</span></div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-[#77828b]"><span>Capacity remaining</span><span className="mono font-medium text-[#455566]">{campaign.remainingThisHour.toLocaleString()} / {campaign.hourlyLimit.toLocaleString()}</span></div>
              </div>
            </article>)}
          </div>
          <div className="border-t border-[#e2e7df] bg-[#fbfcf8] px-5 py-3 text-[10px] leading-5 text-[#7f8992] sm:px-6">SMTP accepted means the sender’s server accepted the message, not that it reached the inbox. Hourly limits are shared by campaigns using the same sender mailbox.</div>
        </Panel>}
      </TabsContent>

      <TabsContent value="pipeline" data-testid="overview-prospects-content" className="mt-0 space-y-5">
        {packageQuery.isLoading ? <LoadingPanel label="Checking prospect-management access"/> :
          packageQuery.isError ? <QueryProblem retry={() => void packageQuery.refetch()}/> :
            prospectAccess ? <><FollowUpsTodayPanel/><ProspectAnalyticsOverview/></> :
              <section className="overflow-hidden rounded-xl border border-[#e4ded0] bg-[#fffaf1] shadow-sm" data-testid="dashboard-prospect-access-prompt">
                <div className="grid gap-5 p-5 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center sm:p-6">
                  <span className="grid h-12 w-12 place-items-center rounded-xl border border-[#eadcc4] bg-white text-[#9a7446]"><LockKeyhole className="h-5 w-5"/></span>
                  <div><p className="mono text-[9px] font-semibold uppercase tracking-[.15em] text-[#94774d]">Prospect management</p><h2 className="display mt-1 text-[18px] font-bold text-[#3e3b32]">Bring your pipeline into the overview.</h2><p className="mt-1 max-w-2xl text-[11px] leading-5 text-[#766e5d]">Prospect stages, expected deal values, and follow-up tracking are available with eligible paid plans.</p></div>
                  <Link href="/plans" data-testid="link-dashboard-prospect-plans" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-[#8c6739] px-4 text-[11px] font-semibold text-white no-underline transition hover:bg-[#74542f]">View plans <ArrowRight className="h-3.5 w-3.5"/></Link>
                </div>
                <div className="grid gap-2 border-t border-[#eadfcf] bg-[#fffdf8] px-5 py-3 text-[10px] text-[#827965] sm:grid-cols-3 sm:px-6"><span>Pipeline stages and outcomes</span><span>Weighted expected value</span><span>Follow-ups and calendar</span></div>
              </section>}
      </TabsContent>
    </Tabs>

    <section aria-label="Workspace next steps" data-testid="dashboard-workspace-action-center" className="overflow-hidden rounded-xl border border-[#d2e0e2] bg-white shadow-[0_12px_30px_rgba(28,56,68,.07)]">
      <div className="grid lg:grid-cols-[minmax(250px,.85fr)_minmax(0,2fr)]">
        <div className="relative isolate overflow-hidden bg-gradient-to-br from-[#173b51] via-[#205766] to-[#26766c] p-5 text-white sm:p-6">
          <div aria-hidden="true" className="absolute -right-10 -top-12 -z-10 h-44 w-44 rounded-full border-[24px] border-white/5"/>
          <div aria-hidden="true" className="absolute -bottom-20 right-10 -z-10 h-48 w-48 rounded-full bg-[#a8d9bd]/10 blur-2xl"/>
          <p className="mono text-[9px] font-semibold uppercase tracking-[.17em] text-[#bcd8d1]">Workspace next steps</p>
          <h2 className="display mt-2 text-[21px] font-bold leading-tight tracking-[-.025em] text-white">Turn a clear view into your next move.</h2>
          <p className="mt-2 max-w-sm text-[11px] leading-5 text-[#d0e2de]">Your audience, delivery, and pipeline tools are connected here. Pick up where your workspace needs attention.</p>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#102f3b]/25 px-3 py-2 text-[10px] font-semibold text-[#e7f1ec]" data-testid="dashboard-email-setup-status"><span className={`h-1.5 w-1.5 rounded-full ${data.setupChecklist.emailSetup ? 'bg-[#a8e0bb]' : 'bg-[#f0bd70]'}`}/>{data.setupChecklist.emailSetup ? 'Email setup step complete' : 'Email setup needs attention'}</span>
            <Link href="/sending-settings" data-testid="link-dashboard-email-setup" className="inline-flex items-center gap-1.5 px-1 py-2 text-[10px] font-semibold text-white no-underline hover:underline">{data.setupChecklist.emailSetup ? 'Manage sender' : 'Set up email'} <ArrowRight className="h-3 w-3"/></Link>
          </div>
        </div>

        <div className="grid gap-3 bg-[#f8faf9] p-4 sm:grid-cols-3 sm:p-5">
          <Link href="/contacts" data-testid="link-dashboard-action-audience" className="group flex min-h-[142px] flex-col rounded-xl border border-[#d8e5ef] bg-gradient-to-br from-[#f0f6fc] to-white p-4 text-[#243a4e] no-underline transition hover:-translate-y-0.5 hover:border-[#b8d0e2] hover:shadow-md">
            <span className="flex items-center justify-between"><span className="grid h-9 w-9 place-items-center rounded-lg bg-[#dfebf6] text-[#386e9b]"><Users className="h-4 w-4"/></span><span className="mono text-[10px] font-bold text-[#4c7495]">{data.contacts.toLocaleString()}</span></span>
            <span className="mt-3 text-[12px] font-bold">Audience</span><span className="mt-1 text-[10px] leading-4 text-[#788793]">{data.companies.toLocaleString()} companies · {data.activeLists.toLocaleString()} active lists</span>
            <span className="mt-auto inline-flex items-center gap-1 pt-3 text-[10px] font-semibold text-[#356b99]">Manage contacts <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5"/></span>
          </Link>
          <Link href="/campaigns" data-testid="link-dashboard-action-campaigns" className="group flex min-h-[142px] flex-col rounded-xl border border-[#e7dfd1] bg-gradient-to-br from-[#fcf7ed] to-white p-4 text-[#443a2d] no-underline transition hover:-translate-y-0.5 hover:border-[#dfcba9] hover:shadow-md">
            <span className="flex items-center justify-between"><span className="grid h-9 w-9 place-items-center rounded-lg bg-[#f4e9d6] text-[#9c7040]"><Send className="h-4 w-4"/></span><span className="mono text-[10px] font-bold text-[#8e704a]">{activeCampaigns.length} active</span></span>
            <span className="mt-3 text-[12px] font-bold">Campaigns</span><span className="mt-1 text-[10px] leading-4 text-[#81796d]">{data.campaignCount.toLocaleString()} total · {activeCampaigns.length.toLocaleString()} queued or sending</span>
            <span className="mt-auto inline-flex items-center gap-1 pt-3 text-[10px] font-semibold text-[#8a673c]">Open campaign workspace <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5"/></span>
          </Link>
          <Link href={prospectAccess ? '/prospects' : '/plans'} data-testid="link-dashboard-action-pipeline" className="group flex min-h-[142px] flex-col rounded-xl border border-[#d4e5dc] bg-gradient-to-br from-[#eef7f1] to-white p-4 text-[#2c4638] no-underline transition hover:-translate-y-0.5 hover:border-[#b9d8c9] hover:shadow-md">
            <span className="flex items-center justify-between"><span className="grid h-9 w-9 place-items-center rounded-lg bg-[#dceee3] text-[#3c7a60]">{prospectAccess ? <Activity className="h-4 w-4"/> : <LockKeyhole className="h-4 w-4"/>}</span><span className="mono text-[9px] font-bold uppercase tracking-[.08em] text-[#54806a]">{prospectAccess ? 'Available' : 'Plan feature'}</span></span>
            <span className="mt-3 text-[12px] font-bold">Prospect pipeline</span><span className="mt-1 text-[10px] leading-4 text-[#77877d]">{prospectAccess ? 'Review stages, deal values, and follow-ups.' : 'See plans that include pipeline tools.'}</span>
            <span className="mt-auto inline-flex items-center gap-1 pt-3 text-[10px] font-semibold text-[#3d755c]">{prospectAccess ? 'Open prospects' : 'Compare plans'} <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5"/></span>
          </Link>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e4ebe7] bg-[#f6f8f6] px-5 py-3 text-[10px] text-[#718078] sm:px-6">
        <span>Account data stays private to your workspace.</span>
        <Link href="/plans" data-testid="link-dashboard-action-billing" className="inline-flex items-center gap-1 font-semibold text-[#4b6c60] no-underline hover:underline">Plan &amp; billing <ArrowRight className="h-3 w-3"/></Link>
      </div>
    </section>
  </div>;
}
const chartTooltip = { borderRadius: 8, border: '1px solid #dfe5e0', background: '#fffefa', fontSize: 12, boxShadow: '0 8px 24px rgba(35,48,59,.08)' };
function ChartHeading({ eyebrow, title, detail }: { eyebrow: string; title: string; detail: string }) {
  return <div><div className="mono text-[9px] uppercase tracking-[.16em] text-[#8a969d]">{eyebrow}</div><h2 className="display mt-1 text-[18px] font-bold text-[#263447]">{title}</h2><p className="mt-1 text-[11px] text-[#818c97]">{detail}</p></div>;
}
function ChartEmpty({ title, body }: { title: string; body: string }) {
  return <div className="flex min-h-[200px] flex-col items-center justify-center rounded-lg border border-dashed border-[#dce3de] bg-[#fbfcfa] px-6 text-center"><span className="grid h-9 w-9 place-items-center rounded-full bg-[#edf3ef] text-[#628071]"><Activity className="h-4 w-4"/></span><h3 className="mt-3 text-[12px] font-semibold text-[#394a56]">{title}</h3><p className="mt-1 max-w-xs text-[10px] leading-5 text-[#828d95]">{body}</p></div>;
}
function CampaignDatum({ label, value, hint }: { label: string; value: number | string; hint: string }) {
  return <div title={hint} className="min-w-0"><div className="truncate text-[8px] uppercase tracking-[.06em] text-[#9099a1]">{label}</div><div className="mono mt-0.5 text-[12px] font-medium text-[#425364]">{typeof value === 'number' ? value.toLocaleString() : value}</div></div>;
}
function AdminDashboardPage() {
  const query = useGetAdminDashboard(); const d = query.data;
  if (query.isLoading) return <LoadingPanel label="Loading platform overview"/>;
  if (query.isError || !d) return <QueryProblem retry={() => void query.refetch()}/>;

  const formatCurrency = (amount: number, currency: string) => {
    try {
      const digits = new Intl.NumberFormat(undefined, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
      return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: digits }).format(amount);
    } catch {
      return `${currency} ${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
    }
  };
  const monthLabel = (value: string) => {
    const [year, month] = value.split('-').map(Number);
    return new Intl.DateTimeFormat(undefined, { month: 'short' }).format(new Date(year, month - 1, 1));
  };
  const accountState = [
    { label: 'Enabled', value: d.activeUsers, color: '#4f8068' },
    { label: 'Pending', value: d.pendingUsers, color: '#d58a4b' },
    { label: 'Disabled', value: d.disabledUsers, color: '#a6afb8' },
  ];
  const activeEnvironmentLabel = d.billingEnvironment?.toUpperCase() ?? 'NO ACTIVE ENVIRONMENT';
  const maxPackageCount = Math.max(1, ...d.activeSubscriptionsByPackage.map(item => item.activeSubscriptions));
  const historyHasRegistrations = d.registrationsByMonth.some(item => item.registrations > 0);
  const historyHasRevenue = d.revenueTrend.some(item => item.revenue > 0);
  const quickLinks = [
    { href: '/admin/users', label: 'Manage accounts', detail: 'Access, verification and status', icon: Users, testId: 'link-admin-overview-accounts' },
    { href: '/admin/finance', label: 'Review finance', detail: 'Payment ledger and refunds', icon: ReceiptText, testId: 'link-admin-overview-finance' },
    { href: '/admin/billing', label: 'Billing & PG setup', detail: 'Gateway and online-payment controls', icon: CreditCard, testId: 'link-admin-overview-billing' },
    { href: '/admin/settings', label: 'Platform settings', detail: 'Operations and application email', icon: Settings2, testId: 'link-admin-overview-settings' },
    { href: '/admin/google-oauth', label: 'Gmail setup', detail: 'OAuth configuration', icon: ShieldCheck, testId: 'link-admin-overview-google-oauth' },
  ];
  return <div className="fade-in space-y-5">
    <PageHeading eyebrow="PLATFORM CONTROL / OPERATIONS" title="Platform overview" detail="Account access, subscription health, revenue and configuration at a glance."
      trailing={<div className="flex flex-wrap items-center gap-2"><span className="mono hidden text-[10px] text-[#87919b] sm:block">ACTIVE ENVIRONMENT</span><StatusPill tone={d.billingEnvironment === 'production' ? 'blue' : 'orange'}>{d.billingEnvironment ?? 'Not configured'}</StatusPill><span className="mono hidden text-[10px] text-[#87919b] sm:block">DEFAULT CURRENCY</span><StatusPill>{d.defaultCurrency}</StatusPill></div>}/>

    <section aria-label="Platform headline metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Panel className="p-4" style={{ backgroundColor: '#eaf3ff', borderColor: '#c7dcf3' }} data-testid="dashboard-value-new-accounts">
        <div className="flex items-start justify-between"><div className="text-[11px] font-semibold text-[#527393]">Registrations this month</div><span className="grid h-8 w-8 place-items-center rounded-md bg-[#dcecff] text-[#316ca4]"><UserRound className="h-4 w-4"/></span></div>
        <div className="display mt-3 text-[28px] font-bold leading-none tracking-[-.04em] text-[#294d70]">{d.newUsersThisMonth.toLocaleString()}</div>
        <div className="mt-2 text-[10px] text-[#71869a]">New platform accounts</div>
      </Panel>
      <Panel className="p-4" style={{ backgroundColor: '#eaf5ed', borderColor: '#c9e1d0' }} data-testid="dashboard-value-active-subscriptions">
        <div className="flex items-start justify-between"><div className="text-[11px] font-semibold text-[#557b61]">Active subscription access</div><span className="grid h-8 w-8 place-items-center rounded-md bg-[#dcefe1] text-[#3e7952]"><BadgeCheck className="h-4 w-4"/></span></div>
        <div className="display mt-3 text-[28px] font-bold leading-none tracking-[-.04em] text-[#28583b]">{d.activeSubscriptions.toLocaleString()}</div>
        <div className="mt-2 text-[10px] text-[#748a79]">{d.activeCustomers.toLocaleString()} accounts with access; may include gifted or comped</div>
      </Panel>
      <Panel className="p-4" style={d.subscriptionsEndingSoon > 0
        ? { backgroundColor: '#fff0dc', borderColor: '#e9cba6' }
        : { backgroundColor: '#fff7ec', borderColor: '#f0dec7' }} data-testid="dashboard-value-ending-soon">
        <div className="flex items-start justify-between"><div className="text-[11px] font-semibold text-[#8a6742]">Ending within 7 days</div><span className="grid h-8 w-8 place-items-center rounded-md bg-[#ffe6ca] text-[#b46a31]"><Clock3 className="h-4 w-4"/></span></div>
        <div className="display mt-3 text-[28px] font-bold leading-none tracking-[-.04em] text-[#734c2a]">{d.subscriptionsEndingSoon.toLocaleString()}</div>
        <div className="mt-2 text-[10px] text-[#947c61]">{d.subscriptionsEndingSoon ? 'Review renewals and customer access' : 'No upcoming expirations'}</div>
      </Panel>
      <Panel className="p-4" style={{ backgroundColor: '#f2edfb', borderColor: '#d7cbed' }} data-testid="dashboard-value-active-packages">
        <div className="flex items-start justify-between"><div className="text-[11px] font-semibold text-[#70618c]">Active packages</div><span className="grid h-8 w-8 place-items-center rounded-md bg-[#e9e1f7] text-[#765eaa]"><SlidersHorizontal className="h-4 w-4"/></span></div>
        <div className="display mt-3 text-[28px] font-bold leading-none tracking-[-.04em] text-[#4a3b69]">{d.activePackages.toLocaleString()}</div>
        <div className="mt-2 text-[10px] text-[#827695]">{d.packageVisibility === 'public' ? 'Packages visible to customers' : 'Packages currently hidden'}</div>
      </Panel>
    </section>

    <section aria-label="Account access and revenue" className="grid gap-4 xl:grid-cols-[.92fr_1.08fr]">
      <Panel className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><div className="mono text-[9px] uppercase tracking-[.15em] text-[#87919b]">ACCOUNT ACCESS</div><h2 className="display mt-1 text-[18px] font-bold text-[#263447]">Customer account state</h2></div>
          <Link href="/admin/users" data-testid="link-access-accounts" className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#245b9b] no-underline hover:underline">Accounts <ArrowRight className="h-3.5 w-3.5"/></Link>
        </div>
        <div className="mt-4 flex items-end justify-between gap-4">
          <div><div className="mono text-[9px] uppercase tracking-[.1em] text-[#8b95a1]">TOTAL ACCOUNTS</div><div className="display mt-1 text-[27px] font-bold leading-none text-[#192638]" data-testid="dashboard-value-total-accounts">{d.totalUsers.toLocaleString()}</div></div>
          <div className="text-right"><div className="text-[10px] text-[#808a97]">New this month</div><div className="mono mt-1 text-[13px] font-semibold text-[#425364]" data-testid="dashboard-value-monthly-registrations">{d.newUsersThisMonth.toLocaleString()}</div></div>
        </div>
        <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-[#edf0f2]" role="img" aria-label={`Account state: ${d.activeUsers} active, ${d.pendingUsers} pending, ${d.disabledUsers} disabled`}>
          {d.totalUsers > 0 && accountState.map(state => <span key={state.label} style={{ width: `${state.value / d.totalUsers * 100}%`, backgroundColor: state.color }} />)}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {accountState.map(state => <div key={state.label} className="border-l-2 pl-2.5" style={{ borderColor: state.color }}><div className="text-[10px] text-[#788390]">{state.label}</div><div className="mono mt-0.5 text-[13px] font-semibold text-[#334255]" data-testid={`dashboard-value-account-${state.label.toLowerCase()}`}>{state.value.toLocaleString()}</div></div>)}
        </div>
        {d.totalUsers === 0 && <p className="mt-3 text-[11px] text-[#798491]">No customer accounts have been created yet.</p>}
      </Panel>
      <Panel className="flex flex-col justify-between p-5" style={{ backgroundColor: '#e9f3ec', borderColor: '#c7ddce' }}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><div className="mono text-[9px] uppercase tracking-[.15em] text-[#71867b]">{activeEnvironmentLabel} BILLING / {d.defaultCurrency}</div><h2 className="display mt-1 text-[18px] font-bold text-[#263f37]">Net revenue</h2></div>
          <Link href="/admin/finance" data-testid="link-revenue-finance" className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#34776b] no-underline hover:underline">Payment ledger <ArrowRight className="h-3.5 w-3.5"/></Link>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div><div className="text-[10px] font-medium text-[#75877e]">This month</div><div className="display mt-1 text-[25px] font-bold tracking-[-.04em] text-[#25473d]" data-testid="dashboard-value-revenue-month">{formatCurrency(d.revenueThisMonth, d.defaultCurrency)}</div></div>
          <div className="sm:border-l sm:border-[#dce6e0] sm:pl-5"><div className="text-[10px] font-medium text-[#75877e]">Lifetime</div><div className="display mt-1 text-[25px] font-bold tracking-[-.04em] text-[#25473d]" data-testid="dashboard-value-revenue-lifetime">{formatCurrency(d.totalRevenue, d.defaultCurrency)}</div></div>
        </div>
        <p className="mt-4 border-t border-[#dce6e0] pt-3 text-[10px] leading-4 text-[#74877d]">{d.billingEnvironment ? `${d.billingEnvironment} payments only; the other environment is excluded. ` : 'No active billing environment; revenue is not reported. ' }Revenue is net of full refunds. Refunds are assigned to the original capture month because the ledger does not store refund timestamps.</p>
      </Panel>
    </section>

    <section aria-label="Six-month operating trends" className="grid gap-4 xl:grid-cols-2">
      <Panel className="p-5">
        <ChartHeading eyebrow="ACQUISITION / LAST 6 MONTHS" title="Registrations" detail="New accounts created each month"/>
        {historyHasRegistrations ? <div className="mt-4 h-[210px]" data-testid="chart-registrations">
          <ResponsiveContainer width="100%" height="100%"><BarChart data={d.registrationsByMonth} margin={{ top: 8, right: 6, left: -24, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#edf0ee"/><XAxis dataKey="month" tickFormatter={monthLabel} tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#87919b' }}/><YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#87919b' }}/><Tooltip contentStyle={chartTooltip} labelFormatter={label => monthLabel(String(label))} formatter={(value: number) => [value.toLocaleString(), 'Registrations']}/><Bar dataKey="registrations" name="Registrations" fill="#4f8068" radius={[3, 3, 0, 0]} maxBarSize={34}/>
          </BarChart></ResponsiveContainer>
        </div> : <div className="mt-4"><ChartEmpty title="No registrations in this period" body="Monthly account history will appear here once new customers register."/></div>}
      </Panel>
      <Panel className="p-5">
        <ChartHeading eyebrow={`REVENUE / ${activeEnvironmentLabel} / ${d.defaultCurrency} / LAST 6 MONTHS`} title="Net revenue trend" detail={d.billingEnvironment ? `Active ${d.billingEnvironment} environment; default currency only, with currencies never combined.` : 'Select an active Razorpay environment to display its revenue trend.'}/>
        {historyHasRevenue ? <div className="mt-4 h-[210px]" data-testid="chart-revenue-history">
          <ResponsiveContainer width="100%" height="100%"><BarChart data={d.revenueTrend} margin={{ top: 8, right: 6, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#edf0ee"/><XAxis dataKey="month" tickFormatter={monthLabel} tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#87919b' }}/><YAxis tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#87919b' }} tickFormatter={value => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(Number(value))}/><Tooltip contentStyle={chartTooltip} labelFormatter={label => monthLabel(String(label))} formatter={(value: number) => [formatCurrency(value, d.defaultCurrency), `Net ${d.defaultCurrency}`]}/><Bar dataKey="revenue" name={`Net ${d.defaultCurrency}`} fill="#3f7690" radius={[3, 3, 0, 0]} maxBarSize={34}/>
          </BarChart></ResponsiveContainer>
        </div> : <div className="mt-4"><ChartEmpty title="No revenue in this period" body={d.billingEnvironment ? `No ${d.billingEnvironment} revenue is recorded in ${d.defaultCurrency} for the six-month history.` : 'No active billing environment is configured, so no revenue trend can be shown.'}/></div>}
        <p className="mt-2 text-[10px] leading-4 text-[#7e8894]">Refunds are recorded against their original capture month; exact refund timing is not available in the ledger.</p>
      </Panel>
    </section>

    <section aria-label="Subscription plans and currency ledger" className="grid gap-4 xl:grid-cols-[.82fr_1.18fr]">
      <Panel className="p-5">
        <div className="flex items-start justify-between gap-3"><div><div className="mono text-[9px] uppercase tracking-[.15em] text-[#87919b]">CURRENT ACCESS</div><h2 className="display mt-1 text-[18px] font-bold text-[#263447]">Plan distribution</h2></div><Link href="/admin/packages" data-testid="link-package-billing" className="text-[11px] font-semibold text-[#245b9b] no-underline hover:underline">Manage packages <ArrowRight className="ml-1 inline h-3.5 w-3.5"/></Link></div>
        <p className="mt-1 text-[10px] leading-4 text-[#818c97]">Active subscription access by package; access may be gifted or comped.</p>
        {d.activeSubscriptionsByPackage.length ? <div className="mt-4 space-y-3">
          {d.activeSubscriptionsByPackage.map((item, index) => <div key={item.packageName} data-testid={`package-distribution-${index}`}>
            <div className="mb-1 flex items-baseline justify-between gap-3"><span className="truncate text-[11px] font-medium text-[#455365]">{item.packageName}</span><span className="mono shrink-0 text-[11px] font-semibold text-[#344154]">{item.activeSubscriptions.toLocaleString()}</span></div>
            <div className="h-1.5 overflow-hidden rounded-full bg-[#edf0f2]"><div className="h-full rounded-full bg-[#668ba1]" style={{ width: `${Math.max(item.activeSubscriptions > 0 ? 2 : 0, item.activeSubscriptions / maxPackageCount * 100)}%` }}/></div>
          </div>)}
        </div> : <div className="mt-4 rounded-md border border-dashed border-[#dce3de] bg-[#fbfcfa] px-4 py-7 text-center"><div className="text-[12px] font-semibold text-[#52616e]">No active package access</div><p className="mt-1 text-[10px] text-[#818c97]">Active plan assignments will appear here.</p></div>}
      </Panel>
      <Panel className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="mono text-[9px] uppercase tracking-[.15em] text-[#87919b]">LEDGER SUMMARY</div><h2 className="display mt-1 text-[18px] font-bold text-[#263447]">Revenue by currency</h2></div><Link href="/admin/finance" data-testid="link-currency-finance" className="text-[11px] font-semibold text-[#245b9b] no-underline hover:underline">Open finance <ArrowRight className="ml-1 inline h-3.5 w-3.5"/></Link></div>
        <p className="mt-1 text-[10px] leading-4 text-[#818c97]">{d.billingEnvironment ? `Each currency is reported separately. Values reflect ${d.billingEnvironment} capture totals net of full refunds.` : 'No active billing environment is configured, so no payment totals are included.'}</p>
        {d.revenueByCurrency.length ? <div className="mt-4 space-y-3">
          {d.revenueByCurrency.map(item => <div key={item.currency} data-testid={`currency-summary-${item.currency.toLowerCase()}`} className="rounded-md border border-[#e8ecef] bg-[#fbfcfb] p-3">
            <div className="mb-2 flex items-center justify-between border-b border-[#edf0f2] pb-2"><span className="mono text-[11px] font-semibold tracking-wide text-[#435465]">{item.currency}</span><span className="text-[9px] text-[#89939d]">MONTH / LIFETIME</span></div>
            <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 gap-y-2 text-[10px]">
              <span className="text-[#778390]">Net revenue</span><span className="mono text-right font-semibold text-[#334255]">{formatCurrency(item.revenueThisMonth, item.currency)}</span><span className="mono text-right font-semibold text-[#334255]">{formatCurrency(item.totalRevenue, item.currency)}</span>
              <span className="text-[#778390]">Captured / refunded</span><span className="text-right text-[#52616e]">{item.capturedPaymentsThisMonth.toLocaleString()} / {item.refundedPaymentsThisMonth.toLocaleString()} payments</span><span className="text-right text-[#52616e]">{item.capturedPaymentsTotal.toLocaleString()} / {item.refundedPaymentsTotal.toLocaleString()} payments</span>
              <span className="text-[#778390]">Captured gross</span><span className="mono text-right text-[#52616e]">{formatCurrency(item.capturedThisMonth, item.currency)}</span><span className="mono text-right text-[#52616e]">{formatCurrency(item.capturedLifetime, item.currency)}</span>
              <span className="text-[#778390]">Refunded</span><span className="mono text-right text-[#9a6547]">{formatCurrency(item.refundedThisMonth, item.currency)}</span><span className="mono text-right text-[#9a6547]">{formatCurrency(item.refundedLifetime, item.currency)}</span>
            </div>
          </div>)}
        </div> : <div className="mt-4 rounded-md border border-dashed border-[#dce3de] bg-[#fbfcfa] px-4 py-7 text-center"><div className="text-[12px] font-semibold text-[#52616e]">No payment activity recorded</div><p className="mt-1 text-[10px] text-[#818c97]">{d.billingEnvironment ? `Currency totals will appear after ${d.billingEnvironment} payments are captured.` : 'Select an active billing environment under Billing & plans to view its payments.'}</p></div>}
      </Panel>
    </section>

    <section aria-label="Platform configuration and recent accounts" className="grid gap-4 xl:grid-cols-[.9fr_1.1fr]">
      <Panel className="p-5">
        <div className="flex items-start justify-between gap-3"><div><div className="mono text-[9px] uppercase tracking-[.15em] text-[#87919b]">CONTROL PLANE</div><h2 className="display mt-1 text-[18px] font-bold text-[#263447]">Operational configuration</h2></div><Link href="/admin/settings" data-testid="link-configuration-settings" className="text-[11px] font-semibold text-[#245b9b] no-underline hover:underline">Settings <ArrowRight className="ml-1 inline h-3.5 w-3.5"/></Link></div>
        <div className="mt-4 divide-y divide-[#edf0f2]">
          <div className="flex items-center justify-between gap-3 py-2.5"><span className="text-[11px] text-[#657282]">Razorpay environment</span><StatusPill tone={d.billingEnvironment === 'production' ? 'blue' : 'orange'}>{d.billingEnvironment ? d.billingEnvironment : 'Not configured'}</StatusPill></div>
          <div className="flex items-center justify-between gap-3 py-2.5"><span className="text-[11px] text-[#657282]">Application SMTP</span><StatusPill tone={d.applicationEmailConfigured ? 'blue' : 'gray'}>{d.applicationEmailConfigured ? 'Settings saved' : 'Not configured'}</StatusPill></div>
          <div className="flex items-center justify-between gap-3 py-2.5"><span className="text-[11px] text-[#657282]">Maintenance mode</span><StatusPill tone={d.maintenanceMode ? 'orange' : 'blue'}>{d.maintenanceMode ? 'Enabled' : 'Off'}</StatusPill></div>
          <div className="flex items-center justify-between gap-3 py-2.5"><span className="text-[11px] text-[#657282]">Plan visibility</span><StatusPill tone={d.packageVisibility === 'public' ? 'blue' : 'gray'}>{d.packageVisibility === 'public' ? 'Public' : 'Hidden'}</StatusPill></div>
        </div>
        <p className="mt-2 border-t border-[#edf0f2] pt-3 text-[10px] leading-4 text-[#818c97]">SMTP status confirms saved settings only, not a successful connection or delivery. Email attempts: <span className="mono font-semibold text-[#566475]" data-testid="dashboard-value-email-attempts">{d.emailsSent.toLocaleString()}</span>; this is an attempt count, not confirmed inbox delivery.</p>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
          <Link href="/admin/billing" data-testid="link-configuration-billing" className="text-[10px] font-semibold text-[#245b9b] no-underline hover:underline">Billing &amp; PG setup</Link>
          <Link href="/admin/packages" data-testid="link-configuration-packages" className="text-[10px] font-semibold text-[#245b9b] no-underline hover:underline">Packages</Link>
          <Link href="/admin/settings" data-testid="link-configuration-platform" className="text-[10px] font-semibold text-[#245b9b] no-underline hover:underline">Platform settings</Link>
          <Link href="/admin/google-oauth" data-testid="link-configuration-oauth" className="text-[10px] font-semibold text-[#245b9b] no-underline hover:underline">Gmail OAuth</Link>
        </div>
      </Panel>
      <Panel className="p-5">
        <div className="flex items-start justify-between gap-3"><div><div className="mono text-[9px] uppercase tracking-[.15em] text-[#87919b]">LATEST SIGN-UPS</div><h2 className="display mt-1 text-[18px] font-bold text-[#263447]">Recent accounts</h2></div><Link href="/admin/users" data-testid="link-all-accounts" className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#245b9b] no-underline hover:underline">All accounts <ArrowRight className="h-3.5 w-3.5"/></Link></div>
        {d.recentUsers.length ? <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[490px] text-left"><thead><tr className="border-b border-[#e9edf0] text-[9px] uppercase tracking-[.11em] text-[#8b95a1]"><th className="pb-2 font-medium">Account</th><th className="pb-2 font-medium">Joined</th><th className="pb-2 font-medium">Access</th><th className="pb-2 font-medium">Plan</th></tr></thead><tbody>{d.recentUsers.map((u: AdminUser) => <tr key={u.id} data-testid={`row-recent-user-${u.id}`} className="border-b border-[#f0f2f4] last:border-0"><td className="py-2.5"><div className="text-[11px] font-semibold text-[#344154]">{u.firstName} {u.lastName}</div><div className="mt-0.5 text-[10px] text-[#7d8794]">{u.email}</div></td><td className="whitespace-nowrap py-2.5 text-[10px] text-[#6d7886]">{new Date(u.createdAt).toLocaleDateString()}</td><td className="py-2.5"><div className="flex flex-wrap gap-1"><StatusPill tone={u.active ? 'blue' : 'orange'}>{u.active ? 'Enabled' : 'Disabled'}</StatusPill>{!u.emailVerified && <StatusPill tone="orange">Unverified</StatusPill>}</div></td><td className="py-2.5 text-[10px] capitalize text-[#687484]">{u.subscriptionStatus || 'No plan'}</td></tr>)}</tbody></table></div> : <div className="mt-4 rounded-md border border-dashed border-[#dce3de] bg-[#fbfcfa] px-4 py-8 text-center"><div className="text-[12px] font-semibold text-[#52616e]">No recent accounts</div><p className="mt-1 text-[10px] text-[#818c97]">New tenant sign-ups will appear here.</p></div>}
      </Panel>
    </section>

    <Panel className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><Activity className="h-4 w-4 text-[#557b8f]"/><span className="text-[11px] font-semibold text-[#455365]">Quick access</span></div><nav aria-label="Admin destinations" className="flex flex-wrap gap-x-5 gap-y-2">{quickLinks.map(item => { const Icon = item.icon; return <Link key={item.href} href={item.href} data-testid={item.testId} title={item.detail} className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-[#536b7c] no-underline hover:text-[#174f99]"><Icon className="h-3.5 w-3.5"/>{item.label}</Link>; })}</nav></div>
    </Panel>
  </div>;
}
function AdminUsersPage() {
  const [search, setSearch] = useState(''); const [status, setStatus] = useState('all'); const [page, setPage] = useState(1);
  const params = useMemo(() => ({ search: search || undefined, status: status as 'all' | 'active' | 'inactive' | 'pending', page, pageSize: 12 }), [search, status, page]);
  const q = useListAdminUsers(params); const qc = useQueryClient(); const update = useUpdateAdminUserStatus(); const remove = useDeleteAdminUser();
  const [pendingAdminAction, setPendingAdminAction] = useState<{ kind: 'status'; user: AdminUser; nextActive: boolean } | { kind: 'delete'; user: AdminUser } | null>(null);
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const invalidate = () => { qc.invalidateQueries({ queryKey: getListAdminUsersQueryKey() }); qc.invalidateQueries({ queryKey: getGetAdminDashboardQueryKey() }); };
  const totalPages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;
  const setActive = (user: AdminUser) => setPendingAdminAction({ kind: 'status', user, nextActive: !user.active });
  const softDelete = (user: AdminUser) => setPendingAdminAction({ kind: 'delete', user });
  const confirmAdminAction = () => {
    if (!pendingAdminAction) return;
    const action = pendingAdminAction;
    setActionError('');
    if (action.kind === 'status') {
      update.mutate(
        { userId: action.user.id, data: { active: action.nextActive } },
        {
          onSuccess: () => { setPendingAdminAction(null); invalidate(); setActionMessage(`Account ${action.nextActive ? 'activated' : 'deactivated'}.`); },
          onError: error => { setPendingAdminAction(null); setActionError(getError(error)); },
        },
      );
    } else {
      remove.mutate(
        { userId: action.user.id },
        {
          onSuccess: () => { setPendingAdminAction(null); invalidate(); setActionMessage('Account soft-deleted.'); },
          onError: error => { setPendingAdminAction(null); setActionError(getError(error)); },
        },
      );
    }
  };
  return <><PageHeading eyebrow="CUSTOMER ACCOUNTS" title="Accounts" detail="Search and manage tenant access. Changes apply to the selected customer account."/>
    <AdminInactivityPanel/>
    <FormError message={actionError || undefined}/>
    {actionMessage && <div role="status" data-testid="status-admin-account-action" className="mb-4 rounded-md border border-[#cfe4d8] bg-[#f1f8f4] px-4 py-3 text-[12px] text-[#31674b]">{actionMessage}</div>}
    <Panel className="mb-4 p-4">
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8b95a1]"/>
          <input data-testid="input-account-search" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Search name, username, or email" className="h-10 w-full rounded-md border border-[#d8dde4] pl-9 pr-3 text-[13px] outline-none focus:border-[#3b73b8] focus:ring-2 focus:ring-[#dbe8f7]"/>
        </label>
        <div className="relative">
          <SlidersHorizontal className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8b95a1]"/>
          <select data-testid="select-account-status" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }} className="h-10 min-w-[172px] rounded-md border border-[#d8dde4] bg-white pl-9 pr-3 text-[12px] outline-none focus:border-[#3b73b8]">
            <option value="all">All accounts</option>
            <option value="active">Active</option>
            <option value="inactive">Disabled</option>
            <option value="pending">Pending verification</option>
          </select>
        </div>
      </div>
    </Panel>
    {q.isLoading ? <div className="space-y-2"><div className="h-14 animate-pulse rounded bg-[#eceff2]"/><div className="h-14 animate-pulse rounded bg-[#eceff2]"/><div className="h-14 animate-pulse rounded bg-[#eceff2]"/></div> : q.isError ? <QueryProblem retry={() => q.refetch()}/> : <Panel>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1000px] text-left">
          <thead className="bg-[#fafbfc]">
            <tr className="border-b border-[#e8ebef] text-[10px] uppercase tracking-[.12em] text-[#8893a0]">
              <th className="px-5 py-3 font-medium">Customer</th>
              <th className="px-4 py-3 font-medium">Created</th>
              <th className="px-4 py-3 font-medium">Last sign-in</th>
              <th className="px-4 py-3 font-medium">Subscription / end date</th>
              <th className="px-4 py-3 font-medium">Contacts</th>
              <th className="px-4 py-3 font-medium">Executed campaigns</th>
              <th className="px-4 py-3 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {q.data?.items.map((u: AdminUser) => {
              const subscriptionEnd = u.primaryEndsAt ? new Date(u.primaryEndsAt) : null;
              return <tr key={u.id} data-testid={`row-account-${u.id}`} className="border-b border-[#eef0f2] last:border-0 hover:bg-[#fcfcfd]">
                <td className="px-5 py-3.5">
                  <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                    <span>{u.firstName} {u.lastName}</span>
                    <span role="img" aria-label={u.active ? 'Account active' : 'Account disabled'} title={u.active ? 'Active account' : 'Disabled account'} data-testid={`icon-account-status-${u.id}`} className={u.active ? 'text-[#36815a]' : 'text-[#b66b35]'}>
                      {u.active ? <BadgeCheck className="h-4 w-4"/> : <CircleAlert className="h-4 w-4"/>}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[#7d8794]">
                    <span>{u.email} <span className="text-[#b1b8c0]">· @{u.username}</span></span>
                    {!u.emailVerified && <span className="font-medium text-[#aa5c24]">Email unverified</span>}
                  </div>
                </td>
                <td className="px-4 py-3 text-[11px] text-[#687484]">{new Date(u.createdAt).toLocaleDateString()}</td>
                <td className="px-4 py-3 text-[11px] text-[#687484]">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : '—'}</td>
                <td className="px-4 py-3 text-[11px] text-[#687484]">
                  <div className="font-medium text-[#465466]">{u.subscriptionStatus || u.primaryPackageName || 'No subscription'}</div>
                  <div className="mt-1 text-[10px] text-[#8993a0]" data-testid={`text-account-subscription-end-${u.id}`}>
                    {subscriptionEnd && Number.isFinite(subscriptionEnd.getTime()) ? `End date · ${subscriptionEnd.toLocaleDateString()}` : 'No subscription end date'}
                  </div>
                </td>
                <td className="px-4 py-3 text-[11px] text-[#687484]" data-testid={`text-account-contacts-${u.id}`}>{u.contactCount ?? 0}</td>
                <td className="px-4 py-3 text-[11px] text-[#687484]" data-testid={`text-account-campaigns-${u.id}`}>{u.executedCampaignCount ?? 0}</td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex gap-1">
                    <Button variant="outline" title={u.active ? 'Deactivate account' : 'Activate account'} aria-label={u.active ? 'Deactivate account' : 'Activate account'} className="min-h-8 px-2" testId={`button-toggle-account-${u.id}`} disabled={update.isPending} onClick={() => setActive(u)}><Power className="h-3.5 w-3.5"/></Button>
                    <Button variant="danger" title="Soft-delete account" aria-label="Soft-delete account" className="min-h-8 px-2" testId={`button-delete-account-${u.id}`} disabled={remove.isPending} onClick={() => softDelete(u)}><Trash2 className="h-3.5 w-3.5"/></Button>
                  </div>
                </td>
              </tr>;
            })}
            {!q.data?.items.length && <tr><td colSpan={7} className="px-5 py-16 text-center"><div className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-[#f1f4f7] text-[#778392]"><Search className="h-4 w-4"/></div><div className="mt-3 text-[13px] font-semibold">No matching accounts</div><div className="mt-1 text-[11px] text-[#7d8794]">Try another search or status filter.</div></td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-[#e8edf1] px-5 py-3">
        <span className="text-[11px] text-[#7d8794]">{q.data?.total || 0} accounts</span>
        <div className="flex items-center gap-2">
          <Button variant="quiet" className="min-h-8 px-2" testId="button-page-previous" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}><ChevronLeft className="h-4 w-4"/>Previous</Button>
          <span className="mono text-[10px] text-[#687484]">{page} / {totalPages}</span>
          <Button variant="quiet" className="min-h-8 px-2" testId="button-page-next" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next<ChevronRight className="h-4 w-4"/></Button>
        </div>
      </div>
    </Panel>}
    <ConfirmActionDialog
      open={Boolean(pendingAdminAction)}
      title={pendingAdminAction?.kind === 'delete' ? 'Soft-delete this account?' : pendingAdminAction?.nextActive ? 'Activate this account?' : 'Deactivate this account?'}
      description={pendingAdminAction?.kind === 'delete'
        ? `Soft-delete ${pendingAdminAction.user.email}? They will lose account access, and this action cannot be undone from this screen.`
        : pendingAdminAction ? `${pendingAdminAction.nextActive ? 'Allow' : 'Disable'} access for ${pendingAdminAction.user.firstName} ${pendingAdminAction.user.lastName} (${pendingAdminAction.user.email})?` : ''}
      confirmLabel={pendingAdminAction?.kind === 'delete' ? 'Soft-delete account' : pendingAdminAction?.nextActive ? 'Activate account' : 'Deactivate account'}
      destructive={pendingAdminAction?.kind === 'delete' || pendingAdminAction?.nextActive === false}
      pending={update.isPending || remove.isPending}
      onOpenChange={open => { if (!open && !update.isPending && !remove.isPending) setPendingAdminAction(null); }}
      onConfirm={confirmAdminAction}
      testId="dialog-admin-account-action"
    />
  </>;
}

function AdminInactivityPanel() {
  const [stage, setStage] = useState<'warning'|'suspension'|'removal'>('warning');
  const [templateId, setTemplateId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const qc = useQueryClient();
  const candidates = useListInactiveUsers(stage);
  const templates = useListEmailTemplates();
  const send = useSendInactivityNotice();
  const remove = useRemoveInactiveUser();
  const eligibleTemplates = (templates.data || []).filter(t => t.kind === (stage === 'suspension' ? 'suspension_notice' : 'inactive_warning'));
  useEffect(() => { setTemplateId(eligibleTemplates[0]?.id || ''); }, [stage, templates.data]);
  const refresh = () => { void qc.invalidateQueries({ queryKey: getListInactiveUsersQueryKey(stage) }); void qc.invalidateQueries({ queryKey: getListAdminUsersQueryKey() }); };
  const sendNotice = (user: InactiveUser) => {
    setError(''); setMessage('');
    send.mutate({ userId: user.id, data: { stage: stage as 'warning'|'suspension', templateId } }, {
      onSuccess: () => { refresh(); setMessage(stage === 'warning' ? 'Warning email sent.' : 'Suspension email sent and account access disabled.'); },
      onError: e => setError(getError(e)),
    });
  };
  const softRemove = (user: InactiveUser) => {
    if (!window.confirm(`Soft-delete ${user.email}? The account will be recoverable through the existing removal process.`)) return;
    remove.mutate({ userId: user.id }, { onSuccess: () => { refresh(); setMessage('Account soft-deleted.'); }, onError: e => setError(getError(e)) });
  };
  return <Panel className="mb-4 p-4" style={{ backgroundColor: '#fff6e8', borderColor: '#ead2ae' }}>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><div className="mono text-[9px] uppercase tracking-[.14em] text-[#87919b]">MANUAL LIFECYCLE REVIEW</div><h2 className="display mt-1 text-[16px] font-bold">Inactive accounts</h2><p className="mt-1 text-[11px] text-[#718091]">Check eligible accounts, send an approved template, and apply soft-removal after the configured grace period.</p></div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-[10px] font-medium text-[#687484]">Review stage<select value={stage} onChange={e => setStage(e.target.value as typeof stage)} className="mt-1 block h-9 rounded-md border border-[#d8dde4] bg-white px-2 text-[12px]"><option value="warning">Warning due</option><option value="suspension">Suspension due</option><option value="removal">Soft-delete due</option></select></label>
        {stage !== 'removal' && <label className="text-[10px] font-medium text-[#687484]">Email template<select value={templateId} onChange={e => setTemplateId(e.target.value)} className="mt-1 block h-9 max-w-[220px] rounded-md border border-[#d8dde4] bg-white px-2 text-[12px]"><option value="">Choose template</option>{eligibleTemplates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
        <Link href="/admin/email-templates" className="mb-2 text-[11px] font-semibold text-[#245b9b] no-underline hover:underline">Manage templates</Link>
      </div>
    </div>
    {error && <div role="alert" className="mt-3"><FormError message={error}/></div>}
    {message && <p role="status" className="mt-3 text-[11px] text-[#31674b]">{message}</p>}
    {candidates.isLoading ? <p className="mt-4 text-[12px] text-[#718091]">Checking eligibility…</p> : candidates.isError ? <div className="mt-3"><QueryProblem retry={() => candidates.refetch()}/></div> :
      candidates.data?.length ? <div className="mt-3 divide-y divide-[#eef0f2]">{candidates.data.map((user: InactiveUser) => <div key={user.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5"><div><div className="text-[12px] font-semibold">{user.firstName} {user.lastName}</div><div className="text-[11px] text-[#778291]">{user.email} · last activity {new Date(user.lastActivityAt).toLocaleDateString()}</div></div>{stage === 'removal' ? <Button variant="danger" testId={`button-inactivity-remove-${user.id}`} disabled={remove.isPending} onClick={() => softRemove(user)}>Soft-delete</Button> : <Button variant={stage === 'suspension' ? 'danger' : 'outline'} testId={`button-inactivity-send-${user.id}`} disabled={!templateId || send.isPending} onClick={() => sendNotice(user)}>{stage === 'warning' ? 'Send warning' : 'Send & suspend'}</Button>}</div>)}</div> : <p className="mt-4 text-[12px] text-[#718091]">No accounts are currently eligible for this stage.</p>}
  </Panel>;
}

function AdminEmailTemplatesPage() {
  const q = useListEmailTemplates();
  const qc = useQueryClient();
  const create = useCreateEmailTemplate();
  const update = useUpdateEmailTemplate();
  const remove = useDeleteEmailTemplate();
  const empty = { name: '', kind: 'inactive_warning' as 'inactive_warning'|'suspension_notice', subject: '', htmlBody: '' };
  const [draft, setDraft] = useState(empty);
  const [editingId, setEditingId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const subjectRef = useRef<HTMLInputElement | null>(null);
  const placeholders = [
    ['First name', '{{firstName}}', 'firstName'],
    ['Last name', '{{lastName}}', 'lastName'],
    ['Email', '{{email}}', 'email'],
    ['Username', '{{username}}', 'username'],
    ['Application name', '{{applicationName}}', 'applicationName'],
  ] as const;
  const insertPlaceholder = (field: 'subject', token: string) => {
    const input = subjectRef.current;
    if (!input) return;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    const updated = `${input.value.slice(0, start)}${token}${input.value.slice(end)}`;
    setDraft(current => ({ ...current, [field]: updated }));
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(start + token.length, start + token.length);
    });
  };
  const placeholderPicker = (field: 'subject') => (
    <div className="mt-2">
      <div className="mb-1.5 text-[10px] font-medium text-[#687484]">Insert placeholder</div>
      <div className="flex flex-wrap gap-1.5">
        {placeholders.map(([label, token, key]) => (
          <button
            key={key}
            type="button"
            data-testid={`button-insert-placeholder-${field}-${key}`}
            aria-label={`Insert ${token} placeholder into subject`}
            onClick={() => insertPlaceholder(field, token)}
            className="rounded border border-[#d8e2ed] bg-[#f7faff] px-2 py-1 text-[10px] text-[#245b9b] hover:bg-[#edf4fc] focus:outline-none focus:ring-2 focus:ring-[#b8d2ef]"
          >
            {label} <code className="ml-1">{token}</code>
          </button>
        ))}
      </div>
    </div>
  );
  const refresh = () => { void qc.invalidateQueries({ queryKey: getListEmailTemplatesQueryKey() }); };
  const edit = (template: EmailTemplate) => { setEditingId(template.id); setDraft({ name: template.name, kind: template.kind, subject: template.subject, htmlBody: template.htmlBody }); setError(''); setMessage(''); };
  const save = (e: FormEvent) => {
    e.preventDefault(); setError(''); setMessage('');
    const callbacks = { onSuccess: () => { setDraft(empty); setEditingId(''); refresh(); setMessage('Template saved.'); }, onError: (e: unknown) => setError(getError(e)) };
    if (editingId) update.mutate({ templateId: editingId, data: draft }, callbacks);
    else create.mutate({ data: draft }, callbacks);
  };
  const deleteTemplate = (template: EmailTemplate) => {
    if (!window.confirm(`Delete template “${template.name}”?`)) return;
    remove.mutate({ templateId: template.id }, { onSuccess: () => { refresh(); if (editingId === template.id) { setEditingId(''); setDraft(empty); } }, onError: e => setError(getError(e)) });
  };
  return <><PageHeading eyebrow="PLATFORM CONFIGURATION" title="Inactivity email templates" detail="Create and format warning and suspension emails with the visual editor. Use the placeholder buttons to personalize each message."/>
    <Panel className="mb-4 p-5"><form onSubmit={save} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Template name" value={draft.name} onChange={v => setDraft({ ...draft, name: v })} testId="input-inactivity-template-name" required/>
      <label className="text-[11px] font-medium text-[#687484]">Template type<select value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value as typeof draft.kind })} className="mt-1 block h-10 w-full rounded-md border border-[#d8dde4] bg-white px-3 text-[12px]"><option value="inactive_warning">Inactivity warning</option><option value="suspension_notice">Suspension notice</option></select></label></div>
      <div>
        <label htmlFor="input-inactivity-template-subject" className="block text-[11px] font-medium text-[#687484]">Subject</label>
        <input ref={subjectRef} id="input-inactivity-template-subject" data-testid="input-inactivity-template-subject" required maxLength={200} value={draft.subject} onChange={e => setDraft({ ...draft, subject: e.target.value })} className="mt-1 h-10 w-full rounded-md border border-[#d8dde4] px-3 text-[12px] outline-none focus:border-[#3b73b8]"/>
        {placeholderPicker('subject')}
      </div>
      <div>
        <div className="mb-1 text-[11px] font-medium text-[#687484]">Email message</div>
        <RichTextEditor
          value={draft.htmlBody}
          onChange={htmlBody => setDraft(current => ({ ...current, htmlBody }))}
          placeholders={placeholders.map(([label, token]) => ({ label, token }))}
          placeholderTitle="Personalize this email"
          placeholderDescription="Choose a placeholder to add it at your cursor position in the message."
          testId="input-inactivity-template-body"
        />
      </div>
      <div className="flex items-center gap-2"><Button type="submit" testId="button-save-inactivity-template" disabled={create.isPending || update.isPending}>{editingId ? 'Save changes' : 'Create template'}</Button>{editingId && <Button variant="quiet" testId="button-cancel-template-edit" onClick={() => { setEditingId(''); setDraft(empty); }}>Cancel edit</Button>}</div>
      {error && <FormError message={error}/>}
      {message && <p role="status" className="text-[11px] text-[#31674b]">{message}</p>}
    </form></Panel>
    <Panel><div className="divide-y divide-[#eef0f2] px-5">{q.data?.map((t: EmailTemplate) => <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div><div className="text-[12px] font-semibold">{t.name}</div><div className="mt-1 text-[11px] text-[#778291]">{t.kind === 'inactive_warning' ? 'Inactivity warning' : 'Suspension notice'} · {t.subject}</div></div><div className="flex gap-2"><Button variant="outline" testId={`button-edit-template-${t.id}`} onClick={() => edit(t)}>Edit</Button><Button variant="danger" testId={`button-delete-template-${t.id}`} disabled={remove.isPending} onClick={() => deleteTemplate(t)}>Delete</Button></div></div>)}{q.isLoading && <p className="py-5 text-[12px]">Loading templates…</p>}{!q.isLoading && !q.data?.length && <p className="py-5 text-[12px] text-[#778291]">No templates yet.</p>}</div></Panel>
  </>;
}
const settingGroups: Array<{ title: string; description?: string; fields: Array<[keyof PlatformSettingsInput, string, 'text' | 'number' | 'boolean' | 'list' | 'select', string[]?]> }> = [
  { title: 'Identity & defaults', fields: [['applicationName','Application name','text'],['defaultCurrency','Default currency','text'],['defaultTimezone','Default timezone','text'],['dateFormat','Date format','text'],['supportEmail','Support email','text'],['supportPhone','Support phone','text'],['maintenanceMode','Maintenance mode','boolean']] },
  { title: 'Account & authentication', fields: [['maxContactsPerUser','Contacts per user','number'],['maxUploadFileSizeMb','Upload file size limit (MB)','number'],['allowedContactFileTypes','Allowed contact file types','list'],['passwordMinimumLength','Minimum password length','number'],['otpExpiryMinutes','OTP expiry (minutes)','number'],['maxOtpAttempts','Maximum OTP attempts','number'],['loginAttemptThreshold','Login attempt threshold','number'],['sessionDurationHours','Session duration (hours)','number']] },
  { title: 'Inactivity lifecycle', description: 'Review accounts manually from Accounts. Warning emails begin after the configured inactive period; sending a suspension notice disables access. Eligible accounts are soft-deleted after the suspension grace period.', fields: [['inactiveUserMonths','Months inactive before warning','number'],['inactivityWarningDays','Days after warning before suspension','number'],['inactivityRemovalDays','Days suspended before soft-delete','number']] },
  { title: 'Sending & delivery', fields: [['defaultEmailsPerHour','Default emails per hour','number'],['maxEmailsPerDay','Maximum emails per day','number'],['maxCampaignSize','Maximum campaign size','number'],['maxConcurrentCampaigns','Concurrent campaigns','number'],['retryAttempts','Retry attempts','number'],['retryDelaySeconds','Retry delay (seconds)','number'],['bounceThreshold','Bounce threshold','number'],['deliveryTrackingEnabled','Request SMTP delivery notices (best effort)','boolean'],['queuePollingSeconds','Queue polling (seconds)','number']] },
  { title: 'Campaign content tests', description: 'Set the number of subject, greeting, and signature options required to split recipients across a test, and the maximum options allowed. Below the minimum, the first option is used for everyone.', fields: [['subjectVariantMinimum','Minimum subject options','number'],['subjectVariantMaximum','Maximum subject options','number'],['greetingVariantMinimum','Minimum greeting options','number'],['greetingVariantMaximum','Maximum greeting options','number'],['signatureVariantMinimum','Minimum signature options','number'],['signatureVariantMaximum','Maximum signature options','number']] },
  { title: 'Campaign content policy', description: 'Add blocked words or phrases one at a time. They are checked in subject lines, greetings, body text, HTML content, and signatures. Separators such as spaces, dots, brackets, and zero-width characters between letters do not bypass the check.', fields: [['prohibitedEmailKeywords','Blocked words and phrases','list']] },
  { title: 'Subscription rules', fields: [['allowUserWithoutSubscription','Allow accounts without subscription','boolean'],['gracePeriodDays','Grace period (days)','number'],['packageVisibility','Package visibility','select',['public','hidden']]] },
  { title: 'Error diagnostics', description: 'Capture sanitized details for unexpected API failures. Full reports are available only to superadmins; other users receive a reference ID. Records older than 14 days are trimmed on capture or review and are limited to 500.', fields: [['apiErrorDiagnosticsEnabled','Capture detailed server errors','boolean']] },
];
const blockedTermPreviewFields = [
  { key: 'subject', label: 'Campaign subject', rows: 2 },
  { key: 'greeting', label: 'Greeting', rows: 2 },
  { key: 'body', label: 'Body text', rows: 4 },
  { key: 'htmlBody', label: 'HTML body', rows: 4 },
  { key: 'signature', label: 'Signature', rows: 2 },
] as const;
type BlockedTermPreviewFields = { subject: string; greeting: string; body: string; htmlBody: string; signature: string };
function SettingsGroup({ title, description, fields, values, setValues }: { title: string; description?: string; fields: Array<[keyof PlatformSettingsInput, string, 'text'|'number'|'boolean'|'list'|'select', string[]?]>; values: Fields; setValues: (v: Fields) => void }) {
  return <Panel className="p-5 md:p-6"><div className="mb-5"><h2 className="display text-[18px] font-bold">{title}</h2>{description && <p className="mt-1.5 max-w-3xl text-[12px] leading-5 text-[#687587]">{description}</p>}</div><div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">{fields.map(([key, label, type, options]) => <div key={key as string} className={key === 'prohibitedEmailKeywords' ? 'sm:col-span-2' : type === 'boolean' ? 'flex min-h-10 items-center justify-between gap-4 rounded-md border border-[#e4e8ec] px-3' : ''}>{type === 'boolean' ? <><span className="text-[12px] font-medium text-[#344154]">{label}</span><button type="button" data-testid={`toggle-setting-${String(key)}`} aria-pressed={!!values[key]} onClick={() => setValues({ ...values, [key]: !values[key] })} className={cn('relative h-[22px] w-10 rounded-full transition-colors', values[key] ? 'bg-[#245b9b]' : 'bg-[#c8ced5]')}><span className={cn('absolute top-[3px] h-4 w-4 rounded-full bg-white transition-transform', values[key] ? 'translate-x-[21px]' : 'translate-x-[3px]')}/></button></> : type === 'select' ? <SelectField label={label} value={String(values[key] ?? options?.[0] ?? '')} onChange={v => setValues({ ...values, [key]: v })} options={options || []} testId={`select-setting-${String(key)}`}/> : type === 'list' && key === 'prohibitedEmailKeywords' ? <BlockedWordsEditor label={label} words={Array.isArray(values[key]) ? values[key] as string[] : []} onChange={words => setValues({ ...values, [key]: words })}/> : <Field label={label} value={Array.isArray(values[key]) ? (values[key] as string[]).join(', ') : String(values[key] ?? '')} onChange={v => setValues({ ...values, [key]: type === 'number' ? (v === '' ? '' : Number(v)) : type === 'list' ? v.split(',').map(x => x.trim()).filter(Boolean) : v })} testId={`input-setting-${String(key)}`} type={type === 'number' ? 'number' : 'text'}/>}</div>)}</div></Panel>;
}
function BlockedWordsEditor({ label, words, onChange }: { label: string; words: string[]; onChange: (words: string[]) => void }) {
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');
  const [sampleFields, setSampleFields] = useState<BlockedTermPreviewFields>({
    subject: '',
    greeting: '',
    body: '',
    htmlBody: '',
    signature: '',
  });
  const [previewResult, setPreviewResult] = useState<BlockedTermPreviewResult | null>(null);
  const [previewedInput, setPreviewedInput] = useState<string | null>(null);
  const preview = usePreviewBlockedTerms();

  const clearPreview = () => {
    setPreviewResult(null);
    setPreviewedInput(null);
    preview.reset();
  };

  const updateWords = (updatedWords: string[]) => {
    clearPreview();
    onChange(updatedWords);
  };

  const addWords = () => {
    const additions = draft.split(',').map(word => word.trim()).filter(Boolean);
    if (!additions.length) {
      setMessage('Enter a word or phrase first.');
      return;
    }
    if (additions.some(word => word.length > 100)) {
      setMessage('Each word or phrase must be 100 characters or fewer.');
      return;
    }
    const known = new Set(words.map(word => word.toLocaleLowerCase()));
    const uniqueAdditions = additions.filter(word => {
      const normalized = word.toLocaleLowerCase();
      if (known.has(normalized)) return false;
      known.add(normalized);
      return true;
    });
    if (!uniqueAdditions.length) {
      setMessage('Those words are already in the list.');
      return;
    }
    if (words.length + uniqueAdditions.length > 200) {
      setMessage('You can add up to 200 words or phrases.');
      return;
    }
    updateWords([...words, ...uniqueAdditions]);
    setDraft('');
    setMessage('');
  };

  return <div className="space-y-2.5">
    <span className="block text-[12px] font-semibold text-[#344154]">{label}</span>
    <div className="flex flex-col gap-2 sm:flex-row">
      <input
        data-testid="input-prohibited-keyword"
        type="text"
        value={draft}
        onChange={event => { setDraft(event.target.value); setMessage(''); }}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addWords(); } }}
        placeholder="Type a word or phrase"
        aria-label="Word or phrase to block"
        className="h-10 min-w-0 flex-1 rounded-md border border-[#d8dde4] bg-white px-3 text-[13px] text-[#182333] outline-none focus:border-[#3b73b8] focus:ring-2 focus:ring-[#dbe8f7] placeholder:text-[#a0a8b3]"
      />
      <Button testId="button-add-prohibited-keyword" variant="outline" onClick={addWords}>Add</Button>
    </div>
    {message && <p role="alert" className="text-[11px] text-[#a95218]">{message}</p>}
    <div className="rounded-md border border-[#e4e8ec] bg-[#fafbfc] p-3" aria-live="polite">
      {words.length ? <div className="flex flex-wrap gap-2">
        {words.map((word, index) => <span key={`${word}-${index}`} className="inline-flex max-w-full items-center gap-2 rounded-full border border-[#dbe2ea] bg-white py-1 pl-3 pr-1 text-[12px] text-[#344154]">
          <span className="break-all">{word}</span>
          <button type="button" data-testid={`button-remove-prohibited-keyword-${index}`} aria-label={`Remove ${word}`} title={`Remove ${word}`} onClick={() => updateWords(words.filter((_, wordIndex) => wordIndex !== index))} className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[#687484] hover:bg-[#f0f2f4] hover:text-[#a13d36]">
            <X aria-hidden="true" className="h-3.5 w-3.5"/>
          </button>
        </span>)}
      </div> : <p className="text-[12px] text-[#7d8794]">No blocked words or phrases added yet.</p>}
      <p className="mt-2 text-right text-[10px] text-[#7d8794]">{words.length} / 200</p>
    </div>
    <div className="space-y-2 rounded-md border border-[#e4e8ec] bg-white p-3">
      <div>
        <h3 className="text-[12px] font-semibold text-[#344154]">Preview blocked-term matches</h3>
        <p className="mt-1 text-[11px] leading-4 text-[#778392]">Enter sample campaign content to see which fields match the words currently in this form, including unsaved edits. Previewing does not save settings or send email.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {blockedTermPreviewFields.map(field => (
          <label key={field.key} className={field.key === 'body' || field.key === 'htmlBody' ? 'sm:col-span-2' : ''}>
            <span className="mb-1 block text-[11px] font-medium text-[#344154]">{field.label}</span>
            <textarea
              data-testid={`input-blocked-term-preview-${field.key}`}
              aria-label={field.label}
              value={sampleFields[field.key]}
              maxLength={10000}
              rows={field.rows}
              onChange={event => {
                setSampleFields({ ...sampleFields, [field.key]: event.target.value });
                clearPreview();
              }}
              placeholder={`Paste or type sample ${field.label.toLocaleLowerCase()}`}
              className="min-h-16 w-full resize-y rounded-md border border-[#d8dde4] bg-white px-3 py-2 text-[12px] leading-5 text-[#182333] outline-none focus:border-[#3b73b8] focus:ring-2 focus:ring-[#dbe8f7] placeholder:text-[#a0a8b3]"
            />
            <span className="mt-1 block text-right text-[10px] text-[#7d8794]">{sampleFields[field.key].length} / 10000 characters</span>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          testId="button-preview-blocked-terms"
          variant="outline"
          disabled={preview.isPending || words.length > 200}
          onClick={() => {
            const submittedInput = JSON.stringify([sampleFields, words]);
            setPreviewResult(null);
            setPreviewedInput(null);
            preview.mutate(
              { data: { sampleFields, prohibitedEmailKeywords: words } },
              {
                onSuccess: result => {
                  setPreviewResult(result);
                  setPreviewedInput(submittedInput);
                },
              },
            );
          }}
        >
          {preview.isPending ? 'Checking…' : 'Preview matches'}
        </Button>
      </div>
      {preview.isError && <p role="alert" data-testid="error-blocked-term-preview" className="text-[11px] text-[#a95218]">{getError(preview.error)}</p>}
      {previewResult && previewedInput === JSON.stringify([sampleFields, words]) && <div role="status" aria-live="polite" data-testid="result-blocked-term-preview" className="space-y-2">
        {blockedTermPreviewFields.map(field => {
          const sampleText = sampleFields[field.key];
          const fieldResult = previewResult[field.key];
          const hasMatches = fieldResult.matchedKeywords.length > 0;
          return <div key={field.key} data-testid={`result-blocked-term-preview-${field.key}`} className={`rounded-md border px-3 py-2 text-[11px] ${hasMatches ? 'border-[#f0d5bd] bg-[#fff8f1] text-[#99501e]' : 'border-[#dce9df] bg-[#f5faf6] text-[#416b4b]'}`}>
            <p className="font-semibold">{field.label}</p>
            {hasMatches
              ? <>
                  <p>Blocked by: {fieldResult.matchedKeywords.join(', ')}</p>
                  <p className="mt-2 whitespace-pre-wrap break-words text-[#344154]" data-testid={`preview-blocked-term-sample-${field.key}`}>
                    {(() => {
                      let cursor = 0;
                      const parts: ReactNode[] = [];
                      for (const [index, range] of fieldResult.matchRanges.entries()) {
                        if (range.start > cursor) parts.push(sampleText.slice(cursor, range.start));
                        parts.push(<mark
                          key={`${range.start}-${range.end}-${index}`}
                          title={`Blocked term: ${range.keywords.join(', ')}`}
                          className="rounded-sm bg-[#ffd8a8] px-0.5 text-[#783b13] underline decoration-[#b66320] decoration-2 underline-offset-2"
                        >{sampleText.slice(range.start, range.end)}</mark>);
                        cursor = range.end;
                      }
                      if (cursor < sampleText.length) parts.push(sampleText.slice(cursor));
                      return parts;
                    })()}
                  </p>
                </>
              : <p>No blocked terms matched.</p>}
          </div>;
        })}
      </div>}
    </div>
  </div>;
}
type SmtpProvider = 'google_workspace' | 'gmail' | 'microsoft_365' | 'zeptomail' | 'other';
const SMTP_PROVIDER_OPTIONS = [
  { value: 'google_workspace', label: 'Google Workspace' },
  { value: 'gmail', label: 'Gmail' },
  { value: 'microsoft_365', label: 'Microsoft 365' },
  { value: 'zeptomail', label: 'ZeptoMail (transactional email only)' },
  { value: 'other', label: 'Other SMTP provider' },
];
const SMTP_PROVIDER_PRESETS: Partial<Record<SmtpProvider, { host: string; port: string; encryption: 'tls' }>> = {
  google_workspace: { host: 'smtp.gmail.com', port: '587', encryption: 'tls' },
  gmail: { host: 'smtp.gmail.com', port: '587', encryption: 'tls' },
  microsoft_365: { host: 'smtp.office365.com', port: '587', encryption: 'tls' },
  zeptomail: { host: 'smtp.zeptomail.com', port: '587', encryption: 'tls' },
};

function AdminSettingsPage() {
  const q = useGetAdminSettings();
  const emailQ = useGetApplicationEmailSettings();
  const qc = useQueryClient();
  const save = useUpdateAdminSettings();
  const saveEmail = useUpdateApplicationEmailSettings();
  const testSend = useSendApplicationEmailTest();
  const [settings, setSettings] = useState<Fields | null>(null);
  const [smtp, setSmtp] = useState<Record<string, string>>({ provider: 'other' });
  const [variantLimitsError, setVariantLimitsError] = useState('');
  const [settingsVersion, setSettingsVersion] = useState('');
  const [settingsConflict, setSettingsConflict] = useState('');
  const [activeSettingsTab, setActiveSettingsTab] = useState<'platform' | 'campaigns' | 'email' | 'diagnostics'>('platform');

  useEffect(() => {
    if (q.data) {
      const { updatedAt: _updatedAt, settingsVersion: version, ...rest } = q.data;
      setSettings(rest as unknown as Fields);
      setSettingsVersion(version);
    }
  }, [q.data]);

  useEffect(() => {
    if (emailQ.data) {
      setSmtp((previous) => ({
        ...previous,
        provider: emailQ.data.provider,
        host: emailQ.data.host || '',
        port: emailQ.data.port == null ? '' : String(emailQ.data.port),
        encryption: emailQ.data.encryption || '',
        username: emailQ.data.username || '',
        fromName: emailQ.data.fromName || '',
        fromEmail: emailQ.data.fromEmail || '',
        replyTo: emailQ.data.replyTo || '',
        password: '',
      }));
    }
  }, [emailQ.data]);

  const savePlatform = (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    const variantBounds = [
      ['subjectVariantMinimum', 'subjectVariantMaximum'],
      ['greetingVariantMinimum', 'greetingVariantMaximum'],
      ['signatureVariantMinimum', 'signatureVariantMaximum'],
    ] as const;
    const invalidBounds = variantBounds.some(([minimumKey, maximumKey]) => {
      const minimum = Number(settings[minimumKey]);
      const maximum = Number(settings[maximumKey]);
      return (
        !Number.isInteger(minimum) ||
        !Number.isInteger(maximum) ||
        minimum < 2 ||
        maximum > 20 ||
        minimum > maximum
      );
    });
    if (invalidBounds) {
      setVariantLimitsError('Each minimum must be between 1 and its maximum, and each maximum must be 20 or less.');
      return;
    }
    setVariantLimitsError('');
    setSettingsConflict('');
    save.mutate(
      {
        data: {
          ...(settings as unknown as PlatformSettingsInput),
          expectedSettingsVersion: settingsVersion,
        },
      },
      {
        onSuccess: () => {
          setSettingsConflict('');
          qc.invalidateQueries({ queryKey: getGetAdminSettingsQueryKey() });
          qc.invalidateQueries({ queryKey: getGetMaintenanceStatusQueryKey() });
        },
        onError: (error) => {
          const errorData = error && typeof error === 'object' && 'data' in error
            ? error.data
            : undefined;
          if (
            errorData &&
            typeof errorData === 'object' &&
            'code' in errorData &&
            errorData.code === 'STALE_PLATFORM_SETTINGS'
          ) {
            setSettingsConflict('Another administrator changed these settings. The latest values have been loaded; review them and save again.');
            void q.refetch();
          }
        },
      },
    );
  };

  const setSmtpProvider = (provider: SmtpProvider) => {
    const preset = SMTP_PROVIDER_PRESETS[provider];
    setSmtp((current) => ({
      ...current,
      provider,
      host: preset?.host ?? '',
      port: preset?.port ?? '',
      encryption: preset?.encryption ?? '',
    }));
  };

  const saveSmtp = (e: FormEvent) => {
    e.preventDefault();
    const body: ApplicationEmailSettingsInput = {
      provider: smtp.provider as SmtpProvider,
      host: smtp.host,
      port: Number(smtp.port),
      encryption: smtp.encryption as 'none' | 'ssl' | 'tls',
      username: smtp.username,
      fromName: smtp.fromName,
      fromEmail: smtp.fromEmail,
      ...(smtp.replyTo ? { replyTo: smtp.replyTo } : {}),
      ...(smtp.password ? { password: smtp.password } : {}),
    };
    saveEmail.mutate(
      { data: body },
      {
        onSuccess: () => {
          setSmtp((current) => ({ ...current, password: '' }));
          qc.invalidateQueries({ queryKey: getGetApplicationEmailSettingsQueryKey() });
        },
      },
    );
  };

  const sendTest = (e: FormEvent) => {
    e.preventDefault();
    if (smtp.testTo) testSend.mutate({ data: { toEmail: smtp.testTo } });
  };

  if (q.isLoading || emailQ.isLoading || !settings) {
    return <LoadingPanel label="Loading platform settings"/>;
  }
  if (q.isError || emailQ.isError || !emailQ.data) {
    return <QueryProblem retry={() => { q.refetch(); emailQ.refetch(); }}/>;
  }

  const selectedProvider = smtp.provider as SmtpProvider;
  const presetActive = selectedProvider !== 'other';
  const providerNote = selectedProvider === 'google_workspace'
    ? 'Uses smtp.gmail.com on port 587 with STARTTLS. Enter the full mailbox address and a Google app password. Workspace administrators may restrict app passwords; Workspace SMTP relay has tenant-specific settings.'
    : selectedProvider === 'gmail'
      ? 'Uses smtp.gmail.com on port 587 with STARTTLS. Enter the full Gmail address and a Google app password; Google requires 2-Step Verification for app passwords.'
      : selectedProvider === 'microsoft_365'
        ? 'Uses smtp.office365.com on port 587 with STARTTLS. SMTP AUTH must be enabled for the mailbox. This password-based form does not support Microsoft OAuth-only tenants.'
        : selectedProvider === 'zeptomail'
          ? 'Uses smtp.zeptomail.com on port 587 with STARTTLS. Enter the SMTP username and token from your ZeptoMail Agent, and use a verified sender address. ZeptoMail permits transactional system email only; its terms prohibit marketing campaigns, newsletters, and mass email.'
          : 'Enter the server, port, encryption, and SMTP credentials provided by your email service.';

  const renderPlatformSettingsForm = (
    groupTitles: string[],
    section: 'platform' | 'campaigns' | 'diagnostics',
  ) => (
    <form onSubmit={savePlatform} className="space-y-4">
      {settingGroups.filter(group => groupTitles.includes(group.title)).map(group => (
        <SettingsGroup key={group.title} {...group} values={settings} setValues={setSettings}/>
      ))}
      {section === 'campaigns' && variantLimitsError && <p role="alert" className="rounded-md border border-[#f0d5bd] bg-[#fff8f1] px-3 py-2.5 text-[12px] text-[#99501e]">{variantLimitsError}</p>}
      <div className="flex justify-end">
        <Button type="submit" testId={section === 'platform' ? 'button-save-platform-settings' : `button-save-${section}-settings`} disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save platform settings'}<Check className="h-4 w-4"/>
        </Button>
      </div>
      <FormError message={settingsConflict || (save.isError ? getError(save.error) : undefined)}/>
      {save.isSuccess && <div data-testid={section === 'platform' ? 'status-platform-settings-saved' : `status-${section}-settings-saved`} className="text-right text-[11px] text-[#245b9b]">Platform settings saved.</div>}
    </form>
  );

  return (
    <>
      <PageHeading
        eyebrow="PLATFORM CONFIGURATION"
        title="Settings"
        detail="Manage platform defaults, campaign controls, email delivery, and diagnostics by section."
      />
      <Tabs
        value={activeSettingsTab}
        onValueChange={value => setActiveSettingsTab(value as typeof activeSettingsTab)}
        data-testid="tabs-admin-settings"
      >
        <TabsList aria-label="Superadmin settings sections" className="mb-5 grid h-auto w-full grid-cols-2 gap-1 rounded-lg border border-[#e0e4e9] bg-white p-1 sm:grid-cols-4">
          <TabsTrigger data-testid="tab-admin-settings-platform" value="platform" className="min-h-10 whitespace-normal rounded-md px-3 py-2 text-[12px] font-semibold text-[#66717e] data-[state=active]:bg-[#174f99] data-[state=active]:text-white data-[state=active]:shadow-sm">Platform</TabsTrigger>
          <TabsTrigger data-testid="tab-admin-settings-campaigns" value="campaigns" className="min-h-10 whitespace-normal rounded-md px-3 py-2 text-[12px] font-semibold text-[#66717e] data-[state=active]:bg-[#174f99] data-[state=active]:text-white data-[state=active]:shadow-sm">Campaigns &amp; delivery</TabsTrigger>
          <TabsTrigger data-testid="tab-admin-settings-email" value="email" className="min-h-10 whitespace-normal rounded-md px-3 py-2 text-[12px] font-semibold text-[#66717e] data-[state=active]:bg-[#174f99] data-[state=active]:text-white data-[state=active]:shadow-sm">Email &amp; integrations</TabsTrigger>
          <TabsTrigger data-testid="tab-admin-settings-diagnostics" value="diagnostics" className="min-h-10 whitespace-normal rounded-md px-3 py-2 text-[12px] font-semibold text-[#66717e] data-[state=active]:bg-[#174f99] data-[state=active]:text-white data-[state=active]:shadow-sm">Diagnostics</TabsTrigger>
        </TabsList>

        <TabsContent value="platform" forceMount className="mt-0 space-y-4 data-[state=inactive]:hidden">
          {renderPlatformSettingsForm(['Identity & defaults', 'Account & authentication', 'Inactivity lifecycle', 'Subscription rules'], 'platform')}
        </TabsContent>

        <TabsContent value="campaigns" forceMount className="mt-0 space-y-4 data-[state=inactive]:hidden">
          {renderPlatformSettingsForm(['Sending & delivery', 'Campaign content tests', 'Campaign content policy'], 'campaigns')}
        </TabsContent>

        <TabsContent value="email" forceMount className="mt-0 space-y-4 data-[state=inactive]:hidden">
          <p className="text-right text-xs"><Link href="/admin/object-storage" className="font-semibold text-[#245b9b] hover:underline">Campaign file storage settings</Link></p>
          <AdminMicrosoftOAuthSettings/>

          <Panel className="p-5 md:p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="mono text-[10px] uppercase tracking-[.15em] text-[#858f9c]">APPLICATION DELIVERY</div>
            <h2 className="display mt-2 text-[20px] font-bold">SMTP configuration</h2>
            <p className="mt-1 text-[12px] text-[#778291]">Choose a provider to prefill its connection settings for account verification and platform notices.</p>
          </div>
          <StatusPill tone={emailQ.data.passwordConfigured ? 'blue' : 'orange'}>
            {emailQ.data.passwordConfigured ? 'Password configured' : 'Password not configured'}
          </StatusPill>
        </div>

        <form onSubmit={saveSmtp} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <SelectField
              label="Email provider"
              value={selectedProvider}
              onChange={value => setSmtpProvider(value as SmtpProvider)}
              options={SMTP_PROVIDER_OPTIONS}
              testId="select-smtp-provider"
              required
            />
            <p className="mt-2 text-[11px] leading-5 text-[#778291]">{providerNote}</p>
          </div>
          <Field label="SMTP host" value={smtp.host || ''} onChange={value => setSmtp(state => ({ ...state, host: value }))} testId="input-smtp-host" required disabled={presetActive}/>
          <Field label="Port" value={smtp.port || ''} onChange={value => setSmtp(state => ({ ...state, port: value }))} testId="input-smtp-port" type="number" required disabled={presetActive}/>
          <SelectField label="Encryption" value={smtp.encryption || ''} onChange={value => setSmtp(state => ({ ...state, encryption: value }))} options={[{ value: '', label: 'Select encryption' }, { value: 'none', label: 'None' }, { value: 'ssl', label: 'SSL/TLS (implicit)' }, { value: 'tls', label: 'STARTTLS' }]} testId="select-smtp-encryption" required disabled={presetActive}/>
          <Field
            label="SMTP username"
            value={smtp.username || ''}
            onChange={value => setSmtp(state => ({ ...state, username: value }))}
            testId="input-smtp-username"
            required={!emailQ.data.passwordConfigured}
            hint="Stored encrypted and returned only as a mask."
          />
          <Field
            label="SMTP password or app password"
            value={smtp.password || ''}
            onChange={value => setSmtp(state => ({ ...state, password: value }))}
            testId="input-smtp-password"
            type="password"
            required={!emailQ.data.passwordConfigured}
            hint="Write-only. Leave blank to retain the configured credential. The app cannot know or prefill your mailbox password."
            autoComplete="new-password"
          />
          <Field label="From name" value={smtp.fromName || ''} onChange={value => setSmtp(state => ({ ...state, fromName: value }))} testId="input-smtp-from-name" required/>
          <Field label="From email" value={smtp.fromEmail || ''} onChange={value => setSmtp(state => ({ ...state, fromEmail: value }))} testId="input-smtp-from-email" type="email" required/>
          <div className="space-y-1.5">
            <label className="block text-[12px] font-medium text-[#334155]">Reply-to address</label>
            <div data-testid="text-smtp-reply-to" className="flex min-h-10 items-center rounded-md border border-[#d8dfe6] bg-[#f5f7f9] px-3 text-[13px] text-[#526276]">
              {smtp.fromEmail || 'Set a From email address'}
            </div>
            <p className="text-[10px] leading-4 text-[#657487]">Campaign replies go to the same mailbox used to send.</p>
          </div>
          <div className="sm:col-span-2">
            <FormError message={saveEmail.isError ? getError(saveEmail.error) : undefined}/>
            <div className="mt-3 flex justify-end">
              <Button type="submit" testId="button-save-smtp-settings" disabled={saveEmail.isPending}>
                {saveEmail.isPending ? 'Saving…' : 'Save SMTP settings'}<Check className="h-4 w-4"/>
              </Button>
            </div>
          </div>
        </form>

        <form onSubmit={sendTest} className="mt-6 flex flex-col gap-3 border-t border-[#e9edf0] pt-5 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field
              label="Test-send recipient"
              value={smtp.testTo || ''}
              onChange={value => setSmtp(state => ({ ...state, testTo: value }))}
              testId="input-test-recipient"
              type="email"
              placeholder="operator@example.com"
              required
            />
          </div>
          <Button type="submit" variant="outline" testId="button-send-test-email" disabled={testSend.isPending || !emailQ.data.passwordConfigured}>
            {testSend.isPending ? 'Sending…' : 'Send test email'}<Send className="h-4 w-4"/>
          </Button>
        </form>
        {testSend.isError && <div className="mt-3"><FormError message={getError(testSend.error)}/></div>}
        {testSend.isSuccess && <div data-testid="status-test-email-sent" className="mt-3 text-[11px] text-[#245b9b]">Test email request completed.</div>}
      </Panel>
        </TabsContent>

        <TabsContent value="diagnostics" className="mt-0 space-y-4">
          {renderPlatformSettingsForm(['Error diagnostics'], 'diagnostics')}
          <AdminApiErrorDiagnosticsPanel enabled={settings.apiErrorDiagnosticsEnabled === true}/>
        </TabsContent>
      </Tabs>
    </>
  );
}
function ProfilePage({ user }: { user: AuthUser }) {
  const qc = useQueryClient();
  const update = useUpdateProfile();
  const change = useChangePassword();
  const passwordRequirement = usePasswordRequirement();
  const [rotate, setRotate] = useState(new URLSearchParams(window.location.search).get('rotate') === '1' || user.mustChangeCredentials);
  const [, setLocation] = useLocation();
  const [profile, setProfile] = useState({ username: user.username, firstName: user.firstName, lastName: user.lastName, email: user.email, timezone: user.timezone });
  const [password, setPassword] = useState({ currentPassword: '', newPassword: '' });
  const pendingCheckoutId = new URLSearchParams(window.location.search).get('checkout');
  const saveProfile = (e: FormEvent) => {
    e.preventDefault();
    update.mutate(
      { data: profile },
      {
        onSuccess: data => {
          qc.setQueryData(getGetCurrentUserQueryKey(), data);
          qc.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
          void qc.invalidateQueries({ queryKey: getGetUserDashboardQueryKey() });
          if (user.emailVerified && !data.emailVerified) {
            sessionStorage.setItem('mailflow-verification-email', data.email);
            setLocation('/verify-email');
          }
        },
      },
    );
  };
  const savePassword = (e: FormEvent) => {
    e.preventDefault();
    change.mutate(
      { data: password },
      {
        onSuccess: () => {
          setPassword({ currentPassword: '', newPassword: '' });
          qc.setQueryData<AuthUser>(getGetCurrentUserQueryKey(), current => current
            ? { ...current, mustChangeCredentials: false }
            : current);
          qc.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
          if (rotate) {
            setRotate(false);
            const supportReturnPath = user.role === 'USER' ? getSupportTicketReturnPath() : undefined;
            sessionStorage.removeItem(SUPPORT_TICKET_RETURN_KEY);
            setLocation(pendingCheckoutId
              ? `/plans?checkout=${encodeURIComponent(pendingCheckoutId)}`
              : supportReturnPath || (user.role === 'SUPERADMIN' ? '/admin' : '/dashboard'));
          }
        },
      },
    );
  };

  return (
    <>
      <PageHeading
        eyebrow="ACCOUNT"
        title={rotate ? 'Secure your account' : 'Profile & security'}
        detail={rotate ? 'Your account must have new credentials before you can continue.' : 'Manage the identity and sign-in details attached to your account.'}
      />
      {rotate && (
        <div className="mb-5 flex items-start gap-3 rounded-md border border-[#f0d4b9] bg-[#fff8f1] p-4">
          <KeyRound className="mt-0.5 h-4 w-4 text-[#b76325]"/>
          <div>
            <div className="text-[13px] font-semibold text-[#75431e]">Credential rotation required</div>
            <div className="mt-1 text-[12px] leading-5 text-[#8a6445]">Set a new password to unlock the rest of the application.</div>
          </div>
        </div>
      )}
      <div className="grid gap-5 xl:grid-cols-[1fr_.82fr]">
        <Panel className="p-5 md:p-6">
          <div className="mb-5">
            <div className="mono text-[10px] uppercase tracking-[.15em] text-[#858f9c]">PERSONAL DETAILS</div>
            <h2 className="display mt-2 text-[18px] font-bold">Account profile</h2>
          </div>
          <form onSubmit={saveProfile} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name" value={profile.firstName} onChange={value => setProfile(current => ({ ...current, firstName: value }))} testId="input-profile-first-name" required/>
              <Field label="Last name" value={profile.lastName} onChange={value => setProfile(current => ({ ...current, lastName: value }))} testId="input-profile-last-name" required/>
            </div>
            <Field label="Username" value={profile.username} onChange={value => setProfile(current => ({ ...current, username: value }))} testId="input-profile-username" required hint="3–50 characters."/>
            <Field label="Email address" value={profile.email} onChange={value => setProfile(current => ({ ...current, email: value }))} testId="input-profile-email" type="email" required/>
            <Field label="Timezone" value={profile.timezone} onChange={value => setProfile(current => ({ ...current, timezone: value }))} testId="input-profile-timezone" required/>
            <FormError message={update.isError ? getError(update.error) : undefined}/>
            {update.isSuccess && <div data-testid="status-profile-saved" className="text-[11px] text-[#245b9b]">Profile updated.</div>}
            <div className="flex justify-end pt-1">
              <Button type="submit" testId="button-save-profile" disabled={update.isPending}>
                {update.isPending ? 'Saving…' : 'Save profile'}<Check className="h-4 w-4"/>
              </Button>
            </div>
          </form>
        </Panel>

        <Panel className="p-5 md:p-6" style={{ backgroundColor: '#f4f8ff', borderColor: '#d9e6f4' }}>
          <div className="mb-5">
            <div className="mono text-[10px] uppercase tracking-[.15em] text-[#858f9c]">SIGN-IN SECURITY</div>
            <h2 className="display mt-2 text-[18px] font-bold">Change password</h2>
          </div>
          <form onSubmit={savePassword} className="space-y-4">
            <Field label="Current password" value={password.currentPassword} onChange={value => setPassword(current => ({ ...current, currentPassword: value }))} testId="input-current-password" type="password" required autoComplete="current-password"/>
            <Field label="New password" value={password.newPassword} onChange={value => setPassword(current => ({ ...current, newPassword: value }))} testId="input-change-new-password" type="password" required minLength={passwordRequirement.minimumLength} hint={passwordRequirement.hint} autoComplete="new-password"/>
            <FormError message={change.isError ? getError(change.error) : undefined}/>
            {change.isSuccess && <div data-testid="status-password-changed" className="text-[11px] text-[#245b9b]">Password updated.</div>}
            <div className="flex justify-end pt-1">
              <Button type="submit" testId="button-change-password" disabled={change.isPending}>
                {change.isPending ? 'Updating…' : rotate ? 'Set new credentials' : 'Update password'}<LockKeyhole className="h-4 w-4"/>
              </Button>
            </div>
          </form>
          <div className="mt-7 border-t border-[#e9edf0] pt-5">
            <div className="flex items-start gap-3">
              <ShieldCheck className="h-4 w-4 text-[#245b9b]"/>
              <div>
                <div className="text-[12px] font-semibold">Account verification</div>
                <div className="mt-1 text-[11px] text-[#7b8693]">{user.emailVerified ? 'Email address verified' : 'Email address not verified'}</div>
              </div>
              <StatusPill tone={user.emailVerified ? 'blue' : 'orange'}>{user.emailVerified ? 'Verified' : 'Pending'}</StatusPill>
            </div>
          </div>
        </Panel>
      </div>
    </>
  );
}
function RouteGate({ admin, children }: { admin?: boolean; children: (u: AuthUser) => ReactNode }) { return <Gate admin={admin}>{children}</Gate>; }
function RoutedErrorBoundary({ children }: { children: ReactNode }) { const [location] = useLocation(); return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>; }
function Routes() {
  const maintenancePaused = useGetMaintenanceStatus({
    query: { queryKey: getGetMaintenanceStatusQueryKey() },
  }).data?.maintenanceMode === true;
  return <RoutedErrorBoundary><Switch>
     <Route path="/" component={MarketingHomePage}/><Route path="/features" component={PublicFeaturesPage}/><Route path="/pricing" component={PublicPricingPage}/><Route path="/package-checkout/:packageSlug" component={PackageCheckoutPage}/><Route path="/package-checkout" component={PackageCheckoutPage}/><Route path="/terms-and-conditions" component={TermsAndConditionsPage}/><Route path="/privacy-policy" component={PrivacyPolicyPage}/><Route path="/shipping-refund" component={ShippingRefundPage}/><Route path="/unsubscribe" component={CampaignUnsubscribePage}/><Route path="/login" component={LoginPage}/><Route path="/register" component={RegisterPage}/><Route path="/verify-email" component={VerifyPage}/><Route path="/forgot-password" component={ForgotPage}/><Route path="/reset-password" component={ResetPage}/>
    <Route path="/dashboard">{() => <RouteGate>{u => <UserDashboardPage user={u} maintenancePaused={maintenancePaused}/>}</RouteGate>}</Route>
    <Route path="/notifications">{() => <RouteGate>{u => u.role === 'USER' ? <NotificationsPage/> : <NotFound/>}</RouteGate>}</Route>
    <Route path="/support">{() => <RouteGate>{u => u.role === 'USER' ? <SupportTicketsPage/> : <NotFound/>}</RouteGate>}</Route>
    <Route path="/sending-settings">{() => <RouteGate>{() => <SendingSettingsPage/>}</RouteGate>}</Route>
    <Route path="/ai-provider">{() => <RouteGate>{() => <TenantAIProviderPage/>}</RouteGate>}</Route>
    <Route path="/contact-field-settings">{() => <RouteGate>{u => u.role === 'USER' ? <ContactFieldSettingsPage/> : <NotFound/>}</RouteGate>}</Route>
    <Route path="/contacts">{() => <RouteGate>{u => u.role === 'USER' ? <ContactsPage/> : <NotFound/>}</RouteGate>}</Route>
    <Route path="/contact-report">{() => <RouteGate>{u => u.role === 'USER' ? <ContactReportPage/> : <NotFound/>}</RouteGate>}</Route>
    <Route path="/contacts/:contactId">{params => <RouteGate>{u => u.role === 'USER' ? <ContactDetailPage/> : <NotFound/>}</RouteGate>}</Route>
     <Route path="/prospects">{() => <RouteGate>{u => u.role === 'USER' ? <ProspectsPage/> : <NotFound/>}</RouteGate>}</Route>
     <Route path="/prospects/new">{() => <RouteGate>{u => u.role === 'USER' ? <NewProspectPage/> : <NotFound/>}</RouteGate>}</Route>
    <Route path="/prospect-follow-ups">{() => <RouteGate>{u => u.role === 'USER' ? <ProspectFollowUpsPage/> : <NotFound/>}</RouteGate>}</Route>
    <Route path="/report-gallery">{() => <RouteGate>{u => u.role === 'USER' ? <ReportWorkareaPage/> : <NotFound/>}</RouteGate>}</Route>
    <Route path="/report-builder">{() => <RouteGate>{u => u.role === 'USER' ? <ReportWorkareaPage/> : <NotFound/>}</RouteGate>}</Route>
    <Route path="/report-builder/:reportId">{() => <RouteGate>{u => u.role === 'USER' ? <ReportWorkareaPage/> : <NotFound/>}</RouteGate>}</Route>
    <Route path="/my-reports">{() => <RouteGate>{u => u.role === 'USER' ? <ReportWorkareaPage/> : <NotFound/>}</RouteGate>}</Route>
     <Route path="/prospects/:prospectId">{params => <RouteGate>{u => u.role === 'USER' ? <ProspectDetailPage/> : <NotFound/>}</RouteGate>}</Route>
     <Route path="/prospect-products">{() => <RouteGate>{u => u.role === 'USER' ? <ProspectProductsPage/> : <NotFound/>}</RouteGate>}</Route>
     <Route path="/prospect-stages">{() => <RouteGate>{u => u.role === 'USER' ? <ProspectStagesPage/> : <NotFound/>}</RouteGate>}</Route>
     <Route path="/prospect-actions">{() => <RouteGate>{u => u.role === 'USER' ? <ProspectActionsPage/> : <NotFound/>}</RouteGate>}</Route>
     <Route path="/prospect-currencies">{() => <RouteGate>{u => u.role === 'USER' ? <ProspectCurrenciesPage/> : <NotFound/>}</RouteGate>}</Route>
    <Route path="/companies">{() => <RouteGate>{u => u.role === 'USER' ? <CompaniesPage/> : <NotFound/>}</RouteGate>}</Route>
     <Route path="/companies/:companyId">{params => <RouteGate>{u => u.role === 'USER' ? <CompanyDetailPage/> : u.role === 'SUPERADMIN' ? <AdminGlobalCompanyDetailPage/> : <NotFound/>}</RouteGate>}</Route>
    <Route path="/lists">{() => <RouteGate>{() => <ListsPage/>}</RouteGate>}</Route>
    <Route path="/campaigns">{() => <RouteGate>{() => <CampaignsPage key="campaign-list" maintenancePaused={maintenancePaused}/>}</RouteGate>}</Route>
    <Route path="/campaigns/report">{() => <RouteGate>{() => <CampaignDateRangeReportPage/>}</RouteGate>}</Route>
    <Route path="/campaigns/new">{() => <RouteGate>{() => <CampaignsPage key="campaign-create" createPage maintenancePaused={maintenancePaused}/>}</RouteGate>}</Route>
    <Route path="/campaigns/:campaignId">{params => <RouteGate>{() => <CampaignDashboardPage campaignId={params.campaignId} maintenancePaused={maintenancePaused}/>}</RouteGate>}</Route>
    <Route path="/admin">{() => <RouteGate admin>{() => <AdminDashboardPage/>}</RouteGate>}</Route>
    <Route path="/admin/notifications">{() => <RouteGate admin>{() => <AdminNotificationsPage/>}</RouteGate>}</Route>
    <Route path="/admin/support">{() => <RouteGate admin>{() => <AdminSupportTicketsPage/>}</RouteGate>}</Route>
    <Route path="/admin/users">{() => <RouteGate admin>{() => <AdminUsersPage/>}</RouteGate>}</Route>
    <Route path="/admin/email-templates">{() => <RouteGate admin>{() => <AdminEmailTemplatesPage/>}</RouteGate>}</Route>
    <Route path="/admin/billing">{() => <RouteGate admin>{() => <AdminBillingPage/>}</RouteGate>}</Route>
    <Route path="/admin/packages">{() => <RouteGate admin>{() => <AdminPackagesPage/>}</RouteGate>}</Route>
    <Route path="/admin/finance">{() => <RouteGate admin>{() => <AdminFinancePage/>}</RouteGate>}</Route>
    <Route path="/admin/subscription-requests">{() => <RouteGate admin>{() => <AdminSubscriptionRequestsPage/>}</RouteGate>}</Route>
    <Route path="/admin/settings">{() => <RouteGate admin>{() => <AdminSettingsPage/>}</RouteGate>}</Route>
    <Route path="/admin/object-storage">{() => <RouteGate admin>{() => <AdminObjectStoragePage/>}</RouteGate>}</Route>
    <Route path="/admin/google-oauth">{() => <RouteGate admin>{() => <AdminGoogleOAuthPage/>}</RouteGate>}</Route>
    <Route path="/admin/ai-provider">{() => <RouteGate admin>{() => <AdminAIProviderPage/>}</RouteGate>}</Route>
    <Route path="/admin/contact-intent">{() => <RouteGate admin>{() => <AdminContactIntentPage/>}</RouteGate>}</Route>
    <Route path="/admin/company-intelligence">{() => <RouteGate admin>{() => <AdminCompanyIntelligencePage/>}</RouteGate>}</Route>
    <Route path="/admin/global-companies">{() => <RouteGate admin>{() => <AdminGlobalCompaniesPage/>}</RouteGate>}</Route>
    <Route path="/plans">{() => <RouteGate>{() => <PlansPage/>}</RouteGate>}</Route>
    <Route path="/profile">{() => <RouteGate>{u => <ProfilePage user={u}/>}</RouteGate>}</Route>
    <Route component={NotFound}/>
  </Switch></RoutedErrorBoundary>;
}
function MaintenancePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f3f6fa] px-5 py-12">
      <section className="w-full max-w-2xl rounded-2xl border border-[#dce4ed] bg-white p-7 shadow-[0_24px_70px_-38px_rgba(16,48,82,.42)] sm:p-10">
        <MailflowBrand/>
        <div className="mt-12 inline-flex items-center gap-2 rounded-full bg-[#edf4fc] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[.14em] text-[#245b9b]">
          <span className="h-2 w-2 rounded-full bg-[#d29131]"/>
          Service update
        </div>
        <h1 className="display mt-5 text-[32px] font-bold leading-tight text-[#172334] sm:text-[40px]">
          Application Under Maintenance
        </h1>
        <p className="mt-3 text-[17px] font-semibold text-[#35455a]">We’ll be back soon.</p>
        <p className="mt-4 max-w-xl text-[14px] leading-7 text-[#536276]">
          Mailflow is temporarily unavailable while we carry out maintenance. Campaign delivery is paused and queued emails will resume automatically when the service is available again.
        </p>
        <div className="mt-7 rounded-xl border border-[#dce7f3] bg-[#f5f9fe] px-4 py-3 text-[12px] leading-6 text-[#40536b]">
          If you are the superadmin, you can sign in to manage the maintenance setting.
        </div>
        <Link href="/login" className="mt-7 inline-flex min-h-11 items-center gap-2 rounded-md bg-[#174f99] px-5 text-[13px] font-semibold text-white transition hover:bg-[#103f7e]">
          Superadmin sign in <ArrowRight className="h-4 w-4"/>
        </Link>
      </section>
    </main>
  );
}

function MaintenanceStatusLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f3f6fa] px-5">
      <div className="text-center">
        <MailflowBrand/>
        <div className="mt-7 flex items-center justify-center gap-2 text-[13px] text-[#536276]">
          <LoaderCircle className="h-4 w-4 animate-spin"/>
          Checking service status…
        </div>
      </div>
    </main>
  );
}

function MaintenanceBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const maintenanceQuery = useGetMaintenanceStatus({
    query: {
      queryKey: getGetMaintenanceStatusQueryKey(),
      staleTime: 0,
      refetchInterval: 5_000,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  });
  const maintenanceOn = maintenanceQuery.data?.maintenanceMode === true;
  const unsubscribePage = location === '/unsubscribe';
  const currentUserQuery = useGetCurrentUser({
    query: {
      queryKey: getGetCurrentUserQueryKey(),
      enabled: maintenanceOn,
      retry: false,
      staleTime: 0,
    },
  });
  const [noticeOpen, setNoticeOpen] = useState(false);
  const dismissedRef = useRef(false);
  const user = currentUserQuery.data;
  const blockedAuthPath = ['/register', '/verify-email', '/forgot-password', '/reset-password'].includes(
    location.split('?')[0] ?? '',
  );

  useEffect(() => {
    if (!maintenanceOn || !user) {
      dismissedRef.current = false;
      setNoticeOpen(false);
      return;
    }
    if (!dismissedRef.current) setNoticeOpen(true);
  }, [maintenanceOn, user?.id]);

  if (
    maintenanceOn &&
    !unsubscribePage &&
    (blockedAuthPath || (!user && location !== '/login'))
  ) {
    if (!blockedAuthPath && currentUserQuery.isLoading) {
      return <><MaintenanceStatusLoading/>{location !== '/login' && <TaskoneAttributionFooter/>}</>;
    }
    return <><MaintenancePage/><TaskoneAttributionFooter/></>;
  }

  const path = location.split('?')[0] ?? location;
  const hasExistingFooter = path === '/'
    || ['/features', '/pricing', '/terms-and-conditions', '/privacy-policy', '/shipping-refund'].includes(path)
    || path.startsWith('/package-checkout')
    || ['/dashboard', '/notifications', '/support', '/sending-settings', '/ai-provider', '/contact-field-settings', '/contacts', '/companies', '/lists', '/campaigns', '/admin', '/plans', '/profile', '/prospects', '/prospect-follow-ups', '/prospect-products', '/prospect-stages', '/prospect-actions', '/prospect-currencies'].some(
      route => path === route || path.startsWith(`${route}/`),
    );
  const showStandaloneFooter = path !== '/login' && !hasExistingFooter;

  return (
    <>
      {maintenanceOn && user && !unsubscribePage && (
        <div role="status" className="sticky top-0 z-[60] flex flex-wrap items-center justify-center gap-x-2 gap-y-1 border-b border-[#d6a44c] bg-[#fff7e6] px-4 py-2 text-center text-[12px] font-medium text-[#694b17]">
          <span className="font-bold">Maintenance mode is active.</span>
          Campaign delivery is paused; queued emails will resume when the service is available again.
        </div>
      )}
      {children}
      {showStandaloneFooter && <TaskoneAttributionFooter/>}
      {noticeOpen && maintenanceOn && user && !unsubscribePage && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#101b2a]/55 px-4 py-6" role="presentation">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="maintenance-notice-title"
            aria-describedby="maintenance-notice-description"
            className="w-full max-w-lg rounded-xl border border-[#dce4ed] bg-white p-6 shadow-2xl sm:p-7"
          >
            <div className="mono text-[10px] font-semibold uppercase tracking-[.16em] text-[#9a6a12]">Platform notice</div>
            <h2 id="maintenance-notice-title" className="display mt-3 text-[23px] font-bold text-[#172334]">
              Maintenance mode is active
            </h2>
            <p id="maintenance-notice-description" className="mt-3 text-[13px] leading-6 text-[#536276]">
              Campaign delivery is paused. Queued emails will resume automatically when the superadmin switches maintenance off and the production service is available again. An email already being sent may finish. You can continue using your account.
            </p>
            <div className="mt-6 flex justify-end">
              <Button
                testId="button-dismiss-maintenance-notice"
                onClick={() => {
                  dismissedRef.current = true;
                  setNoticeOpen(false);
                }}
              >
                Continue working
              </Button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
function App() {
  return <QueryClientProvider client={client}><TooltipProvider><WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}><SessionExpiryRedirect/><MaintenanceBoundary><Routes/></MaintenanceBoundary></WouterRouter><Toaster/></TooltipProvider></QueryClientProvider>;
}
export default App;
