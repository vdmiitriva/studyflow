"use strict";

/*
 * subjects.js: экран «Предметы».
 * Список предметов, добавление, изменение, удаление.
 * Адреса API: GET /subjects/, POST /subjects/, PATCH /subjects/{id},
 * DELETE /subjects/{id}.
 */

// Цвета предметов. Названия нужны для подсказок и для программ чтения с экрана.
// Этот набор и функцию safeColor будут использовать и другие экраны.
const SUBJECT_COLORS = [
  { hex: "#3B82F6", name: "Синий" },
  { hex: "#0EA5E9", name: "Голубой" },
  { hex: "#14B8A6", name: "Бирюзовый" },
  { hex: "#22C55E", name: "Зелёный" },
  { hex: "#EAB308", name: "Жёлтый" },
  { hex: "#F97316", name: "Оранжевый" },
  { hex: "#EF4444", name: "Красный" },
  { hex: "#EC4899", name: "Розовый" },
  { hex: "#8B5CF6", name: "Фиолетовый" },
  { hex: "#78716C", name: "Серый" },
];

const COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

// Цвет попадает в стиль элемента, поэтому подставляем только строго «#RRGGBB».
function safeColor(value) {
  return COLOR_PATTERN.test(value ?? "") ? value : "#78716C";
}

function sameColor(a, b) {
  return String(a).toLowerCase() === String(b).toLowerCase();
}

// Окно «Новый предмет» (subject === null) или «Изменить предмет».
// onSaved(предмет, этоИзменение) вызывается после успешного сохранения.
function openSubjectForm(subject, onSaved) {
  const isEdit = subject !== null;
  let color = isEdit ? safeColor(subject.color) : SUBJECT_COLORS[0].hex;

  const error = ui.el("p", { class: "message error", role: "alert", hidden: true });
  const name = ui.el("input", { type: "text", name: "name", maxlength: 150, autocomplete: "off" });
  name.value = isEdit ? subject.name : "";

  // Готовые цвета из набора.
  const swatches = SUBJECT_COLORS.map((option) =>
    ui.el(
      "label",
      { class: "swatch", title: option.name },
      ui.el("input", {
        type: "radio",
        name: "color",
        value: option.hex,
        "aria-label": option.name,
        checked: sameColor(option.hex, color),
        onchange: () => {
          color = option.hex;
        },
      }),
      ui.el("span", { style: `background:${option.hex}` }),
    ),
  );

  /*
   * Свой цвет. Кнопка «+» открывает системный выбор цвета. Выбранный цвет (а также
   * цвет предмета, которого нет в нашем наборе) показывается отдельным кружком.
   * Текст на блоках календаря подбирается сам (readableTextColor), поэтому
   * подойдёт любой цвет.
   */
  const customRadio = ui.el("input", {
    type: "radio",
    name: "color",
    value: "",
    "aria-label": "Свой цвет",
    onchange: () => {
      color = customRadio.value;
    },
  });
  const customDot = ui.el("span", {});
  const customSwatch = ui.el("label", { class: "swatch", title: "Свой цвет", hidden: true }, customRadio, customDot);

  function setCustomColor(hex) {
    if (!COLOR_PATTERN.test(hex ?? "")) {
      return; // принимаем только строго «#RRGGBB»
    }
    color = hex;
    customRadio.value = hex;
    customRadio.checked = true;
    customDot.setAttribute("style", `background:${hex}`);
    customSwatch.hidden = false;
  }

  const picker = ui.el("input", {
    type: "color",
    "aria-label": "Выбрать свой цвет",
    oninput: (event) => setCustomColor(event.target.value),
  });
  picker.value = color.toLowerCase(); // поле цвета принимает только строчные буквы
  const addSwatch = ui.el("label", { class: "swatch swatch-add", title: "Свой цвет" }, picker, ui.el("span", {}, ui.el("span", { class: "glyph glyph-plus" })));

  if (!SUBJECT_COLORS.some((option) => sameColor(option.hex, color))) {
    setCustomColor(color);
  }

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
    ui.el("label", { class: "field" }, ui.el("span", {}, "Название"), name),
    ui.el(
      "fieldset",
      { class: "swatches" },
      ui.el("legend", {}, "Цвет"),
      ui.el("div", { class: "swatch-row" }, swatches, customSwatch, addSwatch),
    ),
    error, // сообщение об ошибке стоит прямо над кнопками: так его видно
    ui.el("div", { class: "modal-actions" }, cancel, save),
  );

  const dialog = ui.modal(isEdit ? "Изменить предмет" : "Новый предмет", form, { persistent: true });

  function showError(text) {
    error.textContent = text;
    error.hidden = false;
    error.scrollIntoView({ block: "nearest" });
  }

  async function submit() {
    error.hidden = true;
    const trimmed = name.value.trim();
    if (!trimmed) {
      showError("Введите название.");
      return;
    }

    // При изменении отправляем только то, что реально поменялось.
    let body;
    if (isEdit) {
      body = {};
      if (trimmed !== subject.name) body.name = trimmed;
      if (!sameColor(color, subject.color)) body.color = color;
      if (Object.keys(body).length === 0) {
        dialog.close();
        return;
      }
    } else {
      body = { name: trimmed, color };
    }

    try {
      const saved = await ui.withBusy(save, () =>
        isEdit ? api.patch(`/subjects/${subject.id}`, body) : api.post("/subjects/", body),
      );
      dialog.close();
      onSaved(saved, isEdit);
    } catch (err) {
      showError(api.errorText(err));
    }
  }

  name.focus();
}

