import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import {
  ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronDown, CircleAlert, FileText,
  Edit3, LoaderCircle, LockKeyhole, Mail, RotateCcw, Sparkles, UserRound, Users, WandSparkles,
} from 'lucide-react';
import {
  getGetSubscriptionAddOnsQueryKey,
  getGetTenantAIProviderSettingsQueryKey,
  useGenerateCampaignEmailDraft,
  useGetSubscriptionAddOns,
  useGetTenantAIProviderSettings,
} from '@workspace/api-client-react';
import type {
  CampaignEmailAssistInput,
  CampaignVariantLimits,
  ContactList,
  OpenCampaignAllowance,
  OpenCampaignRecipientInput,
  TenantSendingAccount,
} from '@workspace/api-client-react';
import { OpenCampaignAudience, openCampaignsEnabled } from '@/components/open-campaign-audience';

type AudienceType = 'standard' | 'open';
type GeneratedCampaign = {
  campaignName: string;
  objective: string;
  audienceType: AudienceType;
  listIds: string[];
  openRecipients: OpenCampaignRecipientInput[];
  senderAccountId: string;
  subjectVariants: string[];
  greetingVariants: string[];
  signatureVariants: string[];
  textBody: string;
};

export type GrowAICampaignPlannerProps = {
  lists: ContactList[];
  senderAccounts: TenantSendingAccount[];
  openAllowance?: OpenCampaignAllowance;
  openAllowanceLoading: boolean;
  openAllowanceError: boolean;
  retryOpenAllowance: () => void;
  variantLimits: CampaignVariantLimits;
  onCancel: () => void;
  onGenerated: (campaign: GeneratedCampaign) => void;
  onSetupSendingAccount?: () => void;
};

type Brief = {
  campaignName: string;
  objective: string;
  promotion: string;
  persona: string;
  tone: string;
  goal: string;
  desiredAction: string;
  guidance: string;
};

type ConversationTurn = {
  step: number;
  userText: string;
  assistantText: string;
};

const initialBrief: Brief = {
  campaignName: '',
  objective: '',
  promotion: '',
  persona: '',
  tone: 'Warm and clear',
  goal: '',
  desiredAction: '',
  guidance: '',
};

const cx = (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' ');
const inputClass = 'h-11 w-full rounded-xl border border-[#d8e0d8] bg-[#fffefa] px-3.5 text-[13px] text-[#203630] outline-none transition placeholder:text-[#9ba9a0] focus:border-[#408473] focus:ring-4 focus:ring-[#408473]/10';
const textareaClass = 'min-h-[100px] w-full resize-y rounded-xl border border-[#d8e0d8] bg-[#fffefa] px-3.5 py-3 text-[13px] leading-6 text-[#203630] outline-none transition placeholder:text-[#9ba9a0] focus:border-[#408473] focus:ring-4 focus:ring-[#408473]/10';

