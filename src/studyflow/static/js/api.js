"use strict";

/*
 * api.js: единственное место, где сайт разговаривает с сервером.
 * Все экраны вызывают api.get / api.post / ..., и только здесь живут:
 *   - адрес API и заголовки;
 *   - токен CSRF (защита от чужих сайтов, которые пытаются действовать от вашего имени);
 *   - разбор ошибок сервера.
 * Адреса пишем так же, как в документации API: у коллекций слэш на конце
 * ("/subjects/"), у /auth/... слэша нет.
 */
const api = (() => {
  const BASE = "/api/v1";

  // Токен CSRF хранится только в памяти страницы. После перезагрузки
  // страницы его нет, и мы берём новый у сервера, когда он понадобится.
  let csrfToken = null;
  let unauthorizedHandler = () => {};

  // Ошибка, которую мы выбрасываем сами, когда сервер ответил отказом.
  class ApiError extends Error {
    constructor(status, detail) {
      super(`HTTP ${status}`);
      this.status = status; // число; 0 означает «до сервера не достучались»
      this.detail = detail; // то, что сервер прислал в поле detail
    }
  }

  // Сервер присылает тексты ошибок по-английски. Показываем пользователю
  // русские: точные тексты берём из этой таблицы.
  const MESSAGES = {
    "Invalid email or password": "Неверная почта или пароль.",
    "Email is already registered": "Эта почта уже зарегистрирована.",
    "Not authenticated": "Нужно войти заново.",
    "Invalid origin":
      "Сайт открыт по неподходящему адресу. Откройте http://127.0.0.1:8000 (адрес из APP_ORIGIN).",
    "Invalid CSRF token": "Не удалось подтвердить запрос. Обновите страницу.",
    "Not Found": "Ничего не найдено.",
    "Subject not found": "Предмет не найден.",
    "Task not found": "Задача не найдена.",
    "Block not found": "Блок не найден.",
    "Cannot delete a subject that has tasks":
      "Нельзя удалить предмет, к которому привязаны задачи или блоки времени.",
    "Cannot delete a subject that has tasks or time blocks":
      "Нельзя удалить предмет, к которому привязаны задачи или блоки времени.",
    "Time must look like HH:MM, for example 08:00":
      "Время должно быть в формате ЧЧ:ММ, например 08:00.",
    "Date must look like YYYY-MM-DD, for example 2026-11-10":
      "Дата должна быть в формате ГГГГ-ММ-ДД, например 2026-11-10.",
    "Unknown time zone": "Неизвестный часовой пояс.",
    "Name cannot be blank": "Имя не может быть пустым.",
    "Title cannot be blank": "Название не может быть пустым.",
    "Name cannot be null": "Название не может быть пустым.",
    "Color cannot be null": "Цвет не может быть пустым.",
    "At least one field must be provided": "Укажите хотя бы одно поле для изменения.",
    "No fields to update": "Нет полей для изменения.",
    "Day must end after it starts":
      "Рабочий день должен заканчиваться позже, чем начинается.",
    "Work day must end after it starts":
      "Рабочий день должен заканчиваться позже, чем начинается.",
    "Block must end after it starts":
      "Блок должен заканчиваться позже, чем начинается.",
    "Period must end after it starts": "Конец периода должен быть позже начала.",
    "Period cannot be longer than 62 days": "Период не может быть длиннее 62 дней.",
    "A block cannot have both a task and a subject":
      "У блока может быть либо задача, либо предмет, но не оба сразу.",
    "A block without a task needs a title": "Блоку без задачи нужно название.",
    "A series cannot end before it starts":
      "Серия не может заканчиваться раньше, чем начинается.",
    "Weekdays are only used for weekly series":
      "Дни недели нужны только для еженедельной серии.",
    "A weekly series needs at least one weekday":
      "Для еженедельной серии выберите хотя бы один день недели.",
    "The series has no blocks in this period": "В этом периоде у серии нет блоков.",
    "The block is not part of a series": "Этот блок не входит в серию.",
    "There are no planned blocks to change":
      "Нет запланированных блоков для изменения.",
  };

  // Тексты с числом или названием поля внутри: по шаблону.
  const PATTERNS = [
    [/^A series cannot be longer than (\d+) days$/, (n) => `Серия не может быть длиннее ${n} дней.`],
    [/^A series cannot have more than (\d+) blocks$/, (n) => `В серии не может быть больше ${n} блоков.`],
    [/^(\w+) cannot be null$/, (f) => `Поле «${fieldName(f.toLowerCase())}» не может быть пустым.`],
  ];

  // Названия полей, как их видит пользователь.
  const FIELD_NAMES = {
    email: "Почта",
    password: "Пароль",
    name: "Название",
    title: "Название",
    description: "Описание",
    color: "Цвет",
    priority: "Приоритет",
    status: "Статус",
    deadline: "Срок",
    estimate_minutes: "Оценка времени",
    duration_minutes: "Длительность",
    starts_at: "Начало",
    ends_at: "Конец",
    start_time: "Время начала",
    first_date: "Первая дата",
    last_date: "Последняя дата",
    repeat: "Повтор",
    weekdays: "Дни недели",
    subject_id: "Предмет",
    task_id: "Задача",
    timezone: "Часовой пояс",
    day_start: "Начало дня",
    day_end: "Конец дня",
    min_minutes: "Минимальная длительность",
    from: "Начало периода",
    to: "Конец периода",
  };

  function fieldName(field) {
    return FIELD_NAMES[field] ?? field;
  }

  function translateText(text) {
    if (Object.hasOwn(MESSAGES, text)) {
      return MESSAGES[text];
    }
    for (const [pattern, build] of PATTERNS) {
      const match = text.match(pattern);
      if (match) {
        return build(...match.slice(1));
      }
    }
    return text; // неизвестный текст показываем как есть
  }

  // Одна ошибка поля из ответа 422: {type, loc, msg, ctx}.
  function validationItemText(item) {
    const lastLoc = item.loc?.[item.loc.length - 1];
    const ctx = item.ctx ?? {};
    const name = `«${fieldName(lastLoc)}»`;

    // Свои проверки сервера: текст приходит в msg после «Value error, ».
    if (item.type === "value_error" && /email address/i.test(item.msg ?? "")) {
      return "Введите корректный адрес почты.";
    }
    if (item.type === "value_error") {
      return translateText((item.msg ?? "").replace(/^Value error, /, ""));
    }

    // Ошибка без указания поля (нестандартный ответ): не выдумываем его название.
    if (lastLoc === undefined && item.type !== "json_invalid") {
      return "Проверьте введённые данные.";
    }

    switch (item.type) {
      case "missing":
        return `Заполните поле ${name}.`;
      case "string_too_short":
        return ctx.min_length === 1
          ? `Заполните поле ${name}.`
          : `${name}: не короче ${ctx.min_length} символов.`;
      case "string_too_long":
        return `${name}: не длиннее ${ctx.max_length} символов.`;
      case "string_pattern_mismatch":
        return item.loc?.includes("color")
          ? "Цвет должен выглядеть как #RRGGBB."
          : `${name}: неверный формат.`;
      case "greater_than_equal":
        return `${name}: не меньше ${ctx.ge}.`;
      case "greater_than":
        return `${name}: больше ${ctx.gt}.`;
      case "less_than_equal":
        return `${name}: не больше ${ctx.le}.`;
      case "less_than":
        return `${name}: меньше ${ctx.lt}.`;
      case "int_parsing":
      case "int_type":
      case "int_from_float":
      case "float_parsing":
      case "float_type":
        return `${name}: нужно число.`;
      case "literal_error":
      case "enum":
        return `${name}: недопустимое значение.`;
      case "datetime_parsing":
      case "datetime_from_date_parsing":
      case "datetime_type":
      case "date_parsing":
      case "date_type":
      case "time_parsing":
      case "time_type":
        return `${name}: неверная дата или время.`;
      case "uuid_parsing":
        return `${name}: неверный идентификатор.`;
      case "json_invalid":
        return "Запрос не удалось прочитать.";
      default:
        return `${name}: неверное значение.`;
    }
  }

  // Поле detail бывает строкой, списком (ошибки полей, код 422) или объектом.
  function errorText(error) {
    if (!(error instanceof ApiError)) {
      // Не ответ сервера, а поломка в коде страницы: подробности в консоль (F12)
      // и краткая причина в сообщении, чтобы ошибку легко было найти.
      console.error(error);
      const reason = error && error.message ? `: ${error.message}` : ".";
      return `Произошла непредвиденная ошибка${reason}`;
    }
    if (error.status === 0) {
      return "Нет связи с сервером. Он запущен?";
    }

    const detail = error.detail;
    if (typeof detail === "string") {
      return translateText(detail);
    }
    if (Array.isArray(detail) && detail.length > 0) {
      return detail.map(validationItemText).join(" ");
    }
    if (detail && typeof detail === "object" && detail.message) {
      return translateText(detail.message);
    }
    return `Ошибка сервера (код ${error.status}).`;
  }

  async function readDetail(response) {
    try {
      const body = await response.json();
      return body.detail ?? null;
    } catch {
      return null; // тела нет или это не JSON
    }
  }

  async function loadCsrfToken() {
    const data = await request("GET", "/auth/csrf");
    csrfToken = data.csrf_token;
  }

  // Общая функция: все get/post/patch/remove идут через неё.
  async function request(method, path, body, canRetry = true) {
    // Вход и регистрация проверки CSRF не требуют: сессии ещё нет.
    const isAuthForm = path === "/auth/login" || path === "/auth/register";
    const needsToken = method !== "GET" && !isAuthForm;

    const headers = {};
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (needsToken) {
      if (csrfToken === null) {
        await loadCsrfToken();
      }
      headers["X-CSRF-Token"] = csrfToken;
    }

    let response;
    try {
      response = await fetch(BASE + path, {
        method,
        headers,
        credentials: "same-origin", // отправлять cookie входа
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, null);
    }

    if (response.ok) {
      return response.status === 204 ? null : response.json();
    }

    const detail = await readDetail(response);

    // Повторяем запрос ТОЛЬКО если сервер прямо сказал, что токен CSRF
    // неверен (токен мог устареть), и только один раз. Другие 403, например
    // «Invalid origin», повтором не лечатся и идут обычной ошибкой.
    if (
      response.status === 403 &&
      detail === "Invalid CSRF token" &&
      needsToken &&
      canRetry
    ) {
      csrfToken = null;
      return request(method, path, body, false);
    }

    // 401 на обычном запросе значит «вход закончился». Но 401 на самой форме
    // входа означает «неверный пароль» и экран менять не должен.
    if (response.status === 401 && !isAuthForm) {
      csrfToken = null;
      unauthorizedHandler();
    }

    throw new ApiError(response.status, detail);
  }

  return {
    get: (path) => request("GET", path),
    post: (path, body) => request("POST", path, body),
    patch: (path, body) => request("PATCH", path, body),
    remove: (path) => request("DELETE", path),
    errorText,
    ApiError,
    // Что делать, когда сервер ответил 401 (обычно: показать экран входа).
    onUnauthorized: (handler) => {
      unauthorizedHandler = handler;
    },
    // После входа или выхода старый токен не подходит.
    forgetToken: () => {
      csrfToken = null;
    },
  };
})();
