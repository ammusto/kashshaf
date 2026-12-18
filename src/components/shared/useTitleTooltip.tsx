import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { MetadataTooltip } from '../ui';

type TooltipProps = React.ComponentProps<typeof MetadataTooltip>;

/**
 * A text's details, shown while the pointer is over its title in a results
 * row: `props` go on the title, `tooltip` anywhere in the row.
 */
export function useTitleTooltip(book: TooltipProps['book'] | undefined, authorsMap: TooltipProps['authorsMap'], genresMap: TooltipProps['genresMap']) {
  const [showTooltip, setShowTooltip] = useState(false);
  const [tooltipPosition, setTooltipPosition] = useState({ x: 0, y: 0 });
  const titleRef = useRef<HTMLDivElement>(null);

  // The tooltip follows the pointer and goes when it leaves the title. A
  // row can move out from under a still pointer (the list scrolls, rows
  // re-render) without a mouseleave ever arriving, and then it stayed up.
  // While it shows, the document is watched: pointer movement outside the
  // title, any scroll or wheel, a click, or Escape puts it away.
  useEffect(() => {
    if (!showTooltip) return;
    const hide = () => setShowTooltip(false);
    const onMove = (e: PointerEvent) => {
      const el = titleRef.current;
      if (!el || !(e.target instanceof Node) || !el.contains(e.target)) hide();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('wheel', hide, { capture: true, passive: true });
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', hide);
    return () => {
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('scroll', hide, true);
      document.removeEventListener('wheel', hide, true);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', hide);
    };
  }, [showTooltip]);

  const handleMouseEnter = (e: React.MouseEvent) => {
    setShowTooltip(true);
    setTooltipPosition({
      x: e.clientX,
      y: e.clientY,
    });
  };

  return {
    props: {
      ref: titleRef,
      onMouseEnter: handleMouseEnter,
      onMouseMove: (e: React.MouseEvent) => setTooltipPosition({ x: e.clientX, y: e.clientY }),
      onMouseLeave: () => setShowTooltip(false),
    },
    tooltip:
      showTooltip && book
        ? createPortal(<MetadataTooltip book={book} position={tooltipPosition} authorsMap={authorsMap} genresMap={genresMap} />, document.body)
        : null,
  };
}
