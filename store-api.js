import { DEFAULT_PRODUCTS } from "./store-data.js";

const KEYS = {
  config: "koutor_store_config_v1",
  products: "koutor_products_v1",
  orders: "koutor_orders_v1",
  adminHash: "koutor_local_admin_hash_v1",
  token: "koutor_admin_token_v1"
};

export function getStoreConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEYS.config) || "{}");
    return {
      mode: saved.mode || "local", // "local" | "backend" | "supabase"
      backendUrl: (saved.backendUrl || "").replace(/\/+$/, ""),
      supabaseUrl: (saved.supabaseUrl || "").replace(/\/+$/, ""),
      supabaseAnonKey: saved.supabaseAnonKey || "",
      paystackPublicKey: saved.paystackPublicKey || "",
      currency: saved.currency === "USD" ? "USD" : "NGN"
    };
  } catch {
    return {
      mode: "local",
      backendUrl: "",
      supabaseUrl: "",
      supabaseAnonKey: "",
      paystackPublicKey: "",
      currency: "NGN"
    };
  }
}

export function saveStoreConfig(nextConfig) {
  const merged = { ...getStoreConfig(), ...nextConfig };
  localStorage.setItem(KEYS.config, JSON.stringify(merged));
  return merged;
}

export function formatMoney(amount, currency = "NGN") {
  const num = Number(amount || 0);
  if (currency === "USD") {
    return `$${num.toLocaleString("en-US")}`;
  }
  return `₦${num.toLocaleString("en-NG")}`;
}

export function getProductUnitPrice(product, currency = "NGN") {
  return currency === "USD" ? Number(product.priceUsd ?? 0) : Number(product.priceNgn ?? 0);
}

function getAuthToken() {
  return sessionStorage.getItem(KEYS.token) || "";
}

function setAuthToken(token) {
  if (token) sessionStorage.setItem(KEYS.token, token);
  else sessionStorage.removeItem(KEYS.token);
}

export function isAdminSignedIn() {
  return Boolean(getAuthToken());
}

export function signOutAdmin() {
  setAuthToken("");
}

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function hasLocalAdminPasscode() {
  return Boolean(localStorage.getItem(KEYS.adminHash));
}

function readLocalProducts() {
  try {
    const raw = localStorage.getItem(KEYS.products);
    if (!raw) {
      localStorage.setItem(KEYS.products, JSON.stringify(DEFAULT_PRODUCTS));
      return structuredClone(DEFAULT_PRODUCTS);
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? parsed : structuredClone(DEFAULT_PRODUCTS);
  } catch {
    return structuredClone(DEFAULT_PRODUCTS);
  }
}

function writeLocalProducts(products) {
  localStorage.setItem(KEYS.products, JSON.stringify(products));
}

function readLocalOrders() {
  try {
    return JSON.parse(localStorage.getItem(KEYS.orders) || "[]");
  } catch {
    return [];
  }
}

function writeLocalOrders(orders) {
  localStorage.setItem(KEYS.orders, JSON.stringify(orders));
}

function mapSupabaseProduct(row) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    shortName: row.short_name,
    subtitle: row.subtitle,
    cultureTag: row.culture_tag,
    priceNgn: Number(row.price_ngn),
    priceUsd: Number(row.price_usd),
    stock: Number(row.stock ?? 0),
    fabric: row.fabric,
    motif: row.motif,
    silhouette: row.silhouette,
    image: row.image || "assets/koutor-crest.jpg",
    sizes: row.sizes || ["S", "M", "L", "XL"],
    story: row.story || "",
    swatches: row.swatches || []
  };
}

function toSupabaseProduct(product) {
  return {
    id: product.id,
    code: product.code,
    name: product.name,
    short_name: product.shortName,
    subtitle: product.subtitle,
    culture_tag: product.cultureTag,
    price_ngn: Number(product.priceNgn),
    price_usd: Number(product.priceUsd),
    stock: Number(product.stock ?? 20),
    fabric: product.fabric,
    motif: product.motif,
    silhouette: product.silhouette,
    image: product.image || "assets/koutor-crest.jpg",
    sizes: product.sizes || ["S", "M", "L", "XL"],
    story: product.story || "",
    swatches: product.swatches || []
  };
}

