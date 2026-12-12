import { Fragment, useMemo } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { SlaBreaches } from './SlaBreaches';
import { TicketPanel } from './tickets/TicketPanel';
import {
  Badge,
  Dropdown,
  Option,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  makeStyles,
  mergeClasses,
} from '@fluentui/react-components';
import { CheckmarkCircle16Regular, Headset16Regular, ShieldError16Regular, ShieldTask24Regular, Timer16Regular } from '@fluentui/react-icons';
import { h } from '../../app/hearth';
import { StatGrid, StatTile } from '../../shared/components/KpiTile';
import { useFlushStyles, useStatFitStyles } from '../billing/flushStyles';
import { useTranslation } from 'react-i18next';
import { AppLink } from '../../shared/components/AppLink';
import { EmptyState } from '../../shared/components/EmptyState';
import { ErrorState } from '../../shared/components/ErrorState';
import { PageHeader } from '../../shared/components/PageHeader';
import { FilterField, Toolbar } from '../../shared/components/Toolbar';
import { formatDate, formatNumber } from '../../shared/utils/format';
import { monthName } from '../time/monthName';
import { useCatalogStyles } from '../catalog/styles';
import { useSlaReport } from './api';
import type { SlaOrganizationRow } from './types';
import { useMediaQuery } from '../../shared/utils/useMediaQuery';
import { ScrollTable } from '../../shared/components/ScrollTable';

const useStyles = makeStyles({
  cards: { display: 'grid', gap: '12px', listStyleType: 'none', padding: 0, margin: 0 },
  card: { minWidth: 0, padding: '14px', border: '1px solid ' + h.line, borderRadius: '16px', backgroundColor: h.surface,
    overflowWrap: 'anywhere', '& dl': { display: 'grid', gap: '8px 10px', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', marginBottom: 0 },
    '& dt': { color: h.muted }, '& dd': { textAlign: 'end', margin: 0 } },
  month: { minWidth: '200px' },
  breach: { color: h.muted, fontSize: '12.5px', lineHeight: '18px' },
  breaches: { color: h.emberT, fontSize: '12.5px', lineHeight: '18px' },
  customer: { fontWeight: 600 },
});

/** The share of tickets within target below which a figure is marked: the service desk's own goal. */
const TARGET_PCT = 95;

const lastMonths = (count: number) => {
  const now = new Date();
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  });
};


