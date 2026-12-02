import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { DEFAULT_PRODUCTS } from "../store-data.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(__dirname, "data");
const UPLOADS_DIR = path.join(__dirname, "uploads");
const STORE_FILE = path.join(DATA_DIR, "store.json");

const PORT = Number(process.env.PORT || 4000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || "";
const PAYSTACK_PUBLIC_KEY = process.env.PAYSTACK_PUBLIC_KEY || "";
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "*";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml"
};

function ensureStorage() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (!fs.existsSync(STORE_FILE)) {
    const initial = {
      products: structuredClone(DEFAULT_PRODUCTS),
      orders: [],
      settings: {
        currency: process.env.STORE_CURRENCY || "NGN",
        paystackPublicKey: PAYSTACK_PUBLIC_KEY
      }
    };
    fs.writeFileSync(STORE_FILE, JSON.stringify(initial, null, 2));
  }
}

function readStore() {
  ensureStorage();
  return JSON.parse(fs.readFileSync(STORE_FILE, "utf8"));
}

function writeStore(store) {
  ensureStorage();
  fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2));
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization"
  });
  res.end(JSON.stringify(data));
}

function parseJsonBody(req, maxBytes = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function signToken(payloadObj) {
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function requireAdmin(req, res) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  const session = verifyToken(token);
  if (!session || session.role !== "admin") {
    sendJson(res, 401, { error: "Unauthorized. Please sign in as admin." });
    return null;
  }
  return session;
}

function safeCompare(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function calculateOrderTotals(items, products, currency) {
  let total = 0;
  const normalizedItems = [];

  for (const item of items) {
    const product = products.find((p) => p.id === item.id);
    if (!product) {
      throw new Error(`Product not found: ${item.id}`);
    }
    const qty = Math.max(1, Number(item.qty || 1));
    if (typeof product.stock === "number" && product.stock < qty) {
      throw new Error(`Insufficient stock for ${product.name}`);
    }
    const unitPrice = currency === "USD" ? Number(product.priceUsd) : Number(product.priceNgn);
    total += unitPrice * qty;
    normalizedItems.push({
      id: product.id,
      code: product.code,
      name: product.name,
      swatchName: item.swatchName || product.swatches?.[0]?.name || "Standard",
      size: item.size || "M",
      qty,
      unitPrice
    });
  }

  return { normalizedItems, total };
}

function serveStaticFile(res, filePath) {
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    res.end(content);
  });
}

