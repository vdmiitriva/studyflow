"use strict";

/*
 * tasks.js: экран «Задачи» (шаг 2.2: список, фильтры, сортировка).
 * Адрес API: GET /tasks/?status=&subject_id=&date_filter=&sort_by=&order=
 * Фильтрует и сортирует сервер, мы только отправляем выбор пользователя.
 */

const STATUS_LABELS = {
  todo: "К выполнению",
  in_progress: "В процессе",
  completed: "Выполнена",
};

const PRIORITY_LABELS = {
  low: "Низкий приоритет",
  medium: "Средний приоритет",
  high: "Высокий приоритет",
};

const DATE_FILTERS = [
  { value: "", label: "Все" },
  { value: "today", label: "Сегодня" },
  { value: "overdue", label: "Просроченные" },
  { value: "upcoming", label: "Ближайшие" },
];

const STATUS_OPTIONS = [
  { value: "", label: "Любой статус" },
  { value: "todo", label: STATUS_LABELS.todo },
  { value: "in_progress", label: STATUS_LABELS.in_progress },
  { value: "completed", label: STATUS_LABELS.completed },
];

const SORT_OPTIONS = [
  { value: "newest", label: "Сначала новые", sort_by: "created_at", order: "desc" },
  { value: "oldest", label: "Сначала старые", sort_by: "created_at", order: "asc" },
  { value: "deadline_asc", label: "Срок: сначала ближайшие", sort_by: "deadline", order: "asc" },
  { value: "deadline_desc", label: "Срок: сначала дальние", sort_by: "deadline", order: "desc" },
];

// Собирает адрес запроса из выбранных фильтров.
function tasksQuery(filters) {
  const sort = SORT_OPTIONS.find((option) => option.value === filters.sort);
  const params = new URLSearchParams({ sort_by: sort.sort_by, order: sort.order });
  if (filters.date) params.set("date_filter", filters.date);
  if (filters.status) params.set("status", filters.status);
  if (filters.subject) params.set("subject_id", filters.subject);
  return `/tasks/?${params}`;
}

// Просрочена ли задача: срок прошёл, а она не выполнена.
function isOverdue(task, now = new Date()) {
  return Boolean(task.deadline) && task.status !== "completed" && new Date(task.deadline) < now;
}

