let detectedRealtimeMode = null;

async function request(url, options = {}) {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  // Public Customer Menu Endpoints
  getConfig: async () => {
    const data = await request('/api/config');
    if (data?.realtime) detectedRealtimeMode = data.realtime;
    return data;
  },
  listMenus: () => request('/api/menus'),
  getMenu: (slug) => request(`/api/menus/${encodeURIComponent(slug)}`),
  getOrder: (slug, orderId) =>
    request(`/api/menus/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}`),
  placeOrder: (slug, payload) =>
    request(`/api/menus/${encodeURIComponent(slug)}/orders`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  editOrder: (slug, orderId, payload) =>
    request(`/api/menus/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  cancelOrder: (slug, orderId) =>
    request(
      `/api/menus/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/cancel`,
      { method: 'POST' }
    ),

  // Auth Endpoints (Master + Per-Restaurant Owner)
  adminLogin: (passcode) =>
    request('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),
  ownerLogin: (slug, passcode) =>
    request(`/api/owner/${encodeURIComponent(slug)}/login`, {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),
  chefLogin: (slug, passcode) =>
    request(`/api/chef/${encodeURIComponent(slug)}/login`, {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),
  getChefOrders: (token, slug) =>
    request(`/api/chef/${encodeURIComponent(slug)}/orders`, {
      headers: { 'x-admin-token': token },
    }),
  updateChefOrderStatus: (token, slug, orderId, status) =>
    request(
      `/api/chef/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}`,
      {
        method: 'PATCH',
        headers: { 'x-admin-token': token },
        body: JSON.stringify({ status }),
      }
    ),
  updateChefItemAvailability: (token, slug, itemId, available) =>
    request(
      `/api/chef/${encodeURIComponent(slug)}/menu/${encodeURIComponent(itemId)}`,
      {
        method: 'PATCH',
        headers: { 'x-admin-token': token },
        body: JSON.stringify({ available }),
      }
    ),

  // Master-only Venue Management
  adminListVenues: (token) =>
    request('/api/admin/venues', { headers: { 'x-admin-token': token } }),
  adminCreateVenue: (token, payload) =>
    request('/api/admin/venues', {
      method: 'POST',
      headers: { 'x-admin-token': token },
      body: JSON.stringify(payload),
    }),

  // Scoped Owner / Master Dashboard & Mutations
  getVenueDashboard: (token, slug) =>
    request(`/api/admin/venues/${encodeURIComponent(slug)}/dashboard`, {
      headers: { 'x-admin-token': token },
    }),
  updateVenue: (token, slug, payload) =>
    request(`/api/admin/venues/${encodeURIComponent(slug)}`, {
      method: 'PATCH',
      headers: { 'x-admin-token': token },
      body: JSON.stringify(payload),
    }),
  uploadDishPhoto: (token, slug, dataUrl) =>
    request(`/api/admin/venues/${encodeURIComponent(slug)}/upload`, {
      method: 'POST',
      headers: { 'x-admin-token': token },
      body: JSON.stringify({ dataUrl }),
    }),
  addMenuItem: (token, slug, payload) =>
    request(`/api/admin/venues/${encodeURIComponent(slug)}/menu`, {
      method: 'POST',
      headers: { 'x-admin-token': token },
      body: JSON.stringify(payload),
    }),
  updateMenuItem: (token, slug, itemId, payload) =>
    request(
      `/api/admin/venues/${encodeURIComponent(slug)}/menu/${encodeURIComponent(itemId)}`,
      {
        method: 'PATCH',
        headers: { 'x-admin-token': token },
        body: JSON.stringify(payload),
      }
    ),
  deleteMenuItem: (token, slug, itemId) =>
    request(
      `/api/admin/venues/${encodeURIComponent(slug)}/menu/${encodeURIComponent(itemId)}`,
      {
        method: 'DELETE',
        headers: { 'x-admin-token': token },
      }
    ),
  updateOrderStatus: (token, slug, orderId, status) =>
    request(
      `/api/admin/venues/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}`,
      {
        method: 'PATCH',
        headers: { 'x-admin-token': token },
        body: JSON.stringify({ status }),
      }
    ),
};

export function subscribeVenueEvents(slug, handlers) {
  let closed = false;
  let es = null;
  let pollTimer = null;

  function startPolling() {
    if (closed || pollTimer) return;
    pollTimer = setInterval(() => {
      if (closed) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (handlers.onPoll) {
        handlers.onPoll();
      } else {
        handlers.onMenuChanged?.();
      }
    }, 5000);
  }

  if (detectedRealtimeMode === 'polling' || typeof EventSource === 'undefined') {
    startPolling();
  } else {
    es = new EventSource(`/api/menus/${encodeURIComponent(slug)}/events`);
    let opened = false;
    es.addEventListener('open', () => {
      opened = true;
    });
    if (handlers.onOrdersChanged) {
      es.addEventListener('orders:changed', (e) => handlers.onOrdersChanged(JSON.parse(e.data)));
    }
    if (handlers.onMenuChanged) {
      es.addEventListener('menu:changed', (e) => handlers.onMenuChanged(JSON.parse(e.data)));
    }
    es.onerror = () => {
      if (!opened && es) {
        es.close();
        es = null;
        detectedRealtimeMode = 'polling';
        startPolling();
      }
    };
  }

  return () => {
    closed = true;
    if (es) es.close();
    if (pollTimer) clearInterval(pollTimer);
  };
}
