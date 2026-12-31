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
let dashboardFresh = false;
let stockEditor = null;
let orderEditor = null;
let catalog = null;
let catalogFresh = false;
let catalogEditor = null;
let catalogIdEdited = false;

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
    "stock-save",
    "stock-cancel",
    "order-save",
    "order-cancel",
    "catalog-save",
    "catalog-cancel",
  ]) {
    el(id).disabled = value;
  }
  el("stock-quantity").disabled = value;
  el("catalog-add").disabled = value || !catalogFresh;
  el("catalog-fields").disabled = value;
  for (const button of document.querySelectorAll(".catalog-edit-button")) {
    button.disabled = value || !catalogFresh;
  }
  for (const button of document.querySelectorAll(
    ".stock-edit-button, .order-edit-button",
  )) {
    button.disabled = value || !dashboardFresh;
  }
}
function clearData() {
  dashboard = null;
  dashboardFresh = false;
  closeStockEditor();
  closeOrderEditor();
  closeCatalogEditor();
  catalog = null;
  catalogFresh = false;
  el("catalog-rows").replaceChildren();
  el("catalog-count").textContent = "";
  catalogNotice("");
  el("catalog-add").disabled = true;
  stockNotice("");
  orderNotice("");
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

async function api(method = "GET", body, view = "") {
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
  const response = await fetch(
    view === "catalog" ? "/api/admin?view=catalog" : "/api/admin",
    options,
  );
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
    order.payment_status === "paid" &&
    ["processing", "in_production"].includes(order.status) &&
    (order.items || []).some((item) => Number(item.production_days) > 0)
  );
}
function orderLabel(status) {
  return status === "delivered" ? "Completed" : human(status);
}
const orderActions = Object.freeze({
  in_production: "Start production",
  ready_to_dispatch: "Mark ready",
  shipped: "Mark shipped",
  delivered: "Complete order",
});
function editableNext(order) {
  if (
    order.payment_status !== "paid" ||
    !Number.isSafeInteger(order.order_number) ||
    order.order_number < 1 ||
    !Array.isArray(order.next_statuses) ||
    order.next_statuses.length !== 1
  )
    return null;
  const next = order.next_statuses[0];
  return typeof next === "string" && Object.hasOwn(orderActions, next)
    ? next
    : null;
}
function searchable(value) {
  return String(value ?? "").toLocaleLowerCase("en-GB");
}

function renderOrders() {
  if (!dashboard) return;
  const query = searchable(el("order-search").value.trim()).replace(/^#/, "");
  const filter = el("order-filter").value;
  const orders = dashboard.orders.filter((o) => {
    if (
      [
        "processing",
        "in_production",
        "ready_to_dispatch",
        "shipped",
        "delivered",
      ].includes(filter) &&
      o.status !== filter
    )
      return false;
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
        orderLabel(order.status),
        ["ready_to_dispatch", "shipped", "delivered"].includes(order.status)
          ? "good"
          : ["processing", "in_production"].includes(order.status)
            ? ""
            : "neutral",
      ),
    );
    if (order.status === "processing" && requiresProduction(order)) {
      status.append(node("span", "Production required", "sku"));
    }
    cell(row, price(order.total, order.currency), "number");
    const next = editableNext(order);
    if (next) {
      const action = node(
        "button",
        orderActions[next],
        "btn btn-quiet order-edit-button",
      );
      action.type = "button";
      action.setAttribute(
        "aria-label",
        orderActions[next] + " for order " + order.order_number,
      );
      action.disabled = busy || !dashboardFresh;
      action.addEventListener("click", () => openOrderEditor(order, next));
      cell(row, action);
    } else {
      cell(row, "—", "muted");
    }
    target.append(row);
  }
  if (!orders.length) emptyRow(target, 7, "No matching test orders.");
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
    const edit = node(
      "button",
      "Edit stock",
      "btn btn-quiet stock-edit-button",
    );
    edit.type = "button";
    edit.setAttribute("aria-label", "Edit stock for " + (i.sku || "variant"));
    edit.disabled = busy || !dashboardFresh;
    edit.addEventListener("click", () => openStockEditor(i));
    cell(row, edit);
    target.append(row);
  }
  if (!variants.length) emptyRow(target, 7, "No matching test variants.");
  el("inventory-count").textContent =
    "Showing " +
    number(variants.length) +
    " of " +
    number(dashboard.inventory.length) +
    " variants";
}

