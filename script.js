"use strict";

// ==========================================
// EARTH & CURVE - COLOUR PALETTE
// ==========================================

const colours = [
  ["Ivory", "#eee5d4"],
  ["Sand", "#cbb79b"],
  ["Sage", "#9aa58d"],
  ["Terracotta", "#b87053"],
  ["Charcoal", "#4e4d49"],
  ["Matte Black", "#242424"],
  ["Pure White", "#ffffff"],
  ["Dusty Rose", "#c49a9c"],
  ["Latte Brown", "#a2856e"],
];

// ==========================================
// PRODUCTS
// ==========================================

let products = [];
let variantsByColour = new Map();
let variantsLoaded = false;
let storeSettings = null;

async function loadStoreSettings() {
  const response = await fetch("/api/settings", { cache: "no-store" });
  if (!response.ok) throw new Error(`Settings API: ${response.status}`);
  const data = await response.json();
  const settings = data.settings;
  if (
    data.success !== true ||
    !settings ||
    settings.currency !== "GBP" ||
    !Number.isSafeInteger(settings.shipping_cost) ||
    settings.shipping_cost < 0 ||
    (settings.free_shipping_threshold !== null &&
      (!Number.isSafeInteger(settings.free_shipping_threshold) ||
        settings.free_shipping_threshold < 0))
  ) {
    throw new Error("Invalid store settings");
  }
  storeSettings = settings;
}

function calculateShipping(subtotal, hasItems, settings) {
  if (!hasItems) return 0;
  if (!settings) return null;
  const threshold = settings.free_shipping_threshold;
  return threshold !== null && subtotal >= threshold
    ? 0
    : settings.shipping_cost;
}

const colourId = (name) => name.trim().toLowerCase().replace(/\s+/g, "-");
const variantKey = (productId, colour) => productId + ":" + colourId(colour);

async function loadVariants() {
  const response = await fetch("/api/variants", { cache: "no-store" });
  if (!response.ok) throw new Error(`Variants API: ${response.status}`);
  const data = await response.json();
  if (data.success !== true || !Array.isArray(data.variants)) {
    throw new Error("Invalid variants API response");
  }

  const next = new Map();
  data.variants.forEach((variant) => {
    if (
      !variant ||
      typeof variant.product_id !== "string" ||
      typeof variant.colour_id !== "string" ||
      !["In Stock", "Made to Order", "Out of Stock"].includes(
        variant.availability,
      )
    ) {
      throw new Error("Invalid variant data");
    }
    if (
      variant.availability === "Made to Order" &&
      (variant.made_to_order !== true ||
        !Number.isInteger(variant.production_days) ||
        variant.production_days < 1)
    ) {
      throw new Error("Invalid production time");
    }
    const key = variantKey(variant.product_id, variant.colour_id);
    if (next.has(key)) throw new Error("Duplicate variant");
    next.set(key, variant);
  });

  variantsByColour = next;
  variantsLoaded = true;
}

function getVariant(productId, colour) {
  return variantsByColour.get(variantKey(productId, colour));
}

function canAddVariant(productId, colour) {
  if (!variantsLoaded) return false;
  const variant = getVariant(productId, colour);
  return (
    variant?.availability === "In Stock" ||
    variant?.availability === "Made to Order"
  );
}

function availabilityText(productId, colour) {
  if (!variantsLoaded)
    return "Availability temporarily unavailable — please refresh.";
  const variant = getVariant(productId, colour);
  if (!variant || variant.availability === "Out of Stock")
    return "Out of Stock";
  if (variant.availability === "In Stock") return "In Stock";
  return (
    "Made to Order · Production: up to " +
    variant.production_days +
    (variant.production_days === 1 ? " working day" : " working days") +
    " (delivery time additional)"
  );
}

const featuredOrder = ["luna", "wave", "terra", "paw", "aura", "mushroom"];

