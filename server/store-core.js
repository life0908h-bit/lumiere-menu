import crypto from 'node:crypto';
import { INITIAL_DB } from './seed.js';

export const VALID_THEME_IDS = [
  'zomato-crimson',
  'lumiere-gold',
  'terracotta-warm',
  'saffron-royal',
  'emerald-botanical',
  'midnight-bistro',
  'berry-velvet',
  'ocean-coastal',
];

export const VALID_LAYOUT_STYLES = ['zomato', 'editorial', 'grid'];
export const VALID_FONT_STYLES = ['modern', 'luxury', 'rounded'];
export const VALID_RADIUS_STYLES = ['soft', 'pill', 'sharp'];
export const VALID_ORDER_STATUSES = ['confirmed', 'preparing', 'ready', 'served', 'cancelled'];
export const VALID_PAYMENT_METHODS = ['whatsapp', 'qr_at_restro', 'counter'];
export const DEFAULT_WHATSAPP_NUMBER = '8200820250';
export const EDIT_WINDOW_MS = 2 * 60 * 1000; // 2 minutes

export function cloneDb(obj = INITIAL_DB) {
  return JSON.parse(JSON.stringify(obj));
}

function generateOwnerPasscode(name) {
  const prefix =
    String(name || 'RESTRO')
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 5) || 'OWNER';
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}${suffix}`;
}

export function slugify(text) {
  return (
    String(text || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'venue'
  );
}

function normalizeVariants(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((v, idx) => {
      const name = String(v?.name || '').trim();
      const priceDelta = Number(v?.priceDelta);
      if (!name) return null;
      return {
        id: String(v?.id || `var-${idx}-${crypto.randomUUID().slice(0, 4)}`),
        name,
        priceDelta:
          Number.isFinite(priceDelta) && priceDelta >= 0
            ? Math.round(priceDelta * 100) / 100
            : 0,
      };
    })
    .filter(Boolean);
}

function normalizeAddons(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((a, idx) => {
      const name = String(a?.name || '').trim();
      const price = Number(a?.price);
      if (!name) return null;
      return {
        id: String(a?.id || `add-${idx}-${crypto.randomUUID().slice(0, 4)}`),
        name,
        price: Number.isFinite(price) && price >= 0 ? Math.round(price * 100) / 100 : 0,
      };
    })
    .filter(Boolean);
}

function isSameLocalDay(isoDate, referenceDate = new Date()) {
  const d = new Date(isoDate);
  return (
    d.getFullYear() === referenceDate.getFullYear() &&
    d.getMonth() === referenceDate.getMonth() &&
    d.getDate() === referenceDate.getDate()
  );
}

export function sanitizePublicVenue(venue) {
  const { ownerPasscode: _hidden, chefPasscode: _hiddenChef, ...publicFields } = venue;
  return {
    ...publicFields,
    whatsappNumber: String(publicFields.whatsappNumber || DEFAULT_WHATSAPP_NUMBER).trim(),
  };
}

export function sanitizeChefOrder(order) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    tableLabel: order.tableLabel,
    customerName: order.customerName,
    orderNote: order.orderNote || '',
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    cancelledAt: order.cancelledAt || undefined,
    items: (order.items || []).map((line) => ({
      menuItemId: line.menuItemId,
      name: line.name,
      quantity: line.quantity,
      variantName: line.variantName || '',
      addons: (line.addons || []).map((a) => ({ id: a.id, name: a.name })),
      instructions: line.instructions || '',
    })),
  };
}

/**
 * Pure domain store shared between Express (local JSON) and Netlify Functions (Netlify Blobs).
 * Accepts an initial database snapshot and a persistence callback (`onSave`).
 */
export class StoreCore {
  constructor(initialDb, onSave = null) {
    const valid =
      initialDb && Array.isArray(initialDb.venues) && Array.isArray(initialDb.menuItems);
    this.db = valid ? initialDb : cloneDb(INITIAL_DB);
    if (!Array.isArray(this.db.orders)) this.db.orders = [];
    this.onSave = typeof onSave === 'function' ? onSave : null;
    this.dirty = !valid;
    this.pendingSave = null;
  }

  #persist() {
    this.dirty = true;
    if (!this.onSave) return;
    const maybePromise = this.onSave(this.db);
    if (maybePromise && typeof maybePromise.then === 'function') {
      this.pendingSave = maybePromise;
    }
  }

  async flush() {
    if (this.pendingSave) {
      await this.pendingSave;
      this.pendingSave = null;
      this.dirty = false;
      return;
    }
    if (this.dirty && this.onSave) {
      await this.onSave(this.db);
      this.dirty = false;
    }
  }

  #computeVenueAnalytics(venue) {
    const menuItems = this.db.menuItems.filter((m) => m.venueId === venue.id);
    const allOrders = this.db.orders.filter((o) => o.venueId === venue.id);
    const activeOrders = allOrders.filter((o) => o.status !== 'cancelled');
    const todayOrders = activeOrders.filter((o) => isSameLocalDay(o.createdAt));

    const dishStatsMap = new Map();
    for (const item of menuItems) {
      dishStatsMap.set(item.id, {
        menuItemId: item.id,
        name: item.name,
        category: item.category,
        image: item.image,
        price: item.price,
        available: item.available,
        soldToday: 0,
        revenueToday: 0,
        totalSold: 0,
        totalRevenue: 0,
      });
    }

    for (const order of activeOrders) {
      const isToday = isSameLocalDay(order.createdAt);
      for (const line of order.items || []) {
        const existing = dishStatsMap.get(line.menuItemId) || {
          menuItemId: line.menuItemId,
          name: line.name,
          category: 'Menu',
          image: '/images/bistro-dish.jpg',
          price: line.price,
          available: true,
          soldToday: 0,
          revenueToday: 0,
          totalSold: 0,
          totalRevenue: 0,
        };
        const lineRevenue = (Number(line.price) || 0) * (Number(line.quantity) || 1);
        existing.totalSold += Number(line.quantity) || 1;
        existing.totalRevenue = Math.round((existing.totalRevenue + lineRevenue) * 100) / 100;
        if (isToday) {
          existing.soldToday += Number(line.quantity) || 1;
          existing.revenueToday = Math.round((existing.revenueToday + lineRevenue) * 100) / 100;
        }
        dishStatsMap.set(line.menuItemId, existing);
      }
    }

    const dishStats = Array.from(dishStatsMap.values()).sort(
      (a, b) => b.soldToday - a.soldToday || b.totalSold - a.totalSold
    );

    const topToday = dishStats.find((d) => d.soldToday > 0) || null;
    const topOverall = dishStats.find((d) => d.totalSold > 0) || null;
    const featuredDish =
      menuItems.find((m) => m.available && m.popular) ||
      menuItems.find((m) => m.available) ||
      null;
    const featuredStats = featuredDish
      ? dishStats.find((d) => d.menuItemId === featuredDish.id) || null
      : null;

    const manualDish = venue.todaysSpecialItemId
      ? dishStats.find((d) => d.menuItemId === venue.todaysSpecialItemId) || null
      : null;
    const autoDish = topToday || topOverall || featuredStats || null;
    const todaysSpecial = manualDish
      ? { ...manualDish, isManual: true }
      : autoDish
        ? { ...autoDish, isManual: false }
        : null;

    const todayRevenue =
      Math.round(todayOrders.reduce((s, o) => s + (Number(o.total) || 0), 0) * 100) / 100;

    return {
      todaysSpecial,
      todaysSpecialItemId: venue.todaysSpecialItemId || '',
      todayOrdersCount: todayOrders.length,
      todayRevenue,
      totalOrdersCount: allOrders.length,
      cancelledTodayCount: allOrders.filter(
        (o) => o.status === 'cancelled' && isSameLocalDay(o.createdAt)
      ).length,
      dishStats,
    };
  }

  listVenues({ includePasscode = false } = {}) {
    return this.db.venues.map((v) => {
      const base = includePasscode ? v : sanitizePublicVenue(v);
      const analytics = this.#computeVenueAnalytics(v);
      return {
        ...base,
        menuCount: this.db.menuItems.filter((m) => m.venueId === v.id).length,
        todaysSpecial: analytics.todaysSpecial,
        todayOrdersCount: analytics.todayOrdersCount,
        todayRevenue: analytics.todayRevenue,
      };
    });
  }

  getVenueBySlug(slug) {
    return this.db.venues.find((v) => v.slug === slug) || null;
  }

  verifyOwnerPasscode(slug, passcode) {
    const venue = this.getVenueBySlug(slug);
    if (!venue) return false;
    return String(passcode || '').trim() === String(venue.ownerPasscode || '');
  }

  verifyChefPasscode(slug, passcode) {
    const venue = this.getVenueBySlug(slug);
    if (!venue) return false;
    const input = String(passcode || '').trim();
    if (!input) return false;
    return (
      input === String(venue.chefPasscode || '') ||
      input === String(venue.ownerPasscode || '')
    );
  }

  getChefOrdersBundle(slug) {
    const venue = this.getVenueBySlug(slug);
    if (!venue) return null;
    const orders = this.db.orders
      .filter((o) => o.venueId === venue.id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map(sanitizeChefOrder);
    const menuItems = this.db.menuItems
      .filter((m) => m.venueId === venue.id)
      .map((m) => ({
        id: m.id,
        name: m.name,
        category: m.category,
        available: m.available !== false,
      }));
    return {
      venue: {
        id: venue.id,
        slug: venue.slug,
        name: venue.name,
        emoji: venue.emoji,
        type: venue.type,
      },
      orders,
      menuItems,
    };
  }

  getVenueBundle(slug, { includePasscode = false, includeOrders = false } = {}) {
    const venue = this.getVenueBySlug(slug);
    if (!venue) return null;
    const menuItems = this.db.menuItems.filter((m) => m.venueId === venue.id);
    const analytics = this.#computeVenueAnalytics(venue);
    const baseVenue = includePasscode
      ? venue
      : sanitizePublicVenue(venue);
    const derivedCategories = Array.isArray(venue.categories)
      ? venue.categories
      : [...new Set(menuItems.map((m) => m.category).filter(Boolean))];
    const result = {
      venue: { ...baseVenue, categories: derivedCategories },
      menuItems,
      todaysSpecial: analytics.todaysSpecial,
    };
    if (includeOrders) {
      result.analytics = analytics;
      result.orders = this.db.orders
        .filter((o) => o.venueId === venue.id)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
    return result;
  }

  createVenue(payload) {
    const name = String(payload?.name || '').trim();
    if (!name) throw new Error('Restaurant / Café name is required');

    const baseSlug = slugify(payload?.slug || name);
    let slug = baseSlug;
    let suffix = 2;
    while (this.db.venues.some((v) => v.slug === slug)) {
      slug = `${baseSlug}-${suffix++}`;
    }

    const tables = Array.isArray(payload?.tables)
      ? payload.tables.map((t) => String(t).trim()).filter(Boolean)
      : ['Table 1', 'Table 2', 'Table 3', 'Table 4', 'Counter'];

    const ownerPasscode =
      String(payload?.ownerPasscode || '').trim() || generateOwnerPasscode(name);
    const chefPasscode =
      String(payload?.chefPasscode || '').trim() || `CHEF${ownerPasscode.slice(0, 5)}`;

    const venue = {
      id: `v-${crypto.randomUUID().slice(0, 8)}`,
      slug,
      name,
      type: String(payload?.type || 'restaurant').trim(),
      emoji: String(payload?.emoji || '🍽️').trim() || '🍽️',
      tagline: String(payload?.tagline || '').trim() || 'Crafted fresh to order',
      address: String(payload?.address || '').trim(),
      coverImage: String(payload?.coverImage || '/images/bistro-dish.jpg').trim(),
      rating: Math.max(1, Math.min(5, Number(payload?.rating) || 4.8)),
      prepEstimate: String(payload?.prepEstimate || '12–18 mins').trim(),
      themeId: VALID_THEME_IDS.includes(payload?.themeId) ? payload.themeId : 'zomato-crimson',
      accentColor: /^#[0-9a-fA-F]{6}$/.test(String(payload?.accentColor || ''))
        ? payload.accentColor
        : '#E23744',
      layoutStyle: VALID_LAYOUT_STYLES.includes(payload?.layoutStyle)
        ? payload.layoutStyle
        : 'zomato',
      fontStyle: VALID_FONT_STYLES.includes(payload?.fontStyle) ? payload.fontStyle : 'modern',
      radiusStyle: VALID_RADIUS_STYLES.includes(payload?.radiusStyle)
        ? payload.radiusStyle
        : 'soft',
      todaysSpecialItemId: String(payload?.todaysSpecialItemId || '').trim(),
      whatsappNumber:
        String(payload?.whatsappNumber || '').replace(/[^0-9+]/g, '').slice(0, 20) ||
        DEFAULT_WHATSAPP_NUMBER,
      tables: tables.length ? tables : ['Counter'],
      ownerPasscode,
      chefPasscode,
      nextOrderNumber: 101,
      createdAt: new Date().toISOString(),
    };

    this.db.venues.push(venue);
    this.#persist();
    return venue;
  }

  updateVenue(slug, patch) {
    const venue = this.getVenueBySlug(slug);
    if (!venue) return null;

    if (patch.name !== undefined) {
      const name = String(patch.name).trim();
      if (!name) throw new Error('Venue name cannot be empty');
      venue.name = name;
    }
    if (patch.type !== undefined) venue.type = String(patch.type).trim() || venue.type;
    if (patch.emoji !== undefined) venue.emoji = String(patch.emoji).trim() || venue.emoji;
    if (patch.tagline !== undefined) venue.tagline = String(patch.tagline).trim();
    if (patch.address !== undefined) venue.address = String(patch.address).trim();
    if (patch.coverImage !== undefined) venue.coverImage = String(patch.coverImage).trim();
    if (patch.prepEstimate !== undefined) venue.prepEstimate = String(patch.prepEstimate).trim();
    if (patch.rating !== undefined) {
      const r = Number(patch.rating);
      if (Number.isFinite(r)) venue.rating = Math.max(1, Math.min(5, Math.round(r * 10) / 10));
    }
    if (patch.themeId !== undefined && VALID_THEME_IDS.includes(patch.themeId)) {
      venue.themeId = patch.themeId;
    }
    if (patch.accentColor !== undefined && /^#[0-9a-fA-F]{6}$/.test(String(patch.accentColor))) {
      venue.accentColor = patch.accentColor;
    }
    if (patch.layoutStyle !== undefined && VALID_LAYOUT_STYLES.includes(patch.layoutStyle)) {
      venue.layoutStyle = patch.layoutStyle;
    }
    if (patch.fontStyle !== undefined && VALID_FONT_STYLES.includes(patch.fontStyle)) {
      venue.fontStyle = patch.fontStyle;
    }
    if (patch.radiusStyle !== undefined && VALID_RADIUS_STYLES.includes(patch.radiusStyle)) {
      venue.radiusStyle = patch.radiusStyle;
    }
    if (patch.todaysSpecialItemId !== undefined) {
      const nextSpecialId = String(patch.todaysSpecialItemId || '').trim();
      if (!nextSpecialId) {
        venue.todaysSpecialItemId = '';
      } else {
        const exists = this.db.menuItems.some(
          (m) => m.id === nextSpecialId && m.venueId === venue.id
        );
        if (!exists) throw new Error("Selected Today's Special dish not found");
        venue.todaysSpecialItemId = nextSpecialId;
      }
    }
    if (patch.ownerPasscode !== undefined) {
      const code = String(patch.ownerPasscode).trim();
      if (code.length >= 4) venue.ownerPasscode = code;
    }
    if (patch.chefPasscode !== undefined) {
      const chefCode = String(patch.chefPasscode).trim();
      if (chefCode.length >= 4) venue.chefPasscode = chefCode;
    }
    if (patch.whatsappNumber !== undefined) {
      const cleanWa = String(patch.whatsappNumber || '').replace(/[^0-9+]/g, '').slice(0, 20);
      venue.whatsappNumber = cleanWa || DEFAULT_WHATSAPP_NUMBER;
    }
    if (Array.isArray(patch.tables)) {
      const cleanTables = patch.tables.map((t) => String(t).trim()).filter(Boolean);
      if (cleanTables.length) venue.tables = cleanTables;
    }
    if (Array.isArray(patch.categories)) {
      const cleanCategories = [
        ...new Set(patch.categories.map((c) => String(c).trim()).filter(Boolean)),
      ];
      venue.categories = cleanCategories;
      const fallbackCategory = cleanCategories[0] || 'Menu';
      for (const item of this.db.menuItems) {
        if (item.venueId === venue.id && !cleanCategories.includes(item.category)) {
          item.category = fallbackCategory;
        }
      }
    }

    this.#persist();
    return venue;
  }

  deleteVenue(slug) {
    const idx = this.db.venues.findIndex((v) => v.slug === slug);
    if (idx === -1) return false;
    const [removed] = this.db.venues.splice(idx, 1);
    this.db.menuItems = this.db.menuItems.filter((m) => m.venueId !== removed.id);
    this.db.orders = this.db.orders.filter((o) => o.venueId !== removed.id);
    this.#persist();
    return true;
  }

  addMenuItem(slug, payload) {
    const venue = this.getVenueBySlug(slug);
    if (!venue) return null;

    const name = String(payload?.name || '').trim();
    if (!name) throw new Error('Dish name is required');
    const price = Number(payload?.price);
    if (!Number.isFinite(price) || price < 0) throw new Error('Valid INR price is required');

    const dietary = Array.isArray(payload?.dietary)
      ? payload.dietary.map((d) => String(d).trim()).filter(Boolean)
      : [];
    const isVeg =
      payload?.isVeg !== undefined
        ? Boolean(payload.isVeg)
        : dietary.includes('veg') || dietary.includes('vegan');

    const item = {
      id: `m-${crypto.randomUUID().slice(0, 8)}`,
      venueId: venue.id,
      name,
      category: String(payload?.category || 'Chef Specials').trim() || 'Chef Specials',
      price: Math.round(price * 100) / 100,
      description: String(payload?.description || '').trim(),
      image: String(payload?.image || '').trim(),
      dietary,
      isVeg,
      prepMinutes: Math.max(1, Math.min(120, Number(payload?.prepMinutes) || 10)),
      available: payload?.available !== false,
      popular: Boolean(payload?.popular),
      variants: normalizeVariants(payload?.variants),
      addons: normalizeAddons(payload?.addons),
    };

    this.db.menuItems.push(item);
    if (Array.isArray(venue.categories) && !venue.categories.includes(item.category)) {
      venue.categories.push(item.category);
    }
    this.#persist();
    return item;
  }

  updateMenuItem(slug, itemId, patch) {
    const venue = this.getVenueBySlug(slug);
    if (!venue) return null;
    const item = this.db.menuItems.find((m) => m.id === itemId && m.venueId === venue.id);
    if (!item) return null;

    if (patch.name !== undefined) {
      const name = String(patch.name).trim();
      if (!name) throw new Error('Dish name cannot be empty');
      item.name = name;
    }
    if (patch.category !== undefined) {
      item.category = String(patch.category).trim() || item.category;
      if (Array.isArray(venue.categories) && !venue.categories.includes(item.category)) {
        venue.categories.push(item.category);
      }
    }
    if (patch.price !== undefined) {
      const price = Number(patch.price);
      if (!Number.isFinite(price) || price < 0) throw new Error('Invalid INR price');
      item.price = Math.round(price * 100) / 100;
    }
    if (patch.description !== undefined) item.description = String(patch.description).trim();
    if (patch.image !== undefined) item.image = String(patch.image).trim();
    if (Array.isArray(patch.dietary)) {
      item.dietary = patch.dietary.map((d) => String(d).trim()).filter(Boolean);
    }
    if (patch.isVeg !== undefined) item.isVeg = Boolean(patch.isVeg);
    if (patch.prepMinutes !== undefined) {
      item.prepMinutes = Math.max(1, Math.min(120, Number(patch.prepMinutes) || item.prepMinutes));
    }
    if (patch.available !== undefined) item.available = Boolean(patch.available);
    if (patch.popular !== undefined) item.popular = Boolean(patch.popular);
    if (Array.isArray(patch.variants)) item.variants = normalizeVariants(patch.variants);
    if (Array.isArray(patch.addons)) item.addons = normalizeAddons(patch.addons);

    this.#persist();
    return item;
  }

  deleteMenuItem(slug, itemId) {
    const venue = this.getVenueBySlug(slug);
    if (!venue) return false;
    const idx = this.db.menuItems.findIndex((m) => m.id === itemId && m.venueId === venue.id);
    if (idx === -1) return false;
    this.db.menuItems.splice(idx, 1);
    if (venue.todaysSpecialItemId === itemId) {
      venue.todaysSpecialItemId = '';
    }
    this.#persist();
    return true;
  }

  #normalizeOrderItems(venue, rawItems) {
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw new Error('Select at least one dish to place an order');
    }

    return rawItems.map((entry) => {
      const menuItem = this.db.menuItems.find(
        (m) => m.id === entry.menuItemId && m.venueId === venue.id
      );
      if (!menuItem) throw new Error(`Menu item not found: ${entry.menuItemId}`);
      if (!menuItem.available) throw new Error(`"${menuItem.name}" is currently sold out`);

      const quantity = Math.max(1, Math.min(50, Math.floor(Number(entry.quantity) || 1)));
      let variantName = '';
      let variantDelta = 0;
      const variants = Array.isArray(menuItem.variants) ? menuItem.variants : [];
      if (variants.length > 0) {
        const chosenVar =
          variants.find((v) => v.id === entry.variantId || v.name === entry.variantName) ||
          variants[0];
        variantName = chosenVar.name;
        variantDelta = Number(chosenVar.priceDelta) || 0;
      }

      const menuAddons = Array.isArray(menuItem.addons) ? menuItem.addons : [];
      const requestedIds = Array.isArray(entry.addonIds) ? entry.addonIds : [];
      const selectedAddons = menuAddons
        .filter((a) => requestedIds.includes(a.id))
        .map((a) => ({ id: a.id, name: a.name, price: Number(a.price) || 0 }));

      const addonsSum = selectedAddons.reduce((s, a) => s + a.price, 0);
      const unitPrice = Math.round((menuItem.price + variantDelta + addonsSum) * 100) / 100;

      return {
        menuItemId: menuItem.id,
        name: menuItem.name,
        price: unitPrice,
        quantity,
        variantName,
        addons: selectedAddons,
        instructions: String(entry.instructions || '').trim().slice(0, 300),
      };
    });
  }

  getOrder(slug, orderId) {
    const venue = this.getVenueBySlug(slug);
    if (!venue) return null;
    return this.db.orders.find((o) => o.venueId === venue.id && o.id === orderId) || null;
  }

  createOrder(slug, payload) {
    const venue = this.getVenueBySlug(slug);
    if (!venue) return null;

    const customerName = String(payload?.customerName || '').trim().slice(0, 60);
    if (!customerName) {
      throw new Error('Customer name is required');
    }

    const normalizedItems = this.#normalizeOrderItems(venue, payload?.items);
    const total =
      Math.round(
        normalizedItems.reduce((sum, item) => sum + item.price * item.quantity, 0) * 100
      ) / 100;

    const orderNumber = venue.nextOrderNumber || 101;
    venue.nextOrderNumber = orderNumber + 1;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const editableUntil = new Date(nowMs + EDIT_WINDOW_MS).toISOString();

    const order = {
      id: `ord-${crypto.randomUUID().slice(0, 8)}`,
      venueId: venue.id,
      orderNumber,
      tableLabel: String(payload?.tableLabel || venue.tables?.[0] || 'Counter').trim().slice(0, 40),
      customerName,
      orderNote: String(payload?.orderNote || '').trim().slice(0, 500),
      paymentMethod: VALID_PAYMENT_METHODS.includes(payload?.paymentMethod)
        ? payload.paymentMethod
        : 'whatsapp',
      status: 'confirmed',
      items: normalizedItems,
      total,
      createdAt: nowIso,
      updatedAt: nowIso,
      editableUntil,
    };

    this.db.orders.push(order);
    this.#persist();
    return order;
  }

  editCustomerOrder(slug, orderId, payload) {
    const venue = this.getVenueBySlug(slug);
    if (!venue) return null;
    const order = this.db.orders.find((o) => o.venueId === venue.id && o.id === orderId);
    if (!order) return null;

    if (order.status === 'cancelled') {
      throw new Error('Cancelled orders cannot be edited');
    }

    const customerName = String(payload?.customerName ?? order.customerName).trim().slice(0, 60);
    if (!customerName) {
      throw new Error('Customer name is required');
    }

    const normalizedItems = this.#normalizeOrderItems(venue, payload?.items);
    const total =
      Math.round(
        normalizedItems.reduce((sum, item) => sum + item.price * item.quantity, 0) * 100
      ) / 100;

    order.customerName = customerName;
    if (payload?.tableLabel !== undefined) {
      order.tableLabel = String(payload.tableLabel).trim().slice(0, 40) || order.tableLabel;
    }
    if (payload?.orderNote !== undefined) {
      order.orderNote = String(payload.orderNote).trim().slice(0, 500);
    }
    if (payload?.paymentMethod !== undefined && VALID_PAYMENT_METHODS.includes(payload.paymentMethod)) {
      order.paymentMethod = payload.paymentMethod;
    }
    order.items = normalizedItems;
    order.total = total;
    order.updatedAt = new Date().toISOString();

    this.#persist();
    return order;
  }

  cancelCustomerOrder(slug, orderId) {
    const venue = this.getVenueBySlug(slug);
    if (!venue) return null;
    const order = this.db.orders.find((o) => o.venueId === venue.id && o.id === orderId);
    if (!order) return null;

    if (order.status === 'cancelled') return order;

    order.status = 'cancelled';
    order.cancelledAt = new Date().toISOString();
    order.updatedAt = order.cancelledAt;
    this.#persist();
    return order;
  }

  updateOrderStatus(slug, orderId, status) {
    if (!VALID_ORDER_STATUSES.includes(status)) {
      throw new Error(`Invalid order status: ${status}`);
    }
    const order = this.getOrder(slug, orderId);
    if (!order) return null;
    order.status = status;
    order.updatedAt = new Date().toISOString();
    this.#persist();
    return order;
  }
}
