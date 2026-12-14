"use strict";

/*
 * settings.js: экран «Настройки».
 * Профиль (имя, часовой пояс, рабочие часы): PATCH /auth/me.
 * Цвет оформления: хранится в браузере (localStorage), на сервер не отправляется.
 * Выход из аккаунта.
 */

const ACCENT_STORAGE_KEY = "studyflow.accent";
const DEFAULT_ACCENT = "#2F3237";

const ACCENT_CHOICES = [
  { hex: "#2F3237", name: "Графит" },
  { hex: "#5C4033", name: "Тёмно-коричневый" },
  { hex: "#4F46E5", name: "Индиго" },
  { hex: "#0F766E", name: "Тёмно-бирюзовый" },
  { hex: "#9F1239", name: "Бордо" },
  { hex: "#2F6B4F", name: "Хвойный" },
];

// ----- цвет оформления -----

// Браузер может запретить хранилище (например, приватный режим): тогда просто работаем без него.
function readSavedAccent() {
  try {
    const value = localStorage.getItem(ACCENT_STORAGE_KEY);
    return COLOR_PATTERN.test(value ?? "") ? value : null;
  } catch {
    return null;
  }
}

function saveAccent(hex) {
  try {
    if (hex) {
      localStorage.setItem(ACCENT_STORAGE_KEY, hex);
    } else {
      localStorage.removeItem(ACCENT_STORAGE_KEY);
    }
  } catch {
    // не страшно: цвет подействует до закрытия страницы
  }
}

// Меняет единственную переменную --accent в стилях: остальное перекрашивается само.
function applyAccent(hex) {
  document.documentElement.style.setProperty("--accent", hex ?? DEFAULT_ACCENT);
}

function initAccent() {
  const saved = readSavedAccent();
  if (saved) {
    applyAccent(saved);
  }
}

// ----- часовые пояса -----

function deviceTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function timeZoneNames(current) {
  const known = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return [...new Set(["UTC", current, ...known])].sort();
}

// ----- карточки -----

function profileCard() {
  const user = app.user;
  const error = ui.el("p", { class: "message error", role: "alert", hidden: true });

  const name = ui.el("input", { type: "text", name: "name", maxlength: 100, autocomplete: "name" });
  name.value = user.name ?? "";

  const zone = ui.el("input", {
    type: "text",
    name: "timezone",
    list: "timezone-list",
    autocomplete: "off",
    spellcheck: "false",
  });
  zone.value = user.timezone;
  const zoneList = ui.el(
    "datalist",
    { id: "timezone-list" },
    timeZoneNames(user.timezone).map((value) => ui.el("option", { value })),
  );

  const device = deviceTimeZone();
  const detect = ui.el(
    "button",
    {
      class: "btn-text",
      type: "button",
      onclick: () => {
        zone.value = device;
      },
    },
    "Определить автоматически",
  );
  const zoneHint = ui.el(
    "p",
    { class: "muted hint" },
    device === user.timezone
      ? `Совпадает с часовым поясом вашего устройства (${device}).`
      : `Часовой пояс вашего устройства: ${device}. Если время в календаре кажется сдвинутым, нажмите «Определить автоматически».`,
  );

  const start = ui.el("input", { type: "time", name: "day_start" });
  start.value = user.day_start.slice(0, 5);
  const end = ui.el("input", { type: "time", name: "day_end" });
  end.value = user.day_end.slice(0, 5);

  const save = ui.el("button", { class: "btn btn-primary", type: "submit" }, "Сохранить");

  function showError(text) {
    error.textContent = text;
    error.hidden = false;
    error.scrollIntoView({ block: "nearest" });
  }

  async function submit() {
    error.hidden = true;

    const nameValue = name.value.trim();
    const zoneValue = zone.value.trim();
    if (!nameValue && user.name) {
      showError("Имя не может быть пустым.");
      return;
    }
    if (!zoneValue) {
      showError("Укажите часовой пояс.");
      return;
    }
    if (!start.value || !end.value) {
      showError("Укажите начало и конец рабочего дня.");
      return;
    }
    if (end.value <= start.value) {
      showError("Рабочий день должен заканчиваться позже, чем начинается.");
      return;
    }

    // Отправляем только изменённое.
    const body = {};
    if (nameValue && nameValue !== (user.name ?? "")) body.name = nameValue;
    if (zoneValue !== user.timezone) body.timezone = zoneValue;
    if (start.value !== user.day_start.slice(0, 5)) body.day_start = start.value;
    if (end.value !== user.day_end.slice(0, 5)) body.day_end = end.value;
    if (Object.keys(body).length === 0) {
      ui.toast("Изменений нет");
      return;
    }

    try {
      const saved = await ui.withBusy(save, () => api.patch("/auth/me", body));
      app.user = saved;
      ui.toast(body.timezone ? "Профиль сохранён. Все времена теперь показываются в новом часовом поясе." : "Профиль сохранён");
    } catch (err) {
      showError(api.errorText(err));
    }
  }

  return ui.el(
    "section",
    { class: "card" },
    ui.el("h2", {}, "Профиль"),
    ui.el(
      "form",
      {
        novalidate: true,
        onsubmit: (event) => {
          event.preventDefault();
          submit();
        },
      },
      ui.el("label", { class: "field" }, ui.el("span", {}, "Имя"), name),
      ui.el("label", { class: "field" }, ui.el("span", {}, "Часовой пояс"), zone),
      zoneList,
      ui.el("div", { class: "zone-tools" }, detect, zoneHint),
      ui.el(
        "div",
        { class: "hours-row" },
        ui.el("label", { class: "field" }, ui.el("span", {}, "Рабочий день с"), start),
        ui.el("label", { class: "field" }, ui.el("span", {}, "до"), end),
      ),
      error, // сообщение об ошибке стоит прямо над кнопкой: так его видно
      ui.el("div", { class: "modal-actions" }, save),
    ),
  );
}