async function loadProducts() {
  const response = await fetch("/api/products", { cache: "no-store" });
  if (!response.ok) throw new Error(`Products API: ${response.status}`);
  const data = await response.json();
  if (data.success !== true || !Array.isArray(data.products)) {
    throw new Error("Invalid products API response");
  }
  const seen = new Set();
  const result = data.products.map((product) => {
    if (
      !product ||
      typeof product.id !== "string" ||
      !/^[a-zA-Z0-9_-]+$/.test(product.id) ||
      seen.has(product.id) ||
      !["name", "category", "colour", "image", "description"].every(
        (key) => typeof product[key] === "string",
      ) ||
      !isColour(product.colour) ||
      !Number.isSafeInteger(product.price) ||
      product.price < 0
    )
      throw new Error("Invalid product data");
    seen.add(product.id);
    return product;
  });
  const rank = (id) => {
    const index = featuredOrder.indexOf(id);
    return index === -1 ? featuredOrder.length : index;
  };
  products = result.sort((a, b) => rank(a.id) - rank(b.id));
}

// ==========================================
// HELPERS AND SHOP STATE
// ==========================================

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const money = (pennies) =>
  new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
  }).format(pennies / 100);
const getProduct = (id) => products.find((product) => product.id === id);
const isColour = (name) => colours.some(([colour]) => colour === name);
const isPet = (product) => product.id === "paw";

function escapeHTML(value) {
  return String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char],
  );
}

function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* The shop still works during this visit. */
  }
}

let bag = [];
let wishlist = [];

function restoreShopState() {
  const storedBag = load("earthCurveBag", []);
  bag = Array.isArray(storedBag)
    ? storedBag
        .filter(
          (item) =>
            item &&
            getProduct(item.id) &&
            Number.isInteger(item.qty) &&
            item.qty > 0 &&
            isColour(item.colour),
        )
        .map((item) => ({
          id: item.id,
          colour: item.colour,
          qty: item.qty,
          petName:
            isPet(getProduct(item.id)) && typeof item.petName === "string"
              ? item.petName.trim().slice(0, 15)
              : "",
        }))
    : [];

  const storedWishlist = load("earthCurveWishlist", []);
  wishlist = Array.isArray(storedWishlist)
    ? [...new Set(storedWishlist.filter((id) => getProduct(id)))]
    : [];
}

let category = "";
let sortOrder = "featured";
let zoomDialog;

// ==========================================
// PRODUCT IMAGES
// ==========================================

function colourImage(product, colour) {
  return (
    product.image.replace(/\.[^.]+$/, "") +
    "-" +
    colour.toLowerCase().replace(/\s+/g, "-") +
    ".jpg"
  );
}

function imageMarkup(product, colour = product.colour, useVariant = false) {
  const path =
    useVariant || colour !== product.colour
      ? colourImage(product, colour)
      : product.image;
  // Only fall back to the original photo if it shows the same colour.
  const fallback =
    colour === product.colour && path !== product.image
      ? ` data-fallback="${escapeHTML(product.image)}"`
      : "";
  return `<img src="${escapeHTML(path)}"${fallback}
    alt="${escapeHTML(product.name + " in " + colour)}" loading="lazy">`;
}

// Embedded placeholder: no separate placeholder.svg file is required.
const placeholder =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360"><rect width="480" height="360" fill="#e9e1d5"/><text x="240" y="180" fill="#76695e" font-family="Georgia,serif" font-size="19" text-anchor="middle">Image unavailable</text></svg>',
  );

function handleImageError(image) {
  if (image.dataset.fallback) {
    const fallback = image.dataset.fallback;
    delete image.dataset.fallback;
    image.src = fallback;
  } else if (image.getAttribute("src") !== placeholder) {
    image.classList.add("image-missing");
    image.src = placeholder;
  }
}

function setupImageFallbacks() {
  document.addEventListener(
    "error",
    (event) => {
      if (event.target instanceof HTMLImageElement)
        handleImageError(event.target);
    },
    true,
  );
  document.addEventListener(
    "load",
    (event) => {
      if (
        event.target instanceof HTMLImageElement &&
        event.target.getAttribute("src") !== placeholder
      ) {
        event.target.classList.remove("image-missing");
      }
    },
    true,
  );
  $$("img[src]").forEach((image) => {
    if (image.complete && !image.naturalWidth) handleImageError(image);
  });
}

// ==========================================
// SIGNATURE PALETTE AND PRODUCT FILTERS
// ==========================================

function renderPalette() {
  const grid = $("#colour-grid");
  if (!grid) return;
  grid.innerHTML = colours
    .map(
      ([name, hex]) => `
    <div class="colour-option">
      <div class="swatch" style="background:${hex}"></div>
      <p>${name}</p>
    </div>`,
    )
    .join("");
}

