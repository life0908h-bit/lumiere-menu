import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/index.js';
import { createServerlessHandler } from '../netlify/functions/api.js';

function startTestServer() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumiere-menu-test-'));
  const dbPath = path.join(tmpDir, 'db.json');
  const { app, store } = createApp({ dbPath, adminPasscode: 'secret123' });
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        store,
        close: () =>
          new Promise((done) => {
            server.close(() => {
              fs.rmSync(tmpDir, { recursive: true, force: true });
              done();
            });
          }),
      });
    });
  });
}

test('Owner panel auth, dish photo upload, Today\'s Special, required name, and 2-min edit/cancel', async () => {
  const srv = await startTestServer();
  let uploadedFilePath = null;
  try {
    // 1. Master admin login & create restaurant with owner passcode
    const loginRes = await fetch(`${srv.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'secret123' }),
    });
    assert.equal(loginRes.status, 200);
    const { token: masterToken } = await loginRes.json();

    const createVenueRes = await fetch(`${srv.baseUrl}/api/admin/venues`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': masterToken,
      },
      body: JSON.stringify({
        name: 'Amber Chai House',
        themeId: 'saffron-royal',
        layoutStyle: 'editorial',
        ownerPasscode: 'AMBER99',
        tables: ['Table 1', 'Table 2'],
      }),
    });
    assert.equal(createVenueRes.status, 201);
    const { venue } = await createVenueRes.json();

    // 2. Owner logs in to their scoped panel (rejected on other venues)
    const ownerLoginRes = await fetch(`${srv.baseUrl}/api/owner/${venue.slug}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'AMBER99' }),
    });
    assert.equal(ownerLoginRes.status, 200);
    const { token: ownerToken } = await ownerLoginRes.json();

    const crossVenueRes = await fetch(
      `${srv.baseUrl}/api/admin/venues/roast-and-crumb/dashboard`,
      { headers: { 'x-admin-token': ownerToken } }
    );
    assert.equal(crossVenueRes.status, 401);

    // 3. Owner uploads a dish photo (PNG + JPEG with charset param) and verifies HTTP 200 serving
    const samplePng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const uploadRes = await fetch(`${srv.baseUrl}/api/admin/venues/${venue.slug}/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': ownerToken,
      },
      body: JSON.stringify({ dataUrl: samplePng }),
    });
    assert.equal(uploadRes.status, 201);
    const { url: photoUrl } = await uploadRes.json();
    assert.match(photoUrl, /^\/uploads\/dish-.*\.png$/);
    const imgFetch = await fetch(`${srv.baseUrl}${photoUrl}`);
    assert.equal(imgFetch.status, 200);

    const uploadJpgRes = await fetch(`${srv.baseUrl}/api/admin/venues/${venue.slug}/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': ownerToken,
      },
      body: JSON.stringify({
        dataUrl: 'data:image/jpeg;charset=utf-8;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
      }),
    });
    assert.equal(uploadJpgRes.status, 201);
    const { url: jpgUrl } = await uploadJpgRes.json();
    assert.match(jpgUrl, /^\/uploads\/dish-.*\.jpg$/);

    // 4. Owner adds two dishes using uploaded photo
    const addDish1 = await fetch(`${srv.baseUrl}/api/admin/venues/${venue.slug}/menu`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': ownerToken,
      },
      body: JSON.stringify({
        name: 'Masala Bun Maska',
        category: 'Bakery',
        price: 140,
        image: photoUrl,
        isVeg: true,
        variants: [
          { name: 'Classic', priceDelta: 0 },
          { name: 'Double Maska', priceDelta: 40 },
        ],
        addons: [{ name: 'Extra Cheese', price: 50 }],
      }),
    });
    assert.equal(addDish1.status, 201);
    const { item: dish1 } = await addDish1.json();

    const addDish2 = await fetch(`${srv.baseUrl}/api/admin/venues/${venue.slug}/menu`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': ownerToken,
      },
      body: JSON.stringify({
        name: 'Saffron Kulhad Chai',
        category: 'Drinks',
        price: 90,
        isVeg: true,
      }),
    });
    assert.equal(addDish2.status, 201);
    const { item: dish2 } = await addDish2.json();

    // 5. Customer order requires customerName (missing name -> 400)
    const missingNameRes = await fetch(`${srv.baseUrl}/api/menus/${venue.slug}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tableLabel: 'Table 1',
        customerName: '   ',
        items: [{ menuItemId: dish1.id, quantity: 1 }],
      }),
    });
    assert.equal(missingNameRes.status, 400);

    // 6. Customer places valid order with required name (defaults to WhatsApp order + owner phone 8200820250)
    assert.equal(venue.whatsappNumber, '8200820250');
    const orderRes = await fetch(`${srv.baseUrl}/api/menus/${venue.slug}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tableLabel: 'Table 1',
        customerName: 'Dev',
        items: [
          {
            menuItemId: dish1.id,
            quantity: 2,
            variantId: dish1.variants[1].id,
            addonIds: [dish1.addons[0].id],
            instructions: 'Serve warm',
          },
        ],
      }),
    });
    assert.equal(orderRes.status, 201);
    const { order } = await orderRes.json();
    assert.equal(order.total, 460);
    assert.equal(order.paymentMethod, 'whatsapp');
    assert.ok(new Date(order.editableUntil).getTime() > Date.now());

    // 7. Customer edits products within 2-minute window
    const editRes = await fetch(`${srv.baseUrl}/api/menus/${venue.slug}/orders/${order.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Dev',
        tableLabel: 'Table 2',
        items: [
          { menuItemId: dish1.id, quantity: 1, variantId: dish1.variants[0].id, addonIds: [] },
          { menuItemId: dish2.id, quantity: 3 },
        ],
      }),
    });
    assert.equal(editRes.status, 200);
    const { order: editedOrder } = await editRes.json();
    // 140*1 + 90*3 = 410
    assert.equal(editedOrder.total, 410);
    assert.equal(editedOrder.tableLabel, 'Table 2');

    // 8. Owner Dashboard shows Today's Special = Saffron Kulhad Chai (3 sold today)
    const dashRes = await fetch(
      `${srv.baseUrl}/api/admin/venues/${venue.slug}/dashboard`,
      { headers: { 'x-admin-token': ownerToken } }
    );
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();
    assert.equal(dash.analytics.todaysSpecial.name, 'Saffron Kulhad Chai');
    assert.equal(dash.analytics.todaysSpecial.soldToday, 3);
    assert.equal(dash.analytics.todayRevenue, 410);

    // 8b. Owner manually picks dish1 ("Masala Bun Maska") as Today's Special
    const setSpecialRes = await fetch(`${srv.baseUrl}/api/admin/venues/${venue.slug}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': ownerToken,
      },
      body: JSON.stringify({ todaysSpecialItemId: dish1.id }),
    });
    assert.equal(setSpecialRes.status, 200);
    const pubMenuRes = await fetch(`${srv.baseUrl}/api/menus/${venue.slug}`);
    const pubMenu = await pubMenuRes.json();
    assert.equal(pubMenu.todaysSpecial.name, 'Masala Bun Maska');
    assert.equal(pubMenu.todaysSpecial.isManual, true);

    // 9. Customer cancels order within 2-minute window
    const cancelRes = await fetch(
      `${srv.baseUrl}/api/menus/${venue.slug}/orders/${order.id}/cancel`,
      { method: 'POST' }
    );
    assert.equal(cancelRes.status, 200);
    const { order: cancelledOrder } = await cancelRes.json();
    assert.equal(cancelledOrder.status, 'cancelled');

    // 10. Order can still be cancelled anytime without 2-minute restriction
    const order2Res = await fetch(`${srv.baseUrl}/api/menus/${venue.slug}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tableLabel: 'Table 1',
        customerName: 'Mira',
        items: [{ menuItemId: dish2.id, quantity: 1 }],
      }),
    });
    const { order: order2 } = await order2Res.json();
    const stored = srv.store.getOrder(venue.slug, order2.id);
    stored.editableUntil = new Date(Date.now() - 5000).toISOString();

    const cancelAnytimeRes = await fetch(
      `${srv.baseUrl}/api/menus/${venue.slug}/orders/${order2.id}/cancel`,
      { method: 'POST' }
    );
    assert.equal(cancelAnytimeRes.status, 200);
    const { order: cancelledAnytime } = await cancelAnytimeRes.json();
    assert.equal(cancelledAnytime.status, 'cancelled');

    // 11. Scoped Chef login & orders view strips all money/price/revenue fields and blocks cross-venue access
    const chefLoginRes = await fetch(`${srv.baseUrl}/api/chef/${venue.slug}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: venue.chefPasscode }),
    });
    assert.equal(chefLoginRes.status, 200);
    const { token: chefToken } = await chefLoginRes.json();

    const crossChefRes = await fetch(`${srv.baseUrl}/api/chef/roast-and-crumb/orders`, {
      headers: { 'x-admin-token': chefToken },
    });
    assert.equal(crossChefRes.status, 401);

    const chefOrdersRes = await fetch(`${srv.baseUrl}/api/chef/${venue.slug}/orders`, {
      headers: { 'x-admin-token': chefToken },
    });
    assert.equal(chefOrdersRes.status, 200);
    const chefBundle = await chefOrdersRes.json();
    assert.ok(chefBundle.orders.length > 0);
    const firstChefOrder = chefBundle.orders[0];
    assert.equal(firstChefOrder.total, undefined);
    assert.equal(firstChefOrder.paymentMethod, undefined);
    assert.equal(firstChefOrder.items[0].price, undefined);
    assert.equal(chefBundle.analytics, undefined);
    assert.ok(Array.isArray(chefBundle.menuItems) && chefBundle.menuItems.length > 0);
    assert.equal(chefBundle.menuItems[0].price, undefined);

    // Chef cannot cancel an order (403)
    const chefCancelRes = await fetch(
      `${srv.baseUrl}/api/chef/${venue.slug}/orders/${order.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-token': chefToken,
        },
        body: JSON.stringify({ status: 'cancelled' }),
      }
    );
    assert.equal(chefCancelRes.status, 403);

    // Chef can switch a dish to Unavailable
    const chefStockRes = await fetch(
      `${srv.baseUrl}/api/chef/${venue.slug}/menu/${dish1.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-token': chefToken,
        },
        body: JSON.stringify({ available: false }),
      }
    );
    assert.equal(chefStockRes.status, 200);
    const { item: toggledItem } = await chefStockRes.json();
    assert.equal(toggledItem.available, false);
    assert.equal(toggledItem.price, undefined);

    // 12. Today's Special works automatically on seeded venues even before new orders today
    const seededSaffronRes = await fetch(`${srv.baseUrl}/api/menus/saffron-and-stone`);
    assert.equal(seededSaffronRes.status, 200);
    const seededSaffron = await seededSaffronRes.json();
    assert.ok(seededSaffron.todaysSpecial && seededSaffron.todaysSpecial.name);

    // 13. Owner can add and remove menu categories cleanly
    const addCatRes = await fetch(`${srv.baseUrl}/api/admin/venues/${venue.slug}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': ownerToken,
      },
      body: JSON.stringify({ categories: ['Bakery', 'Drinks', 'Desserts'] }),
    });
    assert.equal(addCatRes.status, 200);
    const afterAddCat = await (await fetch(`${srv.baseUrl}/api/menus/${venue.slug}`)).json();
    assert.deepEqual(afterAddCat.venue.categories, ['Bakery', 'Drinks', 'Desserts']);

    // Removing 'Bakery' reassigns dish1 ('Masala Bun Maska') to first remaining category ('Drinks')
    const removeCatRes = await fetch(`${srv.baseUrl}/api/admin/venues/${venue.slug}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': ownerToken,
      },
      body: JSON.stringify({ categories: ['Drinks', 'Desserts'] }),
    });
    assert.equal(removeCatRes.status, 200);
    const afterRemoveCat = await (await fetch(`${srv.baseUrl}/api/menus/${venue.slug}`)).json();
    assert.deepEqual(afterRemoveCat.venue.categories, ['Drinks', 'Desserts']);
    const movedDish = afterRemoveCat.menuItems.find((m) => m.id === dish1.id);
    assert.equal(movedDish.category, 'Drinks');
  } finally {
    if (uploadedFilePath && fs.existsSync(uploadedFilePath)) {
      fs.unlinkSync(uploadedFilePath);
    }
    await srv.close();
  }
});

