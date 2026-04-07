const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const axios = require("axios");
const cheerio = require("cheerio");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

const storeBaseUrls = {
  Amazon: "https://www.amazon.in/s?k=",
  Flipkart: "https://www.flipkart.com/search?q=",
  Meesho: "https://www.meesho.com/search?q=",
  Myntra: "https://www.myntra.com/",
};

const browserHeaders = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-IN,en;q=0.9",
  Connection: "keep-alive",
};

function parsePriceToNumber(raw) {
  if (!raw) return null;
  const cleaned = String(raw).replace(/,/g, "");
  const match = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  return Math.round(value);
}

function firstText($, selectors) {
  for (const selector of selectors) {
    const text = $(selector).first().text().trim();
    if (text) return text;
  }
  return "";
}

async function fetchHtml(url) {
  const response = await axios.get(url, {
    timeout: 15000,
    headers: browserHeaders,
    validateStatus: (s) => s >= 200 && s < 400,
  });
  return response.data;
}

function svgPlaceholder(title) {
  const safe = String(title).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#f4f3ec"/><text x="128" y="120" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" fill="#08060d">${safe}</text><text x="128" y="148" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" fill="#6b6375">live lookup</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

async function scrapeAmazon(query) {
  const url = `${storeBaseUrls.Amazon}${encodeURIComponent(query)}`;
  const html = await fetchHtml(url);
  const $ = cheerio.load(html);
  const title = firstText($, [
    'div[data-component-type="s-search-result"] h2 span',
    "h2.a-size-mini span",
  ]);
  const priceRaw = firstText($, [
    'div[data-component-type="s-search-result"] span.a-price > span.a-offscreen',
    "span.a-price-whole",
  ]);
  return { store: "Amazon", title, price: parsePriceToNumber(priceRaw), buyLink: url };
}

async function scrapeFlipkart(query) {
  const url = `${storeBaseUrls.Flipkart}${encodeURIComponent(query)}`;
  const html = await fetchHtml(url);
  const $ = cheerio.load(html);
  const title = firstText($, ["div.KzDlHZ", "a.wjcEIp", "div._4rR01T"]);
  const priceRaw = firstText($, ["div.Nx9bqj", "div._30jeq3"]);
  return { store: "Flipkart", title, price: parsePriceToNumber(priceRaw), buyLink: url };
}

async function scrapeMeesho(query) {
  const url = `${storeBaseUrls.Meesho}${encodeURIComponent(query)}`;
  const html = await fetchHtml(url);
  const $ = cheerio.load(html);
  const title = firstText($, ["p.sc-eDvSVe", "p.NewProductCardstyled__StyledDesktopProductTitle-sc-6y2tys-5"]);
  const priceRaw = firstText($, ["h5", "span.sc-dkrFOg"]);
  return { store: "Meesho", title, price: parsePriceToNumber(priceRaw), buyLink: url };
}

async function scrapeMyntra(query) {
  const url = `${storeBaseUrls.Myntra}${encodeURIComponent(query)}`;
  const html = await fetchHtml(url);
  const $ = cheerio.load(html);
  const brand = firstText($, ["h3.product-brand", "h4.product-product"]);
  const product = firstText($, ["h4.product-product", "h3.product-brand"]);
  const title = [brand, product].filter(Boolean).join(" ");
  const priceRaw = firstText($, ["span.product-discountedPrice", "span.product-price"]);
  return { store: "Myntra", title, price: parsePriceToNumber(priceRaw), buyLink: url };
}

async function scrapeAllStores(query) {
  const scrapers = [scrapeAmazon, scrapeFlipkart, scrapeMeesho, scrapeMyntra];
  const settled = await Promise.allSettled(scrapers.map((fn) => fn(query)));

  return settled.map((result, i) => {
    const name = ["Amazon", "Flipkart", "Meesho", "Myntra"][i];
    if (result.status === "fulfilled") {
      return {
        store: result.value.store,
        price: result.value.price,
        buyLink: result.value.buyLink,
        matchedTitle: result.value.title || "",
        status: result.value.price ? "ok" : "unavailable",
      };
    }

    return {
      store: name,
      price: null,
      buyLink:
        name === "Myntra"
          ? `${storeBaseUrls[name]}${encodeURIComponent(query)}`
          : `${storeBaseUrls[name]}${encodeURIComponent(query)}`,
      matchedTitle: "",
      status: "failed",
    };
  });
}

app.get("/api/compare", async (req, res) => {
  const q = (req.query.q || "").trim();

  if (!q) {
    return res.status(400).json({ message: "Query is required." });
  }

  try {
    const prices = await scrapeAllStores(q);
    const candidateTitle = prices.find((item) => item.matchedTitle)?.matchedTitle || q;
    const numericPrices = prices.filter((item) => typeof item.price === "number");
    const best = numericPrices.length
      ? numericPrices.reduce((min, item) => (item.price < min.price ? item : min), numericPrices[0])
      : null;
    const normalizedPrices = prices.map(({ matchedTitle, status, ...rest }) => rest);

    return res.json({
      query: q,
      count: 1,
      note: "Live prices are best-effort from store search pages and may fail if site markup changes.",
      products: [
        {
          id: `live-${Date.now()}`,
          title: candidateTitle,
          image: svgPlaceholder(candidateTitle),
          prices: normalizedPrices,
          bestStore: best?.store || null,
        },
      ],
    });
  } catch (error) {
    return res.status(500).json({
      message: "Unable to fetch product data right now.",
      details: error.message,
    });
  }
});

app.get("/", (_req, res) => {
  res.json({ status: "ok", message: "Price comparison API is running." });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