function setupShopFilters() {
  const grid = $("#product-grid");
  if (!grid || $("#shop-filters")) return;
  const categories = [...new Set(products.map((product) => product.category))];
  const filters = document.createElement("div");
  filters.id = "shop-filters";
  filters.className = "shop-filters";
  filters.innerHTML = `
    <div class="filter-group">
      <label for="filter-collection">Collection</label>
      <select id="filter-collection">
        <option value="">All Collections</option>
        ${categories.map((name) => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join("")}
      </select>
    </div>
    <div class="filter-group">
      <label for="filter-sort">Sort by</label>
      <select id="filter-sort">
        <option value="featured">Featured</option>
        <option value="price-low">Price: Low to High</option>
        <option value="price-high">Price: High to Low</option>
        <option value="name">Name: A–Z</option>
      </select>
    </div>`;
  grid.before(filters);
  $("#filter-collection").addEventListener("change", (event) => {
    category = event.target.value;
    renderProducts();
  });
  $("#filter-sort").addEventListener("change", (event) => {
    sortOrder = event.target.value;
    renderProducts();
  });
}

function renderProducts() {
  const grid = $("#product-grid");
  if (!grid) return;
  let selected = products.filter(
    (product) => !category || product.category === category,
  );
  if (sortOrder === "price-low") selected.sort((a, b) => a.price - b.price);
  if (sortOrder === "price-high") selected.sort((a, b) => b.price - a.price);
  if (sortOrder === "name")
    selected.sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
  if ($("#shop-title"))
    $("#shop-title").textContent = category || "Featured Products";
  if ($("#shop-description"))
    $("#shop-description").textContent = category
      ? "Discover our " + category.toLowerCase() + " collection."
      : "Beautiful objects for everyday living.";
  if ($("#show-all")) $("#show-all").hidden = !category;
  if ($("#filter-collection")) $("#filter-collection").value = category;
  if ($("#filter-sort")) $("#filter-sort").value = sortOrder;
  grid.innerHTML = selected.length
    ? selected
        .map(
          (product) => `
    <article class="product-card">
      <div class="product-media">
        <button type="button" class="product-link product-image" data-detail="${product.id}" aria-label="View ${escapeHTML(product.name)}">
          ${imageMarkup(product)}
        </button>
        <button type="button" class="heart" data-wish="${product.id}"
          aria-label="${wishlist.includes(product.id) ? "Remove from" : "Add to"} wishlist: ${escapeHTML(product.name)}"
          aria-pressed="${wishlist.includes(product.id)}">${wishlist.includes(product.id) ? "♥" : "♡"}</button>
      </div>
      <button type="button" class="product-link" data-detail="${product.id}"><h3>${escapeHTML(product.name)}</h3></button>
      <p>${product.colour}</p>
      <p class="price">${money(product.price)}</p>
      <button type="button" class="secondary-button" data-detail="${product.id}">Choose Colour</button>
    </article>`,
        )
        .join("")
    : '<p class="empty">This collection is coming soon.</p>';
}

// ==========================================
// SHOPPING BAG AND WISHLIST
// ==========================================

function updateCounts() {
  const bagCount = $("#bag-count");
  const wishlistCount = $("#wishlist-count");
  if (bagCount)
    bagCount.textContent = bag.reduce((total, item) => total + item.qty, 0);
  if (wishlistCount) {
    wishlistCount.textContent = wishlist.length;
    wishlistCount.hidden = !wishlist.length;
  }
  save("earthCurveBag", bag);
  save("earthCurveWishlist", wishlist);
}

// ==========================================
// SERVER-VERIFIED CHECKOUT REVIEW
// ==========================================

let verifiedQuote = null;
let quotePending = false;
let quoteNotice = "";
let quoteCartKey = "";
let quoteRequestId = 0;
let checkoutReviewButton = null;

function checkoutItems() {
  return bag.map((item) => ({
    product_id: item.id,
    colour_id: colourId(item.colour),
    quantity: item.qty,
    pet_name: item.petName || null,
  }));
}

function bagSubtotal() {
  return bag.reduce(
    (total, item) => total + getProduct(item.id).price * item.qty,
    0,
  );
}

function syncCheckoutCart() {
  const key = JSON.stringify(checkoutItems());
  if (key !== quoteCartKey) {
    quoteCartKey = key;
    quoteRequestId++;
    quotePending = false;
    verifiedQuote = null;
    quoteNotice = "";
  }
}

