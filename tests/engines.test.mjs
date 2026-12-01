import test from "node:test";
import assert from "node:assert/strict";
import { checkItem } from "../core/item.mjs";
import { fill, pageText, stableText, csv } from "../core/util.mjs";
import { tracked } from "../core/utm.mjs";
import { inSeason, seasonOrder } from "../engines/seasons.mjs";
import { render, schedule, banned } from "../engines/post-bank.mjs";
import { compare } from "../engines/rule-watch.mjs";
import { llms } from "../engines/llms-txt.mjs";
import { kit } from "../engines/launch-kit.mjs";
import { urlsFromSitemap } from "../engines/indexnow.mjs";
import { pick } from "../engines/search-opportunities.mjs";
import { uncovered } from "../engines/search-ideas.mjs";
import { draft } from "../engines/reply-drafts.mjs";
import { compose, focusLine } from "../engines/weekly-report.mjs";

const item = (id, extra = {}) => ({ id, title: `Item ${id}`, summary: "Facts.", url: `https://x.test/doc/${id}`, country: "GB", countryName: "United Kingdom",
  facts: ["35×45 mm", "White background"], questions: [], sources: [{ label: "gov", url: "https://gov.test/a" }], tags: ["visa"], ...extra });
const config = {
  id: "demo", name: "Demo", site: "https://x.test/", itemPages: true, tagline: "Photos to the rules", promise: "No ads.",
  neverSay: ["guaranteed"], channels: [{ id: "bluesky", kind: "bluesky", auto: true, perDay: 1, time: "09:00", max: 120, text: "{title}: {facts.0}. {summary} {link}" }],
  seasons: [{ name: "DV", months: [10], ids: ["b"] }, { name: "Exams", months: [11], tags: ["exam"] }],
  directories: [{ name: "AlternativeTo", url: "https://alternativeto.net/" }],
};

test("items are checked", () => {
  assert.deepEqual(checkItem(item("a")), []);
  assert.ok(checkItem({ ...item("a"), id: "Bad Id" }).length);
  assert.ok(checkItem({ ...item("a"), url: "http://x" }).length);
});

test("templates, text and links", () => {
  assert.equal(fill("{title} {facts.0} {nope}", item("a")), "Item a 35×45 mm {nope}");
  assert.equal(pageText("<head><title>x</title></head><p>Hi&nbsp;<b>there</b></p><script>1</script>"), "Hi there");
  assert.equal(stableText("Rules. Last updated 3 March 2026 12:30"), "Rules.");
  assert.equal(csv([["a", 'b"c', "d,e"]]), 'a,"b""c","d,e"\n');
  assert.equal(tracked("https://x.test/doc/a", { source: "Blue Sky", campaign: "launch" }), "https://x.test/doc/a?utm_source=blue-sky&utm_medium=social&utm_campaign=launch");
});

test("seasons pick items by id and tag and order queues", () => {
  const items = [item("a"), item("b"), item("c", { tags: ["exam"] })];
  assert.deepEqual([...inSeason(config, items, 10).items.keys()], ["b"]);
  assert.deepEqual(seasonOrder(config, items, new Date("2026-10-05")).map(i => i.id), ["b", "c", "a"]);
});

test("posts keep the link within the length limit and skip banned words", () => {
  const long = item("a", { summary: "word ".repeat(80) });
  const p = render(config, config.channels[0], long, "c");
  assert.ok(p.text.length <= 120, p.text.length);
  assert.ok(p.text.endsWith(p.link));
  assert.deepEqual(banned(config, "Approval GUARANTEED"), ["guaranteed"]);
  const { posts, problems } = schedule(config, [item("a"), item("b", { summary: "guaranteed" })], { start: new Date("2026-10-01"), days: 4 });
  assert.equal(posts.length, 4);
  assert.ok(posts.every(p => p.item === "a"));
  assert.deepEqual(problems, ["bluesky/b: uses guaranteed"]);
  assert.deepEqual(posts.map(p => p.date), ["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04"]);
});

