import { Fragment, useState, type ReactNode } from 'react';
import { Avatar, Button, Skeleton, SkeletonItem, Text, makeStyles, mergeClasses, tokens, useRestoreFocusTarget } from '@fluentui/react-components';
import {
  Add20Regular, Building16Regular, Building24Regular, CalendarLtr16Regular, ShieldCheckmark24Regular, Warning16Regular, Warning20Filled,
} from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { Permissions, useCan, useCurrentUser } from '../../auth/CurrentUserContext';
import { AppLink } from '../../shared/components/AppLink';
import { EmptyState } from '../../shared/components/EmptyState';
import { ErrorState } from '../../shared/components/ErrorState';
import { PageHeader } from '../../shared/components/PageHeader';
import { Panel } from '../../shared/components/Panel';
import { OrganizationStatusBadge, RegistryStatusBadge } from '../../shared/components/StatusBadges';
import { ListFooter } from '../../shared/components/ListFooter';
import { formatOrgNumber } from '../../shared/utils/orgNumber';
import { useOrganizations } from '../organizations/api';
import { RemindersPanel } from '../contracts/RemindersPanel';
import { MyTasksPanel, type TaskSummary } from '../activities/MyTasksPanel';
import { TimeEntryDialogHost } from '../time/TimeEntryDialog';
import { todayIso } from '../../shared/utils/format';
import { MyDaySection, MyDaySectionLinks } from './MyDaySections';
import { WorkTimer } from '../time/WorkTimer';
import { WorkBrief } from './WorkBrief';
import { MyDayTiles } from './MyDayTiles';
import { MyDayLayoutSwitch } from './MyDayLayoutSwitch';
import { UrgentAlertsPanel } from './UrgentAlertsPanel';
import { useMyDayLayout } from './myDayLayout';
import { h } from '../../app/hearth';
import { BillingPanel, HoursReviewPanel, LicensingAttentionPanel, StaleDealsPanel } from './MyDayPanels';
import { useMyDayStyles } from './myDayStyles';
import { useMediaQuery } from '../../shared/utils/useMediaQuery';
import { mainOrder, sideOrder, type MainSection, type SideSection } from './myDayProfile';

/** Where the page grid has two columns (see `grid`). */
const WIDE_MY_DAY = '(min-width: 1101px)';

const useStyles = makeStyles({
  // The side column holds the personal task list beside the main panels, so it is wider than a column of notes.
  grid: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1.75fr) minmax(320px, 1fr)',
    gap: '16px',
    alignItems: 'start',
    '@media (max-width: 1100px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
  },
  side: { display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 },
  // Jumps to a section on the left, what comes first on the right; on a phone the choice takes its own row.
  toolbar: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: '16px', rowGap: '10px', marginBottom: '16px' },
  // On tablets the side panels sit in two columns under the main ones instead of one long column.
  aside: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    minWidth: 0,
    '@media (max-width: 1100px) and (min-width: 700px)': { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', alignItems: 'start' },
  },
  badges: { display: 'flex', flexWrap: 'wrap', gap: tokens.spacingHorizontalXS, marginInlineStart: 'auto' },
  org: { display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 220px' },
  date: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    height: '42px',
    boxSizing: 'border-box',
    paddingInline: '14px',
    borderRadius: '12px',
    border: `1px solid ${h.line2}`,
    backgroundColor: tokens.colorNeutralBackground1,
    color: h.muted,
    fontSize: '13px',
    fontWeight: 700,
    whiteSpace: 'nowrap',
    '@media (max-width: 560px)': { display: 'none' },
  },
});

