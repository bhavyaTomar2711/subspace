import {
  enrichProspeoContacts,
  findApolloLookalikes,
  findProspeoLookalikes,
  getRuntimeConfig,
  missingRealConfig,
  searchProspeoPeople,
  sendBrevoEmail,
} from "./adapters.mjs";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const cleanDomain = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];

const slugFromDomain = (domain) => cleanDomain(domain).split(".")[0] || "company";

const titleCase = (value) =>
  value
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

const people = [
  ["Maya", "Kapoor", "Chief Revenue Officer"],
  ["Arjun", "Mehta", "VP Sales"],
  ["Nina", "Shah", "Head of Customer Success"],
  ["Kabir", "Rao", "Chief Operating Officer"],
  ["Ira", "Sen", "VP Growth"],
  ["Dev", "Malhotra", "Founder"],
];

const markets = [
  "B2B SaaS",
  "fintech operations",
  "healthcare support",
  "logistics automation",
  "edtech admissions",
  "marketplace growth",
];

export function normalizeDomain(domain) {
  const normalized = cleanDomain(domain);

  if (!/^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}$/.test(normalized)) {
    throw new Error("Enter a valid company domain, for example stripe.com");
  }

  return normalized;
}

export function createRunId() {
  return `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function makeCompany(seedDomain, index) {
  const seed = slugFromDomain(seedDomain);
  const suffixes = ["labs", "hq", "flow", "ops", "cloud", "sync"];
  const domain = `${seed}-${suffixes[index]}.site`;
  const market = markets[index % markets.length];

  return {
    id: `company_${index + 1}`,
    name: titleCase(domain.split(".")[0]),
    domain,
    market,
    employeeRange: ["11-50", "51-200", "201-500"][index % 3],
    similarityScore: 94 - index * 6,
    source: "Apollo.io mock lookalike search",
  };
}

function makeContact(company, index) {
  const person = people[index % people.length];
  const first = person[0];
  const last = person[1];

  return {
    id: `contact_${company.id}_${index + 1}`,
    companyId: company.id,
    companyName: company.name,
    companyDomain: company.domain,
    fullName: `${first} ${last}`,
    title: person[2],
    linkedinUrl: `https://linkedin.com/in/${first.toLowerCase()}-${last.toLowerCase()}-${company.domain.split(".")[0]}`,
    source: "Prospeo mock domain search",
  };
}

function resolveEmail(contact, index) {
  const [first, last] = contact.fullName.toLowerCase().split(" ");
  const patterns = [`${first}.${last}`, `${first}`, `${first[0]}${last}`];

  return {
    ...contact,
    email: `${patterns[index % patterns.length]}@${contact.companyDomain}`,
    emailStatus: index % 5 === 0 ? "risky" : "verified",
    confidence: index % 5 === 0 ? 71 : 92 - (index % 4) * 3,
    resolver: "Prospeo mock resolver",
  };
}

function makeDraft(contact, seedDomain) {
  const recipientName = contact.fullName.split(" ")[0];
  const subject = `${contact.companyName} x automated voice follow-ups`;

  return {
    contactId: contact.id,
    to: contact.email,
    recipientName: contact.fullName,
    subject,
    preview: `Hi ${recipientName}, noticed ${contact.companyName} operates in ${contact.companyDomain}. We help teams like ${seedDomain} qualify and follow up with leads automatically using AI voice agents.`,
    body: [
      `Hi ${recipientName},`,
      "",
      `I noticed ${contact.companyName} is operating in a market where response speed and consistent follow-up matter a lot.`,
      "",
      `We help revenue and support teams deploy AI voice agents that qualify leads, handle missed calls, and push clean summaries back to the team without adding manual work.`,
      "",
      "Would it be worth a quick 10-minute chat to see if this could improve your follow-up motion?",
      "",
      "Best,",
      "Bhavya",
    ].join("\n"),
    status: "drafted",
  };
}

/**
 * @param {{ domain: string, send?: boolean, delay?: number }} options
 */
export async function runMockPipeline({ domain, send = false, delay = 120 }) {
  const seedDomain = normalizeDomain(domain);
  const runId = createRunId();
  const timeline = [];

  const mark = async (stage, status, detail) => {
    timeline.push({
      stage,
      status,
      detail,
      timestamp: new Date().toISOString(),
    });
    if (delay) {
      await sleep(delay);
    }
  };

  await mark("input", "complete", `Seed domain accepted: ${seedDomain}`);
  await mark("apollo", "running", "Finding lookalike company domains");
  const companies = Array.from({ length: 6 }, (_, index) => makeCompany(seedDomain, index));
  await mark("apollo", "complete", `${companies.length} similar companies found`);

  await mark("prospeo", "running", "Finding C-suite and VP-level decision makers");
  const contacts = companies.flatMap((company, companyIndex) =>
    [0, 1].map((offset) => makeContact(company, companyIndex * 2 + offset)),
  );
  await mark("prospeo", "complete", `${contacts.length} contacts enriched with LinkedIn URLs`);

  await mark("resolver", "running", "Resolving verified work emails");
  const resolvedContacts = contacts.map(resolveEmail);
  const verifiedCount = resolvedContacts.filter((contact) => contact.emailStatus === "verified").length;
  await mark("resolver", "complete", `${verifiedCount} verified emails, ${resolvedContacts.length - verifiedCount} risky emails`);

  await mark("brevo", send ? "running" : "paused", send ? "Sending through Brevo" : "Safety checkpoint reached before sending");
  const drafts = resolvedContacts
    .filter((contact) => contact.emailStatus === "verified")
    .map((contact) => makeDraft(contact, seedDomain));
  await mark("brevo", send ? "complete" : "waiting", send ? `${drafts.length} emails sent` : `${drafts.length} emails drafted and ready for approval`);

  return {
    runId,
    mode: "mock",
    seedDomain,
    sendRequested: Boolean(send),
    safetyCheckpoint: !send,
    summary: {
      companies: companies.length,
      contacts: contacts.length,
      verifiedEmails: verifiedCount,
      riskyEmails: resolvedContacts.length - verifiedCount,
      readyToSend: drafts.length,
    },
    companies,
    contacts: resolvedContacts,
    drafts,
    timeline,
  };
}

