import { lessons } from "./course.mjs?v=afei-parts-2";

export const completionPrefix = "covered-snow:completed-";
export const lessonTotal = lessons.length;

export function completedDate(lesson) {
  try {
    const value = localStorage.getItem(completionPrefix + lesson);
    const date = value ? JSON.parse(value) : null;
    return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  } catch { return null; }
}

export function localDay(date = new Date()) {
  const part = value => String(value).padStart(2,"0");
  return date.getFullYear() + "-" + part(date.getMonth()+1) + "-" + part(date.getDate());
}

export function toggleLessonCompleted(lesson, date = new Date()) {
  if (!Number.isInteger(lesson) || lesson < 1 || lesson > lessonTotal) return null;
  const key = completionPrefix + lesson;
  if (completedDate(lesson)) {
    localStorage.removeItem(key);
    return null;
  }
  const today = localDay(date);
  localStorage.setItem(key,JSON.stringify(today));
  return today;
}

export function studyProgress() {
  let done = 0;
  for (let lesson = 1; lesson <= lessonTotal; lesson++) if (completedDate(lesson)) done++;
  return {done,total:lessonTotal,percent:Math.round(done / lessonTotal * 1000) / 10};
}

export function completionChanged(event) {
  return event.key === null || event.key?.startsWith(completionPrefix);
}
