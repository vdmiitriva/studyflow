"use strict";

/* format.js: числа и даты в удобном русском виде. */

function formatDuration(minutes) {
  if (minutes === null || minutes === undefined) {
    return "";
  }

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  if (hours !== 0 && rest !== 0) {
    return `${hours} ч ${rest} мин`;
  }
  if (hours !== 0 && rest === 0) {
    return `${hours} ч`;
  }
  return `${rest} мин`;
}

const MONTHS_GENITIVE = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];

// "2026-11-25" плюс n дней -> "2026-11-26" (считаем по календарю, без часовых поясов).
function addDays(dateText, n) {
  const date = new Date(`${dateText}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

/*
 * Срок задачи по-человечески, в часовом поясе пользователя:
 * "сегодня, 23:59", "завтра, 12:00", "25 ноября, 18:00", "3 января 2027, 09:00".
 * Слова с маленькой буквы: перед ними в списке стоит «Срок:».
 */
function formatDeadline(instant, zone, now = new Date()) {
  const wall = tz.instantToWall(instant, zone); // "2026-11-25T23:59:00" по часам пользователя
  const date = wall.slice(0, 10);
  const time = wall.slice(11, 16);
  const today = tz.instantToWall(now, zone).slice(0, 10);

  if (date === today) return `сегодня, ${time}`;
  if (date === addDays(today, 1)) return `завтра, ${time}`;
  if (date === addDays(today, -1)) return `вчера, ${time}`;

  const [year, month, day] = date.split("-").map(Number);
  const yearPart = year === Number(today.slice(0, 4)) ? "" : ` ${year}`;
  return `${day} ${MONTHS_GENITIVE[month - 1]}${yearPart}, ${time}`;
}
