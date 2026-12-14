"use strict";

/*
 * today.js: экран «Сегодня».
 * Все данные приходят одним запросом GET /home. Раз в минуту (и когда вы возвращаетесь
 * на вкладку) мы запрашиваем их заново, поэтому «Сейчас» и «До следующего» не устаревают.
 * Действия: PATCH /tasks/{id}, чтобы выполнить, приостановить или начать задачу.
 */

const REFRESH_MS = 60 * 1000;

function hhmm(instant, zone) {
  return tz.instantToWall(instant, zone).slice(11, 16);
}

// "10:00–11:30" по часам пользователя.
function timeRange(startInstant, endInstant, zone) {
  return `${hhmm(startInstant, zone)}–${hhmm(endInstant, zone)}`;
}

// "через 1 ч 15 мин" или "сейчас".
function untilText(startInstant, now = new Date()) {
  const minutes = Math.ceil((new Date(startInstant) - now) / 60000);
  return minutes <= 0 ? "сейчас" : `через ${formatDuration(minutes)}`;
}

// "Воскресенье, 22 ноября" по часам пользователя.
function todayDateText(zone, now = new Date()) {
  const [year, month, day] = tz.instantToWall(now, zone).slice(0, 10).split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return capitalize(`${WEEKDAYS[weekday]}, ${day} ${MONTHS_GENITIVE[month - 1]}`);
}

// Процент для полоски: целое число от 0 до 100, что бы ни прислали.
function clampPercent(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(100, Math.max(0, Math.round(number))) : 0;
}

