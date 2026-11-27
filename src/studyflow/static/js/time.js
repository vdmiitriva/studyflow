"use strict";

/*
 * time.js: перевод между «настенными часами» в часовом поясе и точным моментом.
 *
 * Календарь показывает время на настенных часах пользователя («02:30»), а сервер
 * хранит точные моменты в UTC. Дважды в год это не взаимно однозначно:
 *   - весной часы перескакивают вперёд, и «02:30» в этот день не существует;
 *   - осенью один час повторяется, и «02:30» бывает два раза.
 * Поэтому при отправке времени на сервер мы НЕ берём смещение у календаря, а
 * переводим сами по правилам ниже:
 *   - повторяющееся время считаем первым из двух (более ранним);
 *   - несуществующее время сдвигаем вперёд, за скачок часов.
 */
const tz = (() => {
  const DAY = 24 * 60 * 60 * 1000;
  const formatters = new Map();

  function formatterFor(zone) {
    if (!formatters.has(zone)) {
      formatters.set(
        zone,
        new Intl.DateTimeFormat("en-CA", {
          timeZone: zone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hourCycle: "h23",
        }),
      );
    }
    return formatters.get(zone);
  }

  // Момент (Date или строка вроде "2026-03-29T00:30:00Z") -> "2026-03-29T01:30:00"
  // на настенных часах пояса.
  function instantToWall(instant, zone) {
    const parts = formatterFor(zone).formatToParts(new Date(instant));
    const get = (type) => parts.find((part) => part.type === type).value;
    return (
      `${get("year")}-${get("month")}-${get("day")}` +
      `T${get("hour")}:${get("minute")}:${get("second")}`
    );
  }

  // На сколько минут пояс опережает UTC в данный момент (в миллисекундах).
  function offsetMinutes(ms, zone) {
    const wholeSeconds = Math.floor(ms / 1000) * 1000;
    const wall = instantToWall(new Date(wholeSeconds), zone);
    return (Date.parse(wall + "Z") - wholeSeconds) / 60000;
  }

  // "2026-10-25T02:30" или "2026-10-25T02:30:00" (любое смещение в конце
  // игнорируем) -> Date с точным моментом.
  function wallToInstant(wall, zone) {
    const clean = wall.length === 16 ? `${wall}:00` : wall.slice(0, 19);
    const wallAsUtc = Date.parse(`${clean}Z`);
    if (Number.isNaN(wallAsUtc)) {
      throw new Error(`Неверная дата и время: ${wall}`);
    }

    // Смещения за сутки до и после: если часы переводят, они различаются.
    const before = offsetMinutes(wallAsUtc - DAY, zone);
    const after = offsetMinutes(wallAsUtc + DAY, zone);

    const matches = [];
    for (const offset of new Set([before, after])) {
      const candidate = wallAsUtc - offset * 60000;
      if (instantToWall(new Date(candidate), zone) === clean) {
        matches.push(candidate);
      }
    }

    if (matches.length > 0) {
      return new Date(Math.min(...matches)); // два совпадения: берём более раннее
    }
    // Такого времени нет (часы перескочили): сдвигаем вперёд за скачок.
    return new Date(wallAsUtc - before * 60000);
  }

  return { instantToWall, wallToInstant };
})();
