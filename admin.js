import {
  adminSignIn,
  deleteProduct,
  fetchOrders,
  fetchProducts,
  fetchPublicSettings,
  formatMoney,
  getStoreConfig,
  hasLocalAdminPasscode,
  isAdminSignedIn,
  resolveActiveMode,
  saveProduct,
  saveRemoteSettings,
  saveStoreConfig,
  signOutAdmin,
  updateOrderFulfillment,
  uploadProductImage
} from "./store-api.js";

let currentImageDataUrl = "";
let activeCurrency = "NGN";

const els = {
  modeBadge: document.getElementById("active-mode-badge"),
  authSection: document.getElementById("auth-section"),
  dashboardSection: document.getElementById("dashboard-section"),
  signoutBtn: document.getElementById("signout-btn"),
  authHint: document.getElementById("auth-mode-hint"),
  supabaseEmailField: document.getElementById("supabase-email-field"),
  loginEmail: document.getElementById("login-email"),
  loginPasswordLabel: document.getElementById("login-password-label"),
  loginPassword: document.getElementById("login-password"),
  loginError: document.getElementById("login-error")
};

function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 720;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.84));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function refreshModeUI() {
  const active = await resolveActiveMode();
  const modeLabel =
    active.mode === "backend"
      ? "Mode: Node Backend"
      : active.mode === "supabase"
        ? "Mode: Supabase Live"
        : "Mode: Browser Preview";
  els.modeBadge.textContent = modeLabel;

  els.supabaseEmailField.hidden = active.mode !== "supabase";
  if (active.mode === "supabase") {
    els.loginPasswordLabel.textContent = "Supabase Admin Password";
    els.authHint.textContent = "Sign in with your Supabase Auth admin email and password.";
  } else if (active.mode === "backend") {
    els.loginPasswordLabel.textContent = "Server ADMIN_PASSWORD";
    els.authHint.textContent = "Sign in using the ADMIN_PASSWORD configured on your Node server.";
  } else {
    els.loginPasswordLabel.textContent = hasLocalAdminPasscode()
      ? "Enter Your Admin Passcode"
      : "Create Your Local Admin Passcode (first visit)";
    els.authHint.textContent = hasLocalAdminPasscode()
      ? "Unlock your browser preview store, or expand Connection Settings below for Supabase / Node."
      : "First time here? Set a passcode to lock this browser admin, or connect Supabase / Node below.";
  }

  // Sync pre-login connection inputs
  const cfg = getStoreConfig();
  document.getElementById("pre-mode").value = active.mode;
  document.getElementById("pre-backend-url").value = cfg.backendUrl;
  document.getElementById("pre-supabase-url").value = cfg.supabaseUrl;
  document.getElementById("pre-supabase-key").value = cfg.supabaseAnonKey;
}

