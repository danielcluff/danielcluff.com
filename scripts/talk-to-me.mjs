// Run from the site with node scripts/talk-to-me.mjs [Talk to Me checkout].
// The generated assets and accessible tables are standalone at site build time.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { join } from "node:path";
import sharp from "sharp";

const root = join(process.argv[2] || "../talk-to-me", "bench/results");
const read = file => readFileSync(join(root, file), "utf8");
const current = file => JSON.parse(read("blood_vs_zig_M4/" + file + ".json"));
const original = file => JSON.parse(read("threeway/" + file + "_M4.json"));
const rerun = JSON.parse(read("rewrite_threeway_M4/engine.json"));
const apps = { ...current("app").apps, original: original("app").apps.original };
const windows = current("window");
const packages = { ...current("packaging"), original: original("packaging").original };
// The baseline app was measured on the same machine earlier that day.
// Its original window capture used KiB and a different file format.
windows.samples.original = original("ui_open").original.samples.map(w => {
    assert(w.window_seen && w.windows.endsWith("860, 600"));
    return { window_points: [860,600], model_state: w.health.model_state,
        physical_bytes: w.phys_kb * 1024, peak_bytes: w.peak_phys_kb * 1024 };
});
const output = "public/images/talk-to-me";
const downloads = "public/downloads/talk-to-me";
for (const dir of [output, downloads]) mkdirSync(dir, { recursive: true });
const sum = list => list.reduce((a, b) => a + b, 0);
const median = numbers => {
    const sorted = [...numbers].sort((a, b) => a - b);
    return (sorted[(numbers.length - 1) >> 1] + sorted[numbers.length >> 1]) / 2;
};
const mib = bytes => bytes / 1048576;
const rows = [["experiment", "chip", "test", "implementation", "words", "statistic", "metric", "unit", "value"]];
function record(experiment, chip, test, implementation, words, statistic, values) {
    for (const [metric, [unit, value]] of Object.entries(values)) {
        assert(Number.isFinite(value));
        rows.push([experiment, chip, test, implementation, words, statistic, metric, unit, +value.toFixed(6)]);
    }
}

// Keep the earlier language experiment and before/after engine timings separate.
// No UI-only Blood results are carried into the new app comparison.
const [zig, blood] = read("paired_small_medium.txt").split("--- blood");
for (const [i, block] of [zig, blood].entries()) {
    const samples = block.split("\n").filter(line => line.startsWith("medium.md")).map(line => line.split(/\s+/).map(Number));
    assert.equal(samples.length, i ? 3 : 1);
    const log = (stat, values) => record("early comparison", "", "driver", i ? "Blood" : "Zig", 154, stat, values);
    log("median of 3", { synthesis: ["ms", median(samples.map(s => s[6]))] });
    log("single", { text_preparation: ["us", samples[0][5]] });
}
const historical = JSON.parse(read("threeway/summary.json")).engine;
const beforeAfter = {};
for (const chip of ["M1", "M4"]) {
    beforeAfter[chip] = (chip === "M1" ? ["original", "optimized", "blood"] : ["original", "optimized"]).map(variant => {
        const log = (words, stat, values) => record("earlier engine tuning", chip, "driver", variant === "blood" ? "Blood driver" : "Zig " + variant, words, stat, values);
        const run = historical[chip][variant];
        const docs = Object.values(run.docs).map(doc => {
            const samples = doc.logs.map(path => {
                const line = read(path.split("bench/results/")[1]).split("\n").find(s => /^\w+\.md\s/.test(s));
                return line.trim().split(/\s+/).map(Number);
            });
            const field = k => median(samples.map(s => s[k]));
            assert.equal(doc.n, samples.length);
            assert.equal(doc.synth_ms, field(6));
            const audio = field(8) / (variant === "blood" ? 1000 : 1);
            log(field(1), doc.n === 1 ? "single" : "median of " + doc.n, {
                synthesis: ["ms", field(6)], first_chunk: ["ms", field(7)], audio: ["s", audio],
                prompt: ["ms", field(10)], vocoder: ["ms", field(12)],
            });
            return { time: field(6), audio, first: field(7), prompt: field(10)/1000, vocoder: field(12)/1000 };
        });
        const time = sum(docs.map(d => d.time)) / 1000;
        const rate = sum(docs.map(d => d.audio)) / time;
        assert.equal(+time.toFixed(4), +(run.total_synth_ms / 1000).toFixed(4));
        log("", "four documents", { synthesis_total: ["s", time], throughput: ["audio_s_per_s", rate] });
        return { time, rate, first: docs[0].first, prompt: docs[3].prompt, vocoder: docs[3].vocoder };
    });
}