/**
 * @param {{ domain: string, send?: boolean, approveSend?: boolean, delay?: number, companyLimit?: number, contactLimit?: number, recipientOverride?: string }} options
 */
export async function runRealPipeline({
  domain,
  send = false,
  approveSend = false,
  delay = 120,
  companyLimit = 5,
  contactLimit = 5,
  recipientOverride = "",
  useApollo = false,
}) {
  const seedDomain = normalizeDomain(domain);
  const runId = createRunId();
  const timeline = [];
  const config = getRuntimeConfig();
  const missing = missingRealConfig(config).filter((key) => send || key !== "BREVO_API_KEY");

  const mark = async (stage, status, detail) => {
    timeline.push({
      stage,
      status,
      detail,
      timestamp: new Date().toISOString(),
    });
    if (delay) {
      await sleep(delay);
    }
  };

  if (missing.length) {
    throw new Error(`Missing required environment values: ${missing.join(", ")}`);
  }

  await mark("input", "complete", `Seed domain accepted: ${seedDomain}`);

  // Stage 1 — lookalike companies. Apollo's company search is blocked on the
  // free plan (403 API_INACCESSIBLE), so Prospeo is the primary Ocean.io
  // alternative here. Apollo is only attempted when explicitly opted in.
  await mark("lookalike", "running", "Finding lookalike companies via Prospeo");
  let companies = [];
  if (config.apolloKey && useApollo) {
    try {
      companies = await findApolloLookalikes(seedDomain, {
        apiKey: config.apolloKey,
        limit: companyLimit,
      });
      await mark("lookalike", "complete", `${companies.length} Apollo lookalike companies found`);
    } catch (error) {
      await mark(
        "lookalike",
        "fallback",
        `Apollo unavailable (${error instanceof Error ? error.message : "unknown error"}); switching to Prospeo`,
      );
    }
  }

  if (!companies.length) {
    companies = await findProspeoLookalikes(seedDomain, {
      apiKey: config.prospeoKey,
      limit: companyLimit,
    });
    await mark("lookalike", "complete", `${companies.length} Prospeo lookalike companies found`);
  }

  const domains = companies.map((company) => company.domain).filter(Boolean);
  if (!domains.length) {
    throw new Error("No company domains found to pass into the people-search stage");
  }

  await mark("prospeo", "running", "Finding C-suite / VP decision-makers at lookalike domains");
  let contacts = [];
  try {
    contacts = await searchProspeoPeople(domains, {
      apiKey: config.prospeoKey,
      limit: contactLimit,
    });
    await mark("prospeo", "complete", `${contacts.length} decision-makers found`);
  } catch (error) {
    await mark(
      "prospeo",
      "limited",
      `Prospeo people search unavailable (${error instanceof Error ? error.message : "unknown error"}); no contacts selected`,
    );
  }

  await mark("resolver", "running", "Resolving verified work emails with Prospeo");
  const resolvedContacts = contacts.length
    ? await enrichProspeoContacts(contacts, {
        apiKey: config.prospeoKey,
        onlyVerified: true,
      })
    : [];
  const verifiedContacts = resolvedContacts.filter((contact) => contact.email && contact.emailStatus === "VERIFIED");
  await mark(
    "resolver",
    "complete",
    `${verifiedContacts.length} verified emails, ${resolvedContacts.length - verifiedContacts.length} unresolved contacts`,
  );

  const drafts = verifiedContacts.map((contact) => makeDraft(contact, seedDomain));

  if (send && !approveSend) {
    await mark("brevo", "blocked", "Send requested but approveSend was not true");
  } else {
    await mark(
      "brevo",
      send ? "running" : "paused",
      send ? "Sending approved emails through Brevo" : "Safety checkpoint reached before sending",
    );
  }

  const sendResults = [];
  if (send && approveSend) {
    for (const draft of drafts) {
      const result = await sendBrevoEmail(draft, {
        apiKey: config.brevoKey,
        senderEmail: config.senderEmail,
        senderName: config.senderName,
        recipientOverride,
      });
      sendResults.push({
        to: recipientOverride || draft.to,
        messageId: result?.messageId || result?.messageIds?.[0] || "sent",
      });
    }
    await mark("brevo", "complete", `${sendResults.length} emails sent`);
  } else {
    await mark("brevo", "waiting", `${drafts.length} emails drafted and ready for approval`);
  }

  return {
    runId,
    mode: "real",
    seedDomain,
    sendRequested: Boolean(send),
    safetyCheckpoint: !(send && approveSend),
    senderEmail: config.senderEmail,
    summary: {
      companies: companies.length,
      contacts: contacts.length,
      verifiedEmails: verifiedContacts.length,
      riskyEmails: resolvedContacts.length - verifiedContacts.length,
      readyToSend: drafts.length,
      sent: sendResults.length,
    },
    companies,
    contacts: resolvedContacts,
    drafts,
    sendResults,
    timeline,
  };
}

/**
 * @param {{ domain: string, mode?: "mock" | "real", send?: boolean, approveSend?: boolean, delay?: number, companyLimit?: number, contactLimit?: number, recipientOverride?: string, useApollo?: boolean }} options
 */
export async function runPipeline({ mode = "mock", ...options }) {
  if (mode === "real") {
    return runRealPipeline(options);
  }

  return runMockPipeline(options);
}