export function MyDayPage() {
  const styles = useStyles();
  const shared = useMyDayStyles();
  const { t, i18n } = useTranslation();
  const user = useCurrentUser();
  const canContracts = useCan(Permissions.contractsRead);
  const canActivities = useCan(Permissions.activitiesRead);
  const canService = useCan(Permissions.serviceRead);
  const canSales = useCan(Permissions.salesRead);
  const canLicensing = useCan(Permissions.licensingRead);
  const canBilling = useCan(Permissions.billingRead);
  const canApproveHours = useCan(Permissions.timeManage);
  const canRegisterHours = useCan(Permissions.timeOwn);
  // The day's most frequent entry, as the reference puts its main action in the page header.
  const [tasks, setTasks] = useState<TaskSummary>();
  const [registering, setRegistering] = useState(false);
  const restoreFocusTarget = useRestoreFocusTarget();
  // The person's own choice (M38): with full access for everybody, a layout by permissions would show everybody billing first.
  const layout = useMyDayLayout();
  const profile = layout.layout;
  // One screen in the morning (UX concept §3): on a wide screen the short personal task list stands beside the main
  // panels instead of under them; one column shows it in the profile's order. The DOM follows what is shown, so the
  // reading and focus order is the visual order at every width.
  const wide = useMediaQuery(WIDE_MY_DAY);
  const mobile = useMediaQuery('(max-width: 600px)');
  const urgentFirst = mobile && canService && profile === 'work';
  const mainSections = wide ? mainOrder[profile].filter((name) => name !== 'tasks') : mainOrder[profile];
  const clients = useOrganizations({ accountManagerId: user.id, limit: 5 });
  const registry = useOrganizations({ accountManagerId: user.id, warningsOnly: true, limit: 5 });
  const { error, isPending, refetch } = clients;
  const organizations = clients.isSuccess ? clients.data.pages.flatMap((p) => p.items) : [];
  const clientCount = clients.isSuccess ? clients.data.pages.at(-1)?.totalCount : undefined;
  const warnings = registry.isSuccess ? registry.data.pages.flatMap((page) => page.items) : [];
  const warningCount = registry.isSuccess ? registry.data.pages.at(-1)?.totalCount : undefined;
  const firstName = user.displayName.split(' ')[0];
  const now = new Date();
  const today = new Intl.DateTimeFormat(i18n.language, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Oslo' }).format(now);
  // The greeting follows the hour in Oslo, like the date beside it.
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Oslo' }).format(now));
  const partOfDay = hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 18 ? 'afternoon' : 'evening';

  const main: Record<MainSection, ReactNode> = {
    hours: canApproveHours && <HoursReviewPanel />,
    alerts: canService && <MyDaySection name="alerts"><UrgentAlertsPanel /></MyDaySection>,
    tasks: canActivities && <MyDaySection name="tasks"><MyTasksPanel onSummary={setTasks} /></MyDaySection>,
    deals: canSales && <StaleDealsPanel />,
    licensing: canLicensing && <LicensingAttentionPanel />,
    billing: canBilling && <BillingPanel />,
    organizations: (
      <Panel title={t('myDay.myOrganizations')} icon={<Building16Regular />}>
        {isPending && (
          <Skeleton aria-label={t('common.loading')}>
            <SkeletonItem />
            <SkeletonItem />
            <SkeletonItem />
          </Skeleton>
        )}
        {error && <ErrorState error={error} onRetry={() => void refetch()} />}
        {!isPending && !error && organizations.length === 0 && <EmptyState compact icon={<Building24Regular />} message={t('myDay.myOrganizationsEmpty')} />}
        <ul className={mergeClasses(shared.list, 'h-stagger')}>
          {organizations.map((o) => (
            <li key={o.id} className={shared.row}>
              <div className={styles.org}>
                <Avatar name={o.name} size={36} color="colorful" aria-hidden />
                <div className={shared.rowText}>
                  <AppLink to={`/organizations/${o.id}`}>
                    <Text weight="semibold">{o.name}</Text>
                  </AppLink>
                  <Text size={200} className={shared.muted}>
                    {[formatOrgNumber(o.orgNumber), o.city].filter(Boolean).join(' · ')}
                  </Text>
                </div>
              </div>
              <span className={styles.badges}>
                <RegistryStatusBadge status={o.registryStatus} />
                <OrganizationStatusBadge status={o.status} />
              </span>
            </li>
          ))}
        </ul>
        {clients.isSuccess && clients.hasNextPage && <AppLink to="/organizations?mine=1">{t('portal.allMine', { count: clientCount })}</AppLink>}
      </Panel>
    ),
  };

  const side: Record<SideSection, ReactNode> = {
    reminders: canContracts && <RemindersPanel />,
    registry: (
      <Panel title={t('myDay.registryWarnings')} icon={<Warning16Regular />}>
        {registry.isPending ? <Text role="status">{t('common.loading')}</Text>
          : registry.isError ? <ErrorState error={registry.error} onRetry={() => void registry.refetch()} />
          : warnings.length === 0 ? (
          <EmptyState compact icon={<ShieldCheckmark24Regular />} message={t('myDay.registryWarningsEmpty')} />
        ) : (
          <ul className={mergeClasses(shared.list, 'h-stagger')}>
            {warnings.map((o) => (
              <li key={o.id} className={shared.row}>
                <span className={shared.warning}>
                  <Warning20Filled aria-hidden />
                  <span>
                    <AppLink to={`/organizations/${o.id}`}>{o.name}</AppLink>
                    <Text block size={200}>
                      {t(`registry.${o.registryStatus}`)}
                    </Text>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {registry.isSuccess && <ListFooter shown={warnings.length} total={warningCount ?? null} hasMore={registry.hasNextPage}
          loading={registry.isFetchingNextPage} onMore={() => void registry.fetchNextPage()} />}
      </Panel>
    ),
    // "New organization" moved to the New menu of the top bar, where every page has it.
    quick: null,
  };

  const subtitle = profile === 'lead' ? t('myDay.subtitleLead') : profile === 'finance' ? t('myDay.subtitleFinance') : t('myDay.subtitle');

  const toolbar = (canService || canActivities || layout.options.length > 1) && <div className={styles.toolbar}>
    <MyDaySectionLinks alerts={canService} tasks={canActivities} />
    <MyDayLayoutSwitch options={layout.options} value={profile} onChange={layout.choose} failed={layout.failed} />
  </div>;

  return (
    <>
      <PageHeader
        title={t(`myDay.greeting.${partOfDay}`, { name: firstName })}
        documentTitle={t('nav.myDay')}
        subtitle={mobile ? undefined : subtitle}
        actions={
          <>
            <span className={styles.date}>
              <CalendarLtr16Regular aria-hidden />
              {today}
            </span>
            {canRegisterHours && (
              <Button {...restoreFocusTarget} appearance="primary" icon={<Add20Regular />} onClick={() => setRegistering(true)}>
                {t('time.register')}
              </Button>
            )}
          </>
        }
      />
      {canRegisterHours && (
        <TimeEntryDialogHost open={registering} defaultDate={todayIso()} onClose={() => setRegistering(false)} />
      )}
      {mobile && toolbar}
      {urgentFirst && <div style={{ marginBottom: 12 }}>{main.alerts}</div>}
      <MyDayTiles summary={tasks} profile={profile} organizations={clientCount} warnings={warningCount} registryFailed={registry.isError || clients.isError} />
      {!mobile && toolbar}
      {canRegisterHours && <WorkTimer />}
      <WorkBrief summary={tasks} />
      <div className={styles.grid}>
        <div className={styles.side}>
          {mainSections.filter(name => !urgentFirst || name !== 'alerts').map((name) => <Fragment key={name}>{main[name]}</Fragment>)}
        </div>
        <div className={styles.aside}>
          {wide && main.tasks}
          {sideOrder[profile].map((name) => <Fragment key={name}>{side[name]}</Fragment>)}
        </div>
      </div>
    </>
  );
}