test("rule watch reports added and removed sentences", () => {
  const d = compare("The photo must be 35 by 45 millimetres. Background must be light grey.", "The photo must be 35 by 45 millimetres. Background must be plain white or cream.");
  assert.deepEqual(d.added, ["Background must be plain white or cream."]);
  assert.deepEqual(d.removed, ["Background must be light grey."]);
});

test("llms.txt, launch kit, sitemap", () => {
  const t = llms(config, [item("a")]);
  assert.match(t, /^# Demo/);
  assert.match(t, /- \[Item a\]\(https:\/\/x.test\/doc\/a\): 35×45 mm; White background\. Source: https:\/\/gov.test\/a/);
  const k = kit(config, [item("a")]);
  assert.match(k.text, /- \[ \] \[AlternativeTo\]/);
  assert.deepEqual(k.problems, []);
  // Signature specs and the Schengen visa don't inflate the counts, and a Play listing that isn't public stays out.
  const many = [item("a", { country: "GB" }), item("b", { country: "EU" }), item("c", { country: "IN", counted: false })];
  const k2 = kit({ ...config, stores: { play: "x.demo", playLive: false } }, many);
  assert.match(k2.text, /Covers 2 items\./);
  assert.doesNotMatch(k2.text, /play\.google/);
  assert.match(kit({ ...config, stores: { play: "x.demo" } }, many).text, /play\.google\.com\/store\/apps\/details\?id=x\.demo/);
  assert.deepEqual(urlsFromSitemap("<urlset><url><loc>https://x.test/</loc></url><url><loc> https://x.test/a?b=1&amp;c=2 </loc></url></urlset>"), ["https://x.test/", "https://x.test/a?b=1&c=2"]);
});

test("search and replies", () => {
  const rows = [{ key: "a", impressions: 500, ctr: 0.01, position: 8, clicks: 5 }, { key: "b", impressions: 500, ctr: 0.1, position: 3, clicks: 50 }];
  assert.deepEqual(pick(rows).map(r => r.key), ["a"]);
  assert.deepEqual(uncovered(["item a united kingdom", "baby passport photo india"], [item("a")]), ["baby passport photo india"]);
  assert.match(draft({ name: "Demo", contact: "help@x.test" }, { stars: 1 }), /help@x.test/);
  assert.match(draft({ name: "Demo" }, { stars: 5 }), /Thank you/);
});

test("weekly report lists what is off and the week's to-dos", () => {
  const text = compose({ name: "demo", config }, [item("a"), item("c", { tags: ["exam"] })], {
    data: { searchConsole: [{ key: "https://x.test/doc/a", clicks: 2, impressions: 300, ctr: 0.006, position: 9 }] }, off: ["paddle: PADDLE_API_KEY not set"],
  }, new Date("2026-10-12"));
  assert.match(text, /## This week\n\n1\. Rewrite the title/);
  assert.match(text, /Next month: Exams/);
  assert.match(text, /paddle: PADDLE_API_KEY not set/);
});

test("the report shows website visits from Cloudflare Web Analytics", async () => {
  const { webVisits } = await import("../core/sources.mjs");
  await assert.rejects(webVisits(config, { env: {} }), /CLOUDFLARE_API_TOKEN/);
  let sent;
  const fetch = async (url, o) => (sent = JSON.parse(o.body), { ok: true, json: async () => ({ data: { viewer: { accounts: [{
    total: [{ count: 120, sum: { visits: 80 } }], pages: [{ count: 50, dimensions: { requestPath: "/doc/in-oci" } }], countries: [{ count: 90, dimensions: { countryName: "GB" } }],
  }] } } }) });
  const w = await webVisits({ ...config, site: "https://x.test/" }, { env: { CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: "a" }, fetch });
  assert.equal(sent.variables.host, "x.test");
  assert.deepEqual(w, { views: 120, visits: 80, pages: [{ key: "/doc/in-oci", views: 50 }], countries: [{ key: "GB", views: 90 }] });
  const text = compose({ name: "demo", config }, [item("a")], { data: { webVisits: w }, off: [] }, new Date("2026-10-12"));
  assert.match(text, /## Website: 80 visits, 120 page views\n\n- Top pages: \/doc\/in-oci 50\n- Countries: GB 90/);
});

test("the focus line counts the target country's orders for its documents", () => {
  const focus = { name: "Indians in the UK", from: "2026-10-24", review: "2027-01-31", country: "GB", docs: ["in-", "sig-oci"], target: 30, else: "switch" };
  const orders = [{ country: "GB", doc: "in-oci" }, { country: "GB", doc: "sig-oci" }, { country: "GB", doc: "uk-passport-digital" }, { country: "US", doc: "in-oci" }];
  const a = focusLine(focus, orders, new Date("2026-11-01"));
  assert.equal(a.n, 2);
  assert.match(a.text, /2 of 30 orders since 2026-10-24/);
  assert.match(a.text, /13 weeks left/);
  const b = focusLine(focus, orders, new Date("2027-02-01"));
  assert.ok(b.due);
  assert.match(b.text, /Under target: switch/);
  const text = compose({ name: "demo", config: { ...config, focus } }, [item("a")], { data: { focus: { orders } }, off: [] }, new Date("2027-02-01"));
  assert.match(text, /## This week\n\n1\. Decide the focus: 2 of 30/);
});

test("the Google key can be pasted as JSON or base64", async () => {
  const { readKey } = await import("../core/google.mjs");
  const key = { client_email: "a@b.iam.gserviceaccount.com", private_key: "x\ny" };
  assert.deepEqual(readKey(JSON.stringify(key, null, 2)), key);
  assert.deepEqual(readKey(" " + Buffer.from(JSON.stringify(key)).toString("base64") + "\n"), key);
});

test("video scenes add up, end on the site card, and each has time to be read", async () => {
  const { timeline, withEnd, length, checkVideo } = await import("../engines/video.mjs");
  const v = { id: "demo", scenes: [{ secs: 4, title: "One two three" }, { secs: 2, title: "A much longer line of text than two seconds allows for anyone", shot: "x" }] };
  const all = timeline(withEnd(v, { site: "https://x.test/" }));
  assert.deepEqual(all.map(s => s.at), [0, 4, 6]);
  assert.equal(all.at(-1).title, "x.test");
  assert.equal(length(all), 9);
  const p = checkVideo(v, ["y"]);
  assert.ok(p.some(x => /has 12 words for 2s/.test(x)));
  assert.ok(p.some(x => /no shot "x"/.test(x)));
  const { videos } = await import("../apps/picproved/videos.mjs");
  for (const pv of videos) assert.deepEqual(checkVideo(pv), [], pv.id);
});

test("a voiced scene grows to fit its line, and every Picproved scene has one", async () => {
  const { fitLine } = await import("../engines/video.mjs");
  assert.equal(fitLine(4, 2), 4);
  assert.equal(fitLine(4, 4.1), 5);
  const { videos } = await import("../apps/picproved/videos.mjs");
  for (const v of videos) assert.ok(v.scenes.every(s => s.say), v.id);
});

test("an app's checkout is found when its folder name differs only in case", async () => {
  const { mkdtempSync, mkdirSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join: j } = await import("node:path");
  const { sourceDir } = await import("../core/app.mjs");
  const base = mkdtempSync(j(tmpdir(), "src-"));
  mkdirSync(j(base, "Picproved"));
  const got = sourceDir({ id: "picproved", source: { path: j(base, "picproved") } }, {});
  assert.equal(got, j(base, "Picproved"));
});

test("the report compares this week's Google search with the week before and lists indexing", async () => {
  const { indexStatus } = await import("../core/sources.mjs");
  const calls = [];
  const fetch = async (url, o = {}) => {
    calls.push(url);
    if (url.endsWith("/sitemaps")) return { sitemap: [{ path: "https://x.test/sitemap.xml", lastDownloaded: "2026-10-25T10:00:00Z", errors: "0", contents: [{ type: "web", submitted: "646", indexed: "0" }] }] };
    if (o.body.inspectionUrl.endsWith("/bad")) throw new Error("HTTP 403");
    return { inspectionResult: { indexStatusResult: { coverageState: "Discovered - currently not indexed" } } };
  };
  const index = await indexStatus({ ...config, site: "https://x.test/", report: { watch: ["/baby/uk", "/bad"] } }, { env: {}, fetch });
  assert.equal(calls.length, 3);
  assert.deepEqual(index.sitemaps[0].submitted, 646);
  assert.equal(index.pages[0].state, "Discovered - currently not indexed");
  assert.match(index.pages[1].state, /not read \(HTTP 403\)/);
  const searchWeek = { from: "2026-10-17", to: "2026-10-23", now: { clicks: 24, impressions: 436, ctr: 0.055, position: 18.2 }, before: { clicks: 10, impressions: 200, ctr: 0.05, position: 30 },
    queries: [{ key: "asda passport photo", clicks: 0, impressions: 30, ctr: 0, position: 19.7 }] };
  const rows = [{ key: "https://x.test/check", clicks: 3, impressions: 40, ctr: 0.075, position: 4.9 }];
  const text = compose({ name: "demo", config }, [item("a")], { data: { searchConsole: rows, searchWeek, index }, off: [] }, new Date("2026-10-26"));
  assert.match(text, /- Clicks: 24 \(10, \+140%\)/);
  assert.match(text, /- Average position: 18\.2 \(30\.0, better\)/);
  assert.match(text, /asda passport photo: 0 clicks, 30 views, position 19\.7/);
  assert.match(text, /- \/check: 3 clicks/);
  assert.match(text, /- \/sitemap\.xml: 646 pages sent, last read 2026-10-25/);
  assert.match(text, /Ask Google to index 1 page .*: \/baby\/uk/);
});

test("store links: both stores when live, none when not, QR link tagged per video", async () => {
  const { storeLinks, qrLink } = await import("../core/util.mjs");
  assert.deepEqual(storeLinks({ stores: { play: "app.x", playLive: true, appStore: "id123" } }),
    { android: "https://play.google.com/store/apps/details?id=app.x", ios: "https://apps.apple.com/app/id123" });
  assert.deepEqual(storeLinks({ stores: { play: "app.x", playLive: false, appStore: null } }), { android: null, ios: null });
  const q = new URL(qrLink("x.test/doc/a", "uk-story"));
  assert.equal(q.searchParams.get("utm_source"), "qr");
  assert.equal(q.searchParams.get("utm_medium"), "video");
  assert.equal(q.searchParams.get("utm_campaign"), "uk-story");
});

test("Picproved YouTube and Facebook posts carry both store links", async () => {
  const { render } = await import("../engines/post-bank.mjs");
  const { readFileSync } = await import("node:fs");
  const app = JSON.parse(readFileSync(new URL("../apps/picproved/app.json", import.meta.url)));
  const it = { id: "a", url: "https://picproved.com/doc/a", title: "T", summary: "S", facts: ["f1"], sources: [{ url: "https://gov.test" }], countryName: "UK" };
  for (const id of ["youtube", "facebook"]) {
    const ch = app.channels.find(c => c.id === id);
    const { text } = render(app, ch, it, "t");
    assert.match(text, /apps\.apple\.com\/app\/id6841107163/);
    assert.match(text, /play\.google\.com\/store\/apps\/details\?id=app\.picproved/);
  }
});
