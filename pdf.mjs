let database;
let pdfModule;

export function pdfEngine() {
  pdfModule ??= import("./vendor/pdfjs/build/pdf.min.mjs").then(pdfjs => {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdfjs/build/pdf.worker.min.mjs", import.meta.url).href;
    return pdfjs;
  });
  return pdfModule;
}

function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("covered-in-snow", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("books");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

async function bookOperation(mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("books", mode);
    const request = action(tx.objectStore("books"));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error ?? request.error);
  });
}

export function getBook(volume) {
  return bookOperation("readonly", store => store.get(volume));
}

export function putBook(volume, book) {
  return bookOperation("readwrite", store => store.put(book, volume));
}

export async function openPdf(bytes) {
  const pdfjs = await pdfEngine();
  const task = pdfjs.getDocument({
    data: bytes.slice(0),
    cMapUrl: new URL("./vendor/pdfjs/cmaps/", import.meta.url).href,
    cMapPacked: true,
    standardFontDataUrl: new URL("./vendor/pdfjs/standard_fonts/", import.meta.url).href,
    isEvalSupported: false
  });
  try {
    return await task.promise;
  } catch (error) {
    await task.destroy();
    throw error;
  }
}

const chineseDigits = "零一二三四五六七八九";

function lessonNumber(title) {
  const match = title.normalize("NFKC").match(/第\s*([0-9一二三四五六七八九十]+)\s*[课課]/);
  if (!match) return null;
  const value = match[1];
  if (/^\d+$/.test(value)) return Number(value);
  const [first, second] = value.split("十");
  if (second === undefined) return chineseDigits.indexOf(first);
  return (first ? chineseDigits.indexOf(first) : 1) * 10 + (second ? chineseDigits.indexOf(second) : 0);
}

export async function findLessonPages(doc, volume, titles, perVolume = 24) {
  const pages = {};
  const keys = titles.map(title => title.replace(/[\s、。，]/g, ""));
  async function scan(items) {
    for (const item of items ?? []) {
      const name = item.title.replace(/[\s、。，]/g, "");
      const number = lessonNumber(item.title) ?? (keys.findIndex(title => name.includes(title)) + 1);
      if (item.dest && number > volume * perVolume && number <= (volume + 1) * perVolume && !pages[number]) {
        try {
          const dest = typeof item.dest === "string" ? await doc.getDestination(item.dest) : item.dest;
          if (dest?.length) {
            const index = Number.isInteger(dest[0]) ? dest[0] : await doc.getPageIndex(dest[0]);
            if (index >= 0 && index < doc.numPages) pages[number] = index + 1;
          }
        } catch { /* Keep other bookmarks when one destination is invalid. */ }
      }
      await scan(item.items);
    }
  }
  await scan(await doc.getOutline());
  return pages;
}

export async function makeDemo() {
  const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const heading = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const ink = rgb(.13, .24, .21);
  for (const [title, subtitle, lines] of [
    ["A quiet winter morning", "Kanjou / Impressions", ["Yuki ga futte imasu.  /  It is snowing.", "Mado no soto wa shizuka desu.  /  It is quiet outside.", "Atatakai ocha o nomimasu.  /  I drink warm tea."]],
    ["Taking a walk", "Sanpo / A walk", ["Kouen made arukimasu.  /  I walk to the park.", "Shiroi yuki ga kirei desu.  /  The white snow is pretty."]]
  ]) {
    const page = doc.addPage([520, 350]);
    page.drawText("YUKIMA JAPANESE  /  ANNOTATION DEMO", { x: 42, y: 300, font, size: 10, color: ink });
    page.drawText(title, { x: 42, y: 244, font: heading, size: 34, color: ink });
    page.drawText(subtitle, { x: 42, y: 211, font, size: 12, color: ink });
    lines.forEach((line, i) => page.drawText(line, { x: 42, y: 158 - i * 34, font, size: 13, color: ink }));
  }
  return (await doc.save()).buffer;
}

export const colors = {
  yellow: [1, .87, .29],
  green: [.57, .89, .64],
  pink: [1, .61, .76]
};

export async function exportMarkedPdf(book, getMarks) {
  const { PDFDocument, BlendMode, rgb } = window.PDFLib;
  const doc = await PDFDocument.load(book.bytes);
  doc.getPages().forEach((page, index) => {
    for (const mark of getMarks(index + 1)) {
      const [x1, y1, x2, y2] = mark.pdf;
      page.drawRectangle({
        x: Math.min(x1, x2), y: Math.min(y1, y2),
        width: Math.abs(x1 - x2), height: Math.abs(y1 - y2),
        color: rgb(...colors[mark.color]), opacity: .48, blendMode: BlendMode.Multiply
      });
    }
  });
  return doc.save();
}

export async function readBookSnapshot() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("books", "readonly");
    const store = tx.objectStore("books");
    const requests = [0,1,2,3].map(index => store.get(index));
    tx.oncomplete = () => {
      const books = requests.map(request => request.result ?? null);
      resolve(books[2] || books[3] ? books : books.slice(0,2));
    };
    tx.onabort = () => reject(tx.error);
  });
}

export async function restoreBookSnapshot(records) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("books", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    const store = tx.objectStore("books");
    for (let index = 0; index < 4; index++) {
      const record = records[index];
      if (record) store.put(record, index);
      else store.delete(index);
    }
  });
}
