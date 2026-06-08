const APOLLO_BASE_URL = "https://api.apollo.io/api/v1";
const PROSPEO_BASE_URL = "https://api.prospeo.io";
const BREVO_BASE_URL = "https://api.brevo.com/v3";

const compact = (items) => items.filter(Boolean);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const toText = async (response) => {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

export function getRuntimeConfig() {
  return {
    apolloKey: process.env.APOLLO_API_KEY || "",
    prospeoKey: process.env.PROSPEO_API_KEY || "",
    brevoKey: process.env.BREVO_API_KEY || "",
    senderEmail: process.env.BREVO_SENDER_EMAIL || "bhavyatomar2711@gmail.com",
    senderName: process.env.BREVO_SENDER_NAME || "Bhavya Tomar",
    defaultRecipient: process.env.TEST_RECIPIENT_EMAIL || "",
  };
}

export function missingRealConfig(config = getRuntimeConfig()) {
  return compact([
    !config.prospeoKey && "PROSPEO_API_KEY",
    !config.brevoKey && "BREVO_API_KEY",
    !config.senderEmail && "BREVO_SENDER_EMAIL",
  ]);
}

/**
 * POST JSON with automatic retry on 429 (rate limit) and 5xx errors.
 * Prospeo free tier rate-limits aggressively, so we back off and retry
 * instead of dropping contacts. Respects the Retry-After header when present.
 */
async function postJson(url, { headers, body, retries = 3, backoffMs = 1500 }) {
  let attempt = 0;

  for (;;) {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    });
    const data = await toText(response);

    // Prospeo signals rate limits as HTTP 429 OR as a 200 body with
    // error_code "Rate limit exceeded". Treat both the same way.
    const rateLimited =
      response.status === 429 ||
      (typeof data === "object" && data?.error && /rate limit/i.test(data.error_code || ""));
    const retriable = rateLimited || response.status >= 500;

    if (retriable && attempt < retries) {
      const retryAfter = Number(response.headers.get("retry-after"));
      const wait = retryAfter ? retryAfter * 1000 : backoffMs * Math.pow(2, attempt);
      await sleep(wait);
      attempt += 1;
      continue;
    }

    if (!response.ok) {
      const detail =
        typeof data === "object" && data
          ? data.error_code || data.message || data.error || JSON.stringify(data)
          : String(data);
      throw new Error(`${response.status} ${response.statusText}: ${detail}`);
    }

    if (typeof data === "object" && data?.error) {
      throw new Error(data.error_code || data.message || "API returned an error");
    }

    return data;
  }
}

const firstDomain = (organization) =>
  organization?.primary_domain ||
  organization?.domain ||
  organization?.website_url?.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];

const companyFromApollo = (organization, index) => ({
  id: organization?.id || organization?.organization_id || `apollo_${index + 1}`,
  name: organization?.name || firstDomain(organization) || `Company ${index + 1}`,
  domain: firstDomain(organization) || "",
  market: organization?.industry || organization?.industries?.[0] || "Target account",
  employeeRange:
    organization?.estimated_num_employees || organization?.organization_num_employees
      ? `${organization.estimated_num_employees || organization.organization_num_employees} employees`
      : "Unknown size",
  similarityScore: Math.max(60, 94 - index * 5),
  source: "Apollo.io organization search",
  linkedinUrl: organization?.linkedin_url || "",
});

const companyFromProspeo = (company, index, source = "Prospeo company search") => ({
  id: company?.company_id || company?.id || `prospeo_company_${index + 1}`,
  name: company?.name || company?.domain || `Company ${index + 1}`,
  domain:
    company?.domain ||
    company?.website?.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] ||
    "",
  market: company?.industry || company?.description_ai || "Target account",
  employeeRange: company?.employee_range || (company?.employee_count ? `${company.employee_count} employees` : "Unknown size"),
  similarityScore: Math.max(60, 92 - index * 5),
  source,
  linkedinUrl: company?.linkedin_url || "",
});

export async function findApolloLookalikes(seedDomain, { limit = 6, apiKey } = {}) {
  if (!apiKey) {
    throw new Error("APOLLO_API_KEY is missing");
  }

  const seedResponse = await postJson(`${APOLLO_BASE_URL}/mixed_companies/search`, {
    headers: { "X-Api-Key": apiKey },
    body: {
      q_organization_domains_list: [seedDomain],
      page: 1,
      per_page: 1,
    },
  });

  const seedOrganization = seedResponse?.organizations?.[0] || seedResponse?.accounts?.[0];
  const industry = seedOrganization?.industry || seedOrganization?.industries?.[0];
  const employeeCount = seedOrganization?.estimated_num_employees;

  const searchBody = {
    page: 1,
    per_page: limit + 3,
    ...(industry ? { q_organization_keyword_tags: [industry] } : {}),
    ...(employeeCount
      ? {
          organization_num_employees_ranges: [
            `${Math.max(1, Math.floor(employeeCount * 0.35))},${Math.max(10, Math.ceil(employeeCount * 2.2))}`,
          ],
        }
      : {}),
  };

  const response = await postJson(`${APOLLO_BASE_URL}/mixed_companies/search`, {
    headers: { "X-Api-Key": apiKey },
    body: searchBody,
  });

  const organizations = response?.organizations || response?.accounts || [];
  const companies = organizations
    .map(companyFromApollo)
    .filter((company) => company.domain && company.domain !== seedDomain)
    .slice(0, limit);

  if (!companies.length && seedOrganization) {
    return [companyFromApollo(seedOrganization, 0)];
  }

  return companies;
}

