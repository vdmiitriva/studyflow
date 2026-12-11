"use strict";

/*
 * tasks.js: экран «Задачи»: список, фильтры, создание, правка, отметка
 * «выполнено», удаление.
 * Адреса API: GET /tasks/?status=&subject_id=&date_filter=&sort_by=&order=,
 * POST /tasks/, PATCH /tasks/{id}, DELETE /tasks/{id}.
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

const PRIORITY_CHOICES = [
  { value: "low", label: "Низкий" },
  { value: "medium", label: "Средний" },
  { value: "high", label: "Высокий" },
];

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

// Один и тот же ли это момент (обе стороны могут быть null).
function sameInstant(a, b) {
  if (!a || !b) return !a && !b;
  return new Date(a).getTime() === new Date(b).getTime();
}

/*
 * Окно «Новая задача» (task === null) или «Изменить задачу».
 * subjects: предметы для списка; defaults.subject: какой предмет выбрать заранее;
 * onSaved(этоИзменение) вызывается после успешного сохранения.
 */
function openTaskForm(task, subjects, defaults, onSaved) {
  const isEdit = task !== null;
  const zone = app.user.timezone;
  let priority = isEdit ? task.priority : "medium";
  let deadlineTouched = false;

  const error = ui.el("p", { class: "message error", role: "alert", hidden: true });

  const title = ui.el("input", { type: "text", name: "title", maxlength: 200, autocomplete: "off" });
  title.value = isEdit ? task.title : "";

  const description = ui.el("textarea", { name: "description", rows: 3 });
  description.value = isEdit ? (task.description ?? "") : "";

  const subjectSelect = ui.el(
    "select",
    { name: "subject" },
    ui.el("option", { value: "" }, "Без предмета"),
    ...subjects.map((subject) => ui.el("option", { value: subject.id }, subject.name)),
  );
  subjectSelect.value = isEdit ? (task.subject_id ?? "") : (defaults.subject ?? "");

  // Срок вводится по часам пользователя (его часовой пояс из профиля), а на сервер
  // уходит точный момент. Значение поля это строка "2026-11-25T23:59".
  const deadline = ui.el("input", { type: "datetime-local", name: "deadline" });
  deadline.value = isEdit && task.deadline ? tz.instantToWall(task.deadline, zone).slice(0, 16) : "";
  deadline.addEventListener("input", () => {
    deadlineTouched = true;
  });
  const clearDeadline = ui.el(
    "button",
    {
      class: "btn btn-text",
      type: "button",
      onclick: () => {
        deadline.value = "";
        deadlineTouched = true;
      },
    },
    "Убрать срок",
  );

  const priorityChoices = PRIORITY_CHOICES.map((choice) =>
    ui.el(
      "label",
      { class: "chip-radio" },
      ui.el("input", {
        type: "radio",
        name: "priority",
        value: choice.value,
        checked: choice.value === priority,
        onchange: () => {
          priority = choice.value;
        },
      }),
      ui.el("span", {}, choice.label),
    ),
  );

  const estimate = ui.el("input", { type: "number", name: "estimate", min: 1, max: 1440, inputmode: "numeric" });
  estimate.value = isEdit && task.estimate_minutes ? String(task.estimate_minutes) : "";
  const estimateHint = ui.el("p", { class: "muted hint" });
  function updateEstimateHint() {
    const value = Number(estimate.value);
    estimateHint.textContent =
      estimate.value.trim() !== "" && Number.isInteger(value) && value >= 1 ? `Это ${formatDuration(value)}` : "";
  }
  estimate.addEventListener("input", updateEstimateHint);
  updateEstimateHint();

  const statusSelect = isEdit
    ? ui.el(
        "select",
        { name: "status" },
        ["todo", "in_progress", "completed"].map((value) => ui.el("option", { value }, STATUS_LABELS[value])),
      )
    : null;
  if (statusSelect) statusSelect.value = task.status;

  const save = ui.el("button", { class: "btn btn-primary", type: "submit" }, "Сохранить");
  const cancel = ui.el("button", { class: "btn", type: "button", onclick: () => dialog.close() }, "Отмена");

  const form = ui.el(
    "form",
    {
      novalidate: true,
      onsubmit: (event) => {
        event.preventDefault();
        submit();
      },
    },
    ui.el("label", { class: "field" }, ui.el("span", {}, "Название"), title),
    ui.el("label", { class: "field" }, ui.el("span", {}, "Описание (необязательно)"), description),
    ui.el("label", { class: "field" }, ui.el("span", {}, "Предмет"), subjectSelect),
    ui.el(
      "div",
      { class: "field" },
      ui.el("label", {}, ui.el("span", {}, "Срок (по вашему часовому поясу)"), deadline),
      clearDeadline,
    ),
    ui.el(
      "fieldset",
      { class: "swatches" },
      ui.el("legend", {}, "Приоритет"),
      ui.el("div", { class: "chip-row" }, priorityChoices),
    ),
    ui.el(
      "label",
      { class: "field" },
      ui.el("span", {}, "Оценка времени, минут (необязательно)"),
      estimate,
      estimateHint,
    ),
    statusSelect ? ui.el("label", { class: "field" }, ui.el("span", {}, "Статус"), statusSelect) : null,
    error, // сообщение об ошибке стоит прямо над кнопками: так его видно
    ui.el("div", { class: "modal-actions" }, cancel, save),
  );

  const dialog = ui.modal(isEdit ? "Изменить задачу" : "Новая задача", form, { persistent: true });

  function showError(text) {
    error.textContent = text;
    error.hidden = false;
    error.scrollIntoView({ block: "nearest" });
  }

  async function submit() {
    error.hidden = true;

    const trimmedTitle = title.value.trim();
    if (!trimmedTitle) {
      showError("Введите название задачи.");
      return;
    }

    let estimateMinutes = null;
    if (estimate.value.trim() !== "") {
      estimateMinutes = Number(estimate.value);
      if (!Number.isInteger(estimateMinutes) || estimateMinutes < 1 || estimateMinutes > 1440) {
        showError("Оценка времени: целое число минут от 1 до 1440.");
        return;
      }
    }

    const values = {
      title: trimmedTitle,
      description: description.value.trim() || null,
      subject_id: subjectSelect.value || null,
      deadline: deadline.value ? tz.wallToInstant(deadline.value, zone).toISOString() : null,
      priority,
      estimate_minutes: estimateMinutes,
    };

    let body;
    if (isEdit) {
      // Отправляем только то, что изменилось. Срок сравниваем, только если его трогали:
      // поле показывает минуты, а в задаче могут быть секунды, и мы не хотим менять их зря.
      body = {};
      if (values.title !== task.title.trim()) body.title = values.title;
      if (values.description !== ((task.description ?? "").trim() || null)) body.description = values.description;
      if (values.subject_id !== (task.subject_id ?? null)) body.subject_id = values.subject_id;
      if (deadlineTouched && !sameInstant(values.deadline, task.deadline)) body.deadline = values.deadline;
      if (values.priority !== task.priority) body.priority = values.priority;
      if (values.estimate_minutes !== (task.estimate_minutes ?? null)) body.estimate_minutes = values.estimate_minutes;
      if (statusSelect.value !== task.status) body.status = statusSelect.value;
      if (Object.keys(body).length === 0) {
        dialog.close();
        return;
      }
    } else {
      // При создании пустые необязательные поля просто не отправляем.
      body = { title: values.title, priority: values.priority };
      if (values.description) body.description = values.description;
      if (values.subject_id) body.subject_id = values.subject_id;
      if (values.deadline) body.deadline = values.deadline;
      if (values.estimate_minutes !== null) body.estimate_minutes = values.estimate_minutes;
    }

    try {
      await ui.withBusy(save, () =>
        isEdit ? api.patch(`/tasks/${task.id}`, body) : api.post("/tasks/", body),
      );
      dialog.close();
      onSaved(isEdit);
    } catch (err) {
      showError(api.errorText(err));
    }
  }

  title.focus();
}

