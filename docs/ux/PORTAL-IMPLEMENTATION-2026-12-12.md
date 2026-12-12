# Parasoll · Изменения после проверки 12 декабря 2026 года

Номера соответствуют [исходной проверке портала](PORTAL-RECHECK-2026-12-12.md). Сведения о подключении и ограничениях учёта часов собраны в [отдельной инструкции PowerOffice](../migration/POWEROFFICE-MCP-TIME.md).

| № | Что изменено | Где проверить |
| --- | --- | --- |
| 01 | До отправки новая запись получает ключ, привязанный к сотруднику в текущей вкладке. После обрыва та же форма и повторное открытие сверяют результат с сервером. Для отдельной работы предусмотрено явное действие. В табеле виден номер заявки. | [Хранение ключа](../../apps/crm/web/src/features/time/useTimeReceipt.ts), [серверная квитанция](../../apps/crm/src/Modules/TimeTracking/Crm.TimeTracking/Features/TimeEntryCreateReplay.cs), [тест потери ответа на 45 минут](../../apps/crm/web/e2e/tickets.spec.ts) |
| 02 | Статус сохранения находится у кнопок формы, получает фокус и различает отказ и отсутствие подтверждения. | [Форма времени](../../apps/crm/web/src/features/time/TimeEntryDialog.tsx) |
| 03 | При ошибке чтения напоминаний и предупреждений доступны пояснение и повтор. Предупреждения отбираются сервером до разбиения на страницы. На главной показано до пяти клиентов с переходом ко всем. | [Мой день](../../apps/crm/web/src/features/dashboard/MyDayPage.tsx), [напоминания](../../apps/crm/web/src/features/contracts/RemindersPanel.tsx), [серверные тесты](../../apps/crm/tests/Crm.IntegrationTests/ExportApiTests.cs) |
| 04–05 | При выходе из заполненной формы через «Назад» можно вернуться к редактированию. При перезагрузке с изменениями браузер получает запрос на предупреждение. После закрытия формы фокус возвращается на кнопку в открытой заявке. | [Панель заявки](../../apps/crm/web/src/features/service/tickets/TicketPanel.tsx), [кнопка регистрации](../../apps/crm/web/src/features/service/tickets/TicketTimeButton.tsx) |
| 06 | Фоновое обновление подключений сохраняет открытый журнал, фильтр и результат сверки. После закрытия карточки фокус остаётся в списке. | [Подключения](../../apps/crm/web/src/features/integrations/ConnectionReadinessPage.tsx), [журнал](../../apps/crm/web/src/features/actions/ActionLog.tsx) |
| 07 | В рабочей раскладке на телефоне быстрые ссылки и срочные оповещения предшествуют сводке. У клиентов второстепенные действия свёрнуты, пустой блок внимания скрыт. | [Клиенты](../../apps/crm/web/src/features/organizations/OrganizationsPage.tsx), [первый экран на 320 и 390 пикселях](../../apps/crm/web/e2e/first-screen.mobile.spec.ts) |
| 08 | В начале заявки есть переходы к последнему сообщению и полю ответа. Технические сведения на телефоне свёрнуты. Подгрузка истории учитывает положение текущего сообщения. | [Переписка](../../apps/crm/web/src/features/service/tickets/TicketConversation.tsx) |
| 09 | При наличии доступа к службе общий поиск находит заявки по номеру и теме. Видны клиент, статус и период поиска. По номеру с решёткой Enter открывает точное совпадение или отфильтрованную очередь. | [Поиск](../../apps/crm/web/src/app/GlobalSearch.tsx), [тесты прав и переходов](../../apps/crm/web/src/app/GlobalSearch.test.tsx) |
| 10 | На узком экране клиент и показатели SLA находятся в одной карточке со ссылками на нарушения. | [Отчёт SLA](../../apps/crm/web/src/features/service/SlaReportPage.tsx) |
| 11 | Вместо пяти отдельных запросов за числами по статусам выполняется один агрегат с тем же поиском и ответственным. Запрос строк остаётся отдельным. | [Обработчики организаций](../../apps/crm/src/Modules/Customers/Crm.Customers/Features/Organizations/OrganizationHandlers.cs), [проверка числа запросов](../../apps/crm/web/src/features/organizations/OrganizationsPage.test.tsx) |
| 12 | Набор для проверки 520 заявок создаётся внутри текущего периода. Отдельный тест с фиксированным временем проверяет закрытые заявки до, на и после границы 90 дней и старую открытую заявку. | [Полнота выдачи](../../apps/crm/tests/Crm.IntegrationTests/ListCompletenessTests.cs) |
| 13 | Проверки прямой ссылки и черновика ждут конкретную панель и фактический фокус. Для мобильной сверки тест создаёт собственные данные. На телефоне проверяется список заявок, на планшете также прокрутка таблицы с клавиатуры. | [Задача из оповещения](../../apps/crm/web/e2e/alert-task.spec.ts), [черновик](../../apps/crm/web/e2e/tickets-a11y.spec.ts), [мобильная сверка](../../apps/crm/web/e2e/mobile.spec.ts), [клавиатура](../../apps/crm/web/e2e/service-readiness-a11y.spec.ts) |

