// The shared kit's one-click update (plugin-update.js), with a simulated page and Cockpit: one update at a time,
// and a clear failure when the signed-in account can't be read. Never runs the real installer.
const fs = require("fs"), vm = require("vm"), assert = require("assert"), path = require("path");

class N {
    constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.style = {}; this.attrs = {} }
    append(...x) { this.children.push(...x) }
    replaceChildren(...x) { this.children = x }
    setAttribute(k, v) { this.attrs[k] = v }
    addEventListener(k, v) { this.events[k] = v }
    remove() {}
    querySelector(sel) { return all(this).find(n => n !== this && String(n.className || "").split(" ").includes(sel.replace(/^\./, ""))) || null }
}
const all = n => n instanceof N ? [n, ...n.children.flatMap(all)] : [];
const text = n => n instanceof N ? (n.textContent ?? n.children.map(text).join("")) : String(n);
const doc = { head: new N("head"), body: new N("body"), documentElement: new N("html"), createElement: t => new N(t),
    createTextNode: t => String(t), getElementById: () => null, querySelector: () => null, addEventListener() {}, removeEventListener() {} };

function load(user) {
    const spawned = [];
    let finish;
    const cockpit = {
        spawn(argv, opts) {
            spawned.push({ argv: Array.from(argv), opts });
            if (argv[0] === "test") return Promise.resolve("");
            if (argv[0] === "curl") return Promise.reject(new Error("offline"));
            const p = new Promise(resolve => { finish = resolve });
            p.stream = () => p;
            return p;
        },
        user,
    };
    const storage = { getItem: () => JSON.stringify({ at: Date.now(), latest: { version: "9.9.9", from: "release", release: "9.9.9", main: null } }),
        setItem() {}, removeItem() {} };
    const ctx = vm.createContext({ cockpit, document: doc, Node: N, sessionStorage: storage, window: { confirm: () => true, top: {} }, console, Date });
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "plugin-update.js"), "utf8") + "\nthis.PluginUpdate = PluginUpdate;", ctx);
    vm.runInContext("Kit = { confirm: async () => true };", ctx);
    const box = ctx.PluginUpdate.panel({ name: "Test", repo: "example/test", installer: "updates", version: "1.0.0", versionFile: "VERSION" });
    return { box, spawned, finish: () => finish("done") };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const updateButton = box => all(box).find(n => n.tag === "button" && text(n) === "Update now");
const installs = spawned => spawned.filter(s => s.argv[0] === "/usr/local/sbin/cockpit-plugins-update");

(async () => {
    // One update at a time: a second confirm while the first runs starts nothing.
    {
        const { box, spawned, finish } = load(() => Promise.resolve({ name: "tester" }));
        await tick(); await tick();
        const button = updateButton(box);
        assert(button, "an Update now button is offered");
        button.events.click(); button.events.click();  // two confirms answered before the update starts
        await tick(); await tick();
        assert.strictEqual(installs(spawned).length, 1, "only one installer run");
        assert.deepStrictEqual(installs(spawned)[0].argv, ["/usr/local/sbin/cockpit-plugins-update", "--user", "tester", "--only", "updates"]);
        assert.strictEqual(installs(spawned)[0].opts.superuser, "require");
        finish(); await tick(); await tick();
        assert(text(box).includes("Finished"), text(box));
    }
    // The account can't be read: a clear failure in the run's output, no installer run and no exception.
    for (const user of [() => Promise.reject(new Error("no bridge")), () => Promise.resolve({}), () => Promise.resolve(null)]) {
        const { box, spawned } = load(user);
        await tick(); await tick();
        const failures = [];
        process.once("unhandledRejection", e => failures.push(e));
        updateButton(box).events.click();
        await tick(); await tick(); await tick();
        assert.deepStrictEqual(failures, []);
        assert.strictEqual(installs(spawned).length, 0, "no installer run without an account");
        assert(text(box).includes("Update failed: the signed-in Cockpit account could not be read"), text(box));
        assert(text(box).includes("The update failed"), text(box));
        assert(updateButton(box), "Update now is offered again");
    }
    console.log("Plugin update (shared kit): one update at a time, and a clear failure when the account can't be read: tests passed.");
})().catch(e => { console.error(e); process.exit(1) });
