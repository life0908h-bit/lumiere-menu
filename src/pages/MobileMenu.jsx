import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useScroll, useTransform } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  Flame,
  MapPin,
  MessageCircle,
  Minus,
  MoreVertical,
  Pencil,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Star,
  Store,
  Timer,
  Trash2,
  UtensilsCrossed,
  X,
  XCircle,
} from 'lucide-react';
import { api, subscribeVenueEvents } from '../api';
import { formatINR, getThemeCssVars } from '../themes';

const DEFAULT_WHATSAPP_NUMBER = '8200820250';

function normalizeWhatsAppPhone(raw) {
  const digits = String(raw || DEFAULT_WHATSAPP_NUMBER).replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits || `91${DEFAULT_WHATSAPP_NUMBER}`;
}

function buildWhatsAppOrderUrl(venue, order, isUpdated = false) {
  const phone = normalizeWhatsAppPhone(venue?.whatsappNumber);
  const lines = [
    `*${isUpdated ? 'Updated Order' : 'New Order'} — ${venue?.name || 'Restaurant'}*`,
    `Order #${order.orderNumber}`,
    `Customer: ${order.customerName}`,
    `Table: ${order.tableLabel}`,
    '',
    '*Order Items:*',
  ];

  for (const item of order.items || []) {
    const qty = Number(item.quantity) || 1;
    const unitPrice = Number(item.price) || 0;
    const lineTotal = unitPrice * qty;
    const variantPart = item.variantName ? ` (${item.variantName})` : '';
    lines.push(
      `• ${qty} × ${item.name}${variantPart} — ${formatINR(lineTotal)} (${formatINR(unitPrice)} each)`
    );
    if (Array.isArray(item.addons) && item.addons.length > 0) {
      lines.push(
        `  Add-ons: ${item.addons.map((a) => `${a.name} (+${formatINR(a.price)})`).join(', ')}`
      );
    }
    if (item.instructions) {
      lines.push(`  Instructions: ${item.instructions}`);
    }
  }

  if (order.orderNote) {
    lines.push('');
    lines.push(`*Order Instructions:* ${order.orderNote}`);
  }

  lines.push('');
  lines.push(`*Total Amount: ${formatINR(order.total)}*`);

  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`;
}

function DishImage({ src, alt, style }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div
        style={{
          ...style,
          display: 'grid',
          placeItems: 'center',
          background: 'linear-gradient(135deg, var(--surface-muted) 0%, var(--accent-soft) 100%)',
          color: 'var(--venue-accent)',
        }}
      >
        <UtensilsCrossed size={24} />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      style={style}
      onError={() => setFailed(true)}
    />
  );
}

function isItemVeg(item) {
  if (item.isVeg !== undefined) return Boolean(item.isVeg);
  const d = item.dietary || [];
  return d.includes('veg') || d.includes('vegan');
}

function makeCartLineKey(menuItemId, variantId, addonIds, instructions) {
  const sortedAddons = [...addonIds].sort().join(',');
  return `${menuItemId}::${variantId || ''}::${sortedAddons}::${instructions.trim().toLowerCase()}`;
}

function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export function MobileMenu({ slug, tableParam, onBack }) {
  const [venue, setVenue] = useState(null);
  const [menuItems, setMenuItems] = useState([]);
  const [todaysSpecial, setTodaysSpecial] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Discovery Filters
  const [activeCategory, setActiveCategory] = useState('All');
  const [vegOnly, setVegOnly] = useState(false);
  const [bestsellerOnly, setBestsellerOnly] = useState(false);
  const [spicyOnly, setSpicyOnly] = useState(false);
  const [gfOnly, setGfOnly] = useState(false);
  const [search, setSearch] = useState('');

  // Menu Quick-Jump Index Sheet
  const [menuIndexOpen, setMenuIndexOpen] = useState(false);

  // Cart & Customizer
  const [cart, setCart] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [reopenCartOnCustomClose, setReopenCartOnCustomClose] = useState(false);
  const [customizingItem, setCustomizingItem] = useState(null);
  const [editingLineKey, setEditingLineKey] = useState(null);
  const [selectedVariantId, setSelectedVariantId] = useState('');
  const [selectedAddonIds, setSelectedAddonIds] = useState([]);
  const [customInstructions, setCustomInstructions] = useState('');
  const [customQty, setCustomQty] = useState(1);

  // Order & Cancel Menu
  const [tableLabel, setTableLabel] = useState(tableParam || '');
  const [customerName, setCustomerName] = useState('');
  const [orderNote, setOrderNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('whatsapp');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState(null);
  const confirmedOrderIdRef = useRef(null);
  useEffect(() => {
    confirmedOrderIdRef.current = confirmedOrder?.id || null;
  }, [confirmedOrder?.id]);
  const [editingOrderId, setEditingOrderId] = useState(null);
  const [orderMenuOpen, setOrderMenuOpen] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [cancelError, setCancelError] = useState('');

  const sectionRefs = useRef({});
  const { scrollY } = useScroll();
  const coverScale = useTransform(scrollY, [0, 220], [1, 1.12]);
  const coverOpacity = useTransform(scrollY, [0, 200], [1, 0.35]);

  function refreshMenuBundle() {
    return api.getMenu(slug).then((data) => {
      setVenue(data.venue);
      setMenuItems(data.menuItems || []);
      setTodaysSpecial(data.todaysSpecial || null);
      setTableLabel((prev) => prev || tableParam || data.venue.tables?.[0] || 'Counter');
    });
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    refreshMenuBundle()
      .then(() => {
        if (active) setError('');
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    // Restore recent active order if any
    try {
      const savedId = localStorage.getItem(`lumiere_active_order_${slug}`);
      if (savedId) {
        api
          .getOrder(slug, savedId)
          .then(({ order }) => {
            if (active && order) setConfirmedOrder(order);
          })
          .catch(() => {
            try {
              localStorage.removeItem(`lumiere_active_order_${slug}`);
            } catch {
              // ignore
            }
          });
      }
    } catch {
      // ignore
    }

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, tableParam]);

  // Real-time SSE updates (with serverless polling fallback) for menu edits, stock, order status & Today's Special
  useEffect(() => {
    const unsub = subscribeVenueEvents(slug, {
      onMenuChanged: () => {
        refreshMenuBundle().catch(() => {});
      },
      onPoll: () => {
        refreshMenuBundle().catch(() => {});
        if (confirmedOrderIdRef.current) {
          api
            .getOrder(slug, confirmedOrderIdRef.current)
            .then(({ order }) => {
              if (order) setConfirmedOrder(order);
            })
            .catch(() => {});
        }
      },
      onOrdersChanged: ({ order, analytics }) => {
        if (analytics?.todaysSpecial !== undefined) {
          setTodaysSpecial(analytics.todaysSpecial);
        }
        if (order) {
          setConfirmedOrder((prev) => (prev && prev.id === order.id ? order : prev));
        }
      },
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const categories = useMemo(() => {
    const counts = new Map();
    for (const m of menuItems) {
      counts.set(m.category, (counts.get(m.category) || 0) + 1);
    }
    return [
      { name: 'All', count: menuItems.length },
      ...Array.from(counts.entries()).map(([name, count]) => ({ name, count })),
    ];
  }, [menuItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (activeCategory !== 'All' && item.category !== activeCategory) return false;
      if (vegOnly && !isItemVeg(item)) return false;
      if (bestsellerOnly && !item.popular) return false;
      if (spicyOnly && !(item.dietary || []).includes('spicy')) return false;
      if (gfOnly && !(item.dietary || []).includes('gf')) return false;
      if (q) {
        const addonText = (item.addons || []).map((a) => a.name).join(' ').toLowerCase();
        const hay = `${item.name} ${item.description || ''} ${item.category} ${addonText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [menuItems, activeCategory, vegOnly, bestsellerOnly, spicyOnly, gfOnly, search]);

  const groupedByCategory = useMemo(() => {
    const map = new Map();
    for (const item of filteredItems) {
      if (!map.has(item.category)) map.set(item.category, []);
      map.get(item.category).push(item);
    }
    const entries = Array.from(map.entries()).map(([cat, items]) => [
      cat,
      [...items].sort(
        (a, b) => Number(b.available !== false) - Number(a.available !== false)
      ),
    ]);
    // Push categories that have only unavailable dishes to the bottom of the menu
    entries.sort(([, aItems], [, bItems]) => {
      const aHasAvail = aItems.some((i) => i.available !== false);
      const bHasAvail = bItems.some((i) => i.available !== false);
      return Number(bHasAvail) - Number(aHasAvail);
    });
    return entries;
  }, [filteredItems]);

  const cartCount = cart.reduce((sum, l) => sum + l.quantity, 0);
  const cartTotal = cart.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);

  function getItemCartQty(menuItemId) {
    return cart
      .filter((c) => c.menuItemId === menuItemId)
      .reduce((sum, c) => sum + c.quantity, 0);
  }

  function openCustomizer(item, existingLine = null, fromCart = false) {
    if (!item.available) return;
    if (fromCart) {
      setCartOpen(false);
      setReopenCartOnCustomClose(true);
    } else {
      setReopenCartOnCustomClose(false);
    }
    setCustomizingItem(item);
    if (existingLine) {
      setEditingLineKey(existingLine.lineKey);
      setSelectedVariantId(existingLine.variantId || item.variants?.[0]?.id || '');
      setSelectedAddonIds((existingLine.addons || []).map((a) => a.id));
      setCustomInstructions(existingLine.instructions || '');
      setCustomQty(existingLine.quantity || 1);
    } else {
      setEditingLineKey(null);
      setSelectedVariantId(item.variants?.[0]?.id || '');
      setSelectedAddonIds([]);
      setCustomInstructions('');
      setCustomQty(1);
    }
  }

  function handleAddClick(item) {
    if (!item.available) return;
    const hasOptions = (item.variants?.length || 0) > 0 || (item.addons?.length || 0) > 0;
    if (hasOptions) {
      openCustomizer(item);
      return;
    }
    const lineKey = makeCartLineKey(item.id, '', [], '');
    setCart((prev) => {
      const existing = prev.find((c) => c.lineKey === lineKey);
      if (existing) {
        return prev.map((c) =>
          c.lineKey === lineKey ? { ...c, quantity: c.quantity + 1 } : c
        );
      }
      return [
        ...prev,
        {
          lineKey,
          menuItemId: item.id,
          name: item.name,
          basePrice: item.price,
          unitPrice: item.price,
          quantity: 1,
          variantId: '',
          variantName: '',
          addons: [],
          instructions: '',
          isVeg: isItemVeg(item),
        },
      ];
    });
  }

  function handleStepFromMenu(item, delta) {
    if (delta > 0 && !item.available) return;
    const matching = cart.filter((c) => c.menuItemId === item.id);
    if (delta > 0 && ((item.variants?.length || 0) > 0 || (item.addons?.length || 0) > 0)) {
      openCustomizer(item);
      return;
    }
    const last = matching[matching.length - 1];
    if (!last) return;
    updateLineQuantity(last.lineKey, delta);
  }

  function updateLineQuantity(lineKey, delta) {
    setCart((prev) =>
      prev
        .map((c) => (c.lineKey === lineKey ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  }

  function toggleAddon(addonId) {
    setSelectedAddonIds((prev) =>
      prev.includes(addonId) ? prev.filter((id) => id !== addonId) : [...prev, addonId]
    );
  }

  const customizerPricing = useMemo(() => {
    if (!customizingItem) return { unitPrice: 0, totalPrice: 0, chosenVariant: null, chosenAddons: [] };
    const chosenVariant =
      (customizingItem.variants || []).find((v) => v.id === selectedVariantId) ||
      customizingItem.variants?.[0] ||
      null;
    const chosenAddons = (customizingItem.addons || []).filter((a) =>
      selectedAddonIds.includes(a.id)
    );
    const variantDelta = chosenVariant ? Number(chosenVariant.priceDelta) || 0 : 0;
    const addonsSum = chosenAddons.reduce((s, a) => s + (Number(a.price) || 0), 0);
    const unitPrice = Math.round((customizingItem.price + variantDelta + addonsSum) * 100) / 100;
    return {
      unitPrice,
      totalPrice: Math.round(unitPrice * customQty * 100) / 100,
      chosenVariant,
      chosenAddons,
    };
  }, [customizingItem, selectedVariantId, selectedAddonIds, customQty]);

  function handleSaveCustomization(e) {
    e.preventDefault();
    if (!customizingItem) return;
    const { unitPrice, chosenVariant, chosenAddons } = customizerPricing;
    const nextKey = makeCartLineKey(
      customizingItem.id,
      chosenVariant?.id || '',
      chosenAddons.map((a) => a.id),
      customInstructions
    );

    const nextLine = {
      lineKey: nextKey,
      menuItemId: customizingItem.id,
      name: customizingItem.name,
      basePrice: customizingItem.price,
      unitPrice,
      quantity: customQty,
      variantId: chosenVariant?.id || '',
      variantName: chosenVariant?.name || '',
      addons: chosenAddons,
      instructions: customInstructions.trim(),
      isVeg: isItemVeg(customizingItem),
    };

    setCart((prev) => {
      let next = editingLineKey ? prev.filter((c) => c.lineKey !== editingLineKey) : [...prev];
      const existing = next.find((c) => c.lineKey === nextKey);
      if (existing) {
        next = next.map((c) =>
          c.lineKey === nextKey ? { ...c, quantity: c.quantity + customQty } : c
        );
      } else {
        next.push(nextLine);
      }
      return next;
    });

    setCustomizingItem(null);
    setEditingLineKey(null);
    if (reopenCartOnCustomClose) {
      setReopenCartOnCustomClose(false);
      setCartOpen(true);
    }
  }

  function closeCustomizer() {
    setCustomizingItem(null);
    setEditingLineKey(null);
    if (reopenCartOnCustomClose) {
      setReopenCartOnCustomClose(false);
      setCartOpen(true);
    }
  }

  function startEditingActiveOrder() {
    if (!confirmedOrder || !canModifyOrder) return;
    const hydratedLines = (confirmedOrder.items || []).map((line) => {
      const source = menuItems.find((m) => m.id === line.menuItemId);
      const matchedVariant = source?.variants?.find((v) => v.name === line.variantName);
      const variantId = matchedVariant?.id || '';
      const addonIds = (line.addons || []).map((a) => a.id);
      return {
        lineKey: makeCartLineKey(line.menuItemId, variantId, addonIds, line.instructions || ''),
        menuItemId: line.menuItemId,
        name: line.name,
        basePrice: source?.price ?? line.price,
        unitPrice: line.price,
        quantity: line.quantity,
        variantId,
        variantName: line.variantName || '',
        addons: line.addons || [],
        instructions: line.instructions || '',
        isVeg: source ? isItemVeg(source) : true,
      };
    });
    setCart(hydratedLines);
    setTableLabel(confirmedOrder.tableLabel);
    setCustomerName(confirmedOrder.customerName);
    setOrderNote(confirmedOrder.orderNote || '');
    setPaymentMethod(confirmedOrder.paymentMethod || 'whatsapp');
    setEditingOrderId(confirmedOrder.id);
    setSubmitError('');
    setCartOpen(true);
  }

  async function handleConfirmOrder(e) {
    e.preventDefault();
    if (cart.length === 0) return;

    const cleanName = customerName.trim();
    if (!cleanName) {
      setSubmitError('Please enter your name before confirming the order.');
      return;
    }

    setSubmitting(true);
    setSubmitError('');
    const payload = {
      tableLabel,
      customerName: cleanName,
      orderNote: orderNote.trim(),
      paymentMethod,
      items: cart.map((c) => ({
        menuItemId: c.menuItemId,
        quantity: c.quantity,
        variantId: c.variantId,
        variantName: c.variantName,
        addonIds: (c.addons || []).map((a) => a.id),
        instructions: c.instructions.trim(),
      })),
    };

    try {
      const { order } = editingOrderId
        ? await api.editOrder(slug, editingOrderId, payload)
        : await api.placeOrder(slug, payload);

      setConfirmedOrder(order);
      setOrderMenuOpen(false);
      try {
        localStorage.setItem(`lumiere_active_order_${slug}`, order.id);
      } catch {
        // ignore
      }
      setCart([]);
      setOrderNote('');
      const wasEditing = Boolean(editingOrderId);
      setEditingOrderId(null);
      setCartOpen(false);
      const waUrl = buildWhatsAppOrderUrl(venue, order, wasEditing);
      window.location.assign(waUrl);
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelActiveOrder() {
    if (!confirmedOrder) return;
    setSubmitting(true);
    setCancelError('');
    try {
      const { order } = await api.cancelOrder(slug, confirmedOrder.id);
      setConfirmedOrder(order);
      setConfirmCancelOpen(false);
      if (editingOrderId === order.id) {
        setEditingOrderId(null);
        setCart([]);
      }
    } catch (err) {
      setCancelError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function jumpToCategory(catName) {
    setMenuIndexOpen(false);
    setActiveCategory('All');
    setTimeout(() => {
      const el = sectionRefs.current[catName];
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }

  if (loading) {
    return (
      <div className="mobile-viewport-bg">
        <div className="mobile-app-shell" style={{ padding: 20 }}>
          <div style={{ height: 190, borderRadius: 20, background: 'var(--surface-muted)', marginBottom: 16 }} />
          <div style={{ height: 110, borderRadius: 20, background: 'var(--surface-muted)', marginBottom: 12 }} />
          <div style={{ height: 110, borderRadius: 20, background: 'var(--surface-muted)' }} />
        </div>
      </div>
    );
  }

  if (error || !venue) {
    return (
      <div className="mobile-viewport-bg">
        <div className="mobile-app-shell" style={{ padding: 24, display: 'grid', placeItems: 'center' }}>
          <div className="card" style={{ padding: 28, textAlign: 'center', width: '100%' }}>
            <h2 style={{ marginTop: 0 }}>Menu not found</h2>
            <p style={{ color: 'var(--ink-muted)' }}>{error || 'Please scan a valid menu QR code.'}</p>
            {onBack && (
              <button type="button" className="btn btn-dark" onClick={onBack}>
                Browse Menus
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const layout = venue.layoutStyle || 'zomato';
  const specialDish = todaysSpecial
    ? menuItems.find((m) => m.id === todaysSpecial.menuItemId)
    : null;

  return (
    <div className="mobile-viewport-bg" style={getThemeCssVars(venue)}>
      <div className="mobile-app-shell">
        {/* Parallax Hero Cover Banner */}
        <div className="hero-cover">
          <motion.img
            src={venue.coverImage || '/images/bistro-dish.jpg'}
            alt={venue.name}
            style={{ scale: coverScale, opacity: coverOpacity }}
          />
          <div className="hero-cover-overlay" />

          <div
            style={{
              position: 'absolute',
              top: 14,
              left: 14,
              right: 14,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            {onBack ? (
              <motion.button
                whileTap={{ scale: 0.9 }}
                type="button"
                onClick={onBack}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 99,
                  border: '1px solid rgba(255,255,255,0.25)',
                  background: 'rgba(0,0,0,0.45)',
                  backdropFilter: 'blur(8px)',
                  color: '#fff',
                  display: 'grid',
                  placeItems: 'center',
                }}
                aria-label="Back to venues"
              >
                <ArrowLeft size={18} />
              </motion.button>
            ) : (
              <span />
            )}

            {tableLabel && (
              <motion.span
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                style={{
                  padding: '6px 12px',
                  borderRadius: 99,
                  background: 'rgba(0,0,0,0.58)',
                  backdropFilter: 'blur(8px)',
                  border: '1px solid rgba(255,255,255,0.22)',
                  color: '#fff',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                }}
              >
                {tableLabel}
              </motion.span>
            )}
          </div>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            style={{
              position: 'absolute',
              left: 16,
              right: 16,
              bottom: 14,
              color: '#fff',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              gap: 12,
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <span style={{ fontSize: '1.45rem' }}>{venue.emoji}</span>
                <h1 style={{ margin: 0, fontSize: '1.42rem', fontWeight: 800, color: '#fff' }}>
                  {venue.name}
                </h1>
              </div>
              <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.88)', marginTop: 3 }}>
                {venue.tagline}
              </div>
              {venue.address && (
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: '0.72rem',
                    color: 'rgba(255,255,255,0.78)',
                    marginTop: 5,
                  }}
                >
                  <MapPin size={11} />
                  {venue.address}
                </div>
              )}
            </div>

            <div
              style={{
                background: '#16a34a',
                color: '#fff',
                borderRadius: 12,
                padding: '6px 10px',
                fontWeight: 800,
                fontSize: '0.84rem',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                flexShrink: 0,
                boxShadow: '0 6px 18px rgba(0,0,0,0.35)',
              }}
            >
              {venue.rating || 4.8} <Star size={12} fill="#fff" color="#fff" />
            </div>
          </motion.div>
        </div>

        {/* Sticky Search & Filter Bar */}
        <div className="sticky-filter-bar">
          <div style={{ position: 'relative', marginBottom: 9 }}>
            <Search
              size={16}
              style={{
                position: 'absolute',
                left: 13,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--ink-muted)',
              }}
            />
            <input
              className="input"
              style={{ paddingLeft: 38, borderRadius: 14, height: 42 }}
              placeholder={`Search menu in ${venue.name}`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                style={{
                  position: 'absolute',
                  right: 10,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--ink-muted)',
                }}
              >
                <X size={16} />
              </button>
            )}
          </div>

          <div className="no-scrollbar" style={{ display: 'flex', gap: 7, overflowX: 'auto', marginBottom: 8 }}>
            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              className={`z-toggle-veg ${vegOnly ? 'active' : ''}`}
              onClick={() => setVegOnly((v) => !v)}
            >
              <span className="veg-indicator" />
              Pure Veg
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              className={`chip ${bestsellerOnly ? 'active' : ''}`}
              onClick={() => setBestsellerOnly((v) => !v)}
            >
              <Award size={13} />
              Bestseller
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              className={`chip ${spicyOnly ? 'active' : ''}`}
              onClick={() => setSpicyOnly((v) => !v)}
            >
              <Flame size={13} />
              Spicy
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              className={`chip ${gfOnly ? 'active' : ''}`}
              onClick={() => setGfOnly((v) => !v)}
            >
              Gluten-Free
            </motion.button>
          </div>

          <div className="no-scrollbar" style={{ display: 'flex', gap: 7, overflowX: 'auto', paddingBottom: 2 }}>
            {categories.map((cat) => {
              const isActive = activeCategory === cat.name;
              return (
                <button
                  key={cat.name}
                  type="button"
                  className="chip"
                  style={{
                    color: isActive ? '#fff' : 'var(--ink-muted)',
                    borderColor: isActive ? 'transparent' : 'var(--border)',
                    background: 'var(--surface)',
                  }}
                  onClick={() => setActiveCategory(cat.name)}
                >
                  {isActive && (
                    <motion.span
                      layoutId="active-cat-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      style={{
                        position: 'absolute',
                        inset: 0,
                        borderRadius: 999,
                        background: 'var(--venue-accent)',
                        zIndex: 0,
                      }}
                    />
                  )}
                  <span style={{ position: 'relative', zIndex: 1 }}>
                    {cat.name} ({cat.count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Order Card */}
        <AnimatePresence>
          {confirmedOrder && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: -10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              style={{ padding: '14px 14px 0' }}
            >
              <div
                className="card"
                style={{
                  padding: 16,
                  borderRadius: 'var(--card-radius)',
                  borderColor: 'var(--border)',
                  background: 'var(--surface)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 99,
                        background: confirmedOrder.status === 'cancelled' ? '#be123c' : '#16a34a',
                        color: '#fff',
                        display: 'grid',
                        placeItems: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {confirmedOrder.status === 'cancelled' ? (
                        <XCircle size={19} />
                      ) : (
                        <CheckCircle2 size={19} />
                      )}
                    </div>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: '0.98rem' }}>
                        {confirmedOrder.status === 'cancelled'
                          ? `Order #${confirmedOrder.orderNumber} Cancelled`
                          : `Order #${confirmedOrder.orderNumber} • ${confirmedOrder.customerName}`}
                      </div>
                      <div style={{ fontSize: '0.77rem', color: 'var(--ink-muted)' }}>
                        {confirmedOrder.tableLabel} • {formatINR(confirmedOrder.total)} • WhatsApp Order
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, position: 'relative' }}>
                    <span
                      className="badge"
                      style={{
                        textTransform: 'capitalize',
                        background: 'var(--surface-muted)',
                        color: 'var(--ink)',
                      }}
                    >
                      {confirmedOrder.status}
                    </span>
                    {confirmedOrder.status !== 'cancelled' && (
                      <>
                        <button
                          type="button"
                          aria-label="Order actions"
                          onClick={() => setOrderMenuOpen((prev) => !prev)}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--ink-muted)',
                            padding: 4,
                            borderRadius: 8,
                            display: 'grid',
                            placeItems: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          <MoreVertical size={17} />
                        </button>
                        {orderMenuOpen && (
                          <div
                            style={{
                              position: 'absolute',
                              top: '100%',
                              right: 0,
                              marginTop: 4,
                              minWidth: 148,
                              background: 'var(--surface)',
                              border: '1px solid var(--border)',
                              borderRadius: 10,
                              boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
                              padding: 4,
                              zIndex: 30,
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setOrderMenuOpen(false);
                                setCancelError('');
                                setConfirmCancelOpen(true);
                              }}
                              style={{
                                width: '100%',
                                border: 'none',
                                background: 'transparent',
                                color: '#be123c',
                                padding: '8px 10px',
                                borderRadius: 7,
                                fontSize: '0.82rem',
                                fontWeight: 700,
                                display: 'flex',
                                alignItems: 'center',
                                gap: 7,
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                            >
                              <XCircle size={14} />
                              Cancel Order
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {confirmedOrder.status !== 'cancelled' && (
                  <div style={{ marginTop: 12 }}>
                    <a
                      href={buildWhatsAppOrderUrl(venue, confirmedOrder)}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-sm"
                      style={{
                        width: '100%',
                        justifyContent: 'center',
                        background: '#16a34a',
                        color: '#fff',
                        textDecoration: 'none',
                      }}
                    >
                      <MessageCircle size={14} />
                      Open Order on WhatsApp (+{normalizeWhatsAppPhone(venue?.whatsappNumber)})
                    </a>
                  </div>
                )}

                <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', display: 'grid', gap: 4, marginTop: 10 }}>
                  {confirmedOrder.items.map((i, idx) => (
                    <div key={idx}>
                      <strong style={{ color: 'var(--ink)' }}>
                        {i.quantity}× {i.name}
                      </strong>
                      {i.variantName && <span> ({i.variantName})</span>}
                      {i.addons?.length > 0 && (
                        <span> + {i.addons.map((a) => a.name).join(', ')}</span>
                      )}
                      {i.instructions && <span> — “{i.instructions}”</span>}
                    </div>
                  ))}
                  {confirmedOrder.orderNote && (
                    <div style={{ marginTop: 4, color: 'var(--venue-accent)', fontWeight: 600 }}>
                      Note: {confirmedOrder.orderNote}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* TODAY'S SPECIAL (Most Sold Dish Today) */}
        {specialDish && todaysSpecial && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            style={{ padding: '14px 14px 0' }}
          >
            <div
              style={{
                borderRadius: 'var(--card-radius)',
                padding: 14,
                background: specialDish.available
                  ? 'linear-gradient(135deg, var(--accent-soft) 0%, var(--surface) 100%)'
                  : '#f3f4f6',
                border: `1.5px solid ${specialDish.available ? 'var(--venue-accent)' : '#d1d5db'}`,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                boxShadow: 'var(--shadow-sm)',
                ...(specialDish.available
                  ? {}
                  : { opacity: 0.6, filter: 'grayscale(1)', cursor: 'not-allowed', userSelect: 'none' }),
              }}
            >
              <DishImage
                src={specialDish.image}
                alt={specialDish.name}
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: 14,
                  objectFit: 'cover',
                  flexShrink: 0,
                  border: '1px solid var(--border)',
                }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    color: 'var(--venue-accent)',
                  }}
                >
                  <Crown size={12} />
                  Today&apos;s Special
                </div>
                <div style={{ fontWeight: 800, fontSize: '0.96rem', marginTop: 2 }}>
                  {specialDish.name}
                </div>
                <div style={{ fontWeight: 800, fontSize: '0.88rem', marginTop: 2 }}>
                  {formatINR(specialDish.price)}
                </div>
              </div>

              <motion.button
                whileTap={specialDish.available ? { scale: 0.92 } : undefined}
                type="button"
                className="z-add-btn"
                style={{
                  minWidth: 84,
                  ...(specialDish.available
                    ? {}
                    : { background: '#e5e7eb', color: '#6b7280', borderColor: '#d1d5db', cursor: 'not-allowed' }),
                }}
                disabled={!specialDish.available}
                onClick={() => specialDish.available && handleAddClick(specialDish)}
              >
                {specialDish.available ? (
                  <>
                    ADD <Plus size={14} />
                  </>
                ) : (
                  'Unavailable'
                )}
              </motion.button>
            </div>
          </motion.div>
        )}

        {/* Menu Categories & Dishes */}
        <div style={{ padding: '16px 14px 0', display: 'grid', gap: 24 }}>
          {groupedByCategory.length === 0 ? (
            <div className="card" style={{ padding: 28, textAlign: 'center', color: 'var(--ink-muted)' }}>
              No dishes match your filters.
            </div>
          ) : (
            groupedByCategory.map(([catName, items]) => (
              <section
                key={catName}
                ref={(el) => {
                  sectionRefs.current[catName] = el;
                }}
                style={{ scrollMarginTop: 185 }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                  <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>
                    {catName}
                  </h2>
                  <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)', fontWeight: 700 }}>
                    {items.length} {items.length === 1 ? 'item' : 'items'}
                  </span>
                </div>

                {layout === 'grid' ? (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 11 }}>
                    {items.map((item, idx) => {
                      const veg = isItemVeg(item);
                      const qty = getItemCartQty(item.id);
                      const isCustomisable =
                        (item.variants?.length || 0) > 0 || (item.addons?.length || 0) > 0;

                      return (
                        <motion.div
                          key={item.id}
                          initial={{ opacity: 0, y: 14 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.28, delay: Math.min(idx * 0.04, 0.2) }}
                          className="grid-dish-card"
                          style={
                            item.available
                              ? undefined
                              : {
                                  opacity: 0.58,
                                  filter: 'grayscale(1)',
                                  background: '#f3f4f6',
                                  borderColor: '#d1d5db',
                                  cursor: 'not-allowed',
                                  userSelect: 'none',
                                }
                          }
                        >
                          <div className="grid-dish-photo">
                            <DishImage
                              src={item.image}
                              alt={item.name}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                            />
                            <span
                              className={veg ? 'veg-indicator' : 'nonveg-indicator'}
                              style={{ position: 'absolute', top: 8, left: 8 }}
                            />
                            {item.popular && (
                              <span
                                style={{
                                  position: 'absolute',
                                  top: 8,
                                  right: 8,
                                  padding: '2px 7px',
                                  borderRadius: 99,
                                  background: 'rgba(0,0,0,0.68)',
                                  color: '#fbbf24',
                                  fontSize: '0.66rem',
                                  fontWeight: 800,
                                }}
                              >
                                ★ Top
                              </span>
                            )}
                          </div>

                          <div style={{ padding: 11, display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'space-between', gap: 8 }}>
                            <div>
                              <div style={{ fontWeight: 800, fontSize: '0.88rem', lineHeight: 1.25 }}>
                                {item.name}
                              </div>
                              <div style={{ fontWeight: 800, fontSize: '0.9rem', marginTop: 4 }}>
                                {formatINR(item.price)}
                              </div>
                              {isCustomisable && (
                                <div style={{ fontSize: '0.67rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                                  Customisable
                                </div>
                              )}
                            </div>

                            {qty === 0 ? (
                              <motion.button
                                whileTap={item.available ? { scale: 0.94 } : undefined}
                                type="button"
                                className="z-add-btn"
                                style={{
                                  width: '100%',
                                  ...(item.available
                                    ? {}
                                    : { background: '#e5e7eb', color: '#6b7280', borderColor: '#d1d5db', cursor: 'not-allowed' }),
                                }}
                                disabled={!item.available}
                                onClick={() => item.available && handleAddClick(item)}
                              >
                                {item.available ? (
                                  <>
                                    ADD <Plus size={14} />
                                  </>
                                ) : (
                                  'Unavailable'
                                )}
                              </motion.button>
                            ) : (
                              <div className="z-stepper" style={{ width: '100%' }}>
                                <button type="button" onClick={() => handleStepFromMenu(item, -1)}>
                                  <Minus size={14} />
                                </button>
                                <span>{qty}</span>
                                <button type="button" onClick={() => handleStepFromMenu(item, 1)}>
                                  <Plus size={14} />
                                </button>
                              </div>
                            )}
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{ display: 'grid', gap: 12 }}>
                    {items.map((item, idx) => {
                      const veg = isItemVeg(item);
                      const qty = getItemCartQty(item.id);
                      const isCustomisable =
                        (item.variants?.length || 0) > 0 || (item.addons?.length || 0) > 0;

                      return (
                        <motion.div
                          key={item.id}
                          initial={{ opacity: 0, y: 14 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.28, delay: Math.min(idx * 0.04, 0.24) }}
                          className="z-dish-card"
                          style={
                            item.available
                              ? undefined
                              : {
                                  opacity: 0.58,
                                  filter: 'grayscale(1)',
                                  background: '#f3f4f6',
                                  borderColor: '#d1d5db',
                                  cursor: 'not-allowed',
                                  userSelect: 'none',
                                }
                          }
                        >
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', marginBottom: 5 }}>
                              <span className={veg ? 'veg-indicator' : 'nonveg-indicator'} />
                              {item.popular && (
                                <span
                                  style={{
                                    fontSize: '0.71rem',
                                    fontWeight: 800,
                                    color: '#d97706',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 3,
                                  }}
                                >
                                  <Sparkles size={11} /> Bestseller
                                </span>
                              )}
                              {!item.available && (
                                <span className="badge" style={{ background: '#e5e7eb', color: '#4b5563' }}>
                                  Unavailable
                                </span>
                              )}
                            </div>

                            <div
                              className="font-heading"
                              style={{
                                fontWeight: 800,
                                fontSize: layout === 'editorial' ? '1.14rem' : '1rem',
                                lineHeight: 1.24,
                              }}
                            >
                              {item.name}
                            </div>

                            <div style={{ fontWeight: 800, fontSize: '0.96rem', marginTop: 4 }}>
                              {formatINR(item.price)}
                            </div>

                            <p
                              style={{
                                margin: '6px 0 8px',
                                fontSize: '0.8rem',
                                color: 'var(--ink-muted)',
                                lineHeight: 1.44,
                              }}
                            >
                              {item.description}
                            </p>

                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                              <span className="badge" style={{ fontSize: '0.7rem' }}>
                                <Clock size={10} />
                                {item.prepMinutes}m
                              </span>
                              {(item.addons?.length || 0) > 0 && (
                                <span className="badge" style={{ fontSize: '0.7rem' }}>
                                  <SlidersHorizontal size={10} />
                                  {item.addons.length} toppings
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="z-dish-thumb">
                            <div className="z-dish-photo">
                              <DishImage
                                src={item.image}
                                alt={item.name}
                                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                              />
                            </div>

                            <div className="z-add-btn-wrap">
                              {qty === 0 ? (
                                <motion.button
                                  whileTap={item.available ? { scale: 0.92 } : undefined}
                                  type="button"
                                  className="z-add-btn"
                                  style={
                                    item.available
                                      ? undefined
                                      : { background: '#e5e7eb', color: '#6b7280', borderColor: '#d1d5db', cursor: 'not-allowed' }
                                  }
                                  disabled={!item.available}
                                  onClick={() => item.available && handleAddClick(item)}
                                >
                                  {item.available ? (
                                    <>
                                      ADD <Plus size={14} />
                                    </>
                                  ) : (
                                    'Unavailable'
                                  )}
                                </motion.button>
                              ) : (
                                <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="z-stepper">
                                  <button type="button" onClick={() => handleStepFromMenu(item, -1)}>
                                    <Minus size={14} />
                                  </button>
                                  <span>{qty}</span>
                                  <button type="button" onClick={() => handleStepFromMenu(item, 1)}>
                                    <Plus size={14} />
                                  </button>
                                </motion.div>
                              )}

                              {isCustomisable && item.available && (
                                <span style={{ fontSize: '0.67rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
                                  Customisable
                                </span>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                )}
              </section>
            ))
          )}
        </div>

        {/* Floating Bottom Stack */}
        <div className="floating-bottom-stack">
          <motion.button
            whileTap={{ scale: 0.92 }}
            type="button"
            className="menu-fab"
            onClick={() => setMenuIndexOpen(true)}
          >
            <BookOpen size={15} />
            MENU
          </motion.button>

          <AnimatePresence>
            {cartCount > 0 && (
              <motion.button
                initial={{ y: 70, opacity: 0, scale: 0.95 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: 70, opacity: 0, scale: 0.95 }}
                whileTap={{ scale: 0.98 }}
                transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                type="button"
                className="cart-bar-btn"
                onClick={() => setCartOpen(true)}
              >
                <div style={{ textAlign: 'left', lineHeight: 1.2 }}>
                  <div style={{ fontSize: '0.73rem', opacity: 0.9, fontWeight: 700 }}>
                    {editingOrderId ? 'EDITING ORDER' : `${cartCount} ${cartCount === 1 ? 'ITEM' : 'ITEMS'} ADDED`}
                  </div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 800 }}>
                    {formatINR(cartTotal)}
                  </div>
                </div>

                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: '0.94rem' }}>
                  {editingOrderId ? 'Review Changes' : 'View Cart'}
                  <ArrowRight size={18} />
                </span>
              </motion.button>
            )}
          </AnimatePresence>
        </div>

        {/* QUICK-JUMP MENU INDEX SHEET */}
        <AnimatePresence>
          {menuIndexOpen && (
            <motion.div
              className="sheet-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMenuIndexOpen(false)}
            >
              <motion.div
                className="sheet-panel"
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 30, stiffness: 340 }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="sheet-handle" />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                  <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Menu Categories</h3>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMenuIndexOpen(false)}>
                    <X size={18} />
                  </button>
                </div>

                <div style={{ display: 'grid', gap: 8 }}>
                  {categories
                    .filter((c) => c.name !== 'All')
                    .map((cat) => (
                      <button
                        key={cat.name}
                        type="button"
                        className="z-option-row"
                        onClick={() => jumpToCategory(cat.name)}
                      >
                        <span style={{ fontWeight: 700 }}>{cat.name}</span>
                        <span className="badge">{cat.count}</span>
                      </button>
                    ))}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* DISH CUSTOMIZER BOTTOM SHEET */}
        <AnimatePresence>
          {customizingItem && (
            <motion.div
              className="sheet-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={closeCustomizer}
            >
              <motion.div
                className="sheet-panel"
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 30, stiffness: 340 }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="sheet-handle" />
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 12,
                    paddingBottom: 14,
                    borderBottom: '1px solid var(--border)',
                    marginBottom: 16,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 4 }}>
                      <span className={isItemVeg(customizingItem) ? 'veg-indicator' : 'nonveg-indicator'} />
                      <span style={{ fontSize: '0.73rem', color: 'var(--ink-muted)', fontWeight: 700 }}>
                        CUSTOMISE
                      </span>
                    </div>
                    <h2 style={{ margin: 0, fontSize: '1.2rem' }}>{customizingItem.name}</h2>
                    <div style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                      Base price {formatINR(customizingItem.price)}
                    </div>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={closeCustomizer}>
                    <X size={19} />
                  </button>
                </div>

                <form onSubmit={handleSaveCustomization} style={{ display: 'grid', gap: 18 }}>
                  {(customizingItem.variants?.length || 0) > 0 && (
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                        <strong style={{ fontSize: '0.92rem' }}>Choice of Size / Style</strong>
                        <span className="badge" style={{ fontSize: '0.7rem' }}>Required</span>
                      </div>
                      <div style={{ display: 'grid', gap: 8 }}>
                        {customizingItem.variants.map((v) => {
                          const selected = selectedVariantId === v.id;
                          return (
                            <motion.button
                              whileTap={{ scale: 0.985 }}
                              key={v.id}
                              type="button"
                              className={`z-option-row ${selected ? 'selected' : ''}`}
                              onClick={() => setSelectedVariantId(v.id)}
                            >
                              <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{v.name}</span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                                <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                                  {v.priceDelta > 0 ? `+${formatINR(v.priceDelta)}` : 'Included'}
                                </span>
                                <span
                                  style={{
                                    width: 18,
                                    height: 18,
                                    borderRadius: 99,
                                    border: `2px solid ${selected ? 'var(--venue-accent)' : 'var(--border)'}`,
                                    display: 'grid',
                                    placeItems: 'center',
                                  }}
                                >
                                  {selected && (
                                    <span style={{ width: 9, height: 9, borderRadius: 99, background: 'var(--venue-accent)' }} />
                                  )}
                                </span>
                              </span>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {(customizingItem.addons?.length || 0) > 0 && (
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                        <strong style={{ fontSize: '0.92rem' }}>Extra Toppings & Add-ons</strong>
                        <span className="badge" style={{ fontSize: '0.7rem' }}>Optional</span>
                      </div>
                      <div style={{ display: 'grid', gap: 8 }}>
                        {customizingItem.addons.map((addon) => {
                          const checked = selectedAddonIds.includes(addon.id);
                          return (
                            <motion.button
                              whileTap={{ scale: 0.985 }}
                              key={addon.id}
                              type="button"
                              className={`z-option-row ${checked ? 'selected' : ''}`}
                              onClick={() => toggleAddon(addon.id)}
                            >
                              <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{addon.name}</span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                                <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                                  +{formatINR(addon.price)}
                                </span>
                                <span
                                  style={{
                                    width: 19,
                                    height: 19,
                                    borderRadius: 6,
                                    border: `2px solid ${checked ? 'var(--venue-accent)' : 'var(--border)'}`,
                                    background: checked ? 'var(--venue-accent)' : 'transparent',
                                    color: '#fff',
                                    display: 'grid',
                                    placeItems: 'center',
                                  }}
                                >
                                  {checked && <Check size={12} />}
                                </span>
                              </span>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="label">Cooking Instructions (optional)</label>
                    <input
                      className="input"
                      placeholder="Write your cooking instructions"
                      value={customInstructions}
                      onChange={(e) => setCustomInstructions(e.target.value)}
                    />
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      paddingTop: 12,
                      borderTop: '1px solid var(--border)',
                    }}
                  >
                    <div className="z-stepper" style={{ height: 46, minWidth: 110 }}>
                      <button type="button" onClick={() => setCustomQty((q) => Math.max(1, q - 1))}>
                        <Minus size={16} />
                      </button>
                      <span>{customQty}</span>
                      <button type="button" onClick={() => setCustomQty((q) => q + 1)}>
                        <Plus size={16} />
                      </button>
                    </div>

                    <motion.button
                      whileTap={{ scale: 0.97 }}
                      type="submit"
                      className="btn btn-primary btn-lg"
                      style={{ flex: 1 }}
                    >
                      {editingLineKey ? 'Update Item' : 'Add Item'} • {formatINR(customizerPricing.totalPrice)}
                    </motion.button>
                  </div>
                </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* CART BOTTOM SHEET (Name REQUIRED + Edit Order Mode) */}
        <AnimatePresence>
          {cartOpen && (
            <motion.div
              className="sheet-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setCartOpen(false)}
            >
              <motion.div
                className="sheet-panel"
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 30, stiffness: 340 }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="sheet-handle" />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <ShoppingBag size={20} />
                    <h2 style={{ margin: 0, fontSize: '1.2rem' }}>
                      {editingOrderId ? `Edit Order #${confirmedOrder?.orderNumber}` : 'Your Order'}
                    </h2>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCartOpen(false)}>
                    <X size={18} />
                  </button>
                </div>

                {editingOrderId && (
                  <div
                    style={{
                      marginBottom: 12,
                      padding: '9px 12px',
                      borderRadius: 12,
                      background: 'var(--accent-soft)',
                      border: '1px solid var(--venue-accent)',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <span>Editing placed order • {formatCountdown(editRemainingMs)} left</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '2px 6px', fontSize: '0.75rem' }}
                      onClick={() => {
                        setEditingOrderId(null);
                        setCart([]);
                        setCartOpen(false);
                      }}
                    >
                      Discard
                    </button>
                  </div>
                )}

                <form onSubmit={handleConfirmOrder} style={{ display: 'grid', gap: 14 }}>
                  <div className="grid-2">
                    <div>
                      <label className="label">Table (from QR)</label>
                      <div
                        className="input"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          fontWeight: 700,
                          background: 'var(--surface-muted)',
                          color: 'var(--ink)',
                        }}
                      >
                        {tableLabel || tableParam || venue.tables?.[0] || 'Table 1'}
                      </div>
                    </div>
                    <div>
                      <label className="label">
                        Your Name <span style={{ color: '#dc2626' }}>*</span>
                      </label>
                      <input
                        className="input"
                        required
                        placeholder="Enter your name"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gap: 10 }}>
                    {cart.map((line) => {
                      const sourceItem = menuItems.find((m) => m.id === line.menuItemId);
                      return (
                        <div
                          key={line.lineKey}
                          style={{
                            padding: 13,
                            borderRadius: 14,
                            background: 'var(--surface-muted)',
                            border: '1px solid var(--border)',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                            <div style={{ flex: 1 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                                <span className={line.isVeg ? 'veg-indicator' : 'nonveg-indicator'} />
                                <span style={{ fontWeight: 700, fontSize: '0.94rem' }}>{line.name}</span>
                              </div>

                              {line.variantName && (
                                <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', marginTop: 3 }}>
                                  {line.variantName}
                                </div>
                              )}
                              {line.addons?.length > 0 && (
                                <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                                  Toppings: {line.addons.map((a) => `${a.name} (+${formatINR(a.price)})`).join(', ')}
                                </div>
                              )}
                              {line.instructions && (
                                <div style={{ fontSize: '0.78rem', color: 'var(--venue-accent)', fontWeight: 600, marginTop: 3 }}>
                                  Note: “{line.instructions}”
                                </div>
                              )}
                              {sourceItem && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ padding: '2px 0', fontSize: '0.75rem', marginTop: 4 }}
                                  onClick={() => openCustomizer(sourceItem, line, true)}
                                >
                                  Edit customisation
                                </button>
                              )}
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  onClick={() => updateLineQuantity(line.lineKey, -1)}
                                >
                                  {line.quantity === 1 ? <Trash2 size={13} /> : <Minus size={13} />}
                                </button>
                                <span style={{ fontWeight: 800, minWidth: 18, textAlign: 'center' }}>
                                  {line.quantity}
                                </span>
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  onClick={() => updateLineQuantity(line.lineKey, 1)}
                                >
                                  <Plus size={13} />
                                </button>
                              </div>
                              <div style={{ fontWeight: 800, fontSize: '0.9rem' }}>
                                {formatINR(line.unitPrice * line.quantity)}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div>
                    <label className="label">Order Note (optional)</label>
                    <textarea
                      className="textarea"
                      rows={2}
                      placeholder="Write any order note (optional)"
                      value={orderNote}
                      onChange={(e) => setOrderNote(e.target.value)}
                    />
                  </div>

                  <div
                    style={{
                      padding: 13,
                      borderRadius: 14,
                      border: '1px solid var(--border)',
                      background: 'var(--surface)',
                      display: 'grid',
                      gap: 6,
                      fontSize: '0.86rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ink-muted)' }}>
                      <span>Item Total</span>
                      <span>{formatINR(cartTotal)}</span>
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontWeight: 800,
                        fontSize: '1rem',
                        paddingTop: 6,
                        borderTop: '1px dashed var(--border)',
                      }}
                    >
                      <span>Grand Total</span>
                      <span>{formatINR(cartTotal)}</span>
                    </div>
                  </div>

                  {/* WhatsApp Owner Redirect Notice */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 10,
                      padding: 12,
                      borderRadius: 12,
                      background: '#f0fdf4',
                      border: '1px solid #bbf7d0',
                      color: '#166534',
                      fontSize: '0.82rem',
                      lineHeight: 1.45,
                    }}
                  >
                    <MessageCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong>Redirects to Owner&apos;s WhatsApp (+{normalizeWhatsAppPhone(venue?.whatsappNumber)})</strong>
                      <div style={{ fontSize: '0.76rem', opacity: 0.9, marginTop: 2 }}>
                        All dishes, quantities, INR prices, and your cooking instructions will be pre-filled in the WhatsApp message.
                      </div>
                    </div>
                  </div>

                  {submitError && (
                    <div style={{ color: '#be123c', fontSize: '0.85rem', fontWeight: 600 }}>
                      {submitError}
                    </div>
                  )}

                  <motion.button
                    whileTap={{ scale: 0.98 }}
                    type="submit"
                    className="btn btn-primary btn-lg"
                    disabled={submitting || cart.length === 0}
                  >
                    <MessageCircle size={18} />
                    {submitting
                      ? 'Opening WhatsApp...'
                      : editingOrderId
                        ? `Update & Send on WhatsApp • ${formatINR(cartTotal)}`
                        : `Send Order on WhatsApp • ${formatINR(cartTotal)}`}
                  </motion.button>
                </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* CANCEL ORDER CONFIRMATION MODAL */}
        <AnimatePresence>
          {confirmCancelOpen && (
            <motion.div
              className="sheet-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setConfirmCancelOpen(false)}
            >
              <motion.div
                className="sheet-panel"
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 30, stiffness: 340 }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="sheet-handle" />
                <h3 style={{ margin: '0 0 8px', fontSize: '1.15rem' }}>Cancel Order #{confirmedOrder?.orderNumber}?</h3>
                <p style={{ margin: '0 0 14px', fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
                  Are you sure you want to cancel this order?
                </p>
                {cancelError && (
                  <div style={{ color: '#be123c', fontSize: '0.85rem', fontWeight: 600, marginBottom: 12 }}>
                    {cancelError}
                  </div>
                )}
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ flex: 1 }}
                    onClick={() => setConfirmCancelOpen(false)}
                  >
                    Keep Order
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-soft"
                    style={{ flex: 1 }}
                    disabled={submitting}
                    onClick={handleCancelActiveOrder}
                  >
                    {submitting ? 'Cancelling...' : 'Yes, Cancel Order'}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
