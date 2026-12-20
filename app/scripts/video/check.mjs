// Extracts a few frames from the recorded WebM so you can eyeball it: node scripts/video/check.mjs ../demo/ribbon-demo.webm
import puppeteer from "puppeteer-core";
import { readFileSync, writeFileSync } from "node:fs";
const src = process.argv[2] ?? "../demo/ribbon-demo.webm";
const b = await puppeteer.launch({ executablePath: process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--no-sandbox"], defaultViewport: { width: 1280, height: 720 } });
const p = await b.newPage();
await p.setContent("<canvas id=c width=1280 height=720></canvas><video id=v muted></video>");
const b64 = readFileSync(src).toString("base64");
const times = [3, 15, 40, 65, 85, 100, 115, 122];
const out = await p.evaluate(async (b64, times) => {
  const v = document.getElementById("v"), c = document.getElementById("c"), g = c.getContext("2d");
  v.src = "data:video/webm;base64," + b64;
  await new Promise((r) => (v.onloadedmetadata = r));
  if (!isFinite(v.duration)) { v.currentTime = 1e9; await new Promise((r) => (v.onseeked = r)); }
  const dur = v.duration; const shots = [];
  for (const t of times) { if (t > dur) continue; v.currentTime = t; await new Promise((r) => (v.onseeked = r)); g.drawImage(v, 0, 0, 1280, 720); shots.push([t, c.toDataURL("image/jpeg", 0.6).split(",")[1]]); }
  return { dur, shots };
}, b64, times);
console.log("duration", out.dur);
out.shots.forEach(([t, d]) => writeFileSync(`../demo/frame-${String(t).padStart(3, "0")}.jpg`, Buffer.from(d, "base64")));
await b.close();
