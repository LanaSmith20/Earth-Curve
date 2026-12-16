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

const products = [
  {
    id: "luna",
    name: "Luna Sculptural Vase",
    category: "Vases",
    colour: "Ivory",
    price: 2999,
    image: "image/vase2.jpg",
    description: "A sculptural silhouette inspired by soft, organic curves.",
  },
  {
    id: "wave",
    name: "Wave Decorative Tray",
    category: "Trays",
    colour: "Terracotta",
    price: 1999,
    image: "image/tray2.png",
    description:
      "Flowing lines for jewellery, keys and everyday decorative objects.",
  },
  {
    id: "terra",
    name: "Terra Planter",
    category: "Planters",
    colour: "Sage",
    price: 2499,
    image: "image/plants.png",
    description:
      "An organic decorative outer pot. Use with a separate inner plant pot.",
  },
  {
    id: "paw",
    name: "Paw & Curve Bowl",
    category: "Pets",
    colour: "Sand",
    price: 2499,
    image: "image/pet2.png",
    description:
      "A sculptural pet bowl inspired by organic curves, featuring a delicate paw print and a timeless matte finish.",
  },

  {
    id: "aura",
    name: "Aura Tealight Holder",
    category: "Tealights",
    colour: "Ivory",
    price: 1299,
    image: "image/tealight2.png",
    description:
      "A sculptural LED tealight holder with soft organic curves, designed to bring warmth and tranquillity into your home.",
  },

  {
    id: "mushroom",
    name: "Mushroom Table Lamp",
    category: "Lighting",
    colour: "Ivory",
    price: 4999,
    image: "image/lighting2.png",
    description:
      "A sculptural mushroom-inspired lamp featuring flowing curves and a soft, warm glow for a calm and inviting atmosphere.",
  },
];

// ==========================================
// HELPER FUNCTIONS
// ==========================================

const $ = (selector, root = document) => root.querySelector(selector);

const money = (pennies) =>
  new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
  }).format(pennies / 100);

const getProduct = (id) => products.find((product) => product.id === id);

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
    // Continue without local storage.
  }
}

// ==========================================
// SHOPPING BAG AND WISHLIST
// ==========================================

let bag = load("earthCurveBag", []);
let wishlist = load("earthCurveWishlist", []);

bag = Array.isArray(bag)
  ? bag.filter(
      (item) =>
        item &&
        getProduct(item.id) &&
        Number.isInteger(item.qty) &&
        item.qty > 0 &&
        colours.some((colour) => colour[0] === item.colour),
    )
  : [];

wishlist = Array.isArray(wishlist)
  ? [...new Set(wishlist.filter((id) => getProduct(id)))]
  : [];

let category = "";

const imageMarkup = (p, colour = p.colour) => {
  const colourName = colour.toLowerCase().replace(/\s+/g, "-");

  const imagePath =
    colour === p.colour
      ? p.image
      : p.image.replace(/\.[^.]+$/, "") + "-" + colourName + ".jpg";

  return `<img src="${imagePath}"
        alt="${p.name} in ${colour}"
        loading="lazy">`;
};

// ==========================================
// COLOUR PALETTE
// ==========================================

function renderPalette() {
  $("#colour-grid").innerHTML = colours
    .map(
      ([name, hex]) => `
            <div class="colour-option">

                <div class="swatch"
                     style="background:${hex}">
                </div>

                <p>${name}</p>

            </div>
        `,
    )
    .join("");
}

// ==========================================
// DISPLAY PRODUCTS
// ==========================================

function renderProducts() {
  const selected = category
    ? products.filter((product) => product.category === category)
    : products;

  $("#shop-title").textContent = category || "Featured Products";

  $("#shop-description").textContent = category
    ? "Discover our " + category.toLowerCase() + " collection."
    : "Beautiful objects for everyday living.";

  $("#show-all").hidden = !category;

  $("#product-grid").innerHTML = selected.length
    ? selected
        .map(
          (product) => `

            <article class="product-card">

                <div class="product-media">

                    <button
                        class="product-link product-image"
                        data-detail="${product.id}"
                        aria-label="View ${product.name}">

                        ${imageMarkup(product)}

                    </button>

                    <button
                        class="heart"
                        data-wish="${product.id}"
                        aria-label="Toggle favourite"
                        aria-pressed="${wishlist.includes(product.id)}">

                        ${wishlist.includes(product.id) ? "♥" : "♡"}

                    </button>

                </div>

                <button
                    class="product-link"
                    data-detail="${product.id}">

                    <h3>${product.name}</h3>

                </button>

                <p>${product.colour}</p>

                <p class="price">
                    ${money(product.price)}
                </p>

                <button
                    class="secondary-button"
                    data-detail="${product.id}">

                    Choose Colour

                </button>

            </article>

        `,
        )
        .join("")
    : '<p class="empty">This collection is coming soon.</p>';
}