function accentCard() {
  const chosen = readSavedAccent() ?? DEFAULT_ACCENT;

  function choose(hex) {
    applyAccent(hex);
    saveAccent(hex);
  }

  const radios = []; // ссылки на переключатели готовых цветов (нужны кнопке «Вернуть по умолчанию»)
  const swatches = ACCENT_CHOICES.map((option) => {
    const radio = ui.el("input", {
      type: "radio",
      name: "accent",
      value: option.hex,
      "aria-label": option.name,
      checked: sameColor(option.hex, chosen),
      onchange: () => choose(option.hex),
    });
    radios.push(radio);
    return ui.el("label", { class: "swatch", title: option.name }, radio, ui.el("span", { style: `background:${option.hex}` }));
  });

  // Свой цвет: кружок «+» открывает системный выбор цвета (как у предметов).
  const customRadio = ui.el("input", {
    type: "radio",
    name: "accent",
    value: "",
    "aria-label": "Свой цвет",
    onchange: () => choose(customRadio.value),
  });
  const customDot = ui.el("span", {});
  const customSwatch = ui.el("label", { class: "swatch", title: "Свой цвет", hidden: true }, customRadio, customDot);

  function setCustom(hex) {
    if (!COLOR_PATTERN.test(hex ?? "")) {
      return;
    }
    customRadio.value = hex;
    customRadio.checked = true;
    customDot.setAttribute("style", `background:${hex}`);
    customSwatch.hidden = false;
    choose(hex);
  }

  const picker = ui.el("input", {
    type: "color",
    "aria-label": "Выбрать свой цвет",
    oninput: (event) => setCustom(event.target.value),
  });
  picker.value = chosen.toLowerCase();
  const addSwatch = ui.el("label", { class: "swatch swatch-add", title: "Свой цвет" }, picker, ui.el("span", {}, ui.el("span", { class: "glyph glyph-plus" })));

  // Сохранённый цвет не из набора показываем отдельным кружком.
  if (!ACCENT_CHOICES.some((option) => sameColor(option.hex, chosen))) {
    setCustom(chosen);
  }

  const reset = ui.el(
    "button",
    {
      class: "btn-text",
      type: "button",
      onclick: () => {
        saveAccent(null);
        applyAccent(null);
        radios[0].checked = true; // графит: цвет по умолчанию (остальные переключатели сбросятся сами)
      },
    },
    "Вернуть по умолчанию",
  );

  return ui.el(
    "section",
    { class: "card" },
    ui.el("h2", {}, "Цвет оформления"),
    ui.el(
      "fieldset",
      { class: "swatches" },
      ui.el("legend", {}, "Акцентный цвет"),
      ui.el("div", { class: "swatch-row" }, swatches, customSwatch, addSwatch),
    ),
    ui.el("p", { class: "muted hint" }, "Цвет сохраняется в этом браузере. На другом устройстве его нужно выбрать заново."),
    reset,
  );
}

function accountCard() {
  return ui.el(
    "section",
    { class: "card" },
    ui.el("h2", {}, "Аккаунт"),
    ui.el("p", { class: "account-email" }, app.user.email ?? ""),
    ui.el("button", { class: "btn", type: "button", onclick: logout }, "Выйти"),
  );
}

function renderSettings(container) {
  container.append(ui.el("h1", {}, "Настройки"), ui.el("div", { class: "settings" }, profileCard(), accentCard(), accountCard()));
}
