import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { StoreCore, cloneDb, sanitizeChefOrder } from '../../server/store-core.js';
import { INITIAL_DB } from '../../server/seed.js';
import { createAuthHelpers } from '../../server/auth.js';
import { parseImageDataUrl } from '../../server/media.js';

const DB_KEY = 'lumiere-db-v1';
const SERVERLESS_MAX_IMAGE_BYTES = 4 * 1024 * 1024; // Fits comfortably under Netlify 6 MB buffered payload limit

function getEnv(name) {
  try {
    const netlifyVal = globalThis.Netlify?.env?.get?.(name);
    if (netlifyVal !== undefined && netlifyVal !== '') return netlifyVal;
  } catch {
    // Ignore outside Netlify runtime
  }
  return process.env[name] || '';
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

async function readJsonBody(req) {
  const text = await req.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON request body');
  }
}

function resolveFixedVenueSlug(reqUrl, req, configuredVenueSlug, venues) {
  const explicit = String(configuredVenueSlug || '').trim();
  if (explicit === 'studio') return '';
  if (explicit) return explicit;

  const host = String(req.headers.get('host') || reqUrl.hostname || '').toLowerCase();
  if (host) {
    const matched = venues.find((v) => v.slug && host.includes(v.slug.toLowerCase()));
    if (matched) return matched.slug;
  }
  return '';
}

/**
 * Creates a runtime-agnostic Request -> Response handler backed by pluggable
 * JSON data and binary upload stores (Netlify Blobs in prod, memory in tests).
 */
