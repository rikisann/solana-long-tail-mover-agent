import { Buffer } from 'buffer';

// @solana/web3.js v1 expects Node's Buffer as a global in the browser.
globalThis.Buffer ??= Buffer;
