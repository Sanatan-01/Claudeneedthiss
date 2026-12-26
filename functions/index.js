/**
 * Sanatan Puja Samagri Bhandar - Cloud Functions (v2)
 * Secure backend operations for products, loyalty points, purchases, and redemptions.
 */

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

// Safe initialization of Firebase Admin SDK
if (!getApps().length) {
  initializeApp();
}

const db = getFirestore();

/**
 * Security helper to verify caller has authenticated admin custom claim.
 */
function requireAdmin(request) {
  if (!request.auth) {
    throw new HttpsError(
      "unauthenticated",
      "Authentication required. Please sign in as an administrator."
    );
  }

  const t = request.auth.token;
  const verifiedAdminEmail = t.email_verified === true && [
    "richest14y@gmail.com",
    "pratikis3rd@gmail.com",
    "pujasamagrisanatan@gmail.com",
  ].includes(String(t.email || "").toLowerCase());
  if (t.admin !== true && !verifiedAdminEmail && request.auth.uid !== "WWG6yr4SI0ZZ8JdzBMTRy0o1gyb2") {
    throw new HttpsError(
      "permission-denied",
      "Access denied. Administrator privileges are required for this action."
    );
  }
}

/**
 * 1. createDevotee
 * Initializes a new devotee document when a customer registers or when admin registers them.
 */
