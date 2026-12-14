"use strict";

function reasonText(reason) {
    if (reason === "overdue") {
        return "Просрочена";
    } else if (reason === "due_today") {
        return "Срок сегодня";
    } else if (reason === "due_soon") {
        return "Срок скоро";
    } else if (reason === "high_priority") {
        return "Высокий приоритет";
    } else if (reason === "no_deadline") {
        return "Без срока";
    }

    return "";
}
