import { useMemo, useState } from "react";
import "./App.css";

const API_BASE_URL = "http://localhost:5000";

function formatINR(amount) {
  if (typeof amount !== "number" || Number.isNaN(amount)) return "-";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function bestPriceForProduct(product) {
  const prices = product?.prices || [];
  if (prices.length === 0) return null;
  return prices.reduce((min, p) => (p.price < min.price ? p : min), prices[0]);
}

function App() {
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);

  const trimmedQ = useMemo(() => q.trim(), [q]);

  async function onSubmit(e) {
    e.preventDefault();

    if (!trimmedQ) {
      setError("Please enter a product name.");
      setData(null);
      return;
    }

    setLoading(true);
    setError("");
    setData(null);

    const controller = new AbortController();

    try {
      const res = await fetch(
        `${API_BASE_URL}/api/compare?q=${encodeURIComponent(trimmedQ)}`,
        { signal: controller.signal }
      );

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.message || `Request failed (${res.status})`);
      }

      const json = await res.json();
      setData(json);
    } catch (err) {
      if (err?.name === "AbortError") return;
      setError(err?.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="app">
      <header className="appHeader">
        <h1>Price Compare</h1>
        <p>Search products</p>
      </header>

      <form className="searchBar" onSubmit={onSubmit}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search e.g. iPhone, shoes, headphones..."
          aria-label="Search products"
        />
        <button type="submit" disabled={loading}>
          {loading ? "Searching..." : "Search"}
        </button>
      </form>

      {error ? <div className="errorBox">{error}</div> : null}

      {data ? (
        <div className="results">
          <div className="resultsMeta">
            Showing {data.count} results for <span className="q">{data.query}</span>
          </div>

          {data.note ? <div className="note">{data.note}</div> : null}

          <div className="grid">
            {data.products.map((p) => {
              const best = bestPriceForProduct(p);
              return (
                <article key={p.id} className="card">
                  <div className="cardTop">
                    <img
                      src={p.image}
                      alt={p.title}
                      className="thumb"
                      loading="lazy"
                    />
                    <div className="cardTitleWrap">
                      <h2 className="cardTitle">{p.title}</h2>
                      {best ? (
                        <div className="best">
                          Best: <span className="bestStore">{best.store}</span> -{" "}
                          <span className="bestPrice">{formatINR(best.price)}</span>
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div className="pricesHeader">Prices</div>
                  <div className="prices">
                    {p.prices.map((pr) => (
                      <div key={pr.store} className="priceRow">
                        <div className="store">{pr.store}</div>
                        <div className="price">{formatINR(pr.price)}</div>
                        <a
                          className="buyLink"
                          href={pr.buyLink}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Buy
                        </a>
                      </div>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default App;