## Границы восстановления

Вкладка хранит только идентификатор операции. При недоступном хранилище ключ остаётся в памяти страницы. После закрытия вкладки или перехода на другое устройство при сомнении сверьте табель перед повторным вводом. Сервер разрешает две независимые записи с одинаковыми полями. После отправки часов во внешнюю систему отдельно проверяйте исход в журнале действий.

## Изменения интеграции

[Форма PowerOffice](../../apps/crm/web/src/features/time/PowerOfficeTime.tsx) использует [модуль CRM](../../apps/crm/src/Integrations/Crm.Integrations.PowerOffice/Time) и существующий [журнал действий](../../apps/crm/src/Integrations/Crm.Integrations.Core/Actions). [Модульная проверка](../../apps/crm/tests/Crm.UnitTests/PowerOfficeTimeFlowTests.cs), [SQL-проверка](../../apps/crm/tests/Crm.IntegrationTests/PowerOfficeTimeTests.cs) и [проверка формы](../../apps/crm/web/src/features/time/PowerOfficeTime.test.tsx) работают на синтетических данных. [Браузерный сценарий](../../apps/crm/web/e2e/poweroffice-time.spec.ts) проверяет форму после возврата на страницу табеля при ширине 390 пикселей. Он проверяет читаемость поиска, обязательный проект, отмену и явное подтверждение. Для этих тестов доступ к рабочему табелю не требуется.

## Проверка с сотрудниками

Для трёх участников подготовьте одинаковые вымышленные заявки, длинную переписку и предупреждения на отдельном стенде с имитаторами поставщиков. Пусть каждый выполнит один и тот же сценарий в старой и новой версиях. Чередуйте порядок версий. На телефоне сравните первый экран «Моего дня» в обеих версиях с раскладкой «Оповещения и задачи». Избегайте подсказок о названиях кнопок.

1. Найти срочное оповещение и открыть связанного клиента. Записать время до открытия, количество прокруток и ошибочных переходов.
2. Внести 45 минут в заявку. Во время ввода вернуться назад и продолжить. Имитировать потерю ответа после сохранения, обновить страницу и проверить табель. Нужна ровно одна запись.
3. Найти другую заявку по номеру. Открыть последнее сообщение, начать внутреннюю заметку и перейти к ответу клиенту. Проверить адресата и содержание до отправки.
4. В тестовой форме PowerOffice выбрать вид работы и проект, сверить часы и сначала отменить. При повторном проходе подтвердить. Проверить ноль команд после отмены и одну после подтверждения.

По каждому варианту зафиксируйте длительность, число действий и возвратов, потребность в подсказках и результат. Дубли, потеря черновика или неверный получатель требуют исправления до пилота. Эта инструкция предназначена для наблюдения за работой сотрудников. Их результаты пока не собирались.