export async function findProspeoLookalikes(seedDomain, { limit = 6, apiKey } = {}) {
  if (!apiKey) {
    throw new Error("PROSPEO_API_KEY is missing");
  }

  const seedFallback = (reason) => [
    {
      id: `seed_${seedDomain}`,
      name: seedDomain,
      domain: seedDomain,
      market: "Seed account fallback",
      employeeRange: "Unknown size",
      similarityScore: 70,
      source: reason,
    },
  ];

  // Step 1 — enrich the seed to learn its firmographics (industry, NAICS, size).
  let seedCompany = null;
  try {
    const enrichResponse = await postJson(`${PROSPEO_BASE_URL}/enrich-company`, {
      headers: { "X-KEY": apiKey },
      body: { data: { company_website: seedDomain } },
    });
    seedCompany = enrichResponse?.response?.company || enrichResponse?.company || enrichResponse?.response;
  } catch (error) {
    return seedFallback(`Seed enrichment failed (${error instanceof Error ? error.message : "error"})`);
  }

  if (!seedCompany) {
    return seedFallback("Prospeo returned no firmographics for the seed domain");
  }

  const naics = compact(seedCompany.naics_codes || []).slice(0, 3);
  const industry = seedCompany.industry;
  const headcount = seedCompany.employee_range;

  // Step 2 — search most-specific → least-specific. NAICS + size separates,
  // e.g. design *software* from broad "Design Services" architecture firms.
  const headcountFilter = headcount ? { company_headcount_range: { include: [headcount] } } : {};
  const candidateFilters = compact([
    naics.length && { company_naics: { include: naics }, ...headcountFilter },
    naics.length && { company_naics: { include: naics } },
    industry && { company_industry: { include: [industry] }, ...headcountFilter },
    industry && { company_industry: { include: [industry] } },
  ]);

  let companies = [];
  for (const filters of candidateFilters) {
    try {
      const searchResponse = await postJson(`${PROSPEO_BASE_URL}/search-company`, {
        headers: { "X-KEY": apiKey },
        body: { page: 1, filters },
      });

      companies = (searchResponse?.results || [])
        .map((result, index) => companyFromProspeo(result.company || result, index))
        .filter((company) => company.domain && company.domain !== seedDomain)
        .slice(0, limit);

      if (companies.length) {
        break;
      }
    } catch {
      companies = [];
    }
  }

  if (companies.length) {
    return companies;
  }

  return seedFallback("No lookalikes matched; falling back to the seed domain");
}

const SENIOR_TITLE = /(founder|owner|chief|ceo|cto|coo|cro|cmo|cfo|cpo|president|vp|vice president|head of|director)/i;

// Rank by seniority so we spend reveal credits on the best decision-makers first.
const seniorityRank = (contact) => {
  const t = (contact.title || "").toLowerCase();
  if (/(founder|owner|ceo|chief executive)/.test(t)) return 5;
  if (/(chief|^c[a-z]o\b|cxo)/.test(t)) return 4;
  if (/(president|vp|vice president)/.test(t)) return 3;
  if (/head of/.test(t)) return 2;
  if (/director/.test(t)) return 1;
  return 0;
};

