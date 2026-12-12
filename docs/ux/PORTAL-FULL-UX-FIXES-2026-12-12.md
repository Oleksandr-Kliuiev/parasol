# Parasoll · Исправления по результатам аудита 12 декабря 2026 года

[Исходные 24 замечания](PORTAL-FULL-UX-2026-12-12.md) · [Сценарий проверки с командой](PORTAL-PILOT-2026-12-12.html) · [Порядок подключения PowerOffice](../migration/POWEROFFICE-MCP-TIME.md)

В рабочей копии исправлены 3 проблемы P0, 13 проблем P1 и 8 проблем P2. Проверки выполнялись локально. Изменения не развёрнуты на VPS.

## Что сверили в первую очередь

| Сценарий | Наблюдаемый результат |
| --- | --- |
| Потеряли ответ сервера после создания предложения и перезагрузили вкладку | Создание выполнено одним POST. Открылась проверка результата с номером существующего предложения. Вторая запись не появилась. |
| Изменили цену с 1 250 до 2 000 NOK | Пока есть правки, выпуск недоступен. После сохранения и выпуска в PDF указаны 2 000 NOK в месяц и 24 000 NOK за 12 месяцев без НДС. |
| На телефоне к услуге за 1 000 NOK добавили вторую строку без названия, указав количество 2 и цену 750 NOK | Фокус перешёл на название второй строки. После заполнения обе строки сохранились. В форме, ответе CRM и тексте PDF зафиксированы 2 500 NOK в месяц и 30 000 NOK за год без НДС. |
| Изменили только строку и запросили выпуск с предыдущим идентификатором версии | Сервер вернул HTTP 412. Новую версию можно выпустить после сверки. |
| Сымитировали возврат из PowerOffice | До выбора работы видны клиент, дата, 0,75 ч и номер заявки. В тесте нельзя пропустить обязательный проект или отправить запись без отдельного подтверждения. |

## Что изменилось по каждому пункту

Номера совпадают с аудитом. Указано ожидаемое поведение для повторной проверки, включая случаи, когда часть данных недоступна.

### Предложения и защита ввода

| № | Поведение |
| --- | --- |
| 01 | У сохранённого предложения видны номер версии, срок и итог. После изменения редактор предлагает сохранить и сверить документ. Фоновое чтение не подменяет ввод. Выпуск и согласование используют версию с экрана. При расхождении пересчитанного и сохранённого итога выпуск из редактора блокируется. |
| 02 | Расчёт и запись используют одни и те же строки. Полностью пустое место под новую строку не учитывается. Если введена хотя бы цена, количество или описание, необходима законченная позиция. |
| 03 | Ручную цену можно ввести как `1250`, `1 250,00` или `1250.00`. Неоднозначное `1.250,00`, лишние десятичные знаки, буквы и пропущенная ручная цена требуют исправления. Явный ноль разрешён. Если цену подбирает каталог, до сохранения это отмечено отдельно. Округление выполняется по строкам. |
| 04 | До создания CRM получает ключ операции. При обрыве ответа можно проверить статус и открыть найденную запись. Повтор с прежним ключом не создаёт второй документ. Для отдельного предложения есть явное действие. |
| 05 | В 15 проверяемых окнах выход из изменённой формы требует решения. После продолжения ввод сохраняется и можно вернуться к работе с клавиатуры. После успешного сохранения лишнего вопроса нет. |
| 06 | Навигация из предложения, настроек уведомлений и импорта предупреждает о несохранённой работе. При смене вкладки импорта текст остаётся в памяти открытой страницы. |
| 13 | В формах организации, товара и договора рядом с действием показаны ошибки и ссылки на поля. Фокус переходит к первому неверному полю, например к SKU товара. В предложении отдельно проверяются строки. |
| 14 | После возврата из PowerOffice CRM сверяет выбранную строку со своими часами за день. При недоступной записи можно повторить чтение. Выход с набранными комментариями требует подтверждения. Продолжение ввода не продлевает разрешение. |

### Ошибки чтения и проверка получателя

