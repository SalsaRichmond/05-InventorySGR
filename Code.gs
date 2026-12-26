/**
 * PROJECT: Tradici\u00f3n Performer Inventory Web App
 * FILE: Code.gs
 * VERSION: v2.0.0
 * AUTHOR: Angel Alberto Rodriguez Serrano
 * ORGANIZATION: Salsa Guy Richmond, LLC / Tradici\u00f3n Dance Company
 * DATE: 2026-06-11
 * 
 * CHANGE LOG (BTG):
 * - VERSION 2.0.0: Converted to REST API backend for GitHub Pages hosted frontend. Added doPost and doGet API handlers.
 * - VERSION 1.2.4: Implemented getInitialLoadData for asynchronous loading to bypass compile-time scriptlet limits.
 * - VERSION 1.2.3: Synchronized versioning for line-length safety limit fix.
 * - VERSION 1.2.2: Synchronized versioning for base64 line length parsing fixes.
 * - VERSION 1.2.1: Synchronized versioning for iframe sandboxing crash fixes.
 * - VERSION 1.2.0: Added Administrator/Director inventory viewer, performer switcher, and assignment badges.
 * - VERSION 1.1.1: Converted non-ASCII characters to safe Unicode escapes to prevent clipboard encoding corruption.
 * - VERSION 1.1.0: Co-synchronized versioning with frontend layout selector and light theme visibility fixes.
 * - INITIAL RELEASE (v1.0.0): Created Apps Script backend logic for performer inventory verification.
 * - FEATURE (Code by Header): Programmed dynamic header search using low-cased indices mapping to avoid hardcoded column indexes.
 * - FEATURE: Added doGet(e) parameter handling for both raw email parameters and secure Base64-obfuscated performer IDs.
 * - FEATURE: Created getOrCreatePerformerNotesColumn helper to dynamically auto-create and format the "Performer notes" column if missing in the sheet.
 * - FEATURE: Built a Row Collision Shift Guard in updateItemStatusAndNotes that compares target row item IDs to verify alignment, falling back to a full-sheet scan to resolve correct row coordinates.
 * - FEATURE: Created sendPerformerInventoryEmails for bulk email dispatch of secure links and dynamic sheet menu triggers.
 */

// Authoritative Spreadsheet ID
const INVENTORY_SPREADSHEET_ID = "1IPZznR7kK-oCoThEHmACgMOW6KJfP8NSwzGKv3q-ITY";
const MASTER_SOURCE_SPREADSHEET_ID = "1u-kw9x5WJPO5NgvkH0-B8bNPWPLvVF28myNvbkc9pFk";


function isAdmin(email, pin) {
  if (pin) {
    const p = pin.toString().trim();
    if (p.charAt(0) === '3') return true;
    if (p.charAt(0) === '2') return false;
  }
  if (!email) return false;
  const cleanEmail = email.trim().toLowerCase();
  
  // Dynamic check in the Profiles sheet
  try {
    const ss = getMasterSourceSpreadsheet();
    const profilesSheet = ss.getSheetByName("Profiles") || ss.getSheetByName("Profile") || ss.getSheetByName("Sheet1") || ss.getSheetByName("Crosswalk");
    if (profilesSheet) {
      const values = profilesSheet.getDataRange().getValues();
      if (values.length > 1) {
        const headers = values[0].map(h => h.toString().toLowerCase().trim());
        const emailCol = headers.findIndex(h => h.includes("email") || h.includes("correo"));
        const pinCol = headers.findIndex(h => h.includes("pin") || h.includes("code") || h.includes("c\u00f3digo"));
        const roleCol = headers.findIndex(h => h.includes("role") || h.includes("title") || h.includes("puesto") || h.includes("t\u00edtulo"));
        if (emailCol !== -1) {
          for (let i = 1; i < values.length; i++) {
            const rowEmail = values[i][emailCol].toString().trim().toLowerCase();
            if (rowEmail === cleanEmail) {
              const rowPin = pinCol !== -1 ? values[i][pinCol].toString().trim() : "";
              const firstChar = rowPin ? rowPin.charAt(0) : "";
              if (firstChar === '3') {
                return true;
              }
              if (roleCol !== -1) {
                const role = values[i][roleCol].toString().trim().toLowerCase();
                if (role.includes("admin") || role.includes("director")) {
                  return true;
                }
              }
              break;
            }
          }
        }
      }
    }
  } catch (err) {
    Logger.log("Failed dynamic isAdmin check: " + err.toString());
  }
  
  return false;
}

/**
 * Serves the Web App API or redirects web users to GitHub Pages.
 */
