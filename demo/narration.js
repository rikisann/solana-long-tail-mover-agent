// Voiceover, one entry per scene. Numbers must match the movers snapshot the
// recording serves (see make-video.js), so the voice and the screen agree.
export const VOICE = 'en-US-AndrewNeural';
export const RATE = '+6%';

export const scenes = [
  {
    id: 'intro',
    text: 'Solana tokens can jump eight hundred percent in a day. The chart shows you that it moved. It never tells you why. Meet the mover agent.',
  },
  {
    id: 'scan',
    text: 'Every two minutes, it scans up to a thousand Solana tokens on CoinGecko, drops stablecoins and wrapped assets, and ranks the moves that matter: big price changes, backed by real volume.',
  },
  {
    id: 'market',
    text: 'First, it checks the market itself. SOL and the median Solana token are flat today, so any big move on this list is token-specific.',
  },
  {
    id: 'explain',
    text: 'Pick a token, and the agent explains the move in plain language, built only from data. Snowball jumped eight hundred forty percent while the market stayed flat. It traded almost twice its market cap in a day, so real money is behind it. And it tells you what to watch next: the levels that would extend the move, or erase it.',
  },
  {
    id: 'onchain',
    text: "Then it checks the chain, with CoinGecko's on-chain DEX data. Twenty thousand trades, buyers and sellers roughly balanced, almost all of it in a single Pumpswap pool, and liquidity that is thin next to the volume. So this price can swing hard, both ways.",
  },
  {
    id: 'cex',
    text: 'Now compare Tensor. It fell fifteen percent on twenty-two million dollars of volume. But less than one percent of that shows up in its Solana DEX pools. The agent flags it: this move happened on centralized exchanges, not on-chain.',
  },
  {
    id: 'save',
    text: 'Found one worth tracking? Save it to your watchlist with a single signed transaction, on Solana mainnet. The fee is a fraction of a cent.',
  },
  {
    id: 'explorer',
    text: 'Here it is on Solana Explorer: a memo, signed by your wallet, recording the token you saved.',
  },
  {
    id: 'watchlist',
    text: "Your watchlist isn't kept on our server, or in your browser. The app reads it straight back from your wallet's on-chain history, and only trusts transactions your wallet signed. So it follows you to any device.",
  },
  {
    id: 'outro',
    text: 'Why did it move? Live now, open source, and powered by the CoinGecko API.',
  },
];
