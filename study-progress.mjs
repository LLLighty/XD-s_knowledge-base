import { lessons } from "./course.mjs?v=afei-parts-2";

const completionPrefix = "covered-snow:completed-";
const minnaPrefix = "covered-snow:minna-completed-";
const activeCourseKey = "covered-snow:active-course";
const prefixFor = course => course === "minna" ? minnaPrefix : completionPrefix;
const totalFor = course => course === "minna" ? 50 : lessons.length;

export function activeCourse() {
  try { return localStorage.getItem(activeCourseKey) === "minna" ? "minna" : "standard"; }
  catch { return "standard"; }
}

export function resolveCourse(search) {
  const requested = new URLSearchParams(search).get("course");
  return requested === "standard" || requested === "minna" ? requested : activeCourse();
}

export function rememberCourse(course) {
  try { localStorage.setItem(activeCourseKey, course); }
  catch { /* The current lesson can still be opened without browser storage. */ }
}

export function studyProgressChanged(event) {
  return event.key === activeCourseKey || completionChanged(event);
}

export function completedDate(lesson, course = "standard") {
  try {
    const value = localStorage.getItem(prefixFor(course) + lesson);
    const date = value ? JSON.parse(value) : null;
    return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  } catch { return null; }
}

export function localDay(date = new Date()) {
  const part = value => String(value).padStart(2,"0");
  return date.getFullYear() + "-" + part(date.getMonth()+1) + "-" + part(date.getDate());
}

export function toggleLessonCompleted(lesson, date = new Date(), course = "standard") {
  if (!Number.isInteger(lesson) || lesson < 1 || lesson > totalFor(course)) return null;
  const key = prefixFor(course) + lesson;
  if (completedDate(lesson,course)) {
    localStorage.removeItem(key);
    return null;
  }
  const today = localDay(date);
  localStorage.setItem(key,JSON.stringify(today));
  return today;
}

export function studyProgress(course = "standard") {
  let done = 0;
  const total = totalFor(course);
  for (let lesson = 1; lesson <= total; lesson++) if (completedDate(lesson,course)) done++;
  return {done,total,percent:Math.round(done / total * 1000) / 10};
}

export function completionChanged(event) {
  return event.key === null || event.key?.startsWith(completionPrefix) || event.key?.startsWith(minnaPrefix);
}