function doGet(e) {
  let email = "";
  let action = "";
  
  if (e && e.parameter) {
    action = e.parameter.action ? e.parameter.action.trim() : "";
    if (e.parameter.email) {
      email = e.parameter.email.trim().toLowerCase();
    } else if (e.parameter.id) {
      try {
        let rawId = e.parameter.id.trim();
        // Normalize web-safe base64 characters back to standard base64
        let standardBase64 = rawId.replace(/-/g, '+').replace(/_/g, '/');
        // Re-append standard padding if missing
        while (standardBase64.length % 4 !== 0) {
          standardBase64 += '=';
        }
        const decodedBytes = Utilities.base64Decode(standardBase64);
        email = Utilities.newBlob(decodedBytes).getDataAsString().trim().toLowerCase();
      } catch (err) {
        Logger.log("Failed to decode base64 id parameter: " + err.toString());
      }
    }
  }

  // If this is a REST API call to retrieve the data payload
  if (action === "getInitialData") {
    const data = getInitialLoadData(email);
    return ContentService.createTextOutput(JSON.stringify(data))
      .setMimeType(ContentService.MimeType.JSON);
  }

  // If this is a REST API call to retrieve dropdown options
  if (action === "getDropdownOptions") {
    return ContentService.createTextOutput(JSON.stringify({
      success: true,
      dropdownOptions: getDropdownOptions()
    })).setMimeType(ContentService.MimeType.JSON);
  }

  // If this is an admin switcher API request to load another performer's profile
  if (action === "getPerformerInventoryForAdmin") {
    try {
      let selectedEmail = e.parameter.selectedEmail ? e.parameter.selectedEmail.trim().toLowerCase() : "";
      const data = getPerformerInventoryForAdmin(email, selectedEmail);
      return ContentService.createTextOutput(JSON.stringify(data))
        .setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({
        success: false,
        error: err.message || err.toString()
      })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  // Otherwise, redirect to the GitHub Pages hosted frontend
  const gitHubPagesUrl = "https://salsarichmond.github.io/05-InventorySGR/";
  let queryParams = "";
  if (e && e.queryString) {
    queryParams = "?" + e.queryString;
  }
  const redirectUrl = gitHubPagesUrl + queryParams;

  return HtmlService.createHtmlOutput(
    "<!DOCTYPE html><html><head><title>Redirecting...</title></head><body>" +
    "<div style='font-family: sans-serif; text-align: center; padding: 50px;'>" +
    "<h2>Redirecting to Tradici&oacute;n Inventory Portal...</h2>" +
    "<p>If you are not redirected automatically, <a href='" + redirectUrl + "' target='_top'>click here</a>.</p>" +
    "</div>" +
    "<script>window.top.location.href = '" + redirectUrl + "';</script>" +
    "</body></html>"
  ).setTitle("Redirecting...");
}

/**
 * Handles incoming JSON POST API requests from the GitHub Pages frontend.
 * Bypasses preflight options check by expecting a simple text/plain body.
 */
function doPost(e) {
  try {
    const postData = JSON.parse(e.postData.contents);
    if (postData.action === "login") {
      try {
        const authResult = validateCredentials(postData.email, postData.pin);
        const initialData = getInitialLoadData(postData.email);
        return ContentService.createTextOutput(JSON.stringify({
          success: true,
          user: authResult,
          initialData: initialData
        })).setMimeType(ContentService.MimeType.JSON);
      } catch (err) {
        return ContentService.createTextOutput(JSON.stringify({
          success: false,
          error: err.message || err.toString()
        })).setMimeType(ContentService.MimeType.JSON);
      }
    }
    if (postData.action === "updateStatus") {
      const result = updateItemStatusAndNotes(
        postData.rowIndex,
        postData.expectedId,
        postData.newStatus,
        postData.performerNotes,
        postData.actorEmail,
        postData.actorName
      );
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (postData.action === "sendDailyDigest") {
      const digestResult = sendDailyInventoryChangesDigest();
      return ContentService.createTextOutput(JSON.stringify({ success: true, result: digestResult }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (postData.action === "sendEmails") {
      const summary = sendPerformerInventoryEmails();
      return ContentService.createTextOutput(JSON.stringify({ success: true, summary: summary }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (postData.action === "uploadInventory") {
      const result = uploadInventory(postData.adminEmail, postData.items, postData.pin);
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (postData.action === "editItem") {
      const result = editItem(postData.adminEmail, postData.item || postData, postData.pin);
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (postData.action === "deleteItem") {
      const result = deleteItem(postData.adminEmail, postData.rowIndex, postData.expectedId || postData.id, postData.pin);
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (postData.action === "saveDropdownOptions") {
      const result = saveDropdownOptions(
        postData.adminEmail,
        postData.category,
        postData.options,
        postData.renameFrom,
        postData.renameTo,
        postData.updateExistingItems,
        postData.pin
      );
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (postData.action === "assignItems" || postData.action === "assignItem") {
      const result = assignItemsToPerformer(
        postData.adminEmail,
        postData.items || [{ rowIndex: postData.rowIndex, id: postData.expectedId || postData.id, assigned: postData.performerEmail }],
        postData.performerEmail,
        postData.pin
      );
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (postData.action === "addPerformer") {
      const result = addPerformer(postData.adminEmail, postData.performer, postData.pin);
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (postData.action === "excludePerformer" || postData.action === "toggleExcludePerformer") {
      const result = excludePerformer(
        postData.adminEmail,
        postData.performerEmail,
        postData.excluded !== undefined ? postData.excluded : true,
        postData.pin
      );
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (postData.action === "requestAccessLink") {
      const result = requestAccessLink(postData.email);
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (postData.action === "emailFilteredList") {
      const result = emailFilteredInventoryList(
        postData.email,
        postData.recipientEmail,
        postData.items,
        postData.filterType,
        postData.statusFilter
      );
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }
    return ContentService.createTextOutput(JSON.stringify({ success: false, error: "Invalid action" }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    Logger.log("Error in doPost: " + err.toString());
    return ContentService.createTextOutput(JSON.stringify({ success: false, error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * Standard helper to include external files (CSS/JS) inside HTML templates.
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Resolves the Google Sheet instance.
 */
function getInventorySpreadsheet() {
  try {
    return SpreadsheetApp.openById(INVENTORY_SPREADSHEET_ID);
  } catch (err) {
    // If running as container-bound, try falling back to active sheet
    const activeSS = SpreadsheetApp.getActiveSpreadsheet();
    if (activeSS) {
      return activeSS;
    }
    throw new Error("Unable to connect to the spreadsheet. Please verify the spreadsheet ID: " + INVENTORY_SPREADSHEET_ID);
  }
}

/**
 * Resolves the Master Source Google Sheet instance (for Profiles/Crosswalk).
 */
function getMasterSourceSpreadsheet() {
  try {
    return SpreadsheetApp.openById(MASTER_SOURCE_SPREADSHEET_ID);
  } catch (err) {
    return getInventorySpreadsheet();
  }
}

/**
 * Attempts to retrieve a user's name from a "Profiles" sheet if it exists,
 * fallback to formatting the email.
 */
function getPerformerNameFromProfile(email) {
  try {
    const ss = getMasterSourceSpreadsheet();
    const profilesSheet = ss.getSheetByName("Profiles") || ss.getSheetByName("Profile") || ss.getSheetByName("Sheet1") || ss.getSheetByName("Crosswalk");
    if (!profilesSheet) return "";
    
    const values = profilesSheet.getDataRange().getValues();
    if (values.length <= 1) return "";
    
    const headers = values[0].map(h => h.toString().toLowerCase().trim());
    const emailCol = headers.findIndex(h => h.includes("email") || h.includes("correo"));
    const nameCol = headers.findIndex(h => (h.includes("name") || h.includes("nombre") || h.includes("fullname") || h.includes("full name")) && 
                                          !h.includes("contact") && !h.includes("emergency"));
                                          
    if (emailCol === -1 || nameCol === -1) return "";
    
    for (let i = 1; i < values.length; i++) {
      if (values[i][emailCol].toString().trim().toLowerCase() === email) {
        return values[i][nameCol].toString().trim();
      }
    }
  } catch (e) {
    Logger.log("Failed to resolve name from Profiles: " + e.toString());
  }
  return "";
}

/**
 * Resolves the set of excluded / inactive performer emails.
 */
function getExcludedPerformersSet() {
  const excludedSet = {};
  try {
    const prop = PropertiesService.getScriptProperties().getProperty("EXCLUDED_PERFORMERS");
    if (prop) {
      const arr = JSON.parse(prop);
      if (Array.isArray(arr)) {
        arr.forEach(function(e) {
          if (e) excludedSet[e.toString().trim().toLowerCase()] = true;
        });
      }
    }
  } catch (err) {
    Logger.log("Failed reading EXCLUDED_PERFORMERS script property: " + err.toString());
  }

  try {
    const ss = getMasterSourceSpreadsheet();
    const profilesSheet = ss.getSheetByName("Profiles") || ss.getSheetByName("Profile") || ss.getSheetByName("Sheet1") || ss.getSheetByName("Crosswalk");
    if (profilesSheet) {
      const values = profilesSheet.getDataRange().getValues();
      if (values.length > 1) {
        const headers = values[0].map(function(h) { return h.toString().toLowerCase().trim(); });
        const emailCol = headers.findIndex(function(h) { return h.includes("email") || h.includes("correo"); });
        const statusCol = headers.findIndex(function(h) { return h === "status" || h === "estado" || h === "active" || h === "activo" || h.includes("excluded") || h.includes("excluido"); });
        if (emailCol !== -1 && statusCol !== -1) {
          for (var i = 1; i < values.length; i++) {
            var email = values[i][emailCol].toString().trim().toLowerCase();
            var val = values[i][statusCol].toString().trim().toLowerCase();
            if (val === "excluded" || val === "excluido" || val === "inactive" || val === "inactivo" || val === "false" || val === "no") {
              if (email) excludedSet[email] = true;
            }
          }
        }
      }
    }
  } catch (err) {
    Logger.log("Failed reading Profiles status column: " + err.toString());
  }

  return excludedSet;
}

/**
 * Scans the inventory sheet for all unique performer emails,
 * resolves names from Profiles sheet where possible, and returns a sorted list.
 */
function getPerformersList() {
  try {
    const ss = getInventorySpreadsheet();
    const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
    if (!sheet) return [];
    
    const values = sheet.getDataRange().getValues();
    if (values.length <= 1) return [];
    
    const headers = values[0].map(h => h.toString().toLowerCase().trim());
    const assignedCol = headers.indexOf("assigned");
    if (assignedCol === -1) return [];
    
    const emailToName = {};
    const emailToRole = {};
    const uniqueEmails = {};
    
    // Scan profiles to map emails to names and include all company members
    try {
      const profilesSS = getMasterSourceSpreadsheet();
      const profilesSheet = profilesSS.getSheetByName("Profiles") || profilesSS.getSheetByName("Profile") || profilesSS.getSheetByName("Sheet1") || profilesSS.getSheetByName("Crosswalk");
      if (profilesSheet) {
        const profileValues = profilesSheet.getDataRange().getValues();
        if (profileValues.length > 1) {
          const profileHeaders = profileValues[0].map(h => h.toString().toLowerCase().trim());
          const emailCol = profileHeaders.findIndex(h => h.includes("email") || h.includes("correo"));
          const nameCol = profileHeaders.findIndex(h => (h.includes("name") || h.includes("nombre") || h.includes("fullname") || h.includes("full name")) && 
                                                !h.includes("contact") && !h.includes("emergency"));
          const roleCol = profileHeaders.findIndex(h => h.includes("role") || h.includes("title") || h.includes("puesto") || h.includes("t\u00edtulo"));
          if (emailCol !== -1) {
            for (let i = 1; i < profileValues.length; i++) {
              const email = profileValues[i][emailCol].toString().trim().toLowerCase();
              const name = nameCol !== -1 ? profileValues[i][nameCol].toString().trim() : "";
              const role = roleCol !== -1 ? profileValues[i][roleCol].toString().trim() : "Dancer";
              if (email && email.indexOf("@") !== -1) {
                if (name) emailToName[email] = name;
                if (role) emailToRole[email] = role;
                uniqueEmails[email] = true;
              }
            }
          }
        }
      }
    } catch (e) {
      Logger.log("Failed to load names from Profiles in getPerformersList: " + e.toString());
    }
    
    for (let i = 1; i < values.length; i++) {
      if (values[i].length > assignedCol) {
        const email = values[i][assignedCol].toString().trim().toLowerCase();
        if (email && email.indexOf("@") !== -1) {
          uniqueEmails[email] = true;
        }
      }
    }
    
    const excludedSet = getExcludedPerformersSet();
    const list = Object.keys(uniqueEmails).map(email => {
      return {
        email: email,
        name: emailToName[email] || formatEmailToName(email),
        role: emailToRole[email] || "Dancer",
        excluded: !!excludedSet[email]
      };
    });
    
    list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  } catch (err) {
    Logger.log("Error in getPerformersList: " + err.toString());
    return [];
  }
}

/**
 * Adds a new performer to the Profiles sheet roster, or updates them if already existing.
 */
function addPerformer(adminEmail, performerData, pin) {
  try {
    if (!isAdmin(adminEmail, pin)) {
      throw new Error("Unauthorized access. Admin privileges required.");
    }
    if (!performerData || !performerData.email) {
      throw new Error("Performer email address is required.");
    }
    const cleanEmail = performerData.email.trim().toLowerCase();
    if (!cleanEmail.includes("@")) {
      throw new Error("Please enter a valid email address.");
    }
    const cleanName = (performerData.name || formatEmailToName(cleanEmail)).trim();
    const cleanPin = (performerData.pin ? performerData.pin.toString().trim() : ("20" + Math.floor(10 + Math.random() * 90)));
    const cleanRole = (performerData.role || performerData.title || "Dancer").trim();
    const cleanGender = (performerData.gender || "").trim();

    const ss = getMasterSourceSpreadsheet();
    let profilesSheet = ss.getSheetByName("Profiles") || ss.getSheetByName("Profile") || ss.getSheetByName("Sheet1") || ss.getSheetByName("Crosswalk");
    if (!profilesSheet) {
      profilesSheet = ss.insertSheet("Profiles");
      profilesSheet.appendRow(["Performer ID", "Full Name", "Email", "PIN", "Role", "Gender", "Status"]);
    }

    const values = profilesSheet.getDataRange().getValues();
    const headers = values[0].map(function(h) { return h.toString().toLowerCase().trim(); });
    let emailCol = headers.findIndex(function(h) { return h.includes("email") || h.includes("correo"); });
    let nameCol = headers.findIndex(function(h) { return (h.includes("name") || h.includes("nombre") || h.includes("fullname")) && !h.includes("contact") && !h.includes("emergency"); });
    let pinCol = headers.findIndex(function(h) { return h.includes("pin") || h.includes("code") || h.includes("c\u00f3digo"); });
    let idCol = headers.findIndex(function(h) { return h === "id" || h === "performer_id" || h === "performer id" || h === "member id"; });
    let roleCol = headers.findIndex(function(h) { return h.includes("role") || h.includes("title") || h.includes("puesto") || h.includes("t\u00edtulo"); });
    let genderCol = headers.findIndex(function(h) { return h.includes("gender") || h.includes("g\u00e9nero") || h.includes("sexo"); });
    let statusCol = headers.findIndex(function(h) { return h === "status" || h === "estado" || h === "active" || h === "activo"; });

    if (statusCol === -1) {
      statusCol = profilesSheet.getLastColumn();
      profilesSheet.getRange(1, statusCol + 1).setValue("Status");
      headers.push("status");
    }

    let existingRow = -1;
    let maxIdNum = 0;
    if (emailCol !== -1) {
      for (let i = 1; i < values.length; i++) {
        const rowEmail = values[i][emailCol].toString().trim().toLowerCase();
        if (rowEmail === cleanEmail) {
          existingRow = i + 1;
          break;
        }
        if (idCol !== -1) {
          const rowId = values[i][idCol].toString().replace(/\D/g, '');
          const parsed = parseInt(rowId, 10);
          if (!isNaN(parsed) && parsed > maxIdNum) maxIdNum = parsed;
        }
      }
    }

    if (existingRow !== -1) {
      if (nameCol !== -1 && cleanName) profilesSheet.getRange(existingRow, nameCol + 1).setValue(cleanName);
      if (pinCol !== -1 && cleanPin) profilesSheet.getRange(existingRow, pinCol + 1).setValue(cleanPin);
      if (roleCol !== -1 && cleanRole) profilesSheet.getRange(existingRow, roleCol + 1).setValue(cleanRole);
      if (statusCol !== -1) profilesSheet.getRange(existingRow, statusCol + 1).setValue("Active");
      
      excludePerformer(adminEmail, cleanEmail, false, pin);

      return {
        success: true,
        updated: true,
        performer: {
          email: cleanEmail,
          name: cleanName,
          pin: cleanPin,
          role: cleanRole,
          excluded: false
        }
      };
    }

    const newPerformerId = "TD-" + String(maxIdNum + 1).padStart(3, '0');
    const newRow = new Array(Math.max(profilesSheet.getLastColumn(), 7)).fill("");
    if (idCol !== -1) newRow[idCol] = newPerformerId;
    if (nameCol !== -1) newRow[nameCol] = cleanName;
    if (emailCol !== -1) newRow[emailCol] = cleanEmail;
    if (pinCol !== -1) newRow[pinCol] = cleanPin;
    if (roleCol !== -1) newRow[roleCol] = cleanRole;
    if (genderCol !== -1) newRow[genderCol] = cleanGender;
    if (statusCol !== -1) newRow[statusCol] = "Active";

    profilesSheet.appendRow(newRow);

    excludePerformer(adminEmail, cleanEmail, false);

    return {
      success: true,
      added: true,
      performer: {
        id: newPerformerId,
        email: cleanEmail,
        name: cleanName,
        pin: cleanPin,
        role: cleanRole,
        excluded: false
      }
    };
  } catch (err) {
    Logger.log("Error in addPerformer: " + err.toString());
    return {
      success: false,
      error: err.message || err.toString()
    };
  }
}

/**
 * Excludes or re-includes a performer from active duty, switcher, and assignment selectors.
 */
function excludePerformer(adminEmail, targetEmail, isExcluded, pin) {
  try {
    if (!isAdmin(adminEmail, pin)) {
      throw new Error("Unauthorized access. Admin privileges required.");
    }
    if (!targetEmail) {
      throw new Error("Target performer email is required.");
    }
    const cleanEmail = targetEmail.trim().toLowerCase();
    const shouldExclude = (isExcluded === true || isExcluded === "true");

    try {
      const prop = PropertiesService.getScriptProperties().getProperty("EXCLUDED_PERFORMERS");
      let arr = prop ? JSON.parse(prop) : [];
      if (!Array.isArray(arr)) arr = [];
      const idx = arr.indexOf(cleanEmail);
      if (shouldExclude && idx === -1) {
        arr.push(cleanEmail);
      } else if (!shouldExclude && idx !== -1) {
        arr.splice(idx, 1);
      }
      PropertiesService.getScriptProperties().setProperty("EXCLUDED_PERFORMERS", JSON.stringify(arr));
    } catch (err) {
      Logger.log("Error updating ScriptProperties EXCLUDED_PERFORMERS: " + err.toString());
    }

    try {
      const ss = getMasterSourceSpreadsheet();
      const profilesSheet = ss.getSheetByName("Profiles") || ss.getSheetByName("Profile") || ss.getSheetByName("Sheet1") || ss.getSheetByName("Crosswalk");
      if (profilesSheet) {
        const values = profilesSheet.getDataRange().getValues();
        if (values.length > 1) {
          const headers = values[0].map(function(h) { return h.toString().toLowerCase().trim(); });
          const emailCol = headers.findIndex(function(h) { return h.includes("email") || h.includes("correo"); });
          let statusCol = headers.findIndex(function(h) { return h === "status" || h === "estado" || h === "active" || h === "activo"; });
          if (statusCol === -1) {
            statusCol = profilesSheet.getLastColumn();
            profilesSheet.getRange(1, statusCol + 1).setValue("Status");
          }
          if (emailCol !== -1 && statusCol !== -1) {
            for (let i = 1; i < values.length; i++) {
              if (values[i][emailCol].toString().trim().toLowerCase() === cleanEmail) {
                profilesSheet.getRange(i + 1, statusCol + 1).setValue(shouldExclude ? "Excluded" : "Active");
                break;
              }
            }
          }
        }
      }
    } catch (err) {
      Logger.log("Error updating Profiles sheet status: " + err.toString());
    }

    return {
      success: true,
      email: cleanEmail,
      excluded: shouldExclude
    };
  } catch (err) {
    Logger.log("Error in excludePerformer: " + err.toString());
    return {
      success: false,
      error: err.message || err.toString()
    };
  }
}

/**
 * Standard utility to format email handle as capitalized name.
 */
function formatEmailToName(email) {
  const parts = email.split('@')[0].split('.');
  return parts.map(p => p.charAt(0).toUpperCase() + p.slice(1)).join(' ');
}

/**
 * Retrieves all items in the inventory sheet, appending assignee emails.
 */
function getAllInventory() {
  const ss = getInventorySpreadsheet();
  const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
  if (!sheet) {
    throw new Error("System Error: Inventory database sheet not found.");
  }
  
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) {
    return [];
  }
  
  const headers = values[0];
  const lowerHeaders = headers.map(h => h.toString().toLowerCase().trim());
  
  const idCol = lowerHeaders.indexOf("id");
  const descCol = lowerHeaders.indexOf("item description");
  const assignedCol = lowerHeaders.indexOf("assigned");
  const picsCol = lowerHeaders.indexOf("pics");
  const picCol = lowerHeaders.indexOf("pic");
  const costCol = lowerHeaders.indexOf("replacement cost");
  const statusCol = getOrCreateStatusColumn(sheet, lowerHeaders);
  let typeCol = lowerHeaders.indexOf("type");
  if (typeCol === -1) {
    typeCol = lowerHeaders.indexOf("types");
  }
  const locationCol = lowerHeaders.indexOf("inventory location") !== -1
    ? lowerHeaders.indexOf("inventory location")
    : lowerHeaders.indexOf("location");
    
  const sexCol = lowerHeaders.indexOf("sex");
  
  const performerNotesCol = getOrCreatePerformerNotesColumn(sheet, lowerHeaders);
  
  const items = [];
  
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.length <= assignedCol) continue;
    
    const rowEmail = row[assignedCol].toString().trim().toLowerCase();
    const itemId = idCol !== -1 && row.length > idCol ? row[idCol].toString().trim() : "N/A";
    const itemDesc = descCol !== -1 && row.length > descCol ? row[descCol].toString().trim() : "Unlabeled Costume/Prop";
    
    let rawPic = "";
    if (picsCol !== -1 && row.length > picsCol && row[picsCol]) {
      rawPic = row[picsCol].toString().trim();
    } else if (picCol !== -1 && row.length > picCol && row[picCol]) {
      rawPic = row[picCol].toString().trim();
    }
    
    const replacementCost = costCol !== -1 && row.length > costCol ? row[costCol].toString().trim() : "N/A";
    const currentStatus = statusCol !== -1 && row.length > statusCol ? row[statusCol].toString().trim() : "-";
    const notes = performerNotesCol !== -1 && row.length > performerNotesCol ? row[performerNotesCol].toString().trim() : "";
    const itemType = typeCol !== -1 && row.length > typeCol ? row[typeCol].toString().trim() : "General";
    const location = locationCol !== -1 && row.length > locationCol ? row[locationCol].toString().trim() : "N/A";
    const sex = sexCol !== -1 && row.length > sexCol ? row[sexCol].toString().trim() : "";
    
    items.push({
      rowIndex: i + 1,
      id: itemId,
      description: itemDesc,
      picUrl: rawPic,
      cost: replacementCost,
      status: currentStatus || "-",
      notes: notes,
      assigned: rowEmail,
      type: itemType,
      location: location,
      sex: sex
    });
  }
  
  return items;
}

/**
 * Administrator gateway endpoint. Fetches specific performer inventory
 * or all items after validating requester admin privileges.
 */
function getPerformerInventoryForAdmin(adminEmail, performerEmail) {
  if (!isAdmin(adminEmail)) {
    throw new Error("Unauthorized access. Admin privileges required.");
  }
  
  if (!performerEmail || performerEmail === "all") {
    return getAllInventory();
  }
  
  if (performerEmail === "unassigned") {
    var all = getAllInventory();
    return all.filter(function(item) {
      return !item.assigned || item.assigned.indexOf('@') === -1;
    });
  }
  
  return getPerformerInventory(performerEmail);
}

/**
 * Retrives inventory items assigned to a performer by their email address.
 */
function getPerformerInventory(email) {
  if (!email) return [];
  
  const ss = getInventorySpreadsheet();
  const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
  if (!sheet) {
    throw new Error("System Error: Inventory database sheet not found.");
  }
  
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) {
    return [];
  }
  
  const headers = values[0];
  const lowerHeaders = headers.map(h => h.toString().toLowerCase().trim());
  
  // Find column indices dynamically (Code by Header)
  const idCol = lowerHeaders.indexOf("id");
  const descCol = lowerHeaders.indexOf("item description");
  const assignedCol = lowerHeaders.indexOf("assigned");
  const picsCol = lowerHeaders.indexOf("pics");
  const picCol = lowerHeaders.indexOf("pic");
  const costCol = lowerHeaders.indexOf("replacement cost");
  const statusCol = getOrCreateStatusColumn(sheet, lowerHeaders);
  let typeCol = lowerHeaders.indexOf("type");
  if (typeCol === -1) {
    typeCol = lowerHeaders.indexOf("types");
  }
  const locationCol = lowerHeaders.indexOf("inventory location") !== -1
    ? lowerHeaders.indexOf("inventory location")
    : lowerHeaders.indexOf("location");
    
  const sexCol = lowerHeaders.indexOf("sex");
  
  if (assignedCol === -1) {
    throw new Error("System Error: 'Assigned' performer column was not found in the spreadsheet headers.");
  }
  
  // Resolve or create "Performer notes" column dynamically
  const performerNotesCol = getOrCreatePerformerNotesColumn(sheet, lowerHeaders);
  
  const items = [];
  
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.length <= assignedCol) continue;
    
    const rowEmail = row[assignedCol].toString().trim().toLowerCase();
    if (rowEmail === email) {
      // Extract properties safely
      const itemId = idCol !== -1 && row.length > idCol ? row[idCol].toString().trim() : "N/A";
      const itemDesc = descCol !== -1 && row.length > descCol ? row[descCol].toString().trim() : "Unlabeled Costume/Prop";
      
      // Get image link (check pics first, then fallback to pic)
      let rawPic = "";
      if (picsCol !== -1 && row.length > picsCol && row[picsCol]) {
        rawPic = row[picsCol].toString().trim();
      } else if (picCol !== -1 && row.length > picCol && row[picCol]) {
        rawPic = row[picCol].toString().trim();
      }
      
      const replacementCost = costCol !== -1 && row.length > costCol ? row[costCol].toString().trim() : "N/A";
      const currentStatus = statusCol !== -1 && row.length > statusCol && row[statusCol] !== undefined && row[statusCol] !== null ? row[statusCol].toString().trim() : "-";
      const notes = performerNotesCol !== -1 && row.length > performerNotesCol ? row[performerNotesCol].toString().trim() : "";
      const itemType = typeCol !== -1 && row.length > typeCol ? row[typeCol].toString().trim() : "General";
      const location = locationCol !== -1 && row.length > locationCol ? row[locationCol].toString().trim() : "N/A";
      const sex = sexCol !== -1 && row.length > sexCol ? row[sexCol].toString().trim() : "";
      
      items.push({
        rowIndex: i + 1, // 1-based spreadsheet row number
        id: itemId,
        description: itemDesc,
        picUrl: rawPic,
        cost: replacementCost,
        status: currentStatus || "-",
        notes: notes,
        assigned: rowEmail,
        type: itemType,
        location: location,
        sex: sex
      });
    }
  }
  
  return items;
}

/**
 * Locates or creates a 'Performer notes' column in the spreadsheet dynamically.
 * Self-heals the sheet structure if column doesn't exist yet.
 */
function getOrCreatePerformerNotesColumn(sheet, lowerHeaders) {
  let index = lowerHeaders.indexOf("performer notes");
  if (index !== -1) {
    return index;
  }
  
  // If not found, insert column at the end
  const nextColNum = sheet.getLastColumn() + 1;
  sheet.getRange(1, nextColNum).setValue("Performer notes");
  
  // Format the header style to match adjacent headers
  try {
    const adjacentHeader = sheet.getRange(1, nextColNum - 1);
    const newHeader = sheet.getRange(1, nextColNum);
    newHeader.setFontWeight(adjacentHeader.getFontWeight());
    newHeader.setFontColor(adjacentHeader.getFontColor());
    newHeader.setBackground(adjacentHeader.getBackground());
    newHeader.setHorizontalAlignment(adjacentHeader.getHorizontalAlignment());
  } catch (err) {
    Logger.log("Failed to mirror header styles: " + err.toString());
  }
  
  lowerHeaders.push("performer notes");
  
  // Return new index (0-based)
  return nextColNum - 1;
}

/**
 * Locates or creates a 'Status' column in the spreadsheet dynamically.
 * Self-heals the sheet structure if column doesn't exist yet.
 */
function getOrCreateStatusColumn(sheet, lowerHeaders) {
  let index = lowerHeaders.indexOf("status");
  if (index === -1) {
    index = lowerHeaders.indexOf("estado");
  }
  if (index !== -1) {
    return index;
  }
  
  // If not found, insert column at the end
  const nextColNum = sheet.getLastColumn() + 1;
  sheet.getRange(1, nextColNum).setValue("Status");
  
  // Format the header style to match adjacent headers
  try {
    const adjacentHeader = sheet.getRange(1, nextColNum - 1);
    const newHeader = sheet.getRange(1, nextColNum);
    newHeader.setFontWeight(adjacentHeader.getFontWeight());
    newHeader.setFontColor(adjacentHeader.getFontColor());
    newHeader.setBackground(adjacentHeader.getBackground());
    newHeader.setHorizontalAlignment(adjacentHeader.getHorizontalAlignment());
  } catch (err) {
    Logger.log("Failed to mirror header styles: " + err.toString());
  }
  
  lowerHeaders.push("status");
  
  return nextColNum - 1;
}

/**
 * Server-side endpoint to save updates. Called via google.script.run from client JS.
 * Employs row validation check to prevent collision in case of concurrent edits.
 */
function updateItemStatusAndNotes(rowIndex, expectedId, newStatus, performerNotes, actorEmail, actorName) {
  try {
    const ss = getInventorySpreadsheet();
    const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
    if (!sheet) {
      throw new Error("Inventory database sheet not found.");
    }
    
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const lowerHeaders = headers.map(h => h.toString().toLowerCase().trim());
    
    const idCol = lowerHeaders.indexOf("id");
    const descCol = lowerHeaders.indexOf("item description");
    const assignedCol = lowerHeaders.indexOf("assigned");
    const statusCol = getOrCreateStatusColumn(sheet, lowerHeaders);
    const performerNotesCol = getOrCreatePerformerNotesColumn(sheet, lowerHeaders);
    
    const rowNum = parseInt(rowIndex, 10);
    if (isNaN(rowNum) || rowNum <= 1 || rowNum > sheet.getLastRow()) {
      throw new Error("Invalid spreadsheet row number: " + rowIndex);
    }
    
    // Check if the ID at this row matches the expected ID (Self-Shift Guard)
    let actualId = "";
    if (idCol !== -1) {
      actualId = sheet.getRange(rowNum, idCol + 1).getValue().toString().trim();
    }
    
    let targetRow = rowNum;
    
    if (actualId !== expectedId) {
      Logger.log(`Collision Guard: ID at row ${rowNum} is '${actualId}' but expected '${expectedId}'. Scanning spreadsheet to find correct row...`);
      // ID shifted, scan spreadsheet for the correct item row
      const values = sheet.getDataRange().getValues();
      let foundRow = -1;
      for (let i = 1; i < values.length; i++) {
        if (idCol !== -1 && values[i][idCol].toString().trim() === expectedId) {
          foundRow = i + 1;
          break;
        }
      }
      
      if (foundRow === -1) {
        throw new Error("Data Integrity Error: Item ID '" + expectedId + "' could not be located in the sheet.");
      }
      targetRow = foundRow;
      Logger.log(`Collision Guard: Correct row resolved at index ${targetRow}.`);
    }

    // Capture previous values before updating for daily change tracking
    const rowValues = sheet.getRange(targetRow, 1, 1, sheet.getLastColumn()).getValues()[0];
    const oldStatus = (statusCol !== -1 && rowValues[statusCol] !== undefined ? rowValues[statusCol].toString().trim() : "") || "-";
    const oldNotes = performerNotesCol !== -1 && rowValues[performerNotesCol] !== undefined ? rowValues[performerNotesCol].toString().trim() : "";
    const itemDesc = descCol !== -1 && rowValues[descCol] ? rowValues[descCol].toString().trim() : "Unlabeled Costume/Prop";
    const assignedEmail = assignedCol !== -1 && rowValues[assignedCol] ? rowValues[assignedCol].toString().trim().toLowerCase() : "";
    const resolvedItemId = (idCol !== -1 && rowValues[idCol] ? rowValues[idCol].toString().trim() : "") || expectedId || "N/A";

    const cleanNewStatus = (newStatus !== undefined && newStatus !== null ? newStatus.toString().trim() : "") || "-";
    const cleanNewNotes = performerNotes !== undefined && performerNotes !== null ? performerNotes.toString().trim() : "";
    
    // Write values to target row
    sheet.getRange(targetRow, statusCol + 1).setValue(newStatus);
    sheet.getRange(targetRow, performerNotesCol + 1).setValue(performerNotes);

    // Determine who made the change and log if Item Status or Performer Notes changed
    const whoEmail = (actorEmail ? actorEmail.toString().trim().toLowerCase() : "") || assignedEmail || "unknown";
    const whoName = (actorName ? actorName.toString().trim() : "") || getPerformerNameFromProfile(whoEmail) || (whoEmail !== "unknown" ? formatEmailToName(whoEmail) : "Performer");

    if (oldStatus !== cleanNewStatus) {
      logInventoryFieldChange({
        itemId: resolvedItemId,
        description: itemDesc,
        field: "Item Status",
        oldValue: oldStatus,
        newValue: cleanNewStatus,
        actorEmail: whoEmail,
        actorName: whoName
      });
    }
    if (oldNotes !== cleanNewNotes) {
      logInventoryFieldChange({
        itemId: resolvedItemId,
        description: itemDesc,
        field: "Performer Notes",
        oldValue: oldNotes || "(empty)",
        newValue: cleanNewNotes || "(empty)",
        actorEmail: whoEmail,
        actorName: whoName
      });
    }
    
    return {
      success: true,
      resolvedRowIndex: targetRow
    };
  } catch (error) {
    Logger.log("Error in updateItemStatusAndNotes: " + error.toString());
    return {
      success: false,
      error: error.message || error.toString()
    };
  }
}

/**
 * Assigns one or more items to a specified performer (or clears assignment).
 */
function assignItemsToPerformer(adminEmail, items, defaultPerformerEmail, pin) {
  try {
    if (!isAdmin(adminEmail, pin)) {
      throw new Error("Unauthorized access. Admin privileges required.");
    }
    
    if (!items || !Array.isArray(items)) {
      throw new Error("Invalid items payload for assignment.");
    }
    
    const ss = getInventorySpreadsheet();
    const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
    if (!sheet) {
      throw new Error("Inventory database sheet not found.");
    }
    
    const headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0];
    const lowerHeaders = headers.map(h => h.toString().toLowerCase().trim());
    
    const idCol = lowerHeaders.indexOf("id");
    const descCol = lowerHeaders.indexOf("item description");
    const assignedCol = lowerHeaders.indexOf("assigned");
    if (assignedCol === -1) {
      throw new Error("System Error: 'Assigned' column was not found in the spreadsheet headers.");
    }
    
    const values = sheet.getDataRange().getValues();
    const idRowMap = {};
    for (let i = 1; i < values.length; i++) {
      if (idCol !== -1 && values[i].length > idCol) {
        const rowId = values[i][idCol].toString().trim();
        if (rowId) {
          idRowMap[rowId] = i + 1; // 1-based row index
        }
      }
    }

    const actorEmailClean = (adminEmail || "").toString().trim().toLowerCase();
    const actorNameClean = getPerformerNameFromProfile(actorEmailClean) || (actorEmailClean ? formatEmailToName(actorEmailClean) : "Administrator");
    
    let updatedCount = 0;
    for (let j = 0; j < items.length; j++) {
      const it = items[j];
      const targetPerformer = (it.assigned !== undefined ? it.assigned : (defaultPerformerEmail || "")).trim().toLowerCase();
      let targetRow = -1;
      
      const expectedId = it.id ? it.id.toString().trim() : "";
      const rowIndex = it.rowIndex ? parseInt(it.rowIndex, 10) : -1;
      
      // Verify row with Shift Guard
      if (rowIndex > 1 && rowIndex <= sheet.getLastRow()) {
        if (idCol !== -1 && values[rowIndex - 1]) {
          const actualId = values[rowIndex - 1][idCol].toString().trim();
          if (actualId === expectedId) {
            targetRow = rowIndex;
          }
        }
      }
      
      // Fallback to ID map if row index shifted or was not provided
      if (targetRow === -1 && expectedId && idRowMap[expectedId]) {
        targetRow = idRowMap[expectedId];
      }
      
      if (targetRow !== -1) {
        const targetRowArr = values[targetRow - 1] || [];
        const oldAssigned = (targetRowArr[assignedCol] !== undefined ? targetRowArr[assignedCol].toString().trim().toLowerCase() : "");
        const resolvedId = (idCol !== -1 && targetRowArr[idCol] ? targetRowArr[idCol].toString().trim() : "") || expectedId || "N/A";
        const itemDesc = (descCol !== -1 && targetRowArr[descCol] ? targetRowArr[descCol].toString().trim() : "") || "Unlabeled Costume/Prop";

        sheet.getRange(targetRow, assignedCol + 1).setValue(targetPerformer);
        updatedCount++;

        if (oldAssigned !== targetPerformer) {
          logInventoryFieldChange({
            itemId: resolvedId,
            description: itemDesc,
            field: "ASSIGN TO",
            oldValue: formatAssigneeForDigest(oldAssigned),
            newValue: formatAssigneeForDigest(targetPerformer),
            actorEmail: actorEmailClean,
            actorName: actorNameClean
          });
        }
      }
    }
    
    return {
      success: true,
      updated: updatedCount
    };
  } catch (err) {
    Logger.log("Error in assignItemsToPerformer: " + err.toString());
    return {
      success: false,
      error: err.message || err.toString()
    };
  }
}

/**
 * Processes inventory updates/additions uploaded by an admin.
 */
function uploadInventory(adminEmail, items, pin) {
  try {
    if (!isAdmin(adminEmail, pin)) {
      throw new Error("Unauthorized access. Admin privileges required.");
    }
    
    if (!items || !Array.isArray(items)) {
      throw new Error("Invalid inventory payload.");
    }
    
    const ss = getInventorySpreadsheet();
    const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
    if (!sheet) {
      throw new Error("Inventory database sheet not found.");
    }
    
    // Resolve headers
    const headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0];
    const lowerHeaders = headers.map(h => h.toString().toLowerCase().trim());
    
    const idCol = lowerHeaders.indexOf("id");
    const descCol = lowerHeaders.indexOf("item description");
    const assignedCol = lowerHeaders.indexOf("assigned");
    // Resolve URL column and rendered picture column
    let picsCol = lowerHeaders.indexOf("pics");
    let picRenderCol = lowerHeaders.indexOf("pic");
    
    // If "pics" was not found, fall back to "pic" for URL
    if (picsCol === -1) {
      picsCol = picRenderCol;
      picRenderCol = -1; // No separate render column if "pic" is the URL column itself
    }
    // If picsCol is still not found, try other synonyms
    if (picsCol === -1) picsCol = lowerHeaders.indexOf("picture");
    if (picsCol === -1) picsCol = lowerHeaders.indexOf("image");
    if (picsCol === -1) picsCol = lowerHeaders.indexOf("imagen");
    if (picsCol === -1) picsCol = lowerHeaders.indexOf("photo");
    const costCol = lowerHeaders.indexOf("replacement cost");
    const statusCol = getOrCreateStatusColumn(sheet, lowerHeaders);
    let typeCol = lowerHeaders.indexOf("type");
    if (typeCol === -1) {
      typeCol = lowerHeaders.indexOf("types");
    }
    const locationCol = lowerHeaders.indexOf("inventory location") !== -1
      ? lowerHeaders.indexOf("inventory location")
      : lowerHeaders.indexOf("location");
      
    const sexCol = lowerHeaders.indexOf("sex");
    
    // Auto-create Performer notes if not existing
    const performerNotesCol = getOrCreatePerformerNotesColumn(sheet, lowerHeaders);
    
    // Load existing items to match by ID
    const values = sheet.getDataRange().getValues();
    const idRowMap = {};
    let maxId = 0;
    
    for (let i = 1; i < values.length; i++) {
      if (idCol !== -1 && values[i].length > idCol) {
        const rowId = values[i][idCol].toString().trim();
        if (rowId) {
          idRowMap[rowId] = i + 1; // 1-based row number
          const numId = parseInt(rowId, 10);
          if (!isNaN(numId) && numId > maxId) {
            maxId = numId;
          }
        }
      }
    }
    
    let addedCount = 0;
    let updatedCount = 0;
    
    for (let j = 0; j < items.length; j++) {
      const item = items[j];
      let targetRow = -1;
      let itemId = item.id ? item.id.toString().trim() : "";
      
      // If base64 image data is provided, save it to Drive first
      if (item.pictureData && item.pictureName) {
        try {
          item.picUrl = savePictureToDrive(item.pictureData, item.pictureName);
        } catch (err) {
          Logger.log("Error saving picture to Drive: " + err.toString());
          throw new Error("Failed to save picture to Google Drive: " + err.toString());
        }
      }
      
      // Determine if this is an update or add
      if (!item.alwaysAppend && itemId && idRowMap[itemId] !== undefined) {
        targetRow = idRowMap[itemId];
        updatedCount++;
      } else {
        // Add new row
        targetRow = sheet.getLastRow() + 1;
        addedCount++;
        
        // If ID is missing, auto-generate one
        if (!itemId) {
          maxId++;
          itemId = maxId.toString();
        }
        
        // Write ID first (if ID column exists)
        if (idCol !== -1) {
          sheet.getRange(targetRow, idCol + 1).setValue(itemId);
        }
      }
      
      // Write provided fields
      let finalDesc = item.description;
      if (finalDesc === undefined && targetRow !== -1 && descCol !== -1 && targetRow <= sheet.getLastRow()) {
        finalDesc = sheet.getRange(targetRow, descCol + 1).getValue().toString().trim();
      }

      let activePicUrl = item.picUrl;
      if (activePicUrl === undefined && targetRow !== -1 && picsCol !== -1 && targetRow <= sheet.getLastRow()) {
        activePicUrl = sheet.getRange(targetRow, picsCol + 1).getValue().toString().trim();
      }

      if (finalDesc !== undefined && finalDesc !== "" && descCol !== -1) {
        if (activePicUrl) {
          const safeDesc = finalDesc.replace(/"/g, '""');
          sheet.getRange(targetRow, descCol + 1).setFormula(`=HYPERLINK("${activePicUrl}", "${safeDesc}")`);
        } else {
          sheet.getRange(targetRow, descCol + 1).setValue(finalDesc);
        }
      }
      const existingRowArr = (targetRow <= values.length && values[targetRow - 1]) ? values[targetRow - 1] : [];
      const prevAssigned = (assignedCol !== -1 && existingRowArr[assignedCol] !== undefined) ? existingRowArr[assignedCol].toString().trim().toLowerCase() : "";
      const prevStatus = ((statusCol !== -1 && existingRowArr[statusCol] !== undefined) ? existingRowArr[statusCol].toString().trim() : "") || "-";
      const prevNotes = (performerNotesCol !== -1 && existingRowArr[performerNotesCol] !== undefined) ? existingRowArr[performerNotesCol].toString().trim() : "";
      const actorEmailClean = (adminEmail || "").toString().trim().toLowerCase();
      const actorNameClean = getPerformerNameFromProfile(actorEmailClean) || (actorEmailClean ? formatEmailToName(actorEmailClean) : "Administrator");
      const resolvedDescForLog = finalDesc || (descCol !== -1 && existingRowArr[descCol] ? existingRowArr[descCol].toString().trim() : "Unlabeled Costume/Prop");

      if (item.assigned !== undefined && assignedCol !== -1) {
        const newAssignedClean = item.assigned.toString().trim().toLowerCase();
        sheet.getRange(targetRow, assignedCol + 1).setValue(item.assigned);
        if (prevAssigned !== newAssignedClean) {
          logInventoryFieldChange({
            itemId: itemId || "N/A",
            description: resolvedDescForLog,
            field: "ASSIGN TO",
            oldValue: formatAssigneeForDigest(prevAssigned),
            newValue: formatAssigneeForDigest(newAssignedClean),
            actorEmail: actorEmailClean,
            actorName: actorNameClean
          });
        }
      }
      if (item.picUrl !== undefined && picsCol !== -1) {
        const urlRange = sheet.getRange(targetRow, picsCol + 1);
        urlRange.setValue(item.picUrl);
        
        // Write dynamic =IMAGE() formula in the rendered picture column if present
        if (picRenderCol !== -1) {
          sheet.getRange(targetRow, picRenderCol + 1).setFormula(`=IMAGE(${urlRange.getA1Notation()})`);
        }
      }
      if (item.cost !== undefined && costCol !== -1) {
        sheet.getRange(targetRow, costCol + 1).setValue(item.cost);
      }
      if (item.status !== undefined && statusCol !== -1) {
        const newStatusClean = (item.status.toString().trim()) || "-";
        sheet.getRange(targetRow, statusCol + 1).setValue(item.status);
        if (prevStatus !== newStatusClean) {
          logInventoryFieldChange({
            itemId: itemId || "N/A",
            description: resolvedDescForLog,
            field: "Item Status",
            oldValue: prevStatus,
            newValue: newStatusClean,
            actorEmail: actorEmailClean,
            actorName: actorNameClean
          });
        }
      }
      if (item.type !== undefined && typeCol !== -1) {
        sheet.getRange(targetRow, typeCol + 1).setValue(item.type);
      }
      if (item.location !== undefined && locationCol !== -1) {
        sheet.getRange(targetRow, locationCol + 1).setValue(item.location);
      }
      if (item.sex !== undefined && sexCol !== -1) {
        sheet.getRange(targetRow, sexCol + 1).setValue(item.sex);
      }
      if (item.notes !== undefined && performerNotesCol !== -1) {
        const newNotesClean = item.notes.toString().trim();
        sheet.getRange(targetRow, performerNotesCol + 1).setValue(item.notes);
        if (prevNotes !== newNotesClean) {
          logInventoryFieldChange({
            itemId: itemId || "N/A",
            description: resolvedDescForLog,
            field: "Performer Notes",
            oldValue: prevNotes || "(empty)",
            newValue: newNotesClean || "(empty)",
            actorEmail: actorEmailClean,
            actorName: actorNameClean
          });
        }
      }
    }
    
    return {
      success: true,
      added: addedCount,
      updated: updatedCount
    };
  } catch (error) {
    Logger.log("Error in uploadInventory: " + error.toString());
    return {
      success: false,
      error: error.message || error.toString()
    };
  }
}

/**
 * Default dropdown options shared with the web frontend.
 */
function getDefaultDropdownOptions() {
  return {
    types: ["General"],
    locations: [
      "Office",
      "Plastic Shed Backyard",
      "Shed Left Wall",
      "Shed Right Wall",
      "Shed Row 1 Floor",
      "Shed Row 2",
      "Shed Row 3",
      "Storage Cabinet",
      "Storage Cabinet Side",
      "With Performer",
      "Wood Shed Backyard"
    ],
    statuses: [
      "Yes. I got it",
      "I returned it",
      "I never received it.",
      "Lost / Misplaced",
      "Loaned to another dancer",
      "Damaged / Needs Repair",
      "Unread / Unchecked",
      "I got it, but with different number",
      "I got it, but with a different number."
    ],
    sexes: ["All", "Boy", "Girl", "Man", "Woman"]
  };
}

/**
 * Loads saved dropdown options from ScriptProperties (falling back to defaults + existing sheet values).
 */
function getDropdownOptions() {
  const defaults = getDefaultDropdownOptions();
  let saved = null;
  try {
    const raw = PropertiesService.getScriptProperties().getProperty("DROPDOWN_OPTIONS");
    if (raw) {
      saved = JSON.parse(raw);
    }
  } catch (e) {
    Logger.log("Failed parsing DROPDOWN_OPTIONS: " + e.toString());
  }

  const result = {
    types: (saved && Array.isArray(saved.types) && saved.types.length > 0) ? saved.types : null,
    locations: (saved && Array.isArray(saved.locations) && saved.locations.length > 0) ? saved.locations : null,
    statuses: (saved && Array.isArray(saved.statuses) && saved.statuses.length > 0) ? saved.statuses : defaults.statuses.slice(),
    sexes: (saved && Array.isArray(saved.sexes) && saved.sexes.length > 0) ? saved.sexes : defaults.sexes.slice()
  };

  // Derive missing lists from current sheet values
  if (!result.types || !result.locations) {
    try {
      const ss = getInventorySpreadsheet();
      const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
      if (sheet && sheet.getLastRow() > 1) {
        const values = sheet.getDataRange().getValues();
        const lowerHeaders = values[0].map(h => h.toString().toLowerCase().trim());
        let typeCol = lowerHeaders.indexOf("type");
        if (typeCol === -1) typeCol = lowerHeaders.indexOf("types");
        const locationCol = lowerHeaders.indexOf("inventory location") !== -1
          ? lowerHeaders.indexOf("inventory location")
          : lowerHeaders.indexOf("location");

        if (!result.types) {
          const typeSet = {};
          defaults.types.forEach(t => typeSet[t] = true);
          if (typeCol !== -1) {
            for (let i = 1; i < values.length; i++) {
              const v = values[i][typeCol] ? values[i][typeCol].toString().trim() : "";
              if (v && v !== "-" && v !== "N/A") typeSet[v] = true;
            }
          }
          result.types = Object.keys(typeSet).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
        }

        if (!result.locations) {
          const locSet = {};
          defaults.locations.forEach(l => locSet[l] = true);
          if (locationCol !== -1) {
            for (let i = 1; i < values.length; i++) {
              const v = values[i][locationCol] ? values[i][locationCol].toString().trim() : "";
              if (v && v !== "-" && v !== "N/A") locSet[v] = true;
            }
          }
          result.locations = Object.keys(locSet).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
        }
      }
    } catch (err) {
      Logger.log("Failed deriving dropdown options from sheet: " + err.toString());
    }
  }

  if (!result.types) result.types = defaults.types.slice();
  if (!result.locations) result.locations = defaults.locations.slice();
  return result;
}

/**
 * Admin endpoint to save updated dropdown options for types, locations, statuses, or sexes,
 * optionally propagating a renamed value across existing items in the Inventory sheet.
 */
function saveDropdownOptions(adminEmail, category, options, renameFrom, renameTo, updateExistingItems, pin) {
  try {
    if (!isAdmin(adminEmail, pin)) {
      throw new Error("Unauthorized access. Admin privileges required.");
    }
    const validCategories = ["types", "locations", "statuses", "sexes"];
    if (!category || validCategories.indexOf(category) === -1) {
      throw new Error("Invalid dropdown category.");
    }
    if (!Array.isArray(options)) {
      throw new Error("Options must be an array.");
    }

    const cleaned = [];
    const seen = {};
    for (let i = 0; i < options.length; i++) {
      const val = (options[i] !== undefined && options[i] !== null ? options[i].toString().trim() : "");
      if (val && !seen[val.toLowerCase()]) {
        seen[val.toLowerCase()] = true;
        cleaned.push(val);
      }
    }

    const current = getDropdownOptions();
    current[category] = cleaned;
    PropertiesService.getScriptProperties().setProperty("DROPDOWN_OPTIONS", JSON.stringify(current));

    let updatedItemsCount = 0;
    const oldVal = renameFrom ? renameFrom.toString().trim() : "";
    const newVal = renameTo ? renameTo.toString().trim() : "";
    if (updateExistingItems && oldVal && newVal && oldVal !== newVal) {
      const ss = getInventorySpreadsheet();
      const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
      if (sheet && sheet.getLastRow() > 1) {
        const values = sheet.getDataRange().getValues();
        const lowerHeaders = values[0].map(h => h.toString().toLowerCase().trim());
        let colIdx = -1;
        if (category === "types") {
          colIdx = lowerHeaders.indexOf("type") !== -1 ? lowerHeaders.indexOf("type") : lowerHeaders.indexOf("types");
        } else if (category === "locations") {
          colIdx = lowerHeaders.indexOf("inventory location") !== -1 ? lowerHeaders.indexOf("inventory location") : lowerHeaders.indexOf("location");
        } else if (category === "statuses") {
          colIdx = getOrCreateStatusColumn(sheet, lowerHeaders);
        } else if (category === "sexes") {
          colIdx = lowerHeaders.indexOf("sex");
        }
        if (colIdx !== -1) {
          for (let r = 1; r < values.length; r++) {
            const cellVal = values[r][colIdx] !== undefined && values[r][colIdx] !== null ? values[r][colIdx].toString().trim() : "";
            if (cellVal === oldVal) {
              sheet.getRange(r + 1, colIdx + 1).setValue(newVal);
              updatedItemsCount++;
            }
          }
        }
      }
    }

    return {
      success: true,
      dropdownOptions: current,
      updatedItemsCount: updatedItemsCount
    };
  } catch (error) {
    Logger.log("Error in saveDropdownOptions: " + error.toString());
    return {
      success: false,
      error: error.message || error.toString()
    };
  }
}

/**
 * Admin endpoint to edit all fields of an existing inventory item by rowIndex.
 */
function editItem(adminEmail, item, pin) {
  try {
    if (!isAdmin(adminEmail, pin)) {
      throw new Error("Unauthorized access. Admin privileges required.");
    }
    if (!item || !item.rowIndex) {
      throw new Error("Valid item rowIndex is required for editing.");
    }

    const ss = getInventorySpreadsheet();
    const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
    if (!sheet) {
      throw new Error("Inventory database sheet not found.");
    }

    const headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0];
    const lowerHeaders = headers.map(h => h.toString().toLowerCase().trim());

    const idCol = lowerHeaders.indexOf("id");
    const descCol = lowerHeaders.indexOf("item description");
    const assignedCol = lowerHeaders.indexOf("assigned");
    let picsCol = lowerHeaders.indexOf("pics");
    let picRenderCol = lowerHeaders.indexOf("pic");
    if (picsCol === -1) {
      picsCol = picRenderCol;
      picRenderCol = -1;
    }
    if (picsCol === -1) picsCol = lowerHeaders.indexOf("picture");
    if (picsCol === -1) picsCol = lowerHeaders.indexOf("image");
    if (picsCol === -1) picsCol = lowerHeaders.indexOf("imagen");
    if (picsCol === -1) picsCol = lowerHeaders.indexOf("photo");

    const costCol = lowerHeaders.indexOf("replacement cost");
    const statusCol = getOrCreateStatusColumn(sheet, lowerHeaders);
    let typeCol = lowerHeaders.indexOf("type");
    if (typeCol === -1) typeCol = lowerHeaders.indexOf("types");
    const locationCol = lowerHeaders.indexOf("inventory location") !== -1
      ? lowerHeaders.indexOf("inventory location")
      : lowerHeaders.indexOf("location");
    const sexCol = lowerHeaders.indexOf("sex");
    const performerNotesCol = getOrCreatePerformerNotesColumn(sheet, lowerHeaders);

    let targetRow = parseInt(item.rowIndex, 10);
    if (isNaN(targetRow) || targetRow <= 1 || targetRow > sheet.getLastRow()) {
      throw new Error("Invalid rowIndex: " + item.rowIndex);
    }

    // Shift Guard check using originalId if supplied
    const expectedOriginalId = item.originalId ? item.originalId.toString().trim() : "";
    if (expectedOriginalId && idCol !== -1) {
      const actualId = sheet.getRange(targetRow, idCol + 1).getValue().toString().trim();
      if (actualId !== expectedOriginalId) {
        const allValues = sheet.getDataRange().getValues();
        let resolved = -1;
        for (let i = 1; i < allValues.length; i++) {
          if (allValues[i][idCol].toString().trim() === expectedOriginalId) {
            resolved = i + 1;
            break;
          }
        }
        if (resolved !== -1) {
          targetRow = resolved;
        }
      }
    }

    const existingRow = sheet.getRange(targetRow, 1, 1, sheet.getLastColumn()).getValues()[0];
    const prevAssigned = (assignedCol !== -1 && existingRow[assignedCol] !== undefined) ? existingRow[assignedCol].toString().trim().toLowerCase() : "";
    const prevStatus = ((statusCol !== -1 && existingRow[statusCol] !== undefined) ? existingRow[statusCol].toString().trim() : "") || "-";
    const prevNotes = (performerNotesCol !== -1 && existingRow[performerNotesCol] !== undefined) ? existingRow[performerNotesCol].toString().trim() : "";

    let finalPicUrl = item.picUrl !== undefined ? item.picUrl.toString().trim() : (picsCol !== -1 && existingRow[picsCol] ? existingRow[picsCol].toString().trim() : "");
    if (item.pictureData && item.pictureName) {
      finalPicUrl = savePictureToDrive(item.pictureData, item.pictureName);
    }

    const finalId = item.id !== undefined ? item.id.toString().trim() : (idCol !== -1 ? existingRow[idCol].toString().trim() : "");
    const finalDesc = item.description !== undefined ? item.description.toString().trim() : (descCol !== -1 ? existingRow[descCol].toString().trim() : "");
    const finalAssigned = item.assigned !== undefined ? item.assigned.toString().trim().toLowerCase() : prevAssigned;
    const finalCost = item.cost !== undefined ? item.cost.toString().trim() : (costCol !== -1 ? existingRow[costCol].toString().trim() : "");
    const finalStatus = (item.status !== undefined ? item.status.toString().trim() : prevStatus) || "-";
    const finalType = item.type !== undefined ? item.type.toString().trim() : (typeCol !== -1 ? existingRow[typeCol].toString().trim() : "General");
    const finalLocation = item.location !== undefined ? item.location.toString().trim() : (locationCol !== -1 ? existingRow[locationCol].toString().trim() : "");
    const finalSex = item.sex !== undefined ? item.sex.toString().trim() : (sexCol !== -1 ? existingRow[sexCol].toString().trim() : "");
    const finalNotes = item.notes !== undefined ? item.notes.toString().trim() : prevNotes;

    if (idCol !== -1 && item.id !== undefined) {
      sheet.getRange(targetRow, idCol + 1).setValue(finalId);
    }
    if (descCol !== -1 && (item.description !== undefined || item.picUrl !== undefined || item.pictureData)) {
      if (finalPicUrl && finalDesc) {
        const safeDesc = finalDesc.replace(/"/g, '""');
        sheet.getRange(targetRow, descCol + 1).setFormula(`=HYPERLINK("${finalPicUrl}", "${safeDesc}")`);
      } else {
        sheet.getRange(targetRow, descCol + 1).setValue(finalDesc);
      }
    }
    if (picsCol !== -1 && (item.picUrl !== undefined || item.pictureData)) {
      const urlRange = sheet.getRange(targetRow, picsCol + 1);
      urlRange.setValue(finalPicUrl);
      if (picRenderCol !== -1) {
        if (finalPicUrl) {
          sheet.getRange(targetRow, picRenderCol + 1).setFormula(`=IMAGE(${urlRange.getA1Notation()})`);
        } else {
          sheet.getRange(targetRow, picRenderCol + 1).setValue("");
        }
      }
    }
    if (assignedCol !== -1 && item.assigned !== undefined) {
      sheet.getRange(targetRow, assignedCol + 1).setValue(finalAssigned);
    }
    if (costCol !== -1 && item.cost !== undefined) {
      sheet.getRange(targetRow, costCol + 1).setValue(finalCost);
    }
    if (statusCol !== -1 && item.status !== undefined) {
      sheet.getRange(targetRow, statusCol + 1).setValue(finalStatus);
    }
    if (typeCol !== -1 && item.type !== undefined) {
      sheet.getRange(targetRow, typeCol + 1).setValue(finalType);
    }
    if (locationCol !== -1 && item.location !== undefined) {
      sheet.getRange(targetRow, locationCol + 1).setValue(finalLocation);
    }
    if (sexCol !== -1 && item.sex !== undefined) {
      sheet.getRange(targetRow, sexCol + 1).setValue(finalSex);
    }
    if (performerNotesCol !== -1 && item.notes !== undefined) {
      sheet.getRange(targetRow, performerNotesCol + 1).setValue(finalNotes);
    }

    // Track changes for daily digest email
    const actorEmailClean = (adminEmail || "").toString().trim().toLowerCase();
    const actorNameClean = getPerformerNameFromProfile(actorEmailClean) || (actorEmailClean ? formatEmailToName(actorEmailClean) : "Administrator");

    if (prevAssigned !== finalAssigned) {
      logInventoryFieldChange({
        itemId: finalId || "N/A",
        description: finalDesc || "Unlabeled Costume/Prop",
        field: "ASSIGN TO",
        oldValue: formatAssigneeForDigest(prevAssigned),
        newValue: formatAssigneeForDigest(finalAssigned),
        actorEmail: actorEmailClean,
        actorName: actorNameClean
      });
    }
    if (prevStatus !== finalStatus) {
      logInventoryFieldChange({
        itemId: finalId || "N/A",
        description: finalDesc || "Unlabeled Costume/Prop",
        field: "Item Status",
        oldValue: prevStatus,
        newValue: finalStatus,
        actorEmail: actorEmailClean,
        actorName: actorNameClean
      });
    }
    if (prevNotes !== finalNotes) {
      logInventoryFieldChange({
        itemId: finalId || "N/A",
        description: finalDesc || "Unlabeled Costume/Prop",
        field: "Performer Notes",
        oldValue: prevNotes || "(empty)",
        newValue: finalNotes || "(empty)",
        actorEmail: actorEmailClean,
        actorName: actorNameClean
      });
    }

    return {
      success: true,
      item: {
        rowIndex: targetRow,
        id: finalId,
        description: finalDesc,
        picUrl: finalPicUrl,
        cost: finalCost,
        status: finalStatus,
        notes: finalNotes,
        assigned: finalAssigned,
        type: finalType,
        location: finalLocation,
        sex: finalSex
      }
    };
  } catch (error) {
    Logger.log("Error in editItem: " + error.toString());
    return {
      success: false,
      error: error.message || error.toString()
    };
  }
}

/**
 * Admin endpoint to delete an inventory item row.
 */
function deleteItem(adminEmail, rowIndex, expectedId, pin) {
  try {
    if (!isAdmin(adminEmail, pin)) {
      throw new Error("Unauthorized access. Admin privileges required.");
    }
    const ss = getInventorySpreadsheet();
    const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
    if (!sheet) {
      throw new Error("Inventory database sheet not found.");
    }

    const headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0];
    const lowerHeaders = headers.map(h => h.toString().toLowerCase().trim());
    const idCol = lowerHeaders.indexOf("id");

    let targetRow = parseInt(rowIndex, 10);
    if (isNaN(targetRow) || targetRow <= 1 || targetRow > sheet.getLastRow()) {
      throw new Error("Invalid rowIndex: " + rowIndex);
    }

    const expId = expectedId ? expectedId.toString().trim() : "";
    if (expId && idCol !== -1) {
      const actualId = sheet.getRange(targetRow, idCol + 1).getValue().toString().trim();
      if (actualId !== expId) {
        const values = sheet.getDataRange().getValues();
        let foundRow = -1;
        for (let i = 1; i < values.length; i++) {
          if (values[i][idCol].toString().trim() === expId) {
            foundRow = i + 1;
            break;
          }
        }
        if (foundRow === -1) {
          throw new Error("Item ID '" + expId + "' could not be located in the sheet.");
        }
        targetRow = foundRow;
      }
    }

    sheet.deleteRow(targetRow);
    return { success: true, deletedRowIndex: targetRow };
  } catch (error) {
    Logger.log("Error in deleteItem: " + error.toString());
    return {
      success: false,
      error: error.message || error.toString()
    };
  }
}

/**
 * Saves a base64 encoded image to Google Drive and returns the webView/download link.
 */
function savePictureToDrive(base64Data, fileName) {
  try {
    const parts = base64Data.split(',');
    const contentType = parts[0].substring(5, parts[0].indexOf(';'));
    const bytes = Utilities.base64Decode(parts[1]);
    const blob = Utilities.newBlob(bytes, contentType, fileName);
    
    // Find or create the directory folder
    let folder;
    const folders = DriveApp.getFoldersByName("Tradicion_Inventory_Pics");
    if (folders.hasNext()) {
      folder = folders.next();
    } else {
      folder = DriveApp.createFolder("Tradicion_Inventory_Pics");
    }
    
    const file = folder.createFile(blob);
    // Set file sharing to anyone with link viewable so the app can display it
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    
    // Return direct download/view link
    return "https://drive.google.com/thumbnail?sz=w1280&id=" + file.getId();
  } catch (err) {
    Logger.log("Failed to save picture to Drive: " + err.toString());
    throw err;
  }
}

/**
 * Run this function once in the Google Apps Script editor to authorize Google Drive permissions!
 */
function triggerAuthorizationPrompt() {
  DriveApp.getRootFolder();
  Logger.log("Drive permissions successfully authorized!");
}

/**
 * Direct request gateway. If email matches rows in the spreadsheet,
 * sends their unique, obfuscated login link to their email address.
 */
function requestAccessLink(email) {
  try {
    if (!email) {
      return { success: false, error: "Please enter a valid email address." };
    }
    const cleanEmail = email.trim().toLowerCase();
    
    // Verify email is in inventory (bypass check for administrators)
    if (!isAdmin(cleanEmail)) {
      const items = getPerformerInventory(cleanEmail);
      if (items.length === 0) {
        return { 
          success: false, 
          error: "This email is not registered in our inventory database or has no items currently checked out." 
        };
      }
    }
    
    // Generate secure link using base64 URL safe format
    let webAppUrl = "";
    try {
      webAppUrl = ScriptApp.getService().getUrl();
    } catch (e) {
      throw new Error("The Web App is not fully deployed yet. Please deploy the Web App and make sure you run as Owner and allow 'Anyone' access.");
    }
    
    if (!webAppUrl || webAppUrl.includes("/dev")) {
      // Fallback for development runs or testing
      webAppUrl = "https://script.google.com/macros/s/AKfycb-PLACEHOLDER/exec";
    }
    
    const base64Id = Utilities.base64EncodeWebSafe(Utilities.newBlob(cleanEmail).getBytes());
    const accessLink = webAppUrl + "?id=" + base64Id;
    
    // Fetch performer name for personalized email greeting (use Director/Subdirector title for admins)
    let performerName = "";
    if (isAdmin(cleanEmail)) {
      performerName = cleanEmail === "rodriguez2113@gmail.com" ? "Director" : "Subdirector";
    } else {
      performerName = getPerformerNameFromProfile(cleanEmail) || "Performer";
    }
    
    // Send email
    const subject = "\ud83d\udd11 Your Secure Access Link: Tradici\u00f3n Costume & Prop Inventory";
    const body = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 25px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
        <div style="text-align: center; border-bottom: 2px solid #ef4444; padding-bottom: 15px; margin-bottom: 20px;">
          <h2 style="color: #0f172a; margin: 0; font-size: 24px; font-weight: 700;">Tradici\u00f3n Dance Company</h2>
          <p style="color: #ef4444; margin: 5px 0 0 0; font-size: 14px; font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">Costume &amp; Prop Inventory Verification</p>
        </div>
        <p style="font-size: 16px; color: #334155; line-height: 1.6; margin-bottom: 20px;">
          Hola <strong>${performerName}</strong>,
        </p>
        <p style="font-size: 15px; color: #475569; line-height: 1.6; margin-bottom: 25px;">
          Use the secure button below to access your private inventory list. From your portal, you can confirm you have your assigned costumes and props, or update their status.
        </p>
        <div style="text-align: center; margin: 30px 0;">
          <a href="${accessLink}" style="background-color: #ef4444; color: #ffffff; text-decoration: none; padding: 12px 30px; font-size: 16px; font-weight: bold; border-radius: 8px; display: inline-block; box-shadow: 0 4px 6px -1px rgba(239, 68, 68, 0.2), 0 2px 4px -1px rgba(239, 68, 68, 0.06); transition: all 0.2s ease-in-out;">
            Access My Private Inventory Portal
          </a>
        </div>
        <p style="font-size: 13px; color: #64748b; line-height: 1.6; margin-top: 30px; background-color: #f8fafc; padding: 12px; border-radius: 8px; border-left: 4px solid #ef4444;">
          <strong>Security Note:</strong> This is a secure link tied directly to your profile. Please do not forward this email or share your link with other performers.
        </p>
        <div style="margin-top: 35px; text-align: center; border-top: 1px solid #e2e8f0; padding-top: 20px;">
          <p style="font-size: 12px; color: #94a3b8; margin: 0;">Salsa Guy Richmond, LLC / Tradici\u00f3n Dance Company</p>
          <p style="font-size: 12px; color: #ef4444; font-weight: bold; margin-top: 5px;">Smile, Jesus loves you \ud83d\ude42</p>
        </div>
      </div>
    `;
    
    MailApp.sendEmail({
      to: cleanEmail,
      subject: subject,
      htmlBody: body
    });
    
    return { 
      success: true, 
      message: "We have emailed your secure access link to: " + email 
    };
  } catch (error) {
    Logger.log("Error in requestAccessLink: " + error.toString());
    return { success: false, error: error.message || error.toString() };
  }
}

/**
 * Scans the inventory sheet for all unique performer emails,
 * generates their secure links, and dispatches them via GmailApp.
 * Can be run manually from Google Apps Script editor or via a custom Spreadsheet menu.
 */
function sendPerformerInventoryEmails() {
  try {
    const ss = getInventorySpreadsheet();
    const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
    if (!sheet) {
      throw new Error("Inventory sheet not found.");
    }
    
    const values = sheet.getDataRange().getValues();
    if (values.length <= 1) {
      Logger.log("Inventory sheet is empty.");
      return "The inventory sheet contains no data.";
    }
    
    const headers = values[0];
    const lowerHeaders = headers.map(h => h.toString().toLowerCase().trim());
    const assignedCol = lowerHeaders.indexOf("assigned");
    
    if (assignedCol === -1) {
      throw new Error("Assigned column header not found.");
    }
    
    // Extract unique email addresses
    const emailsSet = new Set();
    for (let r = 1; r < values.length; r++) {
      if (values[r].length > assignedCol) {
        const email = values[r][assignedCol].toString().trim().toLowerCase();
        if (email && email.indexOf('@') !== -1) {
          emailsSet.add(email);
        }
      }
    }
    
    const emailsList = Array.from(emailsSet);
    Logger.log(`Found ${emailsList.length} unique performer emails: ` + JSON.stringify(emailsList));
    
    let sentCount = 0;
    let failedCount = 0;
    
    emailsList.forEach(email => {
      try {
        const res = requestAccessLink(email);
        if (res.success) {
          sentCount++;
        } else {
          failedCount++;
          Logger.log(`Failed to send email to ${email}: ${res.error}`);
        }
      } catch (err) {
        failedCount++;
        Logger.log(`Exception sending email to ${email}: ${err.toString()}`);
      }
    });
    
    const summary = `Inventory Email Dispatch Completed. Sent: ${sentCount}, Failed: ${failedCount}`;
    Logger.log(summary);
    return summary;
  } catch (error) {
    Logger.log("Error in sendPerformerInventoryEmails: " + error.toString());
    return "Error: " + error.toString();
  }
}

/**
 * Creates a custom menu in the spreadsheet window to easily run administrative actions.
 */
function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('Tradici\u00f3n Inventory')
    .addItem('Send Inventory Links to Performers', 'sendPerformerInventoryEmails')
    .addSeparator()
    .addItem('Send Daily Changes Digest Now', 'sendDailyInventoryChangesDigest')
    .addItem('Enable Daily Changes Email Trigger', 'ensureDailyDigestTrigger')
    .addToUi();
}

const DAILY_DIGEST_RECIPIENTS = "rodriguez2113@gmail.com,darienl140@gmail.com";

/**
 * Formats an assignee email with their profile name for readability in the daily digest.
 */
function formatAssigneeForDigest(email) {
  if (!email) return "Unassigned";
  const clean = email.toString().trim().toLowerCase();
  if (!clean || clean === "-" || clean === "unassigned" || clean === "available") {
    return "Unassigned";
  }
  const profileName = getPerformerNameFromProfile(clean);
  if (profileName) {
    return `${profileName} (${clean})`;
  }
  return clean;
}

/**
 * Records a change made to ASSIGN TO, Item Status, or Performer Notes for the daily email digest.
 */
function logInventoryFieldChange(changeObj) {
  try {
    const now = new Date();
    const timestamp = Utilities.formatDate(now, Session.getScriptTimeZone() || "America/New_York", "yyyy-MM-dd hh:mm:ss a");
    const record = {
      timestamp: timestamp,
      itemId: (changeObj.itemId || "N/A").toString(),
      description: (changeObj.description || "Unlabeled Costume/Prop").toString(),
      field: (changeObj.field || "Field").toString(),
      oldValue: (changeObj.oldValue !== undefined && changeObj.oldValue !== null ? changeObj.oldValue : "-").toString(),
      newValue: (changeObj.newValue !== undefined && changeObj.newValue !== null ? changeObj.newValue : "-").toString(),
      actorEmail: (changeObj.actorEmail || "unknown").toString(),
      actorName: (changeObj.actorName || "Performer").toString()
    };

    // 1. Append to ScriptProperties queue
    try {
      const props = PropertiesService.getScriptProperties();
      const raw = props.getProperty("DAILY_INVENTORY_CHANGES");
      let list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) list = [];
      list.push(record);
      // Keep within ScriptProperties size limit
      if (list.length > 250) {
        list = list.slice(list.length - 250);
      }
      props.setProperty("DAILY_INVENTORY_CHANGES", JSON.stringify(list));
    } catch (propErr) {
      Logger.log("Failed writing DAILY_INVENTORY_CHANGES to ScriptProperties: " + propErr.toString());
    }

    // 2. Also append to DailyChangeLog sheet for persistent audit trail
    try {
      const ss = getInventorySpreadsheet();
      let logSheet = ss.getSheetByName("DailyChangeLog");
      if (!logSheet) {
        logSheet = ss.insertSheet("DailyChangeLog");
        logSheet.appendRow(["Timestamp", "Item ID", "Item Description", "Field Changed", "Previous Value", "New Value", "Changed By Name", "Changed By Email", "Digest Status"]);
        logSheet.hideSheet();
      }
      logSheet.appendRow([
        record.timestamp,
        record.itemId,
        record.description,
        record.field,
        record.oldValue,
        record.newValue,
        record.actorName,
        record.actorEmail,
        "PENDING"
      ]);
    } catch (sheetErr) {
      Logger.log("Failed appending to DailyChangeLog sheet: " + sheetErr.toString());
    }

    // 3. Ensure daily trigger is active
    ensureDailyDigestTrigger();
  } catch (err) {
    Logger.log("Error in logInventoryFieldChange: " + err.toString());
  }
}

/**
 * Ensures a once-a-day time-driven trigger exists for sendDailyInventoryChangesDigest.
 */
function ensureDailyDigestTrigger() {
  try {
    const triggers = ScriptApp.getProjectTriggers();
    const exists = triggers.some(t => t.getHandlerFunction() === "sendDailyInventoryChangesDigest");
    if (!exists) {
      ScriptApp.newTrigger("sendDailyInventoryChangesDigest")
        .timeBased()
        .everyDays(1)
        .atHour(20)
        .create();
      Logger.log("Created daily time-driven trigger for sendDailyInventoryChangesDigest.");
    }
  } catch (err) {
    Logger.log("Could not auto-verify/create daily digest trigger: " + err.toString());
  }
}

/**
 * Sends a daily summary email to rodriguez2113@gmail.com and darienl140@gmail.com
 * listing all changes made that day to ASSIGN TO, Item Status, and Performer Notes,
 * grouped by item and showing who made each change.
 * If no changes were made, no email is sent.
 */
function sendDailyInventoryChangesDigest() {
  try {
    const props = PropertiesService.getScriptProperties();
    let changes = [];

    // 1. Read from ScriptProperties
    try {
      const raw = props.getProperty("DAILY_INVENTORY_CHANGES");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          changes = parsed;
        }
      }
    } catch (e) {
      Logger.log("Failed parsing DAILY_INVENTORY_CHANGES property: " + e.toString());
    }

    // 2. Fallback/sync with DailyChangeLog sheet if ScriptProperties was empty
    let logSheet = null;
    let pendingSheetRows = [];
    try {
      const ss = getInventorySpreadsheet();
      logSheet = ss.getSheetByName("DailyChangeLog");
      if (logSheet && logSheet.getLastRow() > 1) {
        const values = logSheet.getDataRange().getValues();
        for (let i = 1; i < values.length; i++) {
          if (values[i][8] === "PENDING") {
            pendingSheetRows.push(i + 1);
            if (changes.length === 0) {
              changes.push({
                timestamp: values[i][0].toString(),
                itemId: values[i][1].toString(),
                description: values[i][2].toString(),
                field: values[i][3].toString(),
                oldValue: values[i][4].toString(),
                newValue: values[i][5].toString(),
                actorName: values[i][6].toString(),
                actorEmail: values[i][7].toString()
              });
            }
          }
        }
      }
    } catch (sheetErr) {
      Logger.log("Failed reading DailyChangeLog sheet: " + sheetErr.toString());
    }

    // If no changes were made today, do not send any email
    if (!changes || changes.length === 0) {
      Logger.log("No inventory changes recorded for today. No daily digest email needed.");
      return { sent: false, reason: "No changes recorded today." };
    }

    // Group changes by Item (itemId + description)
    const itemsMap = {};
    const itemKeysOrder = [];
    changes.forEach(ch => {
      const key = `${ch.itemId || 'N/A'}||${ch.description || 'Item'}`;
      if (!itemsMap[key]) {
        itemsMap[key] = {
          itemId: ch.itemId || "N/A",
          description: ch.description || "Unlabeled Costume/Prop",
          events: []
        };
        itemKeysOrder.push(key);
      }
      itemsMap[key].events.push(ch);
    });

    const dateLabel = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || "America/New_York", "MMMM d, yyyy");
    const subject = `\ud83d\udccb Tradici\u00f3n Inventory Daily Changes Report \u2014 ${dateLabel} (${changes.length} update${changes.length === 1 ? '' : 's'})`;

    let itemsHtml = "";
    itemKeysOrder.forEach(key => {
      const group = itemsMap[key];
      let rowsHtml = "";
      group.events.forEach(ev => {
        let badgeColor = "#3b82f6";
        if (ev.field === "ASSIGN TO") badgeColor = "#d97706";
        else if (ev.field === "Item Status") badgeColor = "#16a34a";
        else if (ev.field === "Performer Notes") badgeColor = "#7c3aed";

        const actorDisplay = ev.actorEmail && ev.actorEmail !== "unknown"
          ? `<strong>${ev.actorName}</strong> <span style="color:#64748b;">(${ev.actorEmail})</span>`
          : `<strong>${ev.actorName}</strong>`;

        rowsHtml += `
          <tr style="border-bottom: 1px solid #e2e8f0;">
            <td style="padding: 10px; font-size: 13px; white-space: nowrap;">
              <span style="background-color: ${badgeColor}; color: #ffffff; padding: 3px 8px; border-radius: 4px; font-weight: 700; font-size: 11px; text-transform: uppercase;">${ev.field}</span>
            </td>
            <td style="padding: 10px; font-size: 13px; color: #64748b;">${ev.oldValue}</td>
            <td style="padding: 10px; font-size: 13px; font-weight: 700; color: #0f172a;">&rarr; ${ev.newValue}</td>
            <td style="padding: 10px; font-size: 13px; color: #334155;">${actorDisplay}</td>
            <td style="padding: 10px; font-size: 12px; color: #64748b; white-space: nowrap;">${ev.timestamp}</td>
          </tr>
        `;
      });

      itemsHtml += `
        <div style="margin-bottom: 22px; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; background-color: #ffffff;">
          <div style="background-color: #0f172a; color: #ffffff; padding: 10px 15px; display: flex; justify-content: space-between; align-items: center;">
            <span style="font-weight: 700; font-size: 15px;"><span style="color: #f5c542;">ID #${group.itemId}</span> &mdash; ${group.description}</span>
          </div>
          <table style="width: 100%; border-collapse: collapse; text-align: left;">
            <thead>
              <tr style="background-color: #f8fafc; border-bottom: 1px solid #cbd5e1; font-size: 11px; color: #475569; text-transform: uppercase;">
                <th style="padding: 8px 10px;">Field</th>
                <th style="padding: 8px 10px;">Previous</th>
                <th style="padding: 8px 10px;">New Value</th>
                <th style="padding: 8px 10px;">Changed By</th>
                <th style="padding: 8px 10px;">Time</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      `;
    });

    const htmlBody = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 780px; margin: 0 auto; padding: 25px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #f8fafc;">
        <div style="text-align: center; border-bottom: 2px solid #ef4444; padding-bottom: 15px; margin-bottom: 20px;">
          <h2 style="color: #0f172a; margin: 0; font-size: 22px; font-weight: 800;">Tradici\u00f3n Inventory &mdash; Daily Changes Digest</h2>
          <p style="color: #475569; margin: 5px 0 0 0; font-size: 14px;">Summary of updates to <strong>ASSIGN TO</strong>, <strong>Item Status</strong>, and <strong>Performer Notes</strong> for ${dateLabel}</p>
        </div>
        ${itemsHtml}
        <div style="margin-top: 25px; text-align: center; border-top: 1px solid #cbd5e1; padding-top: 15px; font-size: 12px; color: #64748b;">
          <p style="margin: 0;">Salsa Guy Richmond, LLC / Tradici\u00f3n Dance Company</p>
          <p style="color: #ef4444; font-weight: bold; margin: 4px 0 0 0;">Smile, Jesus loves you \ud83d\ude42</p>
        </div>
      </div>
    `;

    MailApp.sendEmail({
      to: DAILY_DIGEST_RECIPIENTS,
      subject: subject,
      htmlBody: htmlBody
    });

    // Clear pending queue after successful email dispatch
    props.deleteProperty("DAILY_INVENTORY_CHANGES");
    if (logSheet && pendingSheetRows.length > 0) {
      pendingSheetRows.forEach(r => {
        logSheet.getRange(r, 9).setValue("SENT");
      });
    }

    Logger.log(`Daily inventory changes digest sent to ${DAILY_DIGEST_RECIPIENTS} with ${changes.length} changes.`);
    return { sent: true, count: changes.length, recipients: DAILY_DIGEST_RECIPIENTS };
  } catch (err) {
    Logger.log("Error in sendDailyInventoryChangesDigest: " + err.toString());
    return { sent: false, error: err.toString() };
  }
}

/**
 * Asynchronously loads all initial data needed by the performer inventory portal,
 * avoiding long-line scriptlet evaluation failures during HTML template compilation.
 */
function getInitialLoadData(email) {
  let isAdminUser = false;
  let items = [];
  let performersList = [];
  let performerName = "";
  let errorMsg = "";
  
  if (email) {
    try {
      isAdminUser = isAdmin(email.trim().toLowerCase());
      if (isAdminUser) {
        items = getAllInventory();
        performersList = getPerformersList();
        performerName = "Director";
      } else {
        items = getPerformerInventory(email.trim().toLowerCase());
        performerName = getPerformerNameFromProfile(email.trim().toLowerCase());
      }
    } catch (err) {
      errorMsg = err.toString();
    }
  }
  
  // Safe default webapp service URL fallback
  let webAppUrl = "";
  try {
    webAppUrl = ScriptApp.getService().getUrl();
  } catch (err) {
    Logger.log("Could not detect Web App URL: " + err.toString());
  }

  return {
    email: email,
    isAdminUser: isAdminUser,
    items: items,
    performersList: performersList,
    performerName: performerName,
    dropdownOptions: getDropdownOptions(),
    errorMsg: errorMsg,
    webAppUrl: webAppUrl
  };
}

/**
 * Double-Lock Security Firewall:
 * Locks the door immediately unless BOTH identity and authority check out.
 */
function validateCredentials(email, pin) {
  if (!email || !pin) {
    throw new Error("Credentials missing. Email and PIN required.");
  }
  
  const formattedEmail = email.trim().toLowerCase();
  const pinStr = pin.toString().trim();
  
  // Get spreadsheet instance
  const ss = getMasterSourceSpreadsheet();
  const profilesSheet = ss.getSheetByName("Profiles") || ss.getSheetByName("Profile") || ss.getSheetByName("Sheet1") || ss.getSheetByName("Crosswalk");
  if (!profilesSheet) {
    throw new Error("System Error: Credentials database ledger ('Profiles' or 'Profile') not found in spreadsheet.");
  }
  
  const values = profilesSheet.getDataRange().getValues();
  if (values.length <= 1) {
    throw new Error("I see you are writing from " + email + ", but I don't see that email in our performer records. Reenter your email.");
  }
  
  // Find column indexes strictly by dynamic header strings (column position agnostic)
  const headers = values[0].map(h => h.toString().toLowerCase().trim());
  const emailCol = headers.findIndex(h => h.includes("email") || h.includes("correo"));
  const pinCol = headers.findIndex(h => h.includes("pin") || h.includes("code") || h.includes("c\u00f3digo"));
  
  // Specific header exclusions to avoid collisions
  const nameCol = headers.findIndex(h => (h.includes("name") || h.includes("nombre") || h.includes("fullname") || h.includes("full name")) && 
                                        !h.includes("contact") && !h.includes("emergency") && !h.includes("buddy") && !h.includes("payer") && !h.includes("sponsor"));
                                        
  // Strict matching for Performer ID to avoid matching license strings or item IDs
  const idCol = headers.findIndex(h => h === "id" || h === "performer_id" || h === "performer id" || h === "member id" || h === "member_id" || h === "member" || h === "dancer id" || h === "dancer_id");
  
  if (emailCol === -1 || pinCol === -1) {
    throw new Error("System Error: Credentials sheet headers are incorrectly configured.");
  }
  
  let userRow = null;
  // Deep-cell scanning for email match
  for (let i = 1; i < values.length; i++) {
    const rowEmail = values[i][emailCol].toString().trim().toLowerCase();
    if (rowEmail === formattedEmail) {
      userRow = values[i];
      break;
    }
  }
  
  // 1st Lock: Identity Check
  if (!userRow) {
    throw new Error("I see you are writing from " + email + ", but I don't see that email in our performer records. Reenter your email.");
  }
  
  // 2nd Lock: Authority Check & PIN Matching
  const registeredPin = userRow[pinCol].toString().trim();
  const firstDigit = pinStr.charAt(0);
  
  if (registeredPin !== pinStr) {
    throw new Error("I see you are writing from " + email + ", but I don't see that code associated to that email in our performer records. Carajo, did you forget your code?");
  }
  
  const name = nameCol !== -1 ? userRow[nameCol] : "Performer";
  const performerId = idCol !== -1 ? userRow[idCol] : "TD-UNKNOWN";
  
  // Find gender and title columns dynamically
  const genderCol = headers.findIndex(h => h.includes("gender") || h.includes("g\u00e9nero") || h.includes("sexo"));
  const titleCol = headers.findIndex(h => h.includes("title") || h.includes("t\u00edtulo") || h.includes("role") || h.includes("puesto") || /\brol\b/.test(h));
  
  const gender = genderCol !== -1 ? userRow[genderCol].toString().trim() : "";
  const title = titleCol !== -1 ? userRow[titleCol].toString().trim() : "";
  const isAdminUser = (firstDigit === '3') || (title && (title.toLowerCase().includes('director') || title.toLowerCase().includes('admin')));
  const clearance = isAdminUser ? 'director' : 'performer';
  
  return {
    success: true,
    email: formattedEmail,
    name: name,
    performerId: performerId,
    clearance: clearance,
    gender: gender,
    title: title
  };
}

/**
 * Direct credentials verification endpoint for client UI.
 */
function directValidateCredentials(email, pin) {
  try {
    return validateCredentials(email, pin);
  } catch (error) {
    return {
      success: false,
      error: error.message || error.toString()
    };
  }
}

/**
 * Emails a filtered list of inventory items.
 */
function emailFilteredInventoryList(userEmail, recipientEmail, items, filterType, statusFilter) {
  try {
    if (!recipientEmail) {
      throw new Error("Recipient email is required.");
    }
    
    // Formatting the name from email
    const performerName = formatEmailToName(recipientEmail);
    const subject = `Tradici\u00f3n Inventory Checklist \u2014 ${performerName}`;
    
    let tableRowsHtml = "";
    items.forEach(item => {
      const statusText = item.status || "-";
      let statusColor = "#64748b"; // gray
      if (statusText === "Yes. I got it") statusColor = "#16a34a"; // green
      else if (statusText === "I returned it") statusColor = "#2563eb"; // blue
      else if (statusText === "I never received it.") statusColor = "#dc2626"; // red
      else if (statusText !== "-") statusColor = "#d97706"; // gold
      
      tableRowsHtml += `
        <tr style="border-bottom: 1px solid #e2e8f0;">
          <td style="padding: 12px 10px; font-weight: bold; color: #1e293b;">${item.id || 'N/A'}</td>
          <td style="padding: 12px 10px; color: #334155;">
            <div style="font-weight: 600; color: #0f172a;">${item.description}</div>
            <div style="font-size: 11px; color: #64748b; margin-top: 2px;">Type: ${item.type || 'General'} | Cost: $${item.cost || 'N/A'}</div>
          </td>
          <td style="padding: 12px 10px; font-weight: 600; color: ${statusColor};">${statusText}</td>
          <td style="padding: 12px 10px; color: #475569; font-size: 13px; font-style: italic;">${item.notes || ''}</td>
          <td style="padding: 12px 10px; color: #334155;">${item.location || 'N/A'}</td>
        </tr>
      `;
    });
    
    const filterInfo = `Filtered by Type: <strong>${filterType}</strong> | Status: <strong>${statusFilter}</strong>`;
    
    const body = `
      <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 650px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; padding: 30px; box-shadow: 0 4px 6px rgba(0,0,0,0.05); background-color: #ffffff;">
        <div style="text-align: center; border-bottom: 2px solid #ef4444; padding-bottom: 20px; margin-bottom: 25px;">
          <h2 style="color: #0f172a; margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">Tradici\u00f3n Costume & Prop Checklist</h2>
          <p style="color: #64748b; margin: 5px 0 0 0; font-size: 14px;">Authoritative Performer Ledger</p>
        </div>
        
        <p style="font-size: 16px; color: #1e293b; line-height: 1.6;">
          Hola, <strong>${performerName}</strong>! Below is your inventory checklist filtered and sent from your portal:
        </p>
        
        <div style="background-color: #f8fafc; padding: 10px 15px; border-radius: 8px; font-size: 12px; color: #475569; border: 1px solid #cbd5e1; margin-bottom: 20px;">
          ${filterInfo}
        </div>
        
        <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 14px; margin-bottom: 25px;">
          <thead>
            <tr style="background-color: #f1f5f9; border-bottom: 2px solid #cbd5e1;">
              <th style="padding: 10px; color: #475569; font-weight: 700;">ID</th>
              <th style="padding: 10px; color: #475569; font-weight: 700;">Item Description</th>
              <th style="padding: 10px; color: #475569; font-weight: 700;">Status</th>
              <th style="padding: 10px; color: #475569; font-weight: 700;">Notes</th>
              <th style="padding: 10px; color: #475569; font-weight: 700;">Location</th>
            </tr>
          </thead>
          <tbody>
            ${tableRowsHtml}
          </tbody>
        </table>
        
        <div style="margin-top: 35px; text-align: center; border-top: 1px solid #e2e8f0; padding-top: 20px;">
          <p style="font-size: 12px; color: #94a3b8; margin: 0;">Salsa Guy Richmond, LLC / Tradici&oacute;n Dance Company</p>
          <p style="font-size: 12px; color: #ef4444; font-weight: bold; margin-top: 5px;">Smile, Jesus loves you \ud83d\ude42</p>
        </div>
      </div>
    `;
    
    MailApp.sendEmail({
      to: recipientEmail,
      subject: subject,
      htmlBody: body
    });
    
    return { success: true, message: "Email sent successfully to: " + recipientEmail };
  } catch (error) {
    Logger.log("Error in emailFilteredInventoryList: " + error.toString());
    return { success: false, error: error.message || error.toString() };
  }
}

/**
 * Test function to verify updateItemStatusAndNotes without arguments.
 * You can safely select and run this function in the Apps Script Editor toolbar!
 */
function testUpdateItemStatusAndNotes() {
  try {
    const ss = getInventorySpreadsheet();
    const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
    if (!sheet) {
      Logger.log("Error: Inventory sheet not found.");
      return;
    }
    
    // Try to use row 2 as a safe test row
    const rowNum = 2;
    const values = sheet.getRange(rowNum, 1, 1, sheet.getLastColumn()).getValues()[0];
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const lowerHeaders = headers.map(h => h.toString().toLowerCase().trim());
    const idCol = lowerHeaders.indexOf("id");
    const expectedId = idCol !== -1 ? values[idCol].toString().trim() : "1";
    
    Logger.log("Running updateItemStatusAndNotes test for row 2 (ID: " + expectedId + ")...");
    const result = updateItemStatusAndNotes(rowNum, expectedId, "Yes. I got it", "Test Notes from Editor");
    Logger.log("Test Result: " + JSON.stringify(result));
  } catch (err) {
    Logger.log("Test execution failed: " + err.toString());
  }
}

/**
 * One-time migration function to convert all existing item descriptions in the sheet
 * into =HYPERLINK formulas if they have a picture URL.
 * You can select and run this function once from the Apps Script Editor toolbar!
 */
function migrateDescriptionsToHyperlinks() {
  try {
    const ss = getInventorySpreadsheet();
    const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
    if (!sheet) {
      Logger.log("Error: Inventory database sheet not found.");
      return;
    }
    
    const values = sheet.getDataRange().getValues();
    if (values.length <= 1) {
      Logger.log("No data rows found to migrate.");
      return;
    }
    
    const headers = values[0].map(h => h.toString().toLowerCase().trim());
    const descCol = headers.indexOf("item description");
    let picsCol = headers.indexOf("pics");
    if (picsCol === -1) picsCol = headers.indexOf("pic");
    if (picsCol === -1) picsCol = headers.indexOf("picture");
    
    if (descCol === -1 || picsCol === -1) {
      Logger.log("Error: Required 'Item Description' or 'Pics' columns not found.");
      return;
    }
    
    let migratedCount = 0;
    Logger.log("Starting migration of existing item descriptions to hyperlinks...");
    for (let i = 1; i < values.length; i++) {
      const desc = values[i][descCol].toString().trim();
      const picUrl = values[i][picsCol].toString().trim();
      
      // If it has a pic URL and the description is not already a formula/hyperlink
      if (picUrl && desc && !desc.startsWith("=")) {
        const safeDesc = desc.replace(/"/g, '""');
        sheet.getRange(i + 1, descCol + 1).setFormula(`=HYPERLINK("${picUrl}", "${safeDesc}")`);
        migratedCount++;
      }
    }
    Logger.log("Migration completed! Successfully converted " + migratedCount + " item descriptions to hyperlinks.");
  } catch (err) {
    Logger.log("Migration failed: " + err.toString());
  }
}

/**
 * Diagnostic function to check and log the data validation criteria of the "Type" column.
 * You can select and run this function from the Apps Script Editor toolbar!
 */
function logTypeValidationCriteria() {
  try {
    const ss = getInventorySpreadsheet();
    const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
    if (!sheet) {
      Logger.log("Error: Inventory database sheet not found.");
      return;
    }
    
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const lowerHeaders = headers.map(h => h.toString().toLowerCase().trim());
    let typeCol = lowerHeaders.indexOf("type");
    if (typeCol === -1) typeCol = lowerHeaders.indexOf("types");
    
    if (typeCol === -1) {
      Logger.log("Error: 'Type' column not found.");
      return;
    }
    
    // Check validation on the first few cells of the Type column
    const range = sheet.getRange(2, typeCol + 1);
    const validation = range.getDataValidation();
    if (!validation) {
      Logger.log("No data validation found on Row 2 of the 'Type' column.");
      return;
    }
    
    const criteriaType = validation.getCriteriaType();
    const args = validation.getCriteriaValues();
    Logger.log("Criteria Type: " + criteriaType);
    Logger.log("Criteria Values: " + JSON.stringify(args));
    
    if (criteriaType === SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE) {
      const sourceRange = args[0];
      Logger.log("Validation Range A1 notation: " + sourceRange.getA1Notation());
      Logger.log("Validation Range sheet: " + sourceRange.getSheet().getName());
      Logger.log("Validation Range values: " + JSON.stringify(sourceRange.getValues()));
    } else if (criteriaType === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) {
      Logger.log("Validation List: " + JSON.stringify(args[0]));
    }
  } catch (err) {
    Logger.log("Failed to inspect validation: " + err.toString());
  }
}

/**
 * Diagnostic function to list all sheet names in the spreadsheet.
 */
function listAllSheets() {
  try {
    const ss = getInventorySpreadsheet();
    const sheets = ss.getSheets();
    Logger.log("Sheets in spreadsheet:");
    sheets.forEach(s => Logger.log("- " + s.getName()));
  } catch (err) {
    Logger.log("Failed to list sheets: " + err.toString());
  }
}

/**
 * Diagnostic function to log all validation rules and criteria for every column in the "Inventory" sheet.
 */
function logAllDataValidations() {
  try {
    const ss = getInventorySpreadsheet();
    const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
    if (!sheet) {
      Logger.log("Error: Inventory sheet not found.");
      return;
    }
    
    const lastCol = sheet.getLastColumn();
    const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    Logger.log("=== DATA VALIDATION ANALYSIS ===");
    
    for (let col = 1; col <= lastCol; col++) {
      const headerName = headers[col - 1];
      const cell = sheet.getRange(2, col);
      const validation = cell.getDataValidation();
      if (validation) {
        const criteriaType = validation.getCriteriaType();
        const args = validation.getCriteriaValues();
        Logger.log(`Column ${col} (${headerName}): Validation type = ${criteriaType}`);
        
        if (criteriaType === SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE) {
          const sourceRange = args[0];
          Logger.log(`  -> Range: ${sourceRange.getSheet().getName()}!${sourceRange.getA1Notation()}`);
          Logger.log(`  -> Allowed values: ${JSON.stringify(sourceRange.getValues().flat().filter(Boolean))}`);
        } else if (criteriaType === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) {
          Logger.log(`  -> Allowed values list: ${JSON.stringify(args[0])}`);
        }
      } else {
        Logger.log(`Column ${col} (${headerName}): No validation rule.`);
      }
    }
  } catch (err) {
    Logger.log("Error in logAllDataValidations: " + err.toString());
  }
}

/**
 * Automatically relaxes all data validation rules in the "Inventory" sheet
 * by setting them to "Show warning" instead of "Reject input", preventing
 * hard validation blocking errors.
 */
function relaxAllValidations() {
  try {
    const ss = getInventorySpreadsheet();
    const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
    if (!sheet) {
      Logger.log("Error: Inventory sheet not found.");
      return;
    }
    
    const range = sheet.getDataRange();
    const rules = range.getDataValidations();
    let updatedCount = 0;
    
    for (let r = 0; r < rules.length; r++) {
      for (let c = 0; c < rules[r].length; c++) {
        const rule = rules[r][c];
        if (rule) {
          // If the rule rejects input, copy and rebuild it to allow warning
          if (rule.getAllowInvalid() === false) {
            const builder = rule.copy();
            builder.setAllowInvalid(true);
            sheet.getRange(r + 1, c + 1).setDataValidation(builder.build());
            updatedCount++;
          }
        }
      }
    }
    Logger.log(`Successfully relaxed ${updatedCount} data validation rules to show warnings instead of errors.`);
  } catch (err) {
    Logger.log("Failed to relax validations: " + err.toString());
  }
}

/**
 * Clears all data validation rules in the entire "Inventory" sheet
 * to completely eliminate all "Input must fall within specified range" errors.
 */
function clearAllValidations() {
  try {
    const ss = getInventorySpreadsheet();
    const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
    if (!sheet) {
      Logger.log("Error: Inventory sheet not found.");
      return;
    }
    
    sheet.getDataRange().clearDataValidations();
    Logger.log("Successfully cleared all data validation rules from the entire sheet.");
  } catch (err) {
    Logger.log("Failed to clear validations: " + err.toString());
  }
}

/**
 * Re-creates the Data Validation rules (dropdowns) for the Type and Location columns
 * in the "Inventory" sheet.
 * Filters out invalid hyphens "-", sorts options alphabetically, and ensures 
 * "\\u2014 (Unassigned)" is listed as the default.
 */
function recreateValidations() {
  try {
    const ss = getInventorySpreadsheet();
    const sheet = ss.getSheetByName("Inventory") || ss.getSheets()[0];
    if (!sheet) {
      Logger.log("Error: Inventory sheet not found.");
      return;
    }
    
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const lowerHeaders = headers.map(h => h.toString().toLowerCase().trim());
    
    // Find columns
    let typeCol = lowerHeaders.indexOf("type");
    if (typeCol === -1) typeCol = lowerHeaders.indexOf("types");
    
    const locationCol = lowerHeaders.indexOf("inventory location") !== -1
      ? lowerHeaders.indexOf("inventory location")
      : lowerHeaders.indexOf("location");
      
    const assignedCol = lowerHeaders.indexOf("assigned");
    const sexCol = lowerHeaders.indexOf("sex");
      
    if (typeCol === -1) {
      Logger.log("Warning: Type column not found.");
    }
    if (locationCol === -1) {
      Logger.log("Warning: Location column not found.");
    }
    if (assignedCol === -1) {
      Logger.log("Warning: Assigned column not found.");
    }
    if (sexCol === -1) {
      Logger.log("Warning: Sex column not found.");
    }
    
    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) {
      Logger.log("No data rows found.");
      return;
    }
    
    // 1. Recreate Type Validation
    if (typeCol !== -1) {
      const typeValues = sheet.getRange(2, typeCol + 1, lastRow - 1, 1).getValues().map(r => r[0].toString().trim());
      let uniqueTypes = [...new Set(typeValues)].filter(t => t && t !== "-");
      
      if (uniqueTypes.indexOf("General") === -1) {
        uniqueTypes.push("General");
      }
      uniqueTypes.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
      uniqueTypes.unshift("\u2014 (Unassigned)");
      
      const typeRule = SpreadsheetApp.newDataValidation()
        .requireValueInList(uniqueTypes, true)
        .setAllowInvalid(true)
        .build();
        
      sheet.getRange(2, typeCol + 1, lastRow - 1, 1).setDataValidation(typeRule);
      Logger.log("Type validation recreated with options: " + JSON.stringify(uniqueTypes));
    }
    
    // 2. Recreate Location Validation
    if (locationCol !== -1) {
      const locations = [
        "\u2014 (Unassigned)",
        "Office",
        "Plastic Shed Backyard",
        "Shed Left Wall",
        "Shed Right Wall",
        "Shed Row 1 Floor",
        "Shed Row 2",
        "Shed Row 3",
        "Storage Cabinet",
        "Storage Cabinet Side",
        "With Performer",
        "Wood Shed Backyard"
      ];
      
      const locationRule = SpreadsheetApp.newDataValidation()
        .requireValueInList(locations, true)
        .setAllowInvalid(true)
        .build();
        
      sheet.getRange(2, locationCol + 1, lastRow - 1, 1).setDataValidation(locationRule);
      Logger.log("Location validation recreated with options: " + JSON.stringify(locations));
    }

    // 3. Recreate Assigned Validation
    if (assignedCol !== -1) {
      const performerEmails = [];
      
      // Load all performer emails from Profiles sheet
      try {
        const profilesSS = getMasterSourceSpreadsheet();
        const profilesSheet = profilesSS.getSheetByName("Profiles") || profilesSS.getSheetByName("Profile") || profilesSS.getSheetByName("Sheet1") || profilesSS.getSheetByName("Crosswalk");
        if (profilesSheet) {
          const profileValues = profilesSheet.getDataRange().getValues();
          if (profileValues.length > 1) {
            const profileHeaders = profileValues[0].map(h => h.toString().toLowerCase().trim());
            const emailCol = profileHeaders.findIndex(h => h.includes("email") || h.includes("correo"));
            if (emailCol !== -1) {
              for (let i = 1; i < profileValues.length; i++) {
                const email = profileValues[i][emailCol].toString().trim().toLowerCase();
                if (email && performerEmails.indexOf(email) === -1) {
                  performerEmails.push(email);
                }
              }
            }
          }
        }
      } catch (e) {
        Logger.log("Failed to load performer list for validation: " + e.toString());
      }
      
      // Sort emails alphabetically
      performerEmails.sort();
      
      // Add standard options like "AVAILABLE" and "\u2014 (Unassigned)"
      if (performerEmails.indexOf("AVAILABLE") === -1) {
        performerEmails.unshift("AVAILABLE");
      }
      performerEmails.unshift("\u2014 (Unassigned)");
      
      const assignedRule = SpreadsheetApp.newDataValidation()
        .requireValueInList(performerEmails, true)
        .setAllowInvalid(true)
        .build();
        
      sheet.getRange(2, assignedCol + 1, lastRow - 1, 1).setDataValidation(assignedRule);
      Logger.log("Assigned validation recreated with options: " + JSON.stringify(performerEmails));
    }
    
    // 4. Recreate Sex Validation
    if (sexCol !== -1) {
      const sexOptions = [
        "\u2014 (Not Set)",
        "All",
        "Boy",
        "Girl",
        "Man",
        "Woman"
      ];
      
      const sexRule = SpreadsheetApp.newDataValidation()
        .requireValueInList(sexOptions, true)
        .setAllowInvalid(true)
        .build();
        
      sheet.getRange(2, sexCol + 1, lastRow - 1, 1).setDataValidation(sexRule);
      Logger.log("Sex validation recreated with options: " + JSON.stringify(sexOptions));
    }
    
    Logger.log("Successfully recreated dropdown validation lists for Type, Location, Assigned, and Sex.");
  } catch (err) {
    Logger.log("Error in recreateValidations: " + err.toString());
  }
}