function updateCheckoutReviewButton() {
  if (!checkoutReviewButton) return;
  checkoutReviewButton.disabled =
    quotePending ||
    !bag.length ||
    !!verifiedQuote ||
    !bag.every((item) => canAddVariant(item.id, item.colour));
  checkoutReviewButton.textContent = quotePending
    ? "Checking your order..."
    : verifiedQuote
      ? "Order verified"
      : "Review order";
}

function renderCheckoutReview() {
  renderBagDelivery(bagSubtotal());
  updateCheckoutReviewButton();
}

function setupCheckoutReview() {
  const drawer = $("#bag");
  if (!drawer) return;
  checkoutReviewButton = $$("button", drawer).find((button) =>
    /^Checkout(?:\s|$)/i.test(button.textContent.trim()),
  );
  if (!checkoutReviewButton) return;
  checkoutReviewButton.type = "button";
  checkoutReviewButton.addEventListener("click", verifyCheckout);
  updateCheckoutReviewButton();
}

async function verifyCheckout() {
  syncCheckoutCart();
  if (
    quotePending ||
    !bag.length ||
    !bag.every((item) => canAddVariant(item.id, item.colour))
  )
    return;

  const items = checkoutItems();
  if (
    items.length > 30 ||
    items.some(
      (item) =>
        !Number.isInteger(item.quantity) ||
        item.quantity < 1 ||
        item.quantity > 99,
    )
  ) {
    quoteNotice = "Please adjust the quantities in your bag before continuing.";
    renderCheckoutReview();
    return;
  }

  const currentRequest = ++quoteRequestId;
  const currentKey = quoteCartKey;
  quotePending = true;
  verifiedQuote = null;
  quoteNotice = "";
  renderCheckoutReview();

  try {
    const response = await fetch("/api/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({ items }),
    });

    if (currentRequest !== quoteRequestId || currentKey !== quoteCartKey)
      return;

    if (!response.ok) {
      quoteNotice =
        response.status === 400
          ? "Please check the quantities and availability of your items."
          : "We could not verify your order. Please try again.";
      return;
    }

    const result = await response.json();
    if (currentRequest !== quoteRequestId || currentKey !== quoteCartKey)
      return;

    if (
      result.success !== true ||
      result.currency !== "GBP" ||
      !["subtotal", "shipping_cost", "total"].every(
        (field) => Number.isSafeInteger(result[field]) && result[field] >= 0,
      ) ||
      result.total !== result.subtotal + result.shipping_cost ||
      !Array.isArray(result.items) ||
      result.items.length !== items.length
    ) {
      throw new Error("Invalid checkout quote");
    }

    const pricesMatch = result.items.every((line, index) => {
      const item = bag[index];
      return (
        line.product_id === item.id &&
        line.colour_name === item.colour &&
        line.quantity === item.qty &&
        line.unit_price === getProduct(item.id).price &&
        (line.pet_name || "") === (item.petName || "")
      );
    });

    if (
      !pricesMatch ||
      result.subtotal !== bagSubtotal() ||
      (storeSettings &&
        result.shipping_cost !==
          calculateShipping(bagSubtotal(), true, storeSettings))
    ) {
      quoteNotice =
        "Your order details have changed. Please refresh the page and review your bag.";
      return;
    }

    verifiedQuote = result;
    quoteNotice = "Order total verified. Secure payment is not available yet.";
  } catch (error) {
    if (currentRequest !== quoteRequestId || currentKey !== quoteCartKey)
      return;
    console.error("Earth & Curve: unable to verify checkout", error);
    quoteNotice = "We could not verify your order. Please try again.";
  } finally {
    if (currentRequest === quoteRequestId && currentKey === quoteCartKey) {
      quotePending = false;
      renderCheckoutReview();
    }
  }
}

