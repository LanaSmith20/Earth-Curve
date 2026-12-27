// Earth & Curve | Admin dashboard. Save as admin.js in the project root.
// No secrets, client-side admin privileges, or personal customer details.
"use strict";

const el = (id) => document.getElementById(id);
const integer = new Intl.NumberFormat("en-GB");
const money = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
});
const dateTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/London",
});
let dashboard = null;
let busy = false;

function number(value) {
  return Number.isFinite(value) ? integer.format(value) : "—";
}
function price(value, currency = "GBP") {
  return Number.isFinite(value) && currency === "GBP"
    ? money.format(value / 100)
    : "—";
}
function date(value) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : dateTime.format(d);
}
function human(value) {
  const s = String(value ?? "").replaceAll("_", " ");
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "—";
}
function node(tag, content, className) {
  const element = document.createElement(tag);
  if (content != null) element.textContent = String(content);
  if (className) element.className = className;
  return element;
}
function cell(row, content, className) {
  const td = node("td", null, className);
  if (content instanceof Node) td.append(content);
  else td.textContent = String(content ?? "—");
  row.append(td);
  return td;
}
function badge(text, variant = "") {
  return node("span", text, "badge" + (variant ? " " + variant : ""));
}
function emptyRow(target, count, message) {
  const row = node("tr");
  const td = node("td", message, "empty");
  td.colSpan = count;
  row.append(td);
  target.append(row);
}
function show(view) {
  for (const name of ["initial", "login", "dashboard"]) {
    el(name + "-view").hidden = name !== view;
  }
}
function setBusy(value) {
  busy = value;
  for (const id of [
    "retry-button",
    "login-button",
    "refresh-button",
    "logout-button",
  ]) {
    el(id).disabled = value;
  }
}
function clearData() {
  dashboard = null;
  el("order-rows").replaceChildren();
  el("inventory-rows").replaceChildren();
  el("order-count").textContent = "";
  el("inventory-count").textContent = "";
  for (const id of [
    "revenue",
    "paid",
    "total",
    "processing",
    "production",
    "variants",
    "ready",
    "reserved",
  ]) {
    el("metric-" + id).textContent = "—";
  }
}
function showLogin(message = "") {
  clearData();
  el("password").value = "";
  el("login-error").textContent = message;
  show("login");
}
function dashboardStatus(message, error = false) {
  const status = el("dashboard-status");
  status.textContent = message;
  status.classList.toggle("error", error);
}

async function api(method = "GET", body) {
  const options = {
    method,
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  };
  if (body) {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(body);
  }
  const response = await fetch("/api/admin", options);
  let data;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { response, data };
}

function requiresProduction(order) {
  return (
    order.status === "processing" &&
    (order.items || []).some((item) => Number(item.production_days) > 0)
  );
}
function searchable(value) {
  return String(value ?? "").toLocaleLowerCase("en-GB");
}