function render(data) {
  dashboard = data;
  dashboardFresh = true;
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
    "Last updated " + date(new Date().toISOString()) + " · Sandbox",
  );
}

async function loadDashboard(afterLogin = false) {
  catalogFresh = false;
  dashboardFresh = false;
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
    await loadCatalog();
    return Boolean(dashboard);
  } catch {
    const message = "Could not load test data. Please try again.";
    if (dashboard)
      dashboardStatus(
        message + " Editing is paused until data refreshes.",
        true,
      );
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
  stockNotice("");
  orderNotice("");
  catalogNotice("");
  dashboardStatus("Refreshing test data…");
  try {
    await loadDashboard();
  } finally {
    setBusy(false);
  }
}

function stockNotice(message, error = false) {
  const status = el("stock-notice");
  status.textContent = message;
  status.classList.toggle("error", error);
}

function closeStockEditor() {
  stockEditor = null;
  if (el("stock-dialog").open) el("stock-dialog").close();
  el("stock-quantity").value = "";
  el("stock-error").textContent = "";
}

function openStockEditor(item) {
  if (
    busy ||
    !dashboardFresh ||
    !item.sku ||
    !Number.isInteger(item.stock_on_hand) ||
    !Number.isInteger(item.reserved_stock)
  )
    return;
  stockEditor = {
    sku: item.sku,
    expected_stock: item.stock_on_hand,
    expected_reserved: item.reserved_stock,
  };
  stockNotice("");
  el("stock-product").textContent =
    (item.product_name || "Product") + " · " + (item.colour_name || "—");
  el("stock-sku").textContent = item.sku;
  el("stock-physical").textContent = number(item.stock_on_hand);
  el("stock-reserved").textContent = number(item.reserved_stock);
  el("stock-quantity").min = String(item.reserved_stock);
  el("stock-quantity").value = String(item.stock_on_hand);
  el("stock-error").textContent = "";
  el("stock-dialog").showModal();
  el("stock-quantity").focus();
  el("stock-quantity").select();
}

el("stock-cancel").addEventListener("click", () => {
  if (!busy) closeStockEditor();
});
el("stock-dialog").addEventListener("cancel", (event) => {
  event.preventDefault();
  if (!busy) closeStockEditor();
});

el("stock-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy || !dashboardFresh || !stockEditor) return;
  const editor = { ...stockEditor };
  const value = el("stock-quantity").value.trim();
  const newStock = Number(value);
  if (
    !value ||
    !Number.isInteger(newStock) ||
    newStock < 0 ||
    newStock > 10000
  ) {
    el("stock-error").textContent =
      "Enter a whole stock quantity from 0 to 10,000.";
    return;
  }
  if (newStock < editor.expected_reserved) {
    el("stock-error").textContent =
      "Physical stock cannot be lower than reserved stock.";
    return;
  }
  setBusy(true);
  el("stock-save").textContent = "Saving…";
  el("stock-error").textContent = "";
  try {
    const { response, data } = await api("POST", {
      action: "stock_update",
      ...editor,
      new_stock: newStock,
    });
    if ([401, 403].includes(response.status)) {
      showLogin(
        "Your session ended or access was denied. Please sign in again.",
      );
      return;
    }

    if (
      response.ok &&
      data?.success === true &&
      data.test_mode === true &&
      data.sku === editor.sku &&
      data.stock_on_hand === newStock
    ) {
      closeStockEditor();
      const refreshed = await loadDashboard();
      if (dashboard) {
        stockNotice(
          data.changed
            ? editor.sku +
                ": saved " +
                number(newStock) +
                " physical units." +
                (refreshed ? "" : " Refresh data to see the new stock.")
            : "No change was needed.",
          !refreshed,
        );
      }
      return;
    }

    closeStockEditor();
    const refreshed = await loadDashboard();
    if (dashboard) {
      const messages = {
        stock_changed: "Stock changed while you were editing.",
        below_reserved: "Reserved stock is protected.",
        variant_not_found: "This variant is no longer available.",
        invalid_stock: "The stock quantity was not accepted.",
      };
      const message =
        data?.code && Object.hasOwn(messages, data.code)
          ? messages[data.code]
          : "Could not confirm the stock update.";
      stockNotice(
        message +
          (refreshed
            ? " Review the latest quantities before editing again."
            : " Refresh data before trying again."),
        true,
      );
    }
  } catch {
    closeStockEditor();
    const refreshed = await loadDashboard();
    if (dashboard)
      stockNotice(
        "Could not confirm the stock update." +
          (refreshed
            ? " Check the current quantity before trying again."
            : " Refresh data before trying again."),
        true,
      );
  } finally {
    el("stock-save").textContent = "Save stock";
    setBusy(false);
  }
});

