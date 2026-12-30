// JobTrace - Background Service Worker
// Watches tab navigation and updates the toolbar badge (!) when viewing an already-applied job

function isCandidatePortalUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  return /\/(?:userHome|candidateHome|myTasks|myApplications|login|dashboard)\b/i.test(rawUrl);
}

function extractJobId(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const url = rawUrl.trim();
  if (url === "#" || url === "" || url.toLowerCase() === "n/a") return null;
  if (isCandidatePortalUrl(url)) return null;

  // 1. Standard Requisition prefixes (JR102948, REQ-84920, R-12345, R102948)
  const reqMatch = url.match(/(?:_|\/|-|\b)(JR\d{4,}|REQ-?\d{4,}|R-?\d{4,})(?:[/?#&_\s-]|$)/i);
  if (reqMatch) return reqMatch[1].toUpperCase();

  // 2. Query parameters used across all major ATS platforms:
  // Greenhouse (gh_jid), Indeed (jk), LinkedIn (currentJobId), Taleo (job, reqId), Oracle (reqId, postingId), etc.
  try {
    const parsed = new URL(url.startsWith("http") ? url : "https://" + url);
    const qParams = [
      "gh_jid", "jk", "jobid", "job_id", "jobopeningid", "job_opening_id",
      "postingid", "posting_id", "reqid", "req_id", "requisitionid", "requisition_id",
      "currentjobid", "job", "id"
    ];
    for (const [k, v] of parsed.searchParams.entries()) {
      if (qParams.includes(k.toLowerCase()) && v && v.length >= 3) {
        return v.toUpperCase();
      }
    }
  } catch (e) {}

  // 3. UUIDs in path (Lever, Ashby, SmartRecruiters: /jobs/uuid, /company/uuid, etc.)
  const uuidMatch = url.match(/\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(?:[/?#]|$)/i);
  if (uuidMatch) return uuidMatch[1].toUpperCase();

  // 4. LinkedIn view (/jobs/view/123456789)
  const liMatch = url.match(/\/jobs\/view\/(\d{6,})/i);
  if (liMatch) return liMatch[1];

  // 5. Workday job posting slug (must be in /job/ or /details/, or match specific requisition pattern)
  const wdPostingMatch = url.match(/\/(?:job|details|posting)\/[^?#]*_([A-Za-z0-9]{5,})(?:[/?#]|$)/i) ||
    url.match(/_(JR\d{4,}|REQ-?\d{4,}|R-?\d{4,}|\d{5,})(?:[/?#]|$)/i);
  if (wdPostingMatch) {
    const candidateId = wdPostingMatch[1].toUpperCase();
    if (!/^(CAREERS?|JOBS?|PORTAL|SEARCH|HOME|WELCOME|CANDIDATES?|APPLY|EXTERNAL|INTERNAL|TEAM|TASKS?)$/i.test(candidateId)) {
      return candidateId;
    }
  }

  // 6. Workable (/j/9A8B7C6D5E)
  const workableMatch = url.match(/\/j\/([A-Za-z0-9]{8,})(?:[/?#]|$)/i);
  if (workableMatch) return workableMatch[1].toUpperCase();

  // 7. Generic /jobs/12345, /apply/12345, /careers/12345, /posting/12345 (Greenhouse, BambooHR, iCIMS, SmartRecruiters)
  const pathIdMatch = url.match(/\/(?:jobs|apply|careers|posting|job)\/(\d{3,})(?:[/?#]|$)/i);
  if (pathIdMatch) return pathIdMatch[1];

  // 8. SmartRecruiters numeric ID in slug (e.g. /743999999999-role-title)
  const srMatch = url.match(/\/(\d{10,})(?:-[a-z0-9-]+)?(?:[/?#]|$)/i);
  if (srMatch) return srMatch[1];

  return null;
}

function normalizeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  try {
    const u = new URL(rawUrl);
    if (!u.protocol.startsWith("http")) return "";
    const trackingParams = [
      "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
      "ref", "referrer", "trackingid", "trk", "source", "gh_src", "lever-source",
      "fbclid", "gclid", "msclkid"
    ];
    for (const p of trackingParams) {
      u.searchParams.delete(p);
    }
    const search = u.searchParams.toString();
    const pathname = u.pathname.replace(/\/+$/, "");
    return `${u.hostname.replace(/^www\./, "")}${pathname}${search ? "?" + search : ""}`.toLowerCase();
  } catch (e) {
    return rawUrl.trim().toLowerCase();
  }
}

const MAX_DUPLICATE_DAYS = 90;

function getDaysBetween(dateStr1, dateStr2) {
  if (!dateStr1 || !dateStr2) return null;
  const clean1 = String(dateStr1).split("T")[0];
  const clean2 = String(dateStr2).split("T")[0];
  const d1 = new Date(clean1).getTime();
  const d2 = new Date(clean2).getTime();
  if (isNaN(d1) || isNaN(d2)) return null;
  return Math.abs(Math.round((d1 - d2) / (1000 * 60 * 60 * 24)));
}

function hasConflictingRoleTerm(role1, role2) {
  if (!role1 || !role2) return false;
  const r1 = String(role1).toLowerCase();
  const r2 = String(role2).toLowerCase();

  const years1 = new Set(r1.match(/\b20\d{2}\b/g) || []);
  const years2 = new Set(r2.match(/\b20\d{2}\b/g) || []);
  if (years1.size > 0 && years2.size > 0) {
    let sharedYear = false;
    for (const y of years1) {
      if (years2.has(y)) { sharedYear = true; break; }
    }
    if (!sharedYear) return true;
  }

  const seasonRe = /\b(winter|spring|summer|fall|autumn|jan(?:uary)?|may|sept(?:ember)?)\b/g;
  const s1 = new Set((r1.match(seasonRe) || []).map((t) => (t === "autumn" ? "fall" : t.slice(0, 3))));
  const s2 = new Set((r2.match(seasonRe) || []).map((t) => (t === "autumn" ? "fall" : t.slice(0, 3))));
  if (s1.size > 0 && s2.size > 0) {
    let sharedSeason = false;
    for (const s of s1) {
      if (s2.has(s)) { sharedSeason = true; break; }
    }
    if (!sharedSeason) return true;
  }

  return false;
}

function getLocalDateString(d = new Date()) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function findMatchingApplication(url, applications, tabTitle = "") {
  if (!url || !Array.isArray(applications) || applications.length === 0) return null;
  const targetNorm = normalizeUrl(url);
  const targetId = extractJobId(url);
  const cleanTitle = tabTitle ? tabTitle.toLowerCase().replace(/[^a-z0-9]/g, "") : "";
  const cleanTargetUrl = targetNorm.replace(/[^a-z0-9]/g, "");
  const today = getLocalDateString();

  for (const app of applications) {
    // 1. Direct normalized URL match
    if (app.url && targetNorm) {
      const appNorm = normalizeUrl(app.url);
      if (appNorm && appNorm === targetNorm) return app;
    }

    // 2. Job ID match from explicit field, custom fields, or URL
    const appId = (
      app.jobId ||
      app.custom_fields?.jobId ||
      app.custom_fields?.job_id ||
      app.custom_fields?.requisition_id ||
      app.customFields?.jobId ||
      app.customFields?.job_id ||
      app.customFields?.requisition_id ||
      extractJobId(app.url) ||
      ""
    ).trim().toUpperCase();

    if (targetId && appId && targetId === appId) {
      if (/^\d+$/.test(targetId)) {
        // Pure-digit IDs need company or role affinity to avoid cross-site collisions
        const compClean = (app.company || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        const roleClean = (app.role || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        const hasAffinity =
          (compClean.length >= 3 && (cleanTitle.includes(compClean) || cleanTargetUrl.includes(compClean))) ||
          (roleClean.length >= 5 && cleanTitle.includes(roleClean));
        if (hasAffinity) return app;
      } else {
        return app;
      }
    }

    // 3. Fallback when URL was toggled OFF: Match by Tab Title containing Company & Role
    // Skip when app has a URL, distinct Job IDs, older than MAX_DUPLICATE_DAYS, or conflicting term/year
    if (cleanTitle && app.company && app.role) {
      if (app.url && app.url !== "#") continue;
      if (targetId && appId && targetId !== appId) continue;
      const appDate = app.applied_date || app.appliedDate;
      if (appDate) {
        const diffDays = getDaysBetween(today, appDate);
        if (diffDays !== null && diffDays > MAX_DUPLICATE_DAYS) continue;
      }
      if (hasConflictingRoleTerm(tabTitle, app.role)) continue;

      const compClean = app.company.toLowerCase().replace(/[^a-z0-9]/g, "");
      const roleClean = app.role.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (compClean.length >= 3 && roleClean.length >= 6) {
        if (cleanTitle.includes(compClean) && cleanTitle.includes(roleClean)) {
          return app;
        }
      }
    }
  }
  return null;
}

let cachedAppsMemory = null;

async function getCachedApplications() {
  if (Array.isArray(cachedAppsMemory)) return cachedAppsMemory;
  const { cachedApplications } = await chrome.storage.local.get(["cachedApplications"]);
  cachedAppsMemory = Array.isArray(cachedApplications) ? cachedApplications : [];
  return cachedAppsMemory;
}

async function checkTab(tabId, url, tabTitle = "") {
  if (!tabId || typeof tabId !== "number" || !url || url.startsWith("chrome://") || url.startsWith("chrome-extension://") || url.startsWith("edge://") || url.startsWith("about:") || url.includes("jobtrace") || isCandidatePortalUrl(url)) {
    try {
      chrome.action.setBadgeText({ tabId, text: "" });
      chrome.action.setTitle({ tabId, title: "JobTrace" });
    } catch (e) {}
    return;
  }

  try {
    const cachedApplications = await getCachedApplications();
    const match = findMatchingApplication(url, cachedApplications, tabTitle);

    if (match) {
      await chrome.action.setBadgeText({ tabId, text: "!" });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#f59e0b" });
      const comp = match.company || "Company";
      const role = match.role ? ` (${match.role})` : "";
      const date = match.applied_date || match.appliedDate || "";
      const dateStr = date ? ` on ${date}` : "";
      await chrome.action.setTitle({ tabId, title: `⚠️ JobTrace: Already applied to ${comp}${role}${dateStr}` });
    } else {
      await chrome.action.setBadgeText({ tabId, text: "" });
      await chrome.action.setTitle({ tabId, title: "JobTrace" });
    }
  } catch (err) {
    // Tab was closed or navigated away before badge could be set; ignore safely
  }
}

// Check when tab navigates or finishes loading
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" || changeInfo.url) {
    checkTab(tabId, tab?.url || changeInfo.url, tab?.title || "").catch(() => {});
  }
});

// Check when switching active tab
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    if (tab?.url) checkTab(tab.id, tab.url, tab.title || "").catch(() => {});
  } catch (e) {}
});

// Re-check active tab immediately when extension is installed or reloaded so stale badges clear
chrome.runtime.onInstalled.addListener(() => {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]?.id && tabs[0]?.url) {
      checkTab(tabs[0].id, tabs[0].url, tabs[0].title || "").catch(() => {});
    }
  });
});

// Update active tab badge when applications cache changes
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.cachedApplications) {
    cachedAppsMemory = Array.isArray(changes.cachedApplications.newValue)
      ? changes.cachedApplications.newValue
      : [];
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]?.id && tabs[0]?.url) {
        checkTab(tabs[0].id, tabs[0].url, tabs[0].title || "").catch(() => {});
      }
    });
  }
});