| № | Поведение |
| --- | --- |
| 07 | В договорах и карточке клиента ошибка чтения пакетов часов отличима от отсутствия пакетов. Если доступны прошлые значения, видна дата успешного чтения. Перед созданием доступно предупреждение. |
| 08 | При недоступности связей с Atera или PowerOffice на карточке нет команды повторного создания клиента у поставщика. Повтор чтения доступен на месте. |
| 09 | При ошибке чтения контактов основной контакт не попадает в перечень пропусков. Другие сведения организации остаются доступны. |
| 10 | Неизвестный статус месяца выделен отдельно. Часы можно читать. Изменения, требующие известного статуса, заблокированы до успешной проверки. |
| 11 | Если сводка лицензий не отвечает, зависимые показатели показывают прочерки. Независимый список продолжает работать. Подтверждённое нулевое значение отображается как ноль. |
| 12 | При переходе по прямой ссылке на персональный запрос CRM проверяет доступный контакт по его идентификатору. Видны имя и связанная организация, если она есть. Если имя подтвердить нельзя, нужно выбрать человека заново. Имя в адрес не добавляется. |
| 18 | Каталог и карточка клиента заменяют некорректную ссылку доступной вкладкой, сохраняя остальные параметры. Старая ссылка на вкладку обслуживания продолжает открывать Drift. |
| 19 | При ошибке чтения настроек уведомлений можно повторить этот запрос. Лента остаётся доступна. |
| 20 | В договоре различаются установленная категория цен, отсутствие настройки и ошибка получения справочника. Сохранённый выбор остаётся виден. Новые или изменённые условия, зависящие от категории, требуют её проверки. |

### Телефон, поиск и перемещения

| № | Поведение |
| --- | --- |
| 15 | На телефоне у позиции предложения в одной карточке видны название, тип, количество, цена, скидка и итог. Внизу повторено действие сохранения. |
| 16 | В таблицах с действиями появился режим карточек. В подробной таблице закреплён первый столбец, при перемещении с клавиатуры строка прокручивается до активной кнопки. Проверено переключение на лидах. |
| 17 | При возврате из карточки восстанавливаются фильтры, ранее загруженные страницы, положение и фокус на записи. Проверены организации, товары, договоры, сделки, предложения и проекты. Если цель исчезла, предусмотрен переход к заголовку. |
| 21 | Счётчики в Drift переводят к спискам. Первое критическое оповещение можно открыть напрямую. Возврат переводит фокус к использованной кнопке. |
| 22 | В табеле есть переход к сегодняшнему дню с итогом часов. На телефоне предыдущие пустые дни текущей недели можно развернуть. После сохранения фокус возвращается к записи. |
| 23 | На странице интеграций есть переходы к исключениям, заданиям, доставке и истории с возвратом. На узком экране задания и запуски открываются по пять, есть поиск заданий. В сверке есть переход к расхождениям, в аудите подробности раскрываются на месте. |
| 24 | Общий поиск называется «Поиск в Parasoll» в переводе на язык интерфейса. Подсказка учитывает права и действие Enter. `#7123` ищет заявку при наличии доступа, обычный номер сохраняет поиск организации. |

## Как воспроизвести ключевые проверки

- [Предложения и навигация](../../apps/crm/web/e2e/portal-ux.spec.ts) и [интеграция с SQL](../../apps/crm/tests/Crm.IntegrationTests/QuotesApiTests.cs) проверяют потерю ответа после HTTP 201, повторное открытие, конфликт версий, сохранение и выпуск. [Проверки чисел](../../apps/crm/web/src/features/quotes/lineDraft.test.ts) охватывают ручную цену, цену каталога и округление.
- [Восстановление](../../apps/crm/web/e2e/portal-recovery.spec.ts) проверяет изменённые окна, импорт и отказы отдельных блоков. HTTP 503 подменяется отдельно для пакетов, связей, контактов, статуса месяца, показателей лицензий, категорий и настроек. Дополнительный отказ чтения контакта включён в проверку прямой ссылки.
- [Повседневные действия](../../apps/crm/web/e2e/portal-workflows.spec.ts) включают две позиции в предложении, персональный запрос по ссылке, переходы с клавиатуры, критические оповещения, понедельник, субботу, прошлую неделю и длинные списки заданий. [PowerOffice](../../apps/crm/web/e2e/poweroffice-time.spec.ts) использует подменённые ответы CRM. [Регистрация времени](../../apps/crm/web/e2e/time-draft.spec.ts) отдельно проверяет возвращение к полю.

## Проверка экранов