function orderNotice(message, error = false) {
  const status = el("order-notice");
  status.textContent = message;
  status.classList.toggle("error", error);
}

function closeOrderEditor() {
  orderEditor = null;
  if (el("order-dialog").open) el("order-dialog").close();
}

function openOrderEditor(order, next) {
  if (busy || !dashboardFresh || editableNext(order) !== next) return;
  orderEditor = {
    order_number: order.order_number,
    expected_status: order.status,
    new_status: next,
  };
  orderNotice("");
  el("order-dialog-number").textContent = "Order #" + order.order_number;
  el("order-current").textContent = orderLabel(order.status);
  el("order-next").textContent = orderLabel(next);
  el("order-dialog").showModal();
  el("order-cancel").focus();
}

el("order-cancel").addEventListener("click", () => {
  if (!busy) closeOrderEditor();
});
el("order-dialog").addEventListener("cancel", (event) => {
  event.preventDefault();
  if (!busy) closeOrderEditor();
});

el("order-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy || !dashboardFresh || !orderEditor) return;
  const editor = { ...orderEditor };
  setBusy(true);
  el("order-save").textContent = "Saving…";
  try {
    const { response, data } = await api("POST", {
      action: "order_update",
      ...editor,
    });
    if ([401, 403].includes(response.status)) {
      showLogin(
        "Your session ended or access was denied. Please sign in again.",
      );
      return;
    }
    closeOrderEditor();
    const refreshed = await loadDashboard();
    if (dashboard) {
      if (
        response.ok &&
        data?.success === true &&
        data.test_mode === true &&
        data.order_number === editor.order_number &&
        data.previous_status === editor.expected_status &&
        data.status === editor.new_status
      ) {
        orderNotice(
          "Order #" +
            editor.order_number +
            " updated to " +
            orderLabel(editor.new_status) +
            "." +
            (refreshed ? "" : " Refresh to see the new status."),
          !refreshed,
        );
      } else {
        const messages = {
          order_changed: "The order was updated while you were editing.",
          order_not_paid: "Only paid orders can be progressed.",
          order_not_found: "This test order was not found.",
          invalid_transition: "That is not the permitted next stage.",
          invalid_order_status: "The order change was not accepted.",
        };
        const message =
          data?.code && Object.hasOwn(messages, data.code)
            ? messages[data.code]
            : "Could not confirm the order update.";
        orderNotice(
          message +
            (refreshed
              ? " Review the latest status before trying again."
              : " Refresh data before trying again."),
          true,
        );
      }
    }
  } catch {
    closeOrderEditor();
    const refreshed = await loadDashboard();
    if (dashboard)
      orderNotice(
        "Could not confirm the order update." +
          (refreshed
            ? " Check the current status before trying again."
            : " Refresh data before trying again."),
        true,
      );
  } finally {
    el("order-save").textContent = "Confirm change";
    setBusy(false);
  }
});

// Private catalogue draft workspace, independent of checkout and inventory.
function catalogNotice(message, error = false) {
  const status = el("catalog-notice");
  status.textContent = message;
  status.classList.toggle("error", error);
}

function localImage(value) {
  return (
    typeof value === "string" &&
    /^\/?image\/[a-z0-9][a-z0-9 _./-]*\.(png|jpg|jpeg|webp|avif|gif)$/i.test(
      value,
    ) &&
    !value.includes("..") &&
    !value.includes("//")
  );
}