function mapSupabaseOrder(row) {
  return {
    id: row.id,
    reference: row.reference,
    customer: {
      name: row.customer_name,
      email: row.customer_email,
      phone: row.customer_phone,
      address: row.customer_address,
      city: row.customer_city
    },
    items: row.items,
    currency: row.currency,
    total: Number(row.total),
    paymentStatus: row.payment_status,
    fulfillmentStatus: row.fulfillment_status,
    paystackChannel: row.paystack_channel,
    paidAt: row.paid_at,
    createdAt: row.created_at
  };
}

async function detectSameOriginBackend() {
  try {
    const res = await fetch("/api/health", { method: "GET" });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data && data.ok);
  } catch {
    return false;
  }
}

export async function resolveActiveMode() {
  const cfg = getStoreConfig();
  if (cfg.mode === "backend" && cfg.backendUrl) return cfg;
  if (cfg.mode === "supabase" && cfg.supabaseUrl && cfg.supabaseAnonKey) return cfg;
  if (await detectSameOriginBackend()) {
    return { ...cfg, mode: "backend", backendUrl: "" };
  }
  return { ...cfg, mode: "local" };
}

function supabaseHeaders(cfg, useAuth = false) {
  const headers = {
    apikey: cfg.supabaseAnonKey,
    "Content-Type": "application/json"
  };
  const token = useAuth ? getAuthToken() : "";
  headers.Authorization = `Bearer ${token || cfg.supabaseAnonKey}`;
  return headers;
}

export async function fetchPublicSettings() {
  const cfg = await resolveActiveMode();
  if (cfg.mode === "backend") {
    const res = await fetch(`${cfg.backendUrl}/api/settings`);
    if (res.ok) {
      const data = await res.json();
      return {
        ...cfg,
        currency: data.currency || cfg.currency,
        paystackPublicKey: data.paystackPublicKey || cfg.paystackPublicKey
      };
    }
  } else if (cfg.mode === "supabase") {
    const res = await fetch(`${cfg.supabaseUrl}/rest/v1/store_settings?id=eq.1&select=*`, {
      headers: supabaseHeaders(cfg)
    });
    if (res.ok) {
      const rows = await res.json();
      if (rows[0]) {
        return {
          ...cfg,
          currency: rows[0].currency || cfg.currency,
          paystackPublicKey: rows[0].paystack_public_key || cfg.paystackPublicKey
        };
      }
    }
  }
  return cfg;
}

export async function fetchProducts() {
  const cfg = await resolveActiveMode();
  if (cfg.mode === "backend") {
    const res = await fetch(`${cfg.backendUrl}/api/products`);
    if (!res.ok) throw new Error("Failed to fetch products from backend.");
    const data = await res.json();
    return data.products || [];
  }
  if (cfg.mode === "supabase") {
    const res = await fetch(`${cfg.supabaseUrl}/rest/v1/products?select=*&order=created_at.desc`, {
      headers: supabaseHeaders(cfg)
    });
    if (!res.ok) throw new Error("Failed to fetch products from Supabase.");
    const rows = await res.json();
    return rows.length ? rows.map(mapSupabaseProduct) : structuredClone(DEFAULT_PRODUCTS);
  }
  return readLocalProducts();
}

export async function adminSignIn({ email, password }) {
  const cfg = await resolveActiveMode();

  if (cfg.mode === "backend") {
    const res = await fetch(`${cfg.backendUrl}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Sign-in failed.");
    setAuthToken(data.token);
    return true;
  }

  if (cfg.mode === "supabase") {
    const res = await fetch(`${cfg.supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: cfg.supabaseAnonKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || data.msg || "Supabase sign-in failed.");
    }
    setAuthToken(data.access_token);
    return true;
  }

  // Local mode: first-time passcode setup or verification
  if (!password || password.length < 4) {
    throw new Error("Please enter a passcode of at least 4 characters.");
  }
  const enteredHash = await sha256Hex(password);
  const existingHash = localStorage.getItem(KEYS.adminHash);
  if (!existingHash) {
    localStorage.setItem(KEYS.adminHash, enteredHash);
  } else if (existingHash !== enteredHash) {
    throw new Error("Incorrect admin passcode.");
  }
  setAuthToken("local-admin-session");
  return true;
}