function renderToday(container) {
  const zone = app.user.timezone;
  const greetingName = app.user.name || app.user.email || "друг";
  let alive = true;

  const dateNode = ui.el("p", { class: "muted today-date" }, todayDateText(zone));
  const content = ui.el("div");

  container.append(ui.el("h1", {}, `Здравствуйте, ${greetingName}!`), dateNode, content);

  const subjectDot = (subject) =>
    ui.el("span", {
      class: "dot",
      style: `background:${subject ? safeColor(subject.color) : "#C9C9C9"}`,
      "aria-hidden": "true",
    });

  // ----- действия над задачами -----
  async function changeStatus(taskId, status) {
    await api.patch(`/tasks/${taskId}`, { status });
  }

  async function act(button, work, message) {
    try {
      await ui.withBusy(button, work);
      ui.toast(message);
      load({ quiet: true });
    } catch (err) {
      ui.toast(api.errorText(err), "error");
    }
  }

  // «Начать»: выбранная задача становится текущей, прежняя возвращается в «К выполнению».
  function startTask(task, current, button) {
    return act(
      button,
      async () => {
        await changeStatus(task.id, "in_progress");
        if (current && current.id !== task.id) {
          await changeStatus(current.id, "todo");
        }
      },
      "Задача начата",
    );
  }

  // ----- карточки -----
  function nowCard(blocks) {
    return ui.el(
      "section",
      { class: "card" },
      ui.el("p", { class: "card-label" }, "Сейчас"),
      blocks.length === 0
        ? ui.el("p", { class: "muted" }, "Сейчас ничего не запланировано.")
        : ui.el(
            "div",
            {},
            blocks.map((block) =>
              ui.el(
                "div",
                { class: "list-item" },
                subjectDot(block.subject),
                ui.el(
                  "div",
                  { class: "grow" },
                  ui.el("div", { class: "task-title" }, block.title),
                  ui.el("div", { class: "muted" }, timeRange(block.starts_at, block.ends_at, zone)),
                ),
              ),
            ),
          ),
    );
  }

  function nextCard(next) {
    return ui.el(
      "section",
      { class: "card" },
      ui.el("p", { class: "card-label" }, "До следующего события"),
      next
        ? ui.el(
            "div",
            {},
            ui.el("p", { class: "big" }, untilText(next.starts_at)),
            ui.el("div", { class: "task-title" }, next.title),
            ui.el("div", { class: "muted" }, describeRange(next.starts_at, next.ends_at, zone)),
          )
        : ui.el("p", { class: "muted" }, "Больше запланированных блоков нет."),
    );
  }

  function currentTaskCard(task, hasSuggestions) {
    if (!task) {
      return ui.el(
        "section",
        { class: "card" },
        ui.el("p", { class: "card-label" }, "Текущая задача"),
        ui.el(
          "p",
          { class: "muted" },
          hasSuggestions
            ? "Сейчас нет задачи в работе. Выберите одну из списка ниже и нажмите «Начать»."
            : "Сейчас нет задачи в работе.",
        ),
      );
    }
    const meta = [
      ui.el("span", { class: "meta-subject" }, subjectDot(task.subject), task.subject ? task.subject.name : "Без предмета"),
      ui.el("span", {}, PRIORITY_LABELS[task.priority] ?? task.priority),
    ];
    if (task.deadline) {
      const overdue = task.urgency === "overdue";
      meta.push(
        ui.el("span", { class: overdue ? "overdue" : "" }, `${overdue ? "Просрочено" : "Срок"}: ${formatDeadline(task.deadline, zone)}`),
      );
    }
    if (task.estimate_minutes) {
      meta.push(ui.el("span", {}, formatDuration(task.estimate_minutes)));
    }
    const done = ui.el("button", { class: "btn btn-primary", type: "button", onclick: () => act(done, () => changeStatus(task.id, "completed"), "Задача выполнена") }, "Выполнена");
    const pause = ui.el("button", { class: "btn", type: "button", onclick: () => act(pause, () => changeStatus(task.id, "todo"), "Задача приостановлена") }, "Приостановить");
    return ui.el(
      "section",
      { class: "card" },
      ui.el("p", { class: "card-label" }, "Текущая задача"),
      ui.el("div", { class: "big" }, task.title),
      ui.el("div", { class: "task-meta muted" }, meta),
      ui.el("div", { class: "today-actions" }, done, pause),
    );
  }

  function suggestedCard(tasks, current) {
    return ui.el(
      "section",
      { class: "card" },
      ui.el("h2", {}, "Можно начать сейчас"),
      tasks.length === 0
        ? ui.el("p", { class: "muted" }, "Подходящих задач нет. Добавьте задачи на экране «Задачи».")
        : ui.el(
            "div",
            {},
            tasks.map((task) => {
              const start = ui.el("button", { class: "btn", type: "button", "aria-label": `Начать: ${task.title}`, onclick: () => startTask(task, current, start) }, "Начать");
              const meta = [ui.el("span", {}, task.subject ? task.subject.name : "Без предмета")];
              const why = reasonText(task.reason);
              if (why) meta.push(ui.el("span", { class: "reason" }, why));
              if (task.estimate_minutes) meta.push(ui.el("span", {}, formatDuration(task.estimate_minutes)));
              return ui.el(
                "div",
                { class: "list-item" },
                subjectDot(task.subject),
                ui.el("div", { class: "grow" }, ui.el("div", { class: "task-title" }, task.title), ui.el("div", { class: "task-meta muted" }, meta)),
                start,
              );
            }),
          ),
    );
  }

  function freeCard(windows) {
    return ui.el(
      "section",
      { class: "card" },
      ui.el("h2", {}, "Свободное время сегодня"),
      windows.length === 0
        ? ui.el("p", { class: "muted" }, "На сегодня свободных окон нет.")
        : ui.el(
            "div",
            {},
            windows.map((w) =>
              ui.el(
                "div",
                { class: "stat-row" },
                ui.el("span", {}, timeRange(w.starts_at, w.ends_at, zone)),
                ui.el("span", { class: "muted" }, formatDuration(w.minutes)),
              ),
            ),
          ),
      ui.el("a", { class: "today-link", href: "#/calendar" }, "Открыть календарь"),
    );
  }

  function deadlinesCard(deadlines) {
    return ui.el(
      "section",
      { class: "card" },
      ui.el("h2", {}, "Ближайшие дедлайны"),
      ui.el(
        "div",
        { class: "counters" },
        ui.el("span", { class: "counter" + (deadlines.overdue_total > 0 ? " bad" : "") }, `Просрочено: ${deadlines.overdue_total}`),
        ui.el("span", { class: "counter" }, `Впереди: ${deadlines.upcoming_total}`),
      ),
      deadlines.tasks.length === 0
        ? ui.el("p", { class: "muted" }, "Задач со сроком нет.")
        : ui.el(
            "div",
            {},
            deadlines.tasks.map((task) => {
              const overdue = task.urgency === "overdue";
              return ui.el(
                "div",
                { class: "list-item" },
                subjectDot(task.subject),
                ui.el(
                  "div",
                  { class: "grow" },
                  ui.el("div", { class: "task-title" }, task.title),
                  ui.el(
                    "div",
                    { class: "task-meta muted" },
                    ui.el("span", {}, task.subject ? task.subject.name : "Без предмета"),
                    ui.el("span", { class: overdue ? "overdue" : "" }, `${overdue ? "Просрочено" : "Срок"}: ${formatDeadline(task.deadline, zone)}`),
                  ),
                ),
              );
            }),
          ),
      ui.el("a", { class: "today-link", href: "#/tasks" }, "Все задачи"),
    );
  }

  function weekCard(week) {
    const row = (label, value, bad = false) =>
      ui.el("div", { class: "stat-row" + (bad && value > 0 ? " bad" : "") }, ui.el("span", {}, label), ui.el("span", {}, String(value)));
    return ui.el(
      "section",
      { class: "card" },
      ui.el("h2", {}, "Эта неделя"),
      week.total === 0
        ? ui.el("p", { class: "muted" }, "На этой неделе задач со сроком нет.")
        : ui.el(
            "div",
            {},
            ui.el("div", { class: "stat-row" }, ui.el("span", {}, "Выполнено"), ui.el("span", {}, `${clampPercent(week.percent)}%`)),
            ui.el("div", { class: "progress", role: "img", "aria-label": `Выполнено ${clampPercent(week.percent)}%` }, ui.el("span", { style: `width:${clampPercent(week.percent)}%` })),
            row("Выполнено задач", week.completed),
            row("В процессе", week.in_progress),
            row("Осталось", week.todo),
            row("Просрочено", week.overdue, true),
            row("Всего за неделю", week.total),
          ),
    );
  }

  function draw(data) {
    dateNode.textContent = todayDateText(zone);
    content.replaceChildren(
      ui.el(
        "div",
        { class: "today-grid" },
        ui.el(
          "div",
          { class: "today-main" },
          ui.el("div", { class: "two-cards" }, nowCard(data.now), nextCard(data.next)),
          currentTaskCard(data.current_task, data.suggested.length > 0),
          suggestedCard(data.suggested, data.current_task),
          freeCard(data.free_today),
        ),
        ui.el("div", { class: "today-side" }, deadlinesCard(data.deadlines), weekCard(data.week)),
      ),
    );
  }

  // quiet: обновить без надписи «Загрузка…» (автообновление и после действий).
  async function load({ quiet = false } = {}) {
    if (!quiet) {
      content.replaceChildren(ui.el("p", { class: "muted" }, "Загрузка…"));
    }
    try {
      const data = await api.get("/home");
      if (alive) draw(data);
    } catch (err) {
      if (!alive) return;
      content.replaceChildren(
        ui.el(
          "div",
          { class: "card" },
          ui.el("p", { class: "message error" }, api.errorText(err)),
          ui.el("button", { class: "btn", type: "button", onclick: () => load() }, "Повторить"),
        ),
      );
    }
  }

  // Автообновление раз в минуту и при возвращении на вкладку.
  const timer = setInterval(() => load({ quiet: true }), REFRESH_MS);
  const onVisible = () => {
    if (!document.hidden) load({ quiet: true });
  };
  document.addEventListener("visibilitychange", onVisible);
  load();

  // Уходя с экрана, останавливаем автообновление.
  return () => {
    alive = false;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
