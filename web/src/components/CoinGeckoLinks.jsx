const ALLOWED = /^https:\/\/www\.(coingecko|geckoterminal)\.com\//;

/** "Verify on CoinGecko": every claim on the card, one click from its source. */
export default function CoinGeckoLinks({ token }) {
  const links = (token.coingeckoLinks ?? []).filter((link) => ALLOWED.test(link.url));
  if (links.length === 0) return null;
  return (
    <section className="verify" aria-label="Verify on CoinGecko">
      <span className="verify-label">Verify on CoinGecko</span>
      <div className="verify-links">
        {links.map((link) => (
          <a key={link.url} className={`verify-link ${link.kind}`} href={link.url} target="_blank" rel="noreferrer">
            {link.label} <span aria-hidden="true">↗</span>
          </a>
        ))}
      </div>
      {token.builtFrom?.length > 0 && <p className="verify-built">Built from CoinGecko API: {token.builtFrom.join(' · ')}</p>}
    </section>
  );
}