export async function uploadProductImage(dataUrl, filename) {
  const cfg = await resolveActiveMode();
  if (cfg.mode === "backend") {
    const res = await fetch(`${cfg.backendUrl}/api/uploads`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${getAuthToken()}`
      },
      body: JSON.stringify({ dataUrl, filename })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Image upload failed.");
    return cfg.backendUrl ? `${cfg.backendUrl}${data.url}` : data.url;
  }
  return dataUrl;
}

export async function saveProduct(product, isEdit = false) {
  const cfg = await resolveActiveMode();

  if (cfg.mode === "backend") {
    const url = isEdit
      ? `${cfg.backendUrl}/api/products/${encodeURIComponent(product.id)}`
      : `${cfg.backendUrl}/api/products`;
    const res = await fetch(url, {
      method: isEdit ? "PUT" : "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${getAuthToken()}`
      },
      body: JSON.stringify(product)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to save product.");
    return data.product;
  }

  if (cfg.mode === "supabase") {
    const payload = toSupabaseProduct(product);
    const url = isEdit
      ? `${cfg.supabaseUrl}/rest/v1/products?id=eq.${encodeURIComponent(product.id)}`
      : `${cfg.supabaseUrl}/rest/v1/products`;
    const res = await fetch(url, {
      method: isEdit ? "PATCH" : "POST",
      headers: {
        ...supabaseHeaders(cfg, true),
        Prefer: "return=representation"
      },
      body: JSON.stringify(payload)
    });
    const rows = await res.json();
    if (!res.ok) throw new Error(rows.message || "Failed to save product to Supabase.");
    return mapSupabaseProduct(rows[0]);
  }

  const products = readLocalProducts();
  if (isEdit) {
    const idx = products.findIndex((p) => p.id === product.id);
    if (idx >= 0) products[idx] = product;
    else products.unshift(product);
  } else {
    products.unshift(product);
  }
  writeLocalProducts(products);
  return product;
}

export async function deleteProduct(productId) {
  const cfg = await resolveActiveMode();
  if (cfg.mode === "backend") {
    const res = await fetch(`${cfg.backendUrl}/api/products/${encodeURIComponent(productId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${getAuthToken()}` }
    });
    if (!res.ok) throw new Error("Failed to delete product.");
    return true;
  }
  if (cfg.mode === "supabase") {
    const res = await fetch(
      `${cfg.supabaseUrl}/rest/v1/products?id=eq.${encodeURIComponent(productId)}`,
      {
        method: "DELETE",
        headers: supabaseHeaders(cfg, true)
      }
    );
    if (!res.ok) throw new Error("Failed to delete product from Supabase.");
    return true;
  }
  const products = readLocalProducts().filter((p) => p.id !== productId);
  writeLocalProducts(products);
  return true;
}