export function createServerlessHandler({
  dataStore,
  uploadStore,
  adminPasscode,
  tokenSecret,
  venueSlug,
} = {}) {
  const masterPasscode = String(adminPasscode || getEnv('ADMIN_PASSCODE') || 'lumiere2026');
  const auth = createAuthHelpers(masterPasscode, tokenSecret ?? getEnv('TOKEN_SECRET'));

  async function loadStore() {
    let existing = null;
    try {
      existing = await dataStore.getJson(DB_KEY);
    } catch {
      existing = null;
    }

    const core = new StoreCore(existing || cloneDb(INITIAL_DB), async (nextDb) => {
      await dataStore.setJson(DB_KEY, nextDb);
    });

    if (!existing) {
      await dataStore.setJson(DB_KEY, core.db);
      core.dirty = false;
    }
    return core;
  }

  function getTokenClaims(req) {
    const token = String(req.headers.get('x-admin-token') || '');
    return auth.verifyToken(token);
  }

  return async function handleRequest(req) {
    const url = new URL(req.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = req.method.toUpperCase();

    // Serve uploaded dish images from Blobs: GET /uploads/:key
    const uploadMatch = pathname.match(/^\/uploads\/([^/]+)$/);
    if (uploadMatch && method === 'GET') {
      const key = decodeURIComponent(uploadMatch[1]);
      if (!/^[a-zA-Z0-9._-]+$/.test(key)) {
        return jsonResponse({ error: 'Invalid upload key' }, 400);
      }
      const asset = await uploadStore.getBuffer(key);
      if (!asset || !asset.data) {
        return new Response('Not found', { status: 404 });
      }
      return new Response(asset.data, {
        status: 200,
        headers: {
          'content-type': asset.contentType || 'image/jpeg',
          'cache-control': 'public, max-age=31536000, immutable',
        },
      });
    }

    if (!pathname.startsWith('/api')) {
      return jsonResponse({ error: 'Not found' }, 404);
    }

    // Read-only health & config endpoints
    if (pathname === '/api/health' && method === 'GET') {
      const store = await loadStore();
      const fixedSlug = resolveFixedVenueSlug(url, req, venueSlug, store.db.venues);
      return jsonResponse({
        ok: true,
        venueSlug: fixedSlug || null,
        platform: 'netlify',
        timestamp: new Date().toISOString(),
      });
    }

    if (pathname === '/api/config' && method === 'GET') {
      const store = await loadStore();
      const fixedSlug = resolveFixedVenueSlug(url, req, venueSlug, store.db.venues);
      const chefMode = getEnv('CHEF_MODE') === 'true';
      return jsonResponse({
        venueSlug: fixedSlug || null,
        mode: fixedSlug ? 'single-venue' : 'studio',
        chefMode,
        realtime: 'polling',
      });
    }

    // Master Admin & Scoped Owner Login
    if (pathname === '/api/admin/login' && method === 'POST') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return jsonResponse({ error: err.message }, 400);
      }
      if (String(body?.passcode || '') !== masterPasscode) {
        return jsonResponse({ error: 'Incorrect master admin passcode' }, 403);
      }
      return jsonResponse({ token: auth.issueMasterToken(), role: 'master' });
    }

    const ownerLoginMatch = pathname.match(/^\/api\/owner\/([^/]+)\/login$/);
    if (ownerLoginMatch && method === 'POST') {
      const slug = decodeURIComponent(ownerLoginMatch[1]);
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return jsonResponse({ error: err.message }, 400);
      }
      const store = await loadStore();
      const venue = store.getVenueBySlug(slug);
      if (!venue) return jsonResponse({ error: 'Restaurant not found' }, 404);
      if (!store.verifyOwnerPasscode(slug, body?.passcode)) {
        return jsonResponse({ error: 'Incorrect restaurant owner passcode' }, 403);
      }
      return jsonResponse({
        token: auth.issueOwnerToken(venue.slug),
        role: 'owner',
        slug: venue.slug,
      });
    }

    // Chef Kitchen Login & Money-Free Orders Routes (per-restaurant isolated)
    const chefLoginMatch = pathname.match(/^\/api\/chef\/([^/]+)\/login$/);
    if (chefLoginMatch && method === 'POST') {
      const slug = decodeURIComponent(chefLoginMatch[1]);
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return jsonResponse({ error: err.message }, 400);
      }
      const store = await loadStore();
      const venue = store.getVenueBySlug(slug);
      if (!venue) return jsonResponse({ error: 'Restaurant not found' }, 404);
      if (!store.verifyChefPasscode(slug, body?.passcode)) {
        return jsonResponse({ error: 'Incorrect chef passcode' }, 403);
      }
      return jsonResponse({
        token: auth.issueChefToken(venue.slug),
        role: 'chef',
        slug: venue.slug,
      });
    }

    const chefOrdersMatch = pathname.match(/^\/api\/chef\/([^/]+)\/orders$/);
    if (chefOrdersMatch && method === 'GET') {
      const slug = decodeURIComponent(chefOrdersMatch[1]);
      const claims = getTokenClaims(req);
      const authorized =
        claims &&
        (claims.role === 'master' ||
          ((claims.role === 'owner' || claims.role === 'chef') && claims.slug === slug));
      if (!authorized) {
        return jsonResponse({ error: 'Chef kitchen authentication required' }, 401);
      }
      const store = await loadStore();
      const bundle = store.getChefOrdersBundle(slug);
      if (!bundle) return jsonResponse({ error: 'Restaurant not found' }, 404);
      return jsonResponse(bundle);
    }

    const chefOrderStatusMatch = pathname.match(/^\/api\/chef\/([^/]+)\/orders\/([^/]+)$/);
    if (chefOrderStatusMatch && method === 'PATCH') {
      const slug = decodeURIComponent(chefOrderStatusMatch[1]);
      const orderId = decodeURIComponent(chefOrderStatusMatch[2]);
      const claims = getTokenClaims(req);
      const authorized =
        claims &&
        (claims.role === 'master' ||
          ((claims.role === 'owner' || claims.role === 'chef') && claims.slug === slug));
      if (!authorized) {
        return jsonResponse({ error: 'Chef kitchen authentication required' }, 401);
      }
      try {
        const body = await readJsonBody(req);
        if (claims.role === 'chef' && body?.status === 'cancelled') {
          return jsonResponse({ error: 'Chefs cannot cancel orders' }, 403);
        }
        const store = await loadStore();
        const order = store.updateOrderStatus(slug, orderId, body?.status);
        if (!order) return jsonResponse({ error: 'Order not found' }, 404);
        await store.flush();
        return jsonResponse({ order: sanitizeChefOrder(order) });
      } catch (err) {
        return jsonResponse({ error: err.message }, 400);
      }
    }

    const chefMenuMatch = pathname.match(/^\/api\/chef\/([^/]+)\/menu\/([^/]+)$/);
    if (chefMenuMatch && method === 'PATCH') {
      const slug = decodeURIComponent(chefMenuMatch[1]);
      const itemId = decodeURIComponent(chefMenuMatch[2]);
      const claims = getTokenClaims(req);
      const authorized =
        claims &&
        (claims.role === 'master' ||
          ((claims.role === 'owner' || claims.role === 'chef') && claims.slug === slug));
      if (!authorized) {
        return jsonResponse({ error: 'Chef kitchen authentication required' }, 401);
      }
      try {
        const body = await readJsonBody(req);
        const store = await loadStore();
        const item = store.updateMenuItem(slug, itemId, {
          available: Boolean(body?.available),
        });
        if (!item) return jsonResponse({ error: 'Menu item not found' }, 404);
        await store.flush();
        return jsonResponse({
          item: {
            id: item.id,
            name: item.name,
            category: item.category,
            available: item.available !== false,
          },
        });
      } catch (err) {
        return jsonResponse({ error: err.message }, 400);
      }
    }

    // Master Admin Venues List & Creation
    if (pathname === '/api/admin/venues' && method === 'GET') {
      const claims = getTokenClaims(req);
      if (!claims || claims.role !== 'master') {
        return jsonResponse({ error: 'Master admin authentication required' }, 401);
      }
      const store = await loadStore();
      return jsonResponse({ venues: store.listVenues({ includePasscode: true }) });
    }

    if (pathname === '/api/admin/venues' && method === 'POST') {
      const claims = getTokenClaims(req);
      if (!claims || claims.role !== 'master') {
        return jsonResponse({ error: 'Master admin authentication required' }, 401);
      }
      try {
        const body = await readJsonBody(req);
        const store = await loadStore();
        const venue = store.createVenue(body);
        await store.flush();
        return jsonResponse({ venue }, 201);
      } catch (err) {
        return jsonResponse({ error: err.message }, 400);
      }
    }

    // Public Menus Routes
    if (pathname === '/api/menus' && method === 'GET') {
      const store = await loadStore();
      const fixedSlug = resolveFixedVenueSlug(url, req, venueSlug, store.db.venues);
      if (fixedSlug) {
        const venue = store.getVenueBySlug(fixedSlug);
        return jsonResponse({ venues: venue ? [venue] : [] });
      }
      return jsonResponse({ venues: store.listVenues({ includePasscode: false }) });
    }

    const menuSlugMatch = pathname.match(/^\/api\/menus\/([^/]+)$/);
    if (menuSlugMatch && method === 'GET') {
      const slug = decodeURIComponent(menuSlugMatch[1]);
      const store = await loadStore();
      const bundle = store.getVenueBundle(slug, { includePasscode: false, includeOrders: false });
      if (!bundle) return jsonResponse({ error: 'Menu not found' }, 404);
      return jsonResponse(bundle);
    }

    const menuOrdersMatch = pathname.match(/^\/api\/menus\/([^/]+)\/orders$/);
    if (menuOrdersMatch && method === 'POST') {
      const slug = decodeURIComponent(menuOrdersMatch[1]);
      try {
        const body = await readJsonBody(req);
        const store = await loadStore();
        const order = store.createOrder(slug, body);
        if (!order) return jsonResponse({ error: 'Menu not found' }, 404);
        await store.flush();
        return jsonResponse({ order }, 201);
      } catch (err) {
        return jsonResponse({ error: err.message }, 400);
      }
    }

    const menuOrderMatch = pathname.match(/^\/api\/menus\/([^/]+)\/orders\/([^/]+)$/);
    if (menuOrderMatch) {
      const slug = decodeURIComponent(menuOrderMatch[1]);
      const orderId = decodeURIComponent(menuOrderMatch[2]);
      if (method === 'GET') {
        const store = await loadStore();
        const order = store.getOrder(slug, orderId);
        if (!order) return jsonResponse({ error: 'Order not found' }, 404);
        return jsonResponse({ order });
      }
      if (method === 'PUT') {
        try {
          const body = await readJsonBody(req);
          const store = await loadStore();
          const order = store.editCustomerOrder(slug, orderId, body);
          if (!order) return jsonResponse({ error: 'Order not found' }, 404);
          await store.flush();
          return jsonResponse({ order });
        } catch (err) {
          return jsonResponse({ error: err.message }, 400);
        }
      }
    }

    const cancelOrderMatch = pathname.match(/^\/api\/menus\/([^/]+)\/orders\/([^/]+)\/cancel$/);
    if (cancelOrderMatch && method === 'POST') {
      const slug = decodeURIComponent(cancelOrderMatch[1]);
      const orderId = decodeURIComponent(cancelOrderMatch[2]);
      try {
        const store = await loadStore();
        const order = store.cancelCustomerOrder(slug, orderId);
        if (!order) return jsonResponse({ error: 'Order not found' }, 404);
        await store.flush();
        return jsonResponse({ order });
      } catch (err) {
        return jsonResponse({ error: err.message }, 400);
      }
    }

    // Scoped Owner / Master Venue Routes: /api/admin/venues/:slug...
    const adminVenueBase = pathname.match(/^\/api\/admin\/venues\/([^/]+)(\/.*)?$/);
    if (adminVenueBase) {
      const slug = decodeURIComponent(adminVenueBase[1]);
      const subPath = adminVenueBase[2] || '';
      const claims = getTokenClaims(req);

      if (subPath === '' && method === 'DELETE') {
        if (!claims || claims.role !== 'master') {
          return jsonResponse({ error: 'Master admin authentication required' }, 401);
        }
        const store = await loadStore();
        const deleted = store.deleteVenue(slug);
        if (!deleted) return jsonResponse({ error: 'Venue not found' }, 404);
        await store.flush();
        return jsonResponse({ ok: true });
      }

      const authorized =
        claims && (claims.role === 'master' || (claims.role === 'owner' && claims.slug === slug));
      if (!authorized) {
        return jsonResponse({ error: 'Restaurant owner authentication required' }, 401);
      }
      const isMaster = claims.role === 'master';

      if (subPath === '/dashboard' && method === 'GET') {
        const store = await loadStore();
        const bundle = store.getVenueBundle(slug, { includePasscode: isMaster, includeOrders: true });
        if (!bundle) return jsonResponse({ error: 'Venue not found' }, 404);
        return jsonResponse(bundle);
      }

      if (subPath === '' && method === 'PATCH') {
        try {
          const body = await readJsonBody(req);
          const patch = isMaster
            ? body
            : (() => {
                const { ownerPasscode: _ignore, ...rest } = body || {};
                return rest;
              })();
          const store = await loadStore();
          const venue = store.updateVenue(slug, patch);
          if (!venue) return jsonResponse({ error: 'Venue not found' }, 404);
          await store.flush();
          return jsonResponse({ venue });
        } catch (err) {
          return jsonResponse({ error: err.message }, 400);
        }
      }

      if (subPath === '/upload' && method === 'POST') {
        try {
          const body = await readJsonBody(req);
          const { ext, mimeType, buffer } = parseImageDataUrl(body?.dataUrl, {
            maxBytes: SERVERLESS_MAX_IMAGE_BYTES,
          });
          const key = `dish-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
          const arrayBuffer = buffer.buffer.slice(
            buffer.byteOffset,
            buffer.byteOffset + buffer.byteLength
          );
          await uploadStore.setBuffer(key, arrayBuffer, mimeType);
          return jsonResponse({ url: `/uploads/${key}` }, 201);
        } catch (err) {
          return jsonResponse({ error: err.message }, 400);
        }
      }

      if (subPath === '/menu' && method === 'POST') {
        try {
          const body = await readJsonBody(req);
          const store = await loadStore();
          const item = store.addMenuItem(slug, body);
          if (!item) return jsonResponse({ error: 'Venue not found' }, 404);
          await store.flush();
          return jsonResponse({ item }, 201);
        } catch (err) {
          return jsonResponse({ error: err.message }, 400);
        }
      }

      const menuItemMatch = subPath.match(/^\/menu\/([^/]+)$/);
      if (menuItemMatch) {
        const itemId = decodeURIComponent(menuItemMatch[1]);
        if (method === 'PATCH') {
          try {
            const body = await readJsonBody(req);
            const store = await loadStore();
            const item = store.updateMenuItem(slug, itemId, body);
            if (!item) return jsonResponse({ error: 'Menu item not found' }, 404);
            await store.flush();
            return jsonResponse({ item });
          } catch (err) {
            return jsonResponse({ error: err.message }, 400);
          }
        }
        if (method === 'DELETE') {
          const store = await loadStore();
          const deleted = store.deleteMenuItem(slug, itemId);
          if (!deleted) return jsonResponse({ error: 'Menu item not found' }, 404);
          await store.flush();
          return jsonResponse({ ok: true });
        }
      }

      const adminOrderMatch = subPath.match(/^\/orders\/([^/]+)$/);
      if (adminOrderMatch && method === 'PATCH') {
        const orderId = decodeURIComponent(adminOrderMatch[1]);
        try {
          const body = await readJsonBody(req);
          const store = await loadStore();
          const order = store.updateOrderStatus(slug, orderId, body?.status);
          if (!order) return jsonResponse({ error: 'Order not found' }, 404);
          await store.flush();
          return jsonResponse({ order });
        } catch (err) {
          return jsonResponse({ error: err.message }, 400);
        }
      }
    }

    return jsonResponse({ error: 'API route not found' }, 404);
  };
}

function createBlobAdapters() {
  const dataBlob = getStore({ name: 'lumiere-data', consistency: 'strong' });
  const uploadBlob = getStore({ name: 'lumiere-uploads', consistency: 'strong' });

  return {
    dataStore: {
      getJson: (key) => dataBlob.get(key, { type: 'json' }),
      setJson: (key, val) => dataBlob.setJSON(key, val),
    },
    uploadStore: {
      getBuffer: async (key) => {
        const res = await uploadBlob.getWithMetadata(key, { type: 'arrayBuffer' });
        if (!res) return null;
        return {
          data: res.data,
          contentType: res.metadata?.contentType || 'image/jpeg',
        };
      },
      setBuffer: async (key, arrayBuffer, contentType) => {
        await uploadBlob.set(key, arrayBuffer, { metadata: { contentType } });
      },
    },
  };
}

export default async function handler(req, _context) {
  const { dataStore, uploadStore } = createBlobAdapters();
  const handle = createServerlessHandler({
    dataStore,
    uploadStore,
    venueSlug: getEnv('VENUE_SLUG'),
  });
  return handle(req);
}

export const config = {
  path: ['/api/*', '/uploads/*'],
};
