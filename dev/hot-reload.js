// Hot reload for developing this mod in Zen.
//
// Paste this file into Zen's Browser Console (Cmd+Shift+J) once per session.
// Every half second it:
//   - reloads src/userChrome.css if it changed
//   - re-reads src/preferences.json if it changed, creating any missing
//     settings in about:config with their defaults
//   - passes the current settings to the CSS, the way Zen does for installed mods
//
// Paste it again to restart. Run `__zenHaloDev.stop()` to remove everything
// (settings it created stay in about:config).
// Turn off the store copy of Container Halo first, so the two don't stack.

(() => {
  // The repo's location inside your home folder.
  const REPO = ["Documents", "Code", "zen-container-highlighter"];
  // Zen's id for the mod's hidden element: "theme-" + store name with dashes.
  const MOD_ELEMENT_ID = "theme-Container-Halo";

  const win = Services.wm.getMostRecentWindow("navigator:browser");
  const sss = Cc["@mozilla.org/content/style-sheet-service;1"].getService(
    Ci.nsIStyleSheetService
  );
  const log = message => console.log(`[zen-halo] ${message}`);

  function repoFile(name) {
    const file = Services.dirsvc.get("Home", Ci.nsIFile);
    for (const part of [...REPO, "src", name]) file.append(part);
    return file;
  }
  const cssFile = repoFile("userChrome.css");
  const prefsFile = repoFile("preferences.json");

  win.__zenHaloDev?.stop();

  // ---- Change detection ----

  const lastSeen = {};

  async function hasChanged(file) {
    if (!(await IOUtils.exists(file.path))) return false;
    const { lastModified } = await IOUtils.stat(file.path);
    if (lastSeen[file.path] === lastModified) return false;
    lastSeen[file.path] = lastModified;
    return true;
  }

  // ---- Stylesheet ----

  let sheet = null;

  function unloadCss() {
    if (sheet && sss.sheetRegistered(sheet, sss.USER_SHEET)) {
      sss.unregisterSheet(sheet, sss.USER_SHEET);
    }
    sheet = null;
  }

  function loadCss() {
    unloadCss();
    // The query string stops Firefox reusing a cached copy.
    sheet = Services.io.newURI(`${Services.io.newFileURI(cssFile).spec}?v=${Date.now()}`);
    sss.loadAndRegisterSheet(sheet, sss.USER_SHEET);
  }

  // ---- Settings ----
  // Zen passes settings to CSS like this: text settings become CSS variables on
  // the root, dropdowns become attributes on a hidden element, and checkboxes
  // need nothing because CSS reads them with @media -moz-pref().

  let prefs = [];
  const dashed = property => property.replaceAll(".", "-");
  const browserDocs = () =>
    [...Services.wm.getEnumerator("navigator:browser")].map(w => w.document);

  async function loadPrefs() {
    const os = win.gZenOperatingSystemCommonUtils?.currentOperatingSystem;
    const list = await IOUtils.readJSON(prefsFile.path);
    clearPrefs();
    prefs = list.filter(pref => !pref.disabledOn?.includes(os));

    for (const { type, property, defaultValue } of prefs) {
      const exists = Services.prefs.getPrefType(property) !== Services.prefs.PREF_INVALID;
      if (exists || defaultValue === undefined) continue;
      if (type === "checkbox") {
        Services.prefs.setBoolPref(property, Boolean(defaultValue));
      } else {
        Services.prefs.setStringPref(property, String(defaultValue));
      }
      log(`created ${property} = ${defaultValue}`);
    }
  }

  function applyPrefs() {
    for (const doc of browserDocs()) {
      for (const { type, property } of prefs) {
        if (type !== "string" && type !== "dropdown") continue;
        const value = Services.prefs.getStringPref(property, "");
        const name = dashed(property);

        if (type === "string") {
          const style = doc.documentElement.style;
          if (value) style.setProperty(`--${name}`, value);
          else style.removeProperty(`--${name}`);
        } else {
          const element = modElement(doc);
          if (value) element.setAttribute(name, value);
          else element.removeAttribute(name);
        }
      }
    }
  }

  function modElement(doc) {
    let element = doc.getElementById(MOD_ELEMENT_ID);
    if (!element) {
      element = doc.createElement("div");
      element.id = MOD_ELEMENT_ID;
      element.style.display = "none";
      doc.body.appendChild(element);
    }
    return element;
  }

  function clearPrefs() {
    for (const doc of browserDocs()) {
      for (const { type, property } of prefs) {
        if (type === "string") {
          doc.documentElement.style.removeProperty(`--${dashed(property)}`);
        }
      }
      doc.getElementById(MOD_ELEMENT_ID)?.remove();
    }
  }

  // ---- Main loop ----

  async function tick() {
    try {
      if (await hasChanged(cssFile)) {
        loadCss();
        log("CSS reloaded");
      }
      if (await hasChanged(prefsFile)) {
        await loadPrefs();
        log(`${prefs.length} settings loaded`);
      }
      applyPrefs();
    } catch (e) {
      // Usually a typo in preferences.json; the last good settings stay.
      console.error("[zen-halo]", e);
    }
  }

  const timer = win.setInterval(tick, 500);
  tick();

  win.__zenHaloDev = {
    stop() {
      win.clearInterval(timer);
      unloadCss();
      clearPrefs();
      delete win.__zenHaloDev;
      log("stopped");
    },
  };
})();