export async function fetchOrders() {
  const cfg = await resolveActiveMode();
  if (cfg.mode === "backend") {
    const res = await fetch(`${cfg.backendUrl}/api/orders`, {
      headers: { Authorization: `Bearer ${getAuthToken()}` }
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to load orders.");
    return data.orders || [];
  }
  if (cfg.mode === "supabase") {
    const res = await fetch(`${cfg.supabaseUrl}/rest/v1/orders?select=*&order=created_at.desc`, {
      headers: supabaseHeaders(cfg, true)
    });
    const rows = await res.json();
    if (!res.ok) throw new Error(rows.message || "Failed to load orders from Supabase.");
    return rows.map(mapSupabaseOrder);
  }
  return readLocalOrders();
}

export async function updateOrderFulfillment(orderId, fulfillmentStatus) {
  const cfg = await resolveActiveMode();
  if (cfg.mode === "backend") {
    const res = await fetch(`${cfg.backendUrl}/api/orders/${encodeURIComponent(orderId)}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${getAuthToken()}`
      },
      body: JSON.stringify({ fulfillmentStatus })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to update order.");
    return data.order;
  }
  if (cfg.mode === "supabase") {
    const res = await fetch(
      `${cfg.supabaseUrl}/rest/v1/orders?id=eq.${encodeURIComponent(orderId)}`,
      {
        method: "PATCH",
        headers: {
          ...supabaseHeaders(cfg, true),
          Prefer: "return=representation"
        },
        body: JSON.stringify({ fulfillment_status: fulfillmentStatus })
      }
    );
    const rows = await res.json();
    if (!res.ok) throw new Error(rows.message || "Failed to update order.");
    return mapSupabaseOrder(rows[0]);
  }
  const orders = readLocalOrders();
  const target = orders.find((o) => o.id === orderId);
  if (target) {
    target.fulfillmentStatus = fulfillmentStatus;
    writeLocalOrders(orders);
  }
  return target;
}

export async function saveRemoteSettings(settings) {
  const cfg = saveStoreConfig(settings);
  if (cfg.mode === "backend") {
    const res = await fetch(`${cfg.backendUrl}/api/settings`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${getAuthToken()}`
      },
      body: JSON.stringify({
        currency: cfg.currency,
        paystackPublicKey: cfg.paystackPublicKey
      })
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || "Failed to update backend settings.");
    }
  } else if (cfg.mode === "supabase") {
    const res = await fetch(`${cfg.supabaseUrl}/rest/v1/store_settings?id=eq.1`, {
      method: "PATCH",
      headers: supabaseHeaders(cfg, true),
      body: JSON.stringify({
        currency: cfg.currency,
        paystack_public_key: cfg.paystackPublicKey
      })
    });
    if (!res.ok) throw new Error("Failed to save settings to Supabase.");
  }
  return cfg;
}

export async function createCheckoutOrder({ customer, items, currency }) {
  const cfg = await resolveActiveMode();

  if (cfg.mode === "backend") {
    const res = await fetch(`${cfg.backendUrl}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customer, items, currency })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not create checkout order.");
    return data.order;
  }

  const total = items.reduce((sum, i) => sum + Number(i.price) * Number(i.qty), 0);
  const reference = `KT-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const order = {
    id: reference,
    reference,
    customer,
    items,
    currency,
    total,
    paymentStatus: "pending",
    fulfillmentStatus: "awaiting_payment",
    createdAt: new Date().toISOString()
  };

  if (cfg.mode === "supabase") {
    const res = await fetch(`${cfg.supabaseUrl}/rest/v1/orders`, {
      method: "POST",
      headers: supabaseHeaders(cfg),
      body: JSON.stringify({
        id: order.id,
        reference: order.reference,
        customer_name: customer.name,
        customer_email: customer.email,
        customer_phone: customer.phone,
        customer_address: customer.address,
        customer_city: customer.city,
        items: order.items,
        currency: order.currency,
        total: order.total,
        payment_status: "pending",
        fulfillment_status: "awaiting_payment"
      })
    });
    if (!res.ok) throw new Error("Could not create order in Supabase.");
    return order;
  }

  const orders = readLocalOrders();
  orders.unshift(order);
  writeLocalOrders(orders);
  return order;
}

export async function verifyPaystackOrder(reference, isTestFallback = false) {
  const cfg = await resolveActiveMode();

  if (cfg.mode === "backend" && !isTestFallback) {
    const res = await fetch(`${cfg.backendUrl}/api/paystack/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reference })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Paystack verification failed.");
    return data.order;
  }

  if (cfg.mode === "supabase" && !isTestFallback) {
    const res = await fetch(`${cfg.supabaseUrl}/functions/v1/verify-paystack`, {
      method: "POST",
      headers: supabaseHeaders(cfg),
      body: JSON.stringify({ reference })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Supabase Paystack verification failed.");
    return data.order;
  }

  // Browser preview / Paystack inline callback record update
  const orders = readLocalOrders();
  const order = orders.find((o) => o.reference === reference);
  if (order) {
    order.paymentStatus = isTestFallback ? "demo_reserved" : "paid_unverified";
    order.fulfillmentStatus = "processing";
    order.paidAt = new Date().toISOString();
    writeLocalOrders(orders);
  }
  return order;
}

function loadPaystackScript() {
  if (window.PaystackPop) return Promise.resolve(window.PaystackPop);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://js.paystack.co/v1/inline.js";
    script.async = true;
    script.onload = () => {
      if (window.PaystackPop) resolve(window.PaystackPop);
      else reject(new Error("Paystack script loaded without PaystackPop."));
    };
    script.onerror = () => reject(new Error("Failed to load Paystack Checkout script."));
    document.head.appendChild(script);
  });
}

export async function launchPaystackCheckout({
  publicKey,
  email,
  amount,
  currency,
  reference,
  customerName,
  onSuccess,
  onCancel
}) {
  const PaystackPop = await loadPaystackScript();
  const handler = PaystackPop.setup({
    key: publicKey,
    email,
    amount: Math.round(Number(amount) * 100),
    currency,
    ref: reference,
    metadata: {
      custom_fields: [
        {
          display_name: "Customer Name",
          variable_name: "customer_name",
          value: customerName || email
        },
        {
          display_name: "Brand",
          variable_name: "brand",
          value: "KOUTOR — Culture to the Streets"
        }
      ]
    },
    callback(response) {
      onSuccess?.(response);
    },
    onClose() {
      onCancel?.();
    }
  });
  handler.openIframe();
}
