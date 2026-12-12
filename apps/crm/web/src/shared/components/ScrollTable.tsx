import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button, makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { CARD_TABLE_SCREEN, useMediaQuery } from '../utils/useMediaQuery';
import { useScrollEdges } from '../utils/useScrollEdges';

const useStyles = makeStyles({
  cards: {
    '& table': { display: 'block', minWidth: '0 !important', width: '100%', tableLayout: 'auto' },
    '& table thead': { position: 'absolute', overflow: 'hidden', width: '1px', height: '1px', clipPath: 'inset(50%)' },
    '& table tbody': { display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', rowGap: '10px', padding: '8px' },
    '& table tbody tr': { display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: '8px',
      padding: '12px', height: 'auto', border: '1px solid ' + tokens.colorNeutralStroke2, borderRadius: '12px' },
    '& table tbody tr td': { display: 'block', minWidth: 0, height: 'auto', width: 'auto', padding: 0, textAlign: 'start',
      overflowWrap: 'anywhere', whiteSpace: 'normal' },
    '& table tbody tr td:first-child': { fontWeight: 600, order: -2 },
    '& table tbody tr td[data-card-actions]': { order: -1 },
    '& td[data-card-label]::before': { display: 'block', content: 'attr(data-card-label)', color: tokens.colorNeutralForeground2,
      fontSize: '12px', lineHeight: '18px', fontWeight: 500 },
    '& tbody td:empty': { display: 'none' },
    '& td > *, & .fui-Combobox, & .fui-Dropdown': { maxWidth: '100%', minWidth: 0 },
    '& td .fui-Button': { whiteSpace: 'normal', minHeight: '32px' },
  },
  detailed: { '& tr > :first-child:not([colspan])': { position: 'sticky', left: 0, zIndex: 1,
    maxWidth: '36vw', backgroundColor: tokens.colorNeutralBackground1, overflowWrap: 'anywhere' } },
  wrap: {
    overflowX: 'auto',
    scrollPaddingInline: '16px',
    backgroundColor: tokens.colorNeutralBackground1,
    borderRadius: tokens.borderRadiusLarge,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    boxShadow: tokens.shadow4,
    ':focus-visible': { outline: `2px solid ${tokens.colorStrokeFocus2}`, outlineOffset: '2px' },
  },
});

function scrollOnKeyDown(event: KeyboardEvent<HTMLDivElement>) {
  if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
  if (!direction) return;
  event.preventDefault();
  event.currentTarget.scrollBy({ left: direction * event.currentTarget.clientWidth * 0.75, behavior: 'instant' });
}

/**
 * A card that holds a wide table (UX concept §8, "table with a fading edge"). Only when the table is wider than the
 * card does the card become a focusable, labelled region: the edges that hide more columns fade, and the arrow keys
 * scroll it for someone without a mouse. A table that fits stays an ordinary block.
 */
export function ScrollTable({ children, className, label, mobileCards }: { mobileCards?: boolean; children: ReactNode; className?: string; label?: string }) {
  const styles = useStyles();
  const { t, i18n } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const narrow = useMediaQuery(CARD_TABLE_SCREEN);
  const [details, setDetails] = useState(false);
  const compact = narrow && mobileCards;
  const cards = compact && !details;
  const edges = useScrollEdges(ref, 'x', String(i18n.resolvedLanguage) + cards);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!cards || !root) return;
    const labelRows = () => {
      for (const table of root.querySelectorAll('table')) {
        const headers = table.tHead?.rows[0]?.cells;
        if (!headers) continue;
        for (const body of table.tBodies) for (const row of body.rows) {
          for (const cell of row.cells) {
            const heading = headers[cell.cellIndex];
            const label = heading?.textContent?.trim() || heading?.getAttribute('aria-label');
            if (label && cell.colSpan === 1) cell.dataset.cardLabel = label;
            else delete cell.dataset.cardLabel;
            cell.toggleAttribute('data-card-actions', !heading?.textContent?.trim() && Boolean(cell.querySelector('button')));
          }
        }
      }
    };
    labelRows();
    const observer = new MutationObserver(labelRows);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [cards]);
  return (
    <>
    {compact && <Button size="small" onClick={() => setDetails(!details)} style={{ margin: 8 }}>
      {details ? t('portal.showCards') : t('portal.showTable')}
    </Button>}
    <div
      ref={ref}
      onFocusCapture={event => {
        const root = event.currentTarget;
        const target = event.target;
        if (root === target || !root.contains(target) || !edges.overflow) return;
        const rect = target.getBoundingClientRect();
        const bounds = root.getBoundingClientRect();
        const first = target.closest('tr')?.cells[0];
        const inset = compact && details && first && !first.contains(target) ? first.getBoundingClientRect().width : 0;
        const right = rect.right - bounds.right + 16;
        const left = rect.left - bounds.left - 16 - inset;
        if (right > 0 || left < 0) root.scrollLeft += right > 0 ? right : left;
      }}
      className={mergeClasses(styles.wrap, className, cards && styles.cards, compact && details && styles.detailed)}
      style={edges.style}
      role={edges.overflow ? 'region' : undefined}
      aria-label={edges.overflow ? (label ?? t('common.scrollableTable')) : undefined}
      tabIndex={edges.overflow ? 0 : undefined}
      onKeyDown={scrollOnKeyDown}
    >
      {children}
    </div>
    </>
  );
}