// ==========================================
// UPDATE COUNTERS
// ==========================================

function updateCounts() {
  $("#bag-count").textContent = bag.reduce(
    (total, item) => total + item.qty,
    0,
  );

  $("#wishlist-count").textContent = wishlist.length;

  $("#wishlist-count").hidden = !wishlist.length;

  save("earthCurveBag", bag);

  save("earthCurveWishlist", wishlist);
}

// ==========================================
// SHOPPING BAG
// ==========================================

function renderBag() {
  $("#bag-items").innerHTML = bag.length
    ? bag
        .map((item, index) => {
          const product = getProduct(item.id);

          return `

                <article class="line-item">

                  ${imageMarkup(p, item.colour)}

                    <div>

                        <h3>${product.name}</h3>

                        <p>${item.colour}</p>

                        <p class="item-price">
                            ${money(product.price)} each
                            ·
                            ${money(product.price * item.qty)}
                        </p>

                        <div class="quantity">

                            <button
                                data-qty="${index}"
                                data-delta="-1"
                                aria-label="Decrease quantity">

                                −

                            </button>

                            <span>${item.qty}</span>

                            <button
                                data-qty="${index}"
                                data-delta="1"
                                aria-label="Increase quantity">

                                +

                            </button>

                        </div>

                        <button
                            class="text-button"
                            data-remove="${index}">

                            Remove

                        </button>

                    </div>

                </article>
            `;
        })
        .join("")
    : '<p class="empty">Your shopping bag is empty.</p>';

  const total = bag.reduce((sum, item) => {
    const product = getProduct(item.id);

    return sum + product.price * item.qty;
  }, 0);

  $("#bag-total").textContent = money(total);

  updateCounts();
}

// ==========================================
// WISHLIST
// ==========================================

function renderWishlist() {
  $("#wishlist-items").innerHTML = wishlist.length
    ? wishlist
        .map((id) => {
          const product = getProduct(id);

          return `

                <article class="line-item">

                    ${imageMarkup(product)}

                    <div>

                        <h3>${product.name}</h3>

                        <p class="item-price">
                            ${money(product.price)}
                        </p>

                        <button
                            class="text-button"
                            data-detail="${id}">

                            View Product

                        </button>

                        <button
                            class="text-button"
                            data-wish="${id}">

                            Remove

                        </button>

                    </div>

                </article>
            `;
        })
        .join("")
    : '<p class="empty">Save your favourite pieces here.</p>';

  updateCounts();
}

// ==========================================
// OPEN SIDE PANELS
// ==========================================

function openDrawer(id) {
  document.querySelectorAll("dialog[open]").forEach((dialog) => {
    if (dialog.id !== id) {
      dialog.close();
    }
  });

  const drawer = document.getElementById(id);

  if (!drawer.open) {
    drawer.showModal();
  }
}

// ==========================================
// PRODUCT DETAILS
// ==========================================

function showDetail(id) {
  const product = getProduct(id);

  if (!product) return;

  $("#detail-title").textContent = product.name;

  $("#detail-body").innerHTML = `

        <div class="detail-content">

            <img
                class="detail-image"
                src="${product.image}"
                alt="${product.name}"
            >

            <p>${product.description}</p>

            <strong>${money(product.price)}</strong>

            <form id="product-form">

                <label for="product-colour">
                    Colour
                </label>

                <select id="product-colour">

                    ${colours
                      .map(
                        ([name]) => `

                        <option
                            ${name === product.colour ? "selected" : ""}>

                            ${name}

                        </option>

                    `,
                      )
                      .join("")}

                </select>

                <label for="product-quantity">
                    Quantity
                </label>

                <input
                    id="product-quantity"
                    type="number"
                    value="1"
                    min="1"
                    max="99"
                    required
                >

                <button
                    class="primary-button full"
                    type="submit">

                    Add to Bag

                </button>

            </form>

            <p class="small">
                Preview product. Colours, dimensions and prices
                are provisional.
            </p>

        </div>
    `;

  $("#product-form").addEventListener("submit", (event) => {
    event.preventDefault();

    const quantity = Number($("#product-quantity").value);

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) return;

    const colour = $("#product-colour").value;

    const existing = bag.find(
      (item) => item.id === id && item.colour === colour,
    );

    if (existing) {
      existing.qty += quantity;
    } else {
      bag.push({
        id: id,
        colour: colour,
        qty: quantity,
      });
    }

    renderBag();

    openDrawer("bag");
  });

  openDrawer("product-detail");
}