test('Netlify serverless handler supports stateless tokens, Blob photo upload/serve, manual Today\'s Special, and VENUE_SLUG isolation', async () => {
  const jsonDb = new Map();
  const uploads = new Map();
  const dataStore = {
    getJson: async (key) => jsonDb.get(key) ?? null,
    setJson: async (key, val) => {
      jsonDb.set(key, JSON.parse(JSON.stringify(val)));
    },
  };
  const uploadStore = {
    getBuffer: async (key) => uploads.get(key) ?? null,
    setBuffer: async (key, data, contentType) => {
      uploads.set(key, { data, contentType });
    },
  };

  // Cold-start instance #1 (single-venue configured)
  const handlerA = createServerlessHandler({
    dataStore,
    uploadStore,
    adminPasscode: 'netlify-secret',
    venueSlug: 'saffron-and-stone',
  });

  const cfgRes = await handlerA(new Request('https://saffron.netlify.app/api/config'));
  assert.equal(cfgRes.status, 200);
  const cfg = await cfgRes.json();
  assert.equal(cfg.venueSlug, 'saffron-and-stone');
  assert.equal(cfg.mode, 'single-venue');
  assert.equal(cfg.realtime, 'polling');

  const menusRes = await handlerA(new Request('https://saffron.netlify.app/api/menus'));
  const { venues } = await menusRes.json();
  assert.equal(venues.length, 1);
  assert.equal(venues[0].slug, 'saffron-and-stone');

  // Owner logs in on instance #1
  const ownerLogin = await handlerA(
    new Request('https://saffron.netlify.app/api/owner/saffron-and-stone/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'SAFFRON2026' }),
    })
  );
  assert.equal(ownerLogin.status, 200);
  const { token: ownerToken } = await ownerLogin.json();

  // Separate cold-start instance #2 verifies stateless HMAC token without shared RAM
  const handlerB = createServerlessHandler({
    dataStore,
    uploadStore,
    adminPasscode: 'netlify-secret',
    venueSlug: 'saffron-and-stone',
  });

  const samplePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const uploadRes = await handlerB(
    new Request('https://saffron.netlify.app/api/admin/venues/saffron-and-stone/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': ownerToken,
      },
      body: JSON.stringify({ dataUrl: samplePng }),
    })
  );
  assert.equal(uploadRes.status, 201);
  const { url: photoUrl } = await uploadRes.json();
  assert.match(photoUrl, /^\/uploads\/dish-.*\.png$/);

  const blobFetch = await handlerB(new Request(`https://saffron.netlify.app${photoUrl}`));
  assert.equal(blobFetch.status, 200);
  assert.equal(blobFetch.headers.get('content-type'), 'image/png');
  assert.ok((await blobFetch.arrayBuffer()).byteLength > 0);

  // Add dish using uploaded Blob photo and pick it as manual Today's Special
  const addItemRes = await handlerB(
    new Request('https://saffron.netlify.app/api/admin/venues/saffron-and-stone/menu', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': ownerToken,
      },
      body: JSON.stringify({
        name: 'Truffle Dal Bukhara',
        category: 'Mains',
        price: 540,
        image: photoUrl,
        isVeg: true,
      }),
    })
  );
  assert.equal(addItemRes.status, 201);
  const { item } = await addItemRes.json();

  const patchSpecialRes = await handlerB(
    new Request('https://saffron.netlify.app/api/admin/venues/saffron-and-stone', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': ownerToken,
      },
      body: JSON.stringify({ todaysSpecialItemId: item.id }),
    })
  );
  assert.equal(patchSpecialRes.status, 200);

  const menuCheck = await handlerB(new Request('https://saffron.netlify.app/api/menus/saffron-and-stone'));
  const menuBody = await menuCheck.json();
  assert.equal(menuBody.todaysSpecial.name, 'Truffle Dal Bukhara');
  assert.equal(menuBody.todaysSpecial.isManual, true);
});
