import { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  ChefHat,
  Copy,
  Crown,
  ExternalLink,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  MoreVertical,
  Palette,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Receipt,
  Save,
  Sparkles,
  Store,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { api, subscribeVenueEvents } from '../api';
import { QrCodeBox } from '../components/QrCodeBox';
import {
  FONT_STYLES,
  RADIUS_STYLES,
  VENUE_THEMES,
  formatINR,
  getVenueTheme,
} from '../themes';

const DIETARY_OPTIONS = [
  { id: 'vegan', label: 'Vegan' },
  { id: 'gf', label: 'Gluten-Free' },
  { id: 'spicy', label: 'Spicy' },
];

function normalizeOptionItems(items, priceKey) {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => ({
      ...(item.id ? { id: item.id } : {}),
      name: String(item.name || '').trim(),
      [priceKey]: Math.max(0, Number(item[priceKey]) || 0),
    }))
    .filter((item) => item.name);
}

/**
 * Row-based editor for dish Size Variants and Extra Toppings.
 * Typing a name and pressing Enter adds the item and focuses its price input underneath.
 */
function OptionListEditor({
  label,
  namePlaceholder,
  priceLabel,
  items = [],
  priceKey,
  onChange,
}) {
  const [draftName, setDraftName] = useState('');
  const [focusIndex, setFocusIndex] = useState(null);
  const nameInputRef = useRef(null);
  const priceRefs = useRef([]);

  useEffect(() => {
    if (focusIndex !== null && priceRefs.current[focusIndex]) {
      priceRefs.current[focusIndex].focus();
      setFocusIndex(null);
    }
  }, [focusIndex, items.length]);

  function addEntry() {
    const clean = draftName.trim();
    if (!clean) return;
    const next = [...items, { name: clean, [priceKey]: '' }];
    onChange(next);
    setDraftName('');
    setFocusIndex(next.length - 1);
  }

  function updateEntry(index, patch) {
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function removeEntry(index) {
    onChange(items.filter((_, i) => i !== index));
  }

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <label className="label" style={{ margin: 0 }}>{label}</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          ref={nameInputRef}
          type="text"
          className="input"
          placeholder={namePlaceholder}
          value={draftName}
          onChange={(e) => setDraftName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addEntry();
            }
          }}
        />
        <button
          type="button"
          className="btn btn-outline btn-sm"
          style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
          onClick={addEntry}
        >
          <Plus size={14} />
          Add
        </button>
      </div>

      {items.length > 0 && (
        <div style={{ display: 'grid', gap: 8 }}>
          {items.map((item, idx) => (
            <div
              key={item.id || `opt-${idx}`}
              style={{
                padding: 10,
                borderRadius: 12,
                border: '1px solid var(--border)',
                background: 'var(--surface-muted)',
                display: 'grid',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="text"
                  className="input"
                  style={{ background: '#fff', fontWeight: 700 }}
                  value={item.name}
                  onChange={(e) => updateEntry(idx, { name: e.target.value })}
                />
                <button
                  type="button"
                  aria-label={`Remove ${item.name || 'option'}`}
                  className="btn btn-ghost btn-sm"
                  onClick={() => removeEntry(idx)}
                >
                  <X size={15} color="#be123c" />
                </button>
              </div>
              <div style={{ display: 'grid', gap: 3 }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--ink-muted)' }}>
                  {priceLabel}
                </span>
                <input
                  ref={(el) => {
                    priceRefs.current[idx] = el;
                  }}
                  type="number"
                  min="0"
                  step="any"
                  className="input"
                  style={{ background: '#fff' }}
                  placeholder="0"
                  value={item[priceKey] === undefined ? '' : item[priceKey]}
                  onChange={(e) => updateEntry(idx, { [priceKey]: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      nameInputRef.current?.focus();
                    }
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

async function prepareImageForUpload(file) {
  const rawDataUrl = await readFileAsDataUrl(file);
  if (!rawDataUrl.startsWith('data:image/')) {
    throw new Error('Selected file is not an image. Please pick a photo file.');
  }
  // Compress large camera photos in browser via canvas (skip GIF/SVG to preserve animation/vector)
  if (/^data:image\/(gif|svg\+xml)/i.test(rawDataUrl)) {
    return rawDataUrl;
  }
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image'));
      el.src = rawDataUrl;
    });
    const maxDim = 1000;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return rawDataUrl;
  }
}

function PhotoUploaderField({ label, value, onChange, onUploadFile, uploading, uploadError }) {
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <label className="label" style={{ margin: 0 }}>{label}</label>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        {value ? (
          <img
            src={value}
            alt="Preview"
            style={{
              width: 64,
              height: 64,
              borderRadius: 12,
              objectFit: 'cover',
              border: '1px solid var(--border)',
              flexShrink: 0,
            }}
          />
        ) : (
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 12,
              border: '1px dashed var(--border)',
              background: 'var(--surface-muted)',
              display: 'grid',
              placeItems: 'center',
              color: 'var(--ink-muted)',
              flexShrink: 0,
            }}
          >
            <ImagePlus size={20} />
          </div>
        )}
        <div style={{ flex: 1, minWidth: 200, display: 'grid', gap: 7 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <label
              className="btn btn-outline btn-sm"
              style={{ cursor: uploading ? 'wait' : 'pointer' }}
            >
              <ImagePlus size={14} />
              {uploading ? 'Uploading...' : 'Upload Photo'}
              <input
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                disabled={uploading}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) await onUploadFile(file);
                  e.target.value = '';
                }}
              />
            </label>
            {value && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onChange('')}
              >
                Remove
              </button>
            )}
          </div>

          <input
            className="input"
            style={{ fontSize: '0.82rem', padding: '7px 10px' }}
            placeholder="Or paste image URL (https://...)"
            value={value || ''}
            onChange={(e) => onChange(e.target.value)}
          />
          {uploadError && (
            <div style={{ color: '#be123c', fontSize: '0.78rem', fontWeight: 600 }}>
              {uploadError}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function PrivateAdmin({ ownerSlug = '', urlCode = '', navigate }) {
  const isOwnerMode = Boolean(ownerSlug);
  const tokenStorageKey = isOwnerMode
    ? `lumiere_owner_token_${ownerSlug}`
    : 'lumiere_admin_token';

  const [token, setToken] = useState(() => {
    try {
      return sessionStorage.getItem(tokenStorageKey) || '';
    } catch {
      return '';
    }
  });
  const [passcode, setPasscode] = useState(urlCode || '');
  const [authError, setAuthError] = useState('');

  const [venues, setVenues] = useState([]);
  const [selectedSlug, setSelectedSlug] = useState(ownerSlug || '');
  const [bundle, setBundle] = useState(null);
  const [tab, setTab] = useState('orders'); // orders | menu | style | qr
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [modalError, setModalError] = useState('');

  const [venueForm, setVenueForm] = useState(null);
  const [creatingVenue, setCreatingVenue] = useState(false);
  const [newVenue, setNewVenue] = useState({
    name: '',
    type: 'restaurant',
    emoji: '🍽️',
    tagline: '',
    address: '',
    coverImage: '/images/bistro-dish.jpg',
    themeId: 'zomato-crimson',
    accentColor: '#E23744',
    layoutStyle: 'zomato',
    fontStyle: 'modern',
    radiusStyle: 'soft',
    tablesText: 'Table 1, Table 2, Table 3, Table 4, Counter',
  });

  const [newItem, setNewItem] = useState({
    name: '',
    category: 'Signature Dishes',
    price: '',
    description: '',
    image: '',
    prepMinutes: 10,
    isVeg: true,
    dietary: [],
    popular: false,
    variants: [],
    addons: [],
  });
  const [editingItem, setEditingItem] = useState(null);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [qrTable, setQrTable] = useState('');
  const [openOrderMenuId, setOpenOrderMenuId] = useState(null);

  async function loadVenues(activeToken, preferSlug = '') {
    if (isOwnerMode) {
      setSelectedSlug(ownerSlug);
      return;
    }
    const data = await api.adminListVenues(activeToken);
    const list = data.venues || [];
    setVenues(list);
    const target =
      preferSlug ||
      (selectedSlug && list.some((v) => v.slug === selectedSlug) ? selectedSlug : list[0]?.slug || '');
    setSelectedSlug(target);
  }

  function refreshDashboard(activeToken = token, slug = selectedSlug, { syncForm = false } = {}) {
    if (!activeToken || !slug) return Promise.resolve();
    return api.getVenueDashboard(activeToken, slug).then((data) => {
      setBundle(data);
      if (syncForm) {
        const v = data.venue;
        setVenueForm({
          name: v.name,
          type: v.type,
          emoji: v.emoji,
          tagline: v.tagline,
          address: v.address || '',
          coverImage: v.coverImage || '/images/bistro-dish.jpg',
          rating: v.rating || 4.8,
          prepEstimate: v.prepEstimate || '12–18 mins',
          themeId: v.themeId || 'zomato-crimson',
          accentColor: v.accentColor || '#E23744',
          fontStyle: v.fontStyle || 'modern',
          radiusStyle: v.radiusStyle || 'soft',
          tablesText: (v.tables || []).join(', '),
          whatsappNumber: v.whatsappNumber || '8200820250',
          ownerPasscode: v.ownerPasscode || '',
        });
      }
    });
  }

  // Auto-unlock owner link when ?code=... is provided
  useEffect(() => {
    if (isOwnerMode && urlCode && !token) {
      api
        .ownerLogin(ownerSlug, urlCode)
        .then((res) => {
          setToken(res.token);
          try {
            sessionStorage.setItem(tokenStorageKey, res.token);
          } catch {
            // ignore
          }
        })
        .catch((err) => setAuthError(err.message));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwnerMode, ownerSlug, urlCode]);

  useEffect(() => {
    if (!token) return;
    loadVenues(token).catch(() => {
      setToken('');
      try {
        sessionStorage.removeItem(tokenStorageKey);
      } catch {
        // ignore
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    if (!token || !selectedSlug) return;
    refreshDashboard(token, selectedSlug, { syncForm: true }).catch((err) => setErrorMsg(err.message));
    setQrTable('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, selectedSlug]);

  // Live SSE order & dish analytics updates in Owner Panel (without overwriting unsaved form edits)
  useEffect(() => {
    if (!token || !selectedSlug) return;
    const unsub = subscribeVenueEvents(selectedSlug, {
      onOrdersChanged: () => {
        refreshDashboard(token, selectedSlug, { syncForm: false }).catch(() => {});
      },
      onMenuChanged: () => {
        refreshDashboard(token, selectedSlug, { syncForm: false }).catch(() => {});
      },
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, selectedSlug]);

  function flash(msg) {
    setErrorMsg('');
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(''), 3000);
  }

  function copyText(id, text) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 2000);
    });
  }

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError('');
    try {
      const res = isOwnerMode
        ? await api.ownerLogin(ownerSlug, passcode)
        : await api.adminLogin(passcode);
      setToken(res.token);
      try {
        sessionStorage.setItem(tokenStorageKey, res.token);
      } catch {
        // ignore
      }
      setPasscode('');
    } catch (err) {
      setAuthError(err.message);
    }
  }

  function handleLogout() {
    setToken('');
    try {
      sessionStorage.removeItem(tokenStorageKey);
    } catch {
      // ignore
    }
  }

  async function handleUploadImage(file, onSuccess) {
    setUploadingPhoto(true);
    setUploadError('');
    try {
      const dataUrl = await prepareImageForUpload(file);
      const { url } = await api.uploadDishPhoto(token, selectedSlug, dataUrl);
      onSuccess(url);
      flash('Photo uploaded!');
    } catch (err) {
      setUploadError(err.message);
      setErrorMsg(err.message);
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleSetTodaysSpecial(itemId) {
    try {
      await api.updateVenue(token, selectedSlug, { todaysSpecialItemId: itemId });
      await refreshDashboard(token, selectedSlug, { syncForm: false });
      flash(itemId ? "Updated Today's Special!" : "Today's Special set to Auto (Most Sold Today).");
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleSaveStyleAndVenue(e) {
    e.preventDefault();
    try {
      const tables = venueForm.tablesText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      await api.updateVenue(token, selectedSlug, { ...venueForm, tables });
      await refreshDashboard(token, selectedSlug, { syncForm: true });
      if (!isOwnerMode) await loadVenues(token, selectedSlug);
      flash('Restaurant style, photos & details saved.');
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleCreateVenue(e) {
    e.preventDefault();
    try {
      const tables = newVenue.tablesText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const { venue } = await api.adminCreateVenue(token, { ...newVenue, tables });
      setCreatingVenue(false);
      setNewVenue({
        name: '',
        type: 'restaurant',
        emoji: '🍽️',
        tagline: '',
        address: '',
        coverImage: '/images/bistro-dish.jpg',
        themeId: 'zomato-crimson',
        accentColor: '#E23744',
        layoutStyle: 'zomato',
        fontStyle: 'modern',
        radiusStyle: 'soft',
        tablesText: 'Table 1, Table 2, Table 3, Table 4, Counter',
      });
      await loadVenues(token, venue.slug);
      setTab('menu');
      flash(`Created "${venue.name}" • Owner passcode: ${venue.ownerPasscode}`);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  const venueCategories = (() => {
    const raw = bundle?.venue?.categories;
    if (Array.isArray(raw) && raw.length > 0) return raw;
    const fromItems = [...new Set((bundle?.menuItems || []).map((m) => m.category).filter(Boolean))];
    return fromItems.length > 0 ? fromItems : ['Signature Dishes'];
  })();

  async function handleAddCategory(e) {
    e?.preventDefault?.();
    const clean = newCategoryName.trim();
    if (!clean) return;
    if (venueCategories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setNewCategoryName('');
      return;
    }
    try {
      const nextCategories = [...venueCategories, clean];
      await api.updateVenue(token, selectedSlug, { categories: nextCategories });
      await refreshDashboard(token, selectedSlug, { syncForm: false });
      setNewItem((prev) => ({ ...prev, category: clean }));
      setNewCategoryName('');
      flash(`Added category "${clean}".`);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleRemoveCategory(cat) {
    if (venueCategories.length <= 1) {
      setErrorMsg('Keep at least 1 category in the menu.');
      return;
    }
    try {
      const nextCategories = venueCategories.filter((c) => c !== cat);
      await api.updateVenue(token, selectedSlug, { categories: nextCategories });
      await refreshDashboard(token, selectedSlug, { syncForm: false });
      if (newItem.category === cat) {
        setNewItem((prev) => ({ ...prev, category: nextCategories[0] || '' }));
      }
      flash(`Removed category "${cat}".`);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleAddDish(e) {
    e.preventDefault();
    try {
      const { item } = await api.addMenuItem(token, selectedSlug, {
        ...newItem,
        price: Number(newItem.price),
        prepMinutes: Number(newItem.prepMinutes) || 10,
        variants: normalizeOptionItems(newItem.variants, 'priceDelta'),
        addons: normalizeOptionItems(newItem.addons, 'price'),
      });
      await refreshDashboard(token, selectedSlug);
      setNewItem({
        name: '',
        category: newItem.category,
        price: '',
        description: '',
        image: '',
        prepMinutes: 10,
        isVeg: true,
        dietary: [],
        popular: false,
        variants: [],
        addons: [],
      });
      flash(`Added "${item.name}" to menu.`);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleSaveEditedDish(e) {
    e.preventDefault();
    if (!editingItem) return;
    setModalError('');
    try {
      const { item } = await api.updateMenuItem(token, selectedSlug, editingItem.id, {
        name: editingItem.name,
        category: editingItem.category,
        price: Number(editingItem.price),
        description: editingItem.description,
        image: editingItem.image,
        prepMinutes: Number(editingItem.prepMinutes) || 10,
        isVeg: Boolean(editingItem.isVeg),
        dietary: editingItem.dietary || [],
        popular: Boolean(editingItem.popular),
        available: editingItem.available !== false,
        variants: normalizeOptionItems(editingItem.variants, 'priceDelta'),
        addons: normalizeOptionItems(editingItem.addons, 'price'),
      });
      setEditingItem(null);
      await refreshDashboard(token, selectedSlug, { syncForm: false });
      flash(`Updated "${item.name}".`);
    } catch (err) {
      setModalError(err.message);
    }
  }

  async function handleToggleAvailable(item) {
    try {
      await api.updateMenuItem(token, selectedSlug, item.id, {
        available: !item.available,
      });
      await refreshDashboard(token, selectedSlug);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleDeleteDish(itemId) {
    try {
      await api.deleteMenuItem(token, selectedSlug, itemId);
      await refreshDashboard(token, selectedSlug);
      flash('Dish deleted.');
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleOrderStatus(orderId, status) {
    try {
      await api.updateOrderStatus(token, selectedSlug, orderId, status);
      await refreshDashboard(token, selectedSlug);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  function toggleDietary(tag, setter) {
    setter((prev) => ({
      ...prev,
      dietary: (prev.dietary || []).includes(tag)
        ? prev.dietary.filter((d) => d !== tag)
        : [...(prev.dietary || []), tag],
    }));
  }

  // Passcode Lock Screen
  if (!token) {
    return (
      <div style={{ minHeight: '100dvh', background: '#090807', color: '#FAF6F0', display: 'grid', placeItems: 'center', padding: 20 }}>
        <div
          style={{
            width: '100%',
            maxWidth: 410,
            background: '#14120F',
            border: '1px solid #2E271C',
            borderRadius: 24,
            padding: 28,
            boxShadow: '0 24px 60px rgba(0,0,0,0.65)',
          }}
        >
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 15,
              background: 'rgba(229,184,105,0.12)',
              border: '1px solid rgba(229,184,105,0.3)',
              color: '#E5B869',
              display: 'grid',
              placeItems: 'center',
              marginBottom: 14,
            }}
          >
            <Lock size={22} />
          </div>
          <h1 style={{ margin: '0 0 6px', fontSize: '1.4rem' }}>
            {isOwnerMode ? 'Restaurant Owner Panel' : 'Creator Admin Studio'}
          </h1>
          <p style={{ margin: '0 0 18px', fontSize: '0.86rem', color: '#BFB6A9' }}>
            {isOwnerMode
              ? `Sign in with your owner passcode for "${ownerSlug}" to track orders, Today's Special, dishes & photos.`
              : 'Sign in to manage all restaurants, assign themes, and share owner panels.'}
          </p>

          <form onSubmit={handleLogin} style={{ display: 'grid', gap: 12 }}>
            <div>
              <label className="label" style={{ color: '#BFB6A9' }}>
                {isOwnerMode ? 'Restaurant Owner Passcode' : 'Master Admin Passcode'}
              </label>
              <input
                type="password"
                className="input"
                style={{ background: '#090807', color: '#FAF6F0', borderColor: '#2E271C' }}
                required
                placeholder="Enter passcode"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
              />
            </div>

            {authError && (
              <div style={{ color: '#fb7185', fontSize: '0.84rem', fontWeight: 600 }}>
                {authError}
              </div>
            )}

            <button
              type="submit"
              className="btn btn-lg"
              style={{ background: '#E5B869', color: '#090807', fontWeight: 800 }}
            >
              <KeyRound size={17} />
              Unlock Owner Panel
            </button>
          </form>
        </div>
      </div>
    );
  }

  const activeVenue = bundle?.venue;
  const analytics = bundle?.analytics;
  const orders = bundle?.orders || [];
  const activeAccent = getVenueTheme(activeVenue?.themeId, activeVenue?.accentColor).accent;
  const menuUrl = activeVenue
    ? isOwnerMode
      ? `${window.location.origin}/${qrTable ? `?table=${encodeURIComponent(qrTable)}` : ''}`
      : `${window.location.origin}/m/${encodeURIComponent(activeVenue.slug)}${
          qrTable ? `?table=${encodeURIComponent(qrTable)}` : ''
        }`
    : '';
  const ownerShareUrl = activeVenue?.ownerPasscode
    ? `${window.location.origin}/owner/${encodeURIComponent(activeVenue.slug)}?code=${encodeURIComponent(activeVenue.ownerPasscode)}`
    : '';

  return (
    <div style={{ minHeight: '100dvh', background: '#F4F5F7', color: '#1C1C1C' }}>
      <div className="admin-container">
        {/* Header */}
        <div
          className="no-print"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 18,
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, fontSize: '1.5rem' }}>
                {activeVenue ? `${activeVenue.emoji} ${activeVenue.name}` : 'Owner Panel'}
              </h1>
              <span className="badge" style={{ background: '#18181b', color: '#fff' }}>
                {isOwnerMode ? 'Restaurant Owner Panel' : 'Master Admin'}
              </span>
            </div>
            <p style={{ margin: '4px 0 0', color: 'var(--ink-muted)', fontSize: '0.88rem' }}>
              Track live orders, Today&apos;s Special dish, manage menu photos, INR prices & custom theme
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {activeVenue && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  navigate(
                    isOwnerMode
                      ? '/?table=Table+1'
                      : `/m/${encodeURIComponent(activeVenue.slug)}?table=Table+1`
                  )
                }
              >
                <ExternalLink size={15} />
                Open Customer Menu
              </button>
            )}
            {!isOwnerMode && (
              <button type="button" className="btn btn-dark" onClick={() => setCreatingVenue(true)}>
                <Plus size={16} />
                Add Restaurant
              </button>
            )}
            <button type="button" className="btn btn-outline" onClick={handleLogout}>
              <LogOut size={15} />
              Lock
            </button>
          </div>
        </div>

        {/* Master Admin: Venue Switcher & Owner Panel Handoff Bar */}
        {!isOwnerMode && (
          <div className="card no-print" style={{ padding: 14, marginBottom: 18, display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {venues.map((v) => {
                const vAcc = getVenueTheme(v.themeId, v.accentColor).accent;
                const isSelected = selectedSlug === v.slug;
                return (
                  <button
                    key={v.slug}
                    type="button"
                    className={`chip ${isSelected ? 'active' : ''}`}
                    style={isSelected ? { background: vAcc, color: '#fff' } : {}}
                    onClick={() => setSelectedSlug(v.slug)}
                  >
                    <span>{v.emoji}</span>
                    <span>{v.name}</span>
                  </button>
                );
              })}
            </div>

            {activeVenue?.ownerPasscode && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: '#F8FAFC',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                  fontSize: '0.82rem',
                }}
              >
                <div>
                  <strong>Give this Panel to {activeVenue.name} Owner:</strong>{' '}
                  <span style={{ color: 'var(--ink-muted)' }}>
                    Passcode <strong style={{ color: '#18181b' }}>{activeVenue.ownerPasscode}</strong>
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => copyText('owner-url', ownerShareUrl)}
                  >
                    {copiedId === 'owner-url' ? <Check size={13} /> : <Copy size={13} />}
                    {copiedId === 'owner-url' ? 'Copied Owner Link' : 'Copy Owner Link'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-dark btn-sm"
                    onClick={() =>
                      navigate(`/owner/${encodeURIComponent(activeVenue.slug)}?code=${encodeURIComponent(activeVenue.ownerPasscode)}`)
                    }
                  >
                    Open Owner View
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {statusMsg && (
          <div
            className="no-print"
            style={{
              marginBottom: 16,
              padding: '11px 14px',
              borderRadius: 12,
              background: '#ecfdf5',
              border: '1px solid #a7f3d0',
              color: '#065f46',
              fontWeight: 600,
              fontSize: '0.88rem',
            }}
          >
            {statusMsg}
          </div>
        )}

        {errorMsg && (
          <div
            className="no-print"
            style={{
              marginBottom: 16,
              padding: '11px 14px',
              borderRadius: 12,
              background: '#fff1f2',
              border: '1px solid #fecdd3',
              color: '#9f1239',
              fontWeight: 600,
              fontSize: '0.88rem',
            }}
          >
            {errorMsg}
          </div>
        )}

        {activeVenue && (
          <>
            {/* Navigation Tabs */}
            <div className="no-print" style={{ display: 'flex', gap: 8, marginBottom: 18, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`chip ${tab === 'orders' ? 'active' : ''}`}
                style={tab === 'orders' ? { background: '#18181b' } : {}}
                onClick={() => setTab('orders')}
              >
                <Receipt size={14} />
                Orders & Today&apos;s Special ({orders.length})
              </button>
              <button
                type="button"
                className={`chip ${tab === 'menu' ? 'active' : ''}`}
                style={tab === 'menu' ? { background: '#18181b' } : {}}
                onClick={() => setTab('menu')}
              >
                <UtensilsCrossed size={14} />
                Dishes, Photos & Toppings ({bundle.menuItems.length})
              </button>
              <button
                type="button"
                className={`chip ${tab === 'style' ? 'active' : ''}`}
                style={tab === 'style' ? { background: '#18181b' } : {}}
                onClick={() => setTab('style')}
              >
                <Palette size={14} />
                Colors, Themes & Branding
              </button>
              <button
                type="button"
                className={`chip ${tab === 'qr' ? 'active' : ''}`}
                style={tab === 'qr' ? { background: '#18181b' } : {}}
                onClick={() => setTab('qr')}
              >
                <QrCode size={14} />
                Menu QR Code
              </button>
            </div>

            {/* TAB 1: ORDERS, TODAY'S SPECIAL & DISH ANALYTICS */}
            {tab === 'orders' && analytics && (
              <div style={{ display: 'grid', gap: 18 }}>
                {/* KPI Cards + Today's Special Highlight */}
                <div className="grid-2" style={{ alignItems: 'stretch' }}>
                  <div
                    className="card"
                    style={{
                      padding: 18,
                      borderColor: activeAccent,
                      background: 'linear-gradient(135deg, #fff 0%, #fffbeb 100%)',
                      display: 'grid',
                      gap: 12,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                      {analytics.todaysSpecial ? (
                        <>
                          {analytics.todaysSpecial.image ? (
                            <img
                              src={analytics.todaysSpecial.image}
                              alt={analytics.todaysSpecial.name}
                              style={{ width: 70, height: 70, borderRadius: 14, objectFit: 'cover', flexShrink: 0 }}
                            />
                          ) : (
                            <div
                              style={{
                                width: 70,
                                height: 70,
                                borderRadius: 14,
                                background: '#fef3c7',
                                display: 'grid',
                                placeItems: 'center',
                                color: '#b45309',
                                flexShrink: 0,
                              }}
                            >
                              <Crown size={26} />
                            </div>
                          )}
                          <div style={{ flex: 1 }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.72rem', fontWeight: 800, color: '#b45309', textTransform: 'uppercase' }}>
                              <Crown size={14} />
                              Today&apos;s Special ({analytics.todaysSpecial.isManual ? 'Chosen by Owner' : 'Auto: Most Sold Today'})
                            </div>
                            <div style={{ fontWeight: 800, fontSize: '1.1rem', marginTop: 3 }}>
                              {analytics.todaysSpecial.name}
                            </div>
                            <div style={{ fontSize: '0.83rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                              <strong>{analytics.todaysSpecial.soldToday}</strong> sold today •{' '}
                              <strong style={{ color: '#16a34a' }}>
                                {formatINR(analytics.todaysSpecial.revenueToday)}
                              </strong>
                            </div>
                          </div>
                        </>
                      ) : (
                        <div style={{ color: 'var(--ink-muted)', fontSize: '0.88rem' }}>
                          <strong>Today&apos;s Special</strong> — pick a dish below or let it highlight today&apos;s most-sold dish automatically.
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="label" style={{ marginBottom: 4 }}>
                        Choose Today&apos;s Special for Customer Menu
                      </label>
                      <select
                        className="select"
                        style={{ background: '#fff' }}
                        value={analytics.todaysSpecialItemId || ''}
                        onChange={(e) => handleSetTodaysSpecial(e.target.value)}
                      >
                        <option value="">Auto (Most Sold Dish Today)</option>
                        {bundle.menuItems.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({formatINR(m.price)})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid-3" style={{ gap: 10 }}>
                    <div className="card" style={{ padding: 16 }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--ink-muted)', fontWeight: 700 }}>Orders Today</div>
                      <div style={{ fontSize: '1.6rem', fontWeight: 800, marginTop: 4 }}>{analytics.todayOrdersCount}</div>
                    </div>
                    <div className="card" style={{ padding: 16 }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--ink-muted)', fontWeight: 700 }}>Revenue Today</div>
                      <div style={{ fontSize: '1.45rem', fontWeight: 800, marginTop: 4, color: '#16a34a' }}>
                        {formatINR(analytics.todayRevenue)}
                      </div>
                    </div>
                    <div className="card" style={{ padding: 16 }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--ink-muted)', fontWeight: 700 }}>Cancelled</div>
                      <div style={{ fontSize: '1.6rem', fontWeight: 800, marginTop: 4, color: '#be123c' }}>
                        {analytics.cancelledTodayCount}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Live Orders + Dish Tracking Split */}
                <div className="grid-2" style={{ alignItems: 'start' }}>
                  {/* Live Orders List */}
                  <div className="card" style={{ padding: 18, display: 'grid', gap: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <h2 style={{ margin: 0, fontSize: '1.12rem', display: 'flex', alignItems: 'center', gap: 7 }}>
                        <ChefHat size={18} />
                        Live Orders ({orders.length})
                      </h2>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => {
                            const chefUrl = isOwnerMode
                              ? `${window.location.origin}/chef`
                              : `${window.location.origin}/chef/${encodeURIComponent(selectedSlug)}`;
                            navigator.clipboard?.writeText(chefUrl);
                            flash(`Copied Chef Orders link: ${chefUrl}`);
                          }}
                        >
                          <Copy size={13} />
                          Copy Chef Link
                        </button>
                        <span className="badge" style={{ background: '#ecfdf5', color: '#065f46' }}>
                          Auto-syncing
                        </span>
                      </div>
                    </div>

                    {orders.length === 0 ? (
                      <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-muted)' }}>
                        No orders yet.
                      </div>
                    ) : (
                      orders.map((order) => {
                        return (
                          <div
                            key={order.id}
                            style={{
                              padding: 13,
                              borderRadius: 14,
                              border: '1px solid var(--border)',
                              background: '#fff',
                              display: 'grid',
                              gap: 8,
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <div>
                                <span style={{ fontWeight: 800, fontSize: '1rem' }}>
                                  #{order.orderNumber}
                                </span>{' '}
                                <span className="badge" style={{ background: '#18181b', color: '#fff' }}>
                                  {order.tableLabel}
                                </span>{' '}
                                <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                                  {order.customerName}
                                </span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, position: 'relative' }}>
                                <span className="badge" style={{ textTransform: 'uppercase' }}>
                                  {order.status}
                                </span>
                                <span className="badge">
                                  {order.paymentMethod === 'whatsapp'
                                    ? 'WhatsApp Order'
                                    : order.paymentMethod === 'qr_at_restro'
                                      ? 'QR Pay at Restro'
                                      : 'WhatsApp Order'}
                                </span>
                                <strong style={{ fontSize: '0.95rem' }}>{formatINR(order.total)}</strong>
                                {order.status !== 'cancelled' && (
                                  <>
                                    <button
                                      type="button"
                                      aria-label={`Order #${order.orderNumber} actions`}
                                      onClick={() =>
                                        setOpenOrderMenuId((prev) => (prev === order.id ? null : order.id))
                                      }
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
                                      <MoreVertical size={16} />
                                    </button>
                                    {openOrderMenuId === order.id && (
                                      <div
                                        style={{
                                          position: 'absolute',
                                          top: '100%',
                                          right: 0,
                                          marginTop: 4,
                                          minWidth: 142,
                                          background: '#fff',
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
                                            setOpenOrderMenuId(null);
                                            handleOrderStatus(order.id, 'cancelled');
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
                                            textAlign: 'left',
                                            cursor: 'pointer',
                                          }}
                                        >
                                          Cancel Order
                                        </button>
                                      </div>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>

                            <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', display: 'grid', gap: 3 }}>
                              {order.items.map((line, idx) => (
                                <div key={idx}>
                                  <strong style={{ color: 'var(--ink)' }}>
                                    {line.quantity}× {line.name}
                                  </strong>
                                  {line.variantName && <span> ({line.variantName})</span>}
                                  {line.addons?.length > 0 && (
                                    <span> + {line.addons.map((a) => a.name).join(', ')}</span>
                                  )}
                                  {line.instructions && (
                                    <span style={{ color: '#c2410c', fontWeight: 600 }}>
                                      {' '}
                                      — “{line.instructions}”
                                    </span>
                                  )}
                                </div>
                              ))}
                              {order.orderNote && (
                                <div style={{ color: '#be123c', fontWeight: 700 }}>
                                  Order Note: {order.orderNote}
                                </div>
                              )}
                            </div>

                            {order.status !== 'cancelled' && (
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                {['confirmed', 'preparing', 'ready', 'served'].map((st) => (
                                  <button
                                    key={st}
                                    type="button"
                                    className={`btn btn-sm ${order.status === st ? 'btn-dark' : 'btn-outline'}`}
                                    style={{ textTransform: 'capitalize' }}
                                    onClick={() => handleOrderStatus(order.id, st)}
                                  >
                                    {st}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Dish Performance Tracker */}
                  <div className="card" style={{ padding: 18, display: 'grid', gap: 10 }}>
                    <h2 style={{ margin: 0, fontSize: '1.12rem', display: 'flex', alignItems: 'center', gap: 7 }}>
                      <BarChart3 size={18} />
                      Dish Sales Tracker
                    </h2>
                    {analytics.dishStats.map((d, idx) => (
                      <div
                        key={d.menuItemId}
                        style={{
                          padding: 11,
                          borderRadius: 12,
                          border: '1px solid var(--border)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <img
                            src={d.image || '/images/bistro-dish.jpg'}
                            alt={d.name}
                            style={{ width: 42, height: 42, borderRadius: 9, objectFit: 'cover' }}
                          />
                          <div>
                            <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                              {idx === 0 && d.soldToday > 0 ? '👑 ' : ''}
                              {d.name}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                              {d.category} • {formatINR(d.price)}
                            </div>
                          </div>
                        </div>

                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontWeight: 800, fontSize: '0.88rem' }}>
                            {d.soldToday} today
                          </div>
                          <div style={{ fontSize: '0.75rem', color: '#16a34a', fontWeight: 700 }}>
                            {formatINR(d.revenueToday)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: CATEGORIES, DISHES, PHOTO UPLOAD, VARIANTS & TOPPINGS */}
            {tab === 'menu' && (
              <div style={{ display: 'grid', gap: 16 }}>
                {/* Simple Category Manager */}
                <div className="card" style={{ padding: 18, display: 'grid', gap: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <h2 style={{ margin: 0, fontSize: '1.08rem' }}>
                      Menu Categories ({venueCategories.length})
                    </h2>
                    <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                      Add categories here, then pick one when adding dishes below
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {venueCategories.map((cat) => (
                      <span
                        key={cat}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '6px 10px',
                          borderRadius: 99,
                          background: 'var(--surface-muted)',
                          border: '1px solid var(--border)',
                          fontSize: '0.84rem',
                          fontWeight: 700,
                        }}
                      >
                        {cat}
                        {venueCategories.length > 1 && (
                          <button
                            type="button"
                            aria-label={`Remove category ${cat}`}
                            onClick={() => handleRemoveCategory(cat)}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              padding: 0,
                              display: 'grid',
                              placeItems: 'center',
                              color: '#be123c',
                              cursor: 'pointer',
                            }}
                          >
                            <X size={14} />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>

                  <form onSubmit={handleAddCategory} style={{ display: 'flex', gap: 8, maxWidth: 460 }}>
                    <input
                      className="input"
                      placeholder="New category name (e.g. Desserts)"
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                    />
                    <button type="submit" className="btn btn-dark btn-sm" style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
                      <Plus size={14} />
                      Add Category
                    </button>
                  </form>
                </div>

                <div className="grid-2" style={{ alignItems: 'start' }}>
                <form className="card" style={{ padding: 20, display: 'grid', gap: 12 }} onSubmit={handleAddDish}>
                  <h2 style={{ margin: 0, fontSize: '1.12rem' }}>Add Dish & Photo</h2>

                  <div>
                    <label className="label">Dish Name</label>
                    <input
                      className="input"
                      required
                      value={newItem.name}
                      onChange={(e) => setNewItem({ ...newItem, name: e.target.value })}
                    />
                  </div>

                  <div className="grid-2">
                    <div>
                      <label className="label">Category</label>
                      <select
                        className="select"
                        required
                        value={venueCategories.includes(newItem.category) ? newItem.category : venueCategories[0]}
                        onChange={(e) => setNewItem({ ...newItem, category: e.target.value })}
                      >
                        {venueCategories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="label">Base Price (₹ INR)</label>
                      <input
                        className="input"
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={newItem.price}
                        onChange={(e) => setNewItem({ ...newItem, price: e.target.value })}
                      />
                    </div>
                  </div>

                  <PhotoUploaderField
                    label="Dish Photo (Upload from Device or Paste URL)"
                    value={newItem.image}
                    onChange={(url) => setNewItem({ ...newItem, image: url })}
                    uploading={uploadingPhoto}
                    uploadError={uploadError}
                    onUploadFile={(file) =>
                      handleUploadImage(file, (url) => setNewItem((p) => ({ ...p, image: url })))
                    }
                  />

                  <div>
                    <label className="label">Description</label>
                    <textarea
                      className="textarea"
                      rows={2}
                      value={newItem.description}
                      onChange={(e) => setNewItem({ ...newItem, description: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="label">Prep Time (mins)</label>
                    <input
                      className="input"
                      type="number"
                      min="1"
                      max="120"
                      value={newItem.prepMinutes}
                      onChange={(e) => setNewItem({ ...newItem, prepMinutes: e.target.value })}
                    />
                  </div>

                  <OptionListEditor
                    label="Size Variants"
                    namePlaceholder="Type size (e.g. Medium) & press Enter"
                    priceLabel="Extra Money (₹)"
                    items={newItem.variants}
                    priceKey="priceDelta"
                    onChange={(variants) => setNewItem({ ...newItem, variants })}
                  />

                  <OptionListEditor
                    label="Extra Toppings / Add-ons"
                    namePlaceholder="Type topping (e.g. Extra Cheese) & press Enter"
                    priceLabel="Additional Price (₹)"
                    items={newItem.addons}
                    priceKey="price"
                    onChange={(addons) => setNewItem({ ...newItem, addons })}
                  />

                  <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`chip ${newItem.isVeg ? 'active' : ''}`}
                      style={newItem.isVeg ? { background: '#16a34a' } : {}}
                      onClick={() => setNewItem({ ...newItem, isVeg: !newItem.isVeg })}
                    >
                      {newItem.isVeg ? 'Pure Veg' : 'Non-Veg'}
                    </button>
                    <button
                      type="button"
                      className={`chip ${newItem.popular ? 'active' : ''}`}
                      style={newItem.popular ? { background: '#d97706' } : {}}
                      onClick={() => setNewItem({ ...newItem, popular: !newItem.popular })}
                    >
                      <Sparkles size={12} /> Bestseller
                    </button>
                    {DIETARY_OPTIONS.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        className={`chip ${newItem.dietary.includes(d.id) ? 'active' : ''}`}
                        onClick={() => toggleDietary(d.id, setNewItem)}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>

                  <button type="submit" className="btn btn-dark">
                    <Plus size={16} />
                    Add Dish
                  </button>
                </form>

                <div className="card" style={{ padding: 18, display: 'grid', gap: 10 }}>
                  <h2 style={{ margin: '0 0 4px', fontSize: '1.12rem' }}>
                    Current Menu ({bundle.menuItems.length})
                  </h2>

                  {bundle.menuItems.map((item) => {
                    const isSpecial = analytics?.todaysSpecialItemId === item.id;
                    return (
                      <div
                        key={item.id}
                        style={{
                          padding: 12,
                          borderRadius: 14,
                          border: `1px solid ${isSpecial ? activeAccent : 'var(--border)'}`,
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 180 }}>
                          {item.image ? (
                            <img
                              src={item.image}
                              alt={item.name}
                              style={{ width: 52, height: 52, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
                            />
                          ) : (
                            <div
                              style={{
                                width: 52,
                                height: 52,
                                borderRadius: 10,
                                background: 'var(--surface-muted)',
                                display: 'grid',
                                placeItems: 'center',
                                color: 'var(--ink-muted)',
                                flexShrink: 0,
                              }}
                            >
                              <UtensilsCrossed size={18} />
                            </div>
                          )}
                          <div>
                            <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>
                              {item.name} • {formatINR(item.price)}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                              {item.category} • {(item.addons || []).length} toppings • {(item.variants || []).length} sizes
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className={`btn btn-sm ${isSpecial ? 'btn-dark' : 'btn-outline'}`}
                            onClick={() => handleSetTodaysSpecial(isSpecial ? '' : item.id)}
                            title={isSpecial ? "Unpin Today's Special" : "Set as Today's Special"}
                          >
                            <Crown size={13} />
                            {isSpecial ? 'Special' : 'Set Special'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => {
                              setModalError('');
                              setUploadError('');
                              setEditingItem({
                                ...item,
                                dietary: item.dietary || [],
                                variants: Array.isArray(item.variants) ? item.variants : [],
                                addons: Array.isArray(item.addons) ? item.addons : [],
                              });
                            }}
                          >
                            <Pencil size={13} />
                            Edit
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${item.available ? 'btn-outline' : 'btn-danger-soft'}`}
                            onClick={() => handleToggleAvailable(item)}
                          >
                            {item.available ? 'Available' : 'Unavailable'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleDeleteDish(item.id)}
                            aria-label={`Delete ${item.name}`}
                          >
                            <Trash2 size={15} color="#be123c" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                </div>
              </div>
            )}

            {/* TAB 3: COLORS, THEMES, COVER PHOTO & LAYOUT STYLE */}
            {tab === 'style' && venueForm && (
              <form className="card" style={{ padding: 22, display: 'grid', gap: 18, maxWidth: 920 }} onSubmit={handleSaveStyleAndVenue}>
                <h2 style={{ margin: 0, fontSize: '1.18rem' }}>
                  Colors, Themes & Restaurant Branding
                </h2>

                <div className="grid-2">
                  <div>
                    <label className="label">Restaurant / Café Name</label>
                    <input
                      className="input"
                      required
                      value={venueForm.name}
                      onChange={(e) => setVenueForm({ ...venueForm, name: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label">Emoji / Icon</label>
                    <input
                      className="input"
                      value={venueForm.emoji}
                      onChange={(e) => setVenueForm({ ...venueForm, emoji: e.target.value })}
                    />
                  </div>
                </div>

                <PhotoUploaderField
                  label="Restaurant Cover Banner Photo"
                  value={venueForm.coverImage}
                  onChange={(url) => setVenueForm({ ...venueForm, coverImage: url })}
                  uploading={uploadingPhoto}
                  uploadError={uploadError}
                  onUploadFile={(file) =>
                    handleUploadImage(file, (url) =>
                      setVenueForm((p) => ({ ...p, coverImage: url }))
                    )
                  }
                />

                <div className="grid-2">
                  <div>
                    <label className="label">Tagline</label>
                    <input
                      className="input"
                      value={venueForm.tagline}
                      onChange={(e) => setVenueForm({ ...venueForm, tagline: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label">Address</label>
                    <input
                      className="input"
                      value={venueForm.address}
                      onChange={(e) => setVenueForm({ ...venueForm, address: e.target.value })}
                    />
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                    <label className="label" style={{ margin: 0 }}>1. Color Palette Preset</label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.82rem', fontWeight: 700 }}>
                      Accent Color:
                      <input
                        type="color"
                        value={venueForm.accentColor}
                        onChange={(e) => setVenueForm({ ...venueForm, accentColor: e.target.value })}
                        style={{ width: 34, height: 28, borderRadius: 8, border: '1px solid var(--border)', padding: 2 }}
                      />
                    </label>
                  </div>

                  <div className="grid-3" style={{ gap: 10 }}>
                    {VENUE_THEMES.map((t) => {
                      const selected = venueForm.themeId === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() =>
                            setVenueForm({ ...venueForm, themeId: t.id, accentColor: t.accent })
                          }
                          style={{
                            textAlign: 'left',
                            padding: 12,
                            borderRadius: 14,
                            background: t.bg,
                            color: t.ink,
                            border: `2px solid ${selected ? t.accent : t.border}`,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                            <div style={{ display: 'flex', gap: 4 }}>
                              <span style={{ width: 15, height: 15, borderRadius: 99, background: t.accent }} />
                              <span style={{ width: 15, height: 15, borderRadius: 99, background: t.surface, border: '1px solid rgba(0,0,0,0.15)' }} />
                              <span style={{ width: 15, height: 15, borderRadius: 99, background: t.ink }} />
                            </div>
                            <span style={{ fontSize: '0.68rem', fontWeight: 700, opacity: 0.8 }}>{t.badge}</span>
                          </div>
                          <div style={{ fontWeight: 800, fontSize: '0.85rem' }}>{t.name}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid-2">
                  <div>
                    <label className="label">2. Typography Mood</label>
                    <select
                      className="select"
                      value={venueForm.fontStyle}
                      onChange={(e) => setVenueForm({ ...venueForm, fontStyle: e.target.value })}
                    >
                      {FONT_STYLES.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label">3. Card & Button Corners</label>
                    <select
                      className="select"
                      value={venueForm.radiusStyle}
                      onChange={(e) => setVenueForm({ ...venueForm, radiusStyle: e.target.value })}
                    >
                      {RADIUS_STYLES.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid-2">
                  <div>
                    <label className="label">Tables / Pickup Stations (comma-separated)</label>
                    <input
                      className="input"
                      value={venueForm.tablesText}
                      onChange={(e) => setVenueForm({ ...venueForm, tablesText: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label">Owner WhatsApp Number (for order alerts)</label>
                    <input
                      className="input"
                      placeholder="8200820250"
                      value={venueForm.whatsappNumber || ''}
                      onChange={(e) => setVenueForm({ ...venueForm, whatsappNumber: e.target.value })}
                    />
                  </div>
                </div>

                {!isOwnerMode && (
                  <div>
                    <label className="label">Owner Panel Passcode</label>
                    <input
                      className="input"
                      value={venueForm.ownerPasscode}
                      onChange={(e) => setVenueForm({ ...venueForm, ownerPasscode: e.target.value })}
                    />
                  </div>
                )}

                <div>
                  <button type="submit" className="btn btn-dark">
                    <Save size={16} />
                    Save Style & Details
                  </button>
                </div>
              </form>
            )}

            {/* TAB 4: MENU QR CODE */}
            {tab === 'qr' && (
              <div style={{ display: 'grid', gap: 16, maxWidth: 420 }}>
                <div className="card no-print" style={{ padding: 16, display: 'grid', gap: 10 }}>
                  <label className="label" style={{ margin: 0 }}>Select Table for QR</label>
                  <select
                    className="select"
                    value={qrTable}
                    onChange={(e) => setQrTable(e.target.value)}
                  >
                    <option value="">General Menu QR</option>
                    {(activeVenue.tables || []).map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-dark btn-sm" onClick={() => window.print()}>
                      <Printer size={14} />
                      Print QR Card
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => copyText('qr-url', menuUrl)}
                    >
                      {copiedId === 'qr-url' ? <Check size={14} /> : <Copy size={14} />}
                      {copiedId === 'qr-url' ? 'Copied Link' : 'Copy Menu Link'}
                    </button>
                  </div>
                </div>

                <QrCodeBox
                  url={menuUrl}
                  title={`${activeVenue.emoji} ${activeVenue.name}`}
                  subtitle={qrTable ? `Scan for Menu • ${qrTable}` : 'Scan to View Mobile Menu'}
                  accentColor={activeAccent}
                  size={220}
                />
              </div>
            )}
          </>
        )}
      </div>

      {/* EDIT DISH MODAL */}
      {editingItem && (
        <div className="sheet-backdrop" style={{ alignItems: 'center', padding: 16 }} onClick={() => setEditingItem(null)}>
          <div className="card" style={{ width: '100%', maxWidth: 540, maxHeight: '88dvh', overflowY: 'auto', padding: 22 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Edit Dish, Photo & INR Price</h2>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingItem(null)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveEditedDish} style={{ display: 'grid', gap: 12 }}>
              <div>
                <label className="label">Dish Name</label>
                <input
                  className="input"
                  required
                  value={editingItem.name}
                  onChange={(e) => setEditingItem({ ...editingItem, name: e.target.value })}
                />
              </div>

              <div className="grid-2">
                <div>
                  <label className="label">Category</label>
                  <select
                    className="select"
                    required
                    value={editingItem.category}
                    onChange={(e) => setEditingItem({ ...editingItem, category: e.target.value })}
                  >
                    {venueCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                    {editingItem.category && !venueCategories.includes(editingItem.category) && (
                      <option value={editingItem.category}>{editingItem.category}</option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="label">Base Price (₹ INR)</label>
                  <input
                    className="input"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={editingItem.price}
                    onChange={(e) => setEditingItem({ ...editingItem, price: e.target.value })}
                  />
                </div>
              </div>

              <PhotoUploaderField
                label="Dish Photo"
                value={editingItem.image}
                onChange={(url) => setEditingItem({ ...editingItem, image: url })}
                uploading={uploadingPhoto}
                uploadError={uploadError}
                onUploadFile={(file) =>
                  handleUploadImage(file, (url) =>
                    setEditingItem((p) => (p ? { ...p, image: url } : p))
                  )
                }
              />

              <div>
                <label className="label">Description</label>
                <textarea
                  className="textarea"
                  rows={2}
                  value={editingItem.description || ''}
                  onChange={(e) => setEditingItem({ ...editingItem, description: e.target.value })}
                />
              </div>

              <div>
                <label className="label">Prep Time (mins)</label>
                <input
                  className="input"
                  type="number"
                  min="1"
                  max="120"
                  value={editingItem.prepMinutes}
                  onChange={(e) => setEditingItem({ ...editingItem, prepMinutes: e.target.value })}
                />
              </div>

              <OptionListEditor
                label="Size Variants"
                namePlaceholder="Type size (e.g. Medium) & press Enter"
                priceLabel="Extra Money (₹)"
                items={editingItem.variants || []}
                priceKey="priceDelta"
                onChange={(variants) => setEditingItem({ ...editingItem, variants })}
              />

              <OptionListEditor
                label="Extra Toppings / Add-ons"
                namePlaceholder="Type topping (e.g. Extra Cheese) & press Enter"
                priceLabel="Additional Price (₹)"
                items={editingItem.addons || []}
                priceKey="price"
                onChange={(addons) => setEditingItem({ ...editingItem, addons })}
              />

              <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`chip ${editingItem.isVeg ? 'active' : ''}`}
                  style={editingItem.isVeg ? { background: '#16a34a' } : {}}
                  onClick={() => setEditingItem({ ...editingItem, isVeg: !editingItem.isVeg })}
                >
                  {editingItem.isVeg ? 'Pure Veg' : 'Non-Veg'}
                </button>
                <button
                  type="button"
                  className={`chip ${editingItem.popular ? 'active' : ''}`}
                  style={editingItem.popular ? { background: '#d97706' } : {}}
                  onClick={() => setEditingItem({ ...editingItem, popular: !editingItem.popular })}
                >
                  Bestseller
                </button>
                {DIETARY_OPTIONS.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    className={`chip ${(editingItem.dietary || []).includes(d.id) ? 'active' : ''}`}
                    onClick={() => toggleDietary(d.id, setEditingItem)}
                  >
                    {d.label}
                  </button>
                ))}
              </div>

              {modalError && (
                <div style={{ color: '#be123c', fontSize: '0.84rem', fontWeight: 600 }}>
                  {modalError}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button type="button" className="btn btn-outline" onClick={() => setEditingItem(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-dark">
                  <Save size={15} />
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATE RESTAURANT MODAL */}
      {creatingVenue && (
        <div className="sheet-backdrop" style={{ alignItems: 'center', padding: 16 }} onClick={() => setCreatingVenue(false)}>
          <div className="card" style={{ width: '100%', maxWidth: 520, maxHeight: '88dvh', overflowY: 'auto', padding: 22 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <Store size={20} />
              <h2 style={{ margin: 0, fontSize: '1.18rem' }}>New Restaurant Menu</h2>
            </div>

            <form onSubmit={handleCreateVenue} style={{ display: 'grid', gap: 12 }}>
              <div className="grid-2">
                <div>
                  <label className="label">Name</label>
                  <input
                    className="input"
                    required
                    value={newVenue.name}
                    onChange={(e) => setNewVenue({ ...newVenue, name: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label">Emoji</label>
                  <input
                    className="input"
                    value={newVenue.emoji}
                    onChange={(e) => setNewVenue({ ...newVenue, emoji: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <label className="label">Tagline</label>
                <input
                  className="input"
                  value={newVenue.tagline}
                  onChange={(e) => setNewVenue({ ...newVenue, tagline: e.target.value })}
                />
              </div>

              <div>
                <label className="label">Color Theme</label>
                <select
                  className="select"
                  value={newVenue.themeId}
                  onChange={(e) => {
                    const t = VENUE_THEMES.find((x) => x.id === e.target.value);
                    setNewVenue({
                      ...newVenue,
                      themeId: e.target.value,
                      accentColor: t?.accent || newVenue.accentColor,
                    });
                  }}
                >
                  {VENUE_THEMES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label">Tables (comma-separated)</label>
                <input
                  className="input"
                  value={newVenue.tablesText}
                  onChange={(e) => setNewVenue({ ...newVenue, tablesText: e.target.value })}
                />
              </div>

              {modalError && (
                <div style={{ color: '#be123c', fontSize: '0.84rem', fontWeight: 600 }}>
                  {modalError}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button type="button" className="btn btn-outline" onClick={() => setCreatingVenue(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-dark">
                  Create Restaurant Menu
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