// ==========================================
// PRODUCT SEARCH
// ==========================================

function renderSearch() {
  const query = $("#search-input").value.trim().toLowerCase();

  const results = products.filter((product) =>
    `${product.name}
         ${product.category}
         ${product.colour}
         ${product.description}`

      .toLowerCase()
      .includes(query),
  );

  $("#search-results").innerHTML = results.length
    ? results
        .map(
          (product) => `

            <article class="line-item">

                ${imageMarkup(product)}

                <div>

                    <button
                        class="product-link"
                        data-detail="${product.id}">

                        <h3>${product.name}</h3>

                    </button>

                    <p>${money(product.price)}</p>

                </div>

            </article>

        `,
        )
        .join("")
    : '<p class="empty">No matching products.</p>';
}

// ==========================================
// HEADER BUTTONS
// ==========================================

$("#open-bag").addEventListener("click", () => {
  renderBag();

  openDrawer("bag");
});

$("#open-wishlist").addEventListener("click", () => {
  renderWishlist();

  openDrawer("wishlist");
});

$("#open-search").addEventListener("click", () => {
  renderSearch();

  openDrawer("search");

  $("#search-input").focus();
});

$("#search-input").addEventListener("input", renderSearch);

$("#show-all").addEventListener("click", () => {
  category = "";

  renderProducts();
});

// ==========================================
// COLLECTION FILTERS
// ==========================================

document
  .querySelectorAll('a[href="#shop"]:not([data-category])')
  .forEach((link) => {
    link.addEventListener("click", () => {
      category = "";

      renderProducts();
    });
  });

// ==========================================
// BUTTON INTERACTIONS
// ==========================================

document.addEventListener("click", (event) => {
  const element = event.target.closest(
    "[data-category], [data-detail], [data-wish], " +
      "[data-qty], [data-remove], [data-close]",
  );

  if (!element) return;

  if (element.hasAttribute("data-category")) {
    category = element.dataset.category;

    renderProducts();
  }

  if (element.hasAttribute("data-detail")) {
    showDetail(element.dataset.detail);
  }

  if (element.hasAttribute("data-wish")) {
    const id = element.dataset.wish;

    wishlist = wishlist.includes(id)
      ? wishlist.filter((item) => item !== id)
      : [...wishlist, id];

    renderProducts();

    renderWishlist();
  }

  if (element.hasAttribute("data-qty")) {
    const index = Number(element.dataset.qty);

    if (bag[index]) {
      bag[index].qty += Number(element.dataset.delta);

      if (bag[index].qty <= 0) {
        bag.splice(index, 1);
      }

      renderBag();
    }
  }

  if (element.hasAttribute("data-remove")) {
    bag.splice(Number(element.dataset.remove), 1);

    renderBag();
  }

  if (element.hasAttribute("data-close")) {
    element.closest("dialog")?.close();
  }
});

// ==========================================
// CLOSE PANELS BY CLICKING OUTSIDE
// ==========================================

document.querySelectorAll("dialog").forEach((dialog) => {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect();

      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      ) {
        dialog.close();
      }
    }
  });
});

// ==========================================
// IMAGE PLACEHOLDERS
// ==========================================

function checkImage(image) {
  if (image.dataset.placeholder) return;

  image.dataset.placeholder = "true";

  const replace = () => {
    image.classList.add("image-missing");

    image.src = "image/placeholder.svg";
  };

  image.addEventListener("error", replace, { once: true });

  if (image.complete && !image.naturalWidth) {
    replace();
  }
}

const imageObserver = new MutationObserver(() => {
  document.querySelectorAll("img:not([data-placeholder])").forEach(checkImage);
});

imageObserver.observe(document.body, {
  childList: true,

  subtree: true,
});

// ==========================================
// INITIALISE WEBSITE
// ==========================================

renderPalette();

renderProducts();

renderBag();

renderWishlist();

renderSearch();

document.querySelectorAll("img").forEach(checkImage);

$("#year").textContent = new Date().getFullYear();

/* COLOUR PREVIEW - EARTH & CURVE */

const originalShowDetail = showDetail;

