// src/hooks/useDialog.jsx
// In-app replacement for window.confirm / window.prompt.
// Browser popups misbehave in desktop wrappers (Electron loses keyboard
// focus after them) and can't be styled — this renders inside the app.
//
// Usage in a page:
//   const { askConfirm, askText, dialog } = useDialog();
//   ...
//   if (!(await askConfirm({ title: 'Delete invoice?', message: '…', confirmText: 'Delete', danger: true }))) return;
//   const reason = await askText({ title: 'Cancel payment', label: 'Reason' }); // null if cancelled
//   ...
//   return <Layout>{dialog} …</Layout>;

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './dialog.css';

export default function useDialog() {
  const [state, setState] = useState(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const resolveRef = useRef(null);
  const inputRef = useRef(null);
  const okRef = useRef(null);
  const cancelRef = useRef(null);

  const open = useCallback((kind, opts) => new Promise((resolve) => {
    const o = typeof opts === 'string' ? { message: opts } : (opts || {});
    resolveRef.current = resolve;
    setValue(o.defaultValue || '');
    setError('');
    setState({ kind, ...o });
  }), []);

  const askConfirm = useCallback((opts) => open('confirm', opts), [open]);
  const askText = useCallback((opts) => open('text', opts), [open]);

  const close = (result) => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    setState(null);
    if (resolve) resolve(result);
  };

  const onOk = () => {
    if (state.kind === 'text') {
      const v = value.trim();
      if (state.required !== false && !v) {
        setError(`${state.label || 'This'} is required`);
        inputRef.current?.focus();
        return;
      }
      close(v);
    } else {
      close(true);
    }
  };
  const onCancel = () => close(state.kind === 'text' ? null : false);

  // Focus: the text box for questions; for dangerous actions the safe
  // button (so a stray Enter doesn't delete), otherwise the main button.
  useEffect(() => {
    if (!state) return;
    const t = setTimeout(() => {
      if (state.kind === 'text') inputRef.current?.focus();
      else if (state.danger) cancelRef.current?.focus();
      else okRef.current?.focus();
    }, 0);
    return () => clearTimeout(t);
  }, [state]);

  // If the page unmounts while a dialog is open, settle the promise
  useEffect(() => () => {
    if (resolveRef.current) resolveRef.current(null);
  }, []);

  const onKeyDown = (e) => {
    // Keep keys inside the dialog — page shortcuts (F2 save, Enter-to-next-
    // field) must not fire while it is open.
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
    else if (e.key === 'Enter' && state.kind === 'text' && e.target === inputRef.current && !state.multiline) {
      e.preventDefault(); onOk();
    } else if (e.key === 'Tab') {
      // Trap Tab within the dialog
      const nodes = [inputRef.current, cancelRef.current, okRef.current].filter(Boolean);
      const i = nodes.indexOf(document.activeElement);
      e.preventDefault();
      nodes[(i + (e.shiftKey ? nodes.length - 1 : 1)) % nodes.length]?.focus();
    } else if (e.key.startsWith('F') && e.key.length <= 3) {
      e.preventDefault();
    }
  };

  const dialog = state
    ? createPortal(
        <div className="app-dialog-backdrop" onMouseDown={onCancel}>
          <div
            className="app-dialog"
            role={state.danger ? 'alertdialog' : 'dialog'}
            aria-modal="true"
            aria-labelledby="app-dialog-title"
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={onKeyDown}
          >
            <h3 id="app-dialog-title" className="app-dialog-title">
              {state.title || (state.kind === 'text' ? 'Enter details' : 'Please confirm')}
            </h3>
            {state.message && <p className="app-dialog-message">{state.message}</p>}

            {state.kind === 'text' && (
              <label className="app-dialog-field">
                {state.label && <span>{state.label}{state.required !== false ? ' *' : ''}</span>}
                {state.multiline ? (
                  <textarea ref={inputRef} rows={3} maxLength={state.maxLength || 250} value={value}
                    placeholder={state.placeholder || ''}
                    onChange={(e) => { setValue(e.target.value); setError(''); }} />
                ) : (
                  <input ref={inputRef} maxLength={state.maxLength || 250} value={value}
                    placeholder={state.placeholder || ''}
                    onChange={(e) => { setValue(e.target.value); setError(''); }} />
                )}
                {error && <em className="app-dialog-error">{error}</em>}
              </label>
            )}

            <div className="app-dialog-actions">
              <button ref={cancelRef} type="button" className="app-dialog-btn" onClick={onCancel}>
                {state.cancelText || 'Cancel'}
              </button>
              <button ref={okRef} type="button"
                className={`app-dialog-btn ${state.danger ? 'app-dialog-btn-danger' : 'app-dialog-btn-primary'}`}
                onClick={onOk}>
                {state.confirmText || 'OK'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  return { askConfirm, askText, dialog };
}