function FieldLabel({ children, hint }: { children: ReactNode; hint?: string }) {
  return <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-[.09em] text-[#5e7167]">{children}{hint && <span className="ml-2 normal-case font-medium tracking-normal text-[#95a39a]">{hint}</span>}</span>;
}

function WordCount({ value }: { value: string }) {
  const count = value.trim().split(/\s+/).filter(Boolean).length;
  return <span className={cx('mt-1 block text-right text-[10px]', count > 50 ? 'font-semibold text-[#a44c34]' : 'text-[#91a096]')}>{count}/50 words</span>;
}

function CountControl({ label, value, limit, onChange, testId }: {
  label: string; value: number; limit: CampaignVariantLimits['subject']; onChange: (value: number) => void; testId: string;
}) {
  return <label className="block">
    <FieldLabel hint={`${limit.minimum}–${limit.maximum}`}>{label} variations</FieldLabel>
    <span className="flex h-11 items-center justify-between rounded-xl border border-[#d8e0d8] bg-[#fffefa] px-1.5">
      <button type="button" data-testid={`${testId}-decrease`} aria-label={`Decrease ${label.toLowerCase()} variations`} disabled={value <= limit.minimum} onClick={() => onChange(Math.max(limit.minimum, value - 1))} className="grid h-8 w-8 place-items-center rounded-lg text-[#557267] hover:bg-[#edf3ee] disabled:cursor-not-allowed disabled:opacity-35">−</button>
      <span data-testid={`${testId}-value`} aria-live="polite" className="font-mono text-[13px] font-semibold text-[#24463b]">{value}</span>
      <button type="button" data-testid={`${testId}-increase`} aria-label={`Increase ${label.toLowerCase()} variations`} disabled={value >= limit.maximum} onClick={() => onChange(Math.min(limit.maximum, value + 1))} className="grid h-8 w-8 place-items-center rounded-lg text-[#557267] hover:bg-[#edf3ee] disabled:cursor-not-allowed disabled:opacity-35">+</button>
    </span>
  </label>;
}

export function GrowAICampaignPlanner({
  lists,
  senderAccounts,
  openAllowance,
  openAllowanceLoading,
  openAllowanceError,
  retryOpenAllowance,
  variantLimits,
  onCancel,
  onGenerated,
  onSetupSendingAccount,
}: GrowAICampaignPlannerProps) {
  const queryClient = useQueryClient();
  const generateDraft = useGenerateCampaignEmailDraft();
  const addOnsQuery = useGetSubscriptionAddOns({
    query: { queryKey: getGetSubscriptionAddOnsQueryKey(), staleTime: 0 },
  });
  const providerQuery = useGetTenantAIProviderSettings({
    query: { queryKey: getGetTenantAIProviderSettingsQueryKey(), staleTime: 0 },
  });
  const [step, setStep] = useState(0);
  const [brief, setBrief] = useState<Brief>(initialBrief);
  const [audienceType, setAudienceType] = useState<AudienceType>('standard');
  const [listIds, setListIds] = useState<string[]>([]);
  const [openRecipients, setOpenRecipients] = useState<OpenCampaignRecipientInput[]>([]);
  const [senderAccountId, setSenderAccountId] = useState('');
  const [counts, setCounts] = useState({
    subject: variantLimits.subject.minimum,
    greeting: variantLimits.greeting.minimum,
    signature: variantLimits.signature.minimum,
  });
  const [maxBodyWords, setMaxBodyWords] = useState<50 | 100 | 150 | 200>(150);
  const [error, setError] = useState('');
  const [generated, setGenerated] = useState(false);
  const [generatedCampaign, setGeneratedCampaign] = useState<GeneratedCampaign | null>(null);
  const [conversation, setConversation] = useState<ConversationTurn[]>([]);

  useEffect(() => {
    setCounts(current => ({
      subject: Math.min(variantLimits.subject.maximum, Math.max(variantLimits.subject.minimum, current.subject)),
      greeting: Math.min(variantLimits.greeting.maximum, Math.max(variantLimits.greeting.minimum, current.greeting)),
      signature: Math.min(variantLimits.signature.maximum, Math.max(variantLimits.signature.minimum, current.signature)),
    }));
  }, [variantLimits]);

  const activeLists = useMemo(() => lists.filter(list => list.active), [lists]);
  const addOnData = addOnsQuery.data;
  const emailCredits = addOnData?.balances.emailAssist;
  const aiEligible = addOnData?.eligible === true && Boolean(emailCredits && emailCredits.remaining > 0);
  const provider = providerQuery.data;
  const providerNeedsSetup = provider?.eligible === true &&
    !(provider.configured && provider.apiKeyConfigured && provider.apiKeyUsable);
  const providersReady = provider?.eligible !== true || Boolean(provider.configured && provider.apiKeyConfigured && provider.apiKeyUsable);
  const queriesReady = !addOnsQuery.isLoading && !providerQuery.isLoading &&
    !addOnsQuery.isError && !providerQuery.isError;
  const eligibleToGenerate = queriesReady && aiEligible && providersReady && !generateDraft.isPending;
  const openAudienceIncluded = openCampaignsEnabled(openAllowance);
  const overBriefWordLimit = [brief.promotion, brief.persona, brief.goal, brief.desiredAction, brief.guidance]
    .some(value => value.trim().split(/\s+/).filter(Boolean).length > 50);
  const audienceReady = audienceType === 'standard'
    ? listIds.length > 0 && listIds.every(id => activeLists.some(list => list.id === id))
    : openRecipients.length > 0 && Boolean(openAudienceIncluded && openAllowance && openAllowance.recipientLimit >= openRecipients.length) && !openAllowanceLoading && !openAllowanceError;
  const currentStepValid = (index: number) => {
    if (index === 0) return Boolean(brief.campaignName.trim() && brief.objective.trim() && brief.promotion.trim()) && brief.promotion.trim().split(/\s+/).filter(Boolean).length <= 50;
    if (index === 1) return audienceReady && Boolean(senderAccountId);
    if (index === 2) return Boolean(brief.persona.trim() && brief.goal.trim() && brief.desiredAction.trim() && brief.guidance.trim()) && !overBriefWordLimit;
    return true;
  };
  const canGenerate = currentStepValid(0) && currentStepValid(1) && currentStepValid(2) && eligibleToGenerate;
  const assistantPrompts = [
    'What are we sending? Give this campaign a name, a clear objective and the product or service at its heart.',
    'Who should receive it? Choose active contact lists or upload a one-time audience, then pick the sender.',
    'How should it sound? Tell us who it is for, what success looks like and what the reader should do.',
    'Choose the tone and content settings, then generate your editable campaign copy.',
  ];

  const updateBrief = (key: keyof Brief, value: string) => setBrief(current => ({ ...current, [key]: value }));
  const toggleList = (id: string) => {
    setListIds(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  };
  const goNext = () => {
    if (!currentStepValid(step)) {
      setError(step === 0
        ? 'Add a campaign name and objective, and keep the product or service description to 50 words or fewer.'
        : step === 1
          ? 'Choose a valid audience and sender account to continue.'
          : 'Complete the brief and keep each answer to 50 words or fewer before reviewing.');
      return;
    }
    setError('');
    const userText = step === 0
      ? `${brief.campaignName.trim()} — ${brief.objective.trim()} Product or service: ${brief.promotion.trim()}`
      : step === 1
        ? `${audienceType === 'standard'
          ? `Contact lists: ${activeLists.filter(list => listIds.includes(list.id)).map(list => list.name).join(', ')}`
          : `Open audience upload: ${openRecipients.length.toLocaleString()} validated recipients`}. Sender: ${senderAccounts.find(sender => sender.id === senderAccountId)?.fromEmail || 'selected account'}.`
        : `Persona: ${brief.persona.trim()}. Goal: ${brief.goal.trim()} Reader action: ${brief.desiredAction.trim()} Key facts and constraints: ${brief.guidance.trim()}`;
    setConversation(current => [
      ...current.filter(turn => turn.step < step),
      { step, userText, assistantText: assistantPrompts[step + 1] },
    ]);
    setStep(current => Math.min(3, current + 1));
  };
  const goBack = () => {
    setError('');
    setStep(current => Math.max(0, current - 1));
  };
  const editStep = (index: number) => {
    setGenerated(false);
    setStep(index);
    setConversation(current => current.filter(turn => turn.step < index));
    setError('');
  };
  const restart = () => {
    setBrief(initialBrief);
    setAudienceType('standard');
    setListIds([]);
    setOpenRecipients([]);
    setSenderAccountId('');
    setCounts({ subject: variantLimits.subject.minimum, greeting: variantLimits.greeting.minimum, signature: variantLimits.signature.minimum });
    setMaxBodyWords(150);
    setConversation([]);
    setError('');
    setGenerated(false);
    setGeneratedCampaign(null);
    setStep(0);
  };

  const generate = async () => {
    if (!canGenerate) {
      setError(overBriefWordLimit
        ? 'Keep each AI brief answer to 50 words or fewer.'
        : providerNeedsSetup
          ? 'Connect a usable AI provider key before generating. Your package uses your own provider key and has no platform-key fallback.'
          : 'Check your brief, audience, sender, package eligibility and remaining AI credits before generating.');
      return;
    }
    setError('');
    setConversation(current => [
      ...current.filter(turn => turn.step < 3),
      {
        step: 3,
        userText: `Tone: ${brief.tone}. Email body limit: ${maxBodyWords} words. Subject options: ${counts.subject}. Greeting options: ${counts.greeting}. Signature options: ${counts.signature}.`,
        assistantText: 'Your editable campaign copy is ready to review.',
      },
    ]);
    const payload: CampaignEmailAssistInput = {
      objective: brief.objective.trim(),
      persona: brief.persona.trim(),
      promotion: brief.promotion.trim(),
      goal: brief.goal.trim(),
      desiredAction: brief.desiredAction.trim(),
      guidance: brief.guidance.trim(),
      tone: brief.tone.trim(),
      subjectCount: counts.subject,
      greetingCount: counts.greeting,
      signatureCount: counts.signature,
      avoidPersonalizationPlaceholders: true,
      maxWords: maxBodyWords,
    };
    try {
      const response = await generateDraft.mutateAsync({ data: payload });
      await queryClient.invalidateQueries({ queryKey: getGetSubscriptionAddOnsQueryKey() });
      const draft = response.draft;
      const exactVariants = (items: string[] | undefined, first: string, count: number, label: string) => {
        if (items) {
          if (items.length !== count) throw new Error(`The assistant returned an unexpected number of ${label} variations. Your planner is unchanged; try again.`);
          return items;
        }
        if (count === 1) return [first];
        throw new Error(`The assistant did not return all ${label} variations. Your planner is unchanged; try again.`);
      };
      const output: GeneratedCampaign = {
        campaignName: brief.campaignName.trim(),
        objective: brief.objective.trim(),
        audienceType,
        listIds: audienceType === 'standard' ? [...listIds] : [],
        openRecipients: audienceType === 'open' ? [...openRecipients] : [],
        senderAccountId,
        subjectVariants: exactVariants(draft.subjectVariants, draft.subject, counts.subject, 'subject'),
        greetingVariants: exactVariants(draft.greetingVariants, draft.greeting, counts.greeting, 'greeting'),
        signatureVariants: exactVariants(draft.signatureVariants, draft.signature, counts.signature, 'signature'),
        textBody: draft.body,
      };
      setGeneratedCampaign(output);
      setGenerated(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The draft could not be generated. Your brief is still here; try again.');
    }
  };

  const stepTitles = ['The idea', 'The audience', 'The voice', 'Content'];
  const account = senderAccounts.find(item => item.id === senderAccountId);
  const generationBlockedMessage = addOnsQuery.isLoading || providerQuery.isLoading
    ? 'Checking your AI access and credits…'
    : addOnsQuery.isError || providerQuery.isError
      ? 'AI access could not be checked. Retry the page or try again shortly.'
      : !addOnData?.eligible
        ? 'AI Email Assist is not included with an active eligible paid package.'
        : !emailCredits || emailCredits.remaining <= 0
          ? 'No AI Email Assist credits remain in this term.'
          : providerNeedsSetup
            ? 'Your package requires a configured, usable provider key. Set it up at /ai-provider; no platform fallback is available.'
            : '';

  return <main data-testid="panel-growai-campaign-planner" className="min-h-[100dvh] bg-[#edf1e9] px-3 py-5 text-[#21372f] sm:px-6 sm:py-8">
    <div className="mx-auto max-w-[1180px] overflow-hidden rounded-[26px] border border-[#d9e1d5] bg-[#fbfaf5] shadow-[0_22px_70px_rgba(42,69,53,.11)]">
      <header className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden border-b border-[#e1e7dd] px-5 py-4 sm:px-8">
        <div className="pointer-events-none absolute -right-10 -top-24 h-52 w-52 rounded-full border border-[#dbe7db]"/><div className="pointer-events-none absolute -right-3 -top-16 h-40 w-40 rounded-full border border-[#dbe7db]"/>
        <div className="relative flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-[14px] bg-[#ddecdb] text-[#2d725b]"><WandSparkles className="h-[19px] w-[19px]"/></div>
          <div><p className="mono text-[9px] font-semibold uppercase tracking-[.18em] text-[#698078]">Mailflow · GrowAI</p><h1 className="display text-[22px] font-bold tracking-[-.04em] text-[#1c3930]">Campaign planner</h1></div>
        </div>
        <div className="relative flex items-center gap-2">
          <span data-testid="text-growai-credit-balance" className="inline-flex items-center gap-2 rounded-full border border-[#dce5d9] bg-[#f3f6ef] px-3 py-2 text-[11px] font-semibold text-[#597166]">
            <Sparkles className="h-3.5 w-3.5 text-[#75934a]"/>
            {addOnsQuery.isLoading ? 'Checking credits' : emailCredits ? `${emailCredits.remaining} AI draft${emailCredits.remaining === 1 ? '' : 's'} left` : 'AI credits unavailable'}
          </span>
          <button type="button" data-testid="button-cancel-growai-planner" onClick={onCancel} className="grid h-10 w-10 place-items-center rounded-xl text-[#728179] transition hover:bg-[#edf1ea] hover:text-[#27453a]" aria-label="Close campaign planner"><span aria-hidden="true">×</span></button>
        </div>
      </header>

      <div className="grid min-h-[620px] lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="min-w-0 px-4 py-5 sm:px-8 sm:py-8" aria-label="Guided campaign brief">
          {!generated ? <>
            <div className="mb-7 flex items-center gap-2" aria-label="Planner progress">
              {stepTitles.map((title, index) => <div key={title} className="flex min-w-0 flex-1 items-center gap-2">
                <span data-testid={`status-growai-step-${index + 1}`} aria-current={step === index ? 'step' : undefined} className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-full text-[10px] font-bold transition', step > index ? 'bg-[#327660] text-white' : step === index ? 'bg-[#d9ebd9] text-[#255c49] ring-2 ring-[#94b88e]/50' : 'bg-[#e9ede6] text-[#9aa69b]')}>{step > index ? <Check className="h-3.5 w-3.5"/> : `0${index + 1}`}</span>
                <span className={cx('hidden truncate text-[10px] font-semibold sm:block', step === index ? 'text-[#315d4d]' : 'text-[#9aa69b]')}>{title}</span>
                {index < stepTitles.length - 1 && <span className="h-px min-w-2 flex-1 bg-[#dce4d9]"/>}
              </div>)}
            </div>

            <div className="mb-4 max-w-2xl" data-testid="text-growai-step-question">
              <p className="mono mb-1.5 text-[9px] font-semibold uppercase tracking-[.17em] text-[#7d9485]">Your campaign, built in conversation</p>
              <h2 className="display text-[25px] font-bold leading-tight tracking-[-.045em] text-[#1c3930] sm:text-[29px]">Let’s shape the brief together.</h2>
            </div>

            <section data-testid="panel-growai-conversation" aria-label="GrowAI conversation" className="mb-6 max-h-[300px] overflow-y-auto rounded-[20px] border border-[#dce5d9] bg-[#f4f6ef] p-3.5 sm:p-4">
              <div role="log" aria-live="polite" aria-relevant="additions text" className="space-y-3">
                <div data-testid="message-growai-assistant-initial" className="flex max-w-[94%] items-start gap-2.5">
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[10px] bg-[#dcebd9] text-[#38745a]"><Sparkles className="h-3.5 w-3.5"/></span>
                  <div className="rounded-2xl rounded-tl-sm border border-[#e1e8dc] bg-[#fffefa] px-3.5 py-2.5 shadow-[0_2px_7px_rgba(37,66,48,.035)]">
                    <p className="mb-1 text-[9px] font-bold uppercase tracking-[.1em] text-[#789080]">GrowAI</p>
                    <p className="text-[11px] leading-5 text-[#51675b]">{assistantPrompts[0]}</p>
                  </div>
                </div>
                {conversation.map(turn => <div key={`turn-${turn.step}`} className="space-y-3">
                  <div data-testid={`message-growai-user-${turn.step + 1}`} className="ml-auto flex max-w-[94%] flex-row-reverse items-start gap-2.5">
                    <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[10px] bg-[#dbe8e8] text-[#527b78]"><UserRound className="h-3.5 w-3.5"/></span>
                    <div className="rounded-2xl rounded-tr-sm border border-[#d8e5e2] bg-[#eaf2ee] px-3.5 py-2.5">
                      <p className="mb-1 text-right text-[9px] font-bold uppercase tracking-[.1em] text-[#769187]">You</p>
                      <p className="whitespace-pre-wrap text-left text-[11px] leading-5 text-[#456154]">{turn.userText}</p>
                    </div>
                  </div>
                  <div data-testid={`message-growai-assistant-${turn.step + 2}`} className="flex max-w-[94%] items-start gap-2.5">
                    <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[10px] bg-[#dcebd9] text-[#38745a]"><Sparkles className="h-3.5 w-3.5"/></span>
                    <div className="rounded-2xl rounded-tl-sm border border-[#e1e8dc] bg-[#fffefa] px-3.5 py-2.5 shadow-[0_2px_7px_rgba(37,66,48,.035)]">
                      <p className="mb-1 text-[9px] font-bold uppercase tracking-[.1em] text-[#789080]">GrowAI</p>
                      <p className="text-[11px] leading-5 text-[#51675b]">{turn.assistantText}</p>
                    </div>
                  </div>
                </div>)}
                {conversation.length > 0 && conversation[conversation.length - 1].step >= step && <div data-testid="message-growai-assistant-revisit" className="flex max-w-[94%] items-start gap-2.5">
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[10px] bg-[#dcebd9] text-[#38745a]"><Sparkles className="h-3.5 w-3.5"/></span>
                  <div className="rounded-2xl rounded-tl-sm border border-[#e1e8dc] bg-[#fffefa] px-3.5 py-2.5"><p className="mb-1 text-[9px] font-bold uppercase tracking-[.1em] text-[#789080]">GrowAI</p><p className="text-[11px] leading-5 text-[#51675b]">Let’s revisit this part. {assistantPrompts[step]} Update your answer below, then continue when it feels right.</p></div>
                </div>}
              </div>
            </section>

            {step === 0 && <div className="fade-in max-w-2xl space-y-4" data-testid="section-growai-idea">
              <label className="block"><FieldLabel>Campaign name</FieldLabel><input data-testid="input-growai-campaign-name" className={inputClass} value={brief.campaignName} onChange={event => updateBrief('campaignName', event.target.value)} placeholder="Spring studio preview" maxLength={120}/></label>
              <label className="block"><FieldLabel>Campaign objective</FieldLabel><textarea data-testid="input-growai-objective" className={textareaClass} value={brief.objective} onChange={event => updateBrief('objective', event.target.value)} placeholder="Let nearby customers know our new evening appointments are open." maxLength={500}/></label>
              <label className="block"><FieldLabel hint="50-word limit">Product or service</FieldLabel><textarea data-testid="input-growai-promotion" className={textareaClass} value={brief.promotion} onChange={event => updateBrief('promotion', event.target.value)} placeholder="A two-week introductory package for first-time clients, with flexible booking." maxLength={1000}/><WordCount value={brief.promotion}/></label>
            </div>}

            {step === 1 && <div className="fade-in space-y-6" data-testid="section-growai-audience">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Audience source">
                <button type="button" data-testid="button-growai-standard-audience" aria-pressed={audienceType === 'standard'} onClick={() => { setAudienceType('standard'); setError(''); }} className={cx('inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-[11px] font-bold transition', audienceType === 'standard' ? 'border-[#377760] bg-[#e6f0e5] text-[#285b48]' : 'border-[#dce3d9] bg-white text-[#748279] hover:border-[#a9beb0]')}><Users className="h-3.5 w-3.5"/>Contact lists</button>
                <button type="button" data-testid="button-growai-open-audience" aria-pressed={audienceType === 'open'} disabled={!openAudienceIncluded && audienceType !== 'open'} onClick={() => { setAudienceType('open'); setError(''); }} className={cx('inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50', audienceType === 'open' ? 'border-[#377760] bg-[#e6f0e5] text-[#285b48]' : 'border-[#dce3d9] bg-white text-[#748279] hover:border-[#a9beb0]')}><FileText className="h-3.5 w-3.5"/>Upload CSV / XLSX</button>
              </div>
              {audienceType === 'standard' ? <div className="max-w-2xl">
                <div className="mb-2 flex items-center justify-between gap-3"><FieldLabel>Select one or more active lists</FieldLabel><span data-testid="text-growai-selected-list-count" className="mono text-[10px] text-[#718078]">{listIds.length} selected</span></div>
                {activeLists.length === 0 ? <div data-testid="empty-growai-lists" className="rounded-2xl border border-dashed border-[#cfd9cd] bg-[#f7f8f2] px-5 py-7 text-center"><Users className="mx-auto mb-2 h-5 w-5 text-[#7e9789]"/><p className="text-[12px] font-semibold text-[#3a574a]">No active contact lists yet</p><p className="mt-1 text-[11px] text-[#87948c]">Create or activate a list in Contacts, then return here.</p></div> : <div className="overflow-hidden rounded-2xl border border-[#dde5da] bg-[#fffefa]">
                  {activeLists.map((list, index) => <label key={list.id} data-testid={`row-growai-list-${list.id}`} className={cx('flex cursor-pointer items-center gap-3 px-4 py-3.5 transition hover:bg-[#f6f8f2]', index > 0 && 'border-t border-[#edf0e9]')}>
                    <input data-testid={`checkbox-growai-list-${list.id}`} type="checkbox" checked={listIds.includes(list.id)} onChange={() => toggleList(list.id)} className="h-4 w-4 accent-[#347660]"/>
                    <span className="min-w-0 flex-1"><span className="block truncate text-[12px] font-semibold text-[#304b3e]">{list.name}</span><span className="mono mt-0.5 block text-[9px] text-[#8c9a90]">{list.contactCount.toLocaleString()} contacts</span></span>
                    {listIds.includes(list.id) && <CheckCircle2 className="h-4 w-4 text-[#43806a]"/>}
                  </label>)}
                  <p className="border-t border-[#edf0e9] bg-[#f8f9f4] px-4 py-2.5 text-[10px] leading-5 text-[#7f8b82]">Only selected list IDs are returned to the campaign editor. Contact details are never sent to the copy assistant.</p>
                </div>}
              </div> : <OpenCampaignAudience
                recipients={openRecipients}
                onChange={setOpenRecipients}
                allowance={openAllowance}
                allowanceLoading={openAllowanceLoading}
                allowanceError={openAllowanceError}
                retryAllowance={retryOpenAllowance}
                savedLoading={false}
                savedError={false}
                retrySaved={() => undefined}
                isExistingDraft={false}
              />}
              {!openAudienceIncluded && audienceType === 'open' && <p role="status" data-testid="status-growai-open-plan-unavailable" className="max-w-2xl rounded-xl border border-[#e7d8bf] bg-[#fff8ea] px-3.5 py-2.5 text-[11px] leading-5 text-[#775533]">Open-campaign uploads are not included in this plan. Choose an active contact list or <Link href="/plans" className="font-bold text-[#76542e] underline underline-offset-2">review available plans</Link>.</p>}
              <div className="max-w-2xl">
                <label className="block"><FieldLabel>Sender account</FieldLabel>
                  {senderAccounts.length === 0 ? <div data-testid="status-growai-no-senders" className="rounded-2xl border border-[#e7d8bf] bg-[#fff8ea] p-4">
                    <p className="text-[12px] font-semibold text-[#775533]">Connect a sending account before planning this campaign.</p>
                    <p className="mt-1 text-[11px] leading-5 text-[#927956]">Connect and verify a sender account before generating a campaign.</p>
                    {onSetupSendingAccount && <button type="button" data-testid="button-growai-setup-sender" onClick={onSetupSendingAccount} className="mt-3 rounded-lg border border-[#dcc6a4] bg-white px-3 py-2 text-[11px] font-bold text-[#76542e] hover:bg-[#fffdf8]">Open sending account setup</button>}
                  </div> : <span className="relative block">
                    <select data-testid="select-growai-sender-account" className={`${inputClass} appearance-none pr-10`} value={senderAccountId} onChange={event => setSenderAccountId(event.target.value)}>
                      <option value="">Choose a sender account</option>
                      {senderAccounts.map(sender => <option key={sender.id} value={sender.id}>{sender.fromName ? `${sender.fromName} · ` : ''}{sender.fromEmail || 'Unconfigured sender'}{sender.isPrimary ? ' · Primary' : ''}</option>)}
                    </select><ChevronDown className="pointer-events-none absolute right-3 top-3.5 h-4 w-4 text-[#7e9186]"/>
                  </span>}
                </label>
              </div>
            </div>}

            {step === 2 && <div className="fade-in max-w-3xl space-y-4" data-testid="section-growai-voice">
              <label className="block"><FieldLabel hint="50-word limit">Target persona</FieldLabel><textarea data-testid="input-growai-persona" className={textareaClass} value={brief.persona} onChange={event => updateBrief('persona', event.target.value)} placeholder="Independent shop owners in the neighborhood who want a dependable weekday lunch option." maxLength={1000}/><WordCount value={brief.persona}/></label>
              <label className="block"><FieldLabel hint="50-word limit">Goal for this campaign</FieldLabel><textarea data-testid="input-growai-goal" className={textareaClass} value={brief.goal} onChange={event => updateBrief('goal', event.target.value)} placeholder="Fill 12 weekday appointments over the next month." maxLength={1000}/><WordCount value={brief.goal}/></label>
              <label className="block"><FieldLabel hint="50-word limit">What should the reader do?</FieldLabel><textarea data-testid="input-growai-desired-action" className={textareaClass} value={brief.desiredAction} onChange={event => updateBrief('desiredAction', event.target.value)} placeholder="Choose a time and book through our online calendar." maxLength={1000}/><WordCount value={brief.desiredAction}/></label>
              <label className="block"><FieldLabel hint="50-word limit">Key facts and constraints</FieldLabel><textarea data-testid="input-growai-guidance" className={`${textareaClass} min-h-[113px]`} value={brief.guidance} onChange={event => updateBrief('guidance', event.target.value)} placeholder="Include: service area, booking link context, the offer ends June 30. Avoid: guaranteed results, discount language." maxLength={1000}/><WordCount value={brief.guidance}/></label>
            </div>}

            {step === 3 && <div className="fade-in max-w-3xl space-y-5" data-testid="section-growai-review">
              <div className="grid gap-3 sm:grid-cols-[1.15fr_.85fr]">
                <section className="rounded-2xl border border-[#dce5d9] bg-[#f4f6ef] p-4" data-testid="card-growai-brief-summary">
                  <p className="mono mb-3 text-[9px] font-bold uppercase tracking-[.16em] text-[#799080]">Campaign brief</p>
                  <h3 className="display text-[20px] font-bold tracking-[-.03em] text-[#234538]">{brief.campaignName || 'Untitled campaign'}</h3>
                  <p className="mt-1 text-[11px] leading-5 text-[#66796e]">{brief.objective}</p>
                  <dl className="mt-4 grid gap-3 border-t border-[#dfe7dc] pt-3 text-[10px] sm:grid-cols-2">
                    <div><dt className="font-bold uppercase tracking-wide text-[#8a998f]">Offer</dt><dd className="mt-1 leading-5 text-[#476052]">{brief.promotion}</dd></div>
                    <div><dt className="font-bold uppercase tracking-wide text-[#8a998f]">Persona</dt><dd className="mt-1 leading-5 text-[#476052]">{brief.persona}</dd></div>
                    <div><dt className="font-bold uppercase tracking-wide text-[#8a998f]">Action</dt><dd className="mt-1 leading-5 text-[#476052]">{brief.desiredAction}</dd></div>
                    <div><dt className="font-bold uppercase tracking-wide text-[#8a998f]">Tone</dt><dd className="mt-1 leading-5 text-[#476052]">{brief.tone}</dd></div>
                    <div><dt className="font-bold uppercase tracking-wide text-[#8a998f]">Sender</dt><dd className="mt-1 leading-5 text-[#476052]">{account?.fromName ? `${account.fromName} · ` : ''}{account?.fromEmail || 'Not selected'}</dd></div>
                  </dl>
                </section>
                <section className="rounded-2xl border border-[#dce5d9] bg-[#fffefa] p-4" data-testid="card-growai-variant-counts">
                  <p className="mono mb-3 text-[9px] font-bold uppercase tracking-[.16em] text-[#799080]">Content settings</p>
                  <label className="mb-4 block">
                    <FieldLabel>Tone</FieldLabel>
                    <span className="relative block">
                      <select data-testid="select-growai-tone" className={`${inputClass} appearance-none pr-10`} value={brief.tone} onChange={event => updateBrief('tone', event.target.value)}>
                        {['Warm and clear', 'Bright and upbeat', 'Expert and reassuring', 'Friendly and conversational', 'Direct and practical', 'Thoughtful and premium'].map(tone => <option key={tone}>{tone}</option>)}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-3 top-3.5 h-4 w-4 text-[#7e9186]"/>
                    </span>
                  </label>
                  <label className="mb-4 block">
                    <FieldLabel>Email body word limit</FieldLabel>
                    <span className="relative block">
                      <select data-testid="select-growai-max-words" className={`${inputClass} appearance-none pr-10`} value={maxBodyWords} onChange={event => setMaxBodyWords(Number(event.target.value) as 50 | 100 | 150 | 200)}>
                        {[50, 100, 150, 200].map(words => <option key={words} value={words}>{words} words</option>)}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-3 top-3.5 h-4 w-4 text-[#7e9186]"/>
                    </span>
                    <span className="mt-1 block text-[10px] leading-4 text-[#829087]">Applies to the message body only; subject, greeting and signature are separate.</span>
                  </label>
                  <div className="space-y-3">
                    <CountControl label="Subject" value={counts.subject} limit={variantLimits.subject} onChange={value => setCounts(current => ({ ...current, subject: value }))} testId="counter-growai-subject"/>
                    <CountControl label="Greeting" value={counts.greeting} limit={variantLimits.greeting} onChange={value => setCounts(current => ({ ...current, greeting: value }))} testId="counter-growai-greeting"/>
                    <CountControl label="Signature" value={counts.signature} limit={variantLimits.signature} onChange={value => setCounts(current => ({ ...current, signature: value }))} testId="counter-growai-signature"/>
                  </div>
                </section>
              </div>
              <div className="flex items-start gap-3 rounded-2xl border border-[#dbe4d7] bg-[#f7f8f2] px-4 py-3.5" data-testid="notice-growai-control">
                <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-[#61806e]"/>
                <p className="text-[11px] leading-5 text-[#6a7d71]">Review the conversation and generated copy before handing it to the campaign editor. Each successful generation uses one AI Email Assist credit; nothing is saved, scheduled or sent here.</p>
              </div>
            </div>}

            {error && <div role="alert" data-testid="status-growai-error" className="mt-5 flex items-start gap-2 rounded-xl border border-[#ead3bf] bg-[#fff8f0] px-3.5 py-3 text-[11px] leading-5 text-[#91572f]"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0"/><span>{error}</span></div>}

            <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[#e5e9e0] pt-5">
              <button type="button" data-testid="button-growai-back" onClick={step === 0 ? onCancel : goBack} className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-[11px] font-bold text-[#75847b] transition hover:bg-[#eff2eb] hover:text-[#38594a]">{step === 0 ? 'Cancel' : <><ArrowLeft className="h-3.5 w-3.5"/>Back</>}</button>
              {step < 3 ? <button type="button" data-testid="button-growai-next" onClick={goNext} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#2f725b] px-5 text-[12px] font-bold text-white shadow-[0_5px_14px_rgba(47,114,91,.17)] transition hover:-translate-y-0.5 hover:bg-[#245f4b]">Continue<ArrowRight className="h-4 w-4"/></button> : <button type="button" data-testid="button-growai-generate" onClick={generate} disabled={!canGenerate} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#2f725b] px-5 text-[12px] font-bold text-white shadow-[0_5px_14px_rgba(47,114,91,.17)] transition hover:-translate-y-0.5 hover:bg-[#245f4b] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none">
                {generateDraft.isPending ? <LoaderCircle className="h-4 w-4 animate-spin"/> : <Sparkles className="h-4 w-4"/>}{generateDraft.isPending ? 'Writing your draft…' : generatedCampaign ? 'Regenerate draft' : 'Generate editable copy'}
              </button>}
            </footer>
          </> : <div className="fade-in min-h-[540px] space-y-5" data-testid="status-growai-generated">
            <div className="flex items-start gap-3 rounded-2xl border border-[#dce8d8] bg-[#f4f8ef] p-4">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[15px] bg-[#e0edda] text-[#32745a]"><CheckCircle2 className="h-6 w-6"/></div>
              <div><p className="mono text-[9px] font-bold uppercase tracking-[.18em] text-[#789081]">GrowAI draft ready</p><h2 className="display mt-1 text-[23px] font-bold tracking-[-.04em] text-[#1c3930]">Review before you continue.</h2><p className="mt-1 text-[11px] leading-5 text-[#738078]">Your answers and draft stay here. Edit any part of the conversation, then regenerate if needed.</p></div>
            </div>
            {generatedCampaign && <section className="space-y-3 rounded-2xl border border-[#dce5d9] bg-white p-4" data-testid="card-growai-generated-copy">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[12px] font-bold text-[#315344]">Generated email</h3>
                <span data-testid="text-growai-generated-word-count" className="mono rounded-full bg-[#f1f5ed] px-2.5 py-1 text-[10px] text-[#5d7466]">{generatedCampaign.textBody.trim().split(/\s+/).filter(Boolean).length}/{maxBodyWords} body words</span>
              </div>
              <div><p className="text-[9px] font-bold uppercase tracking-wide text-[#87958a]">Subject options</p><ul className="mt-1 space-y-1">{generatedCampaign.subjectVariants.map((value, index) => <li key={`${index}-${value}`} className="text-[11px] font-semibold text-[#314d40]">{value}</li>)}</ul></div>
              <div><p className="text-[9px] font-bold uppercase tracking-wide text-[#87958a]">Greeting options</p><ul className="mt-1 space-y-1">{generatedCampaign.greetingVariants.map((value, index) => <li key={`${index}-${value}`} className="text-[11px] text-[#51675b]">{value}</li>)}</ul></div>
              <div className="rounded-xl bg-[#f7f8f2] p-3"><p className="text-[9px] font-bold uppercase tracking-wide text-[#87958a]">Email body</p><p data-testid="text-growai-generated-body" className="mt-1 whitespace-pre-wrap text-[11px] leading-5 text-[#40584b]">{generatedCampaign.textBody}</p></div>
              <div><p className="text-[9px] font-bold uppercase tracking-wide text-[#87958a]">Signature options</p><ul className="mt-1 space-y-1">{generatedCampaign.signatureVariants.map((value, index) => <li key={`${index}-${value}`} className="text-[11px] text-[#51675b]">{value}</li>)}</ul></div>
            </section>}
            <section className="rounded-2xl border border-[#dce5d9] bg-[#f4f6ef] p-4" data-testid="panel-growai-review-conversation">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div><h3 className="text-[12px] font-bold text-[#315344]">Your GrowAI conversation</h3><p className="mt-1 text-[10px] text-[#7b8980]">Choose an answer to revisit and change it.</p></div>
              </div>
              <div className="space-y-2">
                {conversation.map(turn => <div key={`review-${turn.step}`} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[#e1e8dc] bg-[#fffefa] p-3">
                  <div className="min-w-0 flex-1"><p className="mono text-[9px] font-bold uppercase tracking-wide text-[#829389]">{stepTitles[turn.step]}</p><p data-testid={`text-growai-review-answer-${turn.step + 1}`} className="mt-1 whitespace-pre-wrap text-[11px] leading-5 text-[#51675b]">{turn.userText}</p></div>
                  <button type="button" data-testid={`button-growai-edit-step-${turn.step + 1}`} onClick={() => editStep(turn.step)} className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg border border-[#dce5d9] bg-white px-3 text-[10px] font-bold text-[#426c57] hover:bg-[#f4f7f0]"><Edit3 className="h-3 w-3"/>Edit</button>
                </div>)}
              </div>
            </section>
            {generatedCampaign && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e5e9e0] pt-4">
              <button type="button" data-testid="button-growai-restart" onClick={restart} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#d7e1d6] bg-white px-4 text-[11px] font-bold text-[#4d6a5d] transition hover:bg-[#f4f7f0]"><RotateCcw className="h-3.5 w-3.5"/>Start over</button>
              <button type="button" data-testid="button-growai-use-draft" onClick={() => onGenerated(generatedCampaign)} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#2f725b] px-5 text-[12px] font-bold text-white shadow-[0_5px_14px_rgba(47,114,91,.17)] transition hover:bg-[#245f4b]"><CheckCircle2 className="h-4 w-4"/>Use this draft</button>
            </div>}
          </div>}
        </section>

        <aside className="border-t border-[#e3e9df] bg-[#f3f5ee] px-4 py-5 sm:px-6 lg:border-l lg:border-t-0 lg:py-8" aria-label="Planner guidance">
          <div className="flex items-center gap-2 text-[#3f725b]"><span className="grid h-7 w-7 place-items-center rounded-lg bg-[#e1eddf]"><Mail className="h-3.5 w-3.5"/></span><span className="mono text-[9px] font-bold uppercase tracking-[.16em]">Your campaign, in focus</span></div>
          <div className="mt-5 rounded-2xl border border-[#dfe6da] bg-[#fcfcf7] p-4" data-testid="card-growai-assistant-note">
            <p className="text-[12px] font-bold text-[#315344]">{step === 0 ? 'Start with the why.' : step === 1 ? 'Keep the audience intentional.' : step === 2 ? 'Specific beats generic.' : 'One generation. Your call.'}</p>
            <p className="mt-1.5 text-[11px] leading-5 text-[#7b8980]">{step === 0 ? 'A useful objective gives your reader a reason to care. A real offer gives the message something concrete to say.' : step === 1 ? 'Pick only the lists you want. For uploads, Mailflow validates the file in your browser before it becomes this campaign’s audience.' : step === 2 ? 'Share relevant facts and guardrails. Recipient details and audience data stay out of the AI brief.' : 'Your brief stays in this workspace. Only copywriting context goes to AI Email Assist.'}</p>
          </div>
          <div className="mt-5 space-y-3">
            <p className="mono text-[9px] font-bold uppercase tracking-[.14em] text-[#8b9a8f]">Progress</p>
            {stepTitles.map((title, index) => <div key={title} data-testid={`text-growai-progress-${index + 1}`} className="flex items-center gap-2.5">
              <span className={cx('grid h-5 w-5 place-items-center rounded-full text-[9px] font-bold', step > index ? 'bg-[#3c7a61] text-white' : step === index ? 'bg-[#dce9d9] text-[#3e7159]' : 'bg-[#e7ebe4] text-[#a0aba2]')}>{step > index ? <Check className="h-3 w-3"/> : index + 1}</span>
              <span className={cx('text-[10px]', step === index ? 'font-bold text-[#426454]' : 'text-[#929d94]')}>{title}</span>
            </div>)}
          </div>
          <div className="mt-6 rounded-2xl border border-[#dfe6da] bg-[#f9faf5] p-3.5" data-testid="status-growai-access">
            <div className="flex items-center gap-2"><span className={cx('h-2 w-2 rounded-full', aiEligible && providersReady ? 'bg-[#68a67c]' : 'bg-[#d69b60]')}/><span className="text-[10px] font-bold text-[#546a5c]">{queriesReady ? aiEligible ? 'AI Email Assist' : 'AI access unavailable' : 'Checking AI access'}</span></div>
            {!queriesReady ? <div className="mt-3 space-y-2" aria-label="Checking AI access"><div className="h-2 w-3/4 animate-pulse rounded bg-[#e5eae1]"/><div className="h-2 w-1/2 animate-pulse rounded bg-[#e5eae1]"/></div> : generationBlockedMessage ? <div className="mt-2 text-[10px] leading-5 text-[#8b765f]">
              {providerNeedsSetup ? <><p>{generationBlockedMessage}</p><a data-testid="link-growai-provider-setup" href="/ai-provider" className="mt-1 inline-flex font-bold text-[#386f57] underline decoration-[#a8c3a7] underline-offset-2">Configure AI provider</a></> : <p>{generationBlockedMessage}</p>}
            </div> : <p className="mt-1.5 text-[10px] leading-5 text-[#87958a]">{emailCredits?.remaining ?? 0} of {emailCredits?.total ?? 0} eligible credits remaining. One completed draft uses one credit.</p>}
            {(addOnsQuery.isError || providerQuery.isError) && <button type="button" data-testid="button-growai-retry-access" onClick={() => { void addOnsQuery.refetch(); void providerQuery.refetch(); }} className="mt-2 text-[10px] font-bold text-[#3b7259] underline underline-offset-2">Retry access check</button>}
          </div>
          {audienceType === 'open' && <p data-testid="text-growai-open-privacy" className="mt-4 text-[10px] leading-5 text-[#829086]">Recipient rows are retained only for the campaign handoff. They are never included in the AI request.</p>}
          {step === 3 && <div className="mt-5 flex items-start gap-2 text-[10px] leading-5 text-[#8a958c]" data-testid="text-growai-final-reminder"><LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0"/>Nothing is saved or sent by this planner.</div>}
        </aside>
      </div>
    </div>
  </main>;
}

export default GrowAICampaignPlanner;