function renderOrders() {
  if (!dashboard) return;
  const query = searchable(el("order-search").value.trim()).replace(/^#/, "");
  const filter = el("order-filter").value;
  const orders = dashboard.orders.filter((o) => {
    if (filter === "processing" && o.status !== "processing") return false;
    if (filter === "paid" && o.payment_status !== "paid") return false;
    if (filter === "production" && !requiresProduction(o)) return false;
    const combined = [
      o.order_number,
      ...(o.items || []).flatMap((i) => [i.product_name, i.colour_name, i.sku]),
    ]
      .map(searchable)
      .join(" ");
    return combined.includes(query);
  });
  const target = el("order-rows");
  target.replaceChildren();
  for (const order of orders) {
    const row = node("tr");
    cell(row, "#" + order.order_number, "order-title");
    cell(row, date(order.created_at));
    const items = Array.isArray(order.items) ? order.items : [];
    const details = node("details");
    const quantity = items.reduce(
      (sum, i) => sum + (Number(i.quantity) || 0),
      0,
    );
    details.append(
      node("summary", quantity + (quantity === 1 ? " item" : " items")),
    );
    const list = node("ul", null, "line-list");
    for (const item of items) {
      const li = node(
        "li",
        (item.quantity ?? "—") +
          " × " +
          (item.product_name || "Product") +
          " · " +
          (item.colour_name || "—"),
      );
      li.append(
        node(
          "span",
          price(item.total_price, order.currency) +
            (Number(item.production_days) > 0
              ? " · " + item.production_days + " day lead time"
              : ""),
          "muted",
        ),
      );
      list.append(li);
    }
    if (!items.length) list.append(node("li", "No item details"));
    details.append(list);
    cell(row, details);
    cell(
      row,
      badge(
        human(order.payment_status),
        order.payment_status === "paid" ? "good" : "neutral",
      ),
    );
    const status = cell(
      row,
      badge(
        human(order.status),
        order.status === "processing" ? "" : "neutral",
      ),
    );
    if (requiresProduction(order)) {
      status.append(node("span", "Production required", "sku"));
    }
    cell(row, price(order.total, order.currency), "number");
    target.append(row);
  }
  if (!orders.length) emptyRow(target, 6, "No matching test orders.");
  el("order-count").textContent =
    "Showing " +
    number(orders.length) +
    " of " +
    number(dashboard.orders.length) +
    " recent orders";
}

function renderInventory() {
  if (!dashboard) return;
  const query = searchable(el("inventory-search").value.trim());
  const filter = el("inventory-filter").value;
  const variants = dashboard.inventory.filter((i) => {
    if (filter === "ready" && !(i.available_stock > 0)) return false;
    if (filter === "reserved" && !(i.reserved_stock > 0)) return false;
    if (filter === "made" && i.made_to_order !== true) return false;
    if (filter === "out" && (i.available_stock > 0 || i.made_to_order === true))
      return false;
    return [i.product_name, i.colour_name, i.sku]
      .map(searchable)
      .join(" ")
      .includes(query);
  });
  const target = el("inventory-rows");
  target.replaceChildren();
  for (const i of variants) {
    const row = node("tr");
    const product = cell(
      row,
      node("strong", i.product_name || "Product variant"),
      "product",
    );
    product.append(node("span", i.sku || "—", "sku"));
    cell(row, i.colour_name || "—");
    cell(row, number(i.stock_on_hand), "number");
    cell(row, number(i.reserved_stock), "number");
    cell(row, number(i.available_stock), "number");
    const production = cell(
      row,
      badge(
        i.made_to_order === true
          ? "Made to order"
          : i.available_stock > 0
            ? "Ready stock"
            : "Unavailable",
        i.made_to_order === true ? "" : i.available_stock > 0 ? "good" : "warn",
      ),
    );
    if (i.made_to_order === true && Number(i.production_days) > 0) {
      production.append(
        node("span", i.production_days + " working day lead time", "sku"),
      );
    }
    target.append(row);
  }
  if (!variants.length) emptyRow(target, 6, "No matching test variants.");
  el("inventory-count").textContent =
    "Showing " +
    number(variants.length) +
    " of " +
    number(dashboard.inventory.length) +
    " variants";
}

function render(data) {
  dashboard = data;
  const s = data.summary;
  el("metric-revenue").textContent = price(s.paid_total_gbp);
  el("metric-paid").textContent = number(s.paid_orders);
  el("metric-total").textContent =
    number(s.total_orders) + " total test orders";
  el("metric-processing").textContent = number(s.processing_orders);
  el("metric-production").textContent = number(s.orders_requiring_production);
  el("metric-variants").textContent = number(s.total_variants);
  el("metric-ready").textContent = number(s.ready_units);
  el("metric-reserved").textContent = number(s.reserved_units);
  renderOrders();
  renderInventory();
  show("dashboard");
  dashboardStatus(
    "Last updated " + date(new Date().toISOString()) + " · Read-only",
  );
}

async function loadDashboard(afterLogin = false) {
  try {
    const { response, data } = await api();
    if ([401, 403].includes(response.status)) {
      showLogin(
        afterLogin
          ? "Your account could not access the dashboard."
          : dashboard
            ? "Your session ended. Please sign in again."
            : "",
      );
      return;
    }
    if (
      !response.ok ||
      data?.success !== true ||
      data?.test_mode !== true ||
      !data.summary ||
      !Array.isArray(data.orders) ||
      !Array.isArray(data.inventory)
    ) {
      throw new Error("Dashboard unavailable");
    }
    render(data);
  } catch {
    const message = "Could not load test data. Please try again.";
    if (dashboard)
      dashboardStatus(message + " Showing the last loaded data.", true);
    else if (afterLogin) showLogin(message);
    else {
      el("initial-status").textContent = message;
      el("retry-button").hidden = false;
      show("initial");
    }
  }
}

async function refresh() {
  if (busy) return;
  setBusy(true);
  dashboardStatus("Refreshing test data…");
  try {
    await loadDashboard();
  } finally {
    setBusy(false);
  }
}

el("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  setBusy(true);
  el("login-error").textContent = "";
  el("login-button").textContent = "Signing in…";
  const body = {
    action: "login",
    email: el("email").value.trim(),
    password: el("password").value,
  };
  try {
    const { response, data } = await api("POST", body);
    el("password").value = "";
    body.password = "";
    if (!response.ok || data?.success !== true) {
      el("login-error").textContent =
        response.status === 429
          ? "Too many attempts. Try again later."
          : response.status === 401
            ? "Unable to sign in. Check your details."
            : "Sign-in is unavailable. Please try again.";
      return;
    }
    await loadDashboard(true);
  } catch {
    el("login-error").textContent = "Unable to connect. Please try again.";
  } finally {
    body.password = "";
    el("password").value = "";
    el("login-button").textContent = "Sign in";
    setBusy(false);
  }
});

el("logout-button").addEventListener("click", async () => {
  if (busy) return;
  setBusy(true);
  // Hide the dashboard immediately. If logout fails, allow a retry without
  // displaying any previously loaded data.
  clearData();
  show("initial");
  el("initial-status").textContent = "Signing out…";
  el("retry-button").hidden = true;
  try {
    const { response, data } = await api("POST", { action: "logout" });
    if (!response.ok || data?.success !== true)
      throw new Error("Logout failed");
    showLogin();
    el("email").value = "";
    el("email").focus();
  } catch {
    el("initial-status").textContent =
      "Could not end your session. Please retry sign-out.";
    el("retry-button").textContent = "Retry sign-out";
    el("retry-button").hidden = false;
    el("retry-button").dataset.action = "logout";
  } finally {
    setBusy(false);
  }
});

el("retry-button").addEventListener("click", () => {
  if (el("retry-button").dataset.action === "logout") {
    el("logout-button").click();
  } else refresh();
});
el("refresh-button").addEventListener("click", refresh);
el("order-search").addEventListener("input", renderOrders);
el("order-filter").addEventListener("change", renderOrders);
el("inventory-search").addEventListener("input", renderInventory);
el("inventory-filter").addEventListener("change", renderInventory);

refresh();
