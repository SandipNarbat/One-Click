import { useEffect } from 'react';

export default function useEnterNavigation(containerRef) {
  useEffect(() => {
    const container = containerRef?.current;
    if (!container) return;

    const handleKeyDown = (e) => {
      if (e.key !== 'Enter') return;

      const target = e.target;

      // Don't interfere with buttons
      if (
        target.tagName === 'BUTTON' ||
        target.tagName === 'TEXTAREA'
      ) {
        return;
      }

      // Don't interfere with Ctrl+Enter / Shift+Enter / Alt+Enter
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) {
        return;
      }

      const fields = Array.from(
        container.querySelectorAll(
          'input:not([disabled]):not([readonly]), select:not([disabled]), textarea:not([disabled])'
        )
      );

      const currentIndex = fields.indexOf(target);

      if (currentIndex === -1) return;

      e.preventDefault();

      const nextField = fields[currentIndex + 1];

      if (nextField) {
        nextField.focus();

        // Select text automatically for inputs
        if (
          nextField.tagName === 'INPUT' &&
          typeof nextField.select === 'function'
        ) {
          nextField.select();
        }
      }
    };

    container.addEventListener('keydown', handleKeyDown);

    return () => {
      container.removeEventListener('keydown', handleKeyDown);
    };
  }, [containerRef]);
}