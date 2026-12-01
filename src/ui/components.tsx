import React, { useEffect, useState } from 'react';

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  id?: string;
}

/** Accessible on/off switch (a button with role="switch"). */
export function Switch({ checked, onChange, label, disabled, id }: SwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      disabled={disabled}
      className={`switch ${checked ? 'on' : ''}`}
      onClick={(event) => {
        event.stopPropagation();
        onChange(!checked);
      }}
    >
      <span className="switch-thumb" />
    </button>
  );
}

export interface ToastState {
  id: number;
  title: string;
  detail?: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

/** Bottom toast with an optional action (e.g. Undo) and a countdown bar. */
export function Toast({ toast, onDismiss }: { toast?: ToastState; onDismiss: () => void }) {
  const duration = toast?.durationMs ?? 6000;

  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = window.setTimeout(onDismiss, duration);
    return () => window.clearTimeout(timer);
  }, [toast?.id]);

  if (!toast) {
    return null;
  }

  return (
    <div className="toast" role="status" key={toast.id}>
      <div>
        <strong>{toast.title}</strong>
        {toast.detail && <span>{toast.detail}</span>}
      </div>
      {toast.actionLabel && toast.onAction && (
        <button
          className="btn ghost compact"
          type="button"
          onClick={() => {
            toast.onAction?.();
            onDismiss();
          }}
        >
          {toast.actionLabel}
        </button>
      )}
      <span className="toast-timer" style={{ animationDuration: `${duration}ms` }} />
    </div>
  );
}

/** Small button that copies text and briefly confirms. */
export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 1400);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <button
      className="btn ghost compact"
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
      }}
    >
      {copied ? 'Copied' : label}
    </button>
  );
}

export function MethodBadge({ method }: { method: string }) {
  return <span className={`method-badge method-${method.toLowerCase()}`}>{method}</span>;
}

export function statusClass(status?: number): string {
  if (typeof status !== 'number') {
    return 'status-none';
  }
  return `status-${Math.floor(status / 100)}xx`;
}
