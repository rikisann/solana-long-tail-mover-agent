import { useState } from 'react';

export default function TokenIcon({ token, size = 32 }) {
  const [failed, setFailed] = useState(false);
  if (!token.image || failed) {
    return (
      <span className="token-icon fallback" style={{ width: size, height: size }} aria-hidden="true">
        {token.symbol.slice(0, 1)}
      </span>
    );
  }
  return (
    <img className="token-icon" src={token.image} alt="" width={size} height={size} loading="lazy" onError={() => setFailed(true)} />
  );
}