## Локальная проверка 12 декабря 2026 года

Файлы CRM, изменённые в этой доработке, сверены с проверенной копией. Все наборы в таблице завершились без ошибок и пропусков. Повторы в Playwright отключены.

| Проверка | Результат |
| --- | --- |
| CRM в режиме Release | .NET 10, без ошибок и предупреждений |
| Сервер | 957 модульных, 94 архитектурных и 811 интеграционных тестов с SQL Server |
| Интерфейс | 641 тест Vitest в 89 файлах. Пройдены TypeScript, ESLint и сборка. Начальная загрузка 279 из 300 КБ gzip |
| Браузеры | 174 сценария. В Chromium прошли 98 проверок в светлой теме, 8 в тёмной и 4 мобильных. В Firefox и WebKit прошли по 32 критических сценария |
| Инструменты | 2 проверки корневых скриптов, 7 проверок тестовой инфраструктуры, 24 проверки Hostinger и разбор конфигурации Compose |

В браузерном прогоне использованы закреплённые версии Playwright, заранее собранные Web и Worker, изолированный профиль Firefox и локальный SQL Server. Проверки выполнялись последовательно, поскольку состояние подключений общее для всего стенда. Имитатор внешних систем запущен на локальном адресе. Интерфейс PowerOffice проверен с имитацией возврата в CRM, отдельно проверены сеансы, обмен с Worker и выполнение команды. Авторизация в рабочем PowerOffice, запись в табель поставщика, проверка на физических телефонах и развёртывание на VPS в этот прогон не входили.

## Изменённые файлы

<details>
<summary>В этой доработке затронуто 75 файлов. В список включены код, тесты, конфигурация и документация.</summary>

