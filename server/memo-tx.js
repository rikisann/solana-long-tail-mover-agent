// Decodes just enough of a Solana transaction to check which programs it calls,
// so the RPC relay only broadcasts this app's watchlist memos.

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const MEMO_PREFIX = 'longtail:watch:v1:';

export function decodeBase58(text) {
  let value = 0n;
  for (const char of text) {
    const digit = BASE58.indexOf(char);
    if (digit < 0) throw new Error('Invalid base58');
    value = value * 58n + BigInt(digit);
  }
  const hex = value === 0n ? '' : value.toString(16);
  const bytes = Buffer.from(hex.length % 2 ? `0${hex}` : hex, 'hex');
  const zeros = text.match(/^1*/)[0].length;
  return Buffer.concat([Buffer.alloc(zeros), bytes]);
}

const MEMO_PROGRAM = decodeBase58('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const COMPUTE_BUDGET_PROGRAM = decodeBase58('ComputeBudget111111111111111111111111111111');

function reader(bytes) {
  let offset = 0;
  const need = (count) => {
    if (offset + count > bytes.length) throw new Error('Truncated transaction');
  };
  return {
    byte() {
      need(1);
      return bytes[offset++];
    },
    take(count) {
      need(count);
      const slice = bytes.subarray(offset, offset + count);
      offset += count;
      return slice;
    },
    shortvec() {
      let value = 0;
      for (let shift = 0; shift < 21; shift += 7) {
        const byte = this.byte();
        value |= (byte & 0x7f) << shift;
        if (!(byte & 0x80)) return value;
      }
      throw new Error('Bad length');
    },
    peek() {
      need(1);
      return bytes[offset];
    },
  };
}

/** Lists each instruction's program id and data from a serialized transaction. */
export function decodeInstructions(bytes) {
  const read = reader(bytes);
  read.take(64 * read.shortvec()); // signatures
  if (read.peek() & 0x80) read.byte(); // versioned message prefix
  read.take(3); // header
  const keys = Array.from({ length: read.shortvec() }, () => read.take(32));
  read.take(32); // recent blockhash
  return Array.from({ length: read.shortvec() }, () => {
    const programIndex = read.byte();
    read.take(read.shortvec()); // account indexes
    const data = read.take(read.shortvec());
    const program = keys[programIndex];
    if (!program) throw new Error('Program id outside static keys');
    return { program, data };
  });
}

/** True when every instruction is a watchlist memo or a compute-budget hint. */
export function isWatchlistTransaction(bytes) {
  try {
    const instructions = decodeInstructions(bytes);
    const memos = instructions.filter(({ program }) => program.equals(MEMO_PROGRAM));
    const others = instructions.filter(({ program }) => !program.equals(MEMO_PROGRAM));
    return (
      memos.length > 0 &&
      memos.every(({ data }) => data.toString('utf8').startsWith(MEMO_PREFIX)) &&
      others.every(({ program }) => program.equals(COMPUTE_BUDGET_PROGRAM))
    );
  } catch {
    return false;
  }
}
