"use strict";

/*
 * app.js: запуск сайта и переключение экранов.
 * Один HTML-файл, а «страницы» это экраны, которые мы рисуем в <main id="screen">.
 * Какой экран показать, определяет часть адреса после #, например #/tasks.
 */
const app = { user: null }; // user: профиль вошедшего или null, если не входили

// Таблица экранов. На следующих этапах вместо renderPlaceholder
// сюда подставляем настоящие экраны.
const ROUTES = {
  today: { title: "Сегодня", render: renderTodayStub },
  calendar: { title: "Календарь", render: renderCalendar },
  tasks: { title: "Задачи", render: renderTasks },
  subjects: { title: "Предметы", render: renderSubjects },
  settings: { title: "Настройки", render: renderPlaceholder },
};

function routeName() {
  const name = location.hash.replace(/^#\//, "");
  return Object.hasOwn(ROUTES, name) ? name : "today";
}

// Если экран вернул функцию, мы вызовем её при уходе с экрана (например,
// календарь освобождает свои ресурсы).
let leaveScreen = null;

// Рисует то, что нужно показать сейчас: вход или текущий экран.
function showScreen() {
  if (leaveScreen) {
    leaveScreen();
    leaveScreen = null;
  }

  const root = document.getElementById("app");
  const nav = document.getElementById("nav");
  const screen = document.getElementById("screen");
  const loggedIn = app.user !== null;

  nav.hidden = !loggedIn;
  root.classList.toggle("with-nav", loggedIn);
  screen.classList.toggle("no-nav", !loggedIn);
  screen.replaceChildren();

  if (!loggedIn) {
    document.title = "Вход · StudyFlow";
    renderLogin(screen, handleLoggedIn);
    return;
  }

  const name = routeName();
  const route = ROUTES[name];
  for (const link of nav.querySelectorAll("a")) {
    link.classList.toggle("active", link.dataset.route === name);
  }
  document.title = `${route.title} · StudyFlow`;
  const cleanup = route.render(screen, route);
  leaveScreen = typeof cleanup === "function" ? cleanup : null;
}

function handleLoggedIn(user) {
  app.user = user;
  showScreen();
}

async function logout() {
  try {
    await api.post("/auth/logout");
  } catch (err) {
    // 401 значит «вы и так уже вышли». Любая другая ошибка: остаёмся и сообщаем.
    if (err.status !== 401) {
      ui.toast(api.errorText(err), "error");
      return;
    }
  }
  api.forgetToken();
  app.user = null;
  history.replaceState(null, "", location.pathname);
  showScreen();
}

function showFatal(text) {
  document.getElementById("nav").hidden = true;
  document.getElementById("screen").replaceChildren(
    ui.el(
      "div",
      { class: "card auth-card" },
      ui.el("h1", {}, "StudyFlow"),
      ui.el("p", { class: "message error" }, text),
      ui.el(
        "button",
        { class: "btn btn-wide", type: "button", onclick: () => location.reload() },
        "Попробовать снова",
      ),
    ),
  );
}

// ---------- временные экраны этапа 1 ----------

function renderPlaceholder(container, route) {
  container.append(
    ui.el("h1", {}, route.title),
    ui.el(
      "div",
      { class: "card" },
      ui.el("p", { class: "muted" }, "Этот экран появится на следующих этапах."),
    ),
  );
}

function renderTodayStub(container) {
  const user = app.user;

  function row(label, value) {
    return ui.el(
      "div",
      { class: "row" },
      ui.el("span", { class: "muted" }, label),
      ui.el("span", {}, value ?? "—"),
    );
  }

  container.append(
    ui.el("h1", {}, `Здравствуйте, ${user.name || user.email || "друг"}!`),
    ui.el(
      "div",
      { class: "card" },
      ui.el("h2", {}, "Ваш профиль"),
      row("Почта", user.email),
      row("Часовой пояс", user.timezone),
      row("Рабочий день", `${user.day_start}–${user.day_end}`),
      ui.el("button", { class: "btn", type: "button", onclick: logout }, "Выйти"),
    ),
  );
}

// ---------- запуск ----------

async function start() {
  try {
    app.user = await api.get("/auth/me");
  } catch (err) {
    // 401 здесь нормально: просто никто ещё не входил. Остальное это поломка.
    if (err.status !== 401) {
      showFatal(api.errorText(err));
      return;
    }
  }

  // Подписываемся на «вход закончился» уже после первой проверки выше.
  api.onUnauthorized(() => {
    app.user = null;
    showScreen();
    ui.toast("Сессия закончилась. Войдите снова.", "error");
  });
  window.addEventListener("hashchange", showScreen);
  showScreen();
}

start();
