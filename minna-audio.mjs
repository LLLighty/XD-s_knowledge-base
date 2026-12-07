const counts = [
  [4,4,3,5,4,3,4,4,3,4,4,3,3,4,3,4,3,3,3,3,3,3,4,3,3],
  Array(25).fill(3)
];

export function minnaAudioFor(lesson) {
  const volume = lesson <= 25 ? 0 : 1;
  const part = lesson - volume * 25;
  const count = counts[volume][part - 1];
  const edition = volume ? "240020" : "230020";
  const publisher = "https://www.3anet.co.jp";
  const firstTrack = 1 + counts[volume].slice(0,part-1).reduce((sum,value) => sum+value,0);
  const source = publisher + "/np/secure/0-0001-01-" + edition + "/0-0001-01-" + edition + "-" + part + ".exp/";
  const audio = Array.from({length:count},(_,index) => ({
    label:"第 " + lesson + " 课 · 音轨 " + (index+1),
    src:source + "minna_shokyu_" + (volume+1) + "_" + String(firstTrack+index).padStart(3,"0") + ".mp3"
  }));
  return {audio,href:publisher + "/np/resrcs/" + edition + "/",author:"3A 出版社 · 第二版课本配套录音"};
}
