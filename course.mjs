export const volumes = ["初级上册", "初级下册"];
export const units = [
  "小李赴日", "小李的公司生活①", "小李在箱根", "小李的公司生活②",
  "小李在日本迎新春", "再见！日本", "森赴北京", "余暇",
  "小野赴北京", "游览北京", "在北京的工作情况", "新的拓展"
];
export const lessons = [
  "李さんは中国人です", "これは本です", "ここはデパートです", "部屋に机といすがあります",
  "森さんは7時に起きます", "吉田さんは来月中国へ行きます", "李さんは毎日コーヒーを飲みます", "李さんは日本語で手紙を書きます",
  "四川料理は辛いです", "京都の紅葉は有名です", "小野さんは歌が好きです", "李さんは森さんより若いです",
  "机の上に本が3冊あります", "デパートへ行って、買い物しました", "小野さんは今新聞を読んでいます", "ホテルの部屋は広くて明るいです",
  "わたしは新しい洋服が欲しいです", "携帯電話はとても小さくなりました", "部屋のかぎを忘れないでください", "スミスさんはピアノを弾くことができます",
  "わたしはすき焼きを食べたことがあります", "森さんは毎晩テレビを見る", "休みの日、散歩したり買い物に行ったりします", "李さんはもうすぐ来ると思います",
  "これは明日会議で使う資料です", "自転車に2人で乗るのは危ないです", "子供の時、大きな地震がありました", "馬さんはわたしに地図をくれました",
  "電気を消せ", "もう11時だから寝よう", "このボタンを押すと、電源が入ります", "今度の日曜日に遊園地へ行くつもりです",
  "電車が急に止まりました", "壁にカレンダーが掛けてあります", "明日雨が降ったら、マラソン大会は中止です", "遅くなって、すみません",
  "優勝すれば、オリンピックに出場することができます", "戴さんは英語が話せます", "眼鏡をかけて本を読みます", "これから友達と食事に行くところです",
  "李さんは部長にほめられました", "テレビをつけたまま、出かけてしまいました", "陳さんは、息子をアメリカに留学させます", "玄関のところにだれかいるようです",
  "少子化が進んで、日本の人口はだんだん減っていくでしょう", "これは柔らかくて、まるで本物の毛皮のようです", "周先生は明日日本へ行かれます", "お荷物は私がお持ちします"
];

export function volumeOf(lesson) {
  return lesson > 24 ? 1 : 0;
}

// Each entry is [vocabulary part number, vocabulary CID, grammar CID].
const afeiParts = [
  [10, 217516379, 217516776],
  [12, 217518201, 217518414],
  [14, 217519738, 217519935],
  [16, 217711674, 217520745],
  [19, 217711838, 217521552],
  [21, 222937966, 222937974],
  [23, 222937994, 222938004],
  [25, 222938040, 222938050],
  [27, 222938090, 222938099],
  [29, 222938147, 222938150],
  [31, 222938191, 222938198],
  [33, 222938241, 222938247],
  [35, 222938988, 222938287],
  [38, 222938328, 222938333],
  [40, 222938358, 222938363],
  [42, 222938386, 222938398],
  [44, 222938418, 222938421],
  [46, 222938437, 222938441],
  [48, 222938462, 222938469],
  [50, 222938515, 222938522],
  [52, 222938541, 222938546],
  [54, 222938561, 222938568],
  [56, 222938595, 222939287],
  [58, 222938597, 227302907],
  [60, 229050602, 230158329],
  [62, 236442399, 236526902],
  [64, 238714269, 238714283],
  [66, 276762717, 276762734],
  [68, 281034788, 281034839],
  [70, 288149126, 288149158],
  [72, 293492663, 293492675],
  [74, 302104395, 302104468],
  [77, 309703582, 309703630],
  [79, 321372371, 321372431],
  [81, 325201620, 325201670],
  [83, 325235901, 325235424],
  [85, 336410441, 331961573],
  [87, 336410455, 336714197],
  [89, 351847682, 351700712],
  [91, 360443170, 360443228],
  [93, 378870612, 378860900],
  [95, 384275919, 384276342],
  [97, 388345906, 388754008],
  [99, 395243082, 396826772],
  [101, 399904560, 399881113],
  [103, 399904208, 399882276],
  [105, 401061862, 401061958],
  [107, 401066829, 401063347]
];

const grammarSupplements = {
  5: { page: 18, cid: 203775936, label: "动词三分类" },
  14: { page: 37, cid: 222939187, label: "动词变形：て形、た形" },
  33: { page: 76, cid: 307509721, label: "自动词和他动词" }
};

export function afeiLessonMedia(tab, lesson) {
  const parts = afeiParts[lesson - 1];
  if (!parts || (tab !== "vocabulary" && tab !== "grammar")) return null;
  const grammar = tab === "grammar";
  return {
    bvid: "BV1Bp4y1D747",
    page: parts[0] + Number(grammar),
    cid: parts[grammar ? 2 : 1],
    author: "教日语的阿飞老师",
    supplement: grammar ? grammarSupplements[lesson] : undefined
  };
}

export function mediaFor(tab, lesson) {
  if (tab === "vocabulary" || tab === "grammar") return afeiLessonMedia(tab, lesson);
  if (tab === "shadow") return { bvid: "BV1L8411Y7JA", page: lesson, author: "圆圆的日语教室" };
  if (tab === "listen") {
    const index = (lesson - 1) % 24;
    return {
      bvid: volumeOf(lesson) ? "BV15K41157V7" : "BV19741117rG",
      page: 1 + index + Math.floor(index / 4),
      author: "杨saisai · 第二版同步练习录音与原文"
    };
  }
  if (tab !== "answer") return null;
  if (lesson <= 30) return { bvid: "BV1hG41177PS", page: lesson, author: "天空树-skytree" };
  const bvid = answers[lesson - 31];
  return bvid ? { bvid, page: 1 } : null;
}

const answers = ["BV1DaHTeDEfT", "BV1XB4He6E8Y", "BV1c4xQeqE9Y", "BV1kJmHYxEBd", "BV1iTShYVE5L", "BV12LUTYdEhK", "BV16KzUYrELW", "BV1WnkwYxEXj", "BV1cc6EY4EKW", "BV1UncyecETs", "BV1KUFTeWE28", "BV1S7Nqe9EwE", "BV1r1P5eVEp1", "BV1kuX5YmEJy", "BV1htoNYEE9e", "BV1k87ZzfEmW", "BV1rvJBzrEt7", "BV1wkjGzcEDp"];

export function parseBilibili(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !["www.bilibili.com", "bilibili.com", "m.bilibili.com"].includes(url.hostname)) return null;
    const match = url.pathname.match(/^\/video\/(BV[A-Za-z0-9]{10})\/?$/);
    const page = Number(url.searchParams.get("p") ?? "1");
    if (match && Number.isSafeInteger(page) && page > 0) return { bvid: match[1], page };
  } catch { return null; }
  return null;
}

