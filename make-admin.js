/**
 * Local-only utility script to set admin custom claims on a Firebase Auth account.
 * DO NOT deploy, commit with secrets, or host this file publicly.
 * 
 * Usage:
 * 1. Place serviceAccountKey.json in the same directory (keep it private!).
 * 2. Run: node make-admin.js
 * 3. Delete serviceAccountKey.json after completion.
 */

const fs = require("fs");
const path = require("path");
const { initializeApp, cert } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");

const TARGET_ADMIN_UID = "WWG6yr4SI0ZZ8JdzBMTRy0o1gyb2";
const SERVICE_ACCOUNT_PATH = path.join(__dirname, "serviceAccountKey.json");

async function assignAdminClaim() {
  if (!fs.existsSync(SERVICE_ACCOUNT_PATH)) {
    console.error("❌ Error: serviceAccountKey.json not found in current directory.");
    console.error("Please place your Firebase service account private key file at:", SERVICE_ACCOUNT_PATH);
    process.exit(1);
  }

  try {
    const serviceAccount = JSON.parse(fs.readFileSync(SERVICE_ACCOUNT_PATH, "utf8"));

    const app = initializeApp({
      credential: cert(serviceAccount)
    });

    const auth = getAuth(app);

    console.log(`Setting admin: true custom claim for UID: ${TARGET_ADMIN_UID}...`);
    
    // Set custom user claims
    await auth.setCustomUserClaims(TARGET_ADMIN_UID, { admin: true });

    // Verify claim was set
    const user = await auth.getUser(TARGET_ADMIN_UID);
    console.log("✅ Success! Custom claim applied successfully.");
    console.log("User Email:", user.email);
    console.log("Custom Claims:", user.customClaims);
    console.log("\n⚠️ Reminder: In client apps, refresh the ID token with getIdTokenResult(true) to load the new claim.");
  } catch (error) {
    console.error("❌ Failed to set admin claim:", error.message);
    process.exit(1);
  }
}

assignAdminClaim();