function renderBagDelivery(subtotal) {
  const subtotalElement = $("#bag-total");
  const drawer = $("#bag");
  if (!subtotalElement || !drawer) return;

  let summary = $("#bag-delivery-summary", drawer);
  if (!summary) {
    summary = document.createElement("div");
    summary.id = "bag-delivery-summary";
    summary.setAttribute("aria-live", "polite");
    summary.style.cssText = "display:grid;gap:.4rem;margin:.6rem 0 1rem;";

    const oldNote = $$("p", drawer).find(
      (p) => p.textContent.trim() === "Delivery calculated at checkout.",
    );
    if (oldNote) oldNote.replaceWith(summary);
    else subtotalElement.parentElement.after(summary);
  }

  const shipping = verifiedQuote
    ? verifiedQuote.shipping_cost
    : calculateShipping(subtotal, bag.length > 0, storeSettings);
  const deliveryLabel = !bag.length
    ? "—"
    : shipping === null
      ? "Calculated at checkout"
      : shipping === 0
        ? "Free"
        : money(shipping);
  const estimatedTotal = verifiedQuote
    ? money(verifiedQuote.total)
    : shipping === null
      ? "—"
      : money(subtotal + shipping);
  const threshold = storeSettings?.free_shipping_threshold;
  const freeDeliveryNote =
    threshold !== null &&
    threshold !== undefined &&
    threshold > 0 &&
    bag.length > 0 &&
    subtotal < threshold
      ? `<p class="small">Free UK delivery on orders of ${money(threshold)} or more.</p>`
      : "";

  summary.innerHTML = `
    <div style="display:flex;justify-content:space-between;gap:.75rem;">
      <span>Standard UK delivery</span><span>${deliveryLabel}</span>
    </div>
    <div style="display:flex;justify-content:space-between;gap:.75rem;font-weight:600;">
      <span>${verifiedQuote ? "Verified total" : "Estimated total"}</span><strong>${estimatedTotal}</strong>
    </div>
    ${freeDeliveryNote}
    ${quoteNotice ? `<p class="small">${escapeHTML(quoteNotice)}</p>` : ""}
  `;
}

function renderBag() {
  syncCheckoutCart();
  const container = $("#bag-items");
  if (container)
    container.innerHTML = bag.length
      ? bag
          .map((item, index) => {
            const product = getProduct(item.id);
            return `<article class="line-item">
      ${imageMarkup(product, item.colour, true)}
      <div>
        <h3>${escapeHTML(product.name)}</h3>
        ${item.petName ? `<p class="bag-pet-name">Personalisation: ${escapeHTML(item.petName)}</p>` : ""}
        <p>${escapeHTML(item.colour)}</p>
        <p class="small">${escapeHTML(availabilityText(item.id, item.colour))}</p>
        <p class="item-price">${money(product.price)} each · ${money(product.price * item.qty)}</p>
        <div class="quantity">
          <button type="button" data-qty="${index}" data-delta="-1" aria-label="Decrease quantity">−</button>
          <span>${item.qty}</span>
          <button type="button" data-qty="${index}" data-delta="1" aria-label="Increase quantity" ${canAddVariant(item.id, item.colour) ? "" : "disabled"}>+</button>
        </div>
        <button type="button" class="text-button" data-remove="${index}">Remove</button>
      </div>
    </article>`;
          })
          .join("")
      : '<p class="empty">Your shopping bag is empty.</p>';
  const subtotal = bagSubtotal();
  if ($("#bag-total")) $("#bag-total").textContent = money(subtotal);
  renderBagDelivery(subtotal);
  updateCheckoutReviewButton();
  updateCounts();
}

function renderWishlist() {
  const container = $("#wishlist-items");
  if (container)
    container.innerHTML = wishlist.length
      ? wishlist
          .map((id) => {
            const product = getProduct(id);
            return `<article class="line-item">
      ${imageMarkup(product)}
      <div>
        <h3>${escapeHTML(product.name)}</h3>
        <p class="item-price">${money(product.price)}</p>
        <button type="button" class="text-button" data-detail="${id}">View Product</button>
        <button type="button" class="text-button" data-wish="${id}">Remove</button>
      </div>
    </article>`;
          })
          .join("")
      : '<p class="empty">Save your favourite pieces here.</p>';
  updateCounts();
}

function openDrawer(id) {
  const drawer = document.getElementById(id);
  if (!drawer) return;
  $$("dialog[open]").forEach((dialog) => {
    if (dialog !== drawer) dialog.close();
  });
  if (!drawer.open) drawer.showModal();
}

// ==========================================
// PRODUCT DETAILS: COLOURS AND PET NAME
// ==========================================