export async function searchProspeoPeople(domains, { limit = 8, apiKey } = {}) {
  if (!apiKey) {
    throw new Error("PROSPEO_API_KEY is missing");
  }

  // Ask Prospeo for decision-makers directly (server-side seniority filter)
  // so the 25-result page isn't wasted on junior staff at large companies.
  const baseFilters = {
    company: { websites: { include: domains.slice(0, 25) } },
  };

  let response;
  try {
    response = await postJson(`${PROSPEO_BASE_URL}/search-person`, {
      headers: { "X-KEY": apiKey },
      body: {
        page: 1,
        filters: {
          ...baseFilters,
          person_seniority: {
            include: ["Founder/Owner", "C-Suite", "Vice President", "Head", "Director"],
          },
        },
      },
    });
  } catch {
    // If the seniority filter yields nothing/errors, fall back to an unfiltered
    // search and rank client-side.
    response = await postJson(`${PROSPEO_BASE_URL}/search-person`, {
      headers: { "X-KEY": apiKey },
      body: { page: 1, filters: baseFilters },
    });
  }

  return (response?.results || [])
    .map((result, index) => {
      const person = result.person || result;
      const company = result.company || {};
      const domain =
        company.domain ||
        company.website?.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] ||
        domains[index % domains.length];
      // search-person returns the email already verified but masked
      // (e.g. "j*****@figma.com"); enrich-person later reveals the full address.
      const emailInfo = person.email || {};

      return {
        id: person.person_id || person.id || `prospeo_${index + 1}`,
        companyId: company.company_id || domain,
        companyName: company.name || domain,
        companyDomain: domain,
        fullName: person.full_name || compact([person.first_name, person.last_name]).join(" ") || "Unknown contact",
        firstName: person.first_name || "",
        lastName: person.last_name || "",
        title: person.current_job_title || person.title || "Decision maker",
        linkedinUrl: person.linkedin_url || "",
        emailMasked: emailInfo.email || "",
        searchEmailStatus: emailInfo.status || "UNKNOWN",
        source: "Prospeo person search",
      };
    })
    .filter((contact) => SENIOR_TITLE.test(contact.title))
    .sort((a, b) => {
      // Senior + already-verified email first.
      const verifiedA = a.searchEmailStatus === "VERIFIED" ? 1 : 0;
      const verifiedB = b.searchEmailStatus === "VERIFIED" ? 1 : 0;
      if (verifiedB !== verifiedA) return verifiedB - verifiedA;
      return seniorityRank(b) - seniorityRank(a);
    })
    .slice(0, limit);
}

export async function enrichProspeoContacts(contacts, { apiKey, onlyVerified = true, pacingMs = 350 } = {}) {
  if (!apiKey) {
    throw new Error("PROSPEO_API_KEY is missing");
  }

  const enriched = [];

  for (const [index, contact] of contacts.entries()) {
    // Conserve credits: only spend a reveal credit when the search step already
    // confirmed a deliverable email exists for this person.
    if (onlyVerified && contact.searchEmailStatus && contact.searchEmailStatus !== "VERIFIED") {
      enriched.push({
        ...contact,
        email: "",
        emailStatus: contact.searchEmailStatus,
        confidence: 0,
        resolver: "Skipped enrich (no verified email in search)",
      });
      continue;
    }

    if (index > 0 && pacingMs) {
      await sleep(pacingMs);
    }

    try {
      const response = await postJson(`${PROSPEO_BASE_URL}/enrich-person`, {
        headers: { "X-KEY": apiKey },
        body: {
          only_verified_email: onlyVerified,
          enrich_mobile: false,
          data: {
            ...(contact.id ? { person_id: contact.id } : {}),
            ...(contact.linkedinUrl ? { linkedin_url: contact.linkedinUrl } : {}),
            ...(contact.fullName ? { full_name: contact.fullName } : {}),
            company_name: contact.companyName,
            company_website: contact.companyDomain,
          },
        },
      });

      const person = response?.person || {};
      const email = person?.email || {};
      enriched.push({
        ...contact,
        fullName: person.full_name || contact.fullName,
        title: person.current_job_title || contact.title,
        linkedinUrl: person.linkedin_url || contact.linkedinUrl,
        email: email.email || "",
        emailStatus: email.status || "unavailable",
        confidence: email.status === "VERIFIED" ? 96 : email.email ? 78 : 0,
        resolver: "Prospeo enrich-person",
      });
    } catch (error) {
      enriched.push({
        ...contact,
        email: "",
        emailStatus: "failed",
        confidence: 0,
        resolver: "Prospeo enrich-person",
        error: error instanceof Error ? error.message : "Enrichment failed",
      });
    }
  }

  return enriched;
}

export async function sendBrevoEmail(draft, { apiKey, senderEmail, senderName, recipientOverride } = {}) {
  if (!apiKey) {
    throw new Error("BREVO_API_KEY is missing");
  }
  if (!senderEmail) {
    throw new Error("BREVO_SENDER_EMAIL is missing");
  }

  const recipientEmail = recipientOverride || draft.to;

  return postJson(`${BREVO_BASE_URL}/smtp/email`, {
    headers: { "api-key": apiKey },
    body: {
      sender: {
        email: senderEmail,
        name: senderName || "Bhavya Tomar",
      },
      replyTo: {
        email: senderEmail,
        name: senderName || "Bhavya Tomar",
      },
      to: [
        {
          email: recipientEmail,
          name: draft.recipientName || draft.to,
        },
      ],
      subject: draft.subject,
      textContent: draft.body,
      htmlContent: `<html><body>${draft.body
        .split("\n")
        .map((line) => `<p>${line || "&nbsp;"}</p>`)
        .join("")}</body></html>`,
      tags: ["subspace-assignment", "outreach-pipeline"],
    },
  });
}
