"use client";

import { Fragment, FormEvent, ReactElement, useMemo, useState } from "react";

type TimelineEvent = { stage: string; status: string; detail: string; timestamp: string };

type Company = {
  id: string;
  name: string;
  domain: string;
  market: string;
  employeeRange: string;
  similarityScore: number;
};

type Contact = {
  id: string;
  companyName: string;
  companyDomain: string;
  fullName: string;
  title: string;
  linkedinUrl: string;
  email: string;
  emailStatus: string;
  confidence: number;
};

type Draft = { contactId: string; to: string; subject: string; body: string };
type SendResult = { to: string; messageId: string };

type PipelineResult = {
  runId: string;
  seedDomain: string;
  safetyCheckpoint: boolean;
  summary: {
    companies: number;
    contacts: number;
    verifiedEmails: number;
    riskyEmails: number;
    readyToSend: number;
    sent?: number;
  };
  companies: Company[];
  contacts: Contact[];
  drafts: Draft[];
  sendResults?: SendResult[];
  timeline: TimelineEvent[];
};

type StageState = "idle" | "active" | "done" | "paused";

const STAGES = [
  { keys: ["lookalike", "apollo"], label: "Lookalike companies", engine: "Prospeo", Icon: IconBuilding },
  { keys: ["prospeo"], label: "Decision-makers", engine: "Prospeo", Icon: IconUsers },
  { keys: ["resolver"], label: "Verified emails", engine: "Prospeo", Icon: IconMailCheck },
  { keys: ["brevo"], label: "Personalized send", engine: "Brevo", Icon: IconSend },
] as const;

const STATE_LABEL: Record<StageState, string> = {
  idle: "Ready",
  active: "Running",
  done: "Done",
  paused: "Held",
};