function showDetail(id) {
  const product = getProduct(id);
  const body = $("#detail-body");
  if (!product || !body || !$("#detail-title")) return;
  $("#detail-title").textContent = product.name;
  const image = `<img class="detail-image" src="${escapeHTML(product.image)}"
      alt="${escapeHTML(product.name)}" tabindex="0" role="button" aria-label="Enlarge product image">`;
  body.innerHTML = `<div class="detail-content">
    ${
      isPet(product)
        ? `<div class="pet-preview-wrapper original-pet-image">${image}
      <span class="pet-name-preview" hidden></span></div>
      <p class="pet-preview-note" hidden>Personalisation preview — illustrative only.</p>`
        : image
    }
    <p>${escapeHTML(product.description)}</p>
    <strong>${money(product.price)}</strong>
    <form id="product-form">
      <select id="product-colour" aria-label="Colour" hidden>
        ${colours.map(([name]) => `<option value="${name}" ${name === product.colour ? "selected" : ""}>${name}</option>`).join("")}
      </select>
      <div class="product-palette">
        <p>Colour: <strong class="selected-colour">${product.colour}</strong></p>
        <div class="colour-swatches" role="group" aria-label="Choose colour">
          ${colours
            .map(
              ([
                name,
                hex,
              ]) => `<button type="button" class="colour-dot" data-colour="${name}"
            title="${name}" aria-label="${name}" aria-pressed="${name === product.colour}"
            style="--swatch: ${hex}"></button>`,
            )
            .join("")}
        </div>
        <p class="colour-preview-note" aria-live="polite"></p>
        <p class="product-availability" role="status" aria-live="polite"></p>
      </div>
      ${
        isPet(product)
          ? `<div class="pet-personalisation">
        <label for="pet-name">Personalise your bowl <span>(Optional)</span></label>
        <input type="text" id="pet-name" placeholder="Enter your pet's name" maxlength="15" autocomplete="off">
        <div class="personalisation-info"><span>Make it uniquely theirs.</span><span id="pet-name-count">0/15</span></div>
      </div>`
          : ""
      }
      <label for="product-quantity">Quantity</label>
      <input id="product-quantity" type="number" value="1" min="1" max="99" required>
      <button class="primary-button full" type="submit" disabled>Add to Bag</button>
    </form>
    <p class="small">Preview product. Colours, dimensions and prices are provisional.</p>
  </div>`;
  const form = $("#product-form", body);
  const detailImage = $(".detail-image", body);
  const select = $("#product-colour", form);
  const nameInput = $("#pet-name", form);
  const namePreview = $(".pet-name-preview", body);
  const note = $(".colour-preview-note", body);
  const availabilityNote = $(".product-availability", body);
  const addButton = $('button[type="submit"]', form);
  let request = 0;
  let displayedColour = product.colour;

  function updatePetPreview() {
    if (!nameInput || !namePreview) return;
    const name = nameInput.value.trim();
    namePreview.textContent = name;
    namePreview.hidden =
      !name || detailImage.classList.contains("image-missing");
    $(".pet-preview-note", body).hidden = !name;
    $("#pet-name-count", form).textContent = nameInput.value.length + "/15";
    namePreview.classList.toggle(
      "light-engraving",
      /charcoal|matte-black/i.test(detailImage.src),
    );
    $(".pet-preview-wrapper", body).classList.toggle(
      "original-pet-image",
      /\/pet2\.(webp|png|jpe?g)(?:[?#].*)?$/i.test(detailImage.src),
    );
    namePreview.style.fontSize =
      Math.min(4.5, 36 / Math.max(name.length, 1)) + "cqw";
  }

  function updateColour(colour) {
    if (!isColour(colour)) return;
    const currentRequest = ++request;
    select.value = colour;
    $(".selected-colour", body).textContent = colour;
    availabilityNote.textContent = availabilityText(product.id, colour);
    $$(".colour-dot", body).forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.colour === colour),
      );
    });
    const path = colourImage(product, colour);
    const preview = new Image();
    note.textContent = "Loading preview...";
    addButton.disabled = true;
    preview.onload = () => {
      if (currentRequest !== request || !form.isConnected) return;
      detailImage.classList.remove("image-missing");
      detailImage.src = path;
      detailImage.alt = product.name + " in " + colour;
      displayedColour = colour;
      note.textContent = "";
      addButton.disabled = !canAddVariant(product.id, colour);
      updatePetPreview();
    };
    preview.onerror = () => {
      if (currentRequest !== request || !form.isConnected) return;
      if (colour === product.colour) {
        detailImage.src = product.image;
        detailImage.alt = product.name + " in " + colour;
        displayedColour = colour;
        note.textContent = "";
      } else {
        note.textContent =
          "Preview unavailable in " +
          colour +
          ". Showing " +
          displayedColour +
          ".";
      }
      addButton.disabled = !canAddVariant(product.id, colour);
      updatePetPreview();
    };
    preview.src = path;
  }

  $$(".colour-dot", body).forEach((button) => {
    button.addEventListener("click", () => updateColour(button.dataset.colour));
  });
  nameInput?.addEventListener("input", updatePetPreview);
  detailImage.addEventListener("load", updatePetPreview);
  detailImage.addEventListener("click", () => openProductZoom(detailImage));
  detailImage.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openProductZoom(detailImage);
    }
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const qty = Number($("#product-quantity", form).value);
    const colour = select.value;
    const petName = nameInput ? nameInput.value.trim().slice(0, 15) : "";
    if (
      addButton.disabled ||
      !isColour(colour) ||
      !canAddVariant(id, colour) ||
      !Number.isInteger(qty) ||
      qty < 1 ||
      qty > 99
    )
      return;
    const existing = bag.find(
      (item) =>
        item.id === id && item.colour === colour && item.petName === petName,
    );
    if (existing) existing.qty += qty;
    else bag.push({ id, colour, petName, qty });
    renderBag();
    openDrawer("bag");
  });
  openDrawer("product-detail");
  updatePetPreview();
  updateColour(product.colour);
}