function renderCatalog() {
  if (!catalog) return;
  const q = searchable(el("catalog-search").value.trim());
  const drafts = catalog.drafts.filter((d) =>
    [d.name, d.id, d.category].map(searchable).join(" ").includes(q),
  );
  const target = el("catalog-rows");
  target.replaceChildren();
  for (const draft of drafts) {
    const row = node("tr");
    const product = node("div", null, "catalog-product");
    const thumb = node("div", null, "catalog-thumb");
    const placeholder = node("span", "No photo", "catalog-thumb-placeholder");
    thumb.append(placeholder);
    if (localImage(draft.image)) {
      const img = node("img");
      img.alt = "";
      img.loading = "lazy";
      img.hidden = true;
      img.addEventListener("load", () => {
        img.hidden = false;
        placeholder.hidden = true;
      });
      img.addEventListener("error", () => {
        img.hidden = true;
        placeholder.hidden = false;
      });
      img.src = "/" + draft.image.replace(/^\//, "");
      thumb.append(img);
    }
    const info = node("div");
    info.append(node("strong", draft.name), node("span", draft.id, "sku"));
    product.append(thumb, info);
    cell(row, product);
    cell(row, draft.category || "—");
    cell(row, price(draft.price), "number");
    cell(
      row,
      number(Array.isArray(draft.colour_ids) ? draft.colour_ids.length : 0),
    );
    cell(
      row,
      badge(
        draft.source_product_id ? "Copied from shop" : "New draft",
        "neutral",
      ),
    );
    const edit = node(
      "button",
      "Edit draft",
      "btn btn-quiet catalog-edit-button",
    );
    edit.type = "button";
    edit.disabled = !catalogFresh || busy;
    edit.setAttribute("aria-label", "Edit draft for " + draft.name);
    edit.addEventListener("click", () => openCatalogEditor(draft));
    cell(row, edit);
    target.append(row);
  }
  if (!drafts.length) emptyRow(target, 6, "No matching product drafts.");
  el("catalog-count").textContent =
    "Showing " +
    number(drafts.length) +
    " of " +
    number(catalog.drafts.length) +
    " private drafts";
}

async function loadCatalog() {
  catalogFresh = false;
  try {
    const { response, data } = await api("GET", undefined, "catalog");
    if ([401, 403].includes(response.status)) {
      showLogin("Your session ended. Please sign in again.");
      return false;
    }
    if (
      !response.ok ||
      data?.success !== true ||
      data.draft_mode !== true ||
      !Array.isArray(data.drafts) ||
      !Array.isArray(data.colours)
    ) {
      throw new Error("Draft catalogue unavailable");
    }
    catalog = data;
    catalogFresh = true;
    renderCatalog();
    return true;
  } catch {
    catalogNotice(
      "Could not load product drafts. Refresh data before editing.",
      true,
    );
    return false;
  }
}

function closeCatalogEditor() {
  catalogEditor = null;
  if (el("catalog-dialog").open) el("catalog-dialog").close();
  el("catalog-colours").replaceChildren();
  el("catalog-default").replaceChildren();
  el("catalog-error").textContent = "";
  for (const id of [
    "catalog-id",
    "catalog-name",
    "catalog-category",
    "catalog-price",
    "catalog-image",
    "catalog-description",
  ])
    el(id).value = "";
}

function chosenColours() {
  return [...el("catalog-colours").querySelectorAll("input:checked")].map(
    (input) => input.value,
  );
}

function syncDefaultColour(preferred = el("catalog-default").value) {
  const ids = chosenColours();
  const select = el("catalog-default");
  select.replaceChildren();
  const prompt = node("option", "Choose main colour");
  prompt.value = "";
  select.append(prompt);
  for (const colour of catalog.colours.filter((c) => ids.includes(c.id))) {
    const option = node("option", colour.name);
    option.value = colour.id;
    select.append(option);
  }
  select.value = ids.includes(preferred) ? preferred : ids[0] || "";
}

function openCatalogEditor(draft = null) {
  if (busy || !catalogFresh || !catalog) return;
  catalogEditor = { id: draft?.id || "", revision: draft?.revision || 0 };
  catalogIdEdited = Boolean(draft);
  el("catalog-dialog-title").textContent = draft
    ? "Edit product draft"
    : "New product";
  el("catalog-id").value = draft?.id || "";
  el("catalog-id").readOnly = Boolean(draft);
  el("catalog-name").value = draft?.name || "";
  el("catalog-category").value = draft?.category || "";
  el("catalog-price").value = Number.isInteger(draft?.price)
    ? (draft.price / 100).toFixed(2)
    : "";
  el("catalog-image").value = draft?.image || "";
  el("catalog-description").value = draft?.description || "";
  el("catalog-error").textContent = "";
  catalogNotice("");
  const categories = [
    ...new Set([
      "Vases",
      "Trays",
      "Tealights",
      "Pets",
      "Lighting",
      "Planters",
      "Candles",
      ...catalog.drafts.map((d) => d.category).filter(Boolean),
    ]),
  ];
  el("catalog-categories").replaceChildren();
  for (const category of categories) {
    const option = node("option");
    option.value = category;
    el("catalog-categories").append(option);
  }
  el("catalog-colours").replaceChildren();
  for (const colour of catalog.colours) {
    const label = node("label", null, "colour-choice");
    const input = node("input");
    input.type = "checkbox";
    input.value = colour.id;
    input.checked = (draft?.colour_ids || []).includes(colour.id);
    input.addEventListener("change", () => syncDefaultColour());
    const swatch = node("span", null, "colour-swatch");
    if (/^#[a-f0-9]{6}$/i.test(colour.hex || ""))
      swatch.style.backgroundColor = colour.hex;
    swatch.setAttribute("aria-hidden", "true");
    label.append(input, swatch, node("span", colour.name));
    el("catalog-colours").append(label);
  }
  syncDefaultColour(draft?.default_colour_id || "");
  el("catalog-dialog").showModal();
  el("catalog-name").focus();
}

el("catalog-add").addEventListener("click", () => openCatalogEditor());
el("catalog-search").addEventListener("input", renderCatalog);
el("catalog-id").addEventListener("input", () => {
  catalogIdEdited = true;
});
el("catalog-name").addEventListener("input", () => {
  if (!catalogEditor || catalogEditor.revision !== 0 || catalogIdEdited) return;
  el("catalog-id").value = el("catalog-name")
    .value.toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
});
el("catalog-cancel").addEventListener("click", () => {
  if (!busy) closeCatalogEditor();
});
el("catalog-dialog").addEventListener("cancel", (event) => {
  event.preventDefault();
  if (!busy) closeCatalogEditor();
});

el("catalog-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy || !catalogFresh || !catalogEditor) return;
  const rawPrice = el("catalog-price").value.trim();
  const id = catalogEditor.revision
    ? catalogEditor.id
    : el("catalog-id").value.trim();
  const colours = chosenColours();
  const image = el("catalog-image").value.trim();
  if (
    !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(id) ||
    !/^\d{1,5}(?:\.\d{1,2})?$/.test(rawPrice) ||
    Number(rawPrice) < 0.01 ||
    Number(rawPrice) > 10000 ||
    !colours.length ||
    !colours.includes(el("catalog-default").value)
  ) {
    el("catalog-error").textContent =
      "Check the product ID, price and colour selection.";
    return;
  }
  if (image && !localImage(image)) {
    el("catalog-error").textContent =
      "Use an existing image/ path or leave the photo blank.";
    return;
  }
  const [whole, fraction = ""] = rawPrice.split(".");
  const draft = {
    action: "catalog_save",
    id,
    expected_revision: catalogEditor.revision,
    name: el("catalog-name").value.trim(),
    category: el("catalog-category").value.trim(),
    price: Number(whole) * 100 + Number(fraction.padEnd(2, "0")),
    default_colour_id: el("catalog-default").value,
    colour_ids: colours,
    image,
    description: el("catalog-description").value.trim(),
  };
  if (draft.name.length < 2 || draft.category.length < 2) {
    el("catalog-error").textContent = "Enter the product name and collection.";
    return;
  }
  setBusy(true);
  el("catalog-save").textContent = "Saving…";
  el("catalog-error").textContent = "";
  try {
    const { response, data } = await api("POST", draft);
    if ([401, 403].includes(response.status)) {
      showLogin(
        "Your session ended or access was denied. Please sign in again.",
      );
      return;
    }
    if (response.status === 400 && data?.success === false) {
      el("catalog-error").textContent =
        typeof data.error === "string"
          ? data.error
          : "Check the product details.";
      return;
    }
    closeCatalogEditor();
    const refreshed = await loadCatalog();
    if (dashboard) {
      if (
        response.ok &&
        data?.success === true &&
        data.draft_mode === true &&
        data.id === id &&
        data.revision === draft.expected_revision + 1
      ) {
        catalogNotice(
          draft.name +
            " saved as a private draft." +
            (refreshed ? "" : " Refresh to see it."),
          !refreshed,
        );
      } else {
        const message =
          data?.code === "draft_exists"
            ? "That product ID already exists."
            : data?.code === "draft_changed"
              ? "This draft changed since you opened it."
              : "Could not confirm the draft save.";
        catalogNotice(
          message +
            " " +
            (refreshed
              ? " Review the latest drafts before trying again."
              : "Refresh data before trying again."),
          true,
        );
      }
    }
  } catch {
    closeCatalogEditor();
    const refreshed = await loadCatalog();
    if (dashboard)
      catalogNotice(
        "Could not confirm the draft save. " +
          (refreshed
            ? "Check the current draft before retrying."
            : "Refresh data before retrying."),
        true,
      );
  } finally {
    el("catalog-save").textContent = "Save draft";
    setBusy(false);
  }
});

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