function renderSubjects(container) {
  let subjects = [];
  const listBox = ui.el("div");

  const addButton = ui.el(
    "button",
    { class: "btn btn-primary", type: "button", onclick: () => openSubjectForm(null, afterSave) },
    "Добавить предмет",
  );
  container.append(ui.el("div", { class: "page-head" }, ui.el("h1", {}, "Предметы"), addButton), listBox);

  function afterSave(saved, wasEdit) {
    subjects = wasEdit ? subjects.map((s) => (s.id === saved.id ? saved : s)) : [...subjects, saved];
    draw();
    ui.toast(wasEdit ? "Изменения сохранены" : "Предмет добавлен");
  }

  async function removeSubject(subject) {
    const sure = await ui.confirmAction(
      "Удалить предмет?",
      `«${subject.name}» будет удалён. Это действие нельзя отменить.`,
    );
    if (!sure) return;

    try {
      await api.remove(`/subjects/${subject.id}`);
      subjects = subjects.filter((s) => s.id !== subject.id);
      draw();
      ui.toast("Предмет удалён");
    } catch (err) {
      ui.toast(api.errorText(err), "error");
    }
  }

  function row(subject) {
    return ui.el(
      "div",
      { class: "list-item" },
      ui.el("span", { class: "dot", style: `background:${safeColor(subject.color)}`, "aria-hidden": "true" }),
      ui.el("span", { class: "grow" }, subject.name),
      ui.el(
        "div",
        { class: "item-actions" },
        ui.el(
          "button",
          {
            class: "btn",
            type: "button",
            "aria-label": `Изменить предмет ${subject.name}`,
            onclick: () => openSubjectForm(subject, afterSave),
          },
          "Изменить",
        ),
        ui.el(
          "button",
          {
            class: "btn btn-text-danger",
            type: "button",
            "aria-label": `Удалить предмет ${subject.name}`,
            onclick: () => removeSubject(subject),
          },
          "Удалить",
        ),
      ),
    );
  }

  function draw() {
    if (subjects.length === 0) {
      listBox.replaceChildren(
        ui.el(
          "div",
          { class: "card empty" },
          ui.el("p", { class: "muted" }, "Пока нет предметов. Добавьте первый: к нему можно привязывать задачи и занятия."),
        ),
      );
      return;
    }
    const sorted = [...subjects].sort((a, b) => a.name.localeCompare(b.name, "ru"));
    listBox.replaceChildren(ui.el("div", { class: "card list" }, sorted.map(row)));
  }

  async function load() {
    listBox.replaceChildren(ui.el("p", { class: "muted" }, "Загрузка…"));
    try {
      subjects = await api.get("/subjects/");
      draw();
    } catch (err) {
      listBox.replaceChildren(
        ui.el(
          "div",
          { class: "card" },
          ui.el("p", { class: "message error" }, api.errorText(err)),
          ui.el("button", { class: "btn", type: "button", onclick: load }, "Повторить"),
        ),
      );
    }
  }

  load();
}