Дополнительный проход в Chromium охватил 80 состояний из [карты покрытия](PORTAL-FULL-UX-2026-12-12.md#карта-покрытия). Проверены 480 сочетаний после загрузки данных и шрифтов. На всех маршрутах основная область или диалог содержали текст. Ширина документа не превышала окно, необработанных ошибок страницы и ответов 5xx во время этих замеров не обнаружено.

| Язык и тема | Размер, CSS-пиксели | Экранов | С прокруткой внутри блока | Из них с содержимым шире видимой части в 2 раза или больше |
| --- | ---: | ---: | ---: | ---: |
| Английский, светлая | 320 × 640 | 80 | 31 | 29 |
| Английский, светлая | 390 × 844 | 80 | 30 | 22 |
| Английский, светлая | 768 × 1 024 | 80 | 32 | 1 |
| Английский, светлая | 1 440 × 900 | 80 | 2 | 0 |
| Bokmål, светлая | 320 × 640 | 80 | 31 | 29 |
| Nynorsk, тёмная | 390 × 844 | 80 | 30 | 18 |

На английском при 390 пикселях исходный замер дал 39 экранов с внутренней прокруткой, включая 31 с областью как минимум вдвое шире видимой части. Теперь таких экранов 30 и 22 соответственно. В расчёт попадают полосы вкладок и справочные таблицы. Состав синтетических записей в двух замерах мог различаться. По этим цифрам нельзя судить о времени выполнения задач.

На длинной странице интеграций первый прогон обнаружил превышение предела Firefox для полного снимка страницы в 32 767 пикселей. После изменения начальной выдачи заданий и запусков высота снимка в итоговом прогоне Firefox составила 8 627 пикселей при ширине 360. Она зависит от объёма тестовых данных. Проверка полного снимка сохранена. Переход к исключениям остаётся на экране, даже если блоки выше завершают загрузку позднее.

<details>
<summary>Все 80 состояний при ширине 390 пикселей, английский интерфейс</summary>

«Элементы» учитывает видимые в разметке кнопки, ссылки, поля, вкладки и переключатели раскрытия внутри основной области или открытого диалога, включая повторяющиеся. Горизонтальная прокрутка учитывалась у видимых областей шире 100 пикселей при переполнении больше 12 пикселей. Последняя графа отмечает случаи, когда содержимое хотя бы одной такой области было вдвое шире видимой части. Это геометрические замеры. Они не доказывают, что каждое действие проверено при всех правах и всех вариантах данных.

| Экран | Элементы | Области с прокруткой | От 2× |
| --- | ---: | ---: | ---: |
| Мой день | 18 | 0 | — |
| Состояние подключений | 6 | 0 | — |
| Оповещения | 13 | 0 | — |
| Заявки | 11 | 0 | — |
| Старая ссылка на наблюдения | 13 | 0 | — |
| Организации | 12 | 0 | — |
| Новая организация | 31 | 0 | — |
| Возможные дубли | 1 | 0 | — |
| Обзор клиента | 22 | 1 | — |
| Редактирование организации | 30 | 0 | — |
| Каталог | 10 | 0 | — |
| Новый товар | 16 | 0 | — |
| Карточка товара | 6 | 0 | — |
| Редактирование товара | 16 | 0 | — |
| Прайс-лист | 10 | 1 | Да |
| Договоры | 16 | 0 | — |
| Новый договор | 21 | 0 | — |
| Индексация | 4 | 0 | — |
| Правила SLA | 2 | 1 | Да |
| Пакет часов | 4 | 1 | Да |
| Договор | 12 | 1 | Да |
| Редактирование договора | 21 | 0 | — |
| Воронка | 9 | 0 | — |
| Лиды | 14 | 0 | — |
| Сделка | 12 | 1 | Да |
| Предложения | 7 | 0 | — |
| Новое предложение | 26 | 0 | — |
| Версия предложения | 34 | 0 | — |
| Маржа | 13 | 0 | — |
| Отчёт SLA | 2 | 0 | — |
| Миграция | 7 | 0 | — |
| Пользовательские поля | 1 | 1 | Да |
| Сводка компании | 5 | 0 | — |
| Уведомления | 11 | 0 | — |
| Расчётные периоды | 3 | 0 | — |
| Расчёт | 10 | 0 | — |
| Пилотная сверка | 14 | 3 | Да |
| Основа начисления | 7 | 0 | — |
| Счета | 4 | 0 | — |
| Проекты | 8 | 0 | — |
| Проект | 10 | 0 | — |
| Лицензии | 11 | 2 | Да |
| Мой табель | 8 | 0 | — |
| Финансовая проверка записи | 3 | 0 | — |
| Учёт и согласование часов | 25 | 0 | — |
| Шаблоны предложений | 3 | 1 | Да |
| Стадии воронки | 8 | 1 | Да |
| Техники | 7 | 0 | — |
| Контакт | 10 | 0 | — |
| Журнал аудита | 102 | 0 | — |
| Доступ к записям | 0 | 0 | — |
| Пользователи | 2 | 0 | — |
| Управление интеграциями | 46 | 2 | Да |
| Сопоставления | 19 | 1 | — |
| Персональные данные | 3 | 1 | Да |
| Открытие запроса | 3 | 0 | — |
| Карточка запроса | 11 | 0 | — |
| Обслуживание | 6 | 0 | — |
| Страница не найдена | 1 | 0 | — |
| Контакты клиента | 15 | 1 | — |
| Договоры клиента | 14 | 1 | — |
| Drift клиента | 16 | 1 | — |
| Счета клиента | 13 | 2 | — |
| События клиента | 14 | 1 | — |
| Сделки клиента | 15 | 3 | Да |
| Лицензии клиента | 11 | 1 | Да |
| Проекты клиента | 13 | 2 | Да |
| Почта клиента | 11 | 1 | Да |
| Документы клиента | 11 | 1 | Да |
| История клиента | 11 | 1 | Да |
| Прайс-листы каталога | 5 | 1 | Да |
| Категории каталога | 5 | 1 | Да |
| История товара | 6 | 0 | — |
| История договора | 7 | 0 | — |
| История миграции | 3 | 0 | — |
| Сверка миграции | 6 | 0 | — |
| Использование лицензий | 5 | 2 | Да |
| Сверка Microsoft | 6 | 2 | Да |
| Переписка по заявке | 16 | 0 | — |
| Старая вкладка Service | 16 | 1 | — |

</details>

## Проверка сборки и поведения

| Что проверено | Результат |
| --- | --- |
| CRM Release, .NET 10 | Сборка без ошибок и предупреждений |
| Сервер CRM | 957 модульных, 94 архитектурных и 812 интеграционных проверок с SQL Server |
| Веб-интерфейс | 653 теста Vitest в 90 файлах, ESLint, TypeScript и сборка Vite. Начальная загрузка 278,8 КБ gzip при бюджете 300 КБ |
| Playwright | 192 из 192. Chromium — 114 в светлой теме, 8 в тёмной и 4 мобильных сценария. Firefox и WebKit — по 33 критических сценария |
| Финансы клиента | 5 из 5 сценариев на отдельном локальном SQL Server. Счета и оплаты, целостность PDF, границы доступа, темы и узкие экраны |
| Дополнительная проверка диалогов | 15 окон × 4 способа выхода. Проверены Esc, отмена или закрытие, «Назад» и клик вне окна. После продолжения введённые значения сохранены |
| Локальный протокол для команды | В Chromium проверен цикл из 24 пробных записей с выгрузкой CSV. В Chromium, Firefox и WebKit проверены ввод, ограничения и ширины от 320 до 1 280 пикселей |
| Тестовые инструменты | Две проверки корневых скриптов, семь тестовой инфраструктуры, 13 проверок Node и восемь Python для инструментов нагрузки |

Проверки использовали локальный SQL Server, Web и Worker в режиме Release и имитаторы внешних API. Закреплённые сборки браузеров находились во временном каталоге. Для основного набора два независимых запуска Playwright использовали разные базы, порты и каталоги документов. В каждом запуске тесты выполнялись последовательно, без автоматических повторов. Дополнительная проверка закрытия окон и измерения ширины выполнены отдельно от постоянного набора тестов. Финальные запуски завершены без пропущенных тестов и разрешённых падений.

## Решения и ограничения

- В CRM нет новых зависимостей, службы или миграции БД. Идентификатор нового предложения определяется по сотруднику и случайному ключу запроса. Поиск результата повторно применяет обычные ограничения доступа к записи. Для совместимости сервер поддерживает старые вызовы без ключа создания и без заголовка `If-Match` при выпуске или согласовании. Защита от повтора и проверка показанной версии требуют передачи этих значений. Интерфейс Parasoll их передаёт.
- Во вкладке хранится только непрозрачный идентификатор незавершённой операции создания предложения или записи часов. Если браузер запрещает `sessionStorage`, остаётся память страницы. После перезагрузки в таком режиме результат нужно проверить вручную. Комментарии PowerOffice и ключи поставщика сюда не попадают.
- Возврат к списку действует внутри открытой вкладки. В памяти хранятся до 40 посещений с учётом пользователя и прав. Для части диалогов достаточно самого факта редактирования, чтобы спросить о выходе, даже если значение затем вернули вручную.
- Все новые тексты интерфейса добавлены на английском, Bokmål и Nynorsk. При проверке использованы эмулируемые размеры экрана. Реальные телефоны, экранные дикторы, повторение всех 170 исходных отказов и полевой тест с сотрудниками в эту проверку не входили.
- Расширение PowerOffice Go MCP по умолчанию выключено. Рабочая OAuth-регистрация Parasoll и доступ конкретной организации не проверялись. Краткоживущий доступ остаётся в памяти на время проверки, максимум пять минут. В рабочий табель ничего не передавалось. До реального подключения требуется отдельная приёмка в режиме `DryRun` по [инструкции](../migration/POWEROFFICE-MCP-TIME.md).
- Это локальная проверка изменений. Публикации, установки на VPS, обращения к сотрудникам и запуска GitHub CI не было.

## Проверка с тремя сотрудниками

[Открыть локальный лист наблюдений](PORTAL-PILOT-2026-12-12.html). В нём четыре задания для каждого участника на двух версиях портала. Всего 24 попытки. Таймер отмечает первое правильное действие и длительность задания. Можно записать число возвратов, подсказок и факты расхождений, потери или повторного создания. Итоги можно распечатать или выгрузить в CSV. Записи существуют до закрытия вкладки. Участники обозначены номерами. Данные никуда не отправляются.

Дайте участникам одинаковые учебные данные и меняйте порядок версий. Сравнивайте результаты одного человека в одной задаче. Сначала разберите каждый случай расхождения сумм, версий или получателей, потери ввода и повторного создания. Даже одна такая ошибка требует повторной проверки. Затем сравните время, возвраты и подсказки. В листе нет заранее заполненных результатов.

## Файлы этого этапа

<details>
<summary>Изменено или добавлено 117 файлов, включая тесты и документацию</summary>

| Каталог | Файлы |
| --- | --- |
| `apps/crm/src/Integrations/Crm.Integrations.PowerOffice/Time` | [TimeEndpoints.cs](../../apps/crm/src/Integrations/Crm.Integrations.PowerOffice/Time/TimeEndpoints.cs), [TimeReviewChannel.cs](../../apps/crm/src/Integrations/Crm.Integrations.PowerOffice/Time/TimeReviewChannel.cs) |
| `apps/crm/src/Modules/Sales/Crm.Sales/Domain` | [Quote.cs](../../apps/crm/src/Modules/Sales/Crm.Sales/Domain/Quote.cs) |
| `apps/crm/src/Modules/Sales/Crm.Sales/Features` | [QuoteDrafts.cs](../../apps/crm/src/Modules/Sales/Crm.Sales/Features/QuoteDrafts.cs), [QuoteFeatures.cs](../../apps/crm/src/Modules/Sales/Crm.Sales/Features/QuoteFeatures.cs), [QuoteService.cs](../../apps/crm/src/Modules/Sales/Crm.Sales/Features/QuoteService.cs) |
| `apps/crm/src/Modules/Sales/Crm.Sales` | [SalesModule.cs](../../apps/crm/src/Modules/Sales/Crm.Sales/SalesModule.cs) |
| `apps/crm/tests/Crm.IntegrationTests` | [QuotesApiTests.cs](../../apps/crm/tests/Crm.IntegrationTests/QuotesApiTests.cs) |
| `apps/crm/web/e2e` | [activity-navigation.spec.ts](../../apps/crm/web/e2e/activity-navigation.spec.ts), [alert-task.spec.ts](../../apps/crm/web/e2e/alert-task.spec.ts), [mobile.spec.ts](../../apps/crm/web/e2e/mobile.spec.ts), [portal-recovery.spec.ts](../../apps/crm/web/e2e/portal-recovery.spec.ts), [portal-ux.spec.ts](../../apps/crm/web/e2e/portal-ux.spec.ts), [portal-workflows.spec.ts](../../apps/crm/web/e2e/portal-workflows.spec.ts), [poweroffice-time.spec.ts](../../apps/crm/web/e2e/poweroffice-time.spec.ts), [sales-licensing.spec.ts](../../apps/crm/web/e2e/sales-licensing.spec.ts), [tickets.spec.ts](../../apps/crm/web/e2e/tickets.spec.ts), [time-draft.spec.ts](../../apps/crm/web/e2e/time-draft.spec.ts), [time-periods.spec.ts](../../apps/crm/web/e2e/time-periods.spec.ts) |
| `apps/crm/web/src/app` | [GlobalSearch.test.tsx](../../apps/crm/web/src/app/GlobalSearch.test.tsx), [GlobalSearch.tsx](../../apps/crm/web/src/app/GlobalSearch.tsx), [searchTypeAhead.test.tsx](../../apps/crm/web/src/app/searchTypeAhead.test.tsx) |
| `apps/crm/web/src/features/actions` | [ActionDialog.tsx](../../apps/crm/web/src/features/actions/ActionDialog.tsx) |
| `apps/crm/web/src/features/activities` | [ActivityDialog.tsx](../../apps/crm/web/src/features/activities/ActivityDialog.tsx) |
| `apps/crm/web/src/features/admin` | [IntegrationsPage.tsx](../../apps/crm/web/src/features/admin/IntegrationsPage.tsx), [MigrationPage.tsx](../../apps/crm/web/src/features/admin/MigrationPage.tsx), [TechniciansPage.tsx](../../apps/crm/web/src/features/admin/TechniciansPage.tsx) |
| `apps/crm/web/src/features/admin/migration` | [ImportPanel.tsx](../../apps/crm/web/src/features/admin/migration/ImportPanel.tsx) |
| `apps/crm/web/src/features/audit` | [AuditEntryCards.tsx](../../apps/crm/web/src/features/audit/AuditEntryCards.tsx), [AuditLogPage.tsx](../../apps/crm/web/src/features/audit/AuditLogPage.tsx), [ChangeList.tsx](../../apps/crm/web/src/features/audit/ChangeList.tsx) |
| `apps/crm/web/src/features/billing` | [BillingBasisPage.tsx](../../apps/crm/web/src/features/billing/BillingBasisPage.tsx), [BillingRunPage.tsx](../../apps/crm/web/src/features/billing/BillingRunPage.tsx), [BillingRunsPage.tsx](../../apps/crm/web/src/features/billing/BillingRunsPage.tsx) |
| `apps/crm/web/src/features/billing/pilot` | [ComparePanel.tsx](../../apps/crm/web/src/features/billing/pilot/ComparePanel.tsx), [CompareResult.tsx](../../apps/crm/web/src/features/billing/pilot/CompareResult.tsx), [PilotPage.tsx](../../apps/crm/web/src/features/billing/pilot/PilotPage.tsx) |
| `apps/crm/web/src/features/catalog` | [CatalogDialogs.tsx](../../apps/crm/web/src/features/catalog/CatalogDialogs.tsx), [CatalogPage.tsx](../../apps/crm/web/src/features/catalog/CatalogPage.tsx), [PriceListPage.tsx](../../apps/crm/web/src/features/catalog/PriceListPage.tsx), [PriceSheetForm.tsx](../../apps/crm/web/src/features/catalog/PriceSheetForm.tsx), [ProductFormPage.tsx](../../apps/crm/web/src/features/catalog/ProductFormPage.tsx) |
| `apps/crm/web/src/features/contacts` | [ContactDialogs.tsx](../../apps/crm/web/src/features/contacts/ContactDialogs.tsx), [ContactPage.tsx](../../apps/crm/web/src/features/contacts/ContactPage.tsx) |
| `apps/crm/web/src/features/contracts` | [ContractDetailPage.tsx](../../apps/crm/web/src/features/contracts/ContractDetailPage.tsx), [ContractDialogs.tsx](../../apps/crm/web/src/features/contracts/ContractDialogs.tsx), [ContractFormPage.tsx](../../apps/crm/web/src/features/contracts/ContractFormPage.tsx), [ContractsPage.tsx](../../apps/crm/web/src/features/contracts/ContractsPage.tsx), [HourBankList.tsx](../../apps/crm/web/src/features/contracts/HourBankList.tsx), [HourBankPage.tsx](../../apps/crm/web/src/features/contracts/HourBankPage.tsx), [OrganizationContractsTab.tsx](../../apps/crm/web/src/features/contracts/OrganizationContractsTab.tsx), [OrganizationPicker.tsx](../../apps/crm/web/src/features/contracts/OrganizationPicker.tsx), [SlaPoliciesPage.tsx](../../apps/crm/web/src/features/contracts/SlaPoliciesPage.tsx) |
| `apps/crm/web/src/features/customfields` | [CustomFieldsAdminPage.tsx](../../apps/crm/web/src/features/customfields/CustomFieldsAdminPage.tsx) |
| `apps/crm/web/src/features/integrations` | [DeliveryPanel.tsx](../../apps/crm/web/src/features/integrations/DeliveryPanel.tsx), [LinkedSystemsPanel.tsx](../../apps/crm/web/src/features/integrations/LinkedSystemsPanel.tsx), [MappingsPage.tsx](../../apps/crm/web/src/features/integrations/MappingsPage.tsx), [MonitoringPanel.tsx](../../apps/crm/web/src/features/integrations/MonitoringPanel.tsx) |
| `apps/crm/web/src/features/licensing` | [LicenseUsageViews.tsx](../../apps/crm/web/src/features/licensing/LicenseUsageViews.tsx), [LicensesPage.tsx](../../apps/crm/web/src/features/licensing/LicensesPage.tsx) |
| `apps/crm/web/src/features/notifications` | [NotificationsPage.tsx](../../apps/crm/web/src/features/notifications/NotificationsPage.tsx) |
| `apps/crm/web/src/features/organizations` | [OrganizationDetailPage.tsx](../../apps/crm/web/src/features/organizations/OrganizationDetailPage.tsx), [OrganizationFormPage.tsx](../../apps/crm/web/src/features/organizations/OrganizationFormPage.tsx), [OrganizationsPage.tsx](../../apps/crm/web/src/features/organizations/OrganizationsPage.tsx) |
| `apps/crm/web/src/features/privacy` | [NewPrivacyCasePage.tsx](../../apps/crm/web/src/features/privacy/NewPrivacyCasePage.tsx), [PrivacyCasePage.test.tsx](../../apps/crm/web/src/features/privacy/PrivacyCasePage.test.tsx), [PrivacyCasePage.tsx](../../apps/crm/web/src/features/privacy/PrivacyCasePage.tsx), [PrivacyReceiptPanel.tsx](../../apps/crm/web/src/features/privacy/PrivacyReceiptPanel.tsx) |
| `apps/crm/web/src/features/projects` | [OrganizationProjectsTab.tsx](../../apps/crm/web/src/features/projects/OrganizationProjectsTab.tsx), [ProjectDialog.tsx](../../apps/crm/web/src/features/projects/ProjectDialog.tsx), [ProjectPage.tsx](../../apps/crm/web/src/features/projects/ProjectPage.tsx), [ProjectPhaseForms.tsx](../../apps/crm/web/src/features/projects/ProjectPhaseForms.tsx), [ProjectsPage.tsx](../../apps/crm/web/src/features/projects/ProjectsPage.tsx) |
| `apps/crm/web/src/features/quotes` | [QuoteDialogs.tsx](../../apps/crm/web/src/features/quotes/QuoteDialogs.tsx), [QuoteLines.tsx](../../apps/crm/web/src/features/quotes/QuoteLines.tsx), [QuotePage.tsx](../../apps/crm/web/src/features/quotes/QuotePage.tsx), [QuoteRecordScope.test.tsx](../../apps/crm/web/src/features/quotes/QuoteRecordScope.test.tsx), [QuoteTemplatesPage.tsx](../../apps/crm/web/src/features/quotes/QuoteTemplatesPage.tsx), [QuotesPage.tsx](../../apps/crm/web/src/features/quotes/QuotesPage.tsx), [api.ts](../../apps/crm/web/src/features/quotes/api.ts), [lineDraft.test.ts](../../apps/crm/web/src/features/quotes/lineDraft.test.ts), [lineDraft.ts](../../apps/crm/web/src/features/quotes/lineDraft.ts), [quoteForm.ts](../../apps/crm/web/src/features/quotes/quoteForm.ts), [types.ts](../../apps/crm/web/src/features/quotes/types.ts), [useQuoteReceipt.ts](../../apps/crm/web/src/features/quotes/useQuoteReceipt.ts) |
| `apps/crm/web/src/features/sales` | [LeadsPage.tsx](../../apps/crm/web/src/features/sales/LeadsPage.tsx), [OpportunityDialog.tsx](../../apps/crm/web/src/features/sales/OpportunityDialog.tsx), [PipelinePage.tsx](../../apps/crm/web/src/features/sales/PipelinePage.tsx) |
| `apps/crm/web/src/features/service` | [OperationsTab.tsx](../../apps/crm/web/src/features/service/OperationsTab.tsx) |
| `apps/crm/web/src/features/service/alerts` | [AlertTaskDialog.tsx](../../apps/crm/web/src/features/service/alerts/AlertTaskDialog.tsx) |
| `apps/crm/web/src/features/time` | [PowerOfficeTime.test.tsx](../../apps/crm/web/src/features/time/PowerOfficeTime.test.tsx), [PowerOfficeTime.tsx](../../apps/crm/web/src/features/time/PowerOfficeTime.tsx), [TaskTimeEntry.test.tsx](../../apps/crm/web/src/features/time/TaskTimeEntry.test.tsx), [TimeEntriesPage.tsx](../../apps/crm/web/src/features/time/TimeEntriesPage.tsx), [TimeEntryDialog.tsx](../../apps/crm/web/src/features/time/TimeEntryDialog.tsx), [TimesheetDay.tsx](../../apps/crm/web/src/features/time/TimesheetDay.tsx), [TimesheetPage.tsx](../../apps/crm/web/src/features/time/TimesheetPage.tsx), [useTimeReceipt.ts](../../apps/crm/web/src/features/time/useTimeReceipt.ts) |
| `apps/crm/web/src/i18n/locales` | [en.json](../../apps/crm/web/src/i18n/locales/en.json), [nb.json](../../apps/crm/web/src/i18n/locales/nb.json), [nn.json](../../apps/crm/web/src/i18n/locales/nn.json) |
| `apps/crm/web/src/shared/components` | [CheckFailure.tsx](../../apps/crm/web/src/shared/components/CheckFailure.tsx), [JumpLinks.tsx](../../apps/crm/web/src/shared/components/JumpLinks.tsx), [Panel.tsx](../../apps/crm/web/src/shared/components/Panel.tsx), [ScrollTable.tsx](../../apps/crm/web/src/shared/components/ScrollTable.tsx) |
| `apps/crm/web/src/shared/forms` | [DraftDialog.tsx](../../apps/crm/web/src/shared/forms/DraftDialog.tsx), [FormIssues.tsx](../../apps/crm/web/src/shared/forms/FormIssues.tsx), [receiptStorage.ts](../../apps/crm/web/src/shared/forms/receiptStorage.ts), [useUnsavedChanges.ts](../../apps/crm/web/src/shared/forms/useUnsavedChanges.ts) |
| `apps/crm/web/src/shared/utils` | [jumpTo.ts](../../apps/crm/web/src/shared/utils/jumpTo.ts), [useListReturn.ts](../../apps/crm/web/src/shared/utils/useListReturn.ts), [useMediaQuery.ts](../../apps/crm/web/src/shared/utils/useMediaQuery.ts) |
| `docs` | [AI_CONTEXT_MAP.md](../../docs/AI_CONTEXT_MAP.md) |
| `docs/migration` | [POWEROFFICE-MCP-TIME.md](../../docs/migration/POWEROFFICE-MCP-TIME.md) |
| `docs/ux` | [PORTAL-FULL-UX-2026-12-12.md](../../docs/ux/PORTAL-FULL-UX-2026-12-12.md), [PORTAL-FULL-UX-FIXES-2026-12-12.md](../../docs/ux/PORTAL-FULL-UX-FIXES-2026-12-12.md), [PORTAL-PILOT-2026-12-12.html](../../docs/ux/PORTAL-PILOT-2026-12-12.html) |

</details>
