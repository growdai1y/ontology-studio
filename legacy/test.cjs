const { chromium } = require("playwright-core"),
  assert = require("assert"),
  fs = require("fs");
(async () => {
  let b = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    let p = await b.newPage({ viewport: { width: 1366, height: 810 } });
    p.setDefaultTimeout(2500);
    p.on("pageerror", (e) => console.log(e.message));
    p.on("dialog", (d) => d.accept());
    await p.route("http://localhost/**", (r) =>
      r.fulfill({ path: "index.html", contentType: "text/html" }),
    );
    await p.goto("http://localhost/");
    await p.screenshot({ path: "/tmp/onto.png" });
    const click = (t) => p.getByText(t, { exact: true }).first().click(),
      node = (i) => p.locator(".node").nth(i);
    await node(0).click();
    assert((await p.locator("h2").innerText()).includes("고객"));
    await click("편집");
    await p.fill("[name=name]", "거래처");
    await click("저장");
    await p.reload();
    assert((await node(0).innerText()).includes("거래처"));
    await p.locator("nav .border").first().click();
    await p.fill("[name=name]", "쿠폰");
    await p.fill("[name=id]", "Coupon");
    await click("저장");
    await p.locator("nav .border").last().click();
    await p.fill("[name=name]", "발급");
    await p.fill("[name=id]", "issue");
    await click("저장");
    await click("내보내기");
    let t = p.waitForEvent("download");
    await p.locator("form .primary").click();
    let f = await (await t).path();
    await click("불러오기");
    await p.setInputFiles("[type=file]", {
      name: "model.ttl",
      mimeType: "text/turtle",
      buffer: fs.readFileSync(f),
    });
    await p.locator("form").waitFor({ state: "hidden" });
    assert.equal(await p.locator(".node").count(), 8);
    assert.equal(await p.locator(".world text").count(), 7);
    console.log("OK");
  } finally {
    await b.close();
  }
})();