// ==========================================
// PRODUCT IMAGE ZOOM
// ==========================================

function setupZoom() {
  zoomDialog = document.createElement("dialog");
  zoomDialog.id = "product-zoom";
  zoomDialog.setAttribute("aria-label", "Enlarged product image");
  zoomDialog.innerHTML = `<button type="button" class="zoom-close" aria-label="Close image">&times;</button>
    <img id="zoom-image" alt="">`;
  document.body.appendChild(zoomDialog);
  $(".zoom-close", zoomDialog).addEventListener("click", () =>
    zoomDialog.close(),
  );
  zoomDialog.addEventListener("click", (event) => {
    if (event.target === zoomDialog) zoomDialog.close();
  });
}

function openProductZoom(image) {
  if (!zoomDialog || image.classList.contains("image-missing")) return;
  const zoomImage = $("#zoom-image", zoomDialog);
  zoomImage.src = image.currentSrc || image.src;
  zoomImage.alt = image.alt;
  if (!zoomDialog.open) zoomDialog.showModal();
}

// ==========================================
// PRODUCT SEARCH
// ==========================================

function renderSearch() {
  const input = $("#search-input");
  const container = $("#search-results");
  if (!input || !container) return;
  const query = input.value.trim().toLowerCase();
  const results = products.filter((product) =>
    `${product.name} ${product.category} ${product.colour} ${product.description}`
      .toLowerCase()
      .includes(query),
  );
  container.innerHTML = results.length
    ? results
        .map(
          (product) => `
    <article class="line-item">
      ${imageMarkup(product)}
      <div><button type="button" class="product-link" data-detail="${product.id}"><h3>${escapeHTML(product.name)}</h3></button>
      <p>${money(product.price)}</p></div>
    </article>`,
        )
        .join("")
    : '<p class="empty">No matching products.</p>';
}

// ==========================================
// MOBILE NAVIGATION
// ==========================================

function setupMobileMenu() {
  const header = $(".header");
  const navbar = $(".navbar");
  if (!header || !navbar || $(".mobile-menu-button")) return;
  const menuButton = document.createElement("button");
  menuButton.type = "button";
  menuButton.className = "mobile-menu-button";
  navbar.id = navbar.id || "mobile-navigation";
  menuButton.setAttribute("aria-controls", navbar.id);
  const menuIcon =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18 M3 12h18 M3 18h18"/></svg>';
  const closeIcon =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14 M19 5L5 19"/></svg>';
  header.prepend(menuButton);
  header.classList.add("mobile-ready");
  function setMenu(open) {
    navbar.classList.toggle("menu-open", open);
    menuButton.innerHTML = open ? closeIcon : menuIcon;
    menuButton.setAttribute("aria-expanded", String(open));
    menuButton.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }
  setMenu(false);
  menuButton.addEventListener("click", () =>
    setMenu(!navbar.classList.contains("menu-open")),
  );
  $$("a", navbar).forEach((link) =>
    link.addEventListener("click", () => setMenu(false)),
  );
  document.addEventListener("click", (event) => {
    if (!header.contains(event.target)) setMenu(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && navbar.classList.contains("menu-open")) {
      setMenu(false);
      menuButton.focus();
    }
  });
  const media = window.matchMedia("(max-width: 950px)");
  if (media.addEventListener)
    media.addEventListener("change", () => setMenu(false));
  else if (media.addListener) media.addListener(() => setMenu(false));
}

