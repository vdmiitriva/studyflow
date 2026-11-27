"use strict";

function checkRegistrationForm(email, password, repeat) {
  if (!email.includes("@")) {
    return "Введите корректный адрес email.";
  }
  if (password.length < 8) {
    return "Пароль должен быть не короче 8 символов.";
  }
  if (repeat !== password) {
    return "Пароли не совпадают.";
  }
  return null;
}

function renderLogin(container, onLoggedIn) {
  let mode = "login"; // "login" (вход) или "register" (регистрация)
  let savedEmail = ""; // чтобы почта не пропадала при смене вкладки

  function field(labelText, input) {
    return ui.el("label", { class: "field" }, ui.el("span", {}, labelText), input);
  }

  function draw() {
    const isRegister = mode === "register";

    const error = ui.el("p", { class: "message error", role: "alert", hidden: true });
    const email = ui.el("input", {
      type: "email",
      name: "email",
      autocomplete: "email",
    });
    const password = ui.el("input", {
      type: "password",
      name: "password",
      autocomplete: isRegister ? "new-password" : "current-password",
    });
    const repeat = ui.el("input", {
      type: "password",
      name: "repeat",
      autocomplete: "new-password",
    });
    email.value = savedEmail;

    const submit = ui.el(
      "button",
      { class: "btn btn-primary btn-wide", type: "submit" },
      isRegister ? "Создать аккаунт" : "Войти",
    );

    function showError(text) {
      error.textContent = text;
      error.hidden = false;
    }

    async function send() {
      error.hidden = true;
      const emailValue = email.value.trim();

      const problem = isRegister
        ? checkRegistrationForm(emailValue, password.value, repeat.value)
        : emailValue && password.value
          ? null
          : "Введите почту и пароль.";
      if (problem) {
        showError(problem);
        return;
      }

      try {
        await ui.withBusy(submit, async () => {
          if (isRegister) {
            await api.post("/auth/register", {
              email: emailValue,
              password: password.value,
            });
          }
          // Регистрация сама вход не выполняет, поэтому входим отдельным запросом.
          const user = await api.post("/auth/login", {
            email: emailValue,
            password: password.value,
          });
          api.forgetToken();
          onLoggedIn(user);
        });
      } catch (err) {
        showError(api.errorText(err));
      }
    }

    function tab(label, value) {
      return ui.el(
        "button",
        {
          type: "button",
          class: "tab" + (mode === value ? " active" : ""),
          onclick: () => {
            savedEmail = email.value;
            mode = value;
            draw();
          },
        },
        label,
      );
    }

    const form = ui.el(
      "form",
      {
        // novalidate: сообщения об ошибках показываем мы сами, по-русски.
        novalidate: true,
        onsubmit: (event) => {
          event.preventDefault();
          send();
        },
      },
      error,
      field("Почта", email),
      field("Пароль", password),
      isRegister ? field("Повторите пароль", repeat) : null,
      submit,
    );

    container.replaceChildren(
      ui.el(
        "div",
        { class: "card auth-card" },
        ui.el("h1", {}, "StudyFlow"),
        ui.el("p", { class: "muted" }, "Планировщик учёбы"),
        ui.el("div", { class: "tabs" }, tab("Вход", "login"), tab("Регистрация", "register")),
        form,
      ),
    );
    email.focus();
  }

  draw();
}
