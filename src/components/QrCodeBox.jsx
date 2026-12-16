import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';

export function QrCodeBox({ url, title, subtitle, size = 190, accentColor = '#18181b', showDownload = true }) {
  const [dataUrl, setDataUrl] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (!url) return;
    QRCode.toDataURL(url, {
      width: size * 2,
      margin: 2,
      color: { dark: '#18181b', light: '#ffffff' },
    })
      .then((res) => {
        if (!cancelled) setDataUrl(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [url, size]);

  function handleDownload() {
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    const safeName = (title || 'menu-qr').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    link.download = `${safeName}.png`;
    link.click();
  }

  return (
    <div
      className="card"
      style={{
        padding: 18,
        textAlign: 'center',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 10,
      }}
    >
      <div style={{ width: '100%', height: 5, borderRadius: 99, background: accentColor }} />
      {title && <div style={{ fontWeight: 800, fontSize: '1rem' }}>{title}</div>}
      {subtitle && <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>{subtitle}</div>}
      <div style={{ padding: 10, borderRadius: 14, background: '#fff', border: '1px solid var(--border)' }}>
        {dataUrl ? (
          <img src={dataUrl} alt={`QR code for ${title || url}`} width={size} height={size} style={{ display: 'block', borderRadius: 8 }} />
        ) : (
          <div style={{ width: size, height: size, display: 'grid', placeItems: 'center' }}>Generating...</div>
        )}
      </div>
      {showDownload && (
        <button type="button" className="btn btn-outline btn-sm no-print" onClick={handleDownload} disabled={!dataUrl}>
          <Download size={14} />
          Download PNG
        </button>
      )}
    </div>
  );
}