showDetail = function (id) {
  originalShowDetail(id);

  const product = getProduct(id);
  const select = document.querySelector("#product-colour");
  const image = document.querySelector(".detail-image");

  if (!product || !select || !image) return;

  const label = document.querySelector('label[for="product-colour"]');

  if (label) label.hidden = true;

  select.style.display = "none";

  const palette = document.createElement("div");
  palette.className = "product-palette";

  palette.innerHTML = `
        <p>Colour: <strong class="selected-colour">
            ${select.value}
        </strong></p>

        <div class="colour-swatches">
            ${colours
              .map(
                ([name, hex]) => `
                <button
                    type="button"
                    class="colour-dot"
                    data-colour="${name}"
                    title="${name}"
                    aria-label="${name}"
                    aria-pressed="${name === select.value}"
                    style="--swatch: ${hex}">
                </button>
            `,
              )
              .join("")}
        </div>

        <p class="colour-preview-note" aria-live="polite"></p>
    `;

  select.after(palette);

  let request = 0;
  let displayedColour = product.colour;

  function updatePreview(colour) {
    const currentRequest = ++request;

    select.value = colour;

    palette.querySelector(".selected-colour").textContent = colour;

    palette.querySelectorAll(".colour-dot").forEach((button) => {
      button.setAttribute("aria-pressed", button.dataset.colour === colour);
    });

    const colourName = colour.toLowerCase().replace(/\s+/g, "-");

    const imagePath =
      product.image.replace(/\.[^.]+$/, "") + "-" + colourName + ".jpg";

    const preview = new Image();

    const note = palette.querySelector(".colour-preview-note");

    note.textContent = "Loading preview...";

    preview.onload = () => {
      if (currentRequest !== request) return;

      image.src = imagePath;
      image.alt = product.name + " in " + colour;
      displayedColour = colour;
      note.textContent = "";
    };

    preview.onerror = () => {
      if (currentRequest !== request) return;

      if (colour === product.colour) {
        image.src = product.image;
        image.alt = product.name;
        displayedColour = product.colour;
        note.textContent = "";
      } else {
        note.textContent =
          "Preview unavailable in " +
          colour +
          ". Showing " +
          displayedColour +
          ".";
      }
    };

    preview.src = imagePath;
  }

  palette.querySelectorAll(".colour-dot").forEach((button) => {
    button.addEventListener("click", () => {
      updatePreview(button.dataset.colour);
    });
  });

  updatePreview(select.value);
};

/* PRODUCT IMAGE ZOOM */

const zoomDialog = document.createElement("dialog");

zoomDialog.id = "product-zoom";

zoomDialog.innerHTML = `
    <button
        type="button"
        class="zoom-close"
        aria-label="Close image">
        &times;
    </button>

    <img id="zoom-image" alt="">
`;

document.body.appendChild(zoomDialog);

function openProductZoom(image) {
  const zoomImage = document.querySelector("#zoom-image");

  zoomImage.src = image.src;
  zoomImage.alt = image.alt;

  if (!zoomDialog.open) {
    zoomDialog.showModal();
  }
}

document.addEventListener("click", function (event) {
  const image = event.target.closest(".detail-image");

  if (image) {
    openProductZoom(image);
  }
});

zoomDialog.querySelector(".zoom-close").addEventListener("click", function () {
  zoomDialog.close();
});

zoomDialog.addEventListener("click", function (event) {
  if (event.target === zoomDialog) {
    zoomDialog.close();
  }
});

const showDetailWithColours = showDetail;

showDetail = function (id) {
  showDetailWithColours(id);

  const image = document.querySelector(".detail-image");

  if (!image) return;

  image.tabIndex = 0;
  image.setAttribute("role", "button");

  image.addEventListener("keydown", function (event) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openProductZoom(image);
    }
  });
};

/* =========================================
   PAW & CURVE - PERSONALISATION
========================================= */

const showDetailWithPersonalisation = showDetail;

showDetail = function (id) {
  showDetailWithPersonalisation(id);

  const product = getProduct(id);
  const form = document.querySelector("#product-form");

  if (!product || !form) return;

  const isPet = /pet2\./i.test(product.image);

  if (!isPet) return;

  const personalisation = document.createElement("div");

  personalisation.className = "pet-personalisation";

  personalisation.innerHTML = `
        <label for="pet-name">
            Personalise your bowl
            <span>(Optional)</span>
        </label>

        <input
            type="text"
            id="pet-name"
            placeholder="Enter your pet's name"
            maxlength="15"
            autocomplete="off">

        <div class="personalisation-info">
            <span>Make it uniquely theirs.</span>
            <span id="pet-name-count">0/15</span>
        </div>
    `;

  const quantityLabel = form.querySelector('label[for="product-quantity"]');

  if (quantityLabel) {
    quantityLabel.before(personalisation);
  } else {
    form.prepend(personalisation);
  }

  const nameInput = document.querySelector("#pet-name");

  nameInput.addEventListener("input", function () {
    document.querySelector("#pet-name-count").textContent =
      nameInput.value.length + "/15";
  });

  form.addEventListener(
    "submit",
    function (event) {
      event.preventDefault();
      event.stopImmediatePropagation();

      const petName = nameInput.value.trim();

      const colour = document.querySelector("#product-colour").value;

      const qty = Number(document.querySelector("#product-quantity").value);

      if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
        return;
      }

      const existing = bag.find(
        (item) =>
          item.id === id &&
          item.colour === colour &&
          (item.petName || "") === petName,
      );

      if (existing) {
        existing.qty += qty;
      } else {
        bag.push({
          id: id,
          colour: colour,
          petName: petName,
          qty: qty,
        });
      }

      renderBag();
      openDrawer("bag");
    },
    true,
  );
};

