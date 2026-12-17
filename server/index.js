import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.js';
import { sanitizeChefOrder } from './store-core.js';
import { createAuthHelpers } from './auth.js';
import { parseImageDataUrl } from './media.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

export function createApp({ dbPath, adminPasscode, venueSlug } = {}) {
  const resolvedDbPath =
    dbPath || process.env.DB_PATH || path.join(__dirname, 'data', 'db.json');
  const masterPasscode = String(adminPasscode || process.env.ADMIN_PASSCODE || 'lumiere2026');
  const cliVenueArg = process.argv.find((a) => a.startsWith('--venue='));
  const fixedVenueSlug =
    venueSlug ||
    process.env.VENUE_SLUG ||
    (cliVenueArg ? cliVenueArg.slice('--venue='.length) : '') ||
    '';
  const store = new Store(resolvedDbPath);
  const auth = createAuthHelpers(masterPasscode, process.env.TOKEN_SECRET || '');
  const app = express();

  // Map<slug, Set<res>> for live SSE updates to Owner Panel & Customer Menus
  const sseClients = new Map();

  function broadcast(slug, event, data) {
    const clients = sseClients.get(slug);
    if (!clients || clients.size === 0) return;
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) {
      res.write(payload);
    }
  }

  app.use(cors());
  app.use(express.json({ limit: '15mb' }));

  function requireMasterAdmin(req, res, next) {
    const token = String(req.headers['x-admin-token'] || '');
    const claims = auth.verifyToken(token);
    if (!claims || claims.role !== 'master') {
      return res.status(401).json({ error: 'Master admin authentication required' });
    }
    next();
  }

  function requireVenueAdminOrOwner(req, res, next) {
    const token = String(req.headers['x-admin-token'] || '');
    const slug = req.params.slug;
    const claims = auth.verifyToken(token);
    if (claims && (claims.role === 'master' || (claims.role === 'owner' && claims.slug === slug))) {
      req.authClaims = claims;
      return next();
    }
    return res.status(401).json({ error: 'Restaurant owner authentication required' });
  }

  function requireChefOrOwner(req, res, next) {
    const token = String(req.headers['x-admin-token'] || '');
    const slug = req.params.slug;
    const claims = auth.verifyToken(token);
    if (
      claims &&
      (claims.role === 'master' ||
        ((claims.role === 'owner' || claims.role === 'chef') && claims.slug === slug))
    ) {
      req.authClaims = claims;
      return next();
    }
    return res.status(401).json({ error: 'Chef kitchen authentication required' });
  }

  const uploadsDir = path.join(path.dirname(resolvedDbPath), 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  app.use('/uploads', express.static(uploadsDir));

  function handleImageUpload(dataUrl) {
    const { ext, buffer } = parseImageDataUrl(dataUrl);
    const filename = `dish-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(uploadsDir, filename), buffer);
    return `/uploads/${filename}`;
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      venueSlug: fixedVenueSlug || null,
      timestamp: new Date().toISOString(),
    });
  });

  const chefMode =
    process.env.CHEF_MODE === 'true' || process.argv.includes('--chef');

  app.get('/api/config', (_req, res) => {
    res.json({
      venueSlug: fixedVenueSlug || null,
      mode: fixedVenueSlug ? 'single-venue' : 'studio',
      chefMode,
      realtime: 'sse',
    });
  });

  // Public Customer Menu Routes (Zero admin exposure)
  app.get('/api/menus', (_req, res) => {
    if (fixedVenueSlug) {
      const venue = store.getVenueBySlug(fixedVenueSlug);
      return res.json({ venues: venue ? [venue] : [] });
    }
    res.json({ venues: store.listVenues({ includePasscode: false }) });
  });

  app.get('/api/menus/:slug', (req, res) => {
    const bundle = store.getVenueBundle(req.params.slug, {
      includePasscode: false,
      includeOrders: false,
    });
    if (!bundle) return res.status(404).json({ error: 'Menu not found' });
    res.json(bundle);
  });

  app.get('/api/menus/:slug/orders/:orderId', (req, res) => {
    const order = store.getOrder(req.params.slug, req.params.orderId);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    res.json({ order });
  });

  app.post('/api/menus/:slug/orders', (req, res) => {
    try {
      const order = store.createOrder(req.params.slug, req.body);
      if (!order) return res.status(404).json({ error: 'Menu not found' });
      const bundle = store.getVenueBundle(req.params.slug, { includeOrders: true });
      broadcast(req.params.slug, 'orders:changed', {
        order,
        analytics: bundle.analytics,
      });
      res.status(201).json({ order });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/menus/:slug/orders/:orderId', (req, res) => {
    try {
      const order = store.editCustomerOrder(req.params.slug, req.params.orderId, req.body);
      if (!order) return res.status(404).json({ error: 'Order not found' });
      const bundle = store.getVenueBundle(req.params.slug, { includeOrders: true });
      broadcast(req.params.slug, 'orders:changed', {
        order,
        analytics: bundle.analytics,
      });
      res.json({ order });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/menus/:slug/orders/:orderId/cancel', (req, res) => {
    try {
      const order = store.cancelCustomerOrder(req.params.slug, req.params.orderId);
      if (!order) return res.status(404).json({ error: 'Order not found' });
      const bundle = store.getVenueBundle(req.params.slug, { includeOrders: true });
      broadcast(req.params.slug, 'orders:changed', {
        order,
        analytics: bundle.analytics,
      });
      res.json({ order });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Live SSE Stream per restaurant
  app.get('/api/menus/:slug/events', (req, res) => {
    const venue = store.getVenueBySlug(req.params.slug);
    if (!venue) return res.status(404).json({ error: 'Venue not found' });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    if (!sseClients.has(venue.slug)) sseClients.set(venue.slug, new Set());
    const set = sseClients.get(venue.slug);
    set.add(res);
    res.write(`event: connected\ndata: ${JSON.stringify({ slug: venue.slug })}\n\n`);

    const hb = setInterval(() => res.write(': heartbeat\n\n'), 25000);
    req.on('close', () => {
      clearInterval(hb);
      set.delete(res);
    });
  });

  // Master Admin Auth + Restaurant Creation
  app.post('/api/admin/login', (req, res) => {
    const input = String(req.body?.passcode || '');
    if (input !== masterPasscode) {
      return res.status(403).json({ error: 'Incorrect master admin passcode' });
    }
    const token = auth.issueMasterToken();
    res.json({ token, role: 'master' });
  });

  app.get('/api/admin/venues', requireMasterAdmin, (_req, res) => {
    res.json({ venues: store.listVenues({ includePasscode: true }) });
  });

  app.post('/api/admin/venues', requireMasterAdmin, (req, res) => {
    try {
      const venue = store.createVenue(req.body);
      res.status(201).json({ venue });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Restaurant Owner Login (scoped only to their own restaurant!)
  app.post('/api/owner/:slug/login', (req, res) => {
    const venue = store.getVenueBySlug(req.params.slug);
    if (!venue) return res.status(404).json({ error: 'Restaurant not found' });
    const input = String(req.body?.passcode || '').trim();
    if (!store.verifyOwnerPasscode(req.params.slug, input)) {
      return res.status(403).json({ error: 'Incorrect restaurant owner passcode' });
    }
    const token = auth.issueOwnerToken(venue.slug);
    res.json({ token, role: 'owner', slug: venue.slug });
  });

  // Chef Kitchen Login & Money-Free Orders Routes (scoped only to their own restaurant!)
  app.post('/api/chef/:slug/login', (req, res) => {
    const venue = store.getVenueBySlug(req.params.slug);
    if (!venue) return res.status(404).json({ error: 'Restaurant not found' });
    const input = String(req.body?.passcode || '').trim();
    if (!store.verifyChefPasscode(req.params.slug, input)) {
      return res.status(403).json({ error: 'Incorrect chef passcode' });
    }
    const token = auth.issueChefToken(venue.slug);
    res.json({ token, role: 'chef', slug: venue.slug });
  });

  app.get('/api/chef/:slug/orders', requireChefOrOwner, (req, res) => {
    const bundle = store.getChefOrdersBundle(req.params.slug);
    if (!bundle) return res.status(404).json({ error: 'Restaurant not found' });
    res.json(bundle);
  });

  app.patch('/api/chef/:slug/orders/:orderId', requireChefOrOwner, (req, res) => {
    try {
      if (req.authClaims?.role === 'chef' && req.body?.status === 'cancelled') {
        return res.status(403).json({ error: 'Chefs cannot cancel orders' });
      }
      const order = store.updateOrderStatus(
        req.params.slug,
        req.params.orderId,
        req.body?.status
      );
      if (!order) return res.status(404).json({ error: 'Order not found' });
      const bundle = store.getVenueBundle(req.params.slug, { includeOrders: true });
      broadcast(req.params.slug, 'orders:changed', {
        order,
        analytics: bundle.analytics,
      });
      res.json({ order: sanitizeChefOrder(order) });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.patch('/api/chef/:slug/menu/:itemId', requireChefOrOwner, (req, res) => {
    try {
      const item = store.updateMenuItem(req.params.slug, req.params.itemId, {
        available: Boolean(req.body?.available),
      });
      if (!item) return res.status(404).json({ error: 'Menu item not found' });
      broadcast(req.params.slug, 'menu:changed', { item });
      res.json({
        item: {
          id: item.id,
          name: item.name,
          category: item.category,
          available: item.available !== false,
        },
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Shared Scoped Owner/Admin Venue Endpoints
  app.get('/api/admin/venues/:slug/dashboard', requireVenueAdminOrOwner, (req, res) => {
    const isMaster = req.authClaims?.role === 'master';
    const bundle = store.getVenueBundle(req.params.slug, {
      includePasscode: isMaster,
      includeOrders: true,
    });
    if (!bundle) return res.status(404).json({ error: 'Venue not found' });
    res.json(bundle);
  });

  app.patch('/api/admin/venues/:slug', requireVenueAdminOrOwner, (req, res) => {
    try {
      const isMaster = req.authClaims?.role === 'master';
      const patch = isMaster
        ? req.body
        : (() => {
            const { ownerPasscode: _ignore, ...rest } = req.body || {};
            return rest;
          })();
      const venue = store.updateVenue(req.params.slug, patch);
      if (!venue) return res.status(404).json({ error: 'Venue not found' });
      broadcast(venue.slug, 'menu:changed', { slug: venue.slug });
      res.json({ venue });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/admin/venues/:slug', requireMasterAdmin, (req, res) => {
    const deleted = store.deleteVenue(req.params.slug);
    if (!deleted) return res.status(404).json({ error: 'Venue not found' });
    res.json({ ok: true });
  });

  app.post('/api/admin/venues/:slug/upload', requireVenueAdminOrOwner, (req, res) => {
    try {
      const url = handleImageUpload(req.body?.dataUrl);
      res.status(201).json({ url });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/admin/venues/:slug/menu', requireVenueAdminOrOwner, (req, res) => {
    try {
      const item = store.addMenuItem(req.params.slug, req.body);
      if (!item) return res.status(404).json({ error: 'Venue not found' });
      broadcast(req.params.slug, 'menu:changed', { item });
      res.status(201).json({ item });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.patch('/api/admin/venues/:slug/menu/:itemId', requireVenueAdminOrOwner, (req, res) => {
    try {
      const item = store.updateMenuItem(req.params.slug, req.params.itemId, req.body);
      if (!item) return res.status(404).json({ error: 'Menu item not found' });
      broadcast(req.params.slug, 'menu:changed', { item });
      res.json({ item });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/admin/venues/:slug/menu/:itemId', requireVenueAdminOrOwner, (req, res) => {
    const deleted = store.deleteMenuItem(req.params.slug, req.params.itemId);
    if (!deleted) return res.status(404).json({ error: 'Menu item not found' });
    broadcast(req.params.slug, 'menu:changed', { itemId: req.params.itemId });
    res.json({ ok: true });
  });

  app.patch('/api/admin/venues/:slug/orders/:orderId', requireVenueAdminOrOwner, (req, res) => {
    try {
      const order = store.updateOrderStatus(
        req.params.slug,
        req.params.orderId,
        req.body?.status
      );
      if (!order) return res.status(404).json({ error: 'Order not found' });
      const bundle = store.getVenueBundle(req.params.slug, { includeOrders: true });
      broadcast(req.params.slug, 'orders:changed', {
        order,
        analytics: bundle.analytics,
      });
      res.json({ order });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Static files & SPA fallback
  const publicDir = path.join(ROOT_DIR, 'public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
  }

  const distDir = path.join(ROOT_DIR, 'dist');
  const isProd = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');
  if (isProd && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'Not found' });
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return { app, store };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 4000;
  const { app } = createApp();
  app.listen(port, () => {
    console.log(`Lumière Menu API listening on http://localhost:${port}`);
  });
}
