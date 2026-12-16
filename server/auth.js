import crypto from 'node:crypto';

const DEFAULT_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(input) {
  const normalized = String(input || '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  return Buffer.from(padded, 'base64');
}

/**
 * Stateless HMAC-SHA256 token issuer/verifier so master and per-restaurant
 * owner sessions validate identically across local Express and Netlify Functions.
 */
export function createAuthHelpers(masterPasscode, tokenSecret = '') {
  const signingKey = crypto
    .createHash('sha256')
    .update(`lumiere-auth-v1:${String(tokenSecret || '')}:${String(masterPasscode || '')}`)
    .digest();

  function signPayload(payload) {
    const encoded = toBase64Url(JSON.stringify(payload));
    const sig = toBase64Url(crypto.createHmac('sha256', signingKey).update(encoded).digest());
    return `${encoded}.${sig}`;
  }

  function issueMasterToken(ttlMs = DEFAULT_TOKEN_TTL_MS) {
    return signPayload({
      role: 'master',
      exp: Date.now() + ttlMs,
      nonce: crypto.randomBytes(8).toString('hex'),
    });
  }

  function issueOwnerToken(slug, ttlMs = DEFAULT_TOKEN_TTL_MS) {
    return signPayload({
      role: 'owner',
      slug: String(slug || ''),
      exp: Date.now() + ttlMs,
      nonce: crypto.randomBytes(8).toString('hex'),
    });
  }

  function issueChefToken(slug, ttlMs = DEFAULT_TOKEN_TTL_MS) {
    return signPayload({
      role: 'chef',
      slug: String(slug || ''),
      exp: Date.now() + ttlMs,
      nonce: crypto.randomBytes(8).toString('hex'),
    });
  }

  function verifyToken(token) {
    if (!token || typeof token !== 'string') return null;
    const dotIndex = token.indexOf('.');
    if (dotIndex <= 0) return null;

    const encoded = token.slice(0, dotIndex);
    const sigPart = token.slice(dotIndex + 1);
    if (!encoded || !sigPart) return null;

    try {
      const expectedSig = crypto.createHmac('sha256', signingKey).update(encoded).digest();
      const providedSig = fromBase64Url(sigPart);
      if (providedSig.length !== expectedSig.length) return null;
      if (!crypto.timingSafeEqual(providedSig, expectedSig)) return null;

      const payload = JSON.parse(fromBase64Url(encoded).toString('utf8'));
      if (!payload || typeof payload.exp !== 'number' || Date.now() > payload.exp) {
        return null;
      }
      if (payload.role === 'master') {
        return { role: 'master' };
      }
      if (payload.role === 'owner' && typeof payload.slug === 'string' && payload.slug) {
        return { role: 'owner', slug: payload.slug };
      }
      if (payload.role === 'chef' && typeof payload.slug === 'string' && payload.slug) {
        return { role: 'chef', slug: payload.slug };
      }
      return null;
    } catch {
      return null;
    }
  }

  return {
    issueMasterToken,
    issueOwnerToken,
    issueChefToken,
    verifyToken,
  };
}