async function renderProducts() {
  const listEl = document.getElementById("admin-products-list");
  const countEl = document.getElementById("product-count");
  const products = await fetchProducts();
  countEl.textContent = String(products.length);

  if (products.length === 0) {
    listEl.innerHTML = '<p class="auth-desc">No products yet. Add your first KOUTOR drop on the left.</p>';
    return;
  }

  listEl.innerHTML = "";
  products.forEach((product) => {
    const row = document.createElement("div");
    row.className = "admin-row-card";
    row.innerHTML = `
      <div class="admin-prod-info">
        <img src="${product.image || "assets/koutor-crest.jpg"}" alt="${product.name}" />
        <div>
          <strong>${product.name} (${product.code})</strong>
          <span>₦${Number(product.priceNgn).toLocaleString("en-NG")} • $${product.priceUsd} • Stock: ${product.stock ?? 0} • ${product.silhouette}</span>
        </div>
      </div>
      <div class="row-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-act="edit">Edit</button>
        <button type="button" class="btn btn-ghost btn-sm danger-btn" data-act="delete">Delete</button>
      </div>
    `;

    row.querySelector('[data-act="edit"]').addEventListener("click", () => {
      document.getElementById("product-form-title").textContent = `Edit ${product.name}`;
      document.getElementById("reset-product-form").hidden = false;
      document.getElementById("prod-id").value = product.id;
      document.getElementById("prod-name").value = product.name;
      document.getElementById("prod-code").value = product.code;
      document.getElementById("prod-price-ngn").value = product.priceNgn;
      document.getElementById("prod-price-usd").value = product.priceUsd;
      document.getElementById("prod-silhouette").value = product.silhouette || "tee";
      document.getElementById("prod-stock").value = product.stock ?? 20;
      document.getElementById("prod-culture").value = product.cultureTag || "IGBO ULI × STREET";
      document.getElementById("prod-fabric").value = product.fabric || "";
      document.getElementById("prod-story").value = product.story || "";
      const firstSwatch = product.swatches?.[0] || {};
      document.getElementById("prod-color-primary").value = firstSwatch.primary || "#141418";
      document.getElementById("prod-color-secondary").value = firstSwatch.secondary || "#d4a853";
      document.getElementById("prod-pattern").value = firstSwatch.pattern || "uli";
      currentImageDataUrl = product.image || "assets/koutor-crest.jpg";
      document.getElementById("prod-image-preview").src = currentImageDataUrl;
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    row.querySelector('[data-act="delete"]').addEventListener("click", async () => {
      if (!confirm(`Remove ${product.name} from KOUTOR?`)) return;
      await deleteProduct(product.id);
      await renderProducts();
    });

    listEl.appendChild(row);
  });
}

async function renderOrders() {
  const listEl = document.getElementById("admin-orders-list");
  try {
    const orders = await fetchOrders();
    if (!orders.length) {
      listEl.innerHTML =
        '<p class="auth-desc">No customer orders yet. Orders paid via Paystack will appear here.</p>';
      return;
    }

    listEl.innerHTML = "";
    orders.forEach((order) => {
      const row = document.createElement("div");
      row.className = "admin-row-card";
      const itemsText = (order.items || [])
        .map((i) => `${i.qty}× ${i.name} (${i.size})`)
        .join(", ");
      row.innerHTML = `
        <div>
          <strong>${order.reference} — ${order.customer?.name || order.customer?.email}</strong>
          <span>${order.customer?.email || ""} • ${order.customer?.phone || ""} • ${order.customer?.city || ""}</span>
          <br />
          <span>${itemsText}</span>
        </div>
        <div class="row-actions">
          <span class="status-pill">${formatMoney(order.total, order.currency || activeCurrency)} • ${order.paymentStatus}</span>
          <select class="fulfillment-select" aria-label="Fulfillment status">
            <option value="awaiting_payment">Awaiting Payment</option>
            <option value="processing">Processing</option>
            <option value="shipped">Shipped</option>
            <option value="delivered">Delivered</option>
          </select>
        </div>
      `;
      const select = row.querySelector(".fulfillment-select");
      select.value = order.fulfillmentStatus || "processing";
      select.addEventListener("change", async () => {
        await updateOrderFulfillment(order.id, select.value);
      });
      listEl.appendChild(row);
    });
  } catch (err) {
    listEl.innerHTML = `<p class="form-feedback">${err.message}</p>`;
  }
}

async function loadSettingsForm() {
  const settings = await fetchPublicSettings();
  activeCurrency = settings.currency || "NGN";
  document.getElementById("cfg-currency").value = activeCurrency;
  document.getElementById("cfg-mode").value = settings.mode || "local";
  document.getElementById("cfg-paystack-pk").value = settings.paystackPublicKey || "";
  document.getElementById("cfg-backend-url").value = settings.backendUrl || "";
  document.getElementById("cfg-supabase-url").value = settings.supabaseUrl || "";
  document.getElementById("cfg-supabase-key").value = settings.supabaseAnonKey || "";
}

async function enterDashboard() {
  els.authSection.hidden = true;
  els.dashboardSection.hidden = false;
  els.signoutBtn.hidden = false;
  await loadSettingsForm();
  await renderProducts();
  await renderOrders();
}

function resetProductForm() {
  document.getElementById("product-form").reset();
  document.getElementById("prod-id").value = "";
  document.getElementById("product-form-title").textContent = "Add New Product";
  document.getElementById("reset-product-form").hidden = true;
  currentImageDataUrl = "";
  document.getElementById("prod-image-preview").src = "assets/koutor-crest.jpg";
}

function bindEvents() {
  document.getElementById("save-prelogin-cfg").addEventListener("click", async () => {
    saveStoreConfig({
      mode: document.getElementById("pre-mode").value,
      backendUrl: document.getElementById("pre-backend-url").value.trim(),
      supabaseUrl: document.getElementById("pre-supabase-url").value.trim(),
      supabaseAnonKey: document.getElementById("pre-supabase-key").value.trim()
    });
    await refreshModeUI();
    els.loginError.textContent = "Connection mode saved. Now sign in above.";
  });

  document.getElementById("admin-login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    els.loginError.textContent = "";
    try {
      await adminSignIn({
        email: els.loginEmail.value.trim(),
        password: els.loginPassword.value
      });
      await enterDashboard();
    } catch (err) {
      els.loginError.textContent = err.message || "Unable to sign in.";
    }
  });

  els.signoutBtn.addEventListener("click", () => {
    signOutAdmin();
    els.dashboardSection.hidden = true;
    els.authSection.hidden = false;
    els.signoutBtn.hidden = true;
    els.loginPassword.value = "";
    refreshModeUI();
  });

  // Tabs
  document.querySelectorAll(".admin-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".admin-tab").forEach((t) => t.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      tab.classList.add("active");
      document.getElementById(`tab-${tab.dataset.tab}`)?.classList.add("active");
    });
  });

  // Product photo upload
  document.getElementById("prod-image-file").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const compressed = await compressImageFile(file);
    currentImageDataUrl = compressed;
    document.getElementById("prod-image-preview").src = compressed;
  });

  document.getElementById("reset-product-form").addEventListener("click", resetProductForm);

  document.getElementById("product-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const feedback = document.getElementById("product-feedback");
    feedback.textContent = "Saving product...";
    try {
      const existingId = document.getElementById("prod-id").value.trim();
      const name = document.getElementById("prod-name").value.trim();
      let imageUrl = currentImageDataUrl || "assets/koutor-crest.jpg";
      if (imageUrl.startsWith("data:image/")) {
        imageUrl = await uploadProductImage(imageUrl, `${name.toLowerCase().replace(/\s+/g, "-")}.jpg`);
      }

      const product = {
        id: existingId || `kt-${Date.now().toString(36)}`,
        code: document.getElementById("prod-code").value.trim().toUpperCase(),
        name,
        shortName: name.split(" ").slice(0, 2).join(" "),
        subtitle: document.getElementById("prod-fabric").value.trim().slice(0, 28) || "KOUTOR Drop",
        cultureTag: document.getElementById("prod-culture").value,
        priceNgn: Number(document.getElementById("prod-price-ngn").value),
        priceUsd: Number(document.getElementById("prod-price-usd").value),
        stock: Number(document.getElementById("prod-stock").value),
        fabric: document.getElementById("prod-fabric").value.trim(),
        motif: "KOUTOR Crowned Eagle",
        silhouette: document.getElementById("prod-silhouette").value,
        image: imageUrl,
        sizes: ["S", "M", "L", "XL"],
        story: document.getElementById("prod-story").value.trim() || "Culture to the Streets.",
        swatches: [
          {
            name: "Signature Edition",
            primary: document.getElementById("prod-color-primary").value,
            secondary: document.getElementById("prod-color-secondary").value,
            pattern: document.getElementById("prod-pattern").value
          }
        ]
      };

      await saveProduct(product, Boolean(existingId));
      resetProductForm();
      await renderProducts();
      feedback.textContent = "Saved! Your product is now live on the 3D Storefront.";
    } catch (err) {
      feedback.textContent = err.message || "Error saving product.";
    }
  });

  document.getElementById("refresh-orders-btn").addEventListener("click", renderOrders);

  document.getElementById("settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const feedback = document.getElementById("settings-feedback");
    feedback.textContent = "Saving settings...";
    try {
      await saveRemoteSettings({
        currency: document.getElementById("cfg-currency").value,
        mode: document.getElementById("cfg-mode").value,
        paystackPublicKey: document.getElementById("cfg-paystack-pk").value.trim(),
        backendUrl: document.getElementById("cfg-backend-url").value.trim(),
        supabaseUrl: document.getElementById("cfg-supabase-url").value.trim(),
        supabaseAnonKey: document.getElementById("cfg-supabase-key").value.trim()
      });
      await refreshModeUI();
      feedback.textContent = "Paystack & backend settings saved!";
    } catch (err) {
      feedback.textContent = err.message || "Failed to save settings.";
    }
  });
}

async function init() {
  bindEvents();
  await refreshModeUI();
  if (isAdminSignedIn()) {
    await enterDashboard();
  }
}

init();