/** SLA report per customer (FR-SRV-04): response and resolution measured in the support hours of their contract. */
export function SlaReportPage() {
  const styles = useStyles();
  const narrow = useMediaQuery('(max-width: 820px)');
  const stat = useStatFitStyles();
  const catalog = useCatalogStyles();
  const flush = useFlushStyles();
  const { t, i18n } = useTranslation();
  const months = useMemo(() => lastMonths(12), []);
  const periodName = (value: string) => monthName(Number(value.slice(0, 4)), Number(value.slice(5, 7)), i18n.language);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const month = params.get('period');
  const period = month && months.includes(month) ? month : months[0]!;
  const setPeriod = (value: string) => setParams({ period: value }, { replace: true });
  const { data, error, isPending, refetch } = useSlaReport(period);
  const rows = data?.organizations ?? [];
  const responseTotal = rows.reduce((sum, row) => sum + row.responseMeasured, 0);
  const resolutionTotal = rows.reduce((sum, row) => sum + row.resolutionMeasured, 0);
  const openOverdue = rows.reduce((sum, row) => sum + (row.openOverdue ?? 0), 0);
  const openTicket = (ticket: string) => setParams({ period, ticket }, { state: { fromSla: true } });

  const labels = ['customer', 'policy', 'tickets', 'response', 'resolution', 'median'] as const;
  const cells = (row: SlaOrganizationRow) => ({
    customer: <>
        <AppLink to={`/organizations/${row.organizationId}?tab=drift`} className={styles.customer}>{row.organizationName}</AppLink>
        {row.breachCount > 0 && <SlaBreaches key={period} row={row} period={period} openTicket={openTicket} />}
        {Boolean(row.openOverdue) && <div className={styles.breaches}>{t('portal.openOverdue', { count: row.openOverdue })}</div>}
    </>,
    policy: <>
        {row.policyName ? (
          <>
            <span className={styles.customer}>{row.policyName}</span>
            <div className={styles.breach}>
              {[row.contractNumber, row.coverage ? t(`contracts.coverages.${row.coverage}`) : null].filter(Boolean).join(' · ')}
            </div>
          </>
        ) : (
          <Badge appearance="tint" color="warning">
            {t('sla.noPolicy')}
          </Badge>
        )}
    </>,
    tickets: <>
        {row.tickets}
        <div className={styles.breach}>{t('sla.resolvedOf', { resolved: row.resolved })}</div>
    </>,
    response: percent(row, 'response', t),
    resolution: percent(row, 'resolution', t),
    median: <>
        {row.medianResponseMinutes === null ? '—' : t('sla.minutes', { minutes: formatNumber(row.medianResponseMinutes, 1) })}
    </>,
  });
  return (
    <>
      <TicketPanel ticketId={params.get('ticket')} onClose={() => {
        if ((location.state as { fromSla?: boolean } | null)?.fromSla) void navigate(-1);
        else setPeriod(period);
      }} />
      <PageHeader title={t('sla.title')} subtitle={t('sla.subtitle')} />

      <Toolbar>
        <FilterField label={t('sla.period')}>
          <Dropdown
            id="sla-period"
            className={styles.month}
            value={periodName(period)}
            selectedOptions={[period]}
            onOptionSelect={(_, d) => setPeriod(d.optionValue ?? period)}
          >
            {months.map((value) => (
              <Option key={value} value={value} text={periodName(value)}>
                {periodName(value)}
              </Option>
            ))}
          </Dropdown>
        </FilterField>
      </Toolbar>

      {isPending && <Spinner label={t('common.loading')} />}
      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        data && (
          <>
            <StatGrid className={stat.fit}>
              <StatTile icon={<Headset16Regular />} tone="iris" label={t('sla.tiles.tickets')} value={formatNumber(data.tickets, 0)}
                note={t('sla.window', { from: formatDate(data.periodStart), to: formatDate(data.periodEnd) })} />
              <StatTile icon={<ShieldError16Regular />} tone="ember" label={t('sla.tiles.withoutSla')} value={formatNumber(data.withoutSla, 0)}
                note={t('sla.tiles.withoutSlaNote')} status={data.withoutSla > 0 ? 'bad' : undefined} />
              <StatTile
                icon={<Timer16Regular />}
                tone="saffron"
                label={t('sla.tiles.response')}
                // A share of no tickets is not a missed target: nothing was measured, and the tile says so.
                value={responseTotal > 0 ? `${formatNumber(data.responseMetPct, 1)} %` : '—'}
                note={responseTotal > 0 ? t('portal.slaRate', { met: rows.reduce((sum, row) => sum + row.responseMet, 0), total: responseTotal, goal: TARGET_PCT }) : t('sla.tiles.notMeasured')}
                status={responseTotal > 0 && data.responseMetPct < TARGET_PCT ? 'bad' : undefined}
              />
              <StatTile
                icon={<CheckmarkCircle16Regular />}
                tone="spruce"
                label={t('sla.tiles.resolution')}
                value={resolutionTotal > 0 ? `${formatNumber(data.resolutionMetPct, 1)} %` : '—'}
                note={resolutionTotal > 0 ? t('portal.slaRate', { met: rows.reduce((sum, row) => sum + row.resolutionMet, 0), total: resolutionTotal, goal: TARGET_PCT }) : t('sla.tiles.notMeasured')}
                status={resolutionTotal > 0 && data.resolutionMetPct < TARGET_PCT ? 'bad' : undefined}
              />
            </StatGrid>

            {openOverdue > 0 && <p role="status">{t('portal.openOverdue', { count: openOverdue })}</p>}
            {data.organizations.length === 0 ? (
              <div className={catalog.tableWrap}>
                <EmptyState icon={<ShieldTask24Regular />} message={t('sla.empty')} />
              </div>
            ) : narrow ? (
              <ul aria-label={t('sla.title')} className={styles.cards}>
                {rows.map(row => {
                  const values = cells(row);
                  return <li className={styles.card} key={row.organizationId}>
                    {values.customer}
                    <dl>{labels.slice(1).map(label => <Fragment key={label}>
                      <dt>{t('sla.fields.' + label)}</dt><dd>{values[label]}</dd>
                    </Fragment>)}</dl>
                  </li>;
                })}
              </ul>
            ) : (
              <ScrollTable className={catalog.tableWrap}>
                <Table className={mergeClasses(catalog.table, flush.cells)} aria-label={t('sla.title')}>
                  <TableHeader>
                    <TableRow>
                      {labels.map((label, index) => <TableHeaderCell key={label} className={index >= 2 ? catalog.number : undefined}>
                        {t('sla.fields.' + label)}
                      </TableHeaderCell>)}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map(row => {
                      const values = cells(row);
                      return <TableRow key={row.organizationId}>{labels.map((label, index) =>
                        <TableCell key={label} className={index >= 2 ? catalog.number : undefined}>{values[label]}</TableCell>)}</TableRow>;
                    })}
                  </TableBody>
                </Table>
              </ScrollTable>
            )}
          </>
        )
      )}
    </>
  );
}

function percent(row: SlaOrganizationRow, kind: 'response' | 'resolution', t: (key: string, options?: Record<string, unknown>) => string) {
  const measured = kind === 'response' ? row.responseMeasured : row.resolutionMeasured;
  const met = kind === 'response' ? row.responseMet : row.resolutionMet;
  const pct = kind === 'response' ? row.responseMetPct : row.resolutionMetPct;
  if (measured === 0) return '—';
  return t('sla.metOf', { pct: formatNumber(pct, 1), met, measured });
}
