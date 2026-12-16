import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Clock, MapPin, Star, UtensilsCrossed } from 'lucide-react';
import { api } from '../api';
import { getVenueTheme } from '../themes';

export function PublicDirectory({ navigate }) {
  const [venues, setVenues] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .listMenus()
      .then((d) => setVenues(d.venues || []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="mobile-viewport-bg" style={{ background: '#090807', color: '#FAF6F0' }}>
      <div className="mobile-app-shell" style={{ background: '#090807', padding: '24px 16px 48px', borderColor: '#262018' }}>
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          style={{ textAlign: 'center', marginBottom: 24 }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '5px 12px',
              borderRadius: 99,
              border: '1px solid rgba(229,184,105,0.35)',
              background: 'rgba(229,184,105,0.08)',
              color: '#E5B869',
              fontSize: '0.72rem',
              fontWeight: 700,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              marginBottom: 12,
            }}
          >
            <UtensilsCrossed size={12} />
            Digital Table Menus
          </div>
          <h1
            style={{
              margin: '0 0 6px',
              fontSize: '1.75rem',
              fontFamily: "'Cormorant Garamond', Georgia, serif",
              fontWeight: 700,
            }}
          >
            Select a Restaurant Menu
          </h1>
          <p style={{ margin: 0, fontSize: '0.86rem', color: '#B5ACA0' }}>
            Each restaurant features its own custom theme, layout & INR (₹) menu
          </p>
        </motion.div>

        {loading ? (
          <div style={{ textAlign: 'center', padding: 40, color: '#B5ACA0' }}>Loading menus...</div>
        ) : (
          <div style={{ display: 'grid', gap: 14 }}>
            {venues.map((venue, idx) => {
              const theme = getVenueTheme(venue.themeId, venue.accentColor);
              return (
                <motion.button
                  key={venue.slug}
                  type="button"
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.06 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() =>
                    navigate(
                      `/m/${encodeURIComponent(venue.slug)}?table=${encodeURIComponent(venue.tables?.[0] || 'Table 1')}`
                    )
                  }
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: 0,
                    borderRadius: 20,
                    overflow: 'hidden',
                    border: `1px solid ${theme.border}`,
                    background: theme.surface,
                    color: theme.ink,
                    boxShadow: '0 14px 34px rgba(0,0,0,0.35)',
                  }}
                >
                  <div style={{ position: 'relative', height: 112, overflow: 'hidden' }}>
                    <img
                      src={venue.coverImage || '/images/bistro-dish.jpg'}
                      alt={venue.name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background: 'linear-gradient(to top, rgba(0,0,0,0.72), transparent)',
                      }}
                    />
                    <span
                      style={{
                        position: 'absolute',
                        top: 10,
                        right: 10,
                        padding: '4px 9px',
                        borderRadius: 99,
                        background: '#16a34a',
                        color: '#fff',
                        fontSize: '0.75rem',
                        fontWeight: 800,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      {venue.rating || 4.8} <Star size={11} fill="#fff" color="#fff" />
                    </span>
                    <div
                      style={{
                        position: 'absolute',
                        bottom: 10,
                        left: 12,
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: '1.12rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <span>{venue.emoji}</span>
                      <span>{venue.name}</span>
                    </div>
                  </div>

                  <div style={{ padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <div>
                      <div style={{ fontSize: '0.82rem', color: theme.inkMuted }}>{venue.tagline}</div>
                      <div style={{ display: 'flex', gap: 10, marginTop: 8, fontSize: '0.74rem', color: theme.inkMuted }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Clock size={11} />
                          {venue.prepEstimate || '12–18 mins'}
                        </span>
                        {venue.address && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <MapPin size={11} />
                            {venue.address.split(',')[0]}
                          </span>
                        )}
                      </div>
                    </div>

                    <span
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 99,
                        background: theme.accent,
                        color: '#fff',
                        display: 'grid',
                        placeItems: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <ArrowRight size={17} />
                    </span>
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