// ==========================================
// BUTTON INTERACTIONS
// ==========================================

function setupInteractions() {
  $("#open-bag")?.addEventListener("click", () => {
    renderBag();
    openDrawer("bag");
  });
  $("#open-wishlist")?.addEventListener("click", () => {
    renderWishlist();
    openDrawer("wishlist");
  });
  $("#open-search")?.addEventListener("click", () => {
    renderSearch();
    openDrawer("search");
    $("#search-input")?.focus();
  });
  $("#search-input")?.addEventListener("input", renderSearch);
  $("#show-all")?.addEventListener("click", () => {
    category = "";
    renderProducts();
  });
  $$('a[href="#shop"]:not([data-category])').forEach((link) => {
    link.addEventListener("click", () => {
      category = "";
      renderProducts();
    });
  });
  document.addEventListener("click", (event) => {
    const element = event.target.closest?.(
      "[data-category], [data-detail], [data-wish], [data-qty], [data-remove], [data-close]",
    );
    if (!element) return;
    if (element.hasAttribute("data-category")) {
      category = element.dataset.category;
      renderProducts();
    } else if (element.hasAttribute("data-detail")) {
      showDetail(element.dataset.detail);
    } else if (element.hasAttribute("data-wish")) {
      const id = element.dataset.wish;
      if (!getProduct(id)) return;
      wishlist = wishlist.includes(id)
        ? wishlist.filter((item) => item !== id)
        : [...wishlist, id];
      renderProducts();
      renderWishlist();
    } else if (element.hasAttribute("data-qty")) {
      const index = Number(element.dataset.qty);
      const delta = Number(element.dataset.delta);
      if (
        bag[index] &&
        (delta === -1 ||
          (delta === 1 && canAddVariant(bag[index].id, bag[index].colour)))
      ) {
        bag[index].qty += delta;
        if (bag[index].qty <= 0) bag.splice(index, 1);
        renderBag();
      }
    } else if (element.hasAttribute("data-remove")) {
      const index = Number(element.dataset.remove);
      if (Number.isInteger(index) && index >= 0 && index < bag.length)
        bag.splice(index, 1);
      renderBag();
    } else if (element.hasAttribute("data-close")) {
      element.closest("dialog")?.close();
    }
  });
  $$("dialog")
    .filter((dialog) => dialog.id !== "product-zoom")
    .forEach((dialog) => {
      dialog.addEventListener("click", (event) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          dialog.close();
      });
    });
}

// ==========================================
// INITIALISE WEBSITE - ONLY ONCE
// ==========================================

async function initialiseWebsite() {
  setupImageFallbacks();
  setupMobileMenu();
  renderPalette();
  if ($("#year")) $("#year").textContent = new Date().getFullYear();

  const grid = $("#product-grid");
  if (grid)
    grid.innerHTML = '<p class="empty" role="status">Loading products...</p>';

  try {
    await loadProducts();
  } catch (error) {
    console.error("Earth & Curve: unable to load catalogue", error);
    if (grid) {
      grid.innerHTML =
        '<p class="empty" role="alert">We are unable to load our products right now. Please refresh the page to try again.</p>';
    }
    // Do not overwrite the saved bag or wishlist if the API fails.
    return;
  }

  await Promise.all([
    loadVariants().catch((error) => {
      console.error("Earth & Curve: unable to load availability", error);
      // Keep the catalogue and saved bag available, but prevent new additions
      // until availability can be verified.
      variantsByColour = new Map();
      variantsLoaded = false;
    }),
    loadStoreSettings().catch((error) => {
      console.error("Earth & Curve: unable to load delivery settings", error);
      // Never display an invented shipping price if settings cannot be loaded.
      storeSettings = null;
    }),
  ]);

  restoreShopState();
  setupCheckoutReview();
  setupShopFilters();
  setupZoom();
  setupInteractions();
  renderProducts();
  renderBag();
  renderWishlist();
  renderSearch();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initialiseWebsite, {
    once: true,
  });
} else {
  initialiseWebsite();
}