/* SHOW PERSONALISATION IN SHOPPING BAG */

const renderBagWithPersonalisation = renderBag;

renderBag = function () {
  renderBagWithPersonalisation();

  const bagItems = document.querySelectorAll("#bag-items .line-item");

  bagItems.forEach((element, index) => {
    const item = bag[index];

    if (!item || !item.petName) return;

    const title = element.querySelector("h3");

    if (!title) return;

    const name = document.createElement("p");

    name.className = "bag-pet-name";

    name.textContent = "Personalisation: " + item.petName;

    title.after(name);
  });
};

renderBag();

/* =========================================
   LIVE PET NAME PREVIEW - EARTH & CURVE
========================================= */

const showDetailWithPetName = showDetail;

showDetail = function (id) {
  showDetailWithPetName(id);

  const nameInput = document.querySelector("#pet-name");
  const image = document.querySelector(".detail-image");

  if (!nameInput || !image) return;

  const wrapper = document.createElement("div");
  wrapper.className = "pet-preview-wrapper";

  image.before(wrapper);
  wrapper.appendChild(image);

  const previewName = document.createElement("span");

  previewName.className = "pet-name-preview";
  previewName.hidden = true;

  wrapper.appendChild(previewName);

  const previewNote = document.createElement("p");

  previewNote.className = "pet-preview-note";
  previewNote.textContent = "Personalisation preview — illustrative only.";

  previewNote.hidden = true;

  wrapper.after(previewNote);

  function updatePetPreview() {
    const name = nameInput.value.trim();

    previewName.textContent = name;
    previewName.hidden = !name;
    previewNote.hidden = !name;

    const darkColour = /charcoal|matte-black/i.test(image.src);

    previewName.classList.toggle("light-engraving", darkColour);

    const originalImage = /pet2\.webp$/i.test(image.src);

    wrapper.classList.toggle("original-pet-image", originalImage);

    const fontSize = Math.min(4.5, 36 / Math.max(name.length, 1));

    previewName.style.fontSize = fontSize + "cqw";
  }

  nameInput.addEventListener("input", updatePetPreview);

  image.addEventListener("load", updatePetPreview);

  updatePetPreview();
};

/* =========================================
   MOBILE NAVIGATION - EARTH & CURVE
========================================= */

function setupMobileMenu() {
  const header = document.querySelector(".header");
  const navbar = document.querySelector(".navbar");

  if (!header || !navbar) return;

  if (document.querySelector(".mobile-menu-button")) {
    return;
  }

  const menuButton = document.createElement("button");

  menuButton.type = "button";
  menuButton.className = "mobile-menu-button";

  navbar.id = navbar.id || "mobile-navigation";

  menuButton.setAttribute("aria-label", "Open menu");
  menuButton.setAttribute("aria-expanded", "false");
  menuButton.setAttribute("aria-controls", navbar.id);

  const menuIcon = `
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 6h18 M3 12h18 M3 18h18"/>
        </svg>
    `;

  const closeIcon = `
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 5l14 14 M19 5L5 19"/>
        </svg>
    `;

  header.prepend(menuButton);
  header.classList.add("mobile-ready");

  function setMenu(open) {
    navbar.classList.toggle("menu-open", open);

    menuButton.innerHTML = open ? closeIcon : menuIcon;

    menuButton.setAttribute("aria-expanded", String(open));

    menuButton.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }

  setMenu(false);

  menuButton.addEventListener("click", function () {
    const isOpen = navbar.classList.contains("menu-open");

    setMenu(!isOpen);
  });

  navbar.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", function () {
      setMenu(false);
    });
  });

  document.addEventListener("click", function (event) {
    if (!header.contains(event.target)) {
      setMenu(false);
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && navbar.classList.contains("menu-open")) {
      setMenu(false);
      menuButton.focus();
    }
  });

  window
    .matchMedia("(max-width: 950px)")
    .addEventListener("change", function () {
      setMenu(false);
    });
}

setupMobileMenu();