export default function Home() {
  const [domain, setDomain] = useState("");
  const [result, setResult] = useState<PipelineResult | null>(null);
  const [selected, setSelected] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState("");
  const [redirectTo, setRedirectTo] = useState("");

  const stageState = useMemo(() => {
    const states: StageState[] = STAGES.map(() => "idle");
    if (!result) return states;
    const latest = new Map<string, TimelineEvent>();
    for (const ev of result.timeline) latest.set(ev.stage, ev);
    STAGES.forEach((stage, i) => {
      const ev = stage.keys.map((k) => latest.get(k)).find(Boolean);
      if (!ev) return;
      if (ev.status === "complete") states[i] = "done";
      else if (ev.status === "running") states[i] = "active";
      else if (ev.status === "waiting" || ev.status === "paused") states[i] = "paused";
      else states[i] = "done";
    });
    return states;
  }, [result]);

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!domain.trim() || isRunning) return;
    setIsRunning(true);
    setError("");
    try {
      const res = await fetch("/api/pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain: domain.trim(), mode: "real", send: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Pipeline failed");
      setResult(data);
      setSelected(0);
      if (typeof document !== "undefined") {
        setTimeout(() => document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pipeline failed");
    } finally {
      setIsRunning(false);
    }
  }

  async function send() {
    if (!result || isSending) return;
    const count = result.drafts.length;
    const target = redirectTo.trim()
      ? `a single test inbox (${redirectTo.trim()})`
      : `${count} real contact${count === 1 ? "" : "s"}`;
    if (!window.confirm(`Send ${count} outreach email${count === 1 ? "" : "s"} to ${target}?`)) return;
    setIsSending(true);
    setError("");
    try {
      const res = await fetch("/api/pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain: result.seedDomain,
          mode: "real",
          send: true,
          approveSend: true,
          recipientOverride: redirectTo.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Send failed");
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Send failed");
    } finally {
      setIsSending(false);
    }
  }

  const activeDraft = result?.drafts[selected] ?? result?.drafts[0];
  const sentCount = result?.summary.sent ?? 0;
  const atCheckpoint = result && result.safetyCheckpoint && result.drafts.length > 0;

  return (
    <main className="relative min-h-dvh overflow-x-clip">
      <div className="grid-bg" aria-hidden />
      <div className="grid-glow" aria-hidden />

      {/* Logo only — no nav */}
      <div className="px-10 pt-7 sm:px-16">
        <Logo />
      </div>

      <div className="mx-auto max-w-6xl px-6 pb-28">
        {/* Hero */}
        <section className="relative pt-12 sm:pt-16">
          <FloatingTiles />

          <div className="relative mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-white/80 px-4 py-1.5 text-[12px] font-semibold tracking-wide shadow-sm backdrop-blur">
              <span className="size-1.5 rounded-full bg-[var(--accent)]" />
              <span className="text-[var(--accent)]">AUTOMATED</span>
              <span className="text-[var(--ink-3)]">·</span>
              <span className="text-[var(--ink-2)]">4 STAGES</span>
              <span className="text-[var(--ink-3)]">·</span>
              <span className="text-[var(--ink-2)]">ZERO HANDOFFS</span>
            </span>

            <h1 className="mt-6 text-[42px] font-extrabold leading-[1.03] tracking-[-0.035em] text-[var(--ink)] sm:text-[60px]">
              From one domain to <span className="text-gradient">ready-to-send outreach.</span>
            </h1>

            <p className="mx-auto mt-5 max-w-md text-[15px] leading-relaxed text-[var(--ink-2)] sm:text-[16.5px]">
              Enter a company you already win with. Atlas sources lookalikes, finds their
              decision-makers, verifies work emails, and drafts every message — fully automated,
              with a safety checkpoint before anything sends.
            </p>

            <form onSubmit={run} className="mx-auto mt-9 flex max-w-xl flex-col gap-2.5 sm:flex-row">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--ink-3)]">
                  <IconGlobe />
                </span>
                <input
                  value={domain}
                  onChange={(e) => setDomain(e.target.value)}
                  placeholder="stripe.com"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Company domain"
                  className="h-14 w-full rounded-2xl border border-[var(--line-strong)] bg-white py-3.5 pl-11 pr-4 font-mono text-[15px] text-[var(--ink)] shadow-[0_8px_30px_-12px_rgba(13,32,70,0.2)] outline-none transition placeholder:text-[var(--ink-3)] focus:border-[var(--accent)] focus:ring-4 focus:ring-[var(--accent-weak)]"
                />
              </div>
              <button
                type="submit"
                disabled={isRunning || !domain.trim()}
                className="lift inline-flex h-14 items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] px-7 text-[15px] font-semibold text-white shadow-[0_14px_34px_-10px_var(--accent-glow)] transition hover:from-[#2f6bff] hover:to-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isRunning ? (
                  <>
                    <IconSpinner /> Running
                  </>
                ) : (
                  <>
                    Run pipeline <IconArrow />
                  </>
                )}
              </button>
            </form>

            {error ? (
              <p className="mx-auto mt-4 flex max-w-xl items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13.5px] font-medium text-red-700">
                <IconAlert /> {error}
              </p>
            ) : (
              <ul className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[13px] font-medium text-[var(--ink-2)]">
                {["Zero manual steps", "Verified work emails", "Safety checkpoint", "Rate-limit safe"].map((f) => (
                  <li key={f} className="flex items-center gap-1.5">
                    <span className="text-[var(--accent)]">
                      <IconCheck />
                    </span>
                    {f}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Pipeline visualization */}
        <div className="mt-16">
          <Stepper states={stageState} running={isRunning} />
        </div>

        {/* Results */}
        <div id="results" className="scroll-mt-24">
          {result ? (
            <div key={result.runId} className="animate-rise">
              {result.timeline.length > 0 ? (
                <p className="mt-10 text-center text-[13px] text-[var(--ink-2)]">
                  <span className="font-mono text-[var(--accent)]">{result.seedDomain}</span>
                  <span className="mx-2 text-[var(--ink-3)]">·</span>
                  {result.timeline[result.timeline.length - 1].detail}
                </p>
              ) : null}

              <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label="Companies" value={result.summary.companies} />
                <Stat label="Contacts" value={result.summary.contacts} />
                <Stat label="Verified emails" value={result.summary.verifiedEmails} accent />
                <Stat label={sentCount > 0 ? "Sent" : "Drafts"} value={sentCount > 0 ? sentCount : result.summary.readyToSend} />
              </div>

              {result.companies.length > 0 ? (
                <section className="mt-12">
                  <SectionTitle eyebrow="Stage 1" title="Lookalike companies" />
                  <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {result.companies.slice(0, 6).map((c, i) => (
                      <div
                        key={c.id}
                        className="lift rounded-2xl border border-[var(--line)] bg-white p-5 shadow-[0_8px_30px_-18px_rgba(13,32,70,0.25)] hover:border-[var(--accent)]/40 hover:shadow-[0_18px_40px_-20px_rgba(37,99,235,0.4)]"
                        style={{ animation: "rise .5s cubic-bezier(.16,1,.3,1) both", animationDelay: `${i * 45}ms` }}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[var(--ink)]">{c.name}</p>
                            <p className="mt-0.5 truncate font-mono text-[12.5px] text-[var(--ink-3)]">{c.domain}</p>
                          </div>
                          {typeof c.similarityScore === "number" ? (
                            <span className="tnum shrink-0 rounded-full bg-[var(--accent-weak)] px-2.5 py-1 text-[11px] font-bold text-[var(--accent)]">
                              {c.similarityScore}% match
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-4 text-[13px] leading-relaxed text-[var(--ink-2)]">
                          {c.market}
                          {c.employeeRange ? ` · ${c.employeeRange}` : ""}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {result.contacts.length > 0 ? (
                <section className="mt-12">
                  <SectionTitle eyebrow="Stages 2–4" title="Decision-makers & outreach" />
                  <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,360px)_1fr]">
                    <div className="flex flex-col gap-2">
                      {result.contacts.slice(0, 8).map((contact, i) => {
                        const verified = contact.emailStatus?.toUpperCase() === "VERIFIED";
                        const isActive = i === selected;
                        return (
                          <button
                            key={contact.id}
                            type="button"
                            onClick={() => setSelected(Math.min(i, result.drafts.length - 1))}
                            className={`rounded-2xl border bg-white p-4 text-left transition ${
                              isActive
                                ? "border-[var(--accent)] shadow-[0_12px_30px_-16px_rgba(37,99,235,0.6)] ring-2 ring-[var(--accent-weak)]"
                                : "border-[var(--line)] hover:border-[var(--accent)]/40"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <p className="truncate font-semibold text-[var(--ink)]">{contact.fullName}</p>
                              {verified ? (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--success-weak)] px-2 py-0.5 text-[11px] font-bold text-[var(--success)]">
                                  <IconCheck /> Verified
                                </span>
                              ) : (
                                <span className="shrink-0 rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-[var(--ink-3)]">
                                  {contact.emailStatus || "—"}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-[13px] text-[var(--ink-2)]">{contact.title}</p>
                            {contact.email ? (
                              <p className="mt-2 truncate font-mono text-[12px] text-[var(--ink-3)]">{contact.email}</p>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>

                    <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white shadow-[0_18px_50px_-30px_rgba(13,32,70,0.4)]">
                      {activeDraft ? (
                        <article className="animate-fade flex h-full flex-col">
                          <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[var(--accent)] to-[var(--accent-2)] px-6 py-4 text-white">
                            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/80">Draft email</p>
                            <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold">Personalized</span>
                          </div>
                          <div className="space-y-1 px-6 py-5">
                            <Field label="To" value={activeDraft.to} mono />
                            <Field label="Subject" value={activeDraft.subject} />
                          </div>
                          <div className="border-t border-[var(--line)] px-6 py-5">
                            <p className="whitespace-pre-wrap text-[14px] leading-[1.7] text-[var(--ink)]">{activeDraft.body}</p>
                          </div>
                        </article>
                      ) : (
                        <div className="flex h-full items-center justify-center p-10 text-center text-[14px] text-[var(--ink-3)]">
                          No verified contact selected.
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              ) : null}

              {result.drafts.length > 0 ? (
                <section className="mt-12">
                  {sentCount > 0 ? (
                    <div className="flex items-center gap-3 rounded-2xl border border-[var(--success)]/30 bg-[var(--success-weak)] p-6">
                      <span className="flex size-9 items-center justify-center rounded-full bg-[var(--success)] text-white">
                        <IconCheck />
                      </span>
                      <div>
                        <p className="font-semibold text-[var(--ink)]">Outreach sent</p>
                        <p className="text-[13px] text-[var(--ink-2)]">
                          {sentCount} email{sentCount === 1 ? "" : "s"} delivered through Brevo.
                        </p>
                      </div>
                    </div>
                  ) : atCheckpoint ? (
                    <div className="rounded-2xl border border-[var(--warn)]/25 bg-[var(--warn-weak)] p-6">
                      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                        <div className="flex items-start gap-3">
                          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--warn)]/10 text-[var(--warn)]">
                            <IconShield />
                          </span>
                          <div>
                            <p className="font-semibold text-[var(--ink)]">Safety checkpoint</p>
                            <p className="mt-0.5 max-w-md text-[13px] leading-relaxed text-[var(--ink-2)]">
                              {result.drafts.length} email{result.drafts.length === 1 ? "" : "s"} drafted and held. Nothing is sent until you approve.
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                          <input
                            value={redirectTo}
                            onChange={(e) => setRedirectTo(e.target.value)}
                            placeholder="Redirect to test inbox (optional)"
                            aria-label="Redirect all sends to this inbox"
                            className="h-11 w-full rounded-xl border border-[var(--line-strong)] bg-white px-3.5 font-mono text-[13px] outline-none transition placeholder:text-[var(--ink-3)] focus:border-[var(--accent)] focus:ring-4 focus:ring-[var(--accent-weak)] sm:w-64"
                          />
                          <button
                            type="button"
                            onClick={send}
                            disabled={isSending}
                            className="lift inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] px-5 text-[14px] font-semibold text-white shadow-[0_12px_28px_-10px_var(--accent-glow)] hover:from-[#2f6bff] hover:to-[var(--accent)] disabled:opacity-40"
                          >
                            {isSending ? (
                              <>
                                <IconSpinner /> Sending
                              </>
                            ) : (
                              <>
                                <IconSend /> Approve &amp; send
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </section>
              ) : null}
            </div>
          ) : (
            <EmptyState running={isRunning} />
          )}
        </div>
      </div>
    </main>
  );
}

/* ---------- Brand ---------- */

function Logo() {
  return (
    <div className="flex items-center gap-3">
      <span className="group relative flex size-12 items-center justify-center overflow-hidden rounded-[15px] bg-gradient-to-br from-[#5b9bff] via-[var(--accent)] to-[#15267e] text-white shadow-[0_16px_34px_-10px_var(--accent-glow)]">
        {/* glossy top-light + soft inner glow for depth */}
        <span className="absolute -left-2 -top-3 size-11 rounded-full bg-white/30 blur-md" aria-hidden />
        <span className="absolute -bottom-4 right-0 size-9 rounded-full bg-[#0b1e6b]/40 blur-md" aria-hidden />
        <GlobeMark />
        <span className="absolute inset-0 rounded-[15px] ring-1 ring-inset ring-white/35" aria-hidden />
      </span>
      <span className="text-[24px] font-extrabold tracking-[-0.025em] text-[var(--ink)]">Atlas</span>
    </div>
  );
}

function GlobeMark() {
  return (
    <svg className="relative" width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="8.4" />
      <path d="M3.6 12h16.8" />
      <path d="M12 3.6c2.6 2.4 4 5.3 4 8.4s-1.4 6-4 8.4c-2.6-2.4-4-5.3-4-8.4s1.4-6 4-8.4Z" />
      <path d="M5.2 7.6c1.9 1.1 4.2 1.8 6.8 1.8s4.9-.7 6.8-1.8M5.2 16.4c1.9-1.1 4.2-1.8 6.8-1.8s4.9.7 6.8 1.8" opacity="0.5" />
      <circle cx="15.4" cy="8.1" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

/* ---------- Sub-components ---------- */

function FloatingTiles() {
  const tiles = [
    { Icon: IconBuilding, cls: "left-[2%] top-[6%]", rot: "-8deg", delay: "0s", tint: "from-blue-50 to-blue-100 text-[var(--accent)]" },
    { Icon: IconCloud, cls: "left-[8%] top-[46%]", rot: "6deg", delay: "1.1s", tint: "from-sky-50 to-sky-100 text-sky-600" },
    { Icon: IconSparkle, cls: "left-[1%] bottom-[8%]", rot: "10deg", delay: "0.5s", tint: "from-indigo-50 to-indigo-100 text-indigo-600" },
    { Icon: IconMail, cls: "right-[3%] top-[10%]", rot: "9deg", delay: "0.3s", tint: "from-blue-50 to-blue-100 text-[var(--accent)]" },
    { Icon: IconLinkedin, cls: "right-[8%] top-[48%]", rot: "-7deg", delay: "1.4s", tint: "from-sky-50 to-sky-100 text-sky-700" },
    { Icon: IconSend, cls: "right-[2%] bottom-[10%]", rot: "-10deg", delay: "0.8s", tint: "from-cyan-50 to-cyan-100 text-cyan-600" },
  ];
  return (
    <div className="pointer-events-none absolute inset-0 hidden lg:block" aria-hidden>
      {tiles.map(({ Icon, cls, rot, delay, tint }, i) => (
        <div
          key={i}
          className={`float absolute ${cls} flex size-16 items-center justify-center rounded-2xl border border-white/80 bg-gradient-to-br ${tint} shadow-[0_18px_40px_-16px_rgba(13,32,70,0.35)]`}
          style={{ ["--rot" as string]: rot, animationDelay: delay }}
        >
          <Icon />
        </div>
      ))}
    </div>
  );
}

function Stepper({ states, running }: { states: StageState[]; running: boolean }) {
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center">
      {STAGES.map((stage, i) => {
        const state = running && states[i] === "idle" ? "idle" : states[i];
        return (
          <Fragment key={stage.label}>
            <StageCard stage={stage} index={i} state={state} />
            {i < STAGES.length - 1 ? <Connector done={states[i] === "done"} /> : null}
          </Fragment>
        );
      })}
    </div>
  );
}

function StageCard({
  stage,
  index,
  state,
}: {
  stage: (typeof STAGES)[number];
  index: number;
  state: StageState;
}) {
  const ring =
    state === "active"
      ? "border-[var(--accent)]/45 bg-[var(--accent-weak)]/40"
      : state === "done"
      ? "border-[var(--success)]/30"
      : state === "paused"
      ? "border-[var(--warn)]/35 bg-[var(--warn-weak)]"
      : "border-[var(--line)]";
  return (
    <div className={`lift flex flex-1 items-center gap-3.5 rounded-2xl border bg-white p-4 shadow-[0_10px_34px_-22px_rgba(13,32,70,0.45)] ${ring}`}>
      <StageIcon Icon={stage.Icon} state={state} />
      <div className="min-w-0">
        <p className="text-[13.5px] font-bold leading-tight text-[var(--ink)]">{stage.label}</p>
        <p className="mt-1 flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--ink-3)]">
          <span
            className={
              state === "active"
                ? "text-[var(--accent)]"
                : state === "done"
                ? "text-[var(--success)]"
                : state === "paused"
                ? "text-[var(--warn)]"
                : ""
            }
          >
            {STATE_LABEL[state]}
          </span>
          <span>·</span>
          <span>{stage.engine}</span>
        </p>
      </div>
      <span className="tnum ml-auto self-start text-[11px] font-bold text-[var(--ink-3)]/70">
        {String(index + 1).padStart(2, "0")}
      </span>
    </div>
  );
}

function StageIcon({ Icon, state }: { Icon: () => ReactElement; state: StageState }) {
  if (state === "done")
    return (
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#22c55e] to-[var(--success)] text-white shadow-[0_8px_18px_-8px_rgba(21,128,61,0.7)]">
        <Icon />
      </span>
    );
  if (state === "active")
    return (
      <span className="pulse-dot flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] text-white shadow-[0_8px_18px_-8px_var(--accent-glow)]">
        <Icon />
      </span>
    );
  if (state === "paused")
    return (
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[var(--warn)]/15 text-[var(--warn)]">
        <Icon />
      </span>
    );
  return (
    <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-weak)] text-[var(--accent)]">
      <Icon />
    </span>
  );
}

function Connector({ done }: { done: boolean }) {
  return (
    <div className="hidden w-7 shrink-0 items-center justify-center sm:flex" aria-hidden>
      <span
        className={`h-[3px] w-full rounded-full transition-colors duration-500 ${
          done ? "bg-gradient-to-r from-[var(--accent)] to-[#6aa0ff]" : "bg-[var(--line-strong)]/40"
        }`}
      />
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div
      className={`lift rounded-2xl border bg-white px-5 py-5 shadow-[0_8px_30px_-20px_rgba(13,32,70,0.3)] ${
        accent ? "border-[var(--accent)]/30" : "border-[var(--line)]"
      }`}
    >
      <p className={`tnum text-[30px] font-extrabold tracking-tight ${accent ? "text-gradient" : "text-[var(--ink)]"}`}>{value}</p>
      <p className="mt-1 text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--ink-3)]">{label}</p>
    </div>
  );
}

function SectionTitle({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div className="flex items-baseline gap-3">
      <span className="rounded-full bg-[var(--accent-weak)] px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--accent)]">{eyebrow}</span>
      <h2 className="text-[20px] font-bold tracking-tight text-[var(--ink)]">{title}</h2>
    </div>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex gap-3 text-[13px]">
      <span className="w-14 shrink-0 text-[var(--ink-3)]">{label}</span>
      <span className={`text-[var(--ink)] ${mono ? "font-mono text-[12.5px]" : "font-semibold"}`}>{value}</span>
    </div>
  );
}

function EmptyState({ running }: { running: boolean }) {
  return (
    <div className="relative mt-10 overflow-hidden rounded-3xl border border-[var(--accent)]/15 bg-gradient-to-b from-white to-[var(--accent-weak)]/50 px-6 py-16 text-center shadow-[0_30px_80px_-50px_rgba(37,99,235,0.7)]">
      <span className="pointer-events-none absolute -top-16 left-1/2 size-64 -translate-x-1/2 rounded-full bg-[var(--accent)]/10 blur-3xl" aria-hidden />
      <div className="relative">
        <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] text-white shadow-[0_16px_34px_-12px_var(--accent-glow)]">
          {running ? <IconSpinner /> : <GlobeMark />}
        </span>
        <p className="mt-5 text-[15px] font-bold text-[var(--ink)]">{running ? "Running the pipeline…" : "Your run will appear here"}</p>
        <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-[var(--ink-2)]">
          Enter a seed domain above and the four stages execute end to end, pausing at a safety checkpoint before any email is sent.
        </p>
      </div>
    </div>
  );
}

/* ---------- Icons ---------- */

function IconArrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
function IconSpinner() {
  return (
    <svg className="spinner" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
    </svg>
  );
}
function IconCheck() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
function IconGlobe() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z" />
    </svg>
  );
}
function IconShield() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
    </svg>
  );
}
function IconSend() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="m22 2-7 20-4-9-9-4Z" />
      <path d="M22 2 11 13" />
    </svg>
  );
}
function IconAlert() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4M12 16h.01" />
    </svg>
  );
}
function IconBuilding() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 21h18M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M19 21V11a1 1 0 0 0-1-1h-3" />
      <path d="M9 7h2M9 11h2M9 15h2" />
    </svg>
  );
}
function IconUsers() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}
function IconMailCheck() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 13V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h9" />
      <path d="m2 7 10 6 10-6" />
      <path d="m16 19 2 2 4-4" />
    </svg>
  );
}
function IconMail() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m22 7-10 6L2 7" />
    </svg>
  );
}
function IconLinkedin() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
      <path d="M4.98 3.5A2.5 2.5 0 1 1 0 3.5a2.5 2.5 0 0 1 4.98 0ZM.2 8.2h4.6V24H.2V8.2Zm7.5 0h4.4v2.16h.06c.61-1.1 2.1-2.26 4.32-2.26 4.62 0 5.47 2.94 5.47 6.76V24h-4.6v-6.92c0-1.65-.03-3.78-2.3-3.78-2.3 0-2.65 1.8-2.65 3.66V24H7.7V8.2Z" />
    </svg>
  );
}
function IconSparkle() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2c.4 3.6 1.8 5 5.4 5.4C13.8 7.8 12.4 9.2 12 12.8c-.4-3.6-1.8-5-5.4-5.4C10.2 7 11.6 5.6 12 2ZM18.5 13c.2 1.8.9 2.5 2.7 2.7-1.8.2-2.5.9-2.7 2.7-.2-1.8-.9-2.5-2.7-2.7 1.8-.2 2.5-.9 2.7-2.7Z" />
    </svg>
  );
}
function IconCloud() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.5 19a4.5 4.5 0 0 0 .5-8.97A6 6 0 0 0 6.34 9.5 4 4 0 0 0 7 19h10.5Z" />
    </svg>
  );
}
