/**
 * Sanatan Puja Samagri Bhandar - Customer Website Application
 * Full-stack e-commerce and loyalty client using Firebase Web SDK 12.2.1
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.2.1/firebase-app.js";
import { 
  getAuth, 
  onAuthStateChanged, 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signOut,
  updateProfile,
  GoogleAuthProvider,
  signInWithPopup
} from "https://www.gstatic.com/firebasejs/12.2.1/firebase-auth.js";
import { 
  getFirestore, 
  collection, 
  getDocs, 
  doc, 
  getDoc,
  setDoc,
  query,
  where,
  orderBy,
  serverTimestamp 
} from "https://www.gstatic.com/firebasejs/12.2.1/firebase-firestore.js";
import { 
  getFunctions, 
  httpsCallable 
} from "https://www.gstatic.com/firebasejs/12.2.1/firebase-functions.js";
import { 
  getAnalytics, 
  isSupported as isAnalyticsSupported 
} from "https://www.gstatic.com/firebasejs/12.2.1/firebase-analytics.js";

// ==========================================
// 1. Firebase Configuration & Initialization
// ==========================================
import configJson from "../firebase-applet-config.json";

export const firebaseConfig = {
  apiKey: configJson.apiKey,
  authDomain: configJson.authDomain,
  projectId: configJson.projectId,
  storageBucket: configJson.storageBucket,
  messagingSenderId: configJson.messagingSenderId,
  appId: configJson.appId,
  measurementId: configJson.measurementId || ""
};

export const app = initializeApp(firebaseConfig);
export let analytics = null;
if (firebaseConfig.measurementId && typeof window !== "undefined") {
  isAnalyticsSupported().then((supported) => {
    if (supported) {
      analytics = getAnalytics(app);
    }
  }).catch((err) => {
    console.debug("Firebase Analytics initialization notice:", err?.message || err);
  });
}

export const auth = getAuth(app);
// Use customized databaseId if configured in firebase-applet-config.json
export const db = configJson.firestoreDatabaseId && configJson.firestoreDatabaseId !== "(default)"
  ? getFirestore(app, configJson.firestoreDatabaseId)
  : getFirestore(app);
export const functions = getFunctions(app, "asia-southeast1");

// Callable functions
const createDevoteeFunc = httpsCallable(functions, "createDevotee");

// Business Constants
const WHATSAPP_PHONE = "9779869369722";
const STORE_NAME = "Sanatan Puja Samagri Bhandar";
const STORE_LOCATION = "Sunwal-12, Bhumahi, Nepal";

// Sample products removed per user request. Products are loaded from Cloud Firestore.
export const DEFAULT_PRODUCTS = [];

// Application State
let activeProducts = [];
let currentCategory = "All";
let searchQuery = "";
let cart = JSON.parse(localStorage.getItem("sanatan_cart") || "[]");
let currentUser = null;
let currentDevoteeProfile = null;
let currentPage = "home";

// ==========================================
// SPA Multi-Page Web App Navigation
// ==========================================
window.navigateToPage = (pageId, pushState = true) => {
  const validPages = ["home", "shop", "points", "cart", "account"];
  if (pageId === "loyalty") pageId = "points";
  if (!validPages.includes(pageId)) pageId = "home";

  currentPage = pageId;

  // Toggle page visibility
  document.querySelectorAll(".app-page").forEach((page) => {
    page.classList.remove("active");
  });
  const target = document.getElementById(`page-${pageId}`);
  if (target) {
    target.classList.add("active");
  }

  // Update navigation active states
  document.querySelectorAll(".nav-page-link").forEach((link) => {
    link.classList.toggle("active", link.dataset.page === pageId);
  });
  document.querySelectorAll(".mobile-nav-item, .bottom-nav-item").forEach((link) => {
    link.classList.toggle("active", link.dataset.page === pageId);
  });

  // Update URL hash
  if (pushState && window.location.hash !== `#${pageId}`) {
    window.location.hash = pageId;
  }

  // Page-specific updates
  if (pageId === "shop") {
    renderProducts();
    updateShopFloatingCartBar();
  } else {
    const floatingBar = document.getElementById("shop-cart-floating-bar");
    if (floatingBar) floatingBar.classList.remove("active");
  }

  if (pageId === "cart") {
    renderCartPage();
  } else if (pageId === "account") {
    renderAccountPage();
  } else if (pageId === "points") {
    updateDevoteeUI(currentDevoteeProfile);
  }

  window.scrollTo({ top: 0, behavior: "smooth" });
};

// ==========================================
// Admin Shortcut & Role Detection Helpers
// ==========================================
let logoTaps = [];

window.handleLogoTap = (e) => {
  const now = Date.now();
  logoTaps = logoTaps.filter(t => now - t < 1200);
  logoTaps.push(now);

  if (logoTaps.length >= 3) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    logoTaps = [];
    showToast("🔑 Admin shortcut detected! Opening Admin Portal...", "success");
    setTimeout(() => {
      window.location.href = "/admin.html";
    }, 450);
    return false;
  }

  window.navigateToPage('home');
};

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function isUserAdmin(user) {
  if (!user || !user.email) return false;
  const emailLower = user.email.toLowerCase();
  return (
    emailLower === "pratikis3rd@gmail.com" ||
    emailLower === "pujasamagrisanatan@gmail.com" ||
    emailLower === "richest14y@gmail.com"
  );
}

// ==========================================
// 2. Toast Notification Helper
// ==========================================
export function showToast(message, type = "normal") {
  const container = document.getElementById("toast-container");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `toast ${type === "error" ? "toast-error" : type === "success" ? "toast-success" : ""}`;
  
  const icon = type === "error" ? "❌" : type === "success" ? "✅" : "🪔";
  toast.innerHTML = `<span>${icon}</span><span>${esc(message)}</span>`;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(10px)";
    toast.style.transition = "all 0.3s ease";
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

// ==========================================
// 3. Products Fetching & Rendering
// ==========================================
export async function loadProducts() {
  const grid = document.getElementById("products-grid");
  if (!grid) return;

  try {
    const querySnapshot = await getDocs(collection(db, "products"));
    if (!querySnapshot.empty) {
      const fetched = [];
      querySnapshot.forEach((docSnap) => {
        fetched.push({ id: docSnap.id, ...docSnap.data() });
      });
      activeProducts = fetched;
    } else {
      activeProducts = [...DEFAULT_PRODUCTS];
    }
  } catch (error) {
    console.warn("Notice: Firestore products fetch used fallback sample items.", error.message);
    activeProducts = [...DEFAULT_PRODUCTS];
  }

  renderProducts();
}

export function renderProducts() {
  const grid = document.getElementById("products-grid");
  if (!grid) return;

  const filtered = activeProducts.filter((product) => {
    const matchesCategory = currentCategory === "All" || product.category === currentCategory;
    const matchesSearch = !searchQuery || 
      product.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (product.description && product.description.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesCategory && matchesSearch;
  });

  if (filtered.length === 0) {
    const isFiltered = searchQuery || currentCategory !== "All";
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 3.5rem 1rem; background: var(--bg-card); border-radius: var(--radius-md); border: 1px solid var(--border-subtle);">
        <div style="font-size: 3rem; margin-bottom: 0.75rem;">🪔</div>
        <h3 style="font-family: var(--font-serif); font-size: 1.25rem; color: var(--crimson-dark); margin-bottom: 0.4rem;">
          ${isFiltered ? `No puja samagri found for "${searchQuery || currentCategory}"` : "Product Catalog is Empty"}
        </h3>
        <p style="color: var(--text-muted); font-size: 0.95rem; max-width: 480px; margin: 0 auto 1.25rem;">
          ${isFiltered 
            ? "Try selecting another category or searching for a different item name." 
            : "Check back soon for freshly consecrated ritual items and authentic samagri."}
        </p>
        <button class="btn btn-primary btn-sm" onclick="resetProductFilters()">Browse All Items</button>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map((item) => {
    const visual = item.image 
      ? `<img src="${esc(item.image)}" alt="${esc(item.name)}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.style.display='none'; this.nextElementSibling.style.display='block';">
         <span class="product-emoji" style="display:none;">${esc(item.emoji || "🪔")}</span>`
      : `<span class="product-emoji">${esc(item.emoji || "🪔")}</span>`;

    return `
      <div class="product-card">
        <div class="product-visual">
          ${visual}
        </div>
        <div class="product-card-body">
          <div class="product-category-tag">${esc(item.category || "Puja Items")}</div>
          <h3 class="product-title">${esc(item.name)}</h3>
          <p class="product-desc">${esc(item.description || "Authentic devotional item for worship and rituals.")}</p>
          <div class="product-pricing-action">
            <div class="product-price">NPR ${Number(item.price).toLocaleString()}</div>
            <button class="btn btn-primary btn-sm add-cart-btn" data-id="${item.id}" onclick="window.addToCart('${item.id}')">
              <span>+ Add</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }).join("");
}

window.resetProductFilters = () => {
  currentCategory = "All";
  searchQuery = "";
  const searchInput = document.getElementById("search-input");
  if (searchInput) searchInput.value = "";
  
  document.querySelectorAll(".category-tab").forEach(tab => {
    tab.classList.toggle("active", tab.dataset.category === "All");
  });
  renderProducts();
};

// ==========================================
// 4. Cart Management
// ==========================================
export function saveCart() {
  localStorage.setItem("sanatan_cart", JSON.stringify(cart));
  updateCartBadge();
  renderCartDrawer();
  renderCartPage();
  updateShopFloatingCartBar();
}

let shopFloatingBarDismissed = false;

window.dismissShopFloatingCartBar = (e) => {
  if (e) {
    e.stopPropagation();
    e.preventDefault();
  }
  shopFloatingBarDismissed = true;
  const bar = document.getElementById("shop-cart-floating-bar");
  if (bar) {
    bar.classList.remove("active");
  }
};

export function updateShopFloatingCartBar() {
  const bar = document.getElementById("shop-cart-floating-bar");
  const countEl = document.getElementById("shop-floating-count");
  const totalEl = document.getElementById("shop-floating-total");
  if (!bar) return;

  const count = cart.reduce((sum, item) => sum + item.quantity, 0);
  const total = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);

  if (count > 0 && currentPage === "shop" && !shopFloatingBarDismissed) {
    if (countEl) countEl.textContent = count;
    if (totalEl) totalEl.textContent = `NPR ${total.toLocaleString()}`;
    bar.classList.add("active");
  } else {
    bar.classList.remove("active");
  }
}

export function renderCartPage() {
  const container = document.getElementById("cart-page-items-container");
  const subtotalEl = document.getElementById("cart-page-subtotal");
  const pointsEarnEl = document.getElementById("cart-page-points-earn");
  const totalEl = document.getElementById("cart-page-total");
  const checkoutBtn = document.getElementById("cart-page-whatsapp-btn");
  const nameInput = document.getElementById("cart-customer-name");
  const phoneInput = document.getElementById("cart-customer-phone");
  const addressInput = document.getElementById("cart-delivery-address");

  // Autofill user details if available and field is untouched
  if (nameInput && !nameInput.value) {
    nameInput.value = currentDevoteeProfile?.name || (currentUser ? currentUser.displayName : "") || "";
  }
  if (phoneInput && !phoneInput.value && currentDevoteeProfile?.phone) {
    phoneInput.value = currentDevoteeProfile.phone;
  }
  if (addressInput && !addressInput.value && currentDevoteeProfile?.defaultAddress) {
    addressInput.value = currentDevoteeProfile.defaultAddress;
  }

  if (!container) return;

  if (cart.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 3rem 1rem; color: var(--text-muted);">
        <div style="font-size: 3rem; margin-bottom: 0.75rem;">🪔</div>
        <h4 style="font-size: 1.15rem; color: var(--text-main); margin-bottom: 0.35rem;">Your Puja Cart is Empty</h4>
        <p style="font-size: 0.9rem; max-width: 320px; margin: 0 auto 1.25rem;">Explore authentic puja items, brass diyas, and festival kits.</p>
        <button class="btn btn-primary" onclick="window.navigateToPage('shop')">
          Browse Puja Catalog 🪔
        </button>
      </div>
    `;
    if (subtotalEl) subtotalEl.textContent = "NPR 0";
    if (pointsEarnEl) pointsEarnEl.textContent = "~0 Points";
    if (totalEl) totalEl.textContent = "NPR 0";
    if (checkoutBtn) checkoutBtn.disabled = true;
    return;
  }

  if (checkoutBtn) checkoutBtn.disabled = false;

  const total = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const pointsEst = Math.floor(total / 1000);

  container.innerHTML = cart.map((item) => {
    const thumb = item.image 
      ? `<img src="${esc(item.image)}" alt="${esc(item.name)}" class="cart-item-img" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
         <div class="cart-item-img" style="display:none; align-items:center; justify-content:center; font-size:1.6rem;">${esc(item.emoji || "🪔")}</div>`
      : `<div class="cart-item-img" style="display:flex; align-items:center; justify-content:center; font-size:1.6rem;">${esc(item.emoji || "🪔")}</div>`;

    return `
      <div class="cart-item" style="padding: 1rem 0;">
        ${thumb}
        <div class="cart-item-details">
          <strong style="font-size: 1rem;">${esc(item.name)}</strong>
          <div style="font-size: 0.82rem; color: var(--text-muted); margin-top: 0.15rem;">
            NPR ${item.price.toLocaleString()} each • <span style="color: var(--gold-dark);">${esc(item.category || "Samagri")}</span>
          </div>
        </div>
        <div class="cart-item-qty-controls">
          <button class="qty-btn" onclick="window.changeCartQty('${item.id}', -1)" title="Decrease quantity">-</button>
          <span style="font-weight: 700; min-width: 22px; text-align: center; font-size: 0.95rem;">${esc(item.quantity)}</span>
          <button class="qty-btn" onclick="window.changeCartQty('${item.id}', 1)" title="Increase quantity">+</button>
        </div>
        <div style="font-weight: 700; font-size: 1rem; min-width: 70px; text-align: right; color: var(--crimson);">
          NPR ${(item.price * item.quantity).toLocaleString()}
        </div>
        <button onclick="window.removeFromCart('${item.id}')" title="Remove item" style="color: var(--danger); font-size: 1.1rem; padding: 0.25rem 0.5rem; border-radius: 6px;">
          &times;
        </button>
      </div>
    `;
  }).join("");

  if (subtotalEl) subtotalEl.textContent = `NPR ${total.toLocaleString()}`;
  if (pointsEarnEl) pointsEarnEl.textContent = `~${pointsEst} Point${pointsEst === 1 ? "" : "s"}`;
  if (totalEl) totalEl.textContent = `NPR ${total.toLocaleString()}`;
}

window.detectLocationForCartPage = () => {
  const btn = document.getElementById("cart-detect-loc-btn");
  const addressInput = document.getElementById("cart-delivery-address");
  if (!addressInput) return;

  if (!navigator.geolocation) {
    showToast("Geolocation is not supported by your browser.", "error");
    return;
  }

  if (btn) {
    btn.innerHTML = `<span class="spinner spinner-dark"></span> Detecting...`;
    btn.disabled = true;
  }

  navigator.geolocation.getCurrentPosition(
    async (position) => {
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;
      try {
        const resp = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=18&addressdetails=1`,
          { headers: { "Accept-Language": "en,ne" } }
        );
        if (resp.ok) {
          const data = await resp.json();
          if (data && data.display_name) {
            addressInput.value = data.display_name;
            showToast("Location detected and filled!", "success");
            return;
          }
        }
        addressInput.value = `Location detected (${lat.toFixed(4)}, ${lon.toFixed(4)}) — please confirm address.`;
        showToast("Location detected — please confirm your address.", "normal");
      } catch (err) {
        addressInput.value = `Location detected (${lat.toFixed(4)}, ${lon.toFixed(4)}) — please confirm address.`;
        showToast("Location detected — please confirm your address.", "normal");
      } finally {
        if (btn) {
          btn.innerHTML = `📍 Auto-Detect`;
          btn.disabled = false;
        }
      }
    },
    (error) => {
      console.warn("Geolocation error:", error);
      showToast("Unable to detect location. Please type your address.", "error");
      if (btn) {
        btn.innerHTML = `📍 Auto-Detect`;
        btn.disabled = false;
      }
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
};

window.submitWhatsAppOrderFromCartPage = () => {
  if (cart.length === 0) {
    showToast("Your cart is empty!", "error");
    return;
  }

  const nameInput = document.getElementById("cart-customer-name");
  const phoneInput = document.getElementById("cart-customer-phone");
  const addressInput = document.getElementById("cart-delivery-address");

  const name = nameInput ? nameInput.value.trim() : "";
  const phone = phoneInput ? phoneInput.value.trim() : "";
  const address = addressInput ? addressInput.value.trim() : "";

  if (!name) {
    showToast("Please enter your full name.", "error");
    nameInput?.focus();
    return;
  }

  if (!address) {
    showToast("Please enter your delivery address.", "error");
    addressInput?.focus();
    return;
  }

  const total = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const itemsText = cart
    .map((item, index) => `${index + 1}. ${item.name} (${item.emoji || "🪔"}) x ${item.quantity} = NPR ${item.price * item.quantity}`)
    .join("\n");

  const message = 
`🙏 *NEW ORDER - SANATAN PUJA SAMAGRI BHANDAR* 🙏
📍 *Store:* Sunwal-12, Bhumahi, Nepal

👤 *Customer Details:*
• Name: ${name}
• Phone: ${phone || "Not provided"}
• Delivery Address: ${address}

📦 *Items Ordered:*
${itemsText}

💰 *Total Amount:* NPR ${total.toLocaleString()}
⭐ *Loyalty Estimate:* Earns ~${Math.floor(total / 1000)} Sanatan Points!

Please confirm my order and let me know the delivery schedule. Thank you!`;

  const encodedMsg = encodeURIComponent(message);
  const waUrl = `https://wa.me/${WHATSAPP_PHONE}?text=${encodedMsg}`;

  // Log order in local order history for Account page
  const orderRecord = {
    userId: currentUser ? currentUser.uid : "guest",
    customerName: name,
    phone: phone,
    deliveryAddress: address,
    items: [...cart],
    totalAmount: total,
    status: "Submitted via WhatsApp",
    createdAt: new Date().toISOString()
  };

  try {
    const recentOrders = JSON.parse(localStorage.getItem("sanatan_recent_orders") || "[]");
    recentOrders.unshift(orderRecord);
    localStorage.setItem("sanatan_recent_orders", JSON.stringify(recentOrders.slice(0, 10)));
  } catch (e) {}

  if (currentUser) {
    setDoc(doc(collection(db, "orders")), {
      ...orderRecord,
      createdAt: serverTimestamp()
    }).catch(e => console.warn("Order log note:", e.message));
  }

  window.open(waUrl, "_blank");
  showToast("Opening WhatsApp with your order...", "success");
};

export function updateCartBadge() {
  const totalCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const badges = document.querySelectorAll(".cart-count-badge");
  badges.forEach((b) => {
    b.textContent = totalCount;
    b.style.display = totalCount > 0 ? "flex" : "none";
  });
}

window.addToCart = (productId) => {
  const product = activeProducts.find((p) => p.id === productId);
  if (!product) return;

  const existing = cart.find((i) => i.id === productId);
  if (existing) {
    existing.quantity += 1;
  } else {
    cart.push({
      id: product.id,
      name: product.name,
      price: product.price,
      image: product.image || "",
      emoji: product.emoji || "🪔",
      category: product.category,
      quantity: 1
    });
  }

  saveCart();
  showToast(`Added "${product.name}" to cart`, "success");
};

window.changeCartQty = (productId, delta) => {
  const itemIndex = cart.findIndex((i) => i.id === productId);
  if (itemIndex === -1) return;

  cart[itemIndex].quantity += delta;
  if (cart[itemIndex].quantity <= 0) {
    cart.splice(itemIndex, 1);
  }

  saveCart();
};

window.removeFromCart = (productId) => {
  cart = cart.filter((i) => i.id !== productId);
  saveCart();
  showToast("Item removed from cart.");
};

window.clearCart = () => {
  if (cart.length === 0) return;
  if (confirm("Are you sure you want to clear your cart?")) {
    cart = [];
    saveCart();
    showToast("Cart cleared.");
  }
};

export function renderCartDrawer() {
  const container = document.getElementById("cart-items-container");
  const subtotalEl = document.getElementById("cart-subtotal");
  const totalEl = document.getElementById("cart-total");
  const checkoutBtn = document.getElementById("whatsapp-checkout-btn");

  if (!container) return;

  if (cart.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 3rem 1rem; color: var(--text-muted);">
        <div style="font-size: 2.5rem; margin-bottom: 0.5rem;">🪔</div>
        <p style="font-weight: 600; font-size: 1rem; color: var(--text-main);">Your cart is empty</p>
        <p style="font-size: 0.85rem; margin-top: 0.25rem;">Select authentic puja items to get started.</p>
      </div>
    `;
    if (subtotalEl) subtotalEl.textContent = "NPR 0";
    if (totalEl) totalEl.textContent = "NPR 0";
    if (checkoutBtn) checkoutBtn.disabled = true;
    return;
  }

  if (checkoutBtn) checkoutBtn.disabled = false;

  const total = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);

  container.innerHTML = cart.map((item) => {
    const thumb = item.image 
      ? `<img src="${esc(item.image)}" alt="${esc(item.name)}" class="cart-item-img" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
         <div class="cart-item-img" style="display:none; align-items:center; justify-content:center; font-size:1.5rem;">${esc(item.emoji || "🪔")}</div>`
      : `<div class="cart-item-img" style="display:flex; align-items:center; justify-content:center; font-size:1.5rem;">${esc(item.emoji || "🪔")}</div>`;

    return `
      <div class="cart-item">
        ${thumb}
        <div class="cart-item-details">
          <strong>${esc(item.name)}</strong>
          <div style="font-size: 0.8rem; color: var(--text-muted);">NPR ${item.price} each</div>
        </div>
        <div class="cart-item-qty-controls">
          <button class="qty-btn" onclick="window.changeCartQty('${item.id}', -1)" title="Decrease">-</button>
          <span style="font-weight: 600; min-width: 18px; text-align: center; font-size: 0.9rem;">${esc(item.quantity)}</span>
          <button class="qty-btn" onclick="window.changeCartQty('${item.id}', 1)" title="Increase">+</button>
        </div>
        <div style="font-weight: 700; font-size: 0.92rem; min-width: 60px; text-align: right; color: var(--crimson);">
          NPR ${item.price * item.quantity}
        </div>
      </div>
    `;
  }).join("");

  if (subtotalEl) subtotalEl.textContent = `NPR ${total.toLocaleString()}`;
  if (totalEl) totalEl.textContent = `NPR ${total.toLocaleString()}`;
}

// ==========================================
// 5. Geolocation & Delivery Address
// ==========================================
window.detectLocation = () => {
  const btn = document.getElementById("detect-loc-btn");
  const addressInput = document.getElementById("delivery-address-input");
  if (!addressInput) return;

  if (!navigator.geolocation) {
    showToast("Geolocation is not supported by your browser.", "error");
    return;
  }

  if (btn) {
    btn.innerHTML = `<span class="spinner spinner-dark"></span> Detecting...`;
    btn.disabled = true;
  }

  navigator.geolocation.getCurrentPosition(
    async (position) => {
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;

      try {
        // Attempt reverse geocoding via OpenStreetMap Nominatim
        const resp = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=18&addressdetails=1`,
          { headers: { "Accept-Language": "en,ne" } }
        );

        if (resp.ok) {
          const data = await resp.json();
          if (data && data.display_name) {
            addressInput.value = data.display_name;
            showToast("Location detected and filled!", "success");
            return;
          }
        }
        // Fallback message requested by user instructions
        addressInput.value = `Location detected (${lat.toFixed(4)}, ${lon.toFixed(4)}) — please confirm your address.`;
        showToast("Location detected — please confirm your address.", "normal");
      } catch (err) {
        addressInput.value = `Location detected (${lat.toFixed(4)}, ${lon.toFixed(4)}) — please confirm your address.`;
        showToast("Location detected — please confirm your address.", "normal");
      } finally {
        if (btn) {
          btn.innerHTML = `📍 Detect My Location`;
          btn.disabled = false;
        }
      }
    },
    (error) => {
      console.warn("Geolocation error:", error);
      showToast("Unable to detect location. Please type your address.", "error");
      if (btn) {
        btn.innerHTML = `📍 Detect My Location`;
        btn.disabled = false;
      }
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
};

// ==========================================
// 6. WhatsApp Checkout
// ==========================================
window.submitWhatsAppOrder = () => {
  if (cart.length === 0) {
    showToast("Your cart is empty!", "error");
    return;
  }

  const nameInput = document.getElementById("customer-name-input");
  const phoneInput = document.getElementById("customer-phone-input");
  const addressInput = document.getElementById("delivery-address-input");

  const name = nameInput ? nameInput.value.trim() : "";
  const phone = phoneInput ? phoneInput.value.trim() : "";
  const address = addressInput ? addressInput.value.trim() : "";

  if (!name) {
    showToast("Please enter your full name.", "error");
    nameInput?.focus();
    return;
  }

  if (!address) {
    showToast("Please enter your delivery address.", "error");
    addressInput?.focus();
    return;
  }

  const total = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);

  // Format Items List
  const itemsText = cart
    .map((item, index) => `${index + 1}. ${item.name} (${item.emoji}) x ${item.quantity} = NPR ${item.price * item.quantity}`)
    .join("\n");

  const message = 
`🙏 *NEW ORDER - SANATAN PUJA SAMAGRI BHANDAR* 🙏
📍 *Store:* Sunwal-12, Bhumahi, Nepal

👤 *Customer Details:*
• Name: ${name}
• Phone: ${phone || "Not provided"}
• Delivery Address: ${address}

📦 *Items Ordered:*
${itemsText}

💰 *Total Amount:* NPR ${total.toLocaleString()}
⭐ *Loyalty Estimate:* Earns ~${Math.floor(total / 1000)} Sanatan Points!

Please confirm my order and let me know the delivery schedule. Thank you!`;

  const encodedMsg = encodeURIComponent(message);
  const waUrl = `https://wa.me/${WHATSAPP_PHONE}?text=${encodedMsg}`;

  // If user is authenticated, also save a record in orders collection
  if (currentUser) {
    setDoc(doc(collection(db, "orders")), {
      userId: currentUser.uid,
      customerName: name,
      phone: phone,
      deliveryAddress: address,
      items: cart,
      totalAmount: total,
      status: "Submitted via WhatsApp",
      createdAt: serverTimestamp()
    }).catch(e => console.warn("Order document save optional log:", e.message));
  }

  window.open(waUrl, "_blank");
  showToast("Order opened in WhatsApp!", "success");
};

// ==========================================
// 7. Customer Loyalty & Profile Loading
// ==========================================
export async function loadDevoteeProfile(user) {
  if (!user) {
    currentDevoteeProfile = null;
    updateDevoteeUI(null);
    return;
  }

  try {
    const devoteeDoc = await getDoc(doc(db, "devotees", user.uid));
    if (devoteeDoc.exists()) {
      currentDevoteeProfile = devoteeDoc.data();
    } else {
      // Initialize devotee doc
      try {
        await createDevoteeFunc({
          uid: user.uid,
          name: user.displayName || user.email.split("@")[0],
          email: user.email
        });
      } catch (fErr) {
        // Fallback local creation with 0 points
        await setDoc(doc(db, "devotees", user.uid), {
          uid: user.uid,
          name: user.displayName || user.email.split("@")[0],
          email: user.email,
          points: 0,
          totalSpending: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        }, { merge: true });
      }
      currentDevoteeProfile = {
        uid: user.uid,
        name: user.displayName || "Devotee",
        email: user.email,
        points: 0,
        totalSpending: 0
      };
    }
  } catch (err) {
    console.error("Error loading devotee profile:", err);
    currentDevoteeProfile = {
      uid: user.uid,
      name: user.displayName || "Devotee",
      email: user.email,
      points: 0,
      totalSpending: 0
    };
  }

  updateDevoteeUI(currentDevoteeProfile);
}

function updateDevoteeUI(profile) {
  const pointsBadge = document.getElementById("user-points-badge");
  const authNavBtn = document.getElementById("auth-nav-btn");
  const authBtnText = document.getElementById("auth-nav-btn-text");
  const headerPointsCount = document.getElementById("header-points-count");
  const loyaltySection = document.getElementById("customer-loyalty-card");
  const mobileAccountLabel = document.getElementById("mobile-account-nav-label");

  if (!profile) {
    if (pointsBadge) pointsBadge.style.display = "none";
    if (authNavBtn && !authBtnText) authNavBtn.textContent = "Sign In / Join";
    if (authBtnText) authBtnText.textContent = "Login";
    if (mobileAccountLabel) mobileAccountLabel.textContent = "Account";
    if (headerPointsCount) headerPointsCount.textContent = "0";
    if (loyaltySection) loyaltySection.style.display = "none";
    if (currentPage === "account") renderAccountPage();
    return;
  }

  const points = profile.points || 0;
  const totalSpending = profile.totalSpending || 0;
  const progressToNext = totalSpending % 1000;
  const progressPercent = Math.min(100, Math.round((progressToNext / 1000) * 100));

  if (pointsBadge) {
    pointsBadge.style.display = "inline-flex";
    pointsBadge.innerHTML = `⭐ ${points} Points`;
  }

  if (headerPointsCount) {
    headerPointsCount.textContent = points;
  }

  const firstName = profile.name ? profile.name.split(" ")[0] : "Account";
  if (authBtnText) {
    authBtnText.textContent = firstName;
  } else if (authNavBtn) {
    authNavBtn.textContent = profile.name || "My Account";
  }
  if (mobileAccountLabel) {
    mobileAccountLabel.textContent = firstName;
  }

  if (currentPage === "account") {
    renderAccountPage();
  }

  if (loyaltySection) {
    loyaltySection.style.display = "block";
    loyaltySection.innerHTML = `
      <div class="loyalty-banner">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 1rem;">
          <div>
            <div class="badge badge-gold" style="margin-bottom: 0.5rem;">Sanatan Devotee Member</div>
            <h3 style="color: #ffffff; font-size: 1.4rem;">${esc(profile.name || "Devotee")}</h3>
            <p style="color: #e3d3c4; font-size: 0.9rem;">Email: ${esc(profile.email)}</p>
          </div>
          <div style="text-align: right; background: rgba(0,0,0,0.25); padding: 0.75rem 1.25rem; border-radius: var(--radius-md); border: 1px solid rgba(212, 167, 55, 0.4);">
            <div style="font-size: 0.8rem; text-transform: uppercase; color: var(--color-gold-light); font-weight: 700;">Available Points</div>
            <div style="font-family: var(--font-serif); font-size: 2.2rem; font-weight: 700; color: #ffffff;">${points}</div>
          </div>
        </div>

        <div style="margin-top: 1.5rem;">
          <div style="display: flex; justify-content: space-between; font-size: 0.85rem; color: #eeddc9;">
            <span>Next Sanatan Point Progress</span>
            <span>NPR ${progressToNext.toLocaleString()} / NPR 1,000</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width: ${progressPercent}%;"></div>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 0.8rem; color: #c4ad9b;">
            <span>Lifetime Spending: NPR ${totalSpending.toLocaleString()}</span>
            <span>Spend NPR ${(1000 - progressToNext).toLocaleString()} more to earn +1 Point</span>
          </div>
        </div>
      </div>
    `;
  }
}

// ==========================================
// 8. Auth Modal & Flow Handlers
// ==========================================
window.openAuthModal = () => {
  window.navigateToPage("account");
};

window.closeAuthModal = () => {
  document.getElementById("auth-modal")?.classList.remove("active");
  document.getElementById("account-modal")?.classList.remove("active");
};

// ==========================================
// Dedicated Account Page View & Profile Logic (Editable Name)
// ==========================================
export function renderAccountPage() {
  const container = document.getElementById("account-page-view-container");
  if (!container) return;

  if (!currentUser) {
    container.innerHTML = `
      <div style="max-width: 520px; margin: 0 auto;">
        <div class="account-header-card" style="text-align: center; margin-bottom: 1.75rem;">
          <div style="font-size: 2.8rem; margin-bottom: 0.5rem;">🪔</div>
          <h2 style="color: #ffffff; font-size: 1.5rem; margin-bottom: 0.35rem;">Devotee Account & Rewards</h2>
          <p style="color: #ecd9c7; font-size: 0.9rem; line-height: 1.5;">
            Join the Sanatan devotee family in Sunwal-12, Bhumahi. Earn 1 Sanatan Point for every NPR 1,000 spent and manage your profile & orders.
          </p>
        </div>

        <div style="background: #ffffff; border: 1px solid var(--border-medium); border-radius: var(--radius-md); padding: 1.75rem; box-shadow: var(--shadow-sm);">
          <button 
            type="button" 
            class="btn btn-secondary" 
            style="width: 100%; display: flex; align-items: center; justify-content: center; gap: 0.75rem; padding: 0.8rem; font-size: 0.95rem; font-weight: 600; margin-bottom: 1.25rem; border-color: var(--border-medium);"
            onclick="window.handleGoogleSignIn()"
          >
            <svg width="18" height="18" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
            </svg>
            Continue with Google
          </button>

          <div style="display: flex; align-items: center; text-align: center; margin: 1rem 0; color: var(--text-muted); font-size: 0.78rem;">
            <div style="flex: 1; border-bottom: 1px solid var(--border-subtle);"></div>
            <span style="padding: 0 0.75rem; text-transform: uppercase; font-weight: 600;">Or with Email</span>
            <div style="flex: 1; border-bottom: 1px solid var(--border-subtle);"></div>
          </div>

          <div style="display: flex; border-bottom: 2px solid var(--border-subtle); margin-bottom: 1.25rem;">
            <button 
              type="button"
              id="acc-tab-signin" 
              class="category-tab active" 
              style="flex: 1; border-radius: 0; border: none; border-bottom: 2px solid var(--crimson); margin-bottom: -2px; text-align: center;"
              onclick="window.switchAccountAuthTab('signin')"
            >
              Devotee Sign In
            </button>
            <button 
              type="button"
              id="acc-tab-signup" 
              class="category-tab" 
              style="flex: 1; border-radius: 0; border: none; margin-bottom: -2px; text-align: center;"
              onclick="window.switchAccountAuthTab('signup')"
            >
              New Devotee Register
            </button>
          </div>

          <form id="acc-signin-form" onsubmit="window.handleAccountPageSignIn(event)">
            <div class="form-group">
              <label class="form-label" for="acc-page-email">Email Address</label>
              <input type="email" id="acc-page-email" class="form-control" required placeholder="devotee@example.com" />
            </div>
            <div class="form-group">
              <label class="form-label" for="acc-page-password">Password</label>
              <input type="password" id="acc-page-password" class="form-control" required placeholder="••••••••" />
            </div>
            <button type="submit" id="acc-signin-btn" class="btn btn-primary" style="width: 100%; margin-top: 0.5rem;">
              Sign In to Account
            </button>
          </form>

          <form id="acc-signup-form" style="display: none;" onsubmit="window.handleAccountPageSignUp(event)">
            <div class="form-group">
              <label class="form-label" for="acc-page-reg-name">Your Full Name *</label>
              <input type="text" id="acc-page-reg-name" class="form-control" required placeholder="e.g. Ramesh Sharma" />
            </div>
            <div class="form-group">
              <label class="form-label" for="acc-page-reg-email">Email Address *</label>
              <input type="email" id="acc-page-reg-email" class="form-control" required placeholder="devotee@example.com" />
            </div>
            <div class="form-group">
              <label class="form-label" for="acc-page-reg-password">Create Password * (min 6 characters)</label>
              <input type="password" id="acc-page-reg-password" class="form-control" required minlength="6" placeholder="••••••••" />
            </div>
            <button type="submit" id="acc-signup-btn" class="btn btn-primary" style="width: 100%; margin-top: 0.5rem;">
              Register as Sanatan Devotee
            </button>
          </form>
        </div>

        <div style="margin-top: 1.5rem; background: var(--bg-main); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 1.25rem;">
          <h4 style="font-size: 0.95rem; color: var(--crimson-dark); margin-bottom: 0.5rem;">Devotee Privileges</h4>
          <ul style="font-size: 0.82rem; color: var(--text-body); line-height: 1.6; list-style: none; padding-left: 0;">
            <li>⭐ <strong>Earn Sanatan Points:</strong> 1 Point for every NPR 1,000 spent online or in-store.</li>
            <li>🪔 <strong>Editable Devotee Profile:</strong> Keep your name, WhatsApp phone, and address updated.</li>
            <li>⚡ <strong>Express WhatsApp Checkout:</strong> Auto-fills your details on orders.</li>
            <li>📍 <strong>Store Support:</strong> Sunwal-12, Bhumahi direct pickup & fast delivery.</li>
          </ul>
        </div>
      </div>
    `;
    return;
  }

  const profile = currentDevoteeProfile || {};
  const displayName = profile.name || currentUser.displayName || "Devotee";
  const email = currentUser.email || profile.email || "";
  const phone = profile.phone || "";
  const address = profile.defaultAddress || "";
  const points = profile.points || 0;
  const totalSpending = profile.totalSpending || 0;
  const progressToNext = totalSpending % 1000;
  const progressPercent = Math.min(100, Math.round((progressToNext / 1000) * 100));

  const initials = displayName
    .split(" ")
    .filter(Boolean)
    .map(n => n[0].toUpperCase())
    .slice(0, 2)
    .join("") || "ॐ";

  let recentOrdersHtml = "";
  try {
    const orders = JSON.parse(localStorage.getItem("sanatan_recent_orders") || "[]");
    if (orders.length > 0) {
      recentOrdersHtml = orders.map((ord, idx) => `
        <div class="order-history-card">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.4rem;">
            <span style="font-weight: 700; color: var(--crimson-dark); font-size: 0.9rem;">
              Order #${orders.length - idx} • ${new Date(ord.createdAt).toLocaleDateString()}
            </span>
            <span class="badge badge-gold" style="font-size: 0.72rem;">${esc(ord.status || "Submitted")}</span>
          </div>
          <div style="font-size: 0.82rem; color: var(--text-muted); margin-bottom: 0.35rem;">
            ${(ord.items || []).map(i => `${i.name} (${i.quantity}x)`).join(", ")}
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 0.85rem; font-weight: 600; border-top: 1px dashed var(--border-subtle); padding-top: 0.35rem;">
            <span>Total: NPR ${(ord.totalAmount || 0).toLocaleString()}</span>
            <span style="color: var(--gold-dark);">+${Math.floor((ord.totalAmount || 0) / 1000)} Points</span>
          </div>
        </div>
      `).join("");
    }
  } catch (e) {}

  if (!recentOrdersHtml) {
    recentOrdersHtml = `
      <div style="text-align: center; padding: 1.5rem 1rem; color: var(--text-muted); font-size: 0.85rem;">
        <div style="font-size: 2rem; margin-bottom: 0.35rem;">📦</div>
        No past orders found in this session. Orders made via WhatsApp or web will be logged here.
      </div>
    `;
  }

  container.innerHTML = `
    <!-- Account Header Card -->
    <div class="account-header-card">
      <div style="display: flex; align-items: center; gap: 1.25rem; flex-wrap: wrap;">
        <div class="account-avatar">
          ${initials}
        </div>
        <div style="flex: 1; min-width: 200px;">
          <div class="badge badge-gold" style="margin-bottom: 0.4rem;">Sanatan Devotee Member</div>
          <h2 id="acc-page-display-name" style="color: #ffffff; font-size: 1.5rem; margin-bottom: 0.2rem;">${esc(displayName)}</h2>
          <p style="color: #ecd9c7; font-size: 0.88rem;">${esc(email)}</p>
        </div>
        <div style="text-align: right; background: rgba(0, 0, 0, 0.25); border: 1px solid var(--gold-dark); border-radius: var(--radius-sm); padding: 0.75rem 1.25rem;">
          <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--gold-light); font-weight: 700;">Sanatan Points</div>
          <div style="font-family: var(--font-serif); font-size: 2rem; font-weight: 700; color: #ffffff;">${points}</div>
        </div>
      </div>
    </div>

    <!-- EDIT DEVOTEE NAME & PROFILE SECTION (USER REQUIREMENT) -->
    <div class="account-edit-name-box">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
        <h3 style="font-size: 1.15rem; color: var(--crimson-dark); margin: 0;">
          ✏️ Edit Devotee Profile
        </h3>
        <span style="font-size: 0.78rem; color: var(--text-muted); font-weight: 600;">Editable Client Information</span>
      </div>
      <p style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 1.25rem;">
        Update your full devotee name, contact phone, and delivery address. Your updated name will be used across orders and devotee rewards.
      </p>

      <form id="acc-edit-profile-form" onsubmit="window.saveDevoteeProfile(event)">
        <div class="form-group">
          <label class="form-label" for="acc-edit-name">Devotee Full Name * (Editable)</label>
          <input 
            type="text" 
            id="acc-edit-name" 
            class="form-control" 
            value="${esc(displayName)}" 
            required 
            placeholder="Enter your full name" 
          />
        </div>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 1rem;">
          <div class="form-group">
            <label class="form-label" for="acc-edit-phone">Contact Phone (WhatsApp)</label>
            <input 
              type="tel" 
              id="acc-edit-phone" 
              class="form-control" 
              value="${esc(phone)}" 
              placeholder="98XXXXXXXX" 
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="acc-edit-address">Default Delivery Address</label>
            <input 
              type="text" 
              id="acc-edit-address" 
              class="form-control" 
              value="${esc(address)}" 
              placeholder="Sunwal, Bhumahi, or street address" 
            />
          </div>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 1rem; flex-wrap: wrap; gap: 0.75rem;">
          <button type="submit" id="acc-save-btn" class="btn btn-primary" style="padding: 0.65rem 1.4rem;">
            💾 Save Devotee Profile
          </button>
          <span id="acc-save-status" style="font-size: 0.82rem; color: var(--success); display: none;">
            ✅ Profile updated successfully!
          </span>
        </div>
      </form>
    </div>

    <!-- Sanatan Loyalty Points Card -->
    <div style="background: #ffffff; border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 1.5rem; margin-bottom: 1.5rem; box-shadow: var(--shadow-xs);">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
        <div>
          <h3 style="font-size: 1.15rem; color: var(--crimson-dark); margin: 0;">⭐ Loyalty & Point Milestones</h3>
          <p style="font-size: 0.82rem; color: var(--text-muted); margin-top: 0.2rem;">NPR 1,000 spent = 1 Sanatan Point</p>
        </div>
        <button class="btn btn-secondary btn-sm" onclick="window.navigateToPage('points')">
          View Program Info ℹ️
        </button>
      </div>

      <div style="background: var(--bg-main); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); padding: 1rem; margin-bottom: 1rem;">
        <div style="display: flex; justify-content: space-between; font-size: 0.85rem; margin-bottom: 0.35rem;">
          <span>Progress to next Sanatan Point:</span>
          <strong>NPR ${progressToNext.toLocaleString()} / NPR 1,000</strong>
        </div>
        <div class="progress-track" style="background: var(--border-medium); height: 10px; border-radius: var(--radius-pill); overflow: hidden;">
          <div class="progress-fill" style="width: ${progressPercent}%; background: linear-gradient(90deg, var(--gold), var(--crimson)); height: 100%;"></div>
        </div>
        <div style="display: flex; justify-content: space-between; font-size: 0.78rem; color: var(--text-muted); margin-top: 0.35rem;">
          <span>Lifetime Spending: NPR ${totalSpending.toLocaleString()}</span>
          <span>Spend NPR ${(1000 - progressToNext).toLocaleString()} more to earn +1 point</span>
        </div>
      </div>

      <div style="display: flex; gap: 0.75rem; flex-wrap: wrap;">
        <button class="btn btn-gold btn-sm" onclick="window.navigateToPage('shop')">
          Shop Sacred Samagri 🪔
        </button>
      </div>
    </div>

    <!-- Recent Orders Log -->
    <div class="account-orders-box">
      <h3 style="font-size: 1.15rem; color: var(--crimson-dark); margin-bottom: 0.75rem;">
        📦 Recent Orders
      </h3>
      ${recentOrdersHtml}
    </div>

    <!-- Session Controls -->
    <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 1rem; flex-wrap: wrap; gap: 0.75rem;">
      <button class="btn btn-secondary btn-sm" onclick="window.handleSignOut()">
        🚪 Sign Out of Account
      </button>
      ${isUserAdmin(currentUser) ? `
        <a href="/admin.html" class="btn btn-gold btn-sm" style="display: inline-flex; align-items: center; gap: 0.45rem; font-weight: 600; text-decoration: none; box-shadow: var(--shadow-sm);">
          ⚙️ Open Admin Portal →
        </a>
      ` : ''}
    </div>
  `;
}

window.saveDevoteeProfile = async (e) => {
  if (e) e.preventDefault();
  if (!currentUser) {
    showToast("Please sign in first.", "error");
    return;
  }

  const nameInput = document.getElementById("acc-edit-name");
  const phoneInput = document.getElementById("acc-edit-phone");
  const addressInput = document.getElementById("acc-edit-address");
  const saveBtn = document.getElementById("acc-save-btn");
  const statusEl = document.getElementById("acc-save-status");

  const newName = nameInput ? nameInput.value.trim() : "";
  const newPhone = phoneInput ? phoneInput.value.trim() : "";
  const newAddress = addressInput ? addressInput.value.trim() : "";

  if (!newName) {
    showToast("Devotee name cannot be empty.", "error");
    nameInput?.focus();
    return;
  }

  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = `<span class="spinner"></span> Saving Profile...`;
  }

  try {
    // 1. Update Firebase Auth displayName
    await updateProfile(currentUser, { displayName: newName });

    // 2. Update Firestore /devotees/{uid} document
    await setDoc(doc(db, "devotees", currentUser.uid), {
      name: newName,
      phone: newPhone,
      defaultAddress: newAddress,
      updatedAt: serverTimestamp()
    }, { merge: true });

    // 3. Update local state
    if (!currentDevoteeProfile) {
      currentDevoteeProfile = { uid: currentUser.uid, email: currentUser.email, points: 0, totalSpending: 0 };
    }
    currentDevoteeProfile.name = newName;
    currentDevoteeProfile.phone = newPhone;
    currentDevoteeProfile.defaultAddress = newAddress;

    // 4. Update UI across app
    updateDevoteeUI(currentDevoteeProfile);
    renderAccountPage();
    renderCartPage();

    showToast("Devotee name and profile updated successfully! 🙏", "success");
    if (statusEl) {
      statusEl.style.display = "inline";
      setTimeout(() => { if (statusEl) statusEl.style.display = "none"; }, 3000);
    }
  } catch (err) {
    console.error("Error saving devotee profile:", err);
    showToast(`Failed to update profile: ${err.message}`, "error");
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerHTML = `💾 Save Devotee Profile`;
    }
  }
};

window.switchAccountAuthTab = (tab) => {
  const signinForm = document.getElementById("acc-signin-form");
  const signupForm = document.getElementById("acc-signup-form");
  const signinTab = document.getElementById("acc-tab-signin");
  const signupTab = document.getElementById("acc-tab-signup");

  if (tab === "signup") {
    if (signinForm) signinForm.style.display = "none";
    if (signupForm) signupForm.style.display = "block";
    if (signinTab) {
      signinTab.classList.remove("active");
      signinTab.style.borderBottom = "none";
    }
    if (signupTab) {
      signupTab.classList.add("active");
      signupTab.style.borderBottom = "2px solid var(--crimson)";
    }
  } else {
    if (signinForm) signinForm.style.display = "block";
    if (signupForm) signupForm.style.display = "none";
    if (signupTab) {
      signupTab.classList.remove("active");
      signupTab.style.borderBottom = "none";
    }
    if (signinTab) {
      signinTab.classList.add("active");
      signinTab.style.borderBottom = "2px solid var(--crimson)";
    }
  }
};

window.handleAccountPageSignIn = async (e) => {
  e.preventDefault();
  const email = document.getElementById("acc-page-email").value.trim();
  const password = document.getElementById("acc-page-password").value;
  const btn = document.getElementById("acc-signin-btn");

  if (!email || !password) {
    showToast("Please enter email and password.", "error");
    return;
  }

  btn.disabled = true;
  btn.innerHTML = `<span class="spinner"></span> Signing in...`;

  try {
    await signInWithEmailAndPassword(auth, email, password);
    showToast("Welcome back, devotee!", "success");
  } catch (err) {
    console.error("Sign-in error:", err);
    let msg = "Failed to sign in. Please check your credentials.";
    if (err.code === "auth/invalid-credential" || err.code === "auth/wrong-password") {
      msg = "Incorrect email or password.";
    } else if (err.code === "auth/user-not-found") {
      msg = "No account found with this email.";
    } else if (err.code === "auth/operation-not-allowed") {
      msg = "Email sign-in is disabled. Please use 'Continue with Google' above!";
    }
    showToast(msg, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = "Sign In to Account";
  }
};

window.handleAccountPageSignUp = async (e) => {
  e.preventDefault();
  const name = document.getElementById("acc-page-reg-name").value.trim();
  const email = document.getElementById("acc-page-reg-email").value.trim();
  const password = document.getElementById("acc-page-reg-password").value;
  const btn = document.getElementById("acc-signup-btn");

  if (!name || !email || !password) {
    showToast("Please fill all required fields.", "error");
    return;
  }

  if (password.length < 6) {
    showToast("Password must be at least 6 characters.", "error");
    return;
  }

  btn.disabled = true;
  btn.innerHTML = `<span class="spinner"></span> Creating Account...`;

  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(cred.user, { displayName: name });
    try {
      await setDoc(doc(db, "devotees", cred.user.uid), {
        uid: cred.user.uid,
        name: name,
        email: email,
        points: 0,
        totalSpending: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (fErr) {
      console.warn("Profile init note:", fErr.message);
    }
    showToast("Devotee account created successfully! Welcome to Sanatan.", "success");
  } catch (err) {
    console.error("Registration error:", err);
    let msg = `Registration failed: ${err.message}`;
    if (err.code === "auth/email-already-in-use") {
      msg = "An account with this email already exists.";
    } else if (err.code === "auth/operation-not-allowed") {
      msg = "Email registration is disabled in Firebase. Please use 'Continue with Google' above!";
    }
    showToast(msg, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = "Register as Sanatan Devotee";
  }
};

window.handleSignIn = async (e) => {
  e.preventDefault();
  const email = document.getElementById("auth-email").value.trim();
  const password = document.getElementById("auth-password").value;
  const btn = document.getElementById("signin-submit-btn");

  if (!email || !password) {
    showToast("Please provide both email and password.", "error");
    return;
  }

  btn.disabled = true;
  btn.innerHTML = `<span class="spinner"></span> Signing in...`;

  try {
    await signInWithEmailAndPassword(auth, email, password);
    showToast("Welcome back, devotee!", "success");
    closeAuthModal();
  } catch (err) {
    console.error("Sign-in error:", err);
    let msg = "Failed to sign in. Please check your credentials.";
    if (err.code === "auth/invalid-credential" || err.code === "auth/wrong-password") {
      msg = "Incorrect email or password.";
    } else if (err.code === "auth/user-not-found") {
      msg = "No account found with this email.";
    } else if (err.code === "auth/invalid-email") {
      msg = "Invalid email format.";
    } else if (err.code === "auth/operation-not-allowed") {
      msg = "Email/Password sign-in is disabled in Firebase. Please use 'Continue with Google' above!";
    } else if (err.message) {
      msg = `Sign-in failed: ${err.message}`;
    }
    showToast(msg, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = "Sign In";
  }
};

window.handleSignUp = async (e) => {
  e.preventDefault();
  const name = document.getElementById("signup-name").value.trim();
  const email = document.getElementById("signup-email").value.trim();
  const password = document.getElementById("signup-password").value;
  const btn = document.getElementById("signup-submit-btn");

  if (!name || !email || !password) {
    showToast("Please fill all required fields.", "error");
    return;
  }

  if (password.length < 6) {
    showToast("Password must be at least 6 characters.", "error");
    return;
  }

  btn.disabled = true;
  btn.innerHTML = `<span class="spinner"></span> Creating Account...`;

  try {
    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(userCredential.user, { displayName: name });
    
    // Initialize devotee profile directly in Firestore
    try {
      await setDoc(doc(db, "devotees", userCredential.user.uid), {
        uid: userCredential.user.uid,
        name: name,
        email: email,
        points: 0,
        totalSpending: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (fErr) {
      console.warn("Devotee profile initialization note:", fErr.message);
    }

    showToast("Account created successfully! Welcome to Sanatan Puja Bhandar.", "success");
    closeAuthModal();
  } catch (err) {
    console.error("Registration error:", err);
    let msg = "Could not register account.";
    if (err.code === "auth/email-already-in-use") {
      msg = "An account with this email already exists.";
    } else if (err.code === "auth/invalid-email") {
      msg = "Invalid email format. Please check your email.";
    } else if (err.code === "auth/weak-password") {
      msg = "Password is too weak. Please use at least 6 characters.";
    } else if (err.code === "auth/operation-not-allowed") {
      msg = "Email registration is disabled in Firebase. Please use 'Continue with Google' above to sign in instantly!";
    } else if (err.message) {
      msg = `Registration failed: ${err.message}`;
    }
    showToast(msg, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = "Create Account";
  }
};

window.handleGoogleSignIn = async () => {
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const result = await signInWithPopup(auth, provider);
    const user = result.user;

    // Initialize devotee profile if not already present
    try {
      const userRef = doc(db, "devotees", user.uid);
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists()) {
        await setDoc(userRef, {
          uid: user.uid,
          name: user.displayName || "Devotee",
          email: user.email || "",
          points: 0,
          totalSpending: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }
    } catch (fErr) {
      console.warn("Devotee profile initialization note:", fErr.message);
    }

    showToast(`Welcome, ${user.displayName || "Devotee"}!`, "success");
    closeAuthModal();
  } catch (err) {
    console.error("Google sign-in error:", err);
    if (err.code === "auth/popup-closed-by-user") {
      showToast("Sign in cancelled.", "normal");
    } else if (err.code === "auth/cancelled-popup-request") {
      // Ignored
    } else {
      showToast(`Google Sign-in failed: ${err.message || err.code}`, "error");
    }
  }
};

window.handleSignOut = async () => {
  await signOut(auth);
  closeAuthModal();
  showToast("You have signed out.");
};

// ==========================================
// 9. Drawer / Modal Controls
// ==========================================
window.openCartDrawer = () => {
  document.getElementById("cart-drawer")?.classList.add("active");
  document.getElementById("cart-backdrop")?.classList.add("active");
  renderCartDrawer();
};

window.closeCartDrawer = () => {
  document.getElementById("cart-drawer")?.classList.remove("active");
  document.getElementById("cart-backdrop")?.classList.remove("active");
};

// ==========================================
// 10. Initialization
// ==========================================
document.addEventListener("DOMContentLoaded", () => {
  // Routing initialization
  const initialHash = window.location.hash.replace("#", "").trim();
  if (initialHash && ["home", "shop", "points", "cart", "account", "loyalty"].includes(initialHash)) {
    window.navigateToPage(initialHash, false);
  } else {
    window.navigateToPage("home", false);
  }

  // Back/forward navigation listener
  window.addEventListener("hashchange", () => {
    const hash = window.location.hash.replace("#", "").trim();
    if (hash && hash !== currentPage) {
      window.navigateToPage(hash, false);
    }
  });

  // Nav link click listeners
  document.querySelectorAll(".nav-page-link, .bottom-nav-item, .mobile-nav-item").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      const pageId = link.dataset.page || link.getAttribute("href")?.replace("#", "");
      if (pageId) window.navigateToPage(pageId);
    });
  });

  // Auth listener
  onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    if (user) {
      // Pre-fill checkout name if available
      const nameInput = document.getElementById("customer-name-input");
      if (nameInput && !nameInput.value) {
        nameInput.value = user.displayName || "";
      }
      await loadDevoteeProfile(user);
    } else {
      updateDevoteeUI(null);
    }
  });

  // Load products
  loadProducts();
  updateCartBadge();

  // Category filter tabs
  document.querySelectorAll(".category-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".category-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      currentCategory = tab.dataset.category || "All";
      renderProducts();
    });
  });

  // Search input
  const searchInput = document.getElementById("search-input");
  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      searchQuery = e.target.value.trim();
      renderProducts();
    });
  }

  // Interactive Loyalty Points Calculator
  const calcInput = document.getElementById("calc-spending-input");
  const calcPointsResult = document.getElementById("calc-points-result");
  if (calcInput && calcPointsResult) {
    const updateCalc = () => {
      const val = parseFloat(calcInput.value) || 0;
      const pts = Math.floor(val / 1000);
      calcPointsResult.textContent = `${pts} Sanatan Point${pts === 1 ? "" : "s"}`;
    };
    calcInput.addEventListener("input", updateCalc);
    updateCalc();
  }
});

// Mobile menu drawer toggle
window.toggleMobileDrawer = () => {
  const drawer = document.getElementById("mobile-menu-drawer");
  const overlay = document.getElementById("mobile-drawer-overlay");
  if (drawer && overlay) {
    const isActive = drawer.classList.contains("active");
    if (isActive) {
      drawer.classList.remove("active");
      overlay.classList.remove("active");
    } else {
      drawer.classList.add("active");
      overlay.classList.add("active");
    }
  }
};

// Filter items when clicking bottom thumbnails on the Mandir showcase card
window.filterByThumbCategory = (categoryName) => {
  window.navigateToPage("shop");
  currentCategory = categoryName;
  document.querySelectorAll(".category-tab").forEach((tab) => {
    if (tab.getAttribute("data-category") === categoryName) {
      tab.classList.add("active");
    } else {
      tab.classList.remove("active");
    }
  });
  renderProducts();
};

