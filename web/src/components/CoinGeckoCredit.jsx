export default function CoinGeckoCredit({ compact = false }) {
  return (
    <a className="cg-credit" href="https://www.coingecko.com" target="_blank" rel="noreferrer">
      {compact ? 'Data: CoinGecko' : 'Market data powered by CoinGecko'}
    </a>
  );
}