function renderTasks(container) {
  const filters = { date: "", status: "", subject: "", sort: "newest" };
  let subjectsById = new Map();
  let namedSubjects = [];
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

  function openNewTask() {
    openTaskForm(null, namedSubjects, { subject: filters.subject }, afterSave);
  }

  // Кнопка включается, когда загружены предметы (они нужны в форме).
  const addButton = ui.el("button", { class: "btn btn-primary", type: "button", disabled: true, onclick: openNewTask }, "Добавить задачу");

  const listBox = ui.el("div");
  container.append(
    ui.el("div", { class: "page-head" }, ui.el("h1", {}, "Задачи"), addButton),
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

  // ----- действия над задачей -----
  function afterSave(wasEdit) {
    ui.toast(wasEdit ? "Изменения сохранены" : "Задача добавлена");
    loadTasks({ quiet: true });
  }

  async function toggleDone(task, button) {
    const makeDone = task.status !== "completed";
    try {
      await ui.withBusy(button, () => api.patch(`/tasks/${task.id}`, { status: makeDone ? "completed" : "todo" }));
      ui.toast(makeDone ? "Задача выполнена" : "Задача возвращена в работу");
      loadTasks({ quiet: true });
    } catch (err) {
      ui.toast(api.errorText(err), "error");
    }
  }

  async function removeTask(task) {
    const sure = await ui.confirmAction(
      "Удалить задачу?",
      `«${task.title}» будет удалена. Блоки в календаре, связанные с этой задачей, тоже удалятся. Это действие нельзя отменить.`,
    );
    if (!sure) return;

    try {
      await api.remove(`/tasks/${task.id}`);
      ui.toast("Задача удалена");
      loadTasks({ quiet: true });
    } catch (err) {
      ui.toast(api.errorText(err), "error");
    }
  }

  // ----- список -----
  function taskRow(task) {
    const subject = subjectsById.get(task.subject_id);
    const overdue = isOverdue(task);
    const done = task.status === "completed";

    const meta = [
      ui.el(
        "span",
        { class: "meta-subject" },
        ui.el("span", {
          class: "dot dot-sm",
          style: `background:${subject ? safeColor(subject.color) : "#C9C9C9"}`,
          "aria-hidden": "true",
        }),
        subject ? subject.name : "Без предмета",
      ),
    ];
    if (task.deadline) {
      const when = formatDeadline(task.deadline, app.user.timezone);
      meta.push(ui.el("span", { class: overdue ? "overdue" : "" }, `${overdue ? "Просрочено" : "Срок"}: ${when}`));
    }
    meta.push(ui.el("span", {}, PRIORITY_LABELS[task.priority] ?? task.priority));
    if (task.estimate_minutes) {
      meta.push(ui.el("span", {}, formatDuration(task.estimate_minutes)));
    }

    const toggle = ui.el(
      "button",
      {
        class: "check-btn",
        type: "button",
        "aria-pressed": String(done),
        "aria-label": `Выполнена: ${task.title}`,
        onclick: () => toggleDone(task, toggle),
      },
      ui.el("span", {}),
    );

    return ui.el(
      "div",
      { class: "list-item" },
      toggle,
      ui.el(
        "div",
        { class: "grow" },
        ui.el("div", { class: "task-title" + (done ? " done" : "") }, task.title),
        ui.el("div", { class: "task-meta muted" }, meta),
      ),
      task.status === "todo" ? null : ui.el("span", { class: "badge" }, STATUS_LABELS[task.status] ?? task.status),
      ui.el(
        "div",
        { class: "item-actions" },
        ui.el(
          "button",
          {
            class: "btn",
            type: "button",
            "aria-label": `Изменить задачу ${task.title}`,
            onclick: () => openTaskForm(task, namedSubjects, {}, afterSave),
          },
          "Изменить",
        ),
        ui.el(
          "button",
          {
            class: "btn btn-text-danger",
            type: "button",
            "aria-label": `Удалить задачу ${task.title}`,
            onclick: () => removeTask(task),
          },
          "Удалить",
        ),
      ),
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
        : ui.el(
            "div",
            { class: "card empty" },
            ui.el("p", { class: "muted" }, "Задач пока нет. Добавьте первую."),
            ui.el("button", { class: "btn btn-primary", type: "button", onclick: openNewTask }, "Добавить задачу"),
          ),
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

  // quiet: обновить список без надписи «Загрузка…» (после сохранения, чтобы он не мигал).
  async function loadTasks({ quiet = false } = {}) {
    const mine = ++requestId;
    if (!quiet) {
      listBox.replaceChildren(ui.el("p", { class: "muted" }, "Загрузка…"));
    }
    try {
      const tasks = await api.get(tasksQuery(filters));
      if (mine !== requestId) return; // пока ждали, пользователь выбрал другой фильтр
      drawTasks(tasks);
    } catch (err) {
      if (mine !== requestId) return;
      showError(err, () => loadTasks());
    }
  }

  // Предметы нужны для цвета точки, названия, фильтра и формы.
  async function start() {
    try {
      const subjects = await api.get("/subjects/");
      subjectsById = new Map(subjects.map((subject) => [subject.id, subject]));
      namedSubjects = [...subjects].sort((a, b) => a.name.localeCompare(b.name, "ru"));
      subjectSelect.replaceChildren(
        ui.el("option", { value: "" }, "Все предметы"),
        ...namedSubjects.map((subject) => ui.el("option", { value: subject.id }, subject.name)),
      );
    } catch (err) {
      showError(err, start);
      return;
    }
    addButton.disabled = false;
    loadTasks();
  }

  drawChips();
  start();
}