export function createServer() {
  ensureStorage();

  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = url.pathname;

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
        "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type,Authorization"
      });
      res.end();
      return;
    }

    try {
      // Health check
      if (pathname === "/api/health" && req.method === "GET") {
        sendJson(res, 200, {
          ok: true,
          paystackConfigured: Boolean(PAYSTACK_SECRET_KEY),
          adminPasswordConfigured: Boolean(ADMIN_PASSWORD)
        });
        return;
      }

      // Admin login
      if (pathname === "/api/admin/login" && req.method === "POST") {
        if (!ADMIN_PASSWORD) {
          sendJson(res, 503, { error: "ADMIN_PASSWORD is not set in server environment." });
          return;
        }
        const { password = "" } = await parseJsonBody(req);
        if (!safeCompare(String(password), ADMIN_PASSWORD)) {
          sendJson(res, 401, { error: "Invalid admin password." });
          return;
        }
        const token = signToken({
          role: "admin",
          exp: Date.now() + 1000 * 60 * 60 * 24
        });
        sendJson(res, 200, { token });
        return;
      }

      // Public store settings (public key & currency only)
      if (pathname === "/api/settings" && req.method === "GET") {
        const store = readStore();
        sendJson(res, 200, {
          currency: store.settings?.currency || "NGN",
          paystackPublicKey: store.settings?.paystackPublicKey || PAYSTACK_PUBLIC_KEY
        });
        return;
      }

      if (pathname === "/api/settings" && req.method === "PUT") {
        if (!requireAdmin(req, res)) return;
        const body = await parseJsonBody(req);
        const store = readStore();
        store.settings = {
          currency: body.currency === "USD" ? "USD" : "NGN",
          paystackPublicKey: String(body.paystackPublicKey || "").trim()
        };
        writeStore(store);
        sendJson(res, 200, store.settings);
        return;
      }

      // Products CRUD
      if (pathname === "/api/products" && req.method === "GET") {
        const store = readStore();
        sendJson(res, 200, { products: store.products });
        return;
      }

      if (pathname === "/api/products" && req.method === "POST") {
        if (!requireAdmin(req, res)) return;
        const body = await parseJsonBody(req);
        if (!body.name || (!body.priceNgn && !body.priceUsd)) {
          sendJson(res, 400, { error: "Product name and price are required." });
          return;
        }
        const store = readStore();
        const id = body.id || `kt-${Date.now().toString(36)}`;
        const product = {
          id,
          code: body.code || id.toUpperCase(),
          name: String(body.name).trim(),
          shortName: String(body.shortName || body.name).trim(),
          subtitle: String(body.subtitle || "KOUTOR Drop").trim(),
          cultureTag: String(body.cultureTag || "KOUTOR HERITAGE").trim(),
          priceNgn: Number(body.priceNgn || Math.round(Number(body.priceUsd || 0) * 1500)),
          priceUsd: Number(body.priceUsd || Math.round(Number(body.priceNgn || 0) / 1500)),
          stock: Number(body.stock ?? 20),
          fabric: String(body.fabric || "320 GSM Nigerian Cotton").trim(),
          motif: String(body.motif || "KOUTOR Crowned Eagle").trim(),
          silhouette: body.silhouette || "tee",
          image: body.image || "assets/koutor-crest.jpg",
          sizes: Array.isArray(body.sizes) && body.sizes.length ? body.sizes : ["S", "M", "L", "XL"],
          story: String(body.story || "Culture to the Streets.").trim(),
          swatches:
            Array.isArray(body.swatches) && body.swatches.length
              ? body.swatches
              : [{ name: "Obsidian Ink", primary: "#141418", secondary: "#d4a853", pattern: "uli" }]
        };
        store.products.unshift(product);
        writeStore(store);
        sendJson(res, 201, { product });
        return;
      }

      if (pathname.startsWith("/api/products/") && req.method === "PUT") {
        if (!requireAdmin(req, res)) return;
        const id = decodeURIComponent(pathname.replace("/api/products/", ""));
        const body = await parseJsonBody(req);
        const store = readStore();
        const idx = store.products.findIndex((p) => p.id === id);
        if (idx === -1) {
          sendJson(res, 404, { error: "Product not found." });
          return;
        }
        store.products[idx] = { ...store.products[idx], ...body, id };
        writeStore(store);
        sendJson(res, 200, { product: store.products[idx] });
        return;
      }

      if (pathname.startsWith("/api/products/") && req.method === "DELETE") {
        if (!requireAdmin(req, res)) return;
        const id = decodeURIComponent(pathname.replace("/api/products/", ""));
        const store = readStore();
        const next = store.products.filter((p) => p.id !== id);
        if (next.length === store.products.length) {
          sendJson(res, 404, { error: "Product not found." });
          return;
        }
        store.products = next;
        writeStore(store);
        sendJson(res, 200, { deleted: id });
        return;
      }

      // Base64 Image Upload for Admin Product Photos
      if (pathname === "/api/uploads" && req.method === "POST") {
        if (!requireAdmin(req, res)) return;
        const { dataUrl, filename = "product.jpg" } = await parseJsonBody(req, 6 * 1024 * 1024);
        const match = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i.exec(dataUrl || "");
        if (!match) {
          sendJson(res, 400, { error: "Invalid image data URL." });
          return;
        }
        const ext = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
        const safeBase = path.basename(filename, path.extname(filename)).replace(/[^a-z0-9_-]/gi, "-");
        const outName = `${safeBase}-${Date.now()}.${ext}`;
        fs.writeFileSync(path.join(UPLOADS_DIR, outName), Buffer.from(match[2], "base64"));
        sendJson(res, 201, { url: `/uploads/${outName}` });
        return;
      }

      // Orders
      if (pathname === "/api/orders" && req.method === "GET") {
        if (!requireAdmin(req, res)) return;
        const store = readStore();
        sendJson(res, 200, { orders: store.orders });
        return;
      }

      if (pathname === "/api/orders" && req.method === "POST") {
        const body = await parseJsonBody(req);
        const store = readStore();
        const currency = body.currency === "USD" ? "USD" : "NGN";
        if (!body.customer?.email || !Array.isArray(body.items) || body.items.length === 0) {
          sendJson(res, 400, { error: "Customer email and cart items are required." });
          return;
        }
        const { normalizedItems, total } = calculateOrderTotals(body.items, store.products, currency);
        const reference = `KT-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
        const order = {
          id: reference,
          reference,
          customer: {
            name: String(body.customer.name || "").trim(),
            email: String(body.customer.email).trim(),
            phone: String(body.customer.phone || "").trim(),
            address: String(body.customer.address || "").trim(),
            city: String(body.customer.city || "").trim()
          },
          items: normalizedItems,
          currency,
          total,
          paymentStatus: "pending",
          fulfillmentStatus: "awaiting_payment",
          createdAt: new Date().toISOString()
        };
        store.orders.unshift(order);
        writeStore(store);
        sendJson(res, 201, { order });
        return;
      }

      if (pathname.startsWith("/api/orders/") && req.method === "PATCH") {
        if (!requireAdmin(req, res)) return;
        const id = decodeURIComponent(pathname.replace("/api/orders/", ""));
        const body = await parseJsonBody(req);
        const store = readStore();
        const order = store.orders.find((o) => o.id === id);
        if (!order) {
          sendJson(res, 404, { error: "Order not found." });
          return;
        }
        if (body.fulfillmentStatus) order.fulfillmentStatus = String(body.fulfillmentStatus);
        writeStore(store);
        sendJson(res, 200, { order });
        return;
      }

      // Paystack Server-Side Verification
      if (pathname === "/api/paystack/verify" && req.method === "POST") {
        const { reference } = await parseJsonBody(req);
        if (!reference) {
          sendJson(res, 400, { error: "Paystack reference is required." });
          return;
        }
        const store = readStore();
        const order = store.orders.find((o) => o.reference === reference);
        if (!order) {
          sendJson(res, 404, { error: "Order not found for reference." });
          return;
        }

        if (!PAYSTACK_SECRET_KEY) {
          sendJson(res, 503, {
            error: "PAYSTACK_SECRET_KEY is not configured on the backend server."
          });
          return;
        }

        const verifyResp = await fetch(
          `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
          {
            headers: {
              Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`
            }
          }
        );
        const paystackData = await verifyResp.json();

        if (!verifyResp.ok || !paystackData.status || paystackData.data?.status !== "success") {
          sendJson(res, 400, {
            error: paystackData.message || "Paystack transaction could not be verified.",
            details: paystackData
          });
          return;
        }

        // Paystack returns amount in kobo / cents (x100)
        const expectedMinor = Math.round(order.total * 100);
        if (Number(paystackData.data.amount) < expectedMinor) {
          sendJson(res, 400, { error: "Paid amount does not match order total." });
          return;
        }

        if (order.paymentStatus !== "paid") {
          order.paymentStatus = "paid";
          order.fulfillmentStatus = "processing";
          order.paidAt = paystackData.data.paid_at || new Date().toISOString();
          order.paystackChannel = paystackData.data.channel || "card";

          for (const item of order.items) {
            const prod = store.products.find((p) => p.id === item.id);
            if (prod && typeof prod.stock === "number") {
              prod.stock = Math.max(0, prod.stock - item.qty);
            }
          }
          writeStore(store);
        }

        sendJson(res, 200, { verified: true, order });
        return;
      }

      // Serve uploaded product images safely
      if (pathname.startsWith("/uploads/")) {
        const cleanName = path.basename(pathname);
        serveStaticFile(res, path.join(UPLOADS_DIR, cleanName));
        return;
      }

      // Serve static storefront & admin files
      const requested = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const safePath = path.normalize(requested).replace(/^(\.\.(\/|\\|$))+/, "");
      if (safePath.startsWith(".antigravity") || safePath.startsWith("server")) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      serveStaticFile(res, path.join(ROOT_DIR, safePath));
    } catch (err) {
      sendJson(res, 500, { error: err.message || "Internal server error" });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const server = createServer();
  server.listen(PORT, () => {
    console.log(`KOUTOR store server listening on http://localhost:${PORT}`);
  });
}