// Preserve the longer paired experiment in the CSV, independently of the
// three-way run. The latter rotates all three executables in one session.
function measure(engine, variant, paired = false) {
    const key = variant === "zig" ? "zig_optimized" : variant;
    const build = {original:"Original", zig:"Zig + Swift", blood:"Blood"}[variant];
    const driver = {original:"Original Zig", zig:"Zig", blood:"Blood"}[variant];
    const log = (test, words, stat, values) => {
        const experiment = test === "driver" ? (paired ? "paired rerun" : "three-way rerun")
            : variant === "original" ? "earlier Mac baseline" : "full rewrite";
        record(experiment, "M4", test, test === "driver" ? driver : build, words, stat, values);
    };
    const runs = [];
    const docs = Object.entries(engine.runs).map(([name, byDriver]) => {
        const samples = byDriver[variant];
        assert.equal(samples.length, byDriver.zig.length);
        const med = k => median(samples.map(s => s.rows[0][k]));
        for (const sample of samples) {
            const row = sample.rows[0];
            const raw = read(sample.raw_log.split("bench/results/")[1]);
            const fields = raw.split("\n").find(s => s.startsWith(name)).trim().split(/\s+/);
            assert.deepEqual([row.chunks, row.synth_ms, row.first_chunk_ms, row.rss_mb],
                [4, 6, 7, 13].map(k => Number(fields[k])));
            assert.equal(row.audio_s, Number(fields[8]) / (variant === "blood" ? 1000 : 1));
            assert.equal(row.audio_s, byDriver.zig[0].rows[0].audio_s);
            log("driver", row.words, "trial " + sample.rep, {
                synthesis: ["ms", row.synth_ms], first_chunk: ["ms", row.first_chunk_ms],
                model_load: ["s", sample.load_s], warmup: ["s", sample.warmup_s],
                warmup_peak_rss: ["MiB", sample.peak_rss_mb], document_peak_rss: ["MiB", row.rss_mb],
                text_preparation: ["us", row.pipe_us], chunks: ["count", row.chunks], audio: ["s", row.audio_s],
            });
            runs.push(sample);
        }
        const time = med("synth_ms"), first = med("first_chunk_ms");
        assert.equal(time, engine.summary.docs[name][variant].synth_ms_median);
        log("driver", med("words"), "median of " + samples.length, {
            synthesis: ["ms", time], first_chunk: ["ms", first], text_preparation: ["us", med("pipe_us")],
        });
        return { time, first, samples: samples.length, words: med("words"), audio: med("audio_s"), chunks: med("chunks") };
    });
    assert.equal(sum(docs.map(d => d.chunks)), 133);
    assert.equal(runs.length, paired ? 10 : 8);
    const time = sum(docs.map(d => d.time)) / 1000;
    const audio = sum(docs.map(d => d.audio));
    const rate = audio / time;
    const first = docs.find(d => d.words === 43).first;
    const load = median(runs.map(s => s.load_s * 1000));
    const peak = median(runs.map(s => s.rows[0].rss_mb));
    log("driver", "", "four document medians", {
        synthesis_total: ["s", time], audio_total: ["s", audio], throughput: ["audio_s_per_s", rate],
    });
    const warmup = median(runs.map(s => s.warmup_s * 1000));
    log("driver", "", "median of " + runs.length, {
        model_load: ["ms", load], warmup: ["ms", warmup],
        warmup_peak_rss: ["MiB", median(runs.map(s => s.peak_rss_mb))], document_peak_rss: ["MiB", peak],
    });
    if (paired) return;
    const shell = apps[key];
    assert.equal(shell.samples.length, 5);
    const bar = (sample, stat) => log("menu bar", "", stat, {
        launch_to_health: ["ms", sample.launch_s * 1000], physical_footprint: ["MiB", sample.idle_phys_kb / 1024],
        idle_rss: ["MiB", sample.idle_rss_kb / 1024], idle_cpu: ["percent", sample.idle_cpu_pct],
        startup_peak: ["MiB", sample.startup_peak_phys_kb / 1024], threads: ["count", sample.idle_threads],
    });
    shell.samples.forEach((sample, n) => bar(sample, "trial " + (n + 1)));
    bar(shell.median, "median of 5");
    const launch = shell.median.launch_s * 1000;
    assert.equal(launch, median(shell.samples.map(s => s.launch_s * 1000)));
    const tray = shell.median.idle_phys_kb / 1024;
    const ui = windows.samples[variant];
    assert.equal(ui.length, 3);
    for (const [n, sample] of ui.entries()) {
        assert.deepEqual(sample.window_points, variant === "blood" ? [1040, 720] : [860, 600]);
        assert.equal(sample.model_state, "unloaded");
        log("Models window", "", "trial " + (n + 1), {
            physical_footprint: ["MiB", mib(sample.physical_bytes)], peak_physical_footprint: ["MiB", mib(sample.peak_bytes)],
        });
    }
    const open = mib(median(ui.map(s => s.physical_bytes)));
    log("Models window", "", "median of 3", {
        physical_footprint: ["MiB", open], peak_physical_footprint: ["MiB", mib(median(ui.map(s => s.peak_bytes)))],
    });
    const pkg = packages[key];
    const exe = mib(pkg.executable_bytes);
    const bundle = mib(pkg.bundle_kb_du); // converted to bytes by the capture script
    assert.equal(shell.bundle_bytes, pkg.bundle_kb_du);
    assert.equal(shell.executable_bytes, pkg.executable_bytes);
    log("package", "", "build artifact", {
        main_executable: ["MiB", exe], app_on_disk: ["MiB", bundle], cli: ["MiB", mib(pkg.cli_bytes)],
        dmg: ["MiB", mib(pkg.dmg_bytes)], update_zip: ["MiB", mib(pkg.zip_bytes)],
        directly_linked_libraries: ["count", pkg.linked_libs], swift_runtime: ["count", pkg.swift_runtime_libs],
    });
    return { time, rate, load, warmup, first, peak, launch, tray, open, exe, bundle, docs,
        cli: mib(pkg.cli_bytes), dmg: mib(pkg.dmg_bytes), zip: mib(pkg.zip_bytes),
        libs: pkg.linked_libs, swift: pkg.swift_runtime_libs, idleRss: shell.median.idle_rss_kb/1024,
        startupPeak: shell.median.startup_peak_phys_kb/1024 };
}
for (const variant of ["zig","blood"]) measure(current("engine"), variant, true);
const data = ["original", "zig", "blood"].map(v => measure(rerun, v));
writeFileSync(join(downloads, "measurements.csv"), rows.map(row => row.join(",")).join("\n") + "\n");
// Each image stands alone. Both the small sharing preview and full PNG use
// the same drawing coordinates. Bar scales begin at zero in every panel.
const ink = "#141d2c", light = "#f8f7f1", blue = "#0276d6", rose = "#e53255";
const xml = s => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;");
const line = (x1, y1, x2, y2, stroke, w = 1) =>
    `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${stroke}" stroke-width="${w}"/>`;
