"use strict";

/* ui.js: мелкие помощники для построения страницы. */
const ui = (() => {
  /*
   * el("button", { class: "btn", onclick: f }, "Текст") создаёт элемент.
   * Текст мы добавляем как ТЕКСТ, а не как HTML. Если пользователь назовёт
   * предмет «<script>...», страница покажет эти символы буквами и ничего
   * не выполнит. Поэтому нигде в проекте не используем innerHTML.
   */
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);

    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) {
        continue;
      }
      if (key === "class") {
        node.className = value;
      } else if (key.startsWith("on")) {
        node.addEventListener(key.slice(2), value);
      } else if (value === true) {
        node.setAttribute(key, "");
      } else {
        node.setAttribute(key, value);
      }
    }

    for (const child of children.flat()) {
      if (child !== null && child !== undefined && child !== false) {
        node.append(child);
      }
    }
    return node;
  }

  let toastTimer = null;

  // Короткое сообщение внизу экрана. kind: "ok" или "error".
  function toast(text, kind = "ok") {
    const box = document.getElementById("toast");
    box.textContent = text;
    box.className = `toast ${kind}`;
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      box.hidden = true;
    }, 4000);
  }

  // Пока идёт запрос, кнопка отключена: двойной щелчок не отправит его дважды.
  async function withBusy(button, action) {
    button.disabled = true;
    try {
      return await action();
    } finally {
      button.disabled = false;
    }
  }

  /*
   * Окно поверх страницы на родном элементе <dialog>: он сам затемняет фон и
   * перехватывает клавиатуру. После закрытия окно удаляется со страницы.
   *
   * Обычное окно закрывается щелчком мимо и по Esc.
   * persistent: true (окна с формами) закрывается ТОЛЬКО крестиком или кнопкой
   * «Отмена», чтобы случайный щелчок не стёр набранное.
   */
  function modal(title, body, { persistent = false } = {}) {
    const dialog = el("dialog", { class: "modal" });
    const head = el("div", { class: "modal-head" }, el("h2", {}, title));

    if (persistent) {
      head.append(
        el(
          "button",
          { class: "modal-close", type: "button", "aria-label": "Закрыть", onclick: () => dialog.close() },
          el("span", { class: "glyph glyph-cross" }),
        ),
      );
      // Esc приводит к событию cancel: отменяем его стандартное действие.
      dialog.addEventListener("cancel", (event) => event.preventDefault());
    } else {
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) {
          dialog.close();
        }
      });
    }

    // Заголовок (с крестиком) стоит на месте, а прокручивается только содержимое.
    dialog.append(head, el("div", { class: "modal-body" }, body));
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
  }

  // Спрашивает «вы уверены?». Возвращает промис: true, если нажали кнопку
  // подтверждения, и false при «Отмена», Esc или щелчке мимо окна.
  function confirmAction(title, text, confirmLabel = "Удалить") {
    return new Promise((resolve) => {
      let answer = false;
      const no = el("button", { class: "btn", type: "button", onclick: () => dialog.close() }, "Отмена");
      const yes = el(
        "button",
        {
          class: "btn btn-danger",
          type: "button",
          onclick: () => {
            answer = true;
            dialog.close();
          },
        },
        confirmLabel,
      );
      const dialog = modal(
        title,
        el("div", {}, el("p", { class: "muted" }, text), el("div", { class: "modal-actions" }, no, yes)),
      );
      dialog.addEventListener("close", () => resolve(answer));
    });
  }

  return { el, toast, withBusy, modal, confirmAction };
})();