exports.createDevotee = onCall(async (request) => {
  const { uid, name, email } = request.data || {};

  if (!uid || typeof uid !== "string") {
    throw new HttpsError("invalid-argument", "Valid user UID is required.");
  }

  // Caller must be either the user themselves or an admin
  const isSelf = request.auth && request.auth.uid === uid;
  const isAdmin = request.auth && request.auth.token && request.auth.token.admin === true;

  if (!isSelf && !isAdmin) {
    throw new HttpsError(
      "permission-denied",
      "You can only initialize your own devotee account."
    );
  }

  const devoteeRef = db.collection("devotees").doc(uid);
  const devoteeDoc = await devoteeRef.get();

  if (devoteeDoc.exists) {
    // If devotee already exists, only update metadata without resetting points/totalSpending
    await devoteeRef.update({
      name: name || devoteeDoc.data().name || "Devotee",
      email: email || devoteeDoc.data().email || "",
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { success: true, message: "Devotee profile updated", uid };
  }

  // Create new devotee profile with 0 points and 0 totalSpending
  const newDevotee = {
    uid: uid,
    name: (name && typeof name === "string") ? name.trim() : "Devotee",
    email: (email && typeof email === "string") ? email.trim() : "",
    points: 0,
    totalSpending: 0,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };

  await devoteeRef.set(newDevotee);
  return { success: true, message: "Devotee profile created successfully", uid };
});

/**
 * 2. createProduct
 * Creates a new product in Firestore. Admin only.
 */
exports.createProduct = onCall(async (request) => {
  requireAdmin(request);

  const { name, price, category, description, image, emoji } = request.data || {};

  if (!name || typeof name !== "string" || name.trim().length === 0) {
    throw new HttpsError("invalid-argument", "Product name is required.");
  }

  const numPrice = Number(price);
  if (isNaN(numPrice) || numPrice < 0) {
    throw new HttpsError("invalid-argument", "A valid non-negative price is required.");
  }

  if (!category || typeof category !== "string") {
    throw new HttpsError("invalid-argument", "Product category is required.");
  }

  const newProduct = {
    name: name.trim(),
    price: Math.round(numPrice),
    category: category.trim(),
    description: (description && typeof description === "string") ? description.trim() : "",
    image: (image && typeof image === "string") ? image.trim() : "",
    emoji: (emoji && typeof emoji === "string") ? emoji.trim() : "🪔",
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };

  const productRef = await db.collection("products").add(newProduct);

  return {
    success: true,
    message: "Product created successfully.",
    productId: productRef.id,
  };
});

/**
 * 3. updateProduct
 * Updates an existing product. Admin only.
 */
exports.updateProduct = onCall(async (request) => {
  requireAdmin(request);

  const { productId, name, price, category, description, image, emoji } = request.data || {};

  if (!productId || typeof productId !== "string") {
    throw new HttpsError("invalid-argument", "Valid product ID is required.");
  }

  if (!name || typeof name !== "string" || name.trim().length === 0) {
    throw new HttpsError("invalid-argument", "Product name is required.");
  }

  const numPrice = Number(price);
  if (isNaN(numPrice) || numPrice < 0) {
    throw new HttpsError("invalid-argument", "A valid non-negative price is required.");
  }

  if (!category || typeof category !== "string") {
    throw new HttpsError("invalid-argument", "Product category is required.");
  }

  const productRef = db.collection("products").doc(productId);
  const docSnap = await productRef.get();

  if (!docSnap.exists) {
    throw new HttpsError("not-found", `Product with ID ${productId} does not exist.`);
  }

  const updatedData = {
    name: name.trim(),
    price: Math.round(numPrice),
    category: category.trim(),
    description: (description && typeof description === "string") ? description.trim() : "",
    image: (image && typeof image === "string") ? image.trim() : "",
    emoji: (emoji && typeof emoji === "string") ? emoji.trim() : "🪔",
    updatedAt: FieldValue.serverTimestamp(),
  };

  await productRef.update(updatedData);

  return {
    success: true,
    message: "Product updated successfully.",
    productId,
  };
});

/**
 * 4. deleteProduct
 * Deletes a product. Admin only.
 */
exports.deleteProduct = onCall(async (request) => {
  requireAdmin(request);

  const { productId } = request.data || {};

  if (!productId || typeof productId !== "string") {
    throw new HttpsError("invalid-argument", "Valid product ID is required.");
  }

  const productRef = db.collection("products").doc(productId);
  const docSnap = await productRef.get();

  if (!docSnap.exists) {
    throw new HttpsError("not-found", `Product with ID ${productId} does not exist.`);
  }

  await productRef.delete();

  return {
    success: true,
    message: "Product deleted successfully.",
    productId,
  };
});

/**
 * 5. recordPurchase
 * Records a purchase for a devotee in an atomic Firestore transaction.
 * Automatically recalculates total spending and awards 1 point per NPR 1,000 spent.
 * Admin only.
 */
exports.recordPurchase = onCall(async (request) => {
  requireAdmin(request);

  const { userId, amount, items, note } = request.data || {};

  if (!userId || typeof userId !== "string") {
    throw new HttpsError("invalid-argument", "Valid devotee UID is required.");
  }

  const purchaseAmount = Number(amount);
  if (isNaN(purchaseAmount) || purchaseAmount <= 0) {
    throw new HttpsError("invalid-argument", "Purchase amount must be a positive number.");
  }

  const devoteeRef = db.collection("devotees").doc(userId);
  const purchasesCol = db.collection("purchases");

  const result = await db.runTransaction(async (transaction) => {
    const devoteeDoc = await transaction.get(devoteeRef);

    let devoteeData = devoteeDoc.exists ? devoteeDoc.data() : null;
    if (!devoteeData) {
      // Initialize devotee on the fly if missing
      devoteeData = {
        uid: userId,
        name: "Devotee",
        email: "",
        totalSpending: 0,
        points: 0,
      };
    }

    const oldTotalSpending = Number(devoteeData.totalSpending) || 0;
    const oldPoints = Number(devoteeData.points) || 0;

    // Server-side calculation:
    // Every NPR 1,000 spent = 1 Sanatan Point
    const newTotalSpending = oldTotalSpending + purchaseAmount;
    const newLifetimePoints = Math.floor(newTotalSpending / 1000);
    const oldLifetimePoints = Math.floor(oldTotalSpending / 1000);
    const pointsEarned = Math.max(0, newLifetimePoints - oldLifetimePoints);
    const newCurrentPoints = oldPoints + pointsEarned;

    // Update devotee record
    transaction.set(
      devoteeRef,
      {
        totalSpending: newTotalSpending,
        points: newCurrentPoints,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    // Create purchase record
    const newPurchaseRef = purchasesCol.doc();
    transaction.set(newPurchaseRef, {
      userId: userId,
      devoteeName: devoteeData.name || "Devotee",
      devoteeEmail: devoteeData.email || "",
      amount: purchaseAmount,
      items: Array.isArray(items) ? items : (items ? [items] : []),
      note: (note && typeof note === "string") ? note.trim() : "",
      pointsEarned: pointsEarned,
      createdAt: FieldValue.serverTimestamp(),
    });

    return {
      purchaseId: newPurchaseRef.id,
      pointsEarned,
      newTotalSpending,
      newPoints: newCurrentPoints,
      oldPoints,
    };
  });

  return {
    success: true,
    message: `Purchase of NPR ${purchaseAmount.toLocaleString()} recorded. Earned ${result.pointsEarned} Sanatan Points.`,
    ...result,
  };
});

/**
 * 6. redeemPoints
 * Redeems Sanatan Points for a devotee inside an atomic transaction.
 * Checks that the devotee has sufficient points.
 * Admin only.
 */
exports.redeemPoints = onCall(async (request) => {
  requireAdmin(request);

  const { userId, points, note } = request.data || {};

  if (!userId || typeof userId !== "string") {
    throw new HttpsError("invalid-argument", "Valid devotee UID is required.");
  }

  const redeemQty = parseInt(points, 10);
  if (isNaN(redeemQty) || redeemQty <= 0) {
    throw new HttpsError("invalid-argument", "Points to redeem must be a positive integer.");
  }

  const devoteeRef = db.collection("devotees").doc(userId);
  const redemptionsCol = db.collection("redemptions");

  const result = await db.runTransaction(async (transaction) => {
    const devoteeDoc = await transaction.get(devoteeRef);

    if (!devoteeDoc.exists) {
      throw new HttpsError("not-found", "Devotee profile not found.");
    }

    const devoteeData = devoteeDoc.data();
    const currentPoints = Number(devoteeData.points) || 0;

    if (redeemQty > currentPoints) {
      throw new HttpsError(
        "failed-precondition",
        `Insufficient points! Devotee has ${currentPoints} Sanatan Points, but attempted to redeem ${redeemQty} points.`
      );
    }

    const newPoints = currentPoints - redeemQty;

    // Update devotee points
    transaction.update(devoteeRef, {
      points: newPoints,
      updatedAt: FieldValue.serverTimestamp(),
    });

    // Create redemption record
    const newRedemptionRef = redemptionsCol.doc();
    transaction.set(newRedemptionRef, {
      userId: userId,
      devoteeName: devoteeData.name || "Devotee",
      points: redeemQty,
      note: (note && typeof note === "string") ? note.trim() : "Redeemed at store",
      createdAt: FieldValue.serverTimestamp(),
    });

    return {
      redemptionId: newRedemptionRef.id,
      pointsRedeemed: redeemQty,
      remainingPoints: newPoints,
    };
  });

  return {
    success: true,
    message: `Successfully redeemed ${result.pointsRedeemed} Sanatan Points. Remaining: ${result.remainingPoints} points.`,
    ...result,
  };
});
