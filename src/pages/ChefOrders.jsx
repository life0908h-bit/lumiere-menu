import { useEffect, useMemo, useState } from 'react';
import {
  ChefHat,
  Clock,
  Lock,
  LogOut,
  Receipt,
  RefreshCw,
  UtensilsCrossed,
} from 'lucide-react';
import { api, subscribeVenueEvents } from '../api';

const ORDER_STEPS = ['confirmed', 'preparing', 'ready', 'served'];

export function ChefOrders({ slug, urlCode = '' }) {
  const storageKey = `lumiere_chef_token_${slug}`;
  const [token, setToken] = useState(() => {
    try {
      return sessionStorage.getItem(storageKey) || '';
    } catch {
      return '';
    }
  });
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState('');
  const [loading, setLoading] = useState(false);
  const [venue, setVenue] = useState(null);
  const [orders, setOrders] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [activeTab, setActiveTab] = useState('orders');
  const [statusFilter, setStatusFilter] = useState('active');
  const [errorMsg, setErrorMsg] = useState('');

  async function refreshOrders(tok = token) {
    if (!tok || !slug) return;
    setLoading(true);
    try {
      const data = await api.getChefOrders(tok, slug);
      setVenue(data.venue || null);
      setOrders(data.orders || []);
      setMenuItems(data.menuItems || []);
      setErrorMsg('');
    } catch (err) {
      if (/authentication|401/i.test(err.message)) {
        setToken('');
        try {
          sessionStorage.removeItem(storageKey);
        } catch {
          // ignore
        }
      } else {
        setErrorMsg(err.message);
      }
    } finally {
      setLoading(false);
    }
  }

  // Auto-unlock if ?code=... query param is present
  useEffect(() => {
    if (urlCode && !token && slug) {
      api
        .chefLogin(slug, urlCode)
        .then((res) => {
          setToken(res.token);
          try {
            sessionStorage.setItem(storageKey, res.token);
          } catch {
            // ignore
          }
        })
        .catch((err) => setAuthError(err.message));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, urlCode]);

  useEffect(() => {
    if (token && slug) {
      refreshOrders(token);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, slug]);

  // Live SSE + serverless polling updates for incoming kitchen orders & stock
  useEffect(() => {
    if (!token || !slug) return;
    const unsub = subscribeVenueEvents(slug, {
      onOrdersChanged: () => {
        refreshOrders(token);
      },
      onMenuChanged: () => {
        refreshOrders(token);
      },
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, slug]);

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await api.chefLogin(slug, passcode);
      setToken(res.token);
      setPasscode('');
      try {
        sessionStorage.setItem(storageKey, res.token);
      } catch {
        // ignore
      }
    } catch (err) {
      setAuthError(err.message);
    }
  }

  function handleLogout() {
    setToken('');
    setOrders([]);
    setMenuItems([]);
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  }

  async function handleStatusChange(orderId, status) {
    try {
      await api.updateChefOrderStatus(token, slug, orderId, status);
      await refreshOrders(token);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleToggleAvailability(item) {
    try {
      await api.updateChefItemAvailability(token, slug, item.id, !item.available);
      await refreshOrders(token);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  const filteredOrders = useMemo(() => {
    if (statusFilter === 'active') {
      return orders.filter((o) => o.status !== 'served' && o.status !== 'cancelled');
    }
    if (statusFilter === 'all') return orders;
    return orders.filter((o) => o.status === statusFilter);
  }, [orders, statusFilter]);

  if (!token) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: 20,
          background: '#0f172a',
        }}
      >
        <form
          onSubmit={handleLogin}
          className="card"
          style={{
            width: '100%',
            maxWidth: 380,
            padding: 26,
            display: 'grid',
            gap: 14,
            background: '#fff',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 12,
                background: '#18181b',
                color: '#fff',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <ChefHat size={20} />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: '1.15rem' }}>Chef Kitchen Orders</h1>
              <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>{slug}</div>
            </div>
          </div>

          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
            Enter your kitchen passcode to view incoming orders and manage dish availability.
          </p>

          <div>
            <label className="label">Chef Passcode</label>
            <input
              type="password"
              className="input"
              placeholder="Enter chef passcode"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              required
            />
          </div>

          {authError && (
            <div style={{ color: '#be123c', fontSize: '0.84rem', fontWeight: 600 }}>
              {authError}
            </div>
          )}

          <button type="submit" className="btn btn-dark" style={{ width: '100%', justifyContent: 'center' }}>
            <Lock size={15} />
            Open Kitchen Queue
          </button>
        </form>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', paddingBottom: 32 }}>
      <header
        style={{
          background: '#111827',
          color: '#fff',
          padding: '14px 18px',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <div
          style={{
            maxWidth: 1040,
            margin: '0 auto',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <ChefHat size={22} />
            <div>
              <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>
                {venue ? `${venue.emoji} ${venue.name}` : slug}
              </div>
              <div style={{ fontSize: '0.74rem', color: '#9ca3af' }}>
                Chef Kitchen Display
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: 'none' }}
              onClick={() => refreshOrders(token)}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              Refresh
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: 'none' }}
              onClick={handleLogout}
            >
              <LogOut size={14} />
              Lock
            </button>
          </div>
        </div>
      </header>

      <main style={{ maxWidth: 1040, margin: '0 auto', padding: '18px 16px', display: 'grid', gap: 14 }}>
        {errorMsg && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 12,
              background: '#fee2e2',
              color: '#be123c',
              fontSize: '0.86rem',
              fontWeight: 600,
            }}
          >
            {errorMsg}
          </div>
        )}

        {/* Chef View Tabs */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${activeTab === 'orders' ? 'btn-dark' : 'btn-outline'}`}
            onClick={() => setActiveTab('orders')}
          >
            <Receipt size={15} />
            Orders ({orders.length})
          </button>
          <button
            type="button"
            className={`btn btn-sm ${activeTab === 'stock' ? 'btn-dark' : 'btn-outline'}`}
            onClick={() => setActiveTab('stock')}
          >
            <UtensilsCrossed size={15} />
            Dish Availability ({menuItems.length})
          </button>
        </div>

        {activeTab === 'orders' && (
          <>
            {/* Filter Bar */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {[
                { id: 'active', label: 'Active Queue' },
                { id: 'confirmed', label: 'Confirmed' },
                { id: 'preparing', label: 'Preparing' },
                { id: 'ready', label: 'Ready' },
                { id: 'served', label: 'Served' },
                { id: 'all', label: 'All Orders' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`btn btn-sm ${statusFilter === f.id ? 'btn-dark' : 'btn-outline'}`}
                  onClick={() => setStatusFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Orders List (NO money/prices/revenue/QR, NO cancel option for chef) */}
            <div className="card" style={{ padding: 16, display: 'grid', gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: '1.08rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Receipt size={18} />
                Kitchen Orders ({filteredOrders.length})
              </h2>

              {filteredOrders.length === 0 ? (
                <div style={{ padding: 28, textAlign: 'center', color: 'var(--ink-muted)' }}>
                  No orders in this queue.
                </div>
              ) : (
                filteredOrders.map((order) => (
                  <div
                    key={order.id}
                    style={{
                      padding: 14,
                      borderRadius: 14,
                      border: '1px solid var(--border)',
                      background: '#fff',
                      display: 'grid',
                      gap: 10,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 800, fontSize: '1.05rem' }}>
                          #{order.orderNumber}
                        </span>
                        <span className="badge" style={{ background: '#18181b', color: '#fff' }}>
                          {order.tableLabel}
                        </span>
                        <span style={{ fontWeight: 700, fontSize: '0.94rem' }}>
                          {order.customerName}
                        </span>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: '0.76rem',
                            color: 'var(--ink-muted)',
                          }}
                        >
                          <Clock size={12} />
                          {new Date(order.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      <span className="badge" style={{ textTransform: 'uppercase' }}>
                        {order.status}
                      </span>
                    </div>

                    {/* Dish list & instructions (zero money values) */}
                    <div style={{ display: 'grid', gap: 6 }}>
                      {(order.items || []).map((line, idx) => (
                        <div
                          key={idx}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 10,
                            background: 'var(--surface-muted)',
                            fontSize: '0.9rem',
                          }}
                        >
                          <div style={{ fontWeight: 700, color: 'var(--ink)' }}>
                            {line.quantity}× {line.name}
                            {line.variantName && (
                              <span style={{ fontWeight: 500, color: 'var(--ink-muted)' }}>
                                {' '}
                                ({line.variantName})
                              </span>
                            )}
                          </div>
                          {line.addons?.length > 0 && (
                            <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                              + {line.addons.map((a) => a.name).join(', ')}
                            </div>
                          )}
                          {line.instructions && (
                            <div style={{ fontSize: '0.82rem', color: '#c2410c', fontWeight: 700, marginTop: 3 }}>
                              Instruction: “{line.instructions}”
                            </div>
                          )}
                        </div>
                      ))}
                      {order.orderNote && (
                        <div style={{ fontSize: '0.84rem', color: '#c2410c', fontWeight: 700 }}>
                          Order Note: {order.orderNote}
                        </div>
                      )}
                    </div>

                    {order.status !== 'cancelled' && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {ORDER_STEPS.map((st) => (
                          <button
                            key={st}
                            type="button"
                            className={`btn btn-sm ${order.status === st ? 'btn-dark' : 'btn-outline'}`}
                            style={{ textTransform: 'capitalize' }}
                            onClick={() => handleStatusChange(order.id, st)}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {activeTab === 'stock' && (
          <div className="card" style={{ padding: 16, display: 'grid', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: '1.08rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <UtensilsCrossed size={18} />
              Switch Dish Availability
            </h2>
            {menuItems.map((item) => (
              <div
                key={item.id}
                style={{
                  padding: '10px 12px',
                  borderRadius: 12,
                  border: `1px solid ${item.available ? 'var(--border)' : '#d1d5db'}`,
                  background: item.available ? '#fff' : '#f3f4f6',
                  color: item.available ? 'var(--ink)' : '#6b7280',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>{item.name}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>{item.category}</div>
                </div>
                <button
                  type="button"
                  className={`btn btn-sm ${item.available ? 'btn-outline' : ''}`}
                  style={
                    item.available
                      ? undefined
                      : { background: '#e5e7eb', color: '#4b5563', border: '1px solid #d1d5db' }
                  }
                  onClick={() => handleToggleAvailability(item)}
                >
                  {item.available ? 'Available' : 'Unavailable'}
                </button>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
