'use client';
import { useState } from 'react';

export default function SafeImage({ src, srcSet, sizes, alt, style, className, eager, width, height }) {
  const [err, setErr] = useState(false);
  if (!src || err) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', width: '100%', height: '100%', background: 'var(--muted, #f1f5f9)', color: 'var(--muted-foreground, #94a3b8)', fontSize: 'var(--fs-sm)', textAlign: 'center', padding: 12, ...style }} className={className}>
        <span>Tanpa foto<br />{alt || ''}</span>
      </div>
    );
  }
  return <img src={src} srcSet={srcSet} sizes={sizes} alt={alt} width={width} height={height} loading={eager ? 'eager' : 'lazy'} decoding="async" fetchPriority={eager ? 'high' : undefined} style={style} className={className} onError={() => setErr(true)} />;
}