const text = (x, y, value, size, color = ink, weight = 400, align = "start", tracking = 0, mono = false) =>
    `<text x="${x}" y="${y}" font-family="${mono ? "Menlo, monospace" : "Arial, sans-serif"}" font-weight="${weight}" font-size="${size}" fill="${color}" text-anchor="${align}" letter-spacing="${tracking}">${xml(value)}</text>`;
const waveform = (x, y, scale, color) =>
    `<g transform="translate(${x} ${y}) scale(${scale})" stroke="${color}" stroke-width="5" stroke-linecap="round">${[8,21,37,17,27,8].map((h,i) => `<path d="M${i*8} ${-h/2}v${h}"/>`).join("")}</g>`;
function svg(content, w = 1200, h = 630) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${content}</svg>`;
}
async function png(name, drawing, scale = 2) {
    await sharp(Buffer.from(drawing), { density: 72 * scale }).png({ compressionLevel: 9 }).toFile(join(output, name + ".png"));
}

// The HTML, landscape PNGs and portrait summary share the same labels,
// rounded values and zero-based scales. Each bar is relative to its row.
const cols = ["Original", "Zig + Swift", "Blood"];
const colors = ["#92939f", "#61c7fc", "#ff5160"];
const fg = "#f6f6f8", muted = "#ababb5";
const fmt = (n, places) => new Intl.NumberFormat("en-US", {
    minimumFractionDigits: places, maximumFractionDigits: places, useGrouping: false,
}).format(n);
function metric(label, field, unit="", digits=0, source=data) {
    const values = source.map(d => typeof field === "function" ? field(d) : d[field]);
    const max = Math.max(...values);
    assert(max > 0 && values.every(v => Number.isFinite(v) && v >= 0));
    return { label, cells: values.map((v,i) => ({
        number: fmt(v,digits), unit, percent: +(100*v/max).toFixed(4),
        change: i === 0 || values[i-1] === 0 ? "—" :
            new Intl.NumberFormat("en-US", {style:"percent",signDisplay:"exceptZero",maximumFractionDigits:1})
                .format(v/values[i-1]-1).replace("-","−"),
    })) };
}
const group = (label, ...rows) => ({ label, rows });
const engineTime = metric("Synthesis time","time","s",2);
const throughput = metric("Speed vs real time","rate","×",2);
const firstChunk = metric("First chunk · 43 words","first","ms",1);
const load = metric("Model load","load","ms",1);
const warmup = metric("Warm-up","warmup","ms",1);
const maxRSS = metric("Engine peak RSS","peak","MiB",1);
const boot = metric("App launch","launch","ms");
const idle = metric("Menu bar only","tray","MiB",1);
const windowOpen = metric("Models window open","open","MiB",1);
const startupPeak = metric("Startup peak","startupPeak","MiB",1);
const bundle = metric("App bundle","bundle","MiB",2);
const exe = metric("Main executable","exe","MiB",2);
const cli = metric("Bundled CLI","cli","MiB",2);
const dmg = metric("Disk image","dmg","MiB",2);
const libs = metric("Linked libraries","libs");
const swift = metric("Swift runtime links","swift");
const m1 = (label,key,unit,digits) => metric(label,key,unit,digits,beforeAfter.M1);
const documents = data[0].docs.map((doc,i) =>
    metric(doc.words.toLocaleString("en-US")+" words", d => d.docs[i].time/1000, "s", 2));
const gain = fmt(data[0].time/data[1].time,2);
const saved = fmt(100*(1-data[2].launch/data[1].launch),0);
const figures = {};
function chart(name,title,groups,note,chip="M4") {
    figures[name] = { title, chip, columns: cols, groups, note };
}
chart("launch", "Where the speedup came from", [
    group("Speech  /  10 min 24 s of audio", engineTime, firstChunk),
    group("Mac app  /  Model unloaded", boot, bundle),
], `Tuning Kokoro sped up synthesis ${gain}× in Zig. The Blood rewrite cut launch time by ${saved}%.`);
chart("synthesis-m1", "What changed inside Kokoro", [
    group("Speech  /  Four documents", m1("Synthesis time","time","s",2),m1("First audio chunk","first","ms",1)),
    group("Longest document  /  1,012 words",m1("Prompt processing","prompt","s",2),m1("Vocoder","vocoder","s",2)),
], "The Zig benchmark was already 5.71× faster after tuning. Blood used the same optimized engine.", "M1");
chart("synthesis-m4", "Ten minutes of speech", [
    group("Synthesis time  /  Four documents",...documents),
], "The same 133 chunks went through all three builds. The two optimized builds share one engine.");
chart("first-audio", "How soon is the first audio ready?", [
    group("Getting ready  /  Fresh process",load,warmup),
    group("Model warm  /  Playback excluded",firstChunk,throughput),
], "First audio is the first playable chunk of a 43-word file. Throughput covers all four documents.");
chart("memory", "How much memory did it use?", [
    group("Mac app  /  Physical footprint",idle,windowOpen,startupPeak),
    group("Speech benchmark  /  Separate process",maxRSS),
], "The model was unloaded in the app. The Blood window was larger than the two Swift windows.");
chart("package", "What shipped in the app?", [
    group("On disk  /  Models excluded",bundle,exe,cli),
    group("Download",dmg),
], "Blood saved 5.27 MiB over optimized Zig + Swift. The original app was still the smallest.");
chart("overview", "Zig vs Blood", [
    group("Speech synthesis  /  Four documents",engineTime,throughput,firstChunk),
    group("Speech engine  /  Fresh process",load,warmup,maxRSS),
    group("Mac app  /  Model unloaded",boot,idle,windowOpen,startupPeak),
    group("Size & linking  /  Models excluded",bundle,exe,cli,dmg,libs,swift),
], "Original used Zig and Swift. Both later builds use the same optimized Kokoro engine.");
writeFileSync("src/data/talk-to-me-charts.json", JSON.stringify(figures, null, 2)+"\n");

const panel = (x,y,w,h,r,fill,stroke="none") =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
function render(name, {title,chip,columns,groups,note}) {
    const tall = name === "overview";
    const height = tall ? 1500 : 630;
    const start = tall ? 242 : 154;
    const top = tall ? 70 : 59;
    const band = tall ? 47 : groups.length === 1 ? 50 : 40;
    const rowH = tall ? 56 : groups.length === 1 ? 75 : 68;
    const totalH = top + groups.reduce((s,g) => s+band+g.rows.length*rowH, 0);
    const fill = "#141417", rule = "#2c2c32";
    const col = i => 557 + i*269;
    let art = `<defs><clipPath id="ledger">${panel(42,start,1116,totalH,22,fg)}</clipPath></defs>`;
    art += panel(0,0,1200,height,0,"#0a0a0c");
    art += waveform(51,49,.85,colors[2])+text(104,57,"TALK TO ME",22,fg,700,"start",1.7)
        + text(274,56,"/   APPLE "+chip+"   /   KOKORO-82M",19,muted,400,"start",.7,true)
        + text(1153,56,"DANIELCLUFF.COM",19,muted,400,"end",1.5,true);
    if (tall) {
        art += text(42,148,"Zig vs",84,fg,700,"start",-5)+text(276,148,"Blood",84,colors[2],700,"start",-5);
        art += text(48,204,"Tuning Kokoro sped up speech "+gain+"× in Zig. Blood cut launch time by "+saved+"%.",31,fg,400,"start",-.75);
    } else {
        art += text(44,119,title,54,fg,700,"start",-2.5);
    }
    art += `<g clip-path="url(#ledger)">`+panel(42,start,1116,totalH,0,fill);
    art += text(70,start+top/2+9,"Metric",25,muted,400,"start",-.4);
    columns.forEach((label,i) => {
        const cx = col(i) - 62;
        const dot = cx - [59,79,48][i];
        art += panel(dot-6,start+top/2-5,13,13,6.5,colors[i]);
        art += text(cx+12,start+top/2+9,label,26,i===0?"#c3c3ca":fg,700,"middle",-.65);
    });
    let y = start + top;
    for (const section of groups) {
        art += panel(42,y,1116,band,0,"#1c1c20")+line(42,y,1158,y,rule,1);
        art += text(70,y+band/2+7,section.label.toUpperCase(),18.5,"#b1b1bc",700,"start",1.25);
        y += band;
        for (const row of section.rows) {
            const mid = y + rowH/2;
            art += line(42,y,1158,y,rule,1);
            art += text(70,mid+9,row.label,26,"#e2e2e7",400,"start",-.6);
            row.cells.forEach(({number,unit,percent},i) => {
                let x = col(i);
                const suffix = unit === "×" ? "×" : unit ? " "+unit : "";
                art += text(x-72,mid+9,number+suffix,25,i===0?"#b4b4be":fg,i===0?400:700,"end",-.6);
                art += panel(x-53,mid-4,92,8,4,"#313138");
                if (percent) art += panel(x-53,mid-4,92*percent/100,8,4,colors[i]);
            });
            y += rowH;
        }
    }
    art += '</g>'+panel(42,start,1116,totalH,22,"none","#35353b");
    art += text(47,tall?1449:601,note,tall?24:23,"#c2c2cb",400,"start",-.38);
    if (tall) art += text(47,1481,"Launch ends at the first health check. The original app was measured earlier on the same Mac.",22,muted,400,"start",-.3);
    return svg(art,1200,height);
}
for (const [name,figure] of Object.entries(figures)) {
    const layout = render(name,figure);
    await png(name,layout,name==="overview"?1:2);
    if (name === "launch") await png("benchmark-social",layout,1);
}


// The article's document table uses the same medians as the charts.
const timings = data[0].docs.map((doc, i) => ({
    words: doc.words,
    samples: doc.samples,
    seconds: data.map(d => (d.docs[i].time / 1000).toFixed(2)),
    firstMs: data.map(d => (Math.round(d.docs[i].first * 10) / 10).toFixed(1)),
}));
writeFileSync("src/data/talk-to-me-timings.json", JSON.stringify(timings, null, 2) + "\n");

// A terminal prompt and voice bubble share the same stroke where they overlap.
const dialogue = `<defs>
    <pattern id="dots" width="17" height="17" patternUnits="userSpaceOnUse">
        <circle cx="8" cy="8" r="1.5" fill="#bdc6cd"/>
    </pattern>
    <path id="terminal" d="M110 89H358Q412 89 412 144V291Q412 346 358 346H206L118 417V346H110Q55 346 55 291V144Q55 89 110 89Z"/>
    <path id="voice" d="M247 249H468Q522 249 522 304V410Q522 465 468 465H463V526L380 465H247Q192 465 192 410V304Q192 249 247 249Z"/>
    <clipPath id="cross"><use href="#terminal"/></clipPath>
    </defs>
    <rect width="580" height="580" fill="url(#dots)"/>
    <use href="#terminal" fill="${blue}"/>
    <use href="#voice" fill="${rose}"/>
    <g clip-path="url(#cross)"><use href="#voice" fill="${ink}"/></g>
    <path d="M119 160l49 44-49 44M212 210h67" stroke="${light}" stroke-width="19" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    ${waveform(277,357,3.95,light)}
    <g fill="none" stroke="${ink}" stroke-width="7" stroke-linecap="round">
      <path d="M452 140l17-34M477 165l36-19M486 197h37"/>
    </g>`;
// xlink:href also works with older SVG renderers.
const bubbles = dialogue.replaceAll("href=", "xlink:href=");
const drawing = body => svg(body).replace("<svg ", '<svg xmlns:xlink="http://www.w3.org/1999/xlink" ');
await png("story", svg(`<rect width="580" height="580" fill="${light}"/>` + bubbles, 580, 580)
    .replace("<svg ", '<svg xmlns:xlink="http://www.w3.org/1999/xlink" '));
const cover = `<rect width="1200" height="630" fill="${light}"/>
    <g transform="translate(594 25)">${bubbles}</g>`
    + waveform(63, 97, 0.96, rose) + text(124, 105, "DANIELCLUFF.COM", 22, ink, 700, "start", 1.8, true)
    + text(56, 312, "Talk to Me", 111, ink, 700, "start", -6)
    + text(62, 386, "How I got my coding agents", 38, ink, 400, "start", -1.3)
    + text(62, 433, "to read their replies aloud.", 38, ink, 400, "start", -1.3)
    + text(64, 554, "ZIG   /   SWIFT   /   KOKORO", 22, blue, 700, "start", 1, true);
await png("story-social", drawing(cover), 1);
