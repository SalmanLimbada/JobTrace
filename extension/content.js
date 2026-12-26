// Content script for JobTrace web app
// Automatically syncs tracked columns and settings from the web dashboard into Chrome extension storage

(function () {
  function isJobTracePage() {
    const host = window.location.hostname.toLowerCase();
    if (host === "job-trace-web.vercel.app") return true;
    return /jobtrace/i.test(document.title || "");
  }

  function syncSettings() {
    try {
      if (!isJobTracePage()) return;

      const ext = localStorage.getItem("jobtrace_extension_settings");
      const stdCols = localStorage.getItem("jobtrace_standard_columns");
      const customFields = localStorage.getItem("jobtrace_custom_fields_v2");
      const cachedAppsRaw = localStorage.getItem("jobtrace_cached_applications");
      const cyclesRaw = localStorage.getItem("jobtrace_cycles_v1");
      const activeCycleRaw = localStorage.getItem("jobtrace_active_cycle_v1");
      const statusesRaw = localStorage.getItem("jobtrace_statuses_v1");

      let auth = null;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("sb-") && key.endsWith("-auth-token")) {
          auth = localStorage.getItem(key);
          break;
        }
      }
      if (!auth) auth = localStorage.getItem("sb-gphwulqaetaxxmzfurlr-auth-token");

      let uid = null;
      let token = null;
      if (auth) {
        try {
          const parsed = JSON.parse(auth);
          uid = parsed?.user?.id || parsed?.id || null;
          token = parsed?.access_token || null;
        } catch (e) {}
      }

      const payload = {};
      if (window.location.hostname === "job-trace-web.vercel.app") {
        payload.appOrigin = window.location.origin;
      }
      if (stdCols) {
        try { payload.standardColumns = JSON.parse(stdCols); } catch (e) {}
      }
      if (customFields) {
        try { payload.customFields = JSON.parse(customFields); } catch (e) {}
      }
      if (cyclesRaw) {
        try {
          const parsedCycles = JSON.parse(cyclesRaw);
          if (Array.isArray(parsedCycles)) payload.cycles = parsedCycles;
        } catch (e) {}
      }
      if (statusesRaw) {
        try {
          const parsedStatuses = JSON.parse(statusesRaw);
          if (Array.isArray(parsedStatuses) && parsedStatuses.length > 0) {
            payload.statuses = parsedStatuses;
          }
        } catch (e) {}
      }
      if (activeCycleRaw) {
        payload.activeCycle = activeCycleRaw;
      }
      if (cachedAppsRaw) {
        try {
          const parsedApps = JSON.parse(cachedAppsRaw);
          if (Array.isArray(parsedApps)) {
            payload.cachedApplications = parsedApps;
          }
        } catch (e) {}
      }
      if (uid) payload.userId = uid;
      if (token) payload.authToken = token;

      if (typeof chrome !== "undefined" && chrome?.storage?.local) {
        if (!uid && !token) {
          chrome.storage.local.remove(["authToken", "userId"]);
        }
        chrome.storage.local.get(["extensionSettings"], (stored) => {
          const extStored = stored?.extensionSettings;
          let webSettings = null;
          if (ext) {
            try { webSettings = JSON.parse(ext); } catch (e) {}
          }

          if (webSettings && extStored) {
            const webTime = typeof webSettings.updatedAt === "number" ? webSettings.updatedAt : 0;
            const extTime = typeof extStored.updatedAt === "number" ? extStored.updatedAt : 0;

            if (webTime > extTime) {
              // Web app setting is newer -> update extension storage
              payload.extensionSettings = webSettings;
            } else if (extTime > webTime) {
              // Extension setting is newer -> update web localStorage & notify React state
              try {
                localStorage.setItem("jobtrace_extension_settings", JSON.stringify(extStored));
                window.dispatchEvent(new CustomEvent("jobtrace_extension_settings_sync", { detail: extStored }));
              } catch (e) {}
            }
          } else if (webSettings && !extStored) {
            payload.extensionSettings = webSettings;
          } else if (extStored && !webSettings) {
            try {
              localStorage.setItem("jobtrace_extension_settings", JSON.stringify(extStored));
              window.dispatchEvent(new CustomEvent("jobtrace_extension_settings_sync", { detail: extStored }));
            } catch (e) {}
          }

          if (Object.keys(payload).length > 0) {
            chrome.storage.local.set(payload);
          }
        });
      }
    } catch (e) {}
  }

  // Initial sync when opening or refreshing dashboard
  syncSettings();

  // Listen for storage events and app events
  window.addEventListener("storage", syncSettings);
  window.addEventListener("jobtrace_settings_updated", syncSettings);

  // Listen for newly added applications from the extension popup
  if (typeof chrome !== "undefined" && chrome?.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === "JOBTRACE_APPLICATION_ADDED" && msg.payload) {
        try {
          window.dispatchEvent(new CustomEvent("jobtrace_application_added", { detail: msg.payload }));
        } catch (e) {}
      }
    });
  }
})();
