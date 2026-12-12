import { makeStyles, tokens } from '@fluentui/react-components';
import { cardSurface } from '../../app/hearth';

export const useReviewStyles = makeStyles({
  box: { ...cardSurface, minWidth: 0, padding: '4px', marginBlock: '8px', overflowWrap: 'anywhere' },
  body: { display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: '12px', padding: '12px' },
  row: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', minWidth: 0,
    borderBottom: '1px solid ' + tokens.colorNeutralStroke2, paddingBottom: '8px', '& > *': { minWidth: 0, maxWidth: '100%' } },
  note: { color: tokens.colorNeutralForeground2, fontSize: tokens.fontSizeBase200 },
  warning: { color: tokens.colorPaletteDarkOrangeForeground1, fontWeight: 600 },
  value: { fontVariantNumeric: 'tabular-nums', fontWeight: 600 },
});
