"use strict";

/*
 * calendar.js: экран «Календарь».
 * Сетку рисует библиотека FullCalendar, а блоки мы берём у сервера:
 * GET /blocks/?from=...&to=... за тот период, который сейчас на экране.
 * Создание, правка, статус, удаление: POST/PATCH/DELETE /blocks/...
 * Время в обе стороны переводим своим tz из time.js, а не берём у календаря.
 */

const NEUTRAL_BLOCK_COLOR = "#8A8F98"; // блок без предмета

const BLOCK_STATUS_LABELS = {
  planned: "Запланирован",
  completed: "Выполнен",
  skipped: "Пропущен",
};

const WEEKDAYS = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];

// Цвет блока: у предмета (напрямую или через задачу его подставляет сервер), иначе серый.
function blockColor(block) {
  return block.subject ? safeColor(block.subject.color) : NEUTRAL_BLOCK_COLOR;
}

// "2026-11-23T00:00:00+02:00" или "2026-11-23" -> "2026-11-23T00:00:00" (только часы на стене).
function wallOfEdge(text) {
  return text.length === 10 ? `${text}T00:00:00` : text.slice(0, 19);
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Один и тот же ли это момент (строки могут быть записаны по-разному).
function sameMoment(a, b) {
  return new Date(a).getTime() === new Date(b).getTime();
}

// "2026-11-23T10:00" плюс 60 минут -> "2026-11-23T11:00" (по настенным часам, без поясов).
function wallPlusMinutes(wall16, minutes) {
  const date = new Date(`${wall16}:00Z`);
  date.setUTCMinutes(date.getUTCMinutes() + minutes);
  return date.toISOString().slice(0, 16);
}

// "Понедельник, 23 ноября, 10:00–11:30" (или с двумя датами, если блок идёт через полночь).
function describeRange(startInstant, endInstant, zone) {
  const start = tz.instantToWall(startInstant, zone);
  const end = tz.instantToWall(endInstant, zone);

  function dayText(wall) {
    const [year, month, day] = wall.slice(0, 10).split("-").map(Number);
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    return `${WEEKDAYS[weekday]}, ${day} ${MONTHS_GENITIVE[month - 1]}`;
  }
  const time = (wall) => wall.slice(11, 16);

  if (start.slice(0, 10) === end.slice(0, 10)) {
    return capitalize(`${dayText(start)}, ${time(start)}–${time(end)}`);
  }
  return capitalize(`${dayText(start)}, ${time(start)} – ${dayText(end)}, ${time(end)}`);
}

// Блок сервера -> событие FullCalendar.
function toCalendarEvent(block) {
  const color = blockColor(block);
  const classNames = [`fc-ev-${block.status}`];
  if (block.conflicting_block_ids.length > 0) {
    classNames.push("fc-ev-conflict");
  }
  return {
    id: block.id,
    title: block.title,
    start: block.starts_at,
    end: block.ends_at,
    backgroundColor: color,
    borderColor: color,
    textColor: readableTextColor(color),
    classNames,
    extendedProps: { block },
  };
}

// Свободное окно от сервера -> фоновое событие FullCalendar (зелёная подсветка с подписью).
function toFreeEvent(window_) {
  return {
    id: `free-${window_.starts_at}`,
    start: window_.starts_at,
    end: window_.ends_at,
    display: "background",
    color: "#A7C7B3", // спокойный серо-зелёный: свободное время не должно спорить с блоками
    classNames: ["fc-free"],
    title: `Свободно: ${formatDuration(window_.minutes)}`,
    extendedProps: { free: window_ },
  };
}

const FREE_MIN_CHOICES = [15, 30, 60, 90, 120]; // «не короче», минут

function renderCalendar(container) {
  // Файлы календаря кладутся в static/vendor командой из инструкции.
  if (typeof FullCalendar === "undefined" || !FullCalendar.Luxon3) {
    container.append(
      ui.el("h1", {}, "Календарь"),
      ui.el(
        "div",
        { class: "card" },
        ui.el(
          "p",
          { class: "message error" },
          "Файлы календаря не найдены. Скачайте их в папку static/vendor командой из инструкции и обновите страницу (Ctrl+F5).",
        ),
      ),
    );
    return undefined;
  }

  const zone = app.user.timezone;
  const loaded = new Map(); // блоки, которые сейчас на экране: id -> блок

  // Начало по умолчанию: ближайший полный час по часам пользователя, длительность час.
  function defaultTimes() {
    const now = tz.instantToWall(new Date(), zone);
    const start = wallPlusMinutes(`${now.slice(0, 13)}:00`, 60);
    return { start, end: wallPlusMinutes(start, 60) };
  }

  const addButton = ui.el(
    "button",
    { class: "btn btn-primary", type: "button", onclick: () => openBlockForm(null, defaultTimes()) },
    "Добавить блок",
  );
  // ----- свободное время -----
  let freeOn = false;
  let freeWindows = []; // окна, которые сейчас на экране, как «часы на стене»: { start, end }

  const freeToggle = ui.el(
    "button",
    { class: "chip-btn", type: "button", "aria-pressed": "false", onclick: toggleFree },
    "Свободное время",
  );
  const freeMin = ui.el(
    "select",
    { class: "select", "aria-label": "Минимальная длина свободного окна", hidden: true },
    FREE_MIN_CHOICES.map((minutes) => ui.el("option", { value: String(minutes) }, `не короче ${formatDuration(minutes)}`)),
  );
  freeMin.value = "30";
  freeMin.addEventListener("change", () => calendar.refetchEvents());
  const freeNote = ui.el("p", { class: "muted calendar-hint", hidden: true });

  function updateFreeNote(viewType) {
    const type = viewType ?? calendar.view?.type ?? "timeGridWeek";
    freeNote.hidden = !freeOn;
    freeNote.textContent = type.startsWith("dayGrid")
      ? "Свободное время видно в режимах «неделя» и «день»."
      : "Зелёным отмечено свободное время в ваши рабочие часы. Нажмите внутри него, и новый блок не выйдет за его границы.";
  }

  function toggleFree() {
    freeOn = !freeOn;
    freeToggle.setAttribute("aria-pressed", String(freeOn));
    freeMin.hidden = !freeOn;
    updateFreeNote();
    calendar.refetchEvents();
  }

  const errorText = ui.el("p", { class: "message error", role: "alert" });
  const errorBox = ui.el(
    "div",
    { class: "card", hidden: true },
    errorText,
    ui.el("button", { class: "btn", type: "button", onclick: () => calendar.refetchEvents() }, "Повторить"),
  );
  const loadingNote = ui.el("p", { class: "muted", hidden: true }, "Загрузка…");
  const calendarEl = ui.el("div");
  container.append(
    ui.el("div", { class: "page-head" }, ui.el("h1", {}, "Календарь"), addButton),
    ui.el(
      "p",
      { class: "muted calendar-hint" },
      "Нажмите на пустое место или выделите время, чтобы создать блок. Перетащите блок, чтобы перенести его, " +
        "или потяните за верхний или нижний край, чтобы изменить длительность. На телефоне сначала задержите палец на блоке.",
    ),
    ui.el("div", { class: "calendar-tools" }, freeToggle, freeMin),
    freeNote,
    errorBox,
    loadingNote,
    ui.el("div", { class: "card calendar-card" }, calendarEl),
  );

  // ----- запросы с подтверждением пересечений -----

  // Окно «время занято»: список пересекающихся блоков, ответ true (всё равно сохранить) или false.
  function askAboutConflicts(conflicts) {
    return new Promise((resolve) => {
      let answer = false;
      const no = ui.el("button", { class: "btn", type: "button", onclick: () => dialog.close() }, "Отмена");
      const yes = ui.el(
        "button",
        {
          class: "btn btn-primary",
          type: "button",
          onclick: () => {
            answer = true;
            dialog.close();
          },
        },
        "Сохранить всё равно",
      );
      const dialog = ui.modal(
        "Время уже занято",
        ui.el(
          "div",
          {},
          ui.el("p", { class: "muted" }, "Этот блок пересекается с другими:"),
          ui.el(
            "ul",
            { class: "conflict-list" },
            conflicts.map((c) => ui.el("li", {}, `${c.title}, ${describeRange(c.starts_at, c.ends_at, zone)}`)),
          ),
          ui.el("div", { class: "modal-actions" }, no, yes),
        ),
      );
      dialog.addEventListener("close", () => resolve(answer));
    });
  }

  /*
   * Отправляет запрос; если сервер ответил 409 («пересечение»), спрашивает
   * пользователя и при согласии повторяет с allow_conflicts=true.
   * send(allowConflicts) делает сам запрос. Возвращает true, если сохранено,
   * и false, если пользователь отказался.
   */
  async function sendBlock(send) {
    try {
      await send(false);
      return true;
    } catch (err) {
      const conflicts = err instanceof api.ApiError && err.status === 409 ? err.detail?.conflicts : null;
      if (!conflicts) {
        throw err;
      }
      if (!(await askAboutConflicts(conflicts))) {
        return false;
      }
      await send(true);
      return true;
    }
  }

  const allowQuery = (allow) => (allow ? "?allow_conflicts=true" : "");

  // ----- форма блока -----
  async function openBlockForm(block, defaults) {
    const isEdit = block !== null;

    // Предметы и задачи нужны для списков в форме.
    let subjects;
    let tasks;
    try {
      const [subjectList, taskList] = await Promise.all([
        api.get("/subjects/"),
        api.get("/tasks/?sort_by=created_at&order=desc"),
      ]);
      subjects = [...subjectList].sort((a, b) => a.name.localeCompare(b.name, "ru"));
      tasks = taskList.filter((task) => task.status !== "completed" || task.id === block?.task_id);
    } catch (err) {
      ui.toast(api.errorText(err), "error");
      return;
    }

    let mode = !isEdit ? "subject" : block.task_id ? "task" : block.subject_id ? "subject" : "none";

    const error = ui.el("p", { class: "message error", role: "alert", hidden: true });

    const modeChoices = [
      { value: "subject", label: "Предмет" },
      { value: "task", label: "Задача" },
      { value: "none", label: "Без привязки" },
    ].map((choice) =>
      ui.el(
        "label",
        { class: "chip-radio" },
        ui.el("input", {
          type: "radio",
          name: "mode",
          value: choice.value,
          checked: choice.value === mode,
          onchange: () => {
            mode = choice.value;
            syncMode();
          },
        }),
        ui.el("span", {}, choice.label),
      ),
    );

    const subjectSelect = ui.el(
      "select",
      { name: "subject" },
      ui.el("option", { value: "" }, "Выберите предмет"),
      ...subjects.map((subject) => ui.el("option", { value: subject.id }, subject.name)),
    );
    subjectSelect.value = isEdit ? (block.subject_id ?? "") : "";

    const taskSelect = ui.el(
      "select",
      { name: "task" },
      ui.el("option", { value: "" }, "Выберите задачу"),
      ...tasks.map((task) => ui.el("option", { value: task.id }, task.title)),
    );
    taskSelect.value = isEdit ? (block.task_id ?? "") : "";

    const subjectField = ui.el("label", { class: "field" }, ui.el("span", {}, "Предмет"), subjectSelect);
    const taskField = ui.el("label", { class: "field" }, ui.el("span", {}, "Задача"), taskSelect);

    const titleLabel = ui.el("span", {}, "Название");
    const title = ui.el("input", { type: "text", name: "title", maxlength: 200, autocomplete: "off" });
    title.value = isEdit ? block.title : "";

    const originalStart = isEdit ? tz.instantToWall(block.starts_at, zone).slice(0, 16) : "";
    const originalEnd = isEdit ? tz.instantToWall(block.ends_at, zone).slice(0, 16) : "";
    const startInput = ui.el("input", { type: "datetime-local", name: "start" });
    startInput.value = isEdit ? originalStart : defaults.start;
    const endInput = ui.el("input", { type: "datetime-local", name: "end" });
    endInput.value = isEdit ? originalEnd : defaults.end;

    const statusSelect = isEdit
      ? ui.el(
          "select",
          { name: "status" },
          ["planned", "completed", "skipped"].map((value) => ui.el("option", { value }, BLOCK_STATUS_LABELS[value])),
        )
      : null;
    if (statusSelect) statusSelect.value = block.status;

    function syncMode() {
      subjectField.hidden = mode !== "subject";
      taskField.hidden = mode !== "task";
      titleLabel.textContent = mode === "task" ? "Название (необязательно, по умолчанию как у задачи)" : "Название";
    }
    syncMode();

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
      ui.el(
        "fieldset",
        { class: "swatches" },
        ui.el("legend", {}, "К чему относится блок"),
        ui.el("div", { class: "chip-row" }, modeChoices),
      ),
      subjectField,
      taskField,
      ui.el("label", { class: "field" }, titleLabel, title),
      ui.el("label", { class: "field" }, ui.el("span", {}, "Начало (по вашему часовому поясу)"), startInput),
      ui.el("label", { class: "field" }, ui.el("span", {}, "Конец"), endInput),
      statusSelect ? ui.el("label", { class: "field" }, ui.el("span", {}, "Статус"), statusSelect) : null,
      error, // сообщение об ошибке стоит прямо над кнопками: так его видно
      ui.el("div", { class: "modal-actions" }, cancel, save),
    );

    const dialog = ui.modal(isEdit ? "Изменить блок" : "Новый блок", form, { persistent: true });

    function showError(text) {
      error.textContent = text;
      error.hidden = false;
      error.scrollIntoView({ block: "nearest" });
    }

    async function submit() {
      error.hidden = true;

      if (!startInput.value || !endInput.value) {
        showError("Укажите начало и конец.");
        return;
      }
      const startsAt = tz.wallToInstant(startInput.value, zone).toISOString();
      const endsAt = tz.wallToInstant(endInput.value, zone).toISOString();
      if (new Date(endsAt) <= new Date(startsAt)) {
        showError("Конец должен быть позже начала.");
        return;
      }
      if (mode === "subject" && !subjectSelect.value) {
        showError("Выберите предмет.");
        return;
      }
      if (mode === "task" && !taskSelect.value) {
        showError("Выберите задачу.");
        return;
      }
      const titleValue = title.value.trim();
      if ((mode !== "task" || isEdit) && !titleValue) {
        showError("Введите название.");
        return;
      }

      const newTask = mode === "task" ? taskSelect.value : null;
      const newSubject = mode === "subject" ? subjectSelect.value : null;

      let body;
      if (isEdit) {
        // Отправляем только то, что изменилось. Время сравниваем как текст в поле:
        // если вы его не трогали, оно не уходит на сервер (и не округляется).
        body = {};
        if (titleValue !== block.title) body.title = titleValue;
        if (startInput.value !== originalStart) body.starts_at = startsAt;
        if (endInput.value !== originalEnd) body.ends_at = endsAt;
        if (newTask !== (block.task_id ?? null)) body.task_id = newTask;
        if (newSubject !== (block.subject_id ?? null)) body.subject_id = newSubject;
        if (statusSelect.value !== block.status) body.status = statusSelect.value;
        if (Object.keys(body).length === 0) {
          dialog.close();
          return;
        }
      } else {
        body = { starts_at: startsAt, ends_at: endsAt };
        if (titleValue) body.title = titleValue;
        if (newTask) body.task_id = newTask;
        if (newSubject) body.subject_id = newSubject;
      }

      try {
        const saved = await ui.withBusy(save, () =>
          sendBlock((allow) =>
            isEdit
              ? api.patch(`/blocks/${block.id}${allowQuery(allow)}`, body)
              : api.post(`/blocks/${allowQuery(allow)}`, body),
          ),
        );
        if (!saved) return; // отказались от пересечения: остаёмся в форме и можем поправить время
        dialog.close();
        ui.toast(isEdit ? "Изменения сохранены" : "Блок добавлен");
        calendar.refetchEvents();
      } catch (err) {
        showError(api.errorText(err));
      }
    }

    title.focus();
  }

  // ----- перенос и изменение длины блока мышью или пальцем -----

  /*
   * FullCalendar уже нарисовал блок на новом месте. Мы переводим новое время из «часов на стене»
   * в точный момент и отправляем на сервер только то, что изменилось. Если не получилось
   * (отказались от пересечения или ошибка), блок возвращается на прежнее место: info.revert().
   */
  async function saveMovedBlock(info, doneMessage) {
    const block = info.event.extendedProps.block;
    if (!info.event.endStr) {
      info.revert();
      return;
    }
    const startsAt = tz.wallToInstant(wallOfEdge(info.event.startStr), zone).toISOString();
    const endsAt = tz.wallToInstant(wallOfEdge(info.event.endStr), zone).toISOString();

    const body = {};
    if (!sameMoment(startsAt, block.starts_at)) body.starts_at = startsAt;
    if (!sameMoment(endsAt, block.ends_at)) body.ends_at = endsAt;
    if (Object.keys(body).length === 0) {
      return; // вернули на то же место, сообщать серверу нечего
    }

    try {
      const saved = await sendBlock((allow) => api.patch(`/blocks/${block.id}${allowQuery(allow)}`, body));
      if (!saved) {
        info.revert();
        return;
      }
      ui.toast(doneMessage);
      calendar.refetchEvents();
    } catch (err) {
      info.revert();
      ui.toast(api.errorText(err), "error");
    }
  }

  /*
   * Форма нового блока по нажатию или выделению на сетке. Один щелчок мышью
   * вызывает и «выделение», и «нажатие» с тем же началом, поэтому второй вызов
   * в течение полусекунды игнорируем, чтобы не открыть два окна.
   */
  let lastGridOpen = { start: "", at: 0 };
  function openFromGrid(start, end) {
    const now = Date.now();
    if (start === lastGridOpen.start && now - lastGridOpen.at < 500) {
      return;
    }
    lastGridOpen = { start, at: now };
    openBlockForm(null, { start, end });
  }

  // ----- карточка блока -----
  function openBlockCard(block) {
    const rows = [];
    function row(label, value) {
      rows.push(ui.el("div", { class: "row" }, ui.el("span", { class: "muted" }, label), value));
    }

    row(
      "Предмет",
      block.subject
        ? ui.el(
            "span",
            { class: "meta-subject" },
            ui.el("span", { class: "dot dot-sm", style: `background:${safeColor(block.subject.color)}`, "aria-hidden": "true" }),
            block.subject.name,
          )
        : ui.el("span", {}, "Без предмета"),
    );
    row("Статус", ui.el("span", {}, BLOCK_STATUS_LABELS[block.status] ?? block.status));
    if (block.series_id) {
      row("Повтор", ui.el("span", {}, "Входит в серию занятий"));
    }

    const parts = [ui.el("p", { class: "block-when" }, describeRange(block.starts_at, block.ends_at, zone)), ...rows];

    if (block.conflicting_block_ids.length > 0) {
      const known = block.conflicting_block_ids.map((id) => loaded.get(id)).filter(Boolean);
      const unknown = block.conflicting_block_ids.length - known.length;
      parts.push(
        ui.el(
          "div",
          { class: "block-conflicts" },
          ui.el("p", {}, "Пересекается с другими блоками:"),
          ui.el(
            "ul",
            {},
            known.map((other) =>
              ui.el("li", {}, `${other.title}, ${describeRange(other.starts_at, other.ends_at, zone)}`),
            ),
            unknown > 0 ? ui.el("li", {}, `и ещё блоков: ${unknown}`) : null,
          ),
        ),
      );
    }

    async function changeStatus(status, message) {
      try {
        const saved = await sendBlock((allow) =>
          api.patch(`/blocks/${block.id}${allowQuery(allow)}`, { status }),
        );
        if (!saved) return;
        dialog.close();
        ui.toast(message);
        calendar.refetchEvents();
      } catch (err) {
        ui.toast(api.errorText(err), "error");
      }
    }

    async function removeBlock() {
      const sure = await ui.confirmAction(
        "Удалить блок?",
        `«${block.title}» будет удалён из календаря.` +
          (block.series_id ? " Остальные блоки серии останутся." : "") +
          " Это действие нельзя отменить.",
      );
      if (!sure) return;
      try {
        await api.remove(`/blocks/${block.id}`);
        dialog.close();
        ui.toast("Блок удалён");
        calendar.refetchEvents();
      } catch (err) {
        ui.toast(api.errorText(err), "error");
      }
    }

    const button = (label, className, onclick) => ui.el("button", { class: className, type: "button", onclick }, label);
    const statusButtons =
      block.status === "planned"
        ? [
            button("Выполнен", "btn", () => changeStatus("completed", "Блок отмечен выполненным")),
            button("Пропущен", "btn", () => changeStatus("skipped", "Блок отмечен пропущенным")),
          ]
        : [button("Вернуть в план", "btn", () => changeStatus("planned", "Блок возвращён в план"))];

    parts.push(
      ui.el(
        "div",
        { class: "modal-actions" },
        button("Удалить", "btn btn-text-danger", removeBlock),
        ...statusButtons,
        button("Изменить", "btn", () => {
          dialog.close();
          openBlockForm(block, null);
        }),
        button("Закрыть", "btn btn-primary", () => dialog.close()),
      ),
    );
    const dialog = ui.modal(block.title, ui.el("div", {}, parts));
  }

  // ----- загрузка блоков за период, который показывает календарь -----
  // Возвращает события для FullCalendar или бросает ошибку (после показа сообщения).
  async function loadBlocks(info) {
    loadingNote.hidden = false;
    try {
      const params = new URLSearchParams({
        from: tz.wallToInstant(wallOfEdge(info.startStr), zone).toISOString(),
        to: tz.wallToInstant(wallOfEdge(info.endStr), zone).toISOString(),
      });
      const blocks = await api.get(`/blocks/?${params}`);
      errorBox.hidden = true;
      loaded.clear();
      for (const block of blocks) {
        loaded.set(block.id, block);
      }
      return blocks.map(toCalendarEvent);
    } catch (err) {
      errorText.textContent = api.errorText(err);
      errorBox.hidden = false;
      throw err;
    } finally {
      loadingNote.hidden = true;
    }
  }

  // Свободные окна за период (только в видах «неделя» и «день» и только если включено).
  async function loadFree(info) {
    freeWindows = [];
    if (!freeOn || calendar.view?.type?.startsWith("dayGrid")) {
      return [];
    }
    const params = new URLSearchParams({
      from: tz.wallToInstant(wallOfEdge(info.startStr), zone).toISOString(),
      to: tz.wallToInstant(wallOfEdge(info.endStr), zone).toISOString(),
      min_minutes: freeMin.value,
    });
    const windows = await api.get(`/calendar/free?${params}`);
    freeWindows = windows.map((w) => ({
      start: tz.instantToWall(w.starts_at, zone).slice(0, 16),
      end: tz.instantToWall(w.ends_at, zone).slice(0, 16),
    }));
    return windows.map(toFreeEvent);
  }

  // Новый блок по нажатию не должен выходить за границу свободного окна, в которое нажали.
  function fitToFreeWindow(start, end) {
    const inside = freeWindows.find((w) => w.start <= start && start < w.end);
    return inside && end > inside.end ? inside.end : end;
  }

  // Что нарисовать внутри блока: значки состояния, время и название.
  function blockContent(arg) {
    if (arg.event.extendedProps.free) {
      return { domNodes: [ui.el("span", { class: "ev-free" }, arg.event.title)] };
    }
    const block = arg.event.extendedProps.block;
    // Значок состояния: знак нарисован линиями (см. .glyph в стилях), подпись для подсказки и экранных читалок.
    const flag = (kind, label) =>
      ui.el(
        "span",
        { class: `ev-flag ev-flag-${kind}`, role: "img", "aria-label": label, title: label },
        ui.el("span", { class: `glyph glyph-${kind}` }),
      );
    const flags = [];
    if (block.conflicting_block_ids.length > 0) {
      flags.push(flag("alert", "Пересекается с другими блоками"));
    }
    if (block.status === "completed") {
      flags.push(flag("check", "Выполнен"));
    }
    if (block.status === "skipped") {
      flags.push(flag("cross", "Пропущен"));
    }
    return {
      domNodes: [
        ui.el(
          "div",
          { class: "ev-body" },
          ui.el("div", { class: "ev-time" }, flags, arg.timeText),
          ui.el("div", { class: "ev-title" }, block.title),
        ),
      ],
    };
  }

  const wide = typeof window.matchMedia === "function" && window.matchMedia("(min-width: 800px)").matches;
  const weekdayAndDate = { weekday: "short", day: "2-digit", month: "2-digit" }; // «Пн, 30.11»

  const calendar = new FullCalendar.Calendar(calendarEl, {
    timeZone: zone, // названия поясов работают благодаря плагину Luxon
    locale: "ru",
    firstDay: 1,
    initialView: wide ? "timeGridWeek" : "timeGridDay",
    headerToolbar: {
      left: "prev,next today",
      center: "title",
      right: "dayGridMonth,timeGridWeek,timeGridDay",
    },
    // Заголовки столбцов: в неделе и дне «Пн, 30.11», в месяце только «Пн».
    views: {
      dayGridMonth: { dayHeaderFormat: { weekday: "short" } },
      timeGridWeek: { dayHeaderFormat: weekdayAndDate },
      timeGridDay: { dayHeaderFormat: weekdayAndDate },
    },
    dayHeaderContent: (arg) => capitalize(arg.text),
    height: "75vh",
    scrollTime: "08:00:00",
    slotDuration: "00:30:00",
    slotLabelInterval: "01:00",
    slotLabelFormat: { hour: "2-digit", minute: "2-digit", hour12: false },
    eventTimeFormat: { hour: "2-digit", minute: "2-digit", hour12: false },
    displayEventEnd: true,
    eventDisplay: "block",
    allDaySlot: false,
    // Перенос и изменение длины, выделение времени. Шаг привязки 15 минут.
    editable: true,
    eventResizableFromStart: true,
    selectable: true,
    selectMirror: true,
    snapDuration: "00:15:00",
    longPressDelay: 350, // на телефоне блок нужно сначала придержать
    nowIndicator: true,
    navLinks: true,
    dayMaxEvents: true,
    // FullCalendar даёт период и две функции: вызвать первую с событиями или вторую при ошибке.
    eventSources: [
      {
        id: "blocks",
        events: (info, success, failure) => {
          loadBlocks(info).then(success, failure);
        },
      },
      {
        id: "free",
        events: (info, success, failure) => {
          loadFree(info).then(success, (err) => {
            errorText.textContent = api.errorText(err);
            errorBox.hidden = false;
            failure(err);
          });
        },
      },
    ],
    datesSet: (info) => updateFreeNote(info.view.type),
    eventContent: blockContent,
    eventClick: (info) => {
      info.jsEvent.preventDefault();
      openBlockCard(info.event.extendedProps.block);
    },
    eventDrop: (info) => saveMovedBlock(info, "Блок перенесён"),
    eventResize: (info) => saveMovedBlock(info, "Длительность изменена"),
    // Выделение времени мышью (или долгое нажатие): новый блок на выбранное время.
    // Одиночное нажатие выбирает один слот в 30 минут, из него делаем блок на час.
    select: (info) => {
      const dayStart = (app.user.day_start ?? "08:00").slice(0, 5);
      const start =
        info.startStr.length === 10 ? `${info.startStr}T${dayStart}` : wallOfEdge(info.startStr).slice(0, 16);
      let end = start;
      if (info.startStr.length !== 10 && info.endStr) {
        end = wallOfEdge(info.endStr).slice(0, 16);
      }
      const minutes = (Date.parse(`${end}:00Z`) - Date.parse(`${start}:00Z`)) / 60000;
      // Выбрали явный промежуток (час и больше): берём его как есть. Иначе блок на час.
      openFromGrid(start, minutes >= 60 ? end : fitToFreeWindow(start, wallPlusMinutes(start, 60)));
      calendar.unselect();
    },
    // Нажатие на пустое место (на телефоне это основной способ): блок на час.
    dateClick: (info) => {
      const start =
        info.dateStr.length === 10
          ? `${info.dateStr}T${(app.user.day_start ?? "08:00").slice(0, 5)}`
          : wallOfEdge(info.dateStr).slice(0, 16);
      openFromGrid(start, fitToFreeWindow(start, wallPlusMinutes(start, 60)));
    },
  });
  calendar.render();

  // Уходя с экрана, освобождаем календарь.
  return () => calendar.destroy();
}