| Каталог | Файлы |
| --- | --- |
| `apps/crm/src/Hosts/Crm.Web` | [Program.cs](../../apps/crm/src/Hosts/Crm.Web/Program.cs) |
| `apps/crm/src/Hosts/Crm.Worker` | [Program.cs](../../apps/crm/src/Hosts/Crm.Worker/Program.cs) |
| `apps/crm/src/Integrations/Crm.Integrations.Core/Actions` | [VendorActionHandlers.cs](../../apps/crm/src/Integrations/Crm.Integrations.Core/Actions/VendorActionHandlers.cs), [VendorActionReader.cs](../../apps/crm/src/Integrations/Crm.Integrations.Core/Actions/VendorActionReader.cs), [VendorActionService.cs](../../apps/crm/src/Integrations/Crm.Integrations.Core/Actions/VendorActionService.cs) |
| `apps/crm/src/Integrations/Crm.Integrations.PowerOffice` | [Crm.Integrations.PowerOffice.csproj](../../apps/crm/src/Integrations/Crm.Integrations.PowerOffice/Crm.Integrations.PowerOffice.csproj), [PowerOfficeModule.cs](../../apps/crm/src/Integrations/Crm.Integrations.PowerOffice/PowerOfficeModule.cs) |
| `apps/crm/src/Integrations/Crm.Integrations.PowerOffice/Time` | [GoMcp.cs](../../apps/crm/src/Integrations/Crm.Integrations.PowerOffice/Time/GoMcp.cs), [GoTimeData.cs](../../apps/crm/src/Integrations/Crm.Integrations.PowerOffice/Time/GoTimeData.cs), [PowerOfficeTimeAction.cs](../../apps/crm/src/Integrations/Crm.Integrations.PowerOffice/Time/PowerOfficeTimeAction.cs), [TimeEndpoints.cs](../../apps/crm/src/Integrations/Crm.Integrations.PowerOffice/Time/TimeEndpoints.cs), [TimeFlow.cs](../../apps/crm/src/Integrations/Crm.Integrations.PowerOffice/Time/TimeFlow.cs), [TimeReviewChannel.cs](../../apps/crm/src/Integrations/Crm.Integrations.PowerOffice/Time/TimeReviewChannel.cs) |
| `apps/crm/src/Modules/Customers/Crm.Customers` | [CustomersModule.cs](../../apps/crm/src/Modules/Customers/Crm.Customers/CustomersModule.cs) |
| `apps/crm/src/Modules/Customers/Crm.Customers/Features/Organizations` | [OrganizationHandlers.cs](../../apps/crm/src/Modules/Customers/Crm.Customers/Features/Organizations/OrganizationHandlers.cs) |
| `apps/crm/src/Modules/TimeTracking/Crm.TimeTracking/Features` | [TimeEntryCreateReplay.cs](../../apps/crm/src/Modules/TimeTracking/Crm.TimeTracking/Features/TimeEntryCreateReplay.cs) |
| `apps/crm/src/Modules/TimeTracking/Crm.TimeTracking` | [TimeTrackingModule.cs](../../apps/crm/src/Modules/TimeTracking/Crm.TimeTracking/TimeTrackingModule.cs) |
| `apps/crm/tests/Crm.IntegrationTests` | [ExportApiTests.cs](../../apps/crm/tests/Crm.IntegrationTests/ExportApiTests.cs), [ListCompletenessTests.cs](../../apps/crm/tests/Crm.IntegrationTests/ListCompletenessTests.cs), [PowerOfficeTimeTests.cs](../../apps/crm/tests/Crm.IntegrationTests/PowerOfficeTimeTests.cs), [SourceTaskPersistenceTests.cs](../../apps/crm/tests/Crm.IntegrationTests/SourceTaskPersistenceTests.cs), [TimeEntryCreateReceiptTests.cs](../../apps/crm/tests/Crm.IntegrationTests/TimeEntryCreateReceiptTests.cs) |
| `apps/crm/tests/Crm.UnitTests` | [PowerOfficeTimeFlowTests.cs](../../apps/crm/tests/Crm.UnitTests/PowerOfficeTimeFlowTests.cs) |
| `apps/crm/web/e2e` | [alert-task.spec.ts](../../apps/crm/web/e2e/alert-task.spec.ts), [first-screen.mobile.spec.ts](../../apps/crm/web/e2e/first-screen.mobile.spec.ts), [mobile.spec.ts](../../apps/crm/web/e2e/mobile.spec.ts), [pilot.spec.ts](../../apps/crm/web/e2e/pilot.spec.ts), [poweroffice-time.spec.ts](../../apps/crm/web/e2e/poweroffice-time.spec.ts), [projects.spec.ts](../../apps/crm/web/e2e/projects.spec.ts), [service-readiness-a11y.spec.ts](../../apps/crm/web/e2e/service-readiness-a11y.spec.ts), [support.ts](../../apps/crm/web/e2e/support.ts), [tickets-a11y.spec.ts](../../apps/crm/web/e2e/tickets-a11y.spec.ts), [tickets.spec.ts](../../apps/crm/web/e2e/tickets.spec.ts) |
| `apps/crm/web` | [playwright.config.ts](../../apps/crm/web/playwright.config.ts) |
| `apps/crm/web/src/app` | [GlobalSearch.test.tsx](../../apps/crm/web/src/app/GlobalSearch.test.tsx), [GlobalSearch.tsx](../../apps/crm/web/src/app/GlobalSearch.tsx) |
| `apps/crm/web/src/features/actions` | [ActionLog.tsx](../../apps/crm/web/src/features/actions/ActionLog.tsx) |
| `apps/crm/web/src/features/contracts` | [RemindersPanel.tsx](../../apps/crm/web/src/features/contracts/RemindersPanel.tsx) |
| `apps/crm/web/src/features/dashboard` | [MyDayLayoutSwitch.tsx](../../apps/crm/web/src/features/dashboard/MyDayLayoutSwitch.tsx), [MyDayPage.tsx](../../apps/crm/web/src/features/dashboard/MyDayPage.tsx), [MyDayPanels.tsx](../../apps/crm/web/src/features/dashboard/MyDayPanels.tsx), [MyDayProfile.test.tsx](../../apps/crm/web/src/features/dashboard/MyDayProfile.test.tsx), [MyDayTiles.tsx](../../apps/crm/web/src/features/dashboard/MyDayTiles.tsx), [UrgentAlertsPanel.tsx](../../apps/crm/web/src/features/dashboard/UrgentAlertsPanel.tsx) |
| `apps/crm/web/src/features/integrations` | [ConnectionReadinessPage.tsx](../../apps/crm/web/src/features/integrations/ConnectionReadinessPage.tsx) |
| `apps/crm/web/src/features/organizations` | [NeedsAttentionPanel.tsx](../../apps/crm/web/src/features/organizations/NeedsAttentionPanel.tsx), [OrganizationsPage.test.tsx](../../apps/crm/web/src/features/organizations/OrganizationsPage.test.tsx), [OrganizationsPage.tsx](../../apps/crm/web/src/features/organizations/OrganizationsPage.tsx), [api.ts](../../apps/crm/web/src/features/organizations/api.ts) |
| `apps/crm/web/src/features/service` | [SlaReportPage.tsx](../../apps/crm/web/src/features/service/SlaReportPage.tsx) |
| `apps/crm/web/src/features/service/alerts` | [AlertQueuePage.test.tsx](../../apps/crm/web/src/features/service/alerts/AlertQueuePage.test.tsx), [AlertTaskDialogHost.tsx](../../apps/crm/web/src/features/service/alerts/AlertTaskDialogHost.tsx), [AlertTaskSection.tsx](../../apps/crm/web/src/features/service/alerts/AlertTaskSection.tsx) |
| `apps/crm/web/src/features/service/tickets` | [TicketConversation.tsx](../../apps/crm/web/src/features/service/tickets/TicketConversation.tsx), [TicketPanel.tsx](../../apps/crm/web/src/features/service/tickets/TicketPanel.tsx), [TicketTimeButton.tsx](../../apps/crm/web/src/features/service/tickets/TicketTimeButton.tsx), [Tickets.test.tsx](../../apps/crm/web/src/features/service/tickets/Tickets.test.tsx), [TicketsPage.tsx](../../apps/crm/web/src/features/service/tickets/TicketsPage.tsx) |
| `apps/crm/web/src/features/time` | [PowerOfficeTime.test.tsx](../../apps/crm/web/src/features/time/PowerOfficeTime.test.tsx), [PowerOfficeTime.tsx](../../apps/crm/web/src/features/time/PowerOfficeTime.tsx), [TaskTimeEntry.test.tsx](../../apps/crm/web/src/features/time/TaskTimeEntry.test.tsx), [TimeEntryDialog.tsx](../../apps/crm/web/src/features/time/TimeEntryDialog.tsx), [TimesheetDay.tsx](../../apps/crm/web/src/features/time/TimesheetDay.tsx), [TimesheetPage.tsx](../../apps/crm/web/src/features/time/TimesheetPage.tsx), [timeNavigation.ts](../../apps/crm/web/src/features/time/timeNavigation.ts), [useTimeReceipt.ts](../../apps/crm/web/src/features/time/useTimeReceipt.ts) |
| `apps/crm/web/src/i18n/locales` | [en.json](../../apps/crm/web/src/i18n/locales/en.json), [nb.json](../../apps/crm/web/src/i18n/locales/nb.json), [nn.json](../../apps/crm/web/src/i18n/locales/nn.json) |
| `apps/crm/web/src/shared/components` | [KpiTile.tsx](../../apps/crm/web/src/shared/components/KpiTile.tsx) |
| `deploy/hostinger` | [README.md](../../deploy/hostinger/README.md), [compose.yaml](../../deploy/hostinger/compose.yaml) |
| `docs` | [AI_CONTEXT_MAP.md](../../docs/AI_CONTEXT_MAP.md) |
| `docs/migration` | [POWEROFFICE-MCP-TIME.md](../../docs/migration/POWEROFFICE-MCP-TIME.md) |
| `docs/ux` | этот отчёт |

</details>
