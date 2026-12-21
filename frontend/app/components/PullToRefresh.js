'use client';
import './pull-to-refresh.css';

import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';

const PULL_THRESHOLD = 72;
const MAX_PULL = 112;
const PULL_DAMPING = 0.45;

function canStartPull(target) {
  if (typeof window === 'undefined') return false;
  if (window.scrollY > 0 || document.documentElement.scrollTop > 0) return false;
  if (!target || typeof target.closest !== 'function') return true;
  if (target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], .sidebar, .header-actions-sheet, .modal-backdrop')) {
    return false;
  }
  let el = target;
  while (el && el !== document.body && el !== document.documentElement) {
    const style = window.getComputedStyle(el);
    const overflowY = style.overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollTop > 0) {
      return false;
    }
    el = el.parentElement;
  }
  return true;
}

export default function PullToRefresh({ disabled = false, onRefresh }) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const stateRef = useRef({
    tracking: false,
    engaged: false,
    startX: 0,
    startY: 0,
    distance: 0,
    refreshing: false,
  });

  useEffect(() => {
    stateRef.current.refreshing = refreshing;
  }, [refreshing]);

  useEffect(() => {
    if (disabled) return undefined;

    const resetPull = () => {
      stateRef.current.tracking = false;
      stateRef.current.engaged = false;
      stateRef.current.distance = 0;
      setPullDistance(0);
    };

    const onTouchStart = (event) => {
      if (stateRef.current.refreshing || event.touches.length !== 1) return;
      if (document.body.classList.contains('mobile-nav-active')) return;
      if (!canStartPull(event.target)) return;
      const touch = event.touches[0];
      stateRef.current.tracking = true;
      stateRef.current.engaged = false;
      stateRef.current.startX = touch.clientX;
      stateRef.current.startY = touch.clientY;
      stateRef.current.distance = 0;
    };

    const onTouchMove = (event) => {
      if (!stateRef.current.tracking || stateRef.current.refreshing || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const dx = touch.clientX - stateRef.current.startX;
      const dy = touch.clientY - stateRef.current.startY;

      if (!stateRef.current.engaged) {
        if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || window.scrollY > 0) {
          resetPull();
          return;
        }
        stateRef.current.engaged = true;
      }

      if (dy <= 0) {
        resetPull();
        return;
      }

      const distance = Math.min(MAX_PULL, dy * PULL_DAMPING);
      stateRef.current.distance = distance;
      setPullDistance(distance);
      if (event.cancelable) event.preventDefault();
    };

    const onTouchEnd = () => {
      if (!stateRef.current.tracking) return;
      const shouldRefresh = stateRef.current.engaged && stateRef.current.distance >= PULL_THRESHOLD;
      stateRef.current.tracking = false;
      stateRef.current.engaged = false;

      if (!shouldRefresh) {
        stateRef.current.distance = 0;
        setPullDistance(0);
        return;
      }

      setRefreshing(true);
      setPullDistance(PULL_THRESHOLD);
      const result = onRefresh?.();
      if (result === false) {
        setRefreshing(false);
        stateRef.current.distance = 0;
        setPullDistance(0);
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', resetPull, { passive: true });

    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', resetPull);
    };
  }, [disabled, onRefresh]);

  if (pullDistance <= 0 && !refreshing) return null;

  const ready = pullDistance >= PULL_THRESHOLD;
  const progress = Math.min(1, pullDistance / PULL_THRESHOLD);
  const translateY = Math.round(pullDistance - 52);

  return (
    <div
      className={`pull-to-refresh${ready ? ' is-ready' : ''}${refreshing ? ' is-refreshing' : ''}`}
      style={{
        transform: `translate(-50%, ${translateY}px)`,
        opacity: refreshing ? 1 : Math.min(1, progress * 1.15),
      }}
      role="status"
      aria-live="polite"
    >
      <span
        className="pull-to-refresh-icon"
        style={refreshing ? undefined : { transform: `rotate(${Math.round(progress * 270)}deg)` }}
        aria-hidden="true"
      >
        <RefreshCw size={15} strokeWidth={2.2} />
      </span>
      <span>{refreshing ? 'Memuat ulang…' : ready ? 'Lepas untuk muat ulang' : 'Tarik untuk muat ulang'}</span>
    </div>
  );
}