function renderTasks(container) {
  const filters = { date: "", status: "", subject: "", sort: "newest" };
  let subjectsById = new Map();
  let requestId = 0; // номер последнего запроса: нужен, чтобы отбросить запоздавшие ответы

  // ----- панель фильтров -----
  const dateChips = ui.el("div", { class: "chip-row", role: "group", "aria-label": "Срок" });

  function makeSelect(options, onChange) {
    const select = ui.el(
      "select",
      { class: "select" },
      options.map((option) => ui.el("option", { value: option.value }, option.label)),
    );
    select.addEventListener("change", () => onChange(select.value));
    return select;
  }

  const statusSelect = makeSelect(STATUS_OPTIONS, (value) => {
    filters.status = value;
    loadTasks();
  });
  const subjectSelect = makeSelect([{ value: "", label: "Все предметы" }], (value) => {
    filters.subject = value;
    loadTasks();
  });
  const sortSelect = makeSelect(SORT_OPTIONS, (value) => {
    filters.sort = value;
    loadTasks();
  });

  function labeled(text, select) {
    return ui.el("label", { class: "field" }, ui.el("span", {}, text), select);
  }

  function drawChips() {
    dateChips.replaceChildren(
      ...DATE_FILTERS.map((option) =>
        ui.el(
          "button",
          {
            class: "chip-btn",
            type: "button",
            "aria-pressed": String(filters.date === option.value),
            onclick: () => {
              filters.date = option.value;
              drawChips();
              loadTasks();
            },
          },
          option.label,
        ),
      ),
    );
  }

  function hasActiveFilters() {
    return Boolean(filters.date || filters.status || filters.subject);
  }

  function resetFilters() {
    filters.date = "";
    filters.status = "";
    filters.subject = "";
    statusSelect.value = "";
    subjectSelect.value = "";
    drawChips();
    loadTasks();
  }

  const listBox = ui.el("div");
  container.append(
    ui.el("div", { class: "page-head" }, ui.el("h1", {}, "Задачи")),
    ui.el(
      "div",
      { class: "card filters" },
      dateChips,
      ui.el(
        "div",
        { class: "filter-selects" },
        labeled("Статус", statusSelect),
        labeled("Предмет", subjectSelect),
        labeled("Сортировка", sortSelect),
      ),
    ),
    listBox,
  );

  // ----- список -----
  function taskRow(task) {
    const subject = subjectsById.get(task.subject_id);
    const overdue = isOverdue(task);

    const meta = [ui.el("span", {}, subject ? subject.name : "Без предмета")];
    if (task.deadline) {
      const when = formatDeadline(task.deadline, app.user.timezone);
      meta.push(ui.el("span", { class: overdue ? "overdue" : "" }, `${overdue ? "Просрочено" : "Срок"}: ${when}`));
    }
    meta.push(ui.el("span", {}, PRIORITY_LABELS[task.priority] ?? task.priority));
    if (task.estimate_minutes) {
      meta.push(ui.el("span", {}, formatDuration(task.estimate_minutes)));
    }

    return ui.el(
      "div",
      { class: "list-item" },
      ui.el("span", {
        class: "dot",
        style: `background:${subject ? safeColor(subject.color) : "#C9C9C9"}`,
        "aria-hidden": "true",
      }),
      ui.el(
        "div",
        { class: "grow" },
        ui.el("div", { class: "task-title" + (task.status === "completed" ? " done" : "") }, task.title),
        ui.el("div", { class: "task-meta muted" }, meta),
      ),
      task.status === "todo" ? null : ui.el("span", { class: "badge" }, STATUS_LABELS[task.status] ?? task.status),
    );
  }

  function drawTasks(tasks) {
    if (tasks.length > 0) {
      listBox.replaceChildren(ui.el("div", { class: "card list" }, tasks.map(taskRow)));
      return;
    }
    listBox.replaceChildren(
      hasActiveFilters()
        ? ui.el(
            "div",
            { class: "card empty" },
            ui.el("p", { class: "muted" }, "Ничего не найдено. Попробуйте изменить фильтры."),
            ui.el("button", { class: "btn", type: "button", onclick: resetFilters }, "Сбросить фильтры"),
          )
        : ui.el("div", { class: "card empty" }, ui.el("p", { class: "muted" }, "Задач пока нет.")),
    );
  }

  function showError(err, retry) {
    listBox.replaceChildren(
      ui.el(
        "div",
        { class: "card" },
        ui.el("p", { class: "message error" }, api.errorText(err)),
        ui.el("button", { class: "btn", type: "button", onclick: retry }, "Повторить"),
      ),
    );
  }

  async function loadTasks() {
    const mine = ++requestId;
    listBox.replaceChildren(ui.el("p", { class: "muted" }, "Загрузка…"));
    try {
      const tasks = await api.get(tasksQuery(filters));
      if (mine !== requestId) return; // пока ждали, пользователь выбрал другой фильтр
      drawTasks(tasks);
    } catch (err) {
      if (mine !== requestId) return;
      showError(err, loadTasks);
    }
  }

  // Предметы нужны для цвета точки, названия и списка в фильтре.
  async function start() {
    try {
      const subjects = await api.get("/subjects/");
      subjectsById = new Map(subjects.map((subject) => [subject.id, subject]));
      const named = [...subjects].sort((a, b) => a.name.localeCompare(b.name, "ru"));
      subjectSelect.replaceChildren(
        ui.el("option", { value: "" }, "Все предметы"),
        ...named.map((subject) => ui.el("option", { value: subject.id }, subject.name)),
      );
    } catch (err) {
      showError(err, start);
      return;
    }
    loadTasks();
  }

  drawChips();
  start();
}
