export default function CoinGeckoCredit({ compact = false }) {
  return (
    <a className="cg-credit" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
      {compact ? 'Data by CoinGecko API' : 'Data by CoinGecko API · market and on-chain data, news and insights'}
    </a>
  );
}